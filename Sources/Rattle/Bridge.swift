import Foundation
import Cocoa

// The link between the Rattle Chrome extension and this app. See docs/bridge-protocol.md.
//
// Chrome starts `Rattle chrome-extension://<id>/` as a native messaging host. That process (NativeHost) only relays:
// Chrome's length-prefixed frames on stdin/stdout <-> newline-delimited JSON on a Unix socket that the running app
// serves (BridgeServer). All the work happens in the app (BridgeRouter).

enum Bridge {
    static let hostName = "com.rattle.bridge"
    /// The Chrome Web Store build: https://chromewebstore.google.com/detail/rattle/macfbandfffgldjgfibcbnlpinagjggc
    static let storeExtensionID = "macfbandfffgldjgfibcbnlpinagjggc"
    /// Local (unpacked) builds, whose id is fixed by the public `key` in extension/chrome-extension/manifest.ts.
    static let devExtensionID = "njfgkfbjjmofmcajbdkmkogdlanjjepo"
    /// Extension ids allowed to connect: Chrome only starts the host for these (allowed_origins).
    static let extensionIDs = [storeExtensionID, devExtensionID]

    /// Whether `arg` is the origin Chrome passes when it starts the host for one of our extensions.
    static func isAllowedOrigin(_ arg: String) -> Bool { extensionIDs.contains { arg == "chrome-extension://\($0)/" } }
    static var socketPath: String { AppStore.supportDir.appendingPathComponent("bridge.sock").path }
}

// MARK: - Chrome's native messaging framing

enum NativeFraming {
    /// Largest message accepted either way. Page text is capped well below this by the extension.
    static let maxMessage = 8 * 1024 * 1024

    /// A message for Chrome: 4-byte little-endian length, then the UTF-8 JSON.
    static func frame(_ json: Data) -> Data {
        var n = UInt32(json.count).littleEndian
        return Data(bytes: &n, count: 4) + json
    }

    /// Splits complete frames off the front of `buffer`, leaving any partial frame in it.
    static func takeFrames(_ buffer: inout Data) -> [Data] {
        var out: [Data] = []
        while buffer.count >= 4 {
            let b = [UInt8](buffer.prefix(4))
            let n = Int(UInt32(b[0]) | UInt32(b[1]) << 8 | UInt32(b[2]) << 16 | UInt32(b[3]) << 24)
            if n > maxMessage { buffer.removeAll(); break }   // impossible size: drop it, never allocate for it
            guard buffer.count >= 4 + n else { break }
            out.append(Data(buffer.dropFirst(4).prefix(n)))
            buffer = Data(buffer.dropFirst(4 + n))
        }
        return out
    }

    /// Splits complete newline-terminated lines off the front of `buffer`.
    static func takeLines(_ buffer: inout Data) -> [Data] {
        var out: [Data] = []
        while let i = buffer.firstIndex(of: 0x0A) {
            let line = Data(buffer[buffer.startIndex..<i])
            buffer = Data(buffer[buffer.index(after: i)...])
            if !line.isEmpty { out.append(line) }
        }
        return out
    }

    /// Re-encodes a JSON message compactly so it fits on one line. Nil if it isn't a JSON object.
    static func compact(_ data: Data) -> Data? {
        guard let obj = try? JSONSerialization.jsonObject(with: data), obj is [String: Any] else { return nil }
        return try? JSONSerialization.data(withJSONObject: obj, options: [.withoutEscapingSlashes])
    }
}

// MARK: - Unix socket helpers

enum UnixSocket {
    static func address(_ path: String) -> sockaddr_un? {
        var addr = sockaddr_un()
        addr.sun_family = sa_family_t(AF_UNIX)
        let bytes = Array(path.utf8)
        guard bytes.count < MemoryLayout.size(ofValue: addr.sun_path) else { return nil }
        withUnsafeMutableBytes(of: &addr.sun_path) { raw in
            for (i, b) in bytes.enumerated() { raw[i] = b }
        }
        return addr
    }

