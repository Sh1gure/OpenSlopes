import Foundation

@MainActor final class PhoneCompanion {
    private let link=PairLink()
    private let host:PhoneHost
    private var mountain:MountainSnapshot?
    private var current:DayPacket?
    private var last:RideStats?
    private var notified=Date.distantPast
    private var summary=[String:Message]()
    private let defaults=UserDefaults.standard
    var liveUpdate:((RideStats?)->Void)?
    var publishState:((Message)->Void)?
    init(_ host:PhoneHost){
        self.host=host
        host.onWatchRequest={ [weak self] value,reply in
            guard let self else {reply(nil,"Apple Watch is unavailable.");return}
            do {try self.request(value,reply)}catch{reply(nil,error.localizedDescription)}
        }
        host.onSnapshot={ [weak self] stats in
            guard let self else {return}
            let changed=stats?.id != self.last?.id || stats?.paused != self.last?.paused
            self.last=stats
            self.send(stats,force:changed)
            self.liveUpdate?(stats ?? host.watchStats)
        }
        host.onPreferences={ [weak self] options in
            guard let self else {return}
            if let name=options["name"] as? String,let area=options["areaId"] as? String {
                func when(_ key:String)->Date? {
                    guard let n=options[key] as? Double,n>0 else {return nil}
                    return Date(timeIntervalSince1970:n/1000)
                }
                self.mountain=MountainSnapshot(name:String(name.prefix(72)),area:area,updated:when("updated"),
                     temperature:options["temperature"] as? String,outlook:options["outlook"] as? String,
                     operations:options["operations"] as? String,checked:when("checked"),cs:self.defaults.bool(forKey:"cs"),
                     zone:options["zone"] as? String,expires:when("expires"))
            }
            self.send(self.host.recorder.snapshot(),force:true)
            self.liveUpdate?(self.host.live)
        }
        host.changeWatch={ [weak self] op,ride,sport in
            guard let self else {throw AppError("Apple Watch is unavailable.")}
            try await self.link.send(op,ride:ride,sport:sport)
        }
        link.onState={ [weak self] payload in
            guard let self else {return}
            WatchOptions.receive(payload)
            let current=(payload["stats"] as? Data).flatMap{try? JSONDecoder().decode(RideStats.self,from:$0)}
            let prior=host.watchStats
            host.watchStats=current?.watch==true && current?.finished==false ? current:nil
            self.liveUpdate?(host.live)
            self.update(force:prior?.id != host.watchStats?.id || prior?.paused != host.watchStats?.paused)
        }
        link.control={ [weak self] m,reply in
            Task { @MainActor in
                guard let self,let op=m["op"] as? String,["start","resume","pause","finish"].contains(op) else {
                    reply(nil,"Unknown recording action.");return
                }
                do {
                    try await self.host.control(op,ride:m["ride"] as? String,sport:m["sport"] as? String,localOnly:true)
                    reply(nil,nil)
                } catch {reply(nil,error.localizedDescription)}
            }
        }
        link.onIncoming={ [weak self] key in
            guard let self else {return}
            if self.current?.key==key {self.current=nil}
            self.summary.removeValue(forKey:key)
            if !key.hasSuffix(".safe"),host.watchStats?.id==DayPacket.day(key) {
                host.watchStats=nil
                self.liveUpdate?(host.live)
            }
            self.update(force:true)
            let cs=self.defaults.bool(forKey:"cs")
            let text=key.hasSuffix(".safe") ? (cs ? "Záložní kopie z hodinek je připravena.":"Watch safety copy received.") :
                (cs ? "Záznam z hodinek je připraven ke kontrole.":"Watch recording ready for review.")
            host.show(["notice":text])
            host.services.send(text,key:"watch")
        }
        link.notice={text in host.show(["notice":text])}
        link.stateChange={ [weak self] in self?.update() }
        link.activate()
    }
    private func send(_ stats:RideStats?,force:Bool){
        var info=WatchOptions.snapshot()
        for field in ["sport","units","cs","areaId","cat","remind","drive"] {
            info[field]=defaults.object(forKey:field)
        }
        if let mountain {info["mountain"]=try? JSONEncoder().encode(mountain)}
        link.publish(stats,extra:info,force:force)
    }
    private func update(force:Bool=false) {
        if !force && Date().timeIntervalSince(notified)<0.4 {return}
        notified=Date()
        publishState?(info())
    }
    private func info()->Message {
        let keys=DayPacket.list("incoming")
        summary=summary.filter{keys.contains($0.key)}
        for key in keys where summary[key]==nil {
            if let packet=try? load(key){summary[key]=packet.summary}
        }
        var result:Message=["installed":link.installed,"reachable":link.reachable,"ready":link.ready,
            "progress":link.progress,"options":WatchOptions.snapshot(),"pending":keys.compactMap{summary[$0]}]
        if let s=host.watchStats {
            var detail:Message=["ride":s.id,"sport":s.sport,"paused":s.paused,
                "time":s.clock,"at":s.at.timeIntervalSince1970*1000,"runs":s.runs,
                "distance":s.length,"vertical":s.vertical,"fixes":s.fixes]
            if let battery=s.battery {detail["battery"]=battery}
            result["live"]=detail
        }
        return result
    }
    private func load(_ key:String)throws -> DayPacket {
        if let current,current.key==key {return current}
        let data=try Data(contentsOf:DayPacket.file(key,folder:"incoming"),options:.mappedIfSafe)
        let packet=try DayPacket(key,from:data)
        current=packet
        return packet
    }
    private func take(_ key:String){
        var receipts=defaults.stringArray(forKey:"watchReceipts") ?? []
        receipts.append(key)
        defaults.set(Array(receipts.suffix(300)),forKey:"watchReceipts")
        DayPacket.erase(key,folder:"incoming")
        current=nil
        update(force:true)
    }
    private func request(_ m:Message,_ reply:@escaping Reply)throws {
        let key=m["key"] as? String ?? ""
        switch m["method"] as? String {
        case "status":reply(info(),nil)
        case "control":
            guard let op=m["command"] as? String,["start","resume","pause","finish","handoff","retry"].contains(op) else {
                throw AppError("Unknown recording action.")
            }
            if op=="start" && host.recorder.rideID != nil {throw AppError("Finish your current recording first.")}
            Task {
                do {
                    try await link.send(op,ride:m["ride"] as? String,sport:m["sport"] as? String)
                    reply(info(),nil)
                } catch {reply(nil,error.localizedDescription)}
            }
        case "read":
            guard DayPacket.list("incoming").contains(key) else {throw AppError("Transfer changed. Reopen Apple Watch.")}
            reply(try load(key).page(at:m["index"] as? Int ?? 0),nil)
        case "continue":
            guard key.hasSuffix(".handoff"),DayPacket.list("incoming").contains(key) else {throw AppError("Invalid transfer.")}
            try host.recorder.accept(load(key),store:host.services.heart,keepHeart:m["keepHeart"] as? Bool==true)
            take(key)
            reply(["id":DayPacket.day(key)],nil)
        case "clear":
            guard DayPacket.valid(key) else {throw AppError("Invalid transfer.")}
            take(key)
            reply(info(),nil)
        default:throw AppError("Unknown watch action.")
        }
    }
}
