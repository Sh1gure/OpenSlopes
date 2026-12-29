import UIKit
import WebKit
import VisionKit
import AVFoundation
import CoreSpotlight

@main
final class AppDelegate: UIResponder, UIApplicationDelegate {
    var window: UIWindow?
    func application(_ application: UIApplication,
                     didFinishLaunchingWithOptions options: [UIApplication.LaunchOptionsKey: Any]?) -> Bool {
        let window = UIWindow(frame: UIScreen.main.bounds)
        window.rootViewController = SlopesController()
        self.window = window
        window.makeKeyAndVisible()
        ResortIndex.prepare()
        return true
    }
    func application(_ app:UIApplication,open url:URL,options:[UIApplication.OpenURLOptionsKey:Any]=[:]) -> Bool {
        PhoneHost.shared.open(url)
    }
    func application(_ app:UIApplication,continue activity:NSUserActivity,
                     restorationHandler:@escaping ([UIUserActivityRestoring]?)->Void) -> Bool {
        guard activity.activityType==CSSearchableItemActionType,
              let id=activity.userInfo?[CSSearchableItemActivityIdentifier] as? String,
              id.hasPrefix("mountain-") else {return false}
        PhoneHost.shared.show(["action":"resort","area":String(id.dropFirst(9))])
        return true
    }
    func applicationDidEnterBackground(_ application: UIApplication) {
        (window?.rootViewController as? SlopesController)?.suspendRadio()
    }
    func applicationDidBecomeActive(_ application: UIApplication) {
        (window?.rootViewController as? SlopesController)?.resumeRadio()
    }
}

/// A stable, private origin keeps WebKit's local database across bundle updates.
/// Only a single bundled document is served. There is no external navigation.
final class LocalDocument: NSObject, WKURLSchemeHandler {
    static let home = URL(string: "openslopes://app/")!
    func webView(_ webView: WKWebView, start task: WKURLSchemeTask) {
        guard task.request.url == Self.home,
              let file = Bundle.main.url(forResource: "OpenSlopes", withExtension: "html"),
              let data = try? Data(contentsOf: file, options: .mappedIfSafe) else {
            task.didFailWithError(AppError("Missing OpenSlopes document."))
            return
        }
        let response = URLResponse(url: Self.home, mimeType: "text/html",
                                   expectedContentLength: data.count, textEncodingName: "utf-8")
        task.didReceive(response)
        task.didReceive(data)
        task.didFinish()
    }
    func webView(_ webView: WKWebView, stop task: WKURLSchemeTask) {}
}

