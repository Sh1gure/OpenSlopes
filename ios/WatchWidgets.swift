import SwiftUI
import WidgetKit

private struct WristEntry:TimelineEntry {
    let date:Date
    let stats:RideStats?
    let resort:MountainSnapshot?
    var ride:RideStats? {
        guard let stats,date>=stats.at,date.timeIntervalSince(stats.at)<86400 else {return nil}
        return stats
    }
    var cs:Bool {resort?.cs ?? stats?.cs ?? Locale.current.identifier.hasPrefix("cs")}
    func label(_ en:String,_ cz:String)->String {cs ? cz:en}
    var last:Bool {
        guard let ride else {return true}
        return ride.finished || date.timeIntervalSince(ride.at)>300
    }
}

private struct WristForecast:TimelineProvider {
    func placeholder(in context:Context)->WristEntry {
        var s=RideStats()
        s.at=Date();s.runs=6;s.drop=1480;s.distance=8460;s.finished=true
        return WristEntry(date:s.at,stats:s,resort:nil)
    }
    func getSnapshot(in context:Context,completion:@escaping(WristEntry)->Void) {
        completion(WristEntry(date:Date(),stats:WidgetStore.stats,resort:WidgetStore.mountain))
    }
    func getTimeline(in context:Context,completion:@escaping(Timeline<WristEntry>)->Void) {
        let s=WidgetStore.stats,m=WidgetStore.mountain,now=Date()
        let changes=[m?.operationsLimit,m?.forecastLimit,s?.at.addingTimeInterval(301),s?.at.addingTimeInterval(86400)]
        let dates=[now]+Set(changes.compactMap{$0}.filter{$0>now}).sorted()
        let entries=dates.map{WristEntry(date:$0,stats:s,resort:m)}
        completion(Timeline(entries:entries,policy:.after(now.addingTimeInterval(1800))))
    }
}

private enum FaceKind:String {
    case run="Day stats",conditions="Lifts",weather="Forecast"
    var displayName:String {
        guard Locale.current.identifier.hasPrefix("cs") else {return rawValue}
        return switch self {
        case .run:"Statistiky dne"
        case .conditions:"Lanovky"
        case .weather:"Předpověď"
        }
    }
    var explanation:String {
        if Locale.current.identifier.hasPrefix("cs"){
            return self == .run ? "Jízdy, převýšení a vzdálenost při poslední aktualizaci.":"Vybraný areál. Aktualizujte na iPhonu."
        }
        return self == .run ? "Runs, vertical and distance from your last update.":"For your selected resort. Update from iPhone."
    }
    var symbol:String {
        switch self {
        case .run:"figure.skiing.downhill"
        case .conditions:"cablecar.fill"
        case .weather:"cloud.snow.fill"
        }
    }
    var url:URL? {URL(string:self == .run ? "openslopes-watch://ride":"openslopes-watch://mountain")}
}

private struct WristDisplay:View {
    @Environment(\.widgetFamily) private var family
    let entry:WristEntry
    let kind:FaceKind

    private var data:(headline:String,number:String,primary:String,detail:String) {
        let e=entry
        let resort=e.resort, name=resort?.name ?? "OpenSlopes"
        let refresh=e.label("Refresh on iPhone","Aktualizovat na iPhonu")
        switch kind {
        case .run:
            guard let s=e.ride else {return ("OpenSlopes","–",e.label("Start recording","Spustit záznam"),"")}
            let title=e.last ? e.label("Last update","Poslední údaj"):s.paused ? e.label("Paused","Pozastaveno"):e.label("Recording","Záznam")
            let count=e.label("Runs","Jízdy")+" \(s.runs)"
            return (title,String(s.runs),count+" · "+s.vertical,s.length+" · "+s.clock)
        case .conditions:
            guard let resort,resort.operationsFresh(at:e.date),let value=resort.operations else {
                return (name,"–",refresh,"")
            }
            return (name,String(value.prefix(while:{$0 != " "})),value,e.label("Check signs","Sledujte značení"))
        case .weather:
            guard let resort,resort.forecastFresh(at:e.date) else {return (name,"–",refresh,"")}
            return (name,resort.temperature ?? "–",resort.temperature ?? "Open-Meteo",resort.outlook ?? "Open-Meteo")
        }
    }
    var body:some View {
        let d=data
        Group {
            switch family {
            case .accessoryInline:
                Label(d.primary,systemImage:kind.symbol)
            case .accessoryCircular:
                ZStack {
                    AccessoryWidgetBackground()
                    VStack(spacing:1) {
                        Image(systemName:kind.symbol).font(.footnote).widgetAccentable()
                        Text(d.number).font(.headline).minimumScaleFactor(0.5).lineLimit(1)
                    }.padding(3)
                }.accessibilityLabel(d.headline+", "+d.primary)
            case .accessoryCorner:
                Image(systemName:kind.symbol).widgetAccentable().widgetLabel{Text(d.primary)}
            default:
                VStack(alignment:.leading,spacing:1) {
                    Label(d.headline,systemImage:kind.symbol).font(.caption.bold()).widgetAccentable()
                    Text(d.primary).font(.headline).monospacedDigit()
                    if !d.detail.isEmpty {Text(d.detail).font(.caption2).foregroundStyle(.secondary)}
                }.frame(maxWidth:.infinity,alignment:.leading).minimumScaleFactor(0.62).lineLimit(1)
            }
        }
        .privacySensitive()
        .widgetURL(kind.url)
        .containerBackground(for:.widget) {Color(red:0.02,green:0.15,blue:0.29)}
    }
}

@MainActor private func face(_ kind:FaceKind)->some WidgetConfiguration {
        StaticConfiguration(kind:"OpenSlopes."+kind.rawValue,provider:WristForecast()){entry in
            WristDisplay(entry:entry,kind:kind)
        }
        .supportedFamilies([.accessoryCircular,.accessoryCorner,.accessoryInline,.accessoryRectangular])
        .configurationDisplayName(kind.displayName)
        .description(kind.explanation)
}

private struct SkiStatistics:Widget {var body:some WidgetConfiguration{face(.run)}}
private struct LiftReport:Widget {var body:some WidgetConfiguration{face(.conditions)}}
private struct SkiForecast:Widget {var body:some WidgetConfiguration{face(.weather)}}

@main struct WatchDisplays:WidgetBundle {
    var body:some Widget{
        SkiStatistics()
        LiftReport()
        SkiForecast()
    }
}
