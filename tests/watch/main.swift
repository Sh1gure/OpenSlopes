import Foundation

func rejects(_ caseName:String,_ body:()throws->Void){
    do {try body();fatalError("Accepted invalid \(caseName)")}
    catch {}
}
func iso(_ stamp:String)->Date {ISO8601DateFormatter().date(from:stamp)!}
let day="os_ski_watch-A123"
let start:Int64=1_800_000_000_000
var meta:Message=["id":day,"sport":"ski","areaId":"bcdeff232b","start":start,"pausedAt":0,"pausedMs":0]
var points=[Message]()
for i in 0...521{
    let t=start+Int64(i*2000)
    let lat=50.398+Double(i)*0.00006
    let z=1120.0-Double(i)*0.3
    points.append(["t":t,"lat":lat,"lon":12.97,"acc":5.0,"z":z])
}
let heart:[Message]=[["t":start,"bpm":120,"lat":99],["t":start-10,"bpm":123],["t":start+2,"bpm":255],["t":start+1000,"bpm":125]]
let last=start+1042000
let raw=try DayPacket.encode(meta:meta,points:points,samples:heart,at:last,safety:true)
let safe=try DayPacket(day+".safe",from:raw)
precondition(meta["pausedAt"] as? Int == 0)
precondition(safe.meta["pausedAt"] as? Int64 == last)
precondition(safe.summary["checkpoint"] as? Bool == true)
precondition(safe.heart.count==2 && safe.heart[0]["lat"]==nil && safe.heart[1]["source"] as? String=="watch")
let a=try safe.page(at:0),b=try safe.page(at:512)
precondition((a["points"] as? [Message])?.count==512 && (b["points"] as? [Message])?.count==10)
precondition(a["next"] as? Int==512 && b["next"] as? Int==0)
rejects("page"){_=try safe.page(at:522)}
rejects("active handoff"){_=try DayPacket.encode(meta:meta,points:points,samples:[],at:last,handoff:true)}
rejects("active day"){_=try DayPacket.encode(meta:meta,points:points,samples:[],at:last)}
rejects("single fix"){_=try DayPacket.encode(meta:meta,points:[points[0]],samples:[],at:last,safety:true)}
rejects("wrong ID"){_=try DayPacket("another_day.safe",from:raw)}
rejects("wrong suffix"){_=try DayPacket(day+".handoff",from:raw)}
meta["pausedAt"]=last
let handoff=try DayPacket.encode(meta:meta,points:points,samples:heart,at:last,handoff:true)
let paused=try DayPacket(day+".handoff",from:handoff)
precondition(paused.summary["handoff"] as? Bool==true && paused.meta["pausedAt"] as? Int64==last)
let finished=try DayPacket.encode(meta:meta,points:points,samples:[],at:last)
let done=try DayPacket(day+".day",from:finished)
precondition(done.points.count==points.count)
for (key,value) in [("t",start),("t",last+7000),("acc",-1),("lat",91),("lon",-181),("z",10001)] as [(String,Int64)]{
    var invalid=points[1]
    invalid[key]=value
    rejects(key){
        let data=try DayPacket.encode(meta:meta,points:[points[0],invalid],samples:[],at:last)
        _=try DayPacket(day+".day",from:data)
    }
}
for key in ["../"+day+".day",day+".day\n","x.day",day+".txt",day+".day.day"] {precondition(!DayPacket.valid(key))}
precondition(HeartReading.decode(Data([0,154]))==154)
precondition(HeartReading.decode(Data([1,92,0]))==92)
for data in [[UInt8(4),118],[1,1],[0,2],[6],[1,255,255]] {precondition(HeartReading.decode(Data(data))==nil)}

