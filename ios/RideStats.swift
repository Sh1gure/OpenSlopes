import Foundation

// Small, coordinate-free snapshot for the lock screen, paired controls and
// complications. The logbook recomputes final totals from the original GPS.
struct RideStats: Codable, Hashable {
    var id = ""
    var watch = false
    var started: Date = .distantPast
    var at: Date = .distantPast
    var elapsed: TimeInterval = 0
    var paused = false
    var finished = false
    var miles = false
    var cs = false
    var sport = "ski"
    var runs = 0
    var drop: Double = 0
    var distance: Double = 0
    var speed: Double = 0
    var current: Double = 0
    var previous: Double = 0
    var lastLength: Double = 0
    var currentLength: Double = 0
    var fixes = 0
    var fixTime: Date?
    var battery: Int?
    var vertical: String {height(drop)}
    var length: String {kilometres(distance)}
    var timerStart: Date {at.addingTimeInterval(-elapsed)}
    var stale: Bool { fixTime == nil || Date().timeIntervalSince(fixTime!) > 35 }
    var clock: String {
        let t = Int(max(0,elapsed))
        return String(format:"%d:%02d:%02d", t / 3600, t / 60 % 60, t % 60)
    }
    var velocity: String { "\(Int((speed * (miles ? 2.23694 : 3.6)).rounded())) " + (miles ? "mph" : "km/h") }
    func height(_ metres: Double) -> String {
        "\(Int((metres * (miles ? 3.28084 : 1)).rounded())) " + (miles ? "ft" : "m")
    }
    func kilometres(_ metres: Double) -> String {
        let locale = Locale(identifier: cs ? "cs_CZ" : "en_US")
        return String(format:"%.2f",locale:locale,metres/(miles ? 1609.344 : 1000)) + (miles ? " mi" : " km")
    }
    func label(_ en:String, _ cz:String) -> String {cs ? cz : en}
}

struct MountainSnapshot: Codable, Hashable {
    var name: String
    var area: String
    var updated: Date?
    var temperature: String?
    var outlook: String?
    var operations: String?
    var checked: Date?
    var cs: Bool
    var zone: String?
    var expires: Date?
    var forecastLimit:Date? {
        guard let updated,let zone,let tz=TimeZone(identifier:zone) else {return nil}
        var local=Calendar(identifier:.gregorian)
        local.timeZone=tz
        guard let midnight=local.dateInterval(of:.day,for:updated)?.end else {return nil}
        return min(midnight,updated.addingTimeInterval(12*3600))
    }
    var operationsLimit:Date? {
        checked.map{min($0.addingTimeInterval(1800),expires ?? .distantFuture)}
    }
    func forecastFresh(at now:Date)->Bool {
        guard let updated,let end=forecastLimit else {return false}
        return now>=updated && now<end
    }
    func operationsFresh(at now:Date)->Bool {
        guard let checked,let end=operationsLimit else {return false}
        return now>=checked && now<end
    }
    var forecastValid:Bool {forecastFresh(at:Date())}
    var operationsValid:Bool {operationsFresh(at:Date())}
}

// Controls can be adjusted on either paired device, including while offline.
// A delayed state packet never overwrites a newer change from the other wrist.
enum WatchOptions {
    static let keys=["batteryCopy","preferWatch","wearLock"]
    static func snapshot()->[String:Any]{
        let d=UserDefaults.standard
        var state:[String:Any]=["watchOptionsAt":d.double(forKey:"watchOptionsAt")]
        for k in keys {state[k]=d.bool(forKey:k)}
        return state
    }
    static func receive(_ state:[String:Any]){
        let d=UserDefaults.standard
        guard let at=state["watchOptionsAt"] as? Double,at>d.double(forKey:"watchOptionsAt"),
              at<=Date().timeIntervalSince1970*1000+120000 else {return}
        d.set(at,forKey:"watchOptionsAt")
        for key in keys {if let enabled=state[key] as? Bool {d.set(enabled,forKey:key)}}
    }
}

