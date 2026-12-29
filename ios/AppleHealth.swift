import Foundation
import HealthKit

/// Called only from the user's Health screens. A read denial yields no
/// matching samples. Never infer a read grant from an authorization reply.
@MainActor final class AppleHealth {
    let store=HKHealthStore()
    let workout=HKObjectType.workoutType()
    let pulse=HKQuantityType(.heartRate)
    private let ski=HKQuantityType(.distanceDownhillSnowSports)
    private let walk=HKQuantityType(.distanceWalkingRunning)
    private let unavailable=AppError("Check Apple Health permissions and the workout dates.")
    private var writing=false
    private func authorize(_ m:Message) async throws {
        guard let fields=m["types"] as? [String] else {throw unavailable}
        var read=Set<HKObjectType>(),write=Set<HKSampleType>()
        for key in fields {
            switch key {
            case "readHeart":read.insert(pulse)
            case "readWorkout":read.insert(workout)
            case "writeHeart":write.insert(pulse)
            case "writeWorkout":write.insert(workout)
            case "writeDistance":write.insert(m["sport"] as? String == "uphill" ? walk:ski)
            default:throw unavailable
            }
        }
        try await store.requestAuthorization(toShare:write,read:read)
        guard write.allSatisfy({store.authorizationStatus(for:$0) == .sharingAuthorized}) else {throw unavailable}
    }
    private func date(_ n: Int64) -> Date {Date(timeIntervalSince1970:Double(n)/1000)}
    private func milliseconds(_ date: Date) -> Int64 {Int64((date.timeIntervalSince1970*1000).rounded())}
    private func interval(_ m:Message) throws -> (Int64,Int64) {
        guard let a=(m["from"] as? NSNumber)?.int64Value,let b=(m["to"] as? NSNumber)?.int64Value,
              a>=0,b>a,b-a<=31*86400000,date(b)<=Date().addingTimeInterval(60) else {throw unavailable}
        return (a,b)
    }
    private func history(_ from: Int64,_ to: Int64) async throws -> [HKWorkout] {
        let dates=HKQuery.predicateForSamples(withStart:date(from),end:date(to+1))
        let types=NSCompoundPredicate(orPredicateWithSubpredicates:
            [HKWorkoutActivityType.downhillSkiing,.snowboarding,.hiking].map {HKQuery.predicateForWorkouts(with:$0)})
        let query=HKSampleQueryDescriptor(predicates:[.workout(NSCompoundPredicate(andPredicateWithSubpredicates:[dates,types]))],
                                          sortDescriptors:[SortDescriptor(\.startDate,order:.reverse)],limit:4000)
        return try await query.result(for:store)
    }
    private func isOurs(_ row: HKWorkout) -> Bool {
        guard let main=Bundle.main.bundleIdentifier else {return false}
        let source=row.sourceRevision.source.bundleIdentifier
        return source==main || source==main+".watchkitapp"
    }
    private func save(_ m:Message) async throws -> Message {
        guard !writing else {throw AppError("A save is already open.")}
        writing=true
        defer {writing=false}
        let (from,to)=try interval(m)
        guard to-from<=86400000,let sport=m["sport"] as? String,["ski","snowboard","uphill"].contains(sport),
              let key=m["workoutId"] as? String,key=="os-"+sport+"-"+String(from),
              let legs=m["sections"] as? [Message], (1...500).contains(legs.count),
              let heart=m["samples"] as? [Message],heart.count<=180000 else {throw unavailable}
        let distance=sport=="uphill" ? walk : ski
        let config=HKWorkoutConfiguration()
        config.activityType = sport=="uphill" ? .hiking : sport=="snowboard" ? .snowboarding : .downhillSkiing
        config.locationType = .outdoor
        for t in ([workout,distance] as [HKSampleType]) + (heart.isEmpty ? []:[pulse]) {
            if store.authorizationStatus(for:t) != .sharingAuthorized {throw unavailable}
        }
        for r in try await history(from,to) where r.workoutActivityType==config.activityType {
            let a=milliseconds(r.startDate),b=milliseconds(r.endDate)
            let overlap=min(to,b)-max(from,a)
            if r.metadata?[HKMetadataKeySyncIdentifier] as? String == key || a==from ||
                Double(overlap)>=0.8*Double(max(to-from,b-a)) {return ["duplicate":true]}
        }
        var values=[HKSample]()
        var previous=from
        for (i,leg) in legs.enumerated(){
            let (a,b)=try interval(leg)
            guard a>=previous,b<=to,let metres=leg["distance"] as? Double,(0...1000000).contains(metres) else {throw unavailable}
            values.append(HKQuantitySample(type:distance,quantity:HKQuantity(unit:.meter(),doubleValue:metres),
                start:date(a),end:date(b),metadata:[HKMetadataKeySyncIdentifier:key+"-distance-\(i)",HKMetadataKeySyncVersion:1]))
            previous=b
        }
        let unit=HKUnit.count().unitDivided(by:.minute())
        previous=from-1
        for v in heart {
            guard let t=(v["t"] as? NSNumber)?.int64Value,t>previous,t<=to,let bpm=v["bpm"] as? Double,
                  (20...250).contains(bpm) else {throw unavailable}
            values.append(HKQuantitySample(type:pulse,quantity:HKQuantity(unit:unit,doubleValue:bpm),
                start:date(t),end:date(t),metadata:[HKMetadataKeySyncIdentifier:"os-ble-\(t)",HKMetadataKeySyncVersion:1]))
            previous=t
        }
        let builder=HKWorkoutBuilder(healthStore:store,configuration:config,device:.local())
        do {
            try await builder.beginCollection(at:date(from))
            try await builder.addMetadata([HKMetadataKeySyncIdentifier:key,HKMetadataKeySyncVersion:1,
                                           HKMetadataKeyExternalUUID:key,HKMetadataKeyIndoorWorkout:false])
            for i in stride(from:0,to:values.count,by:400) {
                try await builder.addSamples(Array(values[i..<min(values.count,i+400)]))
            }
            try await builder.endCollection(at:date(to))
            guard try await builder.finishWorkout() != nil else {throw unavailable}
        } catch {builder.discardWorkout();throw error}
        return ["duplicate":false]
    }
    func handle(_ input:Message) async throws -> Message {
        guard HKHealthStore.isHealthDataAvailable() else {throw unavailable}
        switch input["method"] as? String {
        case "authorize":try await authorize(input);return [:]
        case "save":return try await save(input)
        case "sessions":
            let (from,to)=try interval(input)
            let items:[Message]=try await history(from,to).compactMap { row -> Message? in
                let own=isOurs(row)
                if row.workoutActivityType == .hiking && !own {return nil}
                let type = row.workoutActivityType == .hiking ? "uphill" : row.workoutActivityType == .snowboarding ? "snowboard":"ski"
                return ["start":milliseconds(row.startDate),"end":milliseconds(row.endDate),"sport":type,"own":own]
            }
            return ["workouts":items]
        case "read":
            let (from,to)=try interval(input)
            let predicate=HKQuery.predicateForSamples(withStart:date(from),end:date(to+1),options:.strictStartDate)
            let query=HKSampleQueryDescriptor(predicates:[.quantitySample(type:pulse,predicate:predicate)],
                sortDescriptors:[SortDescriptor(\.startDate)],limit:180000)
            let unit=HKUnit.count().unitDivided(by:.minute())
            let list:[Message]=try await query.result(for:store).map {
                ["t":milliseconds($0.startDate),"bpm":Int($0.quantity.doubleValue(for:unit).rounded())]
            }
            return ["samples":list]
        default:throw unavailable
        }
    }
}
