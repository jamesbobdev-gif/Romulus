import Foundation
import CryptoKit

/// The iPhone side of the Agent's notifications (Push.java on Android), shared by the app and the notification
/// extension (RomulusPush) through the App Group. The page (renderer/js/push.js) hands over, through PushPlugin,
/// what a closed app needs: a key made from the sync key, and where replies go. A notification arrives sealed
/// with that key; the extension opens it and shows the task's words. A reply typed in the notification is sealed
/// the same way and left on the server for a device with the lists open to put on its task.
/// AES-256-GCM, {iv, ct} in base64 with the tag at the end of ct, the same as pushSeal / pushOpen in the page.
enum PushShared {
    static let category = "AGENT_ANSWER"
    static let replyAction = "REPLY"

    private static var defaults: UserDefaults { UserDefaults(suiteName: "group.com.jartro.tasks") ?? .standard }

    static func keep(key: String, url: String, apikey: String, account: String) {
        let d = defaults
        d.set(key, forKey: "push.key")
        d.set(url, forKey: "push.url")
        d.set(apikey, forKey: "push.apikey")
        d.set(account, forKey: "push.account")
    }

    private static func key() -> SymmetricKey? {
        guard let s = defaults.string(forKey: "push.key"), let raw = Data(base64Encoded: s), raw.count == 32 else { return nil }
        return SymmetricKey(data: raw)
    }

    /// The task's words, or nil (sealed with another key: the sync key changed)
    static func open(iv: String, ct: String) -> [String: Any]? {
        guard let k = key(), let ivData = Data(base64Encoded: iv), let all = Data(base64Encoded: ct), all.count > 16,
              let nonce = try? AES.GCM.Nonce(data: ivData),
              let box = try? AES.GCM.SealedBox(nonce: nonce, ciphertext: all.dropLast(16), tag: all.suffix(16)),
              let plain = try? AES.GCM.open(box, using: k) else { return nil }
        return (try? JSONSerialization.jsonObject(with: plain)) as? [String: Any]
    }

    static func seal(_ obj: [String: Any]) -> [String: String]? {
        guard let k = key(), let data = try? JSONSerialization.data(withJSONObject: obj),
              let box = try? AES.GCM.seal(data, using: k) else { return nil }
        return ["iv": Data(box.nonce).base64EncodedString(), "ct": (box.ciphertext + box.tag).base64EncodedString()]
    }

    /// A reply: sealed and left on the server; with no connection it waits here for the page (takeReplies).
    static func sendReply(taskId: String, text: String, done: @escaping (Bool) -> Void) {
        let words = String(text.trimmingCharacters(in: .whitespacesAndNewlines).prefix(2000))
        guard !words.isEmpty else { done(false); return }
        let msg: [String: Any] = ["id": taskId, "text": words, "at": Int(Date().timeIntervalSince1970 * 1000)]
        let d = defaults
        guard let base = d.string(forKey: "push.url"), base.hasPrefix("https://"),
              let apikey = d.string(forKey: "push.apikey"), !apikey.isEmpty,
              let account = d.string(forKey: "push.account"), !account.isEmpty,
              let env = seal(msg), let url = URL(string: base + "/rest/v1/rpc/push_reply_put"),
              let body = try? JSONSerialization.data(withJSONObject: ["p_row_key": account, "p_env": env]) else {
            queue(msg); done(false); return
        }
        var req = URLRequest(url: url, cachePolicy: .reloadIgnoringLocalCacheData, timeoutInterval: 15)
        req.httpMethod = "POST"
        req.setValue(apikey, forHTTPHeaderField: "apikey")
        req.setValue("Bearer " + apikey, forHTTPHeaderField: "Authorization")
        req.setValue("application/json", forHTTPHeaderField: "Content-Type")
        req.httpBody = body
        URLSession.shared.dataTask(with: req) { data, response, _ in
            let ok = (response as? HTTPURLResponse)?.statusCode == 200
                && String(data: data ?? Data(), encoding: .utf8)?.trimmingCharacters(in: .whitespacesAndNewlines) == "\"ok\""
            if !ok { queue(msg) }
            done(ok)
        }.resume()
    }

    private static let lock = NSLock()
    private static func queue(_ msg: [String: Any]) {
        lock.lock(); defer { lock.unlock() }
        var list = (defaults.array(forKey: "push.pending") as? [[String: Any]]) ?? []
        list.append(msg)
        defaults.set(Array(list.suffix(40)), forKey: "push.pending")
    }

    /// Replies that couldn't be sent when they were typed; the page puts them on their tasks.
    static func takeReplies() -> [[String: Any]] {
        lock.lock(); defer { lock.unlock() }
        let list = (defaults.array(forKey: "push.pending") as? [[String: Any]]) ?? []
        if !list.isEmpty { defaults.removeObject(forKey: "push.pending") }
        return list
    }
}