    static func connect(_ path: String) -> Int32? {
        guard var addr = address(path) else { return nil }
        let fd = socket(AF_UNIX, SOCK_STREAM, 0)
        guard fd >= 0 else { return nil }
        let ok = withUnsafePointer(to: &addr) { $0.withMemoryRebound(to: sockaddr.self, capacity: 1) { Darwin.connect(fd, $0, socklen_t(MemoryLayout<sockaddr_un>.size)) } }
        guard ok == 0 else { close(fd); return nil }
        noSigPipe(fd)
        return fd
    }

    static func noSigPipe(_ fd: Int32) {
        var one: Int32 = 1
        setsockopt(fd, SOL_SOCKET, SO_NOSIGPIPE, &one, socklen_t(MemoryLayout<Int32>.size))
    }

    /// Writes all of `data`, retrying on short writes. False if the other end has gone.
    @discardableResult
    static func writeAll(_ fd: Int32, _ data: Data) -> Bool {
        data.withUnsafeBytes { raw in
            var off = 0
            while off < raw.count {
                let n = write(fd, raw.baseAddress! + off, raw.count - off)
                if n <= 0 { if n < 0 && errno == EINTR { continue }; return false }
                off += n
            }
            return true
        }
    }
}

// MARK: - The relay Chrome launches

enum NativeHost {
    /// Runs as Chrome's native messaging host until Chrome closes the pipe. Never returns.
    static func run() -> Never {
        signal(SIGPIPE, SIG_IGN)
        guard let fd = connectToApp() else { answerUnavailable() }
        // App -> Chrome on a background thread; Chrome -> app on this one.
        Thread.detachNewThread {
            var buffer = Data()
            var chunk = [UInt8](repeating: 0, count: 65536)
            while true {
                let n = read(fd, &chunk, chunk.count)
                if n <= 0 { exit(0) }   // the app quit; Chrome sees the port close and reconnects later
                buffer.append(contentsOf: chunk[0..<n])
                for line in NativeFraming.takeLines(&buffer) { writeToChrome(line) }
            }
        }
        readFromChrome { message in
            if let line = NativeFraming.compact(message) { UnixSocket.writeAll(fd, line + Data([0x0A])) }
        }
    }

    /// Connects to the app's socket, launching Rattle in the background first if it isn't running.
    private static func connectToApp() -> Int32? {
        if let fd = UnixSocket.connect(Bridge.socketPath) { return fd }
        let open = Process()
        open.executableURL = URL(fileURLWithPath: "/usr/bin/open")
        open.arguments = ["-g", Bundle.main.bundleURL.path]
        try? open.run()
        for _ in 0..<40 {
            usleep(250_000)
            if let fd = UnixSocket.connect(Bridge.socketPath) { return fd }
        }
        return nil
    }

    /// The app couldn't be reached: answer every request with an error until Chrome hangs up.
    private static func answerUnavailable() -> Never {
        readFromChrome { message in
            guard let obj = try? JSONSerialization.jsonObject(with: message) as? [String: Any], let id = obj["id"] else { return }
            let reply: [String: Any] = ["id": id, "ok": false, "code": "app_unavailable", "error": "Rattle for Mac isn't running and couldn't be opened."]
            if let d = try? JSONSerialization.data(withJSONObject: reply) { writeToChrome(d) }
        }
    }

    private static func readFromChrome(_ handle: (Data) -> Void) -> Never {
        var buffer = Data()
        while true {
            let chunk = FileHandle.standardInput.availableData
            if chunk.isEmpty { exit(0) }   // Chrome closed the port
            buffer.append(chunk)
            for message in NativeFraming.takeFrames(&buffer) { handle(message) }
            if buffer.count > NativeFraming.maxMessage + 4 { exit(1) }   // a frame larger than any real message: stop
        }
    }