let time=iso("2026-03-29T21:40:00Z")
var resort=MountainSnapshot(name:"Klínovec",area:"bcdeff232b",updated:time,temperature:"−5 – 1°C",outlook:"12 cm",operations:"4/18",checked:time,cs:true,zone:"Europe/Prague")
precondition(!resort.forecastFresh(at:time.addingTimeInterval(-1)))
precondition(resort.forecastFresh(at:time.addingTimeInterval(1199)))
precondition(!resort.forecastFresh(at:iso("2026-03-29T22:00:00Z")))
precondition(resort.operationsFresh(at:time.addingTimeInterval(1799)))
precondition(!resort.operationsFresh(at:time.addingTimeInterval(1800)))
resort.expires=time.addingTimeInterval(120)
precondition(!resort.operationsFresh(at:time.addingTimeInterval(120)))
resort.updated=iso("2026-10-25T05:10:00Z")
precondition(resort.forecastFresh(at:resort.updated!.addingTimeInterval(43199)))
precondition(!resort.forecastFresh(at:resort.updated!.addingTimeInterval(43200)))

var counter=RideCounter()
var stats=RideStats()
for i in 0...34 {
    let z=i<=24 ? 1200-i*4:1104+(i-24)*6
    counter.add(["t":start+Int64(i*2000),"lat":50.4+Double(i)/10000,"lon":12.96,"z":Double(z),"acc":3.0])
}
counter.write(&stats)
precondition(stats.runs==1 && stats.previous==96 && stats.current==0 && stats.speed==0)
let encoded=String(decoding:try JSONEncoder().encode(stats),as:UTF8.self)
for privateKey in ["lat","lon","bpm","email","key","locations","notes"]{precondition(!encoded.contains("\"\(privateKey)\""))}
print("Watch transfer and safety copy, GPS validation, sensor formats, public stats and Klínovec expiry checks passed.")

var resumed=RideCounter()
for i in 1...3 {
    resumed.add(["t":start+Int64(i*2000),"lat":50.4,"lon":12.96,"z":1193.0,"acc":5.0,"break":i==2,"v":7.72])
}
resumed.add(["t":start+8000,"lat":50.40061,"lon":12.96,"z":1171.0,"acc":5.0,"v":7.72])
resumed.write(&stats)
precondition(stats.distance==0)
resumed.add(["t":start+10000,"lat":50.40075,"lon":12.96,"z":1166.0,"acc":5.0,"v":7.72])
resumed.write(&stats)
precondition(stats.distance>15 && stats.distance<17)
print("Reacquired GPS after a repeated paused position passed.")

func testInterruptedJournal()throws{
    let url = FileManager.default.temporaryDirectory.appendingPathComponent(UUID().uuidString)
    defer {try? FileManager.default.removeItem(at:url)}
    var first=try JSONSerialization.data(withJSONObject:points[0])
    first.append(10)
    // Complete fix, truncated write, resume, another complete fix. Simulate
    // opening the file again before the app has a chance to save the day.
    try (first+Data("{\"lat\":50.".utf8)).write(to:url)
    let partial=RideJournal(try Data(contentsOf:url))
    precondition(partial.points.count==1 && partial.skipped==1)
    var resumed=points[1]
    resumed["break"]=true
    try RideJournal.append(resumed,to:url)
    try RideJournal.append(points[2],to:url)
    let read=RideJournal(try Data(contentsOf:url))
    precondition(read.points.count==3 && read.skipped==1)
    precondition(read.points[1]["break"] as? Bool == true && read.points[2]["break"] == nil)
    var lines=first+Data("{\"t\":2}\n".utf8)
    for i in [3,4,4,6]{
        lines.append(try JSONSerialization.data(withJSONObject:points[i]))
        lines.append(10)
    }
    let inside=RideJournal(lines)
    precondition(inside.points.count==4 && inside.skipped==2)
    precondition(inside.points.map{$0["break"] as? Bool == true} == [false,true,false,true])
    // The final point can be valid even if only its separator was lost.
    try first.dropLast().write(to:url)
    try RideJournal.append(resumed,to:url)
    let newline=RideJournal(try Data(contentsOf:url))
    precondition(newline.points.count==2 && newline.skipped==0)
}
try testInterruptedJournal()
print("Apple journal preserves resumed fixes after incomplete lines and marks internal gaps")
