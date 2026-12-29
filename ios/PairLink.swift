import Foundation
import WatchConnectivity

/// Only Apple's paired-device channel is used here. Latest controls and
/// display values are separate from receipts and durable day transfers.
final class PairLink:NSObject,WCSessionDelegate {
    private let session:WCSession? = WCSession.isSupported() ? .default : nil
    private var last=[String:Any]()
    private var nextState=Date.distantPast
    private var received=Date.distantPast
    private var priorReach=false
    private var inFlight:String?
    private var partial: (key:String,body:Data)?
    private var lastSend=Date.distantPast
    var notice: ((String)->Void)?
    var stateChange: (()->Void)?
    var onState: ((Message)->Void)?
    var control: ((Message,@escaping Reply)->Void)?
    var onIncoming: ((String)->Void)?
    var receivedFile: ((String)->Void)?
    private(set) var progress=0.0
    var queue:[String] {DayPacket.list("outgoing")}
    var ready:Bool {session?.activationState == .activated}
    var reachable:Bool {ready && session?.isReachable==true}
    var installed:Bool {
        guard ready,let session else {return false}
        #if os(iOS)
        return session.isPaired && session.isWatchAppInstalled
        #else
        return session.isCompanionAppInstalled
        #endif
    }
    func activate(){
        guard let session else {return}
        session.delegate=self
        session.activate()
    }
    func send(_ op:String, ride:String?=nil, sport:String?=nil) async throws {
        guard reachable,let session else {throw AppError("Open OpenSlopes on both devices and try again.")}
        var data:Message=["op":op]
        if let ride {data["ride"]=ride}
        if let sport {data["sport"]=sport}
        try await withCheckedThrowingContinuation { (reply:CheckedContinuation<Void,Error>) in
            session.sendMessage(data,replyHandler:{ [weak self] answer in
                DispatchQueue.main.async { [weak self] in
                    guard answer["ok"] as? Bool==true else {
                        reply.resume(throwing:AppError(answer["error"] as? String ?? "Could not change the recording."))
                        return
                    }
                    // Do not wait for a separate, coalesced context delivery to
                    // learn whether Start, Pause or Resume actually succeeded.
                    if let state=answer["state"] as? Message {self?.accept(state)}
                    reply.resume()
                }
            },errorHandler:{_ in reply.resume(throwing:AppError("Open OpenSlopes on both devices and try again."))})
        }
    }
    func publish(_ stats:RideStats?,extra:Message=[:],force:Bool=false){
        guard force || Date()>=nextState else {return}
        nextState=Date().addingTimeInterval(6)
        var value=extra
        value["stamp"]=Date().timeIntervalSince1970
        if let stats {value["stats"]=try? JSONEncoder().encode(stats)}
        last=value
        syncState()
    }
    private func syncState(){
        guard ready,let session,!last.isEmpty else {return}
        // Installation metadata can lag a successful live connection on
        // initial pairing. WCSession still addresses only the paired app.
        if installed {try? session.updateApplicationContext(last)}
        if reachable {session.sendMessage(["state":last],replyHandler:nil,errorHandler:{_ in})}
    }
    private func accept(_ state:Message) {
        guard let stamp=state["stamp"] as? Double else {return}
        let at=Date(timeIntervalSince1970:stamp)
        guard at>received else {return}
        received=at
        onState?(state)
    }
    func enqueue(_ data:Data,key:String)throws {
        try DayPacket.save(data,to:key,folder:"outgoing")
        if !key.hasSuffix(".safe"){
            DayPacket.erase(DayPacket.day(key)+".safe",folder:"outgoing")
        }
        progress=0;lastSend = .distantPast
        stateChange?()
        retry()
    }
    func retry(){
        guard installed || reachable,let session,let key=queue.first,inFlight==nil,
              Date().timeIntervalSince(lastSend)>5,
              let file=try? DayPacket.file(key,folder:"outgoing") else {return}
        lastSend=Date()
        if reachable {
            guard let raw=try? Data(contentsOf:file,options:.mappedIfSafe) else {return}
            inFlight=key
            sendChunk(key,raw,at:0)
        } else if !session.outstandingFileTransfers.contains(where:{$0.file.metadata?["key"] as? String==key}){
            session.transferFile(file,metadata:["key":key])
        }
    }
    private func sendChunk(_ key:String,_ raw:Data,at offset:Int){
        guard inFlight==key else {return}
        guard reachable,let session else {inFlight=nil;return}
        let end=min(raw.count,offset+DayPacket.chunk)
        session.sendMessage(["packet":key,"offset":offset,"total":raw.count,"data":raw.subdata(in:offset..<end)],replyHandler:{[weak self] value in
            DispatchQueue.main.async { [weak self] in
                guard let self,inFlight==key else {return}
                if value["saved"] as? Bool==true {acknowledge(key);return}
                guard end<raw.count,value["next"] as? Int==end else {
                    inFlight=nil;notice?("Transfer paused. Your copy is safe.");return
                }
                progress=Double(end)/Double(raw.count)
                stateChange?()
                sendChunk(key,raw,at:end)
            }
        },errorHandler:{[weak self] _ in
            DispatchQueue.main.async{self?.inFlight=nil;self?.stateChange?()}
        })
    }
    private func acknowledge(_ key:String) {
        guard DayPacket.valid(key) else {return}
        if inFlight==key {inFlight=nil}
        DayPacket.erase(key,folder:"outgoing")
        progress=1
        receivedFile?(key)
        stateChange?()
        lastSend = .distantPast
        retry()
    }
    private func acceptChunk(_ key:String,_ message:Message) -> Message {
        #if os(iOS)
        guard DayPacket.valid(key),let offset=message["offset"] as? Int,
              let total=message["total"] as? Int,(1...DayPacket.maxBytes).contains(total),
              let chunk=message["data"] as? Data,chunk.count<=DayPacket.chunk else {return [:]}
        if offset==0 {partial=(key,Data())}
        guard partial?.key==key,partial?.body.count==offset else {return [:]}
        partial?.body.append(chunk)
        let end=offset+chunk.count
        progress=Double(end)/Double(total)
        stateChange?()
        if end<total {return ["next":end]}
        defer {partial=nil}
        if end==total,let raw=partial?.body,retain(raw,key:key){return ["saved":true]}
        #endif
        return [:]
    }
    private func retain(_ raw:Data,key:String)->Bool {
        #if os(iOS)
        do{
            _=try DayPacket(key,from:raw)
            let done=UserDefaults.standard.stringArray(forKey:"watchReceipts") ?? []
            let id=DayPacket.day(key)
            if done.contains(key) || (key.hasSuffix(".safe") &&
                (done.contains(id+".day") || done.contains(id+".handoff") ||
                 DayPacket.list("incoming").contains(where:{DayPacket.day($0)==id && !$0.hasSuffix(".safe")}))) {return true}
            try DayPacket.save(raw,to:key,folder:"incoming")
            if !key.hasSuffix(".safe"){DayPacket.erase(id+".safe",folder:"incoming")}
            onIncoming?(key)
            return true
        } catch {notice?("Could not save an incoming recording.");return false}
        #else
        return false
        #endif
    }
    func session(_ session:WCSession,activationDidCompleteWith state:WCSessionActivationState,error:Error?){
        DispatchQueue.main.async { [weak self] in
            guard let self,state == .activated else {return}
            accept(session.receivedApplicationContext)
            syncState();stateChange?();retry()
        }
    }
    #if os(iOS)
    func sessionDidBecomeInactive(_ session:WCSession){DispatchQueue.main.async{[weak self] in self?.stateChange?()}}
    func sessionDidDeactivate(_ session:WCSession){
        DispatchQueue.main.async{[weak self] in
            self?.received = .distantPast
            self?.onState?([:])
            session.activate()
        }
    }
    func sessionWatchStateDidChange(_ session:WCSession){
        DispatchQueue.main.async{[weak self] in self?.syncState();self?.stateChange?()}
    }
    #endif
    func sessionReachabilityDidChange(_ session:WCSession){
        DispatchQueue.main.async{ [weak self] in
            guard let self else {return}
            if priorReach != reachable {priorReach=reachable;syncState()}
            stateChange?();retry()
        }
    }
    func session(_ session:WCSession,didReceiveApplicationContext data:Message) {
        DispatchQueue.main.async{[weak self] in self?.accept(data)}
    }
    func session(_ session:WCSession,didReceiveMessage message:Message){
        guard let state=message["state"] as? Message else {return}
        DispatchQueue.main.async{[weak self] in self?.accept(state)}
    }
    func session(_ session:WCSession,didReceiveMessage message:Message,replyHandler:@escaping(Message)->Void){
        DispatchQueue.main.async{[weak self] in
            guard let self else {replyHandler([:]);return}
            if let key=message["packet"] as? String {replyHandler(acceptChunk(key,message));return}
            guard let control=self.control else {replyHandler([:]);return}
            control(message){_,error in
                if let error {replyHandler(["error":error]);return}
                // Same coordinate-free snapshot as publish(). The timestamp
                // lets the recipient discard out-of-order duplicates.
                replyHandler(["ok":true,"state":self.last])
            }
        }
    }
    func session(_ session:WCSession,didReceive file:WCSessionFile){
        guard let key=file.metadata?["key"] as? String,DayPacket.valid(key),
              let size=(try? file.fileURL.resourceValues(forKeys:[.fileSizeKey]).fileSize),size<=DayPacket.maxBytes,
              let raw=try? Data(contentsOf:file.fileURL) else {return}
        DispatchQueue.main.async{[weak self] in
            if self?.retain(raw,key:key)==true {session.transferUserInfo(["receipt":key])}
        }
    }
    func session(_ session:WCSession,didReceiveUserInfo userInfo:Message){
        if let id=userInfo["receipt"] as? String {DispatchQueue.main.async{[weak self] in self?.acknowledge(id)}}
    }
    func session(_ session:WCSession,didFinish fileTransfer:WCSessionFileTransfer,error:Error?) {
        DispatchQueue.main.async{[weak self] in self?.stateChange?()}
    }
}
