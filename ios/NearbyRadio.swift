import Foundation
import CoreBluetooth

/// Central and peripheral roles share the main queue. A scan is bounded to
/// eleven seconds and the next pass is staggered to limit reconnect collisions.
final class NearbyRadio: NSObject, CBCentralManagerDelegate, CBPeripheralManagerDelegate, CBPeripheralDelegate {
    private let service = CBUUID(string: Mailbox.service)
    private let dataID = CBUUID(string: Mailbox.data)
    private var central: CBCentralManager?
    private var peripheral: CBPeripheralManager?
    private let event: (Message) -> Void
    private var online = false
    private var data = Data()
    private var offered = Data()
    private var active: CBPeripheral?
    private var channel: CBCharacteristic?
    private var chunk = 19, sent = 0
    private var receiving = false
    private var response = Data()
    private var received: [UUID: (Mailbox,Date)] = [:]
    private var queue: [CBPeripheral] = []
    private var attempts: [UUID:Date] = [:]
    private var nextScan, nextConnection, watchdog: Timer?

    init(_ event: @escaping (Message) -> Void) { self.event = event }

    func publish(_ packet: String, start: Bool) throws {
        guard let next = packet.data(using:.ascii), !next.isEmpty, next.count <= Mailbox.limit else {
            throw AppError("Invalid Bluetooth message.")
        }
        data = next
        if start && !online {
            online = true
            central = CBCentralManager(delegate:self, queue:.main,
                options:[CBCentralManagerOptionShowPowerAlertKey:false])
            peripheral = CBPeripheralManager(delegate:self, queue:.main,
                options:[CBPeripheralManagerOptionShowPowerAlertKey:false])
        }
    }
    func stop() {
        online = false
        nextScan?.invalidate()
        nextConnection?.invalidate()
        watchdog?.invalidate()
        if central?.state == .poweredOn {
            central?.stopScan()
            if let device = active { central?.cancelPeripheralConnection(device) }
        }
        if peripheral?.state == .poweredOn {
            peripheral?.stopAdvertising()
            peripheral?.removeAllServices()
        }
        central?.delegate = nil
        peripheral?.delegate = nil
        central = nil
        peripheral = nil
        active?.delegate = nil
        active = nil
        channel = nil
        queue.removeAll()
        attempts.removeAll()
        received.removeAll()
        data = Data()
        offered = Data()
        response = Data()
    }
    private func fail(_ message: String) {
        guard online else {return}
        stop()
        event(["error":message])
    }
    private func check(_ state: CBManagerState) -> Bool {
        guard online else {return false}
        switch state {
        case .poweredOn: return true
        case .unauthorized: fail("Enable Bluetooth for OpenSlopes in Privacy & Security.")
        case .unsupported: fail("Bluetooth LE is unavailable on this device.")
        case .poweredOff: fail("Turn on Bluetooth to sync with nearby friends.")
        default: break
        }
        return false
    }
    func peripheralManagerDidUpdateState(_ peripheral: CBPeripheralManager) {
        guard peripheral === self.peripheral,check(peripheral.state) else {return}
        let channel = CBMutableCharacteristic(type:dataID,properties:[.read,.write],
                                              value:nil,permissions:[.readable,.writeable])
        let record = CBMutableService(type:service,primary:true)
        record.characteristics = [channel]
        peripheral.add(record)
    }
    func peripheralManager(_ peripheral: CBPeripheralManager, didAdd service: CBService, error: Error?) {
        guard peripheral === self.peripheral, online else {return}
        guard error == nil else {fail("Could not register the nearby service.");return}
        peripheral.startAdvertising([CBAdvertisementDataServiceUUIDsKey:[self.service]])
    }
    func peripheralManagerDidStartAdvertising(_ peripheral: CBPeripheralManager, error: Error?) {
        if peripheral === self.peripheral && error != nil {fail("Bluetooth advertising is unavailable.")}
    }
    func peripheralManager(_ peripheral: CBPeripheralManager, didReceiveWrite requests: [CBATTRequest]) {
        guard let request = requests.first else {return}
        guard online, requests.count == 1, request.offset == 0,
              request.characteristic.uuid == dataID, let bytes = request.value else {
            peripheral.respond(to:request, withResult:.requestNotSupported)
            return
        }
        let id = request.central.identifier
        if received.count >= 12 {received = received.filter {Date().timeIntervalSince($0.value.1)<45}}
        guard received[id] != nil || received.count<12 else {
            peripheral.respond(to:request,withResult:.insufficientResources)
            return
        }
        let box = received[id]?.0 ?? Mailbox()
        do {
            let packet = try box.accept(bytes,local:data)
            received[id] = (box,Date())
            peripheral.respond(to:request,withResult:.success)
            if let value = packet {
                attempts[id] = Date()
                queue.removeAll {$0.identifier == id}
                event(["packet":value])
            }
        } catch {
            received[id] = nil
            peripheral.respond(to:request,withResult:.invalidAttributeValueLength)
        }
    }
    func peripheralManager(_ peripheral: CBPeripheralManager, didReceiveRead request: CBATTRequest) {
        guard online, request.characteristic.uuid == dataID,
              let value = received[request.central.identifier]?.0.read(offset:request.offset) else {
            peripheral.respond(to:request,withResult:.invalidOffset)
            return
        }
        request.value = value
        peripheral.respond(to:request,withResult:.success)
    }
    func centralManagerDidUpdateState(_ central: CBCentralManager) {
        guard central === self.central,check(central.state) else {return}
        scan()
    }
    private func scan() {
        guard online, central?.state == .poweredOn else {return}
        attempts = attempts.filter { Date().timeIntervalSince($0.value)<90 }
        central?.scanForPeripherals(withServices:[service])
        nextScan?.invalidate()
        nextScan = Timer.scheduledTimer(withTimeInterval:11.5,repeats:false) { [weak self] _ in
            guard let self, self.online else {return}
            self.central?.stopScan()
            self.nextScan = Timer.scheduledTimer(withTimeInterval:.random(in:13...17),repeats:false) { [weak self] _ in
                self?.scan()
            }
        }
    }
    func centralManager(_ central: CBCentralManager, didDiscover device: CBPeripheral,
                        advertisementData: [String:Any], rssi RSSI: NSNumber) {
        guard online, self.central === central, queue.count<12,
              Date().timeIntervalSince(attempts[device.identifier] ?? .distantPast) >= 20,
              active !== device, !queue.contains(device) else {return}
        attempts[device.identifier] = Date()
        queue.append(device)
        if active == nil && nextConnection?.isValid != true {
            nextConnection = Timer.scheduledTimer(withTimeInterval:.random(in:0.1...1.2),repeats:false) { [weak self] _ in self?.next() }
        }
    }
    private func next() {
        guard online,active == nil,!queue.isEmpty,let central else {return}
        let device = queue.removeFirst()
        active = device
        device.delegate = self
        offered = data
        sent = 0
        receiving = false
        response = Data()
        resetTimeout()
        central.connect(device)
    }
    private func resetTimeout() {
        watchdog?.invalidate()
        watchdog = Timer.scheduledTimer(withTimeInterval:12,repeats:false) { [weak self] _ in self?.finish() }
    }
    private func finish() {
        guard let device = active else {return}
        watchdog?.invalidate()
        device.delegate = nil
        active = nil
        channel = nil
        if device.state != .disconnected {central?.cancelPeripheralConnection(device)}
        nextConnection = Timer.scheduledTimer(withTimeInterval:0.3,repeats:false) { [weak self] _ in self?.next() }
    }
    func centralManager(_ central: CBCentralManager, didConnect device: CBPeripheral) {
        guard device === active else {return}
        chunk = min(Mailbox.maxChunk,max(19,device.maximumWriteValueLength(for:.withoutResponse)-1))
        device.discoverServices([service])
    }
    func centralManager(_ central: CBCentralManager, didDisconnectPeripheral device: CBPeripheral, error: Error?) {
        if device === active {finish()}
    }
    func centralManager(_ central: CBCentralManager, didFailToConnect device: CBPeripheral, error: Error?) {
        if device === active {finish()}
    }
    func peripheral(_ device: CBPeripheral, didDiscoverServices error: Error?) {
        guard device === active else {return}
        guard error == nil, let found = device.services?.first(where:{$0.uuid == service}) else {finish();return}
        device.discoverCharacteristics([dataID],for:found)
    }
    func peripheral(_ device: CBPeripheral, didDiscoverCharacteristicsFor service: CBService, error: Error?) {
        guard device === active else {return}
        guard error == nil, let c = service.characteristics?.first(where:{$0.uuid == dataID}) else {finish();return}
        channel = c
        send()
    }
    private func send() {
        guard let device = active, let c = channel else {return}
        resetTimeout()
        receiving = sent == offered.count
        let bytes = receiving ? Mailbox.request(response.count,size:chunk) : Mailbox.frame(offered,index:sent,size:chunk)
        if !receiving {sent += bytes.count-1}
        device.writeValue(bytes,for:c,type:.withResponse)
    }
    func peripheral(_ device: CBPeripheral, didWriteValueFor characteristic: CBCharacteristic, error: Error?) {
        guard device === active, characteristic === channel else {return}
        if error != nil {finish();return}
        if receiving {device.readValue(for:characteristic)} else {send()}
    }
    func peripheral(_ device: CBPeripheral, didUpdateValueFor characteristic: CBCharacteristic, error: Error?) {
        guard active === device, characteristic === channel else {return}
        guard error == nil, let bytes = characteristic.value, bytes.count>1, bytes.count<=chunk+1,
              let flag = bytes.first, flag<=1, response.count+bytes.count-1<=Mailbox.limit else {
            finish();return
        }
        response.append(bytes.dropFirst())
        if flag==1 {
            if let text = String(data:response,encoding:.ascii) {event(["packet":text])}
            finish()
        } else {send()}
    }
}
