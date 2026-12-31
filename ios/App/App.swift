import SwiftUI
import WebKit

@main
struct CheapFlightsApp: App {
    var body: some Scene {
        WindowGroup {
            ZStack {
                Color("Sign").ignoresSafeArea()
                TripsPage().ignoresSafeArea(.container, edges: .bottom)
            }
        }
    }
}

struct TripsPage: UIViewRepresentable {
    func makeCoordinator() -> Links { Links() }

    func makeUIView(context: Context) -> WKWebView {
        let settings = WKWebViewConfiguration()
        settings.setURLSchemeHandler(PageServer(), forURLScheme: "trips")
        let view = WKWebView(frame: .zero, configuration: settings)
        view.uiDelegate = context.coordinator
        view.navigationDelegate = context.coordinator
        view.isOpaque = false
        view.backgroundColor = .clear
        view.load(URLRequest(url: URL(string: "trips://app/index.html")!))
        return view
    }

    func updateUIView(_ view: WKWebView, context: Context) {}
}

/// Opens booking links in Safari, or in the airline's own app, instead of inside this one.
final class Links: NSObject, WKUIDelegate, WKNavigationDelegate {
    func webView(_ view: WKWebView, createWebViewWith settings: WKWebViewConfiguration,
                 for action: WKNavigationAction, windowFeatures: WKWindowFeatures) -> WKWebView? {
        if let url = action.request.url, url.scheme == "https" { UIApplication.shared.open(url) }
        return nil
    }

    /// iOS can stop the page while the app is in the background; load it again if so.
    func webViewWebContentProcessDidTerminate(_ view: WKWebView) { view.reload() }
}