final class SlopesController: UIViewController, WKNavigationDelegate, WKScriptMessageHandler, WKUIDelegate {
    private var web: WKWebView!
    private let host = PhoneHost.shared
    private lazy var companion = PhoneCompanion(host)
    private let activity = RideActivity()
    private var recorder:Recording {host.recorder}
    private var dark=false
    private var scanReply: Reply?
    private var background = false
    private var plan: Message?
    private var internetPlan: Message?
    private var relayEndpoint: Message?
    private var nextInternet = Date.distantPast
    private var engine: RecordingMesh?
    private var timer: Timer?
    private var nextUpdate = Date.distantPast
    private var syncWarning: String?
    private var inbox: [(source:Int,mail:Bool,data:Message)] = []
    private lazy var radio = NearbyRadio { [weak self] data in
        self?.received(data)
    }
    override var preferredStatusBarStyle: UIStatusBarStyle { dark ? .lightContent : .darkContent }
    override func viewDidLoad() {
        super.viewDidLoad()
        host.onRadioUpdate = { [weak self] in self?.recordingChanged() }
        host.deliver = { [weak self] command in
            self?.web?.callAsyncJavaScript("window.onSlopesCommand?.(message)",arguments:["message":command],in:nil,in:.page)
        }
        host.services.monitor.callback={ [weak self] reading in
            self?.web?.callAsyncJavaScript("window.onSlopesHeart?.(reading)",arguments:["reading":reading],in:nil,in:.page)
        }
        companion.liveUpdate = { [weak self] value in self?.activity.show(value) }
        companion.publishState = { [weak self] value in
            self?.web?.callAsyncJavaScript("window.onWatch?.(data)",arguments:["data":value],in:nil,in:.page)
        }
        host.prepare()
        view.backgroundColor = .white
        let config = WKWebViewConfiguration()
        config.allowsInlineMediaPlayback = true
        config.setURLSchemeHandler(LocalDocument(), forURLScheme: "openslopes")
        config.userContentController.add(self, name: "openSlopes")
        web = WKWebView(frame: .zero, configuration: config)
        #if DEBUG && targetEnvironment(simulator)
        web.isInspectable=true
        #endif
        web.navigationDelegate = self
        web.uiDelegate = self
        web.scrollView.contentInsetAdjustmentBehavior = .never
        web.scrollView.bounces = false
        web.translatesAutoresizingMaskIntoConstraints = false
        view.addSubview(web)
        NSLayoutConstraint.activate([
            web.topAnchor.constraint(equalTo: view.topAnchor),
            web.leadingAnchor.constraint(equalTo: view.leadingAnchor),
            web.trailingAnchor.constraint(equalTo: view.trailingAnchor),
            web.bottomAnchor.constraint(equalTo: view.bottomAnchor)
        ])
        web.load(URLRequest(url: LocalDocument.home))
    }
    private func share(_ item:Any, folder:URL?=nil, reply:@escaping Reply){
        let sheet = UIActivityViewController(activityItems: [item], applicationActivities: nil)
        sheet.popoverPresentationController?.sourceView = view
        sheet.popoverPresentationController?.sourceRect = CGRect(x:view.bounds.midX,y:view.bounds.midY,width:1,height:1)
        sheet.completionWithItemsHandler = { _,_,_,error in
            if let folder {try? FileManager.default.removeItem(at:folder)}
            reply(nil,error?.localizedDescription)
        }
        present(sheet,animated:true)
    }
    private func notify(_ data: Message) {
        web?.callAsyncJavaScript("window.onNearby?.(data)", arguments: ["data":data], in:nil, in:.page)
    }
    private func endWorker() {
        engine=nil
        timer?.invalidate()
        timer=nil
    }
    private func failedWorker() {
        syncWarning="Locked sync paused. Reopen Friends to try again. Your GPS recording continues."
        endWorker()
        radio.stop()
        plan=nil
        internetPlan=nil
        relayEndpoint=nil
    }
    private func received(_ data: Message) {
        if !background {
            if data["error"] != nil {plan=nil}
            notify(data)
        } else if let packet=data["packet"] as? String { refreshPacket(packet) }
        else if data["error"] != nil {
            if internetPlan == nil {failedWorker()}
            else {
                radio.stop()
                plan=nil
                syncWarning="Nearby sync paused. GPS and internet sharing continue."
            }
        }
    }
    private func recordingChanged() {
        guard recorder.activeID != nil else {
            if background,let engine,let endpoint=relayEndpoint,
               let batch=try? engine.withdraw(at:Int64(Date().timeIntervalSince1970*1000))["batch"] as? Message {
                let task=UIApplication.shared.beginBackgroundTask(withName:"End private position sharing")
                RelayClient.send(endpoint,batch:batch){ _ in
                    if task != .invalid {UIApplication.shared.endBackgroundTask(task)}
                }
            }
            plan=nil
            internetPlan=nil
            relayEndpoint=nil
            endWorker()
            if background {radio.stop()}
            return
        }
        if background && Date()>=nextUpdate {refreshPacket(nil)}
    }
    private func refreshPacket(_ packet: String?) {
        guard background,let engine,let ride=recorder.activeID,
              ride == (plan?["ride"] as? String) || ride == (internetPlan?["ride"] as? String) else {return}
        do {
            let at=Int64(Date().timeIntervalSince1970*1000)
            let result=try engine.step(at:at,fix:recorder.latest,packet:packet)
            if plan != nil,let value=result["packet"] as? String {
                try radio.publish(value,start:false)
            }
            if let relayEndpoint,let batch=result["batch"] as? Message,Date()>=nextInternet {
                nextInternet=Date().addingTimeInterval(15)
                let ending=result["finished"] as? Bool == true
                RelayClient.send(relayEndpoint,batch:batch) { [weak self,weak engine] reply in
                    guard ending,let self,let engine,self.engine === engine,
                          let raw=reply?["raw"] as? String,
                          let data=try? JSONSerialization.jsonObject(with:Data(raw.utf8)) as? Message,
                          let stored=data["stored"] as? [String],
                          stored.count == (batch["write"] as? [Message])?.count else {return}
                    self.internetPlan=nil
                    self.relayEndpoint=nil
                    if self.plan==nil {self.endWorker()}
                }
            }
            if packet == nil {nextUpdate=Date().addingTimeInterval(18)}
            if let packet,let index=result["source"] as? Int,index>=0 {
                inbox.removeAll {$0.source==index && !$0.mail}
                inbox.append((index,result["mail"] as? Bool ?? false,["packet":packet,"at":at]))
                if inbox.count>48 {inbox.removeFirst()}
            }
        } catch {failedWorker()}
    }
    func suspendRadio() {
        guard !background else {return}
        background=true
        guard let ride=recorder.activeID,
              ride == (plan?["ride"] as? String) || ride == (internetPlan?["ride"] as? String),
              let file=Bundle.main.url(forResource:"recording-mesh",withExtension:"js") else {
            radio.stop()
            return
        }
        do {
            var combined: Message=["ride":ride]
            if let plan,let id=plan["ride"] as? String,id==ride {combined=plan}
            else {radio.stop()}
            if let internetPlan,let id=internetPlan["ride"] as? String,id==ride {
                combined["internet"]=internetPlan
            }
            nextInternet=Date.distantPast
            engine=try RecordingMesh(script:String(contentsOf:file,encoding:.utf8),plan:combined)
            refreshPacket(nil)
            guard engine != nil else {return}
            timer=Timer.scheduledTimer(withTimeInterval:20,repeats:true) { [weak self] _ in
                self?.recordingChanged()
            }
        } catch {failedWorker()}
    }
    func resumeRadio() {
        activity.show(host.live)
        background=false
        endWorker()
        if !inbox.isEmpty {
            notify(["inbox":inbox.map {$0.data}])
            inbox=[]
        }
        if let message=syncWarning { notify(["warning":message]);syncWarning=nil }
        web?.evaluateJavaScript("window.dispatchEvent(new Event('openslopesresume'))")
    }
    func webView(_ webView: WKWebView, decidePolicyFor navigationAction: WKNavigationAction,
                 decisionHandler: @escaping (WKNavigationActionPolicy) -> Void) {
        decisionHandler(navigationAction.request.url == LocalDocument.home ? .allow : .cancel)
    }
    func webViewWebContentProcessDidTerminate(_ webView: WKWebView) {
        endWorker()
        plan=nil
        internetPlan=nil
        relayEndpoint=nil
        inbox=[]
        radio.stop()
        host.prepare()
        webView.reload()
    }
    func userContentController(_ controller: WKUserContentController, didReceive message: WKScriptMessage) {
        guard message.frameInfo.isMainFrame, message.webView === web, web.url == LocalDocument.home,
              let input = message.body as? Message, let op = input["op"] as? String, let id = input["id"] as? Int else { return }
        let reply: Reply = { [weak self] result, error in
            self?.web.callAsyncJavaScript("window.onSlopesResponse?.(id,result,error)",
                arguments: ["id": id, "result": result ?? NSNull(), "error": (error as Any?) ?? NSNull()], in:nil,in:.page)
        }
        do {
            switch op {
            case "ready":
                #if DEBUG && targetEnvironment(simulator)
                if ProcessInfo.processInfo.arguments.contains("--check-webcrypto") {
                    web.evaluateJavaScript("typeof globalThis.crypto?.subtle?.encrypt === 'function'"){available,_ in
                        UserDefaults.standard.set(available as? Bool == true,forKey:"hasWebCrypto")
                    }
                }
                #endif
                reply(host.ready(),nil)
            case "appearance":
                dark=input["dark"] as? Bool==true
                UserDefaults.standard.set(input["locale"] as? String=="cs",forKey:"cs")
                view.backgroundColor=dark ? UIColor(red:0.07,green:0.13,blue:0.21,alpha:1):.white
                web.underPageBackgroundColor=view.backgroundColor
                overrideUserInterfaceStyle=dark ? .dark : .light
                setNeedsStatusBarAppearanceUpdate()
                reply(nil,nil)
            case "feedback":host.services.feedback(input);reply(nil,nil)
            case "preferences":host.preferences(input);reply(nil,nil)
            case "watch":
                guard let request=host.onWatchRequest else {throw AppError("Apple Watch is unavailable.")}
                request(input,reply)
            case "notify":
                if !((input["key"] as? String)?.hasPrefix("pause")==true ||
                     (input["key"] as? String)?.hasPrefix("finish")==true){
                    host.services.send(input["body"] as? String ?? input["text"] as? String ?? "",
                                  title:input["title"] as? String ?? "OpenSlopes",key:input["key"] as? String ?? "")
                }
                reply(nil,nil)
            case "sensor":try host.services.monitor.handle(input,reply)
            case "diagnostics","health","reminders":
                Task { @MainActor in
                    do {
                        if op=="diagnostics" {reply(await host.services.diagnostics(),nil)}
                        else if op=="reminders" {try await host.services.authorizeReminders(input);reply(nil,nil)}
                        else {reply(try await host.services.healthRequest(input),nil)}
                    }catch{reply(nil,error.localizedDescription)}
                }
            case "appSettings":
                if let url=URL(string:UIApplication.openSettingsURLString){UIApplication.shared.open(url)}
                reply(nil,nil)
            case "external":
                let phones=["+4201210","+420353542486","+420353815140","+41279660144","+14069955880",
                            "+16049355555","+4365416271","+4365416321","+4367688219224","+4353545633315"]
                guard let value=input["url"] as? String,value.utf8.count<=2048,let url=URL(string:value),
                      (url.scheme=="https" && url.host != nil && url.user==nil && url.password==nil) ||
                        phones.contains(where:{"tel:"+$0==value}) else {throw AppError("Invalid web address.")}
                UIApplication.shared.open(url){ok in reply(nil,ok ? nil : "The phone could not open this link.")}
            case "shareText":
                guard let text=input["text"] as? String,text.utf8.count<=15000 else {throw AppError("Invalid message.")}
                share(text,reply:reply)
            case "api":
                RelayClient.api(input) {data in reply(data,data==nil ? "Relay unavailable." : nil)}
            case "resource":
                RelayClient.resource(input) {data in reply(data,data==nil ? "Public data unavailable. Try again later." : nil)}
            case "mapAsset":
                guard let name=input["name"] as? String,
                      name.range(of:"^[a-z0-9-]{1,60}$",options:.regularExpression) != nil,
                      let file=Bundle.main.url(forResource:name,withExtension:"gz",subdirectory:"maps")
                else {throw AppError("Missing offline map.")}
                DispatchQueue.global(qos:.userInitiated).async {
                    let block=(try? Data(contentsOf:file,options:.mappedIfSafe))?.base64EncodedString()
                    DispatchQueue.main.async {
                        reply(block,block == nil ? "Could not read the offline map." : nil)
                    }
                }
            case "export":
                guard let filename=input["filename"] as? String,
                      filename == (filename as NSString).lastPathComponent,
                      (filename.hasPrefix("OpenSlopes-") || filename=="Trail-map.pdf"),
                      filename.count<=160 else {throw AppError("Invalid export name.")}
                let data:Data
                if let encoded=input["base64"] as? String,let content=Data(base64Encoded:encoded) {data=content}
                else if let text=input["text"] as? String {data=Data(text.utf8)}
                else {throw AppError("Invalid export file.")}
                let folder=FileManager.default.temporaryDirectory.appendingPathComponent(UUID().uuidString)
                try FileManager.default.createDirectory(at:folder,withIntermediateDirectories:false)
                let file=folder.appendingPathComponent(filename)
                try data.write(to:file,options:[.atomic,.completeFileProtection])
                share(file,folder:folder,reply:reply)
            case "copy":
                UIPasteboard.general.string = input["text"] as? String
                reply(nil,nil)
            case "scanQR":
                scanID(reply)
            case "relayExchange":
                guard let config=input["config"] as? Message,let batch=input["batch"] as? Message
                else {throw AppError("Invalid relay request.")}
                RelayClient.send(config,batch:batch) { data in
                    reply(data,data==nil ? "Relay unavailable." : nil)
                }
            case "relayPlan":
                if let value=input["plan"] as? Message {
                    guard !background,let ride=recorder.activeID,ride==(value["ride"] as? String),
                          let config=input["config"] as? Message else {reply(false,nil);return}
                    internetPlan=value
                    relayEndpoint=config
                } else {
                    internetPlan=nil
                    relayEndpoint=nil
                    if plan == nil {endWorker()}
                }
                reply(true,nil)
            case "meshBackgroundAvailable":
                reply(Bundle.main.url(forResource:"recording-mesh",withExtension:"js") != nil,nil)
            case "meshStart", "meshUpdate":
                guard let packet = input["packet"] as? String else {throw AppError("Missing Bluetooth message.")}
                if UIApplication.shared.applicationState != .background {
                    try radio.publish(packet, start: op == "meshStart")
                    plan=input["plan"] as? Message
                }
                reply(nil,nil)
            case "meshStop":
                radio.stop()
                if internetPlan == nil {endWorker()}
                plan=nil
                inbox=[]
                reply(nil,nil)
            default:
                recorder.handle(op,input,reply)
            }
        } catch { reply(nil,error.localizedDescription) }
    }
}

