import SwiftUI
import WatchKit
import HealthKit

final class WatchDelegate:NSObject,WKApplicationDelegate {
    func handle(_ workoutConfiguration:HKWorkoutConfiguration){
        WatchHub.shared.command("start",sport:workoutConfiguration.activityType == .snowboarding ? "snowboard":"ski")
    }
}

@main struct OpenSlopesWatch:App {
    @WKApplicationDelegateAdaptor(WatchDelegate.self) var delegate
    @StateObject private var hub=WatchHub.shared
    @Environment(\.scenePhase) private var phase
    var body:some Scene {
        WindowGroup{
            WatchFace(hub:hub)
                .onChange(of:phase){_,value in if value == .active {hub.tick()}}
                .onOpenURL { url in
                    if url.scheme=="openslopes-watch",url.host=="mountain" {hub.showMountain=true}
                }
        }
    }
}

private extension View {
    @ViewBuilder func snowGesture() -> some View {
        if #available(watchOS 11,*) {handGestureShortcut(.primaryAction)}
        else {self}
    }
}
private let ice=Color(red:0.38,green:0.8,blue:1)
private let blue=Color(red:0.05,green:0.34,blue:0.94)

struct WatchFace:View {
    @ObservedObject var hub:WatchHub
    @AppStorage("sport") private var sport="ski"
    @AppStorage("workout") private var workout=false
    @AppStorage("pulse") private var pulse=false
    @AppStorage("wearLock") private var lock=false
    @AppStorage("batteryCopy") private var backup=false
    @AppStorage("preferWatch") private var preferWatch=false
    @State private var setup=false
    @State private var confirmDiscard=false
    var body:some View {
        NavigationStack {
            ScrollView {
                VStack(spacing:8) {
                    if let s=hub.live { live(s) }else{ start }
                    if !hub.message.isEmpty {
                        Text(hub.message).multilineTextAlignment(.center).font(.footnote).foregroundStyle(.yellow)
                    }
                    if hub.queued>0 {
                        VStack(spacing:4) {
                            ProgressView(value:hub.progress).tint(ice)
                            Button {
                                hub.command("retry")
                            }label:{
                                Label(hub.text("Send again","Zkusit znovu")+" · \(hub.queued)",systemImage:"arrow.triangle.2.circlepath")
                            }.font(.footnote)
                        }
                    }
                    Button {hub.showMountain=true}label:{
                        HStack{
                            Image(systemName:"cloud.snow.fill").foregroundStyle(ice)
                            Text(hub.text("Conditions","Podmínky")).lineLimit(1)
                            Spacer()
                            Image(systemName:"chevron.right").font(.caption2)
                        }.font(.footnote.weight(.semibold))
                    }
                    Button {setup=true}label:{Label(hub.text("Options","Možnosti"),systemImage:"gearshape.fill")}.font(.footnote)
                }
                .disabled(hub.busy)
            }
            .navigationTitle(hub.live==nil ? (hub.mountain?.name ?? "OpenSlopes"):(hub.live?.watch==true ? "Watch":"iPhone"))
            .navigationBarTitleDisplayMode(.inline)
            .background(LinearGradient(colors:[Color(red:0,green:0.12,blue:0.24),.black],startPoint:.top,endPoint:.bottom).ignoresSafeArea())
        }
        .sheet(isPresented:$setup){options}
        .sheet(isPresented:$hub.showMountain){mountain}
        .confirmationDialog(hub.text("Finish recording?","Ukončit záznam?"),isPresented:$hub.showFinish,titleVisibility:.visible) {
            if let s=hub.live {
                if !s.watch || hub.canSend {
                    Button(hub.text("Finish & review","Ukončit a zkontrolovat")){hub.command("finish",onPhone:!s.watch)}
                }
                if s.watch && hub.canSend {
                    Button(hub.text("Move to iPhone","Předat iPhonu")){hub.command("handoff")}
                }
                if s.watch {Button(hub.text("Discard…","Zahodit…"),role:.destructive){confirmDiscard=true}}
                Button(hub.text("Cancel","Zrušit"),role:.cancel){}
            }
        }
        .alert(hub.text("Erase this unsaved route?","Smazat neuloženou trasu?"),isPresented:$confirmDiscard){
            Button(hub.text("Discard","Zahodit"),role:.destructive){hub.command("discard")}
            Button(hub.text("Cancel","Zrušit"),role:.cancel){}
        }
    }
    private var start:some View {
        VStack(spacing:7){
            HStack(spacing:7){
                sportOption("ski","figure.skiing.downhill",hub.text("Ski","Lyže"))
                sportOption("snowboard","figure.snowboarding",hub.text("Board","SNB"))
            }
            Button {hub.command("start",onPhone:hub.usePhone,sport:sport)}label:{
                HStack(spacing:7){
                    Image(systemName:"record.circle").font(.title3)
                    Text(hub.usePhone ? hub.text("Start iPhone","Na iPhonu"):hub.text("Start Watch","Na hodinkách")).font(.headline).lineLimit(1).minimumScaleFactor(0.73)
                }.frame(maxWidth:.infinity)
            }
            .buttonStyle(.borderedProminent).tint(blue).snowGesture()
            if hub.usePhone {
                Button(hub.text("Record here","Na hodinkách")){hub.command("start",sport:sport)}.font(.footnote)
            }else{
                Label(hub.online ? hub.text("iPhone connected","iPhone připojen"):hub.text("Watch GPS","GPS hodinek"),
                      systemImage:hub.online ? "iphone":"location.fill").font(.caption2).foregroundStyle(.secondary)
            }
        }
    }
    private func sportOption(_ key:String,_ symbol:String,_ title:String)->some View {
        Button {sport=key}label:{
            VStack(spacing:2){
                Image(systemName:symbol).font(.title2)
                Text(title).font(.caption.weight(.bold)).lineLimit(1)
            }.frame(maxWidth:.infinity).padding(.vertical,5)
            .background(RoundedRectangle(cornerRadius:16).fill(sport==key ? ice.opacity(0.19):Color.white.opacity(0.07)))
            .overlay(RoundedRectangle(cornerRadius:16).stroke(sport==key ? ice:Color.clear))
            .foregroundStyle(sport==key ? ice:.white)
        }.buttonStyle(.plain).accessibilityAddTraits(sport==key ? .isSelected:[])
    }
    @ViewBuilder private func live(_ s:RideStats)->some View {
        HStack(spacing:5) {
            Circle().fill(s.paused ? Color.yellow:Color.green).frame(width:7,height:7)
            if s.paused || (!s.watch && !hub.online) {Text(s.clock)}
            else {Text(timerInterval:s.timerStart...Date.distantFuture,countsDown:false)}
            Spacer()
            Text("\(s.runs)").font(.headline)
            Image(systemName:s.sport=="snowboard" ? "figure.snowboarding":"figure.skiing.downhill")
        }.monospacedDigit().foregroundStyle(s.paused ? Color.yellow:ice).font(.headline)
        HStack(spacing:0){
            metric(s.vertical,"arrow.down")
            Spacer()
            metric(s.length,"point.topleft.down.to.point.bottomright.curvepath")
        }
        HStack {
            if s.paused {Text(hub.text("Paused","Pozastaveno"))}
            else if !s.watch && !hub.online {Text(hub.text("Last update","Poslední údaj"))}
            else if s.stale {Text(hub.text("Waiting for GPS","Čekám na GPS"))}
            else {Text(s.velocity)}
            Spacer()
            if let n=hub.bpm,s.watch,!s.paused,Date().timeIntervalSince(hub.lastBPM)<20{
                Label("\(n)",systemImage:"heart.fill").foregroundStyle(.pink)
            }
        }.font(.footnote.monospacedDigit())
        if s.watch || hub.online{
            HStack{
                Button {hub.command(s.paused ? "resume":"pause",onPhone:!s.watch)}label:{
                    Image(systemName:s.paused ? "play.fill":"pause.fill").frame(maxWidth:.infinity).font(.title3)
                }.buttonStyle(.borderedProminent).tint(blue).snowGesture()
                    .accessibilityLabel(s.paused ? hub.text("Resume","Pokračovat"):hub.text("Pause","Pozastavit"))
                Button {hub.showFinish=true}label:{
                    Image(systemName:"stop.fill").frame(maxWidth:.infinity).font(.title3).foregroundStyle(.red)
                }.accessibilityLabel(hub.text("Finish","Ukončit"))
            }
        }else{
            Button(hub.text("Use Watch GPS","Použít GPS hodinek")){hub.dismissRemote()}.font(.footnote)
        }
        if s.current>0 {LabeledContent(hub.text("This run","Nyní"),value:s.height(s.current)).font(.footnote)}
        if s.previous>0 {LabeledContent(hub.text("Last run","Poslední"),value:s.height(s.previous)).font(.footnote)}
        if let n=hub.calories,s.watch {LabeledContent(hub.text("Active","Aktivní"),value:"\(n) kcal").font(.footnote)}
    }
    private func metric(_ value:String,_ icon:String)->some View {
        HStack(spacing:1){
            Image(systemName:icon).font(.caption2).foregroundStyle(ice)
            Text(value).font(.headline.monospacedDigit()).minimumScaleFactor(0.64).lineLimit(1)
        }
    }
    private var options: some View {
        NavigationStack{
            List{
                Toggle(hub.text("Prefer Watch","Přednost hodinkám"),isOn:Binding(get:{preferWatch},set:{hub.setOption("preferWatch",$0)}))
                Toggle(hub.text("Apple workout","Trénink Apple"),isOn:$workout)
                if workout {Toggle(hub.text("Keep heart rate","Ukládat tep"),isOn:$pulse)}
                Toggle(hub.text("Water Lock","Zámek proti vodě"),isOn:Binding(get:{lock},set:{hub.setOption("wearLock",$0)}))
                Toggle(hub.text("Copy at 15%","Kopie při 15 %"),isOn:Binding(get:{backup},set:{hub.setOption("batteryCopy",$0)}))
                Text(hub.text("New sessions only. If enabled, workouts save to Health. GPS and optional pulse transfer to your paired iPhone. Press and hold the crown to unlock.",
                              "Pro nové záznamy. Zapnuté tréninky se uloží do Zdraví. Trasu a volitelně tep obdrží spárovaný iPhone. Zámek vypnete podržením korunky."))
                    .font(.footnote).foregroundStyle(.secondary)
            }.navigationTitle(hub.text("Options","Možnosti"))
        }
    }
    private var mountain: some View {
        NavigationStack{
            TimelineView(.periodic(from:Date(),by:30)) { _ in
            ScrollView {
                VStack(alignment:.leading,spacing:9) {
                    if let m=hub.mountain {
                        Text(m.name).font(.headline).foregroundStyle(ice)
                        if m.operationsValid,let op=m.operations,let checked=m.checked {
                            Text(op).bold()
                            Text(checked,style:.relative).font(.caption2).foregroundStyle(.secondary)
                        }
                        if m.forecastValid {
                            if let temp=m.temperature {Text(temp).font(.title2.bold())}
                            if let snow=m.outlook {Label(snow,systemImage:"snowflake").font(.footnote)}
                            if let at=m.updated {Text(at,style:.time).font(.caption2)}
                            Text("Open-Meteo").font(.caption2).foregroundStyle(.secondary)
                        }
                        if !m.operationsValid || !m.forecastValid {refreshHint}
                    } else {refreshHint}
                }.frame(maxWidth:.infinity,alignment:.leading)
            }
            }.navigationTitle(hub.text("Conditions","Podmínky"))
        }
    }
    private var refreshHint:some View {
        Text(hub.text("Refresh conditions on iPhone. Check local signs.","Aktualizujte podmínky na iPhonu. Sledujte místní značení."))
            .font(.footnote).foregroundStyle(.secondary)
    }
}
