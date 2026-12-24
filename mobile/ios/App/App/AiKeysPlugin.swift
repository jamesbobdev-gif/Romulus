import Foundation
import AVFoundation
import Security
import Capacitor

/// His AI keys on the iPhone (renderer/js/phone-ai.js; AiKeysPlugin.java on Android), copied once from the
/// computer by a QR code and never synced. Kept in the Keychain on this device only (not iCloud Keychain, no
/// Face ID: a Kitchen photo shouldn't need one). Also: scanning that QR code, and POSTs to the four AI
/// services only, so the keys can't be sent anywhere else.
@objc(AiKeysPlugin)
public class AiKeysPlugin: CAPPlugin, CAPBridgedPlugin {
    public let identifier = "AiKeysPlugin"
    public let jsName = "AiKeys"
    public let pluginMethods: [CAPPluginMethod] = [
        CAPPluginMethod(name: "save", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "load", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "forget", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "scan", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "post", returnType: CAPPluginReturnPromise),
    ]

    private static let hosts: Set<String> = ["api.anthropic.com", "generativelanguage.googleapis.com", "api.openai.com", "openrouter.ai"]

    private func query() -> [String: Any] {
        [kSecClass as String: kSecClassGenericPassword,
         kSecAttrService as String: "com.jartro.tasks.ai-keys",
         kSecAttrAccount as String: "keys"]
    }

    /// {data} → kept
    @objc func save(_ call: CAPPluginCall) {
        guard let data = call.getString("data"), !data.isEmpty, data.count <= 20000 else { call.reject("nothing to keep"); return }
        SecItemDelete(query() as CFDictionary)
        var add = query()
        add[kSecValueData as String] = Data(data.utf8)
        add[kSecAttrAccessible as String] = kSecAttrAccessibleAfterFirstUnlockThisDeviceOnly
        let status = SecItemAdd(add as CFDictionary, nil)
        if status == errSecSuccess { call.resolve() } else { call.reject("Couldn't keep them (\(status)).") }
    }

    /// → {data} or {data: null} when there's nothing
    @objc func load(_ call: CAPPluginCall) {
        var q = query()
        q[kSecReturnData as String] = true
        q[kSecMatchLimit as String] = kSecMatchLimitOne
        var out: AnyObject?
        if SecItemCopyMatching(q as CFDictionary, &out) == errSecSuccess, let d = out as? Data, let s = String(data: d, encoding: .utf8) {
            call.resolve(["data": s])
        } else {
            call.resolve(["data": NSNull()])
        }
    }

    @objc func forget(_ call: CAPPluginCall) {
        SecItemDelete(query() as CFDictionary)
        call.resolve()
    }

    /// The QR code from the computer's Settings. → {text}
    @objc func scan(_ call: CAPPluginCall) {
        AVCaptureDevice.requestAccess(for: .video) { ok in
            DispatchQueue.main.async {
                guard ok else { call.reject("Camera access is off for Romulus. Turn it on in Settings > Romulus to scan the code."); return }
                guard let top = self.bridge?.viewController else { call.reject("Open the app first.", "NOT_VISIBLE"); return }
                let scanner = QRScanViewController()
                scanner.done = { text in
                    top.dismiss(animated: true)
                    if let text { call.resolve(["text": text]) } else { call.reject("cancelled", "CANCELLED") }
                }
                scanner.modalPresentationStyle = .fullScreen
                top.present(scanner, animated: true)
            }
        }
    }

    /// {url, headers, body} → a POST to one of the AI services, over HTTPS, no redirects. → {status, body}
    @objc func post(_ call: CAPPluginCall) {
        guard let url = URL(string: call.getString("url", "")), url.scheme == "https",
              let host = url.host?.lowercased(), AiKeysPlugin.hosts.contains(host) else {
            call.reject("not an AI service")
            return
        }
        var req = URLRequest(url: url, cachePolicy: .reloadIgnoringLocalCacheData, timeoutInterval: 120)
        req.httpMethod = "POST"
        for (k, v) in call.getObject("headers", [:]) { if let s = v as? String { req.setValue(s, forHTTPHeaderField: k) } }
        req.httpBody = Data(call.getString("body", "").utf8)
        NoRedirects.session.dataTask(with: req) { data, response, error in
            guard let http = response as? HTTPURLResponse else {
                call.reject("offline: " + (error?.localizedDescription ?? "no response"), "OFFLINE")
                return
            }
            let body = data.map { String(decoding: $0.prefix(8 * 1024 * 1024), as: UTF8.self) } ?? ""
            call.resolve(["status": http.statusCode, "body": body])
        }.resume()
    }
}
