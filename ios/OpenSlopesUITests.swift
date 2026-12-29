import XCTest
import CoreLocation

/// Run on a clean temporary simulator. XCTest supplies its own GPS fixes.
@MainActor
final class OpenSlopesUITests: XCTestCase {
    let app = XCUIApplication()

    @discardableResult
    private func waitFor(_ element: XCUIElement, _ description: String) -> XCUIElement {
        XCTAssertTrue(element.waitForExistence(timeout: 15), "Missing \(description)\n\(app.debugDescription)")
        return element
    }
    private func tap(_ label: String) {
        waitFor(app.buttons[label].firstMatch, label).tap()
    }
    private func expect(_ text: String) {
        let match = NSPredicate(format: "label CONTAINS[c] %@", text)
        waitFor(app.descendants(matching: .any).matching(match).firstMatch, text)
    }
    private func launch() {
        continueAfterFailure = false
        app.launch()
        waitFor(app.buttons["Start recording"].firstMatch, "home")
    }

    // The local harness supplies a one-use relay and another installation's ID.
    // Ordinary Xcode runs work without access to any hosted service.
    func testInternetRelay() throws {
        let env=ProcessInfo.processInfo.environment
        guard let invite=env["OS_TEST_INVITE"],let peer=env["OS_TEST_FRIEND"],
              let control=env["OS_TEST_CONTROL"],control.hasPrefix("http://127.0.0.1:")
        else {throw XCTSkip("Use tests/ios-relay.mjs for the two-way loopback test.")}
        XCUIDevice.shared.location=XCUILocation(location:CLLocation(latitude:46.015,longitude:7.757))
        defer {XCUIDevice.shared.location=nil}
        launch()
        tap("Friends")
        tap("My ID")
        let id=try XCTUnwrap(waitFor(app.textFields.firstMatch,"friend ID").value as? String)
        tap("Close")
        func checkPeer(_ path:String,body:String?=nil,expected:String) {
            var request=URLRequest(url:URL(string:control+path)!)
            if let body {
                request.httpMethod="POST"
                request.httpBody=Data(body.utf8)
            }
            let done=expectation(description:path)
            URLSession.shared.dataTask(with:request) { data,response,error in
                XCTAssertNil(error)
                XCTAssertEqual(String(decoding:data ?? Data(),as:UTF8.self),expected)
                done.fulfill()
            }.resume()
            wait(for:[done],timeout:path=="/background" ? 52:12)
        }
        checkPeer("/pair",body:id,expected:"")
        tap("Add a friend")
        let nickname=waitFor(app.textFields.firstMatch,"nickname")
        nickname.tap()
        nickname.typeText("Finn")
        if app.buttons["Done"].firstMatch.exists {app.buttons["Done"].firstMatch.tap()}
        let code=app.textFields.element(boundBy:1)
        code.tap()
        code.typeText(peer)
        if app.buttons["Done"].firstMatch.exists {app.buttons["Done"].firstMatch.tap()}
        tap("Add friend")
        tap("Connect a relay")
        let input=waitFor(app.secureTextFields.firstMatch,"private invite")
        input.tap()
        input.typeText(invite)
        if app.buttons["Done"].firstMatch.exists {app.buttons["Done"].firstMatch.tap()}
        tap("Connect relay")
        let expiry=env["OS_TEST_EXPIRY"]=="1"
        if expiry {
            expect("Last sync at")
            checkPeer("/clock",expected:"sent")
            tap("Sync now")
        }
        expect("Last known")
        if expiry {checkPeer("/offline",expected:"offline")}
        app.terminate()
        launch()
        tap("Friends")
        let person=NSPredicate(format:"label CONTAINS[c] 'Finn' AND label CONTAINS[c] 'Last known'")
        waitFor(app.buttons.matching(person).firstMatch,"saved pin").tap()
        expect("Expires at")
        if expiry {
            expect("Pařezovka")
            keep("Klínovec near expiry")
            tap("Show on map")
            let label=NSPredicate(format:"label CONTAINS[c] 'Finn' AND label CONTAINS[c] 'Last known'")
            let pin=app.buttons.matching(label).firstMatch
            waitFor(pin,"Offline pin")
            expect("Krušné hory")
            keep("Klínovec last known")
            let gone=XCTNSPredicateExpectation(predicate:NSPredicate(format:"exists == false"),object:pin)
            wait(for:[gone],timeout:52)
            checkPeer("/expired",expected:"expired")
            keep("Klínovec expired")
            tap("Friends")
            let friend=NSPredicate(format:"label CONTAINS[c] 'Finn'")
            waitFor(app.buttons.matching(friend).firstMatch,"friend after expiry").tap()
            XCTAssertFalse(app.buttons["Show on map"].exists)
            XCTAssertFalse(app.buttons["Clear pin"].exists)
            return
        }
        tap("Clear pin")
        tap("Close")
        tap("OpenSlopes")
        tap("Start recording")
        expect("GPS ±")
        tap("Friends")
        let name=NSPredicate(format:"label CONTAINS[c] 'Finn'")
        waitFor(app.buttons.matching(name).firstMatch,"friend").tap()
        let toggle=NSPredicate(format:"label BEGINSWITH[c] 'Share my position'")
        waitFor(app.descendants(matching:.any).matching(toggle).firstMatch,"position switch").tap()
        expect("min left")
        tap("Close")
        tap("OpenSlopes")
        expect("Stop sharing")
        checkPeer("/pin",expected:"received")
        XCUIDevice.shared.press(.home)
        XCTAssertTrue(app.wait(for:.runningBackground,timeout:6))
        XCUIDevice.shared.location=XCUILocation(location:CLLocation(latitude:46.01466,longitude:7.75726))
        checkPeer("/background",expected:"updated")
        app.activate()
        tap("Pause")
        expect("Recording paused")
        checkPeer("/stop",expected:"cleared")
        tap("Finish")
        tap("Discard recording")
        tap("Discard")
        tap("Friends")
        tap("Manage")
        tap("Disconnect relay")
        expect("Connect a relay")
    }

