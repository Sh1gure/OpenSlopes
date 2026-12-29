import ActivityKit
import Foundation

// No coordinates, altimeter history or health samples enter ActivityKit.
struct LiveStatus:ActivityAttributes {
    typealias ContentState=RideStats
    let ride:String
}