    private static let stdoutLock = NSLock()
    private static func writeToChrome(_ json: Data) {
        stdoutLock.lock(); defer { stdoutLock.unlock() }
        FileHandle.standardOutput.write(NativeFraming.frame(json))
    }
}

// MARK: - The app's socket server

@MainActor
final class BridgeServer: ObservableObject {
    static let shared = BridgeServer()
    private var listenFD: Int32 = -1
    private var acceptSource: DispatchSourceRead?
    private var clients: [Int32: (source: DispatchSourceRead, buffer: Data)] = [:]
    /// Extensions that said hello, by socket, with their version.
    private var linked: [Int32: String] = [:] { didSet { publishLink() } }
    /// Linked extensions that offer to record calls in their own tabs (`prefs`), so the app doesn't offer them too.
    private var meetingOffers: Set<Int32> = []
    var browserOffersMeetings: Bool { !meetingOffers.isEmpty }
    func setOffersMeetings(_ fd: Int32, _ offers: Bool) { if offers { meetingOffers.insert(fd) } else { meetingOffers.remove(fd) } }
    /// Version of a connected extension, nil when none is linked.
    @Published private(set) var extensionVersion: String?
    @Published private(set) var linkedSince: Date?
    private var lastLinkLogged: Date?

    var isLinked: Bool { extensionVersion != nil }

    /// Called when an extension says hello on `fd`.
    func markLinked(_ fd: Int32, version: String) {
        let wasLinked = !linked.isEmpty
        linked[fd] = version
        ChromePromo.noteLinked()
        // The extension reconnects whenever Chrome restarts its worker; only note a link after a real gap.
        if !wasLinked, lastLinkLogged.map({ Date().timeIntervalSince($0) > 600 }) ?? true {
            lastLinkLogged = Date()
            BridgeActivity.shared.log(.connection, "Chrome extension linked", detail: version.isEmpty ? nil : "Rattle for Chrome \(version)")
        }
    }

    private func publishLink() {
        let v = linked.values.first
        if (v == nil) != (extensionVersion == nil) { linkedSince = v == nil ? nil : Date() }
        if extensionVersion != v { extensionVersion = v }
    }

    var isRunning: Bool { listenFD >= 0 }

    func start() {
        guard listenFD < 0 else { return }
        signal(SIGPIPE, SIG_IGN)
        let path = Bridge.socketPath
        unlink(path)
        guard var addr = UnixSocket.address(path) else { return }
        let fd = socket(AF_UNIX, SOCK_STREAM, 0)
        guard fd >= 0 else { return }
        let bound = withUnsafePointer(to: &addr) { $0.withMemoryRebound(to: sockaddr.self, capacity: 1) { bind(fd, $0, socklen_t(MemoryLayout<sockaddr_un>.size)) } }
        guard bound == 0, listen(fd, 8) == 0 else { close(fd); NSLog("Rattle: bridge socket failed (\(errno))"); return }
        chmod(path, 0o600)   // only this user can talk to the app
        listenFD = fd
        let src = DispatchSource.makeReadSource(fileDescriptor: fd, queue: .main)
        src.setEventHandler { [weak self] in MainActor.assumeIsolated { self?.acceptClient() } }
        src.resume()
        acceptSource = src
    }

    private func acceptClient() {
        let fd = accept(listenFD, nil, nil)
        guard fd >= 0 else { return }
        UnixSocket.noSigPipe(fd)
        let src = DispatchSource.makeReadSource(fileDescriptor: fd, queue: .main)
        src.setEventHandler { [weak self] in MainActor.assumeIsolated { self?.readClient(fd) } }
        src.resume()
        clients[fd] = (src, Data())
    }