    // This test uses the real Android app running on a separate emulator.
    // The local harness coordinates taps and GPS fixes, never decryption.
    func testMixedGroup() throws {
        let env=ProcessInfo.processInfo.environment
        guard let invite=env["OS_MIX_INVITE"],let peer=env["OS_MIX_FRIEND"],
              let control=env["OS_MIX_CONTROL"],control.hasPrefix("http://127.0.0.1:")
        else {throw XCTSkip("Use tests/mixed-group.mjs with a clean iPhone and Android emulator.")}
        continueAfterFailure=false
        let device=XCUIDevice.shared
        func fix(_ lat:Double,_ lon:Double,_ z:Double) {
            let at=CLLocation(coordinate:CLLocationCoordinate2D(latitude:lat,longitude:lon),altitude:z,
                             horizontalAccuracy:4,verticalAccuracy:4,course:45,speed:14,timestamp:Date())
            device.location=XCUILocation(location:at)
        }
        defer {device.location=nil}
        func Android(_ name:String,_ body:String?=nil) {
            var request=URLRequest(url:URL(string:control+"/"+name)!)
            request.httpMethod="POST"
            request.httpBody=Data((body ?? "").utf8)
            request.timeoutInterval=56
            let done=expectation(description:name)
            URLSession.shared.dataTask(with:request) { data,response,error in
                XCTAssertNil(error)
                XCTAssertEqual(String(decoding:data ?? Data(),as:UTF8.self),"done")
                done.fulfill()
            }.resume()
            wait(for:[done],timeout:60)
        }
        func friend(_ other:String="Finn"){
            let filter=NSPredicate(format:"label CONTAINS[c] 'Finn' AND label CONTAINS[c] %@",other)
            waitFor(app.buttons.matching(filter).firstMatch,"Android contact · "+other).tap()
        }
        launch()
        tap("Friends");tap("My ID")
        let myID=try XCTUnwrap(waitFor(app.textFields.firstMatch,"friend ID").value as? String)
        tap("Close")
        Android("pair",myID)
        tap("Add a friend")
        let field=waitFor(app.textFields.firstMatch,"name")
        field.tap();field.typeText("Finn")
        if app.buttons["Done"].firstMatch.exists {app.buttons["Done"].firstMatch.tap()}
        let code=app.textFields.element(boundBy:1)
        code.tap();code.typeText(peer)
        if app.buttons["Done"].firstMatch.exists {app.buttons["Done"].firstMatch.tap()}
        tap("Add friend")
        tap("Connect a relay")
        let relay=waitFor(app.secureTextFields.firstMatch,"relay")
        relay.tap();relay.typeText(invite)
        if app.buttons["Done"].firstMatch.exists {app.buttons["Done"].firstMatch.tap()}
        tap("Connect relay")
        expect("Last sync at")
        expect("No shared position")
        tap("Delivery");tap("Turn on inbox")
        expect("Turn off inbox")
        tap("Close")
        Android("summary")
        tap("Sync now")
        friend("7 runs")
        expect("min moving")
        XCTAssertFalse(app.buttons["Show on map"].exists)
        XCTAssertFalse(app.staticTexts["Private Klínovec test"].exists)
        keep("Klínovec mixed summary")
        tap("Close")
        Android("send")
        tap("Sync now")
        friend("Locate")
        expect("Expires at")
        expect("Pařezovka")
        keep("Klínovec mixed pin")
        tap("Show on map")
        let label=NSPredicate(format:"label CONTAINS[c] 'Finn' AND label CONTAINS[c] 'Recent'")
        waitFor(app.buttons.matching(label).firstMatch,"Finn on the map")
        expect("Krušné hory")
        keep("Klínovec Android pin on iPhone")
        Android("pause")
        tap("Friends");tap("Sync now")
        friend("7 runs")
        XCTAssertFalse(app.buttons["Show on map"].exists)
        tap("Close");tap("OpenSlopes")
        fix(50.39684,12.96992,1226)
        tap("Start recording");expect("GPS ±")
        fix(50.39697,12.97021,1223)
        tap("Friends");friend()
        let pin=NSPredicate(format:"label BEGINSWITH[c] 'Share my position'")
        waitFor(app.descendants(matching:.any).matching(pin).firstMatch,"position switch").tap()
        expect("min left")
        tap("Close");tap("OpenSlopes")
        expect("Stop sharing")
        Android("received")
        device.press(.home)
        XCTAssertTrue(app.wait(for:.runningBackground,timeout:6))
        fix(50.39710,12.97045,1217)
        Android("updated")
        app.activate()
        tap("Pause");expect("Recording paused")
        Android("withdrawn")
        tap("Finish");tap("Discard recording");tap("Discard")
        tap("Friends")
        friend("7 runs")
        expect("min moving")
        tap("Close")
        Android("revoke")
        tap("Sync now")
        friend("No shared position")
        expect("No shared days yet")
        XCTAssertFalse(app.staticTexts["7 runs"].exists)
    }

