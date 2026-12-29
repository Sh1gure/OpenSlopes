import Foundation

/// One GPS record per line. A crash or exhausted storage can interrupt the last
/// write. Leave the original bytes intact and keep the first resumed fix separate.
struct RideJournal {
    private(set) var points:[Message]=[]
    private(set) var skipped=0

    init(_ raw:Data) {
        var gap=false
        var previous:Int64=0
        for line in raw.split(separator:10) {
            guard var p=try? JSONSerialization.jsonObject(with:line) as? Message,
                  let time=(p["t"] as? NSNumber)?.int64Value,time>previous,time<253402300800000,
                  let lat=p["lat"] as? Double,abs(lat)<=90,
                  let lon=p["lon"] as? Double,abs(lon)<=180,
                  p["z"] == nil || (-600...10000).contains(p["z"] as? Double ?? .nan),
                  p["acc"] == nil || (0...60).contains(p["acc"] as? Double ?? .nan)
            else {
                skipped+=1
                gap=true
                continue
            }
            if gap { p["break"]=true }
            gap=false
            previous=time
            points.append(p)
        }
    }

    static func append(_ fix:Message,to path:URL) throws {
        var data=Data()
        // The last byte on disk might be part of a truncated JSON object.
        // An extra separator on resume is harmless for whole lines as well.
        if fix["break"] as? Bool == true { data.append(10) }
        data.append(try JSONSerialization.data(withJSONObject:fix))
        data.append(10)
        let file=try FileHandle(forWritingTo:path)
        defer { try? file.close() }
        try file.seekToEnd()
        try file.write(contentsOf:data)
    }
}