    private func readClient(_ fd: Int32) {
        var chunk = [UInt8](repeating: 0, count: 65536)
        let n = read(fd, &chunk, chunk.count)
        guard n > 0 else { drop(fd); return }
        clients[fd]?.buffer.append(contentsOf: chunk[0..<n])
        guard var buffer = clients[fd]?.buffer else { return }
        let lines = NativeFraming.takeLines(&buffer)
        clients[fd]?.buffer = buffer
        // A client that sends an endless line is not one of ours: cut it off rather than buffer it.
        if buffer.count > NativeFraming.maxMessage { drop(fd); return }
        for line in lines {
            guard let msg = try? JSONSerialization.jsonObject(with: line) as? [String: Any] else { continue }
            Task { @MainActor in
                let reply = await BridgeRouter.shared.handle(msg, from: fd)
                self.send(reply, to: fd)
            }
        }
    }

    private func drop(_ fd: Int32) {
        clients[fd]?.source.cancel()
        clients[fd] = nil
        linked[fd] = nil
        meetingOffers.remove(fd)
        close(fd)
    }

    private func send(_ obj: [String: Any], to fd: Int32) {
        guard clients[fd] != nil, let d = try? JSONSerialization.data(withJSONObject: obj, options: [.withoutEscapingSlashes]) else { return }
        if !UnixSocket.writeAll(fd, d + Data([0x0A])) { drop(fd) }
    }

    /// Sends an event to every connected extension.
    func broadcast(_ event: String, _ fields: [String: Any] = [:]) {
        var obj = fields; obj["event"] = event
        for fd in clients.keys { send(obj, to: fd) }
    }

    var hasClients: Bool { !clients.isEmpty }
}

// MARK: - Registering the host with Chromium browsers

enum BridgeInstaller {
    /// Browser profile roots under ~/Library/Application Support whose NativeMessagingHosts folder Chrome-style browsers read.
    static let browserRoots = ["Google/Chrome", "Google/Chrome Beta", "Google/Chrome Canary", "Google/Chrome Dev", "Chromium",
                               "BraveSoftware/Brave-Browser", "Microsoft Edge", "Arc/User Data", "Vivaldi"]

    static func manifest(executable: String) -> [String: Any] {
        ["name": Bridge.hostName, "description": "Rattle for Mac", "path": executable, "type": "stdio",
         "allowed_origins": Bridge.extensionIDs.map { "chrome-extension://\($0)/" }]
    }

    static let browserNames = ["Google/Chrome": "Chrome", "Google/Chrome Beta": "Chrome Beta", "Google/Chrome Canary": "Chrome Canary", "Google/Chrome Dev": "Chrome Dev",
                               "Chromium": "Chromium", "BraveSoftware/Brave-Browser": "Brave", "Microsoft Edge": "Edge", "Arc/User Data": "Arc", "Vivaldi": "Vivaldi"]

    /// Browsers the host is registered with.
    static func registeredBrowsers(home: URL = FileManager.default.homeDirectoryForCurrentUser) -> [String] {
        let support = home.appendingPathComponent("Library/Application Support")
        return browserRoots.filter {
            FileManager.default.fileExists(atPath: support.appendingPathComponent("\($0)/NativeMessagingHosts/\(Bridge.hostName).json").path)
        }.compactMap { browserNames[$0] }
    }

    /// Writes the host manifest for every installed Chromium browser. Safe to call on every launch.
    static func install(home: URL = FileManager.default.homeDirectoryForCurrentUser, executable: String? = Bundle.main.executablePath) {
        guard let executable else { return }
        let support = home.appendingPathComponent("Library/Application Support")
        guard let data = try? JSONSerialization.data(withJSONObject: manifest(executable: executable), options: [.prettyPrinted, .withoutEscapingSlashes]) else { return }
        let fm = FileManager.default
        for root in browserRoots {
            let base = support.appendingPathComponent(root)
            guard fm.fileExists(atPath: base.path) else { continue }
            let dir = base.appendingPathComponent("NativeMessagingHosts")
            try? fm.createDirectory(at: dir, withIntermediateDirectories: true)
            try? data.write(to: dir.appendingPathComponent(Bridge.hostName + ".json"), options: .atomic)
        }
    }
}
