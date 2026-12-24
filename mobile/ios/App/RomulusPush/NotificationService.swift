import UserNotifications

/// Opens each of the Agent's notifications on the iPhone before it shows (the iPhone side of PushService.java).
/// Apple's push service carries only the sealed {iv, ct}; this opens it with the key the app keeps in the App
/// Group (PushShared.swift) and shows which task and what the Agent says. Sealed with another key, or past the
/// time iOS allows, the notification shows a plain line instead of the words.
class NotificationService: UNNotificationServiceExtension {
    private var handler: ((UNNotificationContent) -> Void)?
    private var content: UNMutableNotificationContent?

    override func didReceive(_ request: UNNotificationRequest, withContentHandler contentHandler: @escaping (UNNotificationContent) -> Void) {
        handler = contentHandler
        guard let c = request.content.mutableCopy() as? UNMutableNotificationContent else { contentHandler(request.content); return }
        content = c
        c.categoryIdentifier = PushShared.category
        if let iv = c.userInfo["iv"] as? String, let ct = c.userInfo["ct"] as? String, let msg = PushShared.open(iv: iv, ct: ct),
           let id = msg["id"] as? String {
            let done = (msg["st"] as? String) == "done"
            let note = (msg["note"] as? String) ?? ""
            let title = (msg["title"] as? String) ?? ""
            c.title = title.isEmpty ? "Romulus" : title
            c.body = note.isEmpty ? (done ? "Finished." : "The Agent needs something from you.") : note
            c.threadIdentifier = id
            c.userInfo = ["taskId": id] // the sealed words aren't kept with the notification
        } else {
            c.title = "Romulus"
            c.body = "The Agent has an answer. Open Romulus to see it."
            c.userInfo = [:]
        }
        contentHandler(c)
    }

    override func serviceExtensionTimeWillExpire() {
        if let handler, let content { handler(content) }
    }
}
