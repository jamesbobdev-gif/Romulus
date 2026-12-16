import UIKit
import UserNotifications
import Capacitor

/// The page's side of the Agent's notifications (renderer/js/push.js; PushPlugin.java on Android).
/// register: keeps what a closed app needs (PushShared), asks once to show notifications, and gives back this
/// iPhone's Apple push token for the page to register. takeReplies: replies that couldn't be sent when typed.
/// The notifications come straight from Apple's push service (supabase/functions/push), no Firebase on iPhone;
/// the RomulusPush extension opens each one before it shows.
@objc(PushPlugin)
public class PushPlugin: CAPPlugin, CAPBridgedPlugin {
    public let identifier = "PushPlugin"
    public let jsName = "Push"
    public let pluginMethods: [CAPPluginMethod] = [
        CAPPluginMethod(name: "register", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "takeReplies", returnType: CAPPluginReturnPromise),
    ]

    private var waiting: [CAPPluginCall] = []

    public override func load() {
        bridge?.notificationRouter.pushNotificationHandler = PushCenter.shared
        PushCenter.shared.categories()
        let nc = NotificationCenter.default
        nc.addObserver(self, selector: #selector(gotToken(_:)), name: .capacitorDidRegisterForRemoteNotifications, object: nil)
        nc.addObserver(self, selector: #selector(noToken(_:)), name: .capacitorDidFailToRegisterForRemoteNotifications, object: nil)
        nc.addObserver(self, selector: #selector(active), name: UIApplication.didBecomeActiveNotification, object: nil)
    }

    @objc func register(_ call: CAPPluginCall) {
        let key = call.getString("key", ""), url = call.getString("url", ""), apikey = call.getString("apikey", ""), account = call.getString("account", "")
        guard !key.isEmpty, url.hasPrefix("https://"), !apikey.isEmpty, !account.isEmpty else { call.reject("Not set up"); return }
        PushShared.keep(key: key, url: url, apikey: apikey, account: account)
        // asked once; registered either way, since a no can be changed in Settings later
        UNUserNotificationCenter.current().requestAuthorization(options: [.alert, .sound, .badge]) { _, _ in
            DispatchQueue.main.async {
                self.waiting.append(call) // answered by gotToken / noToken
                UIApplication.shared.registerForRemoteNotifications()
            }
        }
    }

    @objc private func gotToken(_ note: Notification) {
        guard let data = note.object as? Data else { return }
        finish(["token": data.map { String(format: "%02x", $0) }.joined()])
    }

    @objc private func noToken(_ note: Notification) { finish([:]) } // no push entitlement in this build, or offline

    private func finish(_ out: [String: Any]) {
        DispatchQueue.main.async {
            let calls = self.waiting
            self.waiting = []
            calls.forEach { $0.resolve(out) }
        }
    }

    @objc func takeReplies(_ call: CAPPluginCall) {
        call.resolve(["replies": PushShared.takeReplies()])
    }

    /// Opening the app is seeing them: the Agent's notifications go (other notifications stay).
    @objc private func active() {
        let center = UNUserNotificationCenter.current()
        center.getDeliveredNotifications { list in
            let ids = list.filter { $0.request.content.categoryIdentifier == PushShared.category }.map { $0.request.identifier }
            if !ids.isEmpty { center.removeDeliveredNotifications(withIdentifiers: ids) }
        }
    }
}

/// Taps and replies on the Agent's notifications. Capacitor's router passes them here once the app is up; before
/// that (a reply typed while the app wasn't running) AppDelegate makes this the delegate itself.
final class PushCenter: NSObject, UNUserNotificationCenterDelegate, NotificationHandlerProtocol {
    static let shared = PushCenter()

    func categories() {
        let reply = UNTextInputNotificationAction(identifier: PushShared.replyAction, title: "Reply", options: [.authenticationRequired],
                                                  textInputButtonTitle: "Send", textInputPlaceholder: "Your answer")
        let cat = UNNotificationCategory(identifier: PushShared.category, actions: [reply], intentIdentifiers: [],
                                         hiddenPreviewsBodyPlaceholder: "The Agent has an answer", options: [])
        UNUserNotificationCenter.current().setNotificationCategories([cat])
    }

    // the app is open: it shows the answer itself, so no banner
    func willPresent(notification: UNNotification) -> UNNotificationPresentationOptions { [] }

    func didReceive(response: UNNotificationResponse) {
        let info = response.notification.request.content.userInfo
        guard let taskId = info["taskId"] as? String, !taskId.isEmpty, taskId.count <= 200 else { return }
        if let typed = response as? UNTextInputNotificationResponse {
            // the system gives a moment in the background; the request is short
            let app = UIApplication.shared
            var bg = UIBackgroundTaskIdentifier.invalid
            bg = app.beginBackgroundTask { app.endBackgroundTask(bg) }
            PushShared.sendReply(taskId: taskId, text: typed.userText) { _ in
                DispatchQueue.main.async { app.endBackgroundTask(bg) }
            }
        } else if response.actionIdentifier == UNNotificationDefaultActionIdentifier {
            if let vc = RomulusViewController.shared { vc.sendHook(["kind": "open", "arg": taskId]) } else { PushCenter.pendingOpen = taskId }
        }
    }

    /// a tap that opened the app before its screen was ready: RomulusViewController sends it once it is
    static var pendingOpen: String?

    // the delegate before Capacitor's router takes over
    func userNotificationCenter(_ center: UNUserNotificationCenter, willPresent notification: UNNotification,
                                withCompletionHandler completionHandler: @escaping (UNNotificationPresentationOptions) -> Void) {
        completionHandler(willPresent(notification: notification))
    }

    func userNotificationCenter(_ center: UNUserNotificationCenter, didReceive response: UNNotificationResponse,
                                withCompletionHandler completionHandler: @escaping () -> Void) {
        didReceive(response: response)
        completionHandler()
    }
}