    // The test runner creates a one-use, loopback-only server and synthetic
    // account. Never use real credentials or real recordings for this test.
    func testAndroidBackupRestore() throws {
        let env=ProcessInfo.processInfo.environment
        guard let invite=env["OS_VAULT_INVITE"],invite.hasPrefix("http://127.0.0.1:"),
              let key=env["OS_VAULT_KEY"],let password=env["OS_VAULT_PASSWORD"] else {
            throw XCTSkip("Use tests/mixed-backup.mjs with two disposable simulators.")
        }
        func enter(_ element:XCUIElement,_ value:String){
            waitFor(element,"form input").tap()
            element.typeText(value)
            let done=app.buttons["Done"].firstMatch
            if done.exists && done.isHittable {done.tap()}
        }
        func row(_ text:String){
            let test=NSPredicate(format:"label CONTAINS[c] %@",text)
            waitFor(app.buttons.matching(test).firstMatch,text).tap()
        }
        launch()
        tap("Settings")
        row("Private backup & account")
        enter(app.secureTextFields.firstMatch,invite)
        tap("Check server")
        expect("Email")
        enter(app.textFields.firstMatch,"ski-test@example.invalid")
        enter(app.secureTextFields.firstMatch,password)
        tap("Sign in")
        tap("Unlock backup")
        enter(app.secureTextFields.firstMatch,key)
        tap("Unlock")
        expect("0 selected")
        tap("Restore or remove")
        expect("Only online")
        XCTAssertFalse(app.staticTexts["Private note on Android"].exists)
        keep("Klínovec iPhone available")
        row("Klínovec transfer")
        tap("Restore to this device")
        tap("Confirm")
        expect("1 selected")
        tap("Close")
        app.terminate()
        launch()
        tap("Logbook")
        row("Klínovec transfer")
        expect("Pařezovka")
        expect("Dámská")
        keep("Klínovec iPhone restored")
        tap("Run table")
        expect("Pařezovka")
        expect("Dámská")
        keep("Klínovec iPhone restored runs")
    }

