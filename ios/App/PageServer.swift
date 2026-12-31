import WebKit

/// Answers the page's requests: its own files from the app, and fares from the fare sites.
final class PageServer: NSObject, WKURLSchemeHandler {
    private static let sites = [
        "ryanair": "https://www.ryanair.com/api",
        "travelpayouts": "https://api.travelpayouts.com",
        "serpapi": "https://serpapi.com",
    ]
    private static let types = ["html": "text/html", "js": "text/javascript", "css": "text/css", "json": "application/json"]
    // WebKit calls start and stop on the main thread, and must hear nothing after stop.
    private var running: [ObjectIdentifier: Task<Void, Never>] = [:]

    func webView(_ view: WKWebView, start task: any WKURLSchemeTask) {
        let id = ObjectIdentifier(task)
        let request = task.request
        running[id] = Task { @MainActor in
            let (status, type, data) = await Self.answer(request)
            guard !Task.isCancelled, running.removeValue(forKey: id) != nil else { return }
            let headers = ["Content-Type": "\(type); charset=utf-8", "Cache-Control": "no-store"]
            task.didReceive(HTTPURLResponse(url: request.url!, statusCode: status, httpVersion: "HTTP/1.1", headerFields: headers)!)
            task.didReceive(data)
            task.didFinish()
        }
    }

    func webView(_ view: WKWebView, stop task: any WKURLSchemeTask) {
        running.removeValue(forKey: ObjectIdentifier(task))?.cancel()
    }

    private static func answer(_ request: URLRequest) async -> (Int, String, Data) {
        guard let url = request.url, let parts = URLComponents(url: url, resolvingAgainstBaseURL: false) else { return (400, "text/plain", Data()) }
        let path = parts.path.split(separator: "/").map(String.init)
        if let first = path.first, let site = sites[first] {
            var target = URLComponents(string: site + "/" + path.dropFirst().joined(separator: "/"))!
            target.percentEncodedQuery = parts.percentEncodedQuery
            var out = URLRequest(url: target.url!, cachePolicy: .reloadIgnoringLocalCacheData, timeoutInterval: first == "serpapi" ? 50 : 15)
            out.setValue("application/json", forHTTPHeaderField: "Accept")
            if let token = request.value(forHTTPHeaderField: "x-access-token") { out.setValue(token, forHTTPHeaderField: "x-access-token") }
            guard let (data, response) = try? await URLSession.shared.data(for: out) else { return (503, "application/json", Data("{}".utf8)) }
            return ((response as? HTTPURLResponse)?.statusCode ?? 503, "application/json", data)
        }
        // Only the flat list of files in the app's web folder can be read.
        guard path.count == 1, let file = Bundle.main.url(forResource: path[0], withExtension: nil, subdirectory: "web"),
              let data = try? Data(contentsOf: file) else { return (404, "text/plain", Data()) }
        return (200, types[file.pathExtension] ?? "application/octet-stream", data)
    }
}
