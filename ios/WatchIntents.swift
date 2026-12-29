import AppIntents

enum SnowStyle:String,AppEnum {
    case ski,snowboard
    static var typeDisplayRepresentation:TypeDisplayRepresentation="Activity"
    static var caseDisplayRepresentations:[SnowStyle:DisplayRepresentation]=[
        .ski:DisplayRepresentation(title:"Skiing",image:.init(systemName:"figure.skiing.downhill")),
        .snowboard:DisplayRepresentation(title:"Snowboarding",image:.init(systemName:"figure.snowboarding"))
    ]
}

struct StartSnowSession:StartWorkoutIntent {
    static var title:LocalizedStringResource="Record on Apple Watch"
    static var openAppWhenRun=true
    @Parameter(title:"Activity",default:.ski) var workoutStyle:SnowStyle
    static var suggestedWorkouts:[Self] {[Self(.ski),Self(.snowboard)]}
    init(){}
    init(_ style:SnowStyle){self.workoutStyle=style}
    var displayRepresentation:DisplayRepresentation {SnowStyle.caseDisplayRepresentations[workoutStyle]!}

    @MainActor func perform()async throws -> some IntentResult {
        // Finish the intent first so watchOS can show the GPS permission sheet.
        WatchHub.shared.command("start",sport:workoutStyle.rawValue)
        return .result()
    }
}
struct PauseSnowSession:PauseWorkoutIntent {
    static var title:LocalizedStringResource="Pause recording on Apple Watch"
    @MainActor func perform()async throws ->some IntentResult{
        try await WatchHub.shared.perform("pause")
        return .result()
    }
}
struct ResumeSnowSession:ResumeWorkoutIntent {
    static var title:LocalizedStringResource="Resume recording on Apple Watch"
    @MainActor func perform()async throws ->some IntentResult{
        try await WatchHub.shared.perform("resume")
        return .result()
    }
}

func donateWristAction(paused:Bool) {
    if paused {ResumeSnowSession().donate()}else{PauseSnowSession().donate()}
}
