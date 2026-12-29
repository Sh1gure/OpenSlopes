import Foundation

typealias Message = [String: Any]
typealias Reply = (Any?, String?) -> Void

struct AppError: LocalizedError {
    let description: String
    init(_ text: String) { description = text }
    var errorDescription: String? { description }
}

/// A transfer is acknowledged only after the receiving phone has its own
/// protected, durable copy. All retries use the same (day,revision) key.
struct DayPacket {
    static let maxBytes=48*1024*1024
    static let chunk=32000
    static func folder(_ name:String) throws -> URL {
        var url=FileManager.default.urls(for:.applicationSupportDirectory,in:.userDomainMask)[0]
            .appendingPathComponent(name,isDirectory:true)
        try FileManager.default.createDirectory(at:url,withIntermediateDirectories:true)
        var flags=URLResourceValues()
        flags.isExcludedFromBackup=true
        try url.setResourceValues(flags)
        return url
    }
    static func valid(_ key:String)->Bool {
        key.range(of:"\\A[a-zA-Z0-9_-]{8,80}\\.(safe|day|handoff)\\z",options:.regularExpression) != nil
    }
    static func day(_ key:String)->String {String(key.prefix(while:{$0 != "."}))}
    static func file(_ key:String,folder name:String) throws -> URL {
        guard valid(key) else {throw AppError("Invalid transfer.")}
        return try folder(name).appendingPathComponent(key+".json")
    }
    static func list(_ name:String)->[String] {
        let keys=(try? FileManager.default.contentsOfDirectory(at:folder(name),includingPropertiesForKeys:nil)) ?? []
        return keys.filter{$0.pathExtension=="json"}.map{$0.deletingPathExtension().lastPathComponent}.filter(valid).sorted()
    }
    static func save(_ data:Data,to key:String,folder name:String) throws {
        guard !data.isEmpty,data.count<=maxBytes else {throw AppError("Transfer size limit exceeded.")}
        try data.write(to:file(key,folder:name),options:[.atomic,.completeFileProtectionUntilFirstUserAuthentication])
    }
    static func erase(_ key:String,folder name:String) {
        if let file=try? file(key,folder:name){try? FileManager.default.removeItem(at:file)}
    }

    // Freeze the safety copy without touching the live journal or its timer.
    static func encode(meta:Message,points:[Message],samples:[Message],at:Int64,handoff:Bool=false,safety:Bool=false)throws->Data{
        guard points.count>=2 else {throw AppError("Wait for two GPS fixes before finishing.")}
        var frozen=meta
        if safety && !handoff && (meta["pausedAt"] as? NSNumber)?.int64Value==0 {frozen["pausedAt"]=at}
        guard (frozen["pausedAt"] as? NSNumber)?.int64Value ?? 0 > 0,!(handoff && safety) else {
            throw AppError("Pause before transferring the recording.")
        }
        let data=try JSONSerialization.data(withJSONObject:["version":1,"meta":frozen,"points":points,
                                                            "heart":samples,"handoff":handoff])
        guard data.count<=maxBytes,points.count<=180000,samples.count<=180000 else {throw AppError("Transfer size limit exceeded.")}
        return data
    }

    let key:String
    let meta:Message
    let points:[Message]
    let heart:[Message]
    init(_ key:String,from data:Data)throws{
        let error=AppError("Invalid Apple Watch recording.")
        guard Self.valid(key),data.count<=Self.maxBytes,
              let value=try JSONSerialization.jsonObject(with:data) as? Message,
              value["version"] as? Int==1,let meta=value["meta"] as? Message,
              meta["id"] as? String==Self.day(key),
              value["handoff"] as? Bool==key.hasSuffix(".handoff"),
              let paused=(meta["pausedAt"] as? NSNumber)?.int64Value,paused>0,paused<253402300800000,
              ["ski","snowboard"].contains(meta["sport"] as? String ?? ""),
              let start=(meta["start"] as? NSNumber)?.int64Value,start>0,start<=paused,
              let points=value["points"] as? [Message], (2...180000).contains(points.count),
              let samples=value["heart"] as? [Message],samples.count<=180000 else {throw error}
        var previous=start-2000
        for p in points {
            guard let t=(p["t"] as? NSNumber)?.int64Value,t>previous,t<=paused+5000,
                  let lat=p["lat"] as? Double,abs(lat)<=90,let lon=p["lon"] as? Double,abs(lon)<=180
            else {throw error}
            if let z=p["z"] {guard let n=z as? Double,(-600...10000).contains(n) else {throw error}}
            if let acc=p["acc"] {guard let n=acc as? Double,(0...60).contains(n) else {throw error}}
            previous=t
        }
        self.key=key;self.meta=meta;self.points=points
        self.heart=samples.compactMap {v -> Message? in
            guard let t=(v["t"] as? NSNumber)?.int64Value,t>=start,t<=previous,
                  let bpm=v["bpm"] as? Int,(20...250).contains(bpm) else {return nil}
            return ["t":t,"bpm":bpm,"source":"watch"]
        }
    }
    var summary:Message {
        ["key":key,"id":Self.day(key),"start":meta["start"]!,"sport":meta["sport"]!,
         "fixes":points.count,"samples":heart.count,"area":meta["areaId"] as? String ?? "",
         "handoff":key.hasSuffix(".handoff"),"checkpoint":key.hasSuffix(".safe")]
    }
    func page(at i:Int)throws -> Message {
        let n=max(heart.count,points.count)
        guard i>=0,i<n else {throw AppError("Invalid transfer.")}
        let end=min(i+512,n)
        let fixes=Array(points[min(i,points.count)..<min(end,points.count)])
        let pulse=Array(heart[min(i,heart.count)..<min(end,heart.count)])
        return ["points":fixes,"samples":pulse,"next":end<n ? end:0,"meta":meta]
    }
}