    private func openArea(_ command:String="resort") {
        let prompt=XCUIApplication(bundleIdentifier:"com.apple.springboard").alerts.buttons["Open"].firstMatch
        if prompt.exists {prompt.tap()}
        app.open(URL(string:"openslopes://"+command+"/bcdeff232b")!)
        if prompt.waitForExistence(timeout:1) {prompt.tap()}
        expect("Klínovec")
    }
    private func keep(_ name:String){
        let screenshot=XCTAttachment(screenshot:XCUIScreen.main.screenshot())
        screenshot.name=name;screenshot.lifetime = .keepAlways
        add(screenshot)
    }
    func testKlinovecAerial() {
        continueAfterFailure=false
        openArea()
        expect("Krušné hory")
        tap("Map layers")
        let aerial = NSPredicate(format:"label CONTAINS[c] %@", "Aerial photo")
        let control=app.descendants(matching:.any).matching(aerial).firstMatch
        waitFor(control,"Aerial photo").tap()
        // The switch is rebuilt when the separate local file finishes loading.
        let enabled=NSPredicate(format:"label CONTAINS[c] %@ AND value == '1'", "Aerial photo")
        let confirmed=app.descendants(matching:.any).matching(enabled).firstMatch
        waitFor(confirmed,"Aerial photo enabled")
        tap("Close")
        expect("Ortofoto 2025")
        keep("Klínovec iPhone aerial")
        tap("Switch to 3D view")
        expect("Ortofoto 2025")
        keep("Klínovec iPhone tilted")
        tap("Switch to 2D view")
        tap("Map layers")
        let sunlight=NSPredicate(format:"label CONTAINS[c] %@", "Sunlight & shadows")
        waitFor(app.buttons.matching(sunlight).firstMatch,"Sunlight & shadows").tap()
        let localTime=NSPredicate(format:"label == 'Time zone' AND value CONTAINS %@", "Europe/Prague")
        waitFor(app.descendants(matching:.any).matching(localTime).firstMatch,"Klínovec time zone")
        tap("Show sunlight")
        expect("UTC+")
        keep("Klínovec iPhone sunlight")
        tap("Hide sunlight")
        tap("Try a sample day")
        expect("Pařezovka")
        expect("Ortofoto 2025")
        keep("Klínovec iPhone aerial sample")
    }
    // Exercise a Czech first launch and the operator's two ends of Dámská.
    // Always use the local overview. The school link is never followed.
    func testKlinovecMeetings(){
        continueAfterFailure=false
        app.launchArguments += ["-AppleLanguages", "(cs)", "-AppleLocale", "cs_CZ"]
        app.launch()
        waitFor(app.buttons["Spustit záznam"].firstMatch,"Czech home")
        openArea()
        tap("Vrstvy mapy")
        let name=NSPredicate(format:"label CONTAINS[c] %@", "Letecký snímek")
        waitFor(app.descendants(matching:.any).matching(name).firstMatch,"ortofoto").tap()
        let on=NSPredicate(format:"label CONTAINS[c] %@ AND value == '1'", "Letecký snímek")
        waitFor(app.descendants(matching:.any).matching(on).firstMatch,"local aerial")
        tap("Zavřít")
        tap("Průvodce")
        tap("Místa srazu a parkování")
        expect("P6 P7")
        keep("Klínovec iPhone setkání")
        let row=NSPredicate(format:"label CONTAINS[c] %@", "horní stanice")
        waitFor(app.buttons.matching(row).firstMatch,"meeting 3").tap()
        expect("Poloha je orientační")
        tap("Ukázat okolí srazu")
        let marker=NSPredicate(format:"label BEGINSWITH %@", "Okolí srazu 3")
        let area=waitFor(app.buttons.matching(marker).firstMatch,"Dámská upper station")
        keep("Klínovec iPhone sraz")
        area.tap()
        tap("Skrýt místo srazu")
        XCTAssertTrue(area.waitForNonExistence(timeout:4))
        app.terminate()
    }
    func testKlinovecLaps() {
        continueAfterFailure=false
        openArea()
        tap("Try a sample day")
        expect("Pařezovka")
        let speed=NSPredicate(format:"label CONTAINS[c] 'Top speed'")
        waitFor(app.buttons.matching(speed).firstMatch,"Top speed on the map").tap()
        expect("09:18:46")
        expect("Replay run")
        keep("Klínovec iPhone Pařezovka peak")
        tap("Full day")
        tap("Compare")
        expect("Select two runs")
        tap("Compare")
        expect("Side by side")
        expect("ČÚZK DMR 5G")
        let separate=waitFor(app.switches["Side by side"].firstMatch,"Side by side")
        separate.tap()
        let chosen=NSPredicate(format:"label == 'Side by side' AND value == '1'")
        waitFor(app.switches.matching(chosen).firstMatch,"Two maps")
        expect("Dámská")
        expect("ČÚZK DMR 5G")
        keep("Klínovec iPhone compare")
        tap("Close")
        tap("OpenSlopes")
    }

