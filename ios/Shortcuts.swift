import Foundation
import CoreSpotlight
import AppIntents
import UniformTypeIdentifiers

struct SkiResort:AppEntity,Decodable,Hashable {
    static let directory:[Self]={
        guard let url=Bundle.main.url(forResource:"resorts",withExtension:"json"),
              let data=try? Data(contentsOf:url),
              let entries=try? JSONDecoder().decode([Self].self,from:data) else {return []}
        return entries
    }()
    static var typeDisplayRepresentation:TypeDisplayRepresentation="Ski resort"
    static var defaultQuery=ResortQuery()
    let id:String
    let title:String
    let region:String
    let search:String
    let featured:Int
    var displayRepresentation:DisplayRepresentation{
        DisplayRepresentation(title:"\(title)",subtitle:"\(region)",image:.init(systemName:"mountain.2.fill"))
    }
}
struct ResortQuery:EntityStringQuery {
    func entities(for identifiers:[String])async throws->[SkiResort] {
        let ids=Set(identifiers)
        return SkiResort.directory.filter{ids.contains($0.id)}
    }
    func suggestedEntities()async throws->[SkiResort] {
        SkiResort.directory.filter{$0.featured>=0}.sorted{$0.featured<$1.featured}
    }
    func entities(matching string:String)async throws->[SkiResort] {
        let name=string.folding(options:[.diacriticInsensitive,.caseInsensitive],locale:.current)
            .replacingOccurrences(of:"-",with:" ").trimmingCharacters(in:.whitespacesAndNewlines)
        let words=name.components(separatedBy:.whitespacesAndNewlines).filter{!$0.isEmpty}
        guard !words.isEmpty else {return try await suggestedEntities()}
        let result=SkiResort.directory.filter { a in words.allSatisfy{a.search.contains($0)} }
        return Array(result.sorted{a,b in
            if a.search.hasPrefix(name) != b.search.hasPrefix(name) {return a.search.hasPrefix(name)}
            return a.title<b.title
        }.prefix(60))
    }
}
struct OpenMountainMap:AppIntent {
    static var title:LocalizedStringResource="Open resort map"
    static var openAppWhenRun=true
    @Parameter(title:"Ski resort") var resort:SkiResort
    @MainActor func perform()async throws ->some IntentResult {
        PhoneHost.shared.show(["action":"resort","area":resort.id])
        return .result()
    }
}
struct MountainReport:AppIntent {
    static var title:LocalizedStringResource="Check conditions at a resort"
    static var openAppWhenRun=true
    @Parameter(title:"Ski resort") var resort:SkiResort
    @MainActor func perform()async throws ->some IntentResult {
        PhoneHost.shared.show(["action":"conditions","area":resort.id])
        return .result()
    }
}
struct SkiActions:AppShortcutsProvider {
    static var appShortcuts:[AppShortcut] {
        AppShortcut(intent:StartRecording(),phrases:["Start my ski day in \(.applicationName)","Start recording in \(.applicationName)"],
                    shortTitle:"Start recording",systemImageName:"record.circle")
        AppShortcut(intent:PauseRecording(),phrases:["Pause my recording in \(.applicationName)","Pause \(.applicationName)"],
                    shortTitle:"Pause",systemImageName:"pause.circle")
        AppShortcut(intent:ResumeRecording(),phrases:["Resume my recording in \(.applicationName)","Resume \(.applicationName)"],
                    shortTitle:"Resume",systemImageName:"play.circle")
        AppShortcut(intent:FinishRecording(),phrases:["Finish my ski day in \(.applicationName)","Stop recording in \(.applicationName)"],
                    shortTitle:"Finish and review",systemImageName:"stop.circle")
        AppShortcut(intent:ReadRecording(),phrases:["Get my stats from \(.applicationName)","How many runs in \(.applicationName)"],
                    shortTitle:"Get day stats",systemImageName:"chart.bar.fill")
        AppShortcut(intent:FindMountain(),phrases:["Find a resort in \(.applicationName)"],
                    shortTitle:"Find a resort",systemImageName:"magnifyingglass")
        AppShortcut(intent:OpenMountainMap(),phrases:["Show \(\.$resort) in \(.applicationName)","Open a resort map in \(.applicationName)"],
                    shortTitle:"Resort map",systemImageName:"map.fill")
        AppShortcut(intent:MountainReport(),phrases:["Check \(\.$resort) conditions in \(.applicationName)","Check ski conditions in \(.applicationName)"],
                    shortTitle:"Resort conditions",systemImageName:"cloud.snow.fill")
    }
}

enum ResortIndex {
    static func prepare(){
        SkiActions.updateAppShortcutParameters()
        guard CSSearchableIndex.isIndexingAvailable() else {return}
        let version=Bundle.main.infoDictionary?["CFBundleVersion"] as? String ?? "0"
        guard UserDefaults.standard.string(forKey:"mountainIndex") != version else {return}
        Task.detached(priority:.utility) {
            let mountains=SkiResort.directory
            guard !mountains.isEmpty else {return}
            let index=CSSearchableIndex.default()
            do {
                try await index.deleteSearchableItems(withDomainIdentifiers:["resorts"])
                // The system index contains only public place names. No favorites,
                // friends, visit history or user-defined markers are included.
                for start in stride(from:0,to:mountains.count,by:180){
                    let batch=mountains[start..<min(start+180,mountains.count)].map{mountain in
                        let fields=CSSearchableItemAttributeSet(contentType:.content)
                        fields.title=mountain.title
                        fields.contentDescription=mountain.region
                        fields.keywords=Array(Set(mountain.search.split(separator:" ").map(String.init)+["ski","snowboard"]))
                        let item=CSSearchableItem(uniqueIdentifier:"mountain-"+mountain.id,domainIdentifier:"resorts",attributeSet:fields)
                        item.expirationDate = .distantFuture
                        return item
                    }
                    try await index.indexSearchableItems(batch)
                }
                UserDefaults.standard.set(version,forKey:"mountainIndex")
            }catch{/* Retry the public index next time the app launches. */}
        }
    }
}
