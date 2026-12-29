import UIKit
import CoreBluetooth
import AVFoundation
import UserNotifications
import HealthKit

@MainActor final class PhoneServices {
    let recorder: Recording
    let heart = HeartSamples()
    let health = AppleHealth()
    lazy var monitor = HeartMonitor(recorder:recorder,store:heart)
    private var training:LiveTraining?
    private var collectPulse=false
    private let voice = AVSpeechSynthesizer()
    private let pulse = UIImpactFeedbackGenerator(style:.medium)
    private let messages = UNUserNotificationCenter.current()
    private let defaults=UserDefaults.standard
    private var nextVital=Date.distantPast
    private var wasPaused: Bool?
    private var lastRide:String?
    var onMessage: ((String)->Void)?
    var liveID:String? {training?.ride}
    init(_ recorder:Recording) {
        self.recorder=recorder
        UIDevice.current.isBatteryMonitoringEnabled=true
    }
    private var cs:Bool {defaults.bool(forKey:"cs")}
    private var capacity: Int64? {
        let home=FileManager.default.urls(for:.applicationSupportDirectory,in:.userDomainMask)[0]
        return try? home.resourceValues(forKeys:[.volumeAvailableCapacityForImportantUsageKey]).volumeAvailableCapacityForImportantUsage
    }
    func diagnostics() async -> Message {
        let device=UIDevice.current
        let bt:String
        switch CBManager.authorization {
        case .allowedAlways:bt="granted"
        case .notDetermined:bt="prompt"
        case .denied:bt="denied"
        default:bt="restricted"
        }
        let camera:String
        switch AVCaptureDevice.authorizationStatus(for:.video) {
        case .authorized:camera="granted"
        case .notDetermined:camera="prompt"
        case .denied:camera="denied"
        default:camera="restricted"
        }
        let notifications:String
        switch (await messages.notificationSettings()).authorizationStatus {
        case .authorized,.ephemeral:notifications="granted"
        case .provisional:notifications="limited"
        case .notDetermined:notifications="prompt"
        default: notifications="denied"
        }
        var result:Message=["location":recorder.locationState,"notifications":notifications,
            "bluetooth":bt,"camera":camera,"powerSave":ProcessInfo.processInfo.isLowPowerModeEnabled]
        if device.batteryLevel>=0{
            result["battery"]=Int((device.batteryLevel*100).rounded())
            result["charging"]=device.batteryState == .charging || device.batteryState == .full
        }
        if let n=capacity {result["freeBytes"]=n}
        return result
    }
    func feedback(_ m: Message) {
        if m["vibrate"] as? Bool == true {pulse.impactOccurred()}
        guard let text=m["text"] as? String,!text.isEmpty,text.count<=200 else {return}
        let message=AVSpeechUtterance(string:text)
        message.voice=AVSpeechSynthesisVoice(language:m["language"] as? String=="cs" ? "cs-CZ":"en-GB")
        voice.stopSpeaking(at:.immediate)
        voice.speak(message)
    }
    func authorizeReminders(_ m:Message) async throws {
        if m["enabled"] as? Bool == true {
            guard try await messages.requestAuthorization(options:[.alert,.sound]) else {
                throw AppError("Allow reminders in notification settings.")
            }
        } else {removeTimers()}
    }
    private func removeTimers(){
        messages.removePendingNotificationRequests(withIdentifiers:["pause","finish","fix"])
    }
    func send(_ text:String, title:String="OpenSlopes",key:String="",after:TimeInterval=0) {
        guard !text.isEmpty else {return}
        let content=UNMutableNotificationContent()
        content.title=title;content.body=text;content.sound = .default
        let tag=key.isEmpty ? UUID().uuidString : key
        let trigger=after>0 ? UNTimeIntervalNotificationTrigger(timeInterval:after,repeats:false):nil
        messages.add(UNNotificationRequest(identifier:tag,content:content,trigger:trigger),withCompletionHandler:nil)
    }
    func recordingChanged(){
        let meta=recorder.meta
        let changed=recorder.rideID != lastRide || recorder.isPaused != wasPaused
        if changed {
            removeTimers()
            wasPaused=recorder.isPaused;lastRide=recorder.rideID
            training?.pause(recorder.isPaused)
        }
        guard let meta,let stats=recorder.snapshot(),meta["remind"] as? Bool==true else {return}
        let finish=cs ? "Zkontrolujte záznam. Pokud jste skončili, uložte trasu.":"Check your recording. Finish when your day is over."
        if changed && stats.paused {
            send(cs ? "Jste ještě na horách? Záznam je pozastaven.":"Still on the mountain? Recording is paused.",key:"pause",after:1800)
        }
        guard !stats.paused else {return}
        if changed {
            send(finish,key:"finish",after:max(1,9*3600-stats.elapsed))
            nextVital = .distantPast
        }
        if Date()<nextVital {return}
        nextVital=Date().addingTimeInterval(60)
        // If fixes cease while the process sleeps, this request still fires.
        if !stats.stale || changed {send(finish,key:"fix",after:360)}
        let d=UIDevice.current
        if d.batteryLevel>=0 && d.batteryLevel<=0.2 && d.batteryState == .unplugged &&
           defaults.string(forKey:"batteryWarn") != stats.id {
            defaults.set(stats.id,forKey:"batteryWarn")
            send(cs ? "Slabá baterie. Připojte napájení nebo uložte trasu.":"Low battery. Connect power or save your recording soon.",key:"power")
        }
        if let n=capacity,n<50000000,defaults.string(forKey:"storageWarn") != stats.id {
            defaults.set(stats.id,forKey:"storageWarn")
            send(cs ? "Málo místa. Uložte si kopii trasy.":"Low storage. Free some space and save a copy.",key:"space")
        }
    }
    func healthRequest(_ m:Message) async throws -> Message {
        switch m["method"] as? String {
        case "status":
            var live=false
            if #available(iOS 26,*) {live=HKHealthStore.isHealthDataAvailable()}
            return ["available":HKHealthStore.isHealthDataAvailable(),"live":live,"pulse":collectPulse,"running":training?.ride ?? ""]
        case "open":
            if let url=URL(string:UIApplication.openSettingsURLString){await UIApplication.shared.open(url)}
            return [:]
        case "beginLive":
            guard #available(iOS 26,*),let id=recorder.activeID,id==m["ride"] as? String,training?.ride == nil else {
                throw AppError("Start a recording first.")
            }
            let active=LiveWorkout()
            active.onPulse={ [weak self] t,bpm in
                guard let self,recorder.activeID==id,(m["pulse"] as? Bool)==true else {return}
                if var point=try? heart.add(ride:id,at:t,bpm:bpm,source:"health"){
                    point["ride"]=id;monitor.callback?(point)
                }
            }
            active.onControl={ [weak self] paused in
                guard let self,recorder.rideID==id else {return}
                if paused {try? recorder.pause()}
                else if recorder.isPaused {recorder.handle("resume",[:]){_,_ in}}
            }
            active.onFailure={ [weak self] text in
                self?.monitor.callback?(["ride":id,"disconnected":true]);self?.onMessage?(text)
            }
            collectPulse=m["pulse"] as? Bool==true
            training=active
            do {try await active.begin(id:id,sport:recorder.snapshot()?.sport ?? "ski",includePulse:m["pulse"] as? Bool==true)}
            catch {training=nil;throw error}
            guard recorder.activeID==id else {
                try? await active.finish(save:false);training=nil;throw AppError("Start a recording first.")
            }
            return [:]
        case "endLive":
            defer {training=nil}
            try await training?.finish(save:m["save"] as? Bool==true)
            return [:]
        default:return try await health.handle(m)
        }
    }
}
