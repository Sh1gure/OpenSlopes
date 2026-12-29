import CoreLocation
import Foundation

private func now() -> Int64 { Int64(Date().timeIntervalSince1970 * 1000) }

/// Native recording spans display locks and WebKit process reloads. A paused
/// journal is restored if the host process was terminated during a recording.
final class Recording: NSObject, CLLocationManagerDelegate {
    private let gps = CLLocationManager()
    private(set) var meta: Message?
    private var counter = RideCounter()
    private var minTime: Int64 = 0
    var rideID: String? {meta?["id"] as? String}
    var isPaused: Bool {meta != nil && !active}
    var locationState: String {
        switch gps.authorizationStatus {
        case .notDetermined: return "prompt"
        case .denied: return "denied"
        case .restricted: return "restricted"
        default: return gps.accuracyAuthorization == .fullAccuracy ? "granted" : "limited"
        }
    }
    func snapshot() -> RideStats? {
        guard let meta,let id = rideID else {return nil}
        var s=RideStats()
        s.id=id
        #if os(watchOS)
        s.watch=true
        #endif
        s.paused = !active
        s.cs = UserDefaults.standard.bool(forKey:"cs")
        s.miles = meta["units"] as? String == "imperial"
        s.sport = meta["sport"] as? String ?? "ski"
        s.at=Date()
        let start=(meta["start"] as? NSNumber)?.doubleValue ?? 0
        s.started=Date(timeIntervalSince1970:start/1000)
        let end = active ? s.at.timeIntervalSince1970 * 1000 : ((meta["pausedAt"] as? NSNumber)?.doubleValue ?? start)
        let paused = (meta["pausedMs"] as? NSNumber)?.doubleValue ?? 0
        s.elapsed=max(0,(end-start-paused)/1000)
        s.fixes=points.count
        if let t=(points.last?["t"] as? NSNumber)?.doubleValue {s.fixTime=Date(timeIntervalSince1970:t/1000)}
        counter.write(&s)
        return s
    }
    func descriptor(id: String = UUID().uuidString, sport:String?=nil) -> Message {
        let defaults=UserDefaults.standard
        var item:Message=["id":id,"start":now(),"pausedAt":0,"pausedMs":0,
            "units":defaults.string(forKey:"units") ?? "metric","cat":defaults.bool(forKey:"cat"),
            "drive":defaults.object(forKey:"drive") as? Bool ?? true,"remind":defaults.bool(forKey:"remind"),
            "sport":(sport ?? defaults.string(forKey:"sport"))=="snowboard" ? "snowboard":"ski"]
        if let area=defaults.string(forKey:"areaId"){item["areaId"]=area}
        return item
    }
    func archive(samples:[Message],handoff:Bool=false,safety:Bool=false) throws -> Data {
        guard let meta else {throw AppError("Start a recording first.")}
        return try DayPacket.encode(meta:meta,points:points,samples:samples,at:now(),handoff:handoff,safety:safety)
    }
    private var points: [Message] = []
    private(set) var warning = ""
    private(set) var latest: Message?
    var changed: (() -> Void)?
    var activeID: String? { active ? meta?["id"] as? String : nil }
    private var boundary = false
    private var recoveryBlocked = false
    private var pending: (String, Message, Reply)?
    private var locate: Reply?
    private var locateTimeout: Timer?
    private let folder = FileManager.default.urls(for: .applicationSupportDirectory, in: .userDomainMask)[0]
    private var descriptor: URL { folder.appendingPathComponent("recording.json") }
    private var path: URL { folder.appendingPathComponent("recording.jsonl") }
    private var active: Bool { meta != nil && (meta?["pausedAt"] as? NSNumber)?.int64Value == 0 }

