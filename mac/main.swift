// Mac-App um den ET-3400-Simulator: ein natives Fenster mit WebKit, das die
// Dateien aus Contents/Resources/web ueber das eigene Schema "et3400:" laedt
// (ES-Module funktionieren nicht ueber file://).
import AppKit
import UniformTypeIdentifiers
import WebKit

let scheme = "et3400"

final class BundleHandler: NSObject, WKURLSchemeHandler {
    let root = Bundle.main.resourceURL!.appendingPathComponent("web").standardizedFileURL

    func webView(_ webView: WKWebView, start task: WKURLSchemeTask) {
        let url = task.request.url!
        let file = root.appendingPathComponent(url.path).standardizedFileURL
        guard file.path.hasPrefix(root.path + "/"), let data = try? Data(contentsOf: file) else {
            task.didReceive(HTTPURLResponse(url: url, statusCode: 404, httpVersion: nil, headerFields: nil)!)
            task.didFinish()
            return
        }
        let ext = file.pathExtension.lowercased()
        let type = ext == "js" ? "text/javascript"
            : UTType(filenameExtension: ext)?.preferredMIMEType ?? "application/octet-stream"
        let headers = ["Content-Type": "\(type); charset=utf-8", "Content-Length": String(data.count)]
        task.didReceive(HTTPURLResponse(url: url, statusCode: 200, httpVersion: nil, headerFields: headers)!)
        task.didReceive(data)
        task.didFinish()
    }

    func webView(_ webView: WKWebView, stop task: WKURLSchemeTask) {}
}

// Tasten, die die Seite nicht verbraucht, sollen nicht piepen.
final class QuietWindow: NSWindow {
    override func keyDown(with event: NSEvent) {}
}

final class AppDelegate: NSObject, NSApplicationDelegate, NSWindowDelegate,
                         WKNavigationDelegate, WKUIDelegate, WKDownloadDelegate {
    var windows: [NSWindow] = []

    func makeWindow(_ configuration: WKWebViewConfiguration, size: NSSize, title: String) -> WKWebView {
        let webView = WKWebView(frame: NSRect(origin: .zero, size: size), configuration: configuration)
        webView.navigationDelegate = self
        webView.uiDelegate = self
        let window = QuietWindow(contentRect: webView.frame,
                                 styleMask: [.titled, .closable, .miniaturizable, .resizable],
                                 backing: .buffered, defer: false)
        window.title = title
        window.contentView = webView
        window.isReleasedWhenClosed = false
        window.delegate = self
        window.center()
        window.makeKeyAndOrderFront(nil)
        window.makeFirstResponder(webView)
        windows.append(window)
        return webView
    }

    func applicationDidFinishLaunching(_ notification: Notification) {
        let configuration = WKWebViewConfiguration()
        configuration.setURLSchemeHandler(BundleHandler(), forURLScheme: scheme)
        let webView = makeWindow(configuration, size: NSSize(width: 1200, height: 900), title: "ET-3400")
        webView.window?.setFrameAutosaveName("main")
        webView.load(URLRequest(url: URL(string: "\(scheme)://app/index.html")!))
        NSApp.activate(ignoringOtherApps: true)
    }

    func applicationShouldTerminateAfterLastWindowClosed(_ sender: NSApplication) -> Bool { true }

    func windowWillClose(_ notification: Notification) {
        let closing = notification.object as? NSWindow
        // Mit dem Hauptfenster endet die App, auch wenn das Pop-out noch offen ist.
        if closing === windows.first { NSApp.terminate(nil) }
        windows.removeAll { $0 === closing }
    }

    // "Open Pop-out"
    func webView(_ webView: WKWebView, createWebViewWith configuration: WKWebViewConfiguration,
                 for navigationAction: WKNavigationAction, windowFeatures: WKWindowFeatures) -> WKWebView? {
        if let url = navigationAction.request.url, url.scheme == "http" || url.scheme == "https" {
            NSWorkspace.shared.open(url)
            return nil
        }
        return makeWindow(configuration, size: NSSize(width: 420, height: 640), title: "ET-3400 Tastenfeld")
    }

    // Links ins Web oeffnet der normale Browser, Kassette speichern wird ein Download.
    func webView(_ webView: WKWebView, decidePolicyFor action: WKNavigationAction,
                 decisionHandler: @escaping @MainActor @Sendable (WKNavigationActionPolicy) -> Void) {
        if action.shouldPerformDownload {
            decisionHandler(.download)
        } else if let url = action.request.url, url.scheme == "http" || url.scheme == "https" {
            NSWorkspace.shared.open(url)
            decisionHandler(.cancel)
        } else {
            decisionHandler(.allow)
        }
    }

    func webView(_ webView: WKWebView, navigationAction: WKNavigationAction, didBecome download: WKDownload) {
        download.delegate = self
    }

    func download(_ download: WKDownload, decideDestinationUsing response: URLResponse,
                  suggestedFilename: String, completionHandler: @escaping @MainActor @Sendable (URL?) -> Void) {
        let panel = NSSavePanel()
        panel.nameFieldStringValue = suggestedFilename
        guard panel.runModal() == .OK, let url = panel.url else {
            completionHandler(nil)
            return
        }
        // Das Ueberschreiben wurde im Dialog bestaetigt; WebKit selbst lehnt es ab.
        try? FileManager.default.removeItem(at: url)
        completionHandler(url)
    }

    // Kassette laden
    func webView(_ webView: WKWebView, runOpenPanelWith parameters: WKOpenPanelParameters,
                 initiatedByFrame frame: WKFrameInfo, completionHandler: @escaping @MainActor @Sendable ([URL]?) -> Void) {
        let panel = NSOpenPanel()
        panel.allowsMultipleSelection = false
        completionHandler(panel.runModal() == .OK ? panel.urls : nil)
    }

    func webView(_ webView: WKWebView, runJavaScriptAlertPanelWithMessage message: String,
                 initiatedByFrame frame: WKFrameInfo, completionHandler: @escaping @MainActor @Sendable () -> Void) {
        let alert = NSAlert()
        alert.messageText = message
        alert.runModal()
        completionHandler()
    }

    @objc func reload(_ sender: Any?) {
        (windows.first?.contentView as? WKWebView)?.reload()
    }
}

func makeMenu() -> NSMenu {
    let bar = NSMenu()
    func submenu(_ title: String, _ items: [(String, Selector, String)]) {
        let menu = NSMenu(title: title)
        for (name, action, key) in items {
            menu.addItem(withTitle: name, action: action, keyEquivalent: key)
        }
        let item = NSMenuItem()
        item.submenu = menu
        bar.addItem(item)
    }
    submenu("ET-3400", [("ET-3400 ausblenden", #selector(NSApplication.hide(_:)), "h"),
                        ("ET-3400 beenden", #selector(NSApplication.terminate(_:)), "q")])
    submenu("Bearbeiten", [("Kopieren", #selector(NSText.copy(_:)), "c"),
                           ("Einsetzen", #selector(NSText.paste(_:)), "v"),
                           ("Alles auswählen", #selector(NSText.selectAll(_:)), "a")])
    submenu("Darstellung", [("Neu starten", #selector(AppDelegate.reload(_:)), "r")])
    submenu("Fenster", [("Schließen", #selector(NSWindow.performClose(_:)), "w"),
                        ("Im Dock ablegen", #selector(NSWindow.performMiniaturize(_:)), "m")])
    return bar
}

let app = NSApplication.shared
let delegate = AppDelegate()
app.delegate = delegate
app.setActivationPolicy(.regular)
app.mainMenu = makeMenu()
app.run()
