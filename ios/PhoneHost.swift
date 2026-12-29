import UIKit
import CoreSpotlight

/// One journal per process. Shortcuts and the WebView always address the
/// same recorder, even when iOS delivers a command before the page is ready.
@MainActor final class PhoneHost {
    static let shared=PhoneHost()
    let recorder=Recording()
    lazy var services=PhoneServices(recorder)
    private let defaults=UserDefaults.standard
    private var queue=[Message]()
    private var loaded=false
    var deliver:((Message)->Void)?
    var onRadioUpdate:(()->Void)?
    var onSnapshot:((RideStats?)->Void)?
    var changeWatch:((String,String?,String?) async throws -> Void)?
    var watchStats:RideStats?
    var onPreferences:((Message)->Void)?
    var onWatchRequest:((Message,@escaping Reply)->Void)?
    var live:RideStats? {recorder.snapshot() ?? watchStats}
    private init(){
        recorder.changed={ [weak self] in self?.changed() }
    }
    func changed(){
        services.recordingChanged()
        onRadioUpdate?()
        onSnapshot?(recorder.snapshot())
    }
    func prepare(){
        loaded=false
        services.onMessage={ [weak self] text in self?.show(["notice":text]) }
        changed()
    }
    func ready() -> Message? {
        loaded=true
        guard !queue.isEmpty else {return nil}
        let first=queue.removeFirst()
        if !queue.isEmpty {
            DispatchQueue.main.asyncAfter(deadline:.now()+0.4){[weak self] in
                guard let self else {return}
                let waiting=queue;queue.removeAll()
                for command in waiting {show(command)}
            }
        }
        return first
    }
    func show(_ m:Message) {
        if loaded,let deliver {deliver(m)}
        else {
            if queue.count>=6 {queue.removeFirst()}
            queue.append(m)
        }
    }
    func preferences(_ m:Message){
        for key in ["units","sport","areaId","cat","drive","remind","liveActivity"] {
            if let value=m[key],value is String || value is NSNumber {defaults.set(value,forKey:key)}
        }
        WatchOptions.receive(m)
        onPreferences?(m)
    }
    func open(_ url:URL) -> Bool {
        guard url.scheme=="openslopes",let host=url.host else {return false}
        switch host {
        case "join":
            guard url.absoluteString.utf8.count<=12030,url.fragment?.hasPrefix("OS2.")==true else {return false}
            // A link only opens the review sheet. It cannot grant permissions.
            show(["join":url.absoluteString])
        case "record":show(["action":"record"])
        case "watch":show(["action":"watch"])
        case "conditions","resort":
            let id=url.lastPathComponent
            guard id.range(of:"\\A[a-f0-9]{10}\\z",options:.regularExpression) != nil else {return false}
            show(["action":host,"area":id])
        default:return false
        }
        return true
    }
    private func local(_ op:String,_ data:Message=[:]) async throws {
        try await withCheckedThrowingContinuation { (reply:CheckedContinuation<Void,Error>) in
            recorder.handle(op,data){ _,error in
                if let error {reply.resume(throwing:AppError(error))}
                else {reply.resume()}
            }
        }
    }
    func control(_ op:String, ride:String?=nil, sport:String?=nil, localOnly:Bool=false) async throws {
        if !localOnly && recorder.rideID==nil &&
            (watchStats != nil || op=="start" && defaults.bool(forKey:"preferWatch")) {
            guard let changeWatch else {throw AppError("Open OpenSlopes on your Watch first.")}
            try await changeWatch(op,ride ?? watchStats?.id,sport)
            show(["action":"watch"])
            return
        }
        if let ride,recorder.rideID != ride {throw AppError("Recording changed. Reopen OpenSlopes.")}
        switch op {
        case "start":
            if recorder.rideID==nil {try await local("start",["meta":recorder.descriptor(sport:sport)])}
        case "resume":
            guard recorder.isPaused else {throw AppError("No paused recording.")}
            try await local("resume")
        case "pause","finish":
            guard recorder.rideID != nil else {throw AppError("Start a recording first.")}
            try recorder.pause()
        default:throw AppError("Unknown recording action.")
        }
        if let id=recorder.rideID {show(["action":op=="finish" ? "finish":"record","ride":id])}
    }
}
