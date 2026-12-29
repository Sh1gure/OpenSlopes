import AppIntents
import Foundation

// LiveActivityIntent actions run in the app process, including taps on a
// locked screen. The extension has no recorder or access to the GPS journal.
private enum IntentFailure:LocalizedError {
    case unavailable
    var errorDescription:String? {"Open OpenSlopes to use this control."}
}
@MainActor private func direct(_ op:String,ride:String?=nil)async throws {
    #if APP_EXTENSION
    throw IntentFailure.unavailable
    #else
    try await PhoneHost.shared.control(op,ride:ride)
    #endif
}

struct StartRecording:LiveActivityIntent {
    static var title:LocalizedStringResource="Start a ski day"
    static var openAppWhenRun=true
    static var authenticationPolicy:IntentAuthenticationPolicy = .requiresAuthentication
    @MainActor func perform()async throws->some IntentResult {
        try await direct("start")
        return .result()
    }
}
struct PauseRecording:LiveActivityIntent {
    static var title:LocalizedStringResource="Pause recording"
    @Parameter(title:"Day ID") var day:String?
    init(){}
    init(_ id:String){day=id}
    @MainActor func perform()async throws->some IntentResult {
        try await direct("pause",ride:day)
        return .result()
    }
}
struct ResumeRecording:LiveActivityIntent {
    static var title:LocalizedStringResource="Resume recording"
    @Parameter(title:"Day ID") var day:String?
    init(){}
    init(_ id:String){day=id}
    @MainActor func perform()async throws->some IntentResult {
        try await direct("resume",ride:day)
        return .result()
    }
}
struct FinishRecording:LiveActivityIntent {
    static var title:LocalizedStringResource="Finish and review"
    static var openAppWhenRun=true
    @Parameter(title:"Day ID") var day:String?
    init(){}
    init(_ id:String){day=id}
    @MainActor func perform()async throws->some IntentResult {
        try await direct("finish",ride:day)
        return .result()
    }
}
struct ShowMountain:LiveActivityIntent {
    static var title:LocalizedStringResource="Open resort conditions"
    static var openAppWhenRun=true
    @MainActor func perform()async throws->some IntentResult {
        #if !APP_EXTENSION
        PhoneHost.shared.show(["action":"conditions"])
        #endif
        return .result()
    }
}

struct ReadRecording:LiveActivityIntent {
    static var title:LocalizedStringResource="Get ski day stats"
    static var authenticationPolicy:IntentAuthenticationPolicy = .requiresAuthentication
    @MainActor func perform()async throws->some IntentResult & ProvidesDialog & ReturnsValue<String> {
        let message:String
        #if APP_EXTENSION
        message="Open OpenSlopes to check your day."
        #else
        if let s=PhoneHost.shared.live {
            let recent=s.watch && Date().timeIntervalSince(s.at)>60
            let status=recent ? s.label("Last Watch update","Poslední údaj z hodinek"):
                s.paused ? s.label("Paused","Pozastaveno"):s.label("Recording","Probíhá záznam")
            message=s.label("\(status). \(s.runs) runs, \(s.vertical) vertical and \(s.length) skied.",
                            "\(status). Sjezdy \(s.runs), převýšení \(s.vertical), vzdálenost \(s.length).")
        }else{message=UserDefaults.standard.bool(forKey:"cs") ? "Žádný aktivní záznam.":"No current recording."}
        #endif
        return .result(value:message,dialog:"\(message)")
    }
}

struct FindMountain:AppIntent {
    static var title:LocalizedStringResource="Find a ski resort"
    static var openAppWhenRun=true
    @MainActor func perform()async throws->some IntentResult {
        #if !APP_EXTENSION
        PhoneHost.shared.show(["action":"search"])
        #endif
        return .result()
    }
}