    override init() {
        super.init()
        gps.delegate = self
        gps.desiredAccuracy = kCLLocationAccuracyBest
        gps.activityType = .fitness
        #if os(iOS)
        gps.distanceFilter = kCLDistanceFilterNone
        gps.pausesLocationUpdatesAutomatically = false
        #endif
        do {
            try FileManager.default.createDirectory(at: folder, withIntermediateDirectories: true)
            if FileManager.default.fileExists(atPath: descriptor.path) {
                guard let saved = try JSONSerialization.jsonObject(with: Data(contentsOf: descriptor)) as? Message,
                      let id=saved["id"] as? String,!id.isEmpty,
                      let start=(saved["start"] as? NSNumber)?.int64Value,start>0
                else {throw AppError("Could not read the interrupted recording.")}
                let journal = RideJournal(try Data(contentsOf: path))
                meta=saved
                points=journal.points
                for point in points {counter.add(point)}
                minTime=(meta?["resumedAt"] as? NSNumber)?.int64Value ?? (meta?["start"] as? NSNumber)?.int64Value ?? now()
                if active {
                    meta?["pausedAt"] = min(now(),max(minTime,(points.last?["t"] as? NSNumber)?.int64Value ?? minTime))
                    warning = "Recording was interrupted. Review the saved route before resuming."
                    do {try persist()} catch {warning="Recording storage unavailable."}
                }
                if journal.skipped>0 {warning="Damaged GPS fixes were skipped. Check the route before resuming."}
            }
        } catch {
            // Do not mistake an unreadable journal for an empty one. In
            // particular, a new Watch transfer must never replace it.
            recoveryBlocked=true
            warning="Could not read the interrupted recording."
        }
    }

    #if os(iOS)
    func accept(_ packet: DayPacket, store:HeartSamples, keepHeart:Bool) throws {
        guard !recoveryBlocked else {throw AppError(warning)}
        guard meta==nil else {throw AppError("Finish your current recording first.")}
        var values=packet.meta
        let ride=DayPacket.day(packet.key)
        guard let last=(packet.points.last?["t"] as? NSNumber)?.int64Value else {throw AppError("Invalid transfer.")}
        values["pausedAt"]=min(now(),max(last,(values["pausedAt"] as? NSNumber)?.int64Value ?? 0))
        values["watch"]=true
        var raw=Data()
        var rebuilt=RideCounter()
        for p in packet.points {
            raw.append(try JSONSerialization.data(withJSONObject:p));raw.append(10)
            rebuilt.add(p)
        }
        try raw.write(to:path,options:[.atomic,.completeFileProtectionUntilFirstUserAuthentication])
        // Any partial import from an interrupted attempt must follow this choice.
        try store.clear(ride)
        for reading in packet.heart where keepHeart {
            if let t=(reading["t"] as? NSNumber)?.int64Value,let bpm=reading["bpm"] as? Int {
                try store.add(ride:ride,at:t,bpm:bpm,source:"watch")
            }
        }
        meta=values
        do {try persist()}catch{meta=nil;throw error}
        points=packet.points;counter=rebuilt;boundary=true;warning="";latest=nil
        changed?()
    }
    #endif

    private func persist() throws {
        if let m = meta {
            try JSONSerialization.data(withJSONObject: m).write(to: descriptor,
                options: [.atomic, .completeFileProtectionUntilFirstUserAuthentication])
        }
    }