    func testKlinovecOffline() {
        continueAfterFailure=false
        openArea()
        expect("Krušné hory")
        keep("Klínovec iPhone")
        tap("Try a sample day")
        expect("Pařezovka")
        keep("Klínovec sample")
        tap("OpenSlopes")
        openArea("conditions")
        expect("Update forecast")
        keep("Klínovec conditions")
    }

    // Run on a disposable phone with a Dynamic Island and location access.
    func testKlinovecActivity() throws {
        guard ProcessInfo.processInfo.environment["SIMULATOR_MODEL_IDENTIFIER"]=="iPhone18,1" ||
              ProcessInfo.processInfo.environment["SIMULATOR_MODEL_IDENTIFIER"]=="iPhone18,3" else {
            throw XCTSkip("This test targets the iPhone 17 or 17 Pro simulator.")
        }
        continueAfterFailure=false
        let home=XCUIApplication(bundleIdentifier:"com.apple.springboard")
        let device=XCUIDevice.shared
        func delay(_ seconds:TimeInterval) {
            let time=expectation(description:"GPS update")
            DispatchQueue.main.asyncAfter(deadline:.now()+seconds){time.fulfill()}
            wait(for:[time],timeout:seconds+6)
        }
        func fix(_ lat:Double,_ lon:Double,_ height:Double) {
            let p=CLLocation(coordinate:CLLocationCoordinate2D(latitude:lat,longitude:lon),altitude:height,
                             horizontalAccuracy:4,verticalAccuracy:4,course:45,speed:14,timestamp:Date())
            device.location=XCUILocation(location:p)
        }
        defer {device.location=nil}
        fix(50.39684,12.96992,1226)
        openArea()
        tap("Start recording")
        expect("GPS ±")
        for (lat,lon,z) in [(50.39697,12.97021,1223.0),(50.39710,12.97045,1217.0),
                            (50.39735,12.97088,1212.0),(50.39760,12.97141,1205.0),
                            (50.39790,12.97201,1193.0),(50.39823,12.97269,1174.0)]{
            delay(2)
            fix(lat,lon,z)
        }
        delay(4)
        keep("Klínovec phone GPS")
        device.press(.home)
        XCTAssertTrue(app.wait(for:.runningBackground,timeout:6))
        delay(2)
        keep("Klínovec compact")
        let island=home.coordinate(withNormalizedOffset:CGVector(dx:0.5,dy:0.037))
        island.press(forDuration:0.8)
        delay(1)
        keep("Klínovec expanded")
        let button=home.buttons["Pause"].firstMatch
        guard button.waitForExistence(timeout:4) else {
            XCTFail("Missing Live Activity controls. \(home.debugDescription)")
            return
        }
        button.tap()
        delay(2)
        app.activate()
        expect("Recording paused")
        tap("Finish")
        tap("Discard recording")
        tap("Discard")
        expect("Start recording")
    }

