import CoreBluetooth
import Foundation

/// Separate central from the nearby radios. Never advertise or forward a
/// heart rate. Only a selected service can write to the current recording.
final class HeartMonitor: NSObject, CBCentralManagerDelegate, CBPeripheralDelegate {
    private let service=CBUUID(string:"180D"), rate=CBUUID(string:"2A37")
    private let failed="Could not connect to the heart monitor."
    private var central: CBCentralManager?
    private var sensors: [String:CBPeripheral]=[:]
    private var selected: CBPeripheral?
    private var scanning: Reply?
    private var connecting: Reply?
    private var timeout: Timer?
    private var ride: String?
    private let recorder: Recording
    let store: HeartSamples
    var callback: ((Message)->Void)?
    init(recorder:Recording, store:HeartSamples){
        self.recorder=recorder;self.store=store
        super.init()
    }
    func handle(_ input:Message, _ reply:@escaping Reply)throws {
        let id=input["ride"] as? String ?? ""
        switch input["method"] as? String {
        case "status":
            reply(["connected":selected != nil && connecting == nil,"ride":ride ?? ""] as Message,nil)
        case "read":
            reply(try store.read(id,after:(input["after"] as? NSNumber)?.int64Value ?? 0),nil)
        case "clear":try store.clear(id);reply(nil,nil)
        case "disconnect":disconnect();reply(nil,nil)
        case "discover":
            guard recorder.activeID != nil else {throw AppError("Start a recording first.")}
            guard scanning==nil && connecting==nil else {throw AppError("A search is already running.")}
            scanning=reply;sensors.removeAll()
            if let central {centralManagerDidUpdateState(central)}
            else {central=CBCentralManager(delegate:self,queue:.main)}
        case "connect":
            guard recorder.activeID==id,let key=input["device"] as? String,let sensor=sensors[key],
                  let central,central.state == .poweredOn else {throw AppError(failed)}
            disconnect()
            selected=sensor;ride=id;connecting=reply
            sensor.delegate=self
            central.connect(sensor)
            timeout=Timer.scheduledTimer(withTimeInterval:15,repeats:false){[weak self] _ in
                self?.disconnect(lost:true)
            }
        default:throw AppError(failed)
        }
    }
    private func endScan(_ error:String?=nil) {
        guard let reply=scanning else {return}
        scanning=nil
        if central?.state == .poweredOn {central?.stopScan()}
        timeout?.invalidate()
        let rows:[Message]=sensors.sorted(by:{$0.key<$1.key}).enumerated().map { index,pair in
            ["id":pair.key,"name":String((pair.value.name ?? "").prefix(64)),"detail":"Bluetooth LE · \(index+1)"]
        }
        reply(["devices":rows],error)
    }
    func disconnect(lost:Bool=false) {
        timeout?.invalidate()
        endScan()
        if let sensor=selected {
            selected=nil
            sensor.delegate=nil
            if central?.state == .poweredOn {central?.cancelPeripheralConnection(sensor)}
        }
        if let pending=connecting {connecting=nil;pending(nil,failed)}
        else if lost,let ride {callback?(["ride":ride,"disconnected":true])}
        ride=nil
    }
    func centralManagerDidUpdateState(_ central:CBCentralManager) {
        guard central.state != .unknown && central.state != .resetting else {return}
        guard central.state == .poweredOn else {
            endScan("Turn on Bluetooth and allow access to the heart monitor.")
            disconnect(lost:true);return
        }
        if scanning != nil {
            central.scanForPeripherals(withServices:[service])
            timeout?.invalidate()
            timeout=Timer.scheduledTimer(withTimeInterval:5,repeats:false){[weak self] _ in self?.endScan()}
        }
    }
    func centralManager(_ central:CBCentralManager,didDiscover peripheral:CBPeripheral,
                        advertisementData:[String:Any],rssi RSSI:NSNumber){
        guard scanning != nil,sensors.count<24,!sensors.values.contains(peripheral) else {return}
        sensors[UUID().uuidString]=peripheral
    }
    func centralManager(_ central:CBCentralManager,didConnect peripheral:CBPeripheral) {
        if selected===peripheral {peripheral.discoverServices([service])}
    }
    func centralManager(_ central:CBCentralManager,didFailToConnect peripheral:CBPeripheral,error:Error?){
        if selected===peripheral {disconnect(lost:true)}
    }
    func centralManager(_ central:CBCentralManager,didDisconnectPeripheral peripheral:CBPeripheral,error:Error?){
        if selected===peripheral {disconnect(lost:true)}
    }
    func peripheral(_ p:CBPeripheral,didDiscoverServices error:Error?){
        guard p===selected else {return}
        guard error==nil,let found=p.services?.first(where:{$0.uuid==service})else {disconnect(lost:true);return}
        p.discoverCharacteristics([rate],for:found)
    }
    func peripheral(_ p:CBPeripheral,didDiscoverCharacteristicsFor service:CBService,error:Error?){
        guard p===selected else {return}
        guard error==nil,let c=service.characteristics?.first(where:{$0.uuid==rate})else {disconnect(lost:true);return}
        p.setNotifyValue(true,for:c)
    }
    func peripheral(_ p:CBPeripheral,didUpdateNotificationStateFor c:CBCharacteristic,error:Error?){
        guard p===selected,c.uuid==rate else {return}
        guard error==nil,c.isNotifying,ride==recorder.activeID else {disconnect(lost:true);return}
        timeout?.invalidate()
        let done=connecting;connecting=nil;done?(nil,nil)
    }
    func peripheral(_ p:CBPeripheral,didUpdateValueFor c:CBCharacteristic,error:Error?){
        guard p===selected,c.uuid==rate,error==nil,connecting==nil,
              let data=c.value,let bpm=HeartReading.decode(data),let ride,ride==recorder.activeID else {return}
        do{
            let t=Int64(Date().timeIntervalSince1970*1000)
            if var item=try store.add(ride:ride,at:t,bpm:bpm,source:"ble"){
                item["ride"]=ride;callback?(item)
            }
        } catch {disconnect(lost:true)}
    }
}
