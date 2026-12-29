import Foundation

// Kept outside the GPS journal and all logbook exports. Main queue only.
final class HeartSamples {
    private let folder = FileManager.default.urls(for:.applicationSupportDirectory,in:.userDomainMask)[0]
    private var current: String?
    private var samples = [Message]()
    private func path(_ ride:String) throws -> URL {
        guard ride.range(of:"\\A[a-zA-Z0-9_-]{8,80}\\z",options:.regularExpression) != nil else {
            throw AppError("Invalid day ID.")
        }
        return folder.appendingPathComponent("pulse-"+ride+".jsonl")
    }
    private func load(_ ride:String) throws {
        if current == ride {return}
        let url=try path(ride)
        let stored=FileManager.default.fileExists(atPath:url.path) ? try Data(contentsOf:url) : Data()
        samples=stored.split(separator:10).compactMap { try? JSONSerialization.jsonObject(with:$0) as? Message }
        current=ride
    }
    func read(_ ride:String,after:Int64) throws -> Message {
        try load(ride)
        let items=samples.lazy.filter {(($0["t"] as? NSNumber)?.int64Value ?? 0) > after}.prefix(1001)
        return ["samples":Array(items.prefix(1000)),"more":items.count>1000]
    }
    func all(_ ride:String) throws -> [Message] {
        try load(ride)
        return samples
    }
    func clear(_ ride:String) throws {
        let file=try path(ride)
        if FileManager.default.fileExists(atPath:file.path){try FileManager.default.removeItem(at:file)}
        if current == ride {current=nil;samples=[]}
    }
    @discardableResult
    func add(ride:String,at:Int64,bpm:Int,source:String) throws -> Message? {
        guard (20...250).contains(bpm) else {return nil}
        try load(ride)
        let previous=(samples.last?["t"] as? NSNumber)?.int64Value ?? 0
        guard at>previous else {return nil}
        let item:Message=["t":at,"bpm":bpm,"source":source]
        var file=try path(ride)
        if !FileManager.default.fileExists(atPath:file.path) {
            try Data().write(to:file,options:[.atomic,.completeFileProtectionUntilFirstUserAuthentication])
            var flags=URLResourceValues()
            flags.isExcludedFromBackup=true
            try file.setResourceValues(flags)
        }
        let handle=try FileHandle(forWritingTo:file)
        defer {try? handle.close()}
        var raw=try JSONSerialization.data(withJSONObject:item)
        raw.append(10)
        try handle.seekToEnd()
        try handle.write(contentsOf:raw)
        samples.append(item)
        return item
    }
}

enum HeartReading {
    static func decode(_ value:Data) -> Int? {
        let raw=Array(value.prefix(3))
        guard raw.count>=2,raw[0]&6 != 4 else {return nil}
        var n=Int(raw[1])
        if raw[0]&1 != 0 {
            guard raw.count>2 else {return nil}
            n |= Int(raw[2]) << 8
        }
        return (20...250).contains(n) ? n : nil
    }
}
