import Foundation

/// Only the Watch and its complication extension use this app group.
enum WidgetStore {
    static var defaults:UserDefaults? {UserDefaults(suiteName:"group.org.openslopes.app")}
    static var stats:RideStats? {
        get {defaults?.data(forKey:"display").flatMap{try? JSONDecoder().decode(RideStats.self,from:$0)}}
        set {
            if let value=newValue {defaults?.set(try? JSONEncoder().encode(value),forKey:"display")}
            else {defaults?.removeObject(forKey:"display")}
        }
    }
    static var mountain:MountainSnapshot? {
        get {defaults?.data(forKey:"mountain").flatMap{try? JSONDecoder().decode(MountainSnapshot.self,from:$0)}}
        set {
            if let value=newValue {defaults?.set(try? JSONEncoder().encode(value),forKey:"mountain")}
            else {defaults?.removeObject(forKey:"mountain")}
        }
    }
}
