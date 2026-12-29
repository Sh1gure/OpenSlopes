import WatchKit
import SwiftUI
import HealthKit
import WidgetKit

@MainActor final class WatchHub:ObservableObject {
    static let shared=WatchHub()
    private let recorder=Recording()
    private let pulse=HeartSamples()
    private let link=PairLink()
    private var workout:LiveWorkout?
    private var remote:RideStats?
    private var previous:RideStats?
    private var refresh:Timer?
    private var nextReload=Date.distantPast
    private var nextCopy=Date.distantPast
    private var batterySaved=false
    private var device:WKInterfaceDevice { .current() }
    private let prefs=UserDefaults.standard
    @Published var live:RideStats?
    @Published var mountain:MountainSnapshot?=WidgetStore.mountain
    @Published var bpm:Int?
    @Published var calories:Int?
    @Published var lastBPM=Date.distantPast
    @Published var online=false
    @Published var queued=0
    @Published var progress=0.0
    @Published var busy=false
    @Published var message=""
    @Published var showFinish=false
    @Published var cs=false
    @Published var showMountain=false
    var low:Bool {device.batteryLevel>=0 && device.batteryLevel<=0.15 && device.batteryState == .unplugged}
    var canSend:Bool {(recorder.snapshot()?.fixes ?? 0) >= 2}
    func text(_ en:String,_ cz:String)->String {cs ? cz:en}
    var usePhone:Bool {online && !prefs.bool(forKey:"preferWatch")}

