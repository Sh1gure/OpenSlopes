import Foundation

/// One request per ephemeral session. Public GETs use only the bundled
/// patterns, and never inherit the private relay's authentication header.
final class RelayClient: NSObject, URLSessionDataDelegate, @unchecked Sendable {
    private static let small = 20480, maximum = 12 * 1024 * 1024
    private typealias Completion = ([String: Any]?) -> Void
    private var bytes = Data()
    private var status = 0
    private var limit = 0
    private var completion: Completion?
    private var remoteData: ((String?) -> Void)?
    private static let allowed: [NSRegularExpression] = {
        guard let file = Bundle.main.url(forResource: "public-patterns", withExtension: "txt"),
              let text = try? String(contentsOf: file, encoding: .utf8) else { return [] }
        return text.split(separator: "\n").compactMap {
            try? NSRegularExpression(pattern: "\\A" + String($0) + "\\z")
        }
    }()
    static func send(_ endpoint:[String:Any], batch:[String:Any],
                     completion: (([String:Any]?) -> Void)?=nil) {
        guard let data = try? JSONSerialization.data(withJSONObject:batch),data.count <= small else {
            completion?(nil);return
        }
        post(endpoint, path: "/v1/sync", body: data, limit: small, completion: completion)
    }
    static func api(_ msg: [String:Any], completion: @escaping ([String:Any]?) -> Void) {
        guard let config = msg["config"] as? [String:Any],
              let route = msg["route"] as? String,
              ["mail","source","reports","account","vault"].contains(route),
              let text = msg["body"] as? String, text.utf8.count <= maximum,
              let limit = msg["max"] as? Int, (1...maximum).contains(limit) else {
            completion(nil);return
        }
        post(config, path: "/v2/" + route, body: Data(text.utf8), limit: limit, completion: completion)
    }
    private static func post(_ endpoint: [String:Any], path:String, body:Data, limit:Int, completion: Completion?) {
        guard let origin=endpoint["origin"] as? String,
              let token=endpoint["token"] as? String,
              token.range(of:"\\A[A-Za-z0-9_-]{43}\\z",options:.regularExpression) != nil,
              var url=URLComponents(string:origin),
              url.user == nil, url.password == nil, url.fragment == nil, url.query == nil,
              url.path.isEmpty, let host=url.host, !host.isEmpty
        else {completion?(nil);return}
        var authorized=url.scheme=="https"
        #if DEBUG && (targetEnvironment(simulator) || os(macOS))
        authorized = authorized || (url.scheme=="http" && host=="127.0.0.1")
        #endif
        url.path=path
        guard authorized, let target=url.url else {completion?(nil);return}
        var request=URLRequest(url:target,cachePolicy:.reloadIgnoringLocalCacheData,timeoutInterval:path=="/v1/sync" ? 10 : 30)
        request.httpMethod="POST"
        request.httpBody=body
        request.setValue("application/json",forHTTPHeaderField:"Content-Type")
        request.setValue("Bearer "+token,forHTTPHeaderField:"Authorization")
        let client=RelayClient()
        client.completion=completion
        client.perform(request, limit: limit)
    }
    static func resource(_ input:[String:Any], completion: @escaping (String?) -> Void) {
        guard let text = input["url"] as? String, text.utf8.count <= 1024,
              allowed.contains(where: { $0.firstMatch(in: text, range: NSRange(text.startIndex..., in:text)) != nil }),
              let target = URL(string:text), target.scheme == "https",
              let maximum = input["maximum"] as? Int, (1...8500000).contains(maximum) else {
            completion(nil);return
        }
        var request = URLRequest(url:target,cachePolicy:.reloadIgnoringLocalCacheData,timeoutInterval:25)
        request.setValue("OpenSlopes/0.3 (local ski logbook, official report viewer)",forHTTPHeaderField:"User-Agent")
        if target.host == "liftradar.eu" {
            request.setValue("OpenSlopes/0.3 (+https://slopes.shigure.fyi)",forHTTPHeaderField:"User-Agent")
        }
        // Request the report format explicitly to avoid a 200 error page.
        if target.path.hasPrefix("/the-mountain/mountain-conditions/") {
            request.setValue("text/html",forHTTPHeaderField:"Accept")
            request.setValue("en-US,en;q=0.8",forHTTPHeaderField:"Accept-Language")
        }
        let client=RelayClient()
        client.remoteData=completion
        client.perform(request, limit: maximum)
    }
    private func perform(_ original: URLRequest, limit: Int) {
        self.limit=limit
        var request=original
        request.httpShouldHandleCookies=false
        request.setValue("no-store",forHTTPHeaderField:"Cache-Control")
        let config=URLSessionConfiguration.ephemeral
        config.urlCache=nil
        config.httpCookieStorage=nil
        config.urlCredentialStorage=nil
        config.timeoutIntervalForResource=request.timeoutInterval+2
        config.waitsForConnectivity=false
        let session=URLSession(configuration:config,delegate:self,delegateQueue:nil)
        session.dataTask(with:request).resume()
        session.finishTasksAndInvalidate()
    }
    func urlSession(_ session:URLSession, task:URLSessionTask,
                    willPerformHTTPRedirection response:HTTPURLResponse,
                    newRequest request:URLRequest, completionHandler:@escaping (URLRequest?) -> Void) {
        completionHandler(nil)
    }
    func urlSession(_ session:URLSession, dataTask:URLSessionDataTask, didReceive response:URLResponse,
                    completionHandler:@escaping (URLSession.ResponseDisposition) -> Void) {
        guard let http=response as? HTTPURLResponse else {completionHandler(.cancel);return}
        status=http.statusCode
        if http.expectedContentLength>limit || (remoteData == nil && http.mimeType != "application/json") ||
            (status != 200 && (remoteData != nil || status < 400)) {
            completionHandler(.cancel)
        } else {completionHandler(.allow)}
    }
    func urlSession(_ session:URLSession, dataTask:URLSessionDataTask, didReceive chunk:Data) {
        guard bytes.count+chunk.count<=limit else { dataTask.cancel();return }
        bytes.append(chunk)
    }
    func urlSession(_ session:URLSession, task:URLSessionTask, didCompleteWithError error:Error?) {
        defer {completion=nil;remoteData=nil}
        if let source=remoteData {
            let value = error == nil && status==200 ? bytes.base64EncodedString() : nil
            DispatchQueue.main.async {source(value)}
        } else if let finish=completion {
            let result: [String:Any]?
            if error == nil, let raw=String(data:bytes,encoding:.utf8){
                result=["status":status,"raw":raw]
            } else if status != 0 && status != 200 {result=["status":status]}
            else {result=nil}
            DispatchQueue.main.async {finish(result)}
        }
    }
}