    // Only the isolated, paired simulator harness requests this test.
    func testPairedWatch() throws {
        guard ProcessInfo.processInfo.environment["OS_TEST_WATCH"]=="1" else {
            throw XCTSkip("Connect the paired watchOS simulator using tests/ios-watch.mjs.")
        }
        continueAfterFailure=false
        openArea()
        tap("Settings")
        waitFor(app.buttons.matching(NSPredicate(format:"label CONTAINS 'Watch & lock screen'")).firstMatch,"Watch settings").tap()
        expect("Connected")
        tap("Start on Watch")
        expect("Finish on Watch")
        keep("Klínovec Watch recording")
        tap("Pause")
        waitFor(app.buttons["Resume"].firstMatch,"Watch paused").tap()
        waitFor(app.buttons["Pause"].firstMatch,"Watch resumed")
        let moving=ProcessInfo.processInfo.environment["OS_TEST_HANDOFF"]=="1"
        if moving {
            // Let the simulated Watch record a long section of Pařezovka.
            let delay=expectation(description:"GPS samples on Watch")
            DispatchQueue.main.asyncAfter(deadline:.now()+40){delay.fulfill()}
            wait(for:[delay],timeout:50)
            keep("Klínovec paired live")
        }
        tap(moving ? "Transfer to iPhone":"Finish on Watch")
        tap("Confirm")
        expect("Transfers")
        let transfer=moving ? "Handoff":"Watch recording"
        waitFor(app.buttons.matching(NSPredicate(format:"label CONTAINS[c] %@",transfer)).firstMatch,"incoming day").tap()
        expect("Save to logbook")
        keep("Klínovec from Watch")
        if moving {
            tap("Continue on iPhone")
            expect("Recording paused")
            expect("Altitude estimated from terrain.")
            expect("Klínovec")
            keep("Klínovec handoff")
            XCUIDevice.shared.location=XCUILocation(location:CLLocation(latitude:50.40510,longitude:12.97730))
            defer {XCUIDevice.shared.location=nil}
            tap("Resume")
            expect("GPS ±")
            XCTAssertFalse(app.buttons["Stop sharing"].firstMatch.exists)
            tap("Finish")
            tap("Save day")
        }else{tap("Save to logbook")}
        expect("Delete day")
        keep("Klínovec saved")
    }

    func testFullDayRecovery() throws {
        guard ProcessInfo.processInfo.environment["OS_TEST_JOURNAL"]=="1"
        else {throw XCTSkip("Use tests/full-day.mjs with a fresh simulator.")}
        continueAfterFailure=false
        app.launch()
        expect("Damaged GPS fixes were skipped")
        expect("Paused")
        keep("Klínovec iPhone full day paused")
        app.terminate()
        app.launch()
        expect("Damaged GPS fixes were skipped")
        tap("Finish")
        tap("Save day")
        expect("Pařezovka")
        expect("Dámská")
        expect("Přemostěná")
        keep("Klínovec iPhone full day")
        let gap=NSPredicate(format:"label CONTAINS[c] 'Recording gaps'")
        let button=waitFor(app.buttons.matching(gap).firstMatch,"recording gaps")
        // WebKit can expose a clipped web button as hittable while the
        // bottom navigation actually receives a tap at its center.
        if button.frame.maxY>app.buttons["Stats"].firstMatch.frame.minY {
            let from=app.coordinate(withNormalizedOffset:CGVector(dx:0.80,dy:0.69))
            let to=app.coordinate(withNormalizedOffset:CGVector(dx:0.80,dy:0.53))
            from.press(forDuration:0.08,thenDragTo:to,withVelocity:.slow,thenHoldForDuration:0.35)
        }
        XCTAssertLessThan(button.frame.maxY,app.buttons["Stats"].firstMatch.frame.minY)
        keep("Klínovec iPhone full chart")
        button.tap()
        expect("00:40:01")
        expect("12:03:39")
        expect("12:43:40")
        keep("Klínovec iPhone gap")
        let end=NSPredicate(format:"label CONTAINS[c] 'First fix after'")
        waitFor(app.buttons.matching(end).firstMatch,"first fix after").tap()
        expect("12:43:40")
        app.terminate()
        launch()
        tap("Logbook")
        let day=NSPredicate(format:"label CONTAINS[c] 'Klínovec'")
        waitFor(app.buttons.matching(day).firstMatch,"saved day").tap()
        tap("Run table")
        expect("Run 48")
        XCTAssertFalse(app.buttons["Run 49"].firstMatch.exists)
        tap("Run 48")
        expect("Replay run")
        expect("Pařezovka")
        XCTAssertTrue(app.buttons["Replay run"].firstMatch.isHittable)
        keep("Klínovec iPhone final lap")
    }