    func handle(_ op: String, _ input: Message, _ reply: @escaping Reply) {
        do {
            switch op {
            case "status":
                guard let m = meta else { reply(recoveryBlocked ? ["error":warning] : Message(), nil); return }
                let start = min(points.count, max(0, input["since"] as? Int ?? 0))
                let end = min(start + 512, points.count)
                reply(["meta": m, "error": warning, "more": end < points.count,
                       "points": Array(points[start..<end])], nil)
            case "pause":
                try pause()
                reply(meta, nil)
            case "discard":
                guard !active, let id = input["sessionId"] as? String, id == meta?["id"] as? String else {
                    throw AppError("Pause this recording before clearing it.")
                }
                try FileManager.default.removeItem(at: descriptor)
                try? FileManager.default.removeItem(at: path)
                meta = nil
                points = []
                latest = nil
                boundary = false
                warning = ""
                counter=RideCounter()
                changed?()
                reply(nil, nil)
            case "start", "resume", "locate":
                if recoveryBlocked && op != "locate" {throw AppError(warning)}
                if gps.authorizationStatus == .notDetermined {
                    guard pending == nil else { throw AppError("Finish the location request first.") }
                    pending = (op, input, reply)
                    gps.requestWhenInUseAuthorization()
                    return
                }
                guard [.authorizedAlways, .authorizedWhenInUse].contains(gps.authorizationStatus) else {
                    throw AppError("Allow OpenSlopes to use your location in Settings and try again.")
                }
                guard gps.accuracyAuthorization == .fullAccuracy else {
                    throw AppError("Enable Precise Location for OpenSlopes to record individual runs.")
                }
                if op == "locate" {
                    guard locate == nil else { throw AppError("Already finding your location.") }
                    locate = reply
                    locateTimeout = .scheduledTimer(withTimeInterval: 25, repeats: false) { [weak self] _ in
                        self?.locate?(nil, "No GPS fix yet. Try again outside.")
                        self?.locate = nil
                    }
                    if !active { gps.requestLocation() }
                    return
                }
                let previous=meta
                if op == "start" {
                    guard meta == nil, var m = input["meta"] as? Message else {
                        throw AppError("An unsaved recording already exists.")
                    }
                    try Data().write(to: path, options: [.atomic, .completeFileProtectionUntilFirstUserAuthentication])
                    points = []
                    counter=RideCounter()
                    minTime=now()
                    m["start"] = minTime
                    meta = m
                    boundary = false
                } else {
                    guard let time = (meta?["pausedAt"] as? NSNumber)?.int64Value, time > 0 else {
                        throw AppError("No paused recording.")
                    }
                    let already = (meta?["pausedMs"] as? NSNumber)?.int64Value ?? 0
                    minTime=now()
                    meta?["resumedAt"] = minTime
                    meta?["pausedMs"] = already + max(0, minTime - time)
                    meta?["pausedAt"] = 0
                    boundary = true
                }
                do { try persist() } catch {
                    meta=previous
                    throw error
                }
                warning = ""
                latest = nil
                gps.allowsBackgroundLocationUpdates = true
                #if os(iOS)
                gps.showsBackgroundLocationIndicator = true
                #endif
                gps.startUpdatingLocation()
                changed?()
                reply(meta, nil)
            default: throw AppError("Unknown recording action.")
            }
        } catch { reply(nil, error.localizedDescription) }
    }

    func pause() throws {
        if active {
            gps.stopUpdatingLocation()
            gps.allowsBackgroundLocationUpdates = false
            meta?["pausedAt"] = now()
            latest = nil
            changed?()
            try persist()
        }
    }

    func locationManagerDidChangeAuthorization(_ manager: CLLocationManager) {
        if let (action,input,reply) = pending, gps.authorizationStatus != .notDetermined {
            pending = nil
            handle(action, input, reply)
        }
        if active && [.denied, .restricted].contains(gps.authorizationStatus) {
            warning = "Location permission was removed."
            try? pause()
        }
    }

    func locationManager(_ manager: CLLocationManager, didUpdateLocations locations: [CLLocation]) {
        for fix in locations where fix.horizontalAccuracy >= 0 {
            let time = Int64(fix.timestamp.timeIntervalSince1970 * 1000)
            var p: Message = ["lat": fix.coordinate.latitude, "lon": fix.coordinate.longitude,
                              "t": time, "acc": fix.horizontalAccuracy]
            if fix.verticalAccuracy >= 0 && fix.verticalAccuracy <= 75 && (-600...10000).contains(fix.altitude) { p["z"] = fix.altitude }
            if fix.speed >= 0 && fix.speedAccuracy >= 0 && fix.speedAccuracy < 5 { p["v"] = fix.speed }
            if fix.course >= 0 {p["heading"] = fix.course}
            if let once = locate, time >= now() - 15000 {
                locateTimeout?.invalidate()
                locate = nil
                once(p, nil)
            }
            guard active, time >= minTime - 1000, time <= now()+5000 else { continue }
            guard fix.horizontalAccuracy <= 60 else { warning = "Weak signal. Waiting for GPS."; continue }
            guard time > ((points.last?["t"] as? NSNumber)?.int64Value ?? 0) else { continue }
            if boundary { p["break"] = true }
            do {
                try RideJournal.append(p,to:path)
                points.append(p)
                counter.add(p)
                latest = p
                boundary = false
                warning = ""
                changed?()
            } catch {
                warning = "Failed to save GPS fixes. Check available storage."
                try? pause()
            }
        }
    }
    func locationManager(_ manager: CLLocationManager, didFailWithError error: Error) {
        if let once = locate {
            locateTimeout?.invalidate()
            locate = nil
            once(nil, error.localizedDescription)
        }
        if active { warning = "Waiting for GPS." }
    }
}
