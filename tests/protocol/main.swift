import Foundation

func invalid(_ mailbox: Mailbox, _ raw: Data) {
    do {
        _ = try mailbox.accept(raw,local:Data([1]))
        fatalError("Accepted invalid request")
    } catch {}
}
let probe = Mailbox()
precondition(probe.read(offset:0) == nil)
invalid(probe,Mailbox.request(0,size:19))
invalid(probe,Data([0x42,2]))
invalid(probe,Data([0x44,2]))
invalid(probe,Data([0x43]))
invalid(probe,Data(count:182))
_ = try probe.accept(Data([0x41,1]),local:Data([1]))
invalid(probe,Mailbox.request(0,size:19))
_ = try probe.accept(Data([0x42,2]),local:Data([2]))
invalid(probe,Mailbox.request(1,size:19))
invalid(probe,Mailbox.request(0,size:0))
invalid(probe,Mailbox.request(0,size:181))
let tooBig = Data(count:Mailbox.limit+1)
for i in stride(from:0,to:Mailbox.limit,by:128) {
    _ = try probe.accept(Mailbox.frame(tooBig,index:i,size:128),local:Data([1]))
}
invalid(probe,Mailbox.frame(tooBig,index:Mailbox.limit,size:128))
print(Mailbox.service,Mailbox.data,Mailbox.limit,Mailbox.maxChunk)
while let line = readLine() {
    #if canImport(JavaScriptCore)
    if line.hasPrefix("{") {
        let value=try JSONSerialization.jsonObject(with:Data(line.utf8)) as! [String:Any]
        let worker=try RecordingMesh(script:String(contentsOfFile:"dist/recording-mesh.js",encoding:.utf8),
                                     plan:value["plan"] as! [String:Any])
        let result=try worker.step(at:value["at"] as! Int64,fix:value["fix"] as? [String:Any],packet:value["packet"] as? String)
        print(try RecordingMesh.json(result))
        continue
    }
    #endif
    let args = line.split(separator:" ").map { Int($0)! }
    let length = args[0], size = args[1]
    let mailbox = Mailbox()
    let text = String(repeating:"a",count:length)
    let bytes = Data(text.utf8)
    let reply = Data((0..<length).map {UInt8(65+$0%26)})
    for i in stride(from:0,to:length,by:size) {
        let part = Mailbox.frame(bytes,index:i,size:size)
        print(part.base64EncodedString())
        let value = try mailbox.accept(part,local:i == 0 ? reply : Data([2]))
        precondition(i + size >= length ? value == text : value == nil)
    }
    var received = Data()
    for i in stride(from:0,to:length,by:size) {
        let request = Mailbox.request(i,size:size)
        print(request.base64EncodedString())
        let packet = try mailbox.accept(request,local:Data([3]))
        precondition(packet == nil)
        let response = mailbox.read(offset:0)!
        print(response.base64EncodedString())
        precondition(response.first == (i+size >= length ? 1 : 0))
        precondition(mailbox.read(offset:response.count+1) == nil)
        precondition(mailbox.read(offset:1) == response.dropFirst())
        received.append(mailbox.read(offset:1)!)
    }
    precondition(reply == received)
}
