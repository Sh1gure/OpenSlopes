import SwiftUI
import WidgetKit
import ActivityKit
import AppIntents

private let blue=Color(red:0.03,green:0.35,blue:0.9)
private let ice=Color(red:0.42,green:0.84,blue:1)
private let night=Color(red:0.025,green:0.1,blue:0.19)

private struct PauseButton:View {
    let ride:RideStats
    var body:some View {
        Group {
            if ride.paused {
                Button(intent:ResumeRecording(ride.id)){
                    Image(systemName:"play.fill").frame(width:24,height:30)
                }.accessibilityLabel(ride.label("Resume","Pokračovat"))
            }else{
                Button(intent:PauseRecording(ride.id)){
                    Image(systemName:"pause.fill").frame(width:24,height:30)
                }.accessibilityLabel(ride.label("Pause","Pozastavit"))
            }
        }.buttonStyle(.borderedProminent).tint(blue)
    }
}
private struct EndButton:View {
    let ride:RideStats
    var body:some View {
        Button(intent:FinishRecording(ride.id)){
            Image(systemName:"stop.fill").frame(width:24,height:30)
        }.buttonStyle(.bordered).tint(.orange).accessibilityLabel(ride.label("Finish and review","Ukončit a zkontrolovat"))
    }
}
private struct LastRuns:View {
    let s:RideStats
    var body:some View {
        HStack(spacing:6){
            metric(s.label("This run","Nyní"),s.current,s.currentLength)
            Spacer(minLength:4)
            metric(s.label("Last run","Poslední"),s.previous,s.lastLength)
        }.font(.caption).lineLimit(1).minimumScaleFactor(0.7)
    }
    private func metric(_ title:String,_ drop:Double,_ length:Double)->some View {
        VStack(alignment:.leading,spacing:2) {
            Text(title).foregroundStyle(.secondary)
            Text(drop>0 ? s.height(drop)+" · "+s.kilometres(length):"—").monospacedDigit()
        }
    }
}

private struct StatRibbon:View {
    let s:RideStats
    let stale:Bool
    private var heading:String {
        if stale {return s.label("Last update","Poslední údaj")}
        if s.paused {return s.label("Paused","Pozastaveno")}
        if s.stale {return s.label("Waiting for GPS","Čekám na GPS")}
        return s.watch ? "Apple Watch":"OpenSlopes"
    }
    var body:some View{
        VStack(alignment:.leading,spacing:7){
            HStack(spacing:6){
                Image(systemName:s.sport=="snowboard" ? "figure.snowboarding":"figure.skiing.downhill")
                    .foregroundStyle(ice)
                Text(heading)
                if stale {Text(s.at,style:.time)}
                Spacer()
                if s.paused || stale {Text(s.clock)}
                else {Text(timerInterval:s.timerStart...Date.distantFuture,countsDown:false).multilineTextAlignment(.trailing)}
            }.font(.subheadline.weight(.medium))
            HStack(spacing:6){
                Text(s.label("Runs ","Jízdy ")+"\(s.runs)")
                Spacer()
                Label(s.vertical,systemImage:"arrow.down")
                Spacer()
                Text(s.length)
            }.font(.title3.bold()).foregroundStyle(ice)
            HStack(spacing:10){
                LastRuns(s:s)
                PauseButton(ride:s)
                EndButton(ride:s)
            }
        }.lineLimit(1).minimumScaleFactor(0.67).monospacedDigit().foregroundStyle(.white)
            .padding(.horizontal,16).padding(.vertical,10)
    }
}