struct RideCounter {
    private var anchor: (lat:Double,lon:Double,z:Double?,accuracy:Double,time:Int64)?
    private var previous: Int64 = 0
    private var reacquireUntil: Int64 = 0
    private var lastMeasured = 0.0
    private var path = 0.0, start = 0.0
    private var high: Double?, low: Double?
    private var atHigh = 0.0, atLow = 0.0
    private var distance = 0.0, vertical = 0.0
    private var direction = 0, count = 0
    private var lastDrop = 0.0, lastLength = 0.0, speed = 0.0
    private var running: Bool {direction < 0 && path-start >= 20}
    private var descent: Double {(high ?? 0)-(low ?? 0)}

    mutating func add(_ point:[String:Any]) {
        guard let t=(point["t"] as? NSNumber)?.int64Value, t>previous,
              let lat=point["lat"] as? Double, let lon=point["lon"] as? Double else {return}
        let z=point["z"] as? Double, acc=point["acc"] as? Double ?? 4
        let measured=point["v"] as? Double
        var split=point["break"] as? Bool == true
        // Resume can report the exact old location with an updated clock.
        // Treat an inconsistent first movement as a new anchor.
        if let a=anchor, split || t<=reacquireUntil {
            let dx=((lon-a.lon+540).truncatingRemainder(dividingBy:360)-180)*cos((lat+a.lat)*Double.pi/360)
            let d=hypot(dx,lat-a.lat)*111195.08
            if split {
                reacquireUntil=d<=0.25 ? t+12000 : 0
            } else if d>0.25 {
                let dt=Double(t-previous)/1000
                if let measured,measured>=0,dt<=6 {
                    let limit=max(32,a.accuracy+acc+12,2*max(measured,lastMeasured)*dt+8)
                    split=d>limit
                }
                reacquireUntil=0
            }
        }
        lastMeasured=measured ?? 0
        if let a=anchor, t-previous <= 90000, !split {
            let dt=Double(t-a.time)/1000
            let dx=((lon-a.lon+540).truncatingRemainder(dividingBy:360)-180)*cos((lat+a.lat)*Double.pi/360)
            let d=hypot(dx,lat-a.lat)*111195.08
            let noise=max(1.6,min(14,(a.accuracy+acc)*0.32))
            guard d<=dt*65+4 else {return}
            previous=t
            if d>0.25 && d<noise && dt<6 {return}
            speed=0
            if d>=noise && d/dt>=0.75 {
                let rise=min(d,abs((a.z ?? z ?? 0)-(z ?? a.z ?? 0)))
                let step=hypot(d,rise)
                speed=min(65,step/dt)
                path+=step
                update(z)
            }
        } else {
            if running {remember(path-start)}
            else if direction==0 {distance+=path-start}
            path=0;start=0;atHigh=0;atLow=0;direction=0;speed=0
            high=z;low=z
        }
        anchor=(lat,lon,z,acc,t)
        previous=t
    }
    private mutating func update(_ z:Double?) {
        guard let z else {return}
        if high==nil || z>high! {high=z;atHigh=path}
        if low==nil || z<low! {low=z;atLow=path}
        if direction==0 && descent>=17 {direction=atHigh>atLow ? 1 : -1}
        if direction>0 && high!-z>=42 {
            direction = -1;start=atHigh;low=z;atLow=path
        } else if direction<0 && z-low!>=42 {
            remember(atLow-start)
            direction=1;start=atLow;high=z;atHigh=path
        }
    }
    private mutating func remember(_ length:Double) {
        guard length>=20 else {return}
        distance+=length;vertical+=descent;count+=1
        lastLength=length;lastDrop=descent
    }
    func write(_ value: inout RideStats) {
        value.runs=count+(running ? 1 : 0)
        value.current=running ? descent : 0
        value.currentLength=running ? path-start : 0
        value.previous=lastDrop
        value.lastLength=lastLength
        value.drop=vertical+value.current
        value.distance=distance+(direction<=0 ? path-start : 0)
        value.speed=value.paused || value.stale ? 0 : speed
    }
}
