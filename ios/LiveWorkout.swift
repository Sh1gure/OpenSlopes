import HealthKit
import Foundation

// Start only after an explicit choice. HealthKit owns source selection,
// workout energy and ring credit. Never send GPS or substitute an estimate.
@MainActor protocol LiveTraining: AnyObject {
    var ride:String? {get}
    func pause(_ paused:Bool)
    func finish(save:Bool) async throws
}
@available(iOS 26.0,watchOS 10.0,*)
@MainActor final class LiveWorkout: NSObject,LiveTraining,HKWorkoutSessionDelegate,HKLiveWorkoutBuilderDelegate {
    private let health=HKHealthStore()
    private let pulse=HKQuantityType(.heartRate)
    private let energy=HKQuantityType(.activeEnergyBurned)
    private let distance=HKQuantityType(.distanceDownhillSnowSports)
    private var running: HKWorkoutSession?
    private var builder: HKLiveWorkoutBuilder?
    private(set) var ride:String?
    var onPulse: ((Int64,Int)->Void)?
    var onEnergy: ((Int)->Void)?
    var onFailure: ((String)->Void)?
    var onControl: ((Bool)->Void)?
    private var state=false
    private var stopping=false
    private var stopWaiter: CheckedContinuation<Void,Never>?
    private var stopTimeout:Task<Void,Never>?
    private let denied="Allow workouts in Apple Health or keep recording with GPS only."

    func begin(id:String,sport:String,includePulse:Bool) async throws {
        guard ride==nil,HKHealthStore.isHealthDataAvailable() else {throw AppError(denied)}
        let type=HKObjectType.workoutType()
        var read:Set<HKObjectType>=[energy]
        if includePulse {read.insert(pulse)}
        try await health.requestAuthorization(toShare:[type,energy,distance],read:read)
        guard health.authorizationStatus(for:type) == .sharingAuthorized else {throw AppError(denied)}
        let configuration=HKWorkoutConfiguration()
        configuration.activityType = sport=="snowboard" ? .snowboarding : .downhillSkiing
        configuration.locationType = .outdoor
        let session=try HKWorkoutSession(healthStore:health,configuration:configuration)
        let writer=session.associatedWorkoutBuilder()
        let source=HKLiveWorkoutDataSource(healthStore:health,workoutConfiguration:configuration)
        if includePulse {source.enableCollection(for:pulse,predicate:nil)}
        else {source.disableCollection(for:pulse)}
        writer.dataSource=source
        writer.delegate=self;session.delegate=self
        ride=id;running=session;builder=writer;state=false
        let now=Date()
        session.startActivity(with:now)
        do {
            try await writer.beginCollection(at:now)
            let key="openslopes-live-"+id
            try await writer.addMetadata([HKMetadataKeySyncIdentifier:key,HKMetadataKeySyncVersion:1,
                                           HKMetadataKeyExternalUUID:key,HKMetadataKeyIndoorWorkout:false])
        }catch{
            writer.discardWorkout();session.end();reset()
            throw error
        }
    }
    func pause(_ paused:Bool){
        guard let session=running,state != paused,!stopping else {return}
        state=paused
        if paused {session.pause()} else {session.resume()}
    }
    private func signalStopped() {
        stopTimeout?.cancel();stopTimeout=nil
        let waiter=stopWaiter;stopWaiter=nil;waiter?.resume()
    }
    private func reset() {
        signalStopped()
        running?.delegate=nil;builder?.delegate=nil
        ride=nil;running=nil;builder=nil;stopping=false
    }
    func finish(save:Bool) async throws {
        guard let session=running,let writer=builder,!stopping else {return}
        stopping=true
        defer {session.end();reset()}
        let now=Date()
        if session.state != .ended && session.state != .stopped {
            await withCheckedContinuation { waiter in
                stopWaiter=waiter
                stopTimeout=Task { [weak self] in
                    try? await Task.sleep(nanoseconds:5_000_000_000)
                    if !Task.isCancelled {self?.signalStopped()}
                }
                session.stopActivity(with:now)
            }
        }
        try await writer.endCollection(at:now)
        if save {
            guard try await writer.finishWorkout() != nil else {throw AppError("Apple Health could not save the workout.")}
        } else {writer.discardWorkout()}
    }

    nonisolated func workoutSession(_ session:HKWorkoutSession,didChangeTo toState:HKWorkoutSessionState,
                                    from oldState:HKWorkoutSessionState,date:Date){
        Task { @MainActor in
            guard session===running else {return}
            if toState == .stopped || toState == .ended {
                signalStopped()
                if !stopping {
                    reset()
                    onFailure?("The Apple workout ended. Check your GPS recording.")
                }
            }else if !stopping && (toState == .paused || toState == .running) {
                let paused=toState == .paused
                if state != paused && oldState != .notStarted {state=paused;onControl?(paused)}
            }
        }
    }
    nonisolated func workoutSession(_ session:HKWorkoutSession,didFailWithError error:Error){
        Task { @MainActor in
            guard session===running else {return}
            if stopping {signalStopped();return}
            reset();onFailure?("The Apple workout ended. Check your GPS recording.")
        }
    }
    nonisolated func workoutBuilderDidCollectEvent(_ workoutBuilder:HKLiveWorkoutBuilder) {}
    nonisolated func workoutBuilder(_ writer:HKLiveWorkoutBuilder,didCollectDataOf types:Set<HKSampleType>){
        Task { @MainActor in
            guard writer===builder,!state,!stopping else {return}
            if types.contains(energy),let total=writer.statistics(for:energy)?.sumQuantity(){
                onEnergy?(Int(total.doubleValue(for:.kilocalorie()).rounded()))
            }
            if types.contains(pulse),let stats=writer.statistics(for:pulse),let reading=stats.mostRecentQuantity(),
               let date=stats.mostRecentQuantityDateInterval()?.end {
                let bpm=Int(reading.doubleValue(for:HKUnit.count().unitDivided(by:.minute())).rounded())
                if (20...250).contains(bpm){onPulse?(Int64(date.timeIntervalSince1970*1000),bpm)}
            }
        }
    }
}