    private init(){
        cs=prefs.object(forKey:"cs") as? Bool ?? Locale.current.identifier.hasPrefix("cs")
        device.isBatteryMonitoringEnabled=true
        recorder.changed={ [weak self] in self?.update() }
        link.onState={ [weak self] payload in
            guard let self else {return}
            for key in ["units","cs","areaId","cat","remind","drive"] {
                if let value=payload[key] {self.prefs.set(value,forKey:key)}
            }
            WatchOptions.receive(payload)
            if let sport=payload["sport"] as? String,sport != self.prefs.string(forKey:"phoneSport") {
                self.prefs.set(sport,forKey:"sport")
                self.prefs.set(sport,forKey:"phoneSport")
            }
            self.cs=self.prefs.object(forKey:"cs") as? Bool ?? self.cs
            if let d=payload["mountain"] as? Data,let resort=try? JSONDecoder().decode(MountainSnapshot.self,from:d),resort != self.mountain{
                self.mountain=resort
                WidgetStore.mountain=resort
                WidgetCenter.shared.reloadAllTimelines()
            }
            let stats=(payload["stats"] as? Data).flatMap{try? JSONDecoder().decode(RideStats.self,from:$0)}
            self.remote=stats?.watch==false && stats?.finished==false ? stats:nil
            self.update(receiving:true)
        }
        link.stateChange={ [weak self] in self?.stateChanged() }
        link.notice={ [weak self] in self?.message=$0 }
        link.receivedFile={ [weak self] _ in
            guard let self else {return}
            self.message=self.text("On iPhone · review in Settings","Na iPhonu · zkontrolujte v nastavení")
            self.device.play(.success)
        }
        link.control={ [weak self] m,reply in
            guard let self,let op=m["op"] as? String else {reply(nil,"Unknown watch action.");return}
            Task { @MainActor in
                do{
                    if op != "start" && op != "retry" && self.recorder.rideID != m["ride"] as? String {
                        throw AppError("Recording changed. Reopen OpenSlopes.")
                    }
                    try await self.perform(op,sport:m["sport"] as? String)
                    reply(nil,nil)
                }catch{reply(nil,error.localizedDescription)}
            }
        }
        link.activate()
        if recorder.rideID != nil {message=text("Recovered · paused","Obnoveno · pozastaveno")}
        update(force:true);stateChanged()
        refresh=Timer.scheduledTimer(withTimeInterval:12,repeats:true){ [weak self] _ in
            Task { @MainActor in self?.tick() }
        }
    }
    private func stateChanged(){
        online=link.reachable;queued=link.queue.count;progress=link.progress
    }
    func tick() {
        stateChanged()
        if queued>0 {link.retry()}
        if live != nil {update()}
        if !busy,let id=recorder.rideID,canSend,low,!batterySaved,prefs.bool(forKey:"batteryCopy"),Date()>=nextCopy {
            do {
                let snapshot=try recorder.archive(samples:pulse.all(id),safety:true)
                try link.enqueue(snapshot,key:id+".safe")
                batterySaved=true
                message=text("Low battery · safety copy queued","Slabá baterie · kopie čeká")
                device.play(.notification)
            }catch{nextCopy=Date().addingTimeInterval(60);message=error.localizedDescription}
        }
    }
    func setOption(_ name:String,_ on:Bool){
        guard WatchOptions.keys.contains(name) else {return}
        prefs.set(on,forKey:name)
        prefs.set((Date().timeIntervalSince1970*1000).rounded(),forKey:"watchOptionsAt")
        update(force:true)
    }
    private func update(force:Bool=false,receiving:Bool=false){
        var stats=recorder.snapshot()
        if device.batteryLevel>=0 {stats?.battery=Int((device.batteryLevel*100).rounded())}
        let changed=previous?.id != stats?.id || previous?.paused != stats?.paused
        previous=stats
        if changed {
            workout?.pause(stats?.paused==true);bpm=nil
            if let stats,workout != nil {donateWristAction(paused:stats.paused)}
        }
        let before=live
        live=stats ?? remote
        if !receiving || changed {link.publish(stats,extra:WatchOptions.snapshot(),force:changed||force)}
        if live==nil && before?.watch==false {
            WidgetStore.stats=nil
            WidgetCenter.shared.reloadAllTimelines()
        }
        if let live,(before?.id != live.id || before?.paused != live.paused || force || Date()>=nextReload){
            WidgetStore.stats=live
            WidgetCenter.shared.reloadAllTimelines()
            nextReload=Date().addingTimeInterval(120)
        }
    }
    private func local(_ op:String,meta:Message=[:]) async throws {
        try await withCheckedThrowingContinuation { (reply:CheckedContinuation<Void,Error>) in
            recorder.handle(op,meta){_,error in
                if let error {reply.resume(throwing:AppError(error))}else{reply.resume()}
            }
        }
    }
    private func begin(_ sport:String?)async throws {
        guard recorder.rideID==nil, remote==nil else {throw AppError("An unsaved recording already exists.")}
        let descriptor=recorder.descriptor(sport:sport)
        try await local("start",meta:["meta":descriptor])
        bpm=nil;calories=nil;batterySaved=false
        guard let id=recorder.activeID else {return}
        if prefs.bool(forKey:"workout") {
            let session=LiveWorkout()
            let collect=prefs.bool(forKey:"pulse")
            session.onPulse={ [weak self] t,n in
                guard let self,collect,self.recorder.activeID==id else {return}
                do{
                    if try self.pulse.add(ride:id,at:t,bpm:n,source:"watch") != nil {
                        self.bpm=n;self.lastBPM=Date(timeIntervalSince1970:Double(t)/1000)
                    }
                }catch{self.message=self.text("Pulse storage unavailable","Tep nelze uložit")}
            }
            session.onEnergy={ [weak self] n in self?.calories=n }
            session.onFailure={ [weak self] _ in
                guard let self else {return}
                self.message=self.text("Workout ended · GPS only","Trénink skončil · pouze GPS")
            }
            session.onControl={ [weak self] pause in
                guard let self,self.recorder.rideID==id else {return}
                if pause {try? self.recorder.pause()}else if self.recorder.isPaused {self.recorder.handle("resume",[:]){_,_ in}}
            }
            workout=session
            do {
                try await session.begin(id:id,sport:live?.sport ?? "ski",includePulse:collect)
                donateWristAction(paused:recorder.isPaused)
            }
            catch {workout=nil;message=text("Health unavailable · GPS only","Zdraví nedostupné · pouze GPS")}
        }
        if prefs.bool(forKey:"wearLock") {
            try? await Task.sleep(nanoseconds:700_000_000)
            if recorder.activeID==id,WKApplication.shared().applicationState == .active {
                device.enableWaterLock()
                if !device.isWaterLockEnabled {message=text("Water Lock unavailable","Zámek proti vodě není dostupný")}
            }
        }
        device.play(.start);update(force:true)
    }
    private func end(_ op:String)async throws{
        guard let id=recorder.rideID else {throw AppError("Start a recording first.")}
        let discard=op=="discard",handoff=op=="handoff"
        if !discard && !canSend {throw AppError(text("Get two GPS fixes first.","Počkejte na dvě měření GPS."))}
        try recorder.pause()
        var summary=recorder.snapshot()
        summary?.finished=true
        if !discard {
            let raw=try recorder.archive(samples:pulse.all(id),handoff:handoff)
            try link.enqueue(raw,key:id+(handoff ? ".handoff":".day"))
            message=text("Sending to iPhone","Odesílám do iPhonu")
        }
        if let workout{
            do{try await workout.finish(save:!discard)}
            catch{message=text("Health save failed · GPS kept","Chyba ukládání do Zdraví · GPS zachována")}
            self.workout=nil
        }
        try await local("discard",meta:["sessionId":id])
        try? pulse.clear(id)
        WidgetStore.stats=discard ? nil:summary
        WidgetCenter.shared.reloadAllTimelines()
        bpm=nil;calories=nil;showFinish=false
        device.play(.stop)
        update(force:true);stateChanged()
    }
    func perform(_ op:String,sport:String?=nil)async throws{
        guard !busy else {throw AppError(text("Please wait.","Počkejte prosím."))}
        busy=true;message=""
        defer {busy=false}
        switch op {
        case "retry":link.retry();stateChanged()
        case "start":try await begin(sport)
        case "pause":try recorder.pause();device.play(.stop)
        case "resume":try await local("resume");device.play(.start)
        case "finish","handoff","discard":try await end(op)
        default:throw AppError("Unknown watch action.")
        }
        update(force:true)
    }
    func command(_ op:String,onPhone:Bool=false,sport:String?=nil){
        guard !busy else {return}
        Task {
            do {
                if onPhone {
                    busy=true
                    defer {busy=false}
                    try await link.send(op,ride:remote?.id,sport:sport)
                    if op=="finish" {message=text("Review on iPhone","Zkontrolujte na iPhonu")}
                }else{try await perform(op,sport:sport)}
            }catch{message=error.localizedDescription;device.play(.failure)}
        }
    }
    func dismissRemote(){
        if !link.reachable {remote=nil;update(force:true)}
    }
}
