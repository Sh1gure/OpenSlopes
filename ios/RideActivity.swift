import UIKit
import ActivityKit

@MainActor final class RideActivity {
    private var last:RideStats?
    private var opened:String?
    private var queued=false
    private var wantsUpdate=false
    private var desired:RideStats?
    private var enabled:Bool {
        UserDefaults.standard.object(forKey:"liveActivity") as? Bool != false &&
            ActivityAuthorizationInfo().areActivitiesEnabled
    }

    /// Coalesce bursts of fixes. A pause, finish or new journal always wins.
    func show(_ value:RideStats?){
        desired=value
        wantsUpdate=true
        guard !queued else {return}
        queued=true
        Task {
            defer {queued=false}
            while wantsUpdate {
                wantsUpdate=false
                await render(enabled ? desired:nil)
            }
        }
    }

    private func render(_ value:RideStats?) async {
        let visible=Activity<LiveStatus>.activities
        for item in visible where item.attributes.ride != value?.id {
            await item.end(nil,dismissalPolicy:.immediate)
        }
        guard let value,!value.finished else {last=nil;opened=nil;return}
        guard !wantsUpdate else {return}
        let deadline=value.paused ? nil:value.at.addingTimeInterval(60)
        let content=ActivityContent(state:value,staleDate:deadline)
        if let item=visible.first(where:{$0.attributes.ride==value.id}){
            opened=value.id
            if let last,last.id==value.id,last.paused==value.paused,last.cs==value.cs,
               last.stale==value.stale,last.runs==value.runs,
               value.at.timeIntervalSince(last.at)<15{return}
            await item.update(content)
            last=value
        }else if opened != value.id,UIApplication.shared.applicationState == .active,
                 !value.watch || Date().timeIntervalSince(value.at)<60 {
            // Respect a system timeout or a person's dismissal until the next day.
            if (try? Activity.request(attributes:LiveStatus(ride:value.id),content:content,pushType:nil)) != nil {
                opened=value.id;last=value
            }
        }
    }
}
