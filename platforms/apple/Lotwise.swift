import SwiftUI
import WebKit
import LocalAuthentication

@main struct Lotwise: App {
    var body: some Scene {
        WindowGroup { Workspace() }
    }
}

@MainActor final class Session: NSObject, ObservableObject, WKNavigationDelegate, WKUIDelegate {
    let browser = WKWebView()
    // The build supplies the DNS name. Credentials, ports and redirects never come from a deep link.
    let host = Bundle.main.url(forResource: "host", withExtension: "txt").flatMap {
        try? String(contentsOf: $0, encoding: .utf8)
    } ?? "invalid.invalid"
    @Published var locked = true
    @Published var failed = false
    private var auth: LAContext?
    private var pending: String? = "/browse"
    override init() {
        super.init()
        browser.navigationDelegate = self
        browser.uiDelegate = self
        browser.allowsBackForwardNavigationGestures = true
    }
    func local(_ url: URL?) -> Bool {
        guard let url else { return false }
        return url.scheme == "https" && url.host == host && url.port == nil && url.user == nil && url.password == nil
    }
    func navigation(_ path: String) {
        if locked { pending = path; return }
        guard let url = URL(string: "https://" + host + path), local(url) else { return }
        failed = false
        browser.load(URLRequest(url: url))
    }
    func openLink(_ url: URL) {
        guard local(url) else { return }
        if ["/orders", "/updates", "/samples"].contains(url.path) { navigation(url.path) }
        else if url.path == "/product",
           let id = URLComponents(url: url, resolvingAgainstBaseURL: false)?.queryItems?.first(where: { $0.name == "id" })?.value,
           id.range(of: "^[A-Za-z0-9_-]{1,80}$", options: .regularExpression) != nil {
            navigation("/product?id=" + id)
        }
    }
    func lock() {
        auth?.invalidate()
        auth = nil
        locked = true
    }
    private func reveal() {
        locked = false
        if let path = pending { pending = nil; navigation(path) }
    }
    func unlock() {
        guard locked, auth == nil else { return }
        let request = LAContext()
        var reason: NSError?
        guard request.canEvaluatePolicy(.deviceOwnerAuthentication, error: &reason) else {
            if reason?.code == LAError.passcodeNotSet.rawValue { reveal() }
            return
        }
        auth = request
        request.evaluatePolicy(.deviceOwnerAuthentication, localizedReason: "Unlock Lotwise on this device") { success, _ in
            Task { @MainActor in
                guard self.auth === request else { return }
                self.auth = nil
                if success { self.reveal() }
            }
        }
    }
    func webView(_ webView: WKWebView, decidePolicyFor action: WKNavigationAction,
                 decisionHandler: @escaping (WKNavigationActionPolicy) -> Void) {
        decisionHandler(action.targetFrame?.isMainFrame == false || local(action.request.url) ? .allow : .cancel)
    }
    func webView(_ webView: WKWebView, didFailProvisionalNavigation navigation: WKNavigation!, withError error: Error) {
        if (error as NSError).code != NSURLErrorCancelled { failed = true }
    }
    func webViewWebContentProcessDidTerminate(_ webView: WKWebView) { failed = true }
    func webView(_ webView: WKWebView, didFinish navigation: WKNavigation!) { failed = false }
    #if os(macOS)
    func webView(_ webView: WKWebView, runOpenPanelWith parameters: WKOpenPanelParameters,
                 initiatedByFrame frame: WKFrameInfo, completionHandler: @escaping ([URL]?) -> Void) {
        guard frame.isMainFrame, local(webView.url) else { completionHandler(nil); return }
        let panel = NSOpenPanel()
        panel.allowsMultipleSelection = false
        panel.canChooseDirectories = false
        panel.begin { choice in completionHandler(choice == .OK ? panel.urls : nil) }
    }
    #endif
}

struct Workspace: View {
    @StateObject private var session = Session()
    @Environment(\.scenePhase) private var phase
    var body: some View {
        VStack(spacing: 0) {
            if session.locked {
                Spacer()
                Button("Unlock Lotwise") { session.unlock() }.buttonStyle(.borderedProminent)
                Spacer()
            } else {
                HStack(spacing: 18) {
                    Button("Back") { session.browser.goBack() }.keyboardShortcut("[")
                    Button("Updates") { session.navigation("/updates") }.keyboardShortcut("u")
                    Spacer()
                    Button("Reload") {
                        if session.browser.url == nil { session.navigation("/browse") }
                        else { session.browser.reload() }
                    }.keyboardShortcut("r")
                    #if os(macOS)
                    Button("Print") {
                        session.browser.printOperation(with: .shared).run()
                    }.keyboardShortcut("p")
                    #endif
                }.padding(12).background(Color(red: 0.78, green: 0.63, blue: 0.43)).tint(.black)
                if session.failed { Text("Connection interrupted. Reload when you’re online.").padding() }
                Browser(view: session.browser)
            }
        }
        .frame(maxWidth: .infinity, maxHeight: .infinity)
        .onAppear { session.unlock() }
        .onOpenURL { session.openLink($0) }
        .onContinueUserActivity(NSUserActivityTypeBrowsingWeb) { if let url = $0.webpageURL { session.openLink(url) } }
        .onChange(of: phase) { value in
            if value == .background { session.lock() }
            if value == .active { session.unlock() }
        }
    }
}
#if os(macOS)
struct Browser: NSViewRepresentable {
    let view: WKWebView
    func makeNSView(context: Context) -> WKWebView { view }
    func updateNSView(_ view: WKWebView, context: Context) {}
}
#else
struct Browser: UIViewRepresentable {
    let view: WKWebView
    func makeUIView(context: Context) -> WKWebView { view }
    func updateUIView(_ view: WKWebView, context: Context) {}
}
#endif
