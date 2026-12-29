import Foundation

/// Framing shared with Android and Web Bluetooth. Only ASCII-encoded ciphertext
/// enters this layer. A frozen outbound copy is read back on the same connection.
final class Mailbox {
    static let service = "a41b3d22-749f-42ca-9fb5-bb54d9643120"
    static let data = "a41b3d22-749f-42ca-9fb5-bb54d9643121"
    static let limit = 24576
    static let maxChunk = 180
    private var input: Data?
    private var snapshot: Data?
    private var response: Data?
    private var invalid: NSError { NSError(domain: "OpenSlopes.Bluetooth",code: 1) }

    static func frame(_ bytes: Data, index: Int, size: Int) -> Data {
        let end = min(index + size, bytes.count)
        let flags: UInt8 = 0x40 | (index == 0 ? 1 : 0) | (end == bytes.count ? 2 : 0)
        return Data([flags]) + bytes[index..<end]
    }
    static func request(_ offset: Int, size: Int) -> Data {
        Data([0x50,UInt8(offset >> 8),UInt8(offset & 255),UInt8(size)])
    }
    func accept(_ bytes: Data, local: Data) throws -> String? {
        guard bytes.count >= 2, bytes.count <= Self.maxChunk+1, let flags = bytes.first else { throw invalid }
        if flags == 0x50 {
            guard bytes.count == 4, input == nil, let packet = snapshot else {throw invalid}
            let b = Array(bytes)
            let offset = Int(b[1])*256 + Int(b[2]), count = Int(b[3])
            guard count > 0, count <= Self.maxChunk, offset < packet.count else {throw invalid}
            let end = min(offset+count,packet.count)
            response = Data([end == packet.count ? 1 : 0]) + packet[offset..<end]
            return nil
        }
        guard flags >= 0x40, flags <= 0x43 else {throw invalid}
        if flags & 1 != 0 {
            input = Data()
            snapshot = local
            response = nil
        }
        guard let size = input?.count, size+bytes.count-1 <= Self.limit else {throw invalid}
        input?.append(bytes.dropFirst())
        if flags & 2 == 0 {return nil}
        guard let received = input, let packet = String(data: received, encoding:.ascii) else {throw invalid}
        input = nil
        return packet
    }
    func read(offset: Int) -> Data? {
        guard let value = response, offset >= 0, offset <= value.count else {return nil}
        return value.dropFirst(offset)
    }
}
