package com.jartro.tasks;

import android.os.Build;
import android.view.HapticFeedbackConstants;

import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

/**
 * The phone's own short haptics, for every buzz in the app (buzz() in core.js). The Haptics plugin plays
 * a timed buzz (50 ms and up), which feels soft, late and heavy; this asks Android for the effects the
 * phone's maker tuned for its motor, the same ones the clock, pickers and keyboard use. It follows the
 * phone's "touch feedback" setting and needs no permission.
 *
 * kind: "tick" (the lightest: a tab, a pick), "click" (you did something), "confirm" (you finished something).
 */
@CapacitorPlugin(name = "Tick")
public class TickPlugin extends Plugin {
    @PluginMethod
    public void tick(PluginCall call) {
        final String want = call.getString("kind", "tick");
        final int kind;
        if ("confirm".equals(want)) {
            // CONFIRM (Android 11+) is "that worked"; before it, the plain click
            kind = Build.VERSION.SDK_INT >= 30 ? HapticFeedbackConstants.CONFIRM : HapticFeedbackConstants.CONTEXT_CLICK;
        } else if ("click".equals(want)) {
            kind = HapticFeedbackConstants.CONTEXT_CLICK;
        } else {
            // SEGMENT_TICK (Android 14+) is "moved to another of a row of choices"; CLOCK_TICK is its older twin
            kind = Build.VERSION.SDK_INT >= 34 ? HapticFeedbackConstants.SEGMENT_TICK : HapticFeedbackConstants.CLOCK_TICK;
        }
        getActivity().runOnUiThread(() -> {
            try {
                getBridge().getWebView().performHapticFeedback(kind);
            } catch (Exception ignored) {}
            call.resolve();
        });
    }
}
