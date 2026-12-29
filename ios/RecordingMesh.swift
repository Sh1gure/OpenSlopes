import Foundation
import Security
import JavaScriptCore

/// Same code as the foreground app, in a short-lived, DOM-free JS context.
/// No script can be supplied over Bluetooth. The worker receives only data
/// through typed arguments. The phone's permanent private key stays in WebKit.
final class RecordingMesh {
    enum Failure: Error {case unavailable}
    private let context: JSContext
    private let worker: JSValue

    static func json(_ data: [String:Any]) throws -> String {
        String(decoding: try JSONSerialization.data(withJSONObject:data),as:UTF8.self)
    }

    init(script: String, plan: [String:Any]) throws {
        guard let context=JSContext(),
              let worker=context.evaluateScript(script+"\nRecordingMesh;"),
              context.exception == nil,
              worker.invokeMethod("install",withArguments:[try Self.json(plan)])?.toString() == "ready",
              context.exception == nil else {throw Failure.unavailable}
        self.context=context
        self.worker=worker
    }
    func withdraw(at:Int64) throws -> [String:Any] {
        try step(at:at,fix:nil,packet:nil,stop:true)
    }
    func step(at: Int64, fix: [String:Any]?, packet: String?,stop:Bool=false) throws -> [String:Any] {
        var random=Data(count:864)
        let status=random.withUnsafeMutableBytes { raw in
            SecRandomCopyBytes(kSecRandomDefault,raw.count,raw.baseAddress!)
        }
        guard status == errSecSuccess else {throw Failure.unavailable}
        let args: [Any]=[NSNumber(value:at),try fix.map(Self.json) ?? "",packet ?? "",random.base64EncodedString(),stop]
        guard let output=worker.invokeMethod("step",withArguments:args)?.toString(),
              context.exception == nil,
              let data=try JSONSerialization.jsonObject(with:Data(output.utf8)) as? [String:Any]
        else {throw Failure.unavailable}
        return data
    }
}
