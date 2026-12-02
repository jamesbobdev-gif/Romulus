import UIKit
import Capacitor

/// The iPhone's own short haptics, for every buzz in the app (buzz() in core.js; TickPlugin.java on Android).
/// The Haptics plugin plays a timed buzz, which feels soft and heavy; these are the taps the system uses for
/// pickers, switches and "done". They follow the phone's System Haptics setting and need no permission.
///
/// kind: "tick" (the lightest: a tab, a pick), "click" (you did something), "confirm" (you finished something).
@objc(TickPlugin)
public class TickPlugin: CAPPlugin, CAPBridgedPlugin {
    public let identifier = "TickPlugin"
    public let jsName = "Tick"
    public let pluginMethods: [CAPPluginMethod] = [
        CAPPluginMethod(name: "tick", returnType: CAPPluginReturnPromise)
    ]

    @objc func tick(_ call: CAPPluginCall) {
        let kind = call.getString("kind", "tick")
        DispatchQueue.main.async {
            switch kind {
            case "confirm": UINotificationFeedbackGenerator().notificationOccurred(.success)
            case "click": UIImpactFeedbackGenerator(style: .light).impactOccurred()
            default: UISelectionFeedbackGenerator().selectionChanged()
            }
            call.resolve()
        }
    }
}