private struct RecordingStatus:Widget {
    var body:some WidgetConfiguration {
        ActivityConfiguration(for:LiveStatus.self) {context in
            StatRibbon(s:context.state,stale:context.isStale)
                .activityBackgroundTint(night)
                .activitySystemActionForegroundColor(ice)
                .widgetURL(URL(string:context.state.watch ? "openslopes://watch":"openslopes://record"))
        } dynamicIsland:{context in
            let s=context.state
            let symbol=context.isStale ? "clock":(s.paused ? "pause.fill":"figure.skiing.downhill")
            return DynamicIsland {
                DynamicIslandExpandedRegion(.leading){
                    Label("\(s.runs)",systemImage:symbol).font(.headline).foregroundStyle(ice)
                }
                DynamicIslandExpandedRegion(.trailing){
                    Text(s.vertical).font(.headline).monospacedDigit().foregroundStyle(ice)
                }
                DynamicIslandExpandedRegion(.center){
                    if context.isStale {Text(s.at,style:.time)}
                    else if s.paused {Text(s.label("Paused","Pozastaveno"))}
                    else {Text(s.length).monospacedDigit()}
                }
                DynamicIslandExpandedRegion(.bottom){
                    HStack{
                        PauseButton(ride:s)
                        LastRuns(s:s)
                        EndButton(ride:s)
                    }.padding(.top,3)
                }
            }compactLeading:{
                Label("\(s.runs)",systemImage:symbol).foregroundStyle(ice)
            }compactTrailing:{
                Text(s.vertical).monospacedDigit().minimumScaleFactor(0.68)
            }minimal:{
                Image(systemName:symbol).foregroundStyle(ice)
            }.widgetURL(URL(string:s.watch ? "openslopes://watch":"openslopes://record")).keylineTint(ice)
        }
    }
}

@available(iOSApplicationExtension 18.0,*)
private struct BeginControl:ControlWidget {
    var body:some ControlWidgetConfiguration {
        StaticControlConfiguration(kind:"org.openslopes.app.Begin") {
            ControlWidgetButton(action:StartRecording()){
                Label("Start a ski day",systemImage:"record.circle")
            }
        }.displayName("Start a ski day")
    }
}

@available(iOSApplicationExtension 18.0,*)
private struct SuspendControl:ControlWidget {
    var body:some ControlWidgetConfiguration {
        StaticControlConfiguration(kind:"org.openslopes.app.Suspend") {
            ControlWidgetButton(action:PauseRecording()){
                Label("Pause recording",systemImage:"pause.circle")
            }
        }.displayName("Pause recording")
    }
}

@available(iOSApplicationExtension 18.0,*)
private struct ResumeControl:ControlWidget {
    var body:some ControlWidgetConfiguration {
        StaticControlConfiguration(kind:"org.openslopes.app.Resume") {
            ControlWidgetButton(action:ResumeRecording()){
                Label("Resume recording",systemImage:"play.circle")
            }
        }.displayName("Resume recording")
    }
}

@available(iOSApplicationExtension 18.0,*)
private struct EndControl:ControlWidget {
    var body:some ControlWidgetConfiguration {
        StaticControlConfiguration(kind:"org.openslopes.app.End") {
            ControlWidgetButton(action:FinishRecording()){
                Label("Finish and review",systemImage:"stop.circle")
            }
        }.displayName("Finish and review")
    }
}

@available(iOSApplicationExtension 18.0,*)
private struct StatsControl:ControlWidget {
    var body:some ControlWidgetConfiguration {
        StaticControlConfiguration(kind:"org.openslopes.app.Stats") {
            ControlWidgetButton(action:ReadRecording()){
                Label("Get ski day stats",systemImage:"chart.bar.fill")
            }
        }.displayName("Get ski day stats")
    }
}

@available(iOSApplicationExtension 18.0,*)
private struct MountainControl:ControlWidget {
    var body:some ControlWidgetConfiguration {
        StaticControlConfiguration(kind:"org.openslopes.app.Mountain") {
            ControlWidgetButton(action:ShowMountain()){
                Label("Open resort conditions",systemImage:"cloud.snow.fill")
            }
        }.displayName("Open resort conditions")
    }
}

@available(iOSApplicationExtension 18.0,*)
private struct SearchControl:ControlWidget {
    var body:some ControlWidgetConfiguration {
        StaticControlConfiguration(kind:"org.openslopes.app.Search") {
            ControlWidgetButton(action:FindMountain()){
                Label("Find a ski resort",systemImage:"mountain.2.fill")
            }
        }.displayName("Find a ski resort")
    }
}

@main struct LockControls:WidgetBundle {
    var body:some Widget {
        RecordingStatus()
        if #available(iOSApplicationExtension 18.0,*) {
            BeginControl()
            SuspendControl()
            ResumeControl()
            EndControl()
            StatsControl()
            MountainControl()
            SearchControl()
        }
    }
}