    func testSupplementaryTerrainAndTilt() {
        launch()
        tap("Search")
        let query = app.searchFields.firstMatch.exists ? app.searchFields.firstMatch : app.textFields.firstMatch
        waitFor(query, "ski area search").tap()
        query.typeText("Big Sky Resort")
        let resort = NSPredicate(format: "label CONTAINS %@", "Big Sky Resort")
        waitFor(app.buttons.matching(resort).firstMatch,"Big Sky Resort").tap()
        expect("Montana")
        tap("Switch to 3D view")
        tap("Switch to 2D view")
        tap("Search")
        let home = NSPredicate(format:"label CONTAINS %@", "Zermatt")
        waitFor(app.buttons.matching(home).firstMatch,"Zermatt").tap()
        expect("Valais")
    }

    func testLogbookAndIdentitySurviveRestart() {
        launch()
        tap("Friends")
        tap("My ID")
        expect("Your friend ID")
        let field = waitFor(app.textFields.firstMatch, "public ID")
        let original = field.value as? String
        XCTAssertTrue(original?.hasPrefix("OS1-") == true)
        tap("Copy ID")
        expect("ID copied")
        tap("Close")
        tap("Logbook")
        tap("Add a day")
        let name = "Ski test " + String(UUID().uuidString.prefix(6))
        let title = waitFor(app.textFields.firstMatch, "day name")
        title.tap()
        title.typeText(name)
        if app.buttons["Done"].firstMatch.exists { app.buttons["Done"].firstMatch.tap() }
        tap("Save day")
        expect("Delete day")
        app.terminate()
        launch()
        tap("Friends")
        tap("My ID")
        XCTAssertEqual(waitFor(app.textFields.firstMatch, "public ID").value as? String, original)
        tap("Close")
        tap("Logbook")
        let match = NSPredicate(format:"label CONTAINS %@", name)
        waitFor(app.buttons.matching(match).firstMatch, name).tap()
        tap("Delete day")
        tap("Delete")
        expect("Add a day")
    }

    func testSampleAndRecording() {
        XCUIDevice.shared.location = XCUILocation(location: CLLocation(latitude: 46.015, longitude: 7.757))
        defer { XCUIDevice.shared.location = nil }
        launch()
        tap("Try a sample day")
        tap("Replay day")
        expect("Pause")
        tap("OpenSlopes")
        tap("Start recording")
        let alert = XCUIApplication(bundleIdentifier: "com.apple.springboard").alerts.firstMatch
        if alert.waitForExistence(timeout: 2) {
            alert.buttons.matching(NSPredicate(format: "label CONTAINS 'While Using'")).firstMatch.tap()
        }
        expect("GPS ±")
        XCUIDevice.shared.location = XCUILocation(location: CLLocation(latitude: 46.0149, longitude: 7.7572))
        tap("Pause")
        expect("Recording paused")
        app.terminate()
        app.launch()
        expect("Recording paused")
        tap("Resume")
        XCUIDevice.shared.location = XCUILocation(location: CLLocation(latitude: 46.0147, longitude: 7.7575))
        expect("GPS ±")
        tap("Finish")
        tap("Discard recording")
        tap("Discard")
        expect("Start recording")
    }
}