// WKWebView uses a local custom origin, which cannot rely on web camera
// permissions. Only a friend ID or an invitation reaches the review sheet.
extension SlopesController: DataScannerViewControllerDelegate {
    private func scanID(_ reply: @escaping Reply) {
        guard scanReply == nil, presentedViewController == nil,
              DataScannerViewController.isSupported else {
            reply(nil,"The camera scanner is unavailable. Use a QR image or paste the ID.")
            return
        }
        scanReply = reply
        AVCaptureDevice.requestAccess(for:.video) { [weak self] allowed in
            DispatchQueue.main.async {
                guard let self else {return}
                guard allowed, DataScannerViewController.isAvailable, self.presentedViewController == nil,
                      UIApplication.shared.applicationState != .background else {
                    self.finishScan(error:"Camera unavailable. Allow camera access or choose a saved QR code.")
                    return
                }
                let scanner = DataScannerViewController(recognizedDataTypes:[.barcode(symbologies:[.qr])],
                    qualityLevel:.balanced, recognizesMultipleItems:false, isHighlightingEnabled:true)
                scanner.delegate = self
                scanner.title = "Scan a friend’s ID"
                scanner.navigationItem.leftBarButtonItem = UIBarButtonItem(barButtonSystemItem:.cancel,
                    target:self, action:#selector(self.cancelScan))
                let navigation = UINavigationController(rootViewController:scanner)
                navigation.modalPresentationStyle = .fullScreen
                self.present(navigation, animated:true) {
                    do {try scanner.startScanning()}
                    catch {self.finishScan(error:"Camera unavailable. Choose a QR image or paste the ID.")}
                }
            }
        }
    }

    @objc private func cancelScan() {finishScan()}

    private func finishScan(_ value: String? = nil, error: String? = nil) {
        guard let reply=scanReply else {return}
        scanReply=nil
        if let navigation=presentedViewController as? UINavigationController,
           let scanner=navigation.viewControllers.first as? DataScannerViewController {
            scanner.stopScanning()
            navigation.dismiss(animated:true) {reply(value,error)}
        } else {reply(value,error)}
    }

    func dataScanner(_ dataScanner: DataScannerViewController,
                     didAdd addedItems:[RecognizedItem], allItems:[RecognizedItem]) {
        for item in addedItems {
            if case .barcode(let code) = item, let text=code.payloadStringValue,
               (text.hasPrefix("OS1-") && text.count<=90) ||
                 (text.utf8.count<=12500 && (text.hasPrefix("OS2.") || text.contains("#OS2."))) {
                finishScan(text)
                return
            }
        }
    }
    func dataScanner(_ dataScanner: DataScannerViewController,
                     becameUnavailableWithError error: DataScannerViewController.ScanningUnavailable) {
        finishScan(error:"Scanning stopped. Choose a QR image or paste the ID.")
    }
}
