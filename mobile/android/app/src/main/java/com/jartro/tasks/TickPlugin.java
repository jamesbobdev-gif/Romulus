package com.jartro.tasks;

import android.os.Build;
import android.view.HapticFeedbackConstants;

import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

/**
 * The phone's own short tick, for changing tabs. The Haptics plugin plays a timed buzz (50 ms and up),
 * which feels soft and late; this asks Android for the effect the phone's maker tuned for its motor,
 * the same one the clock and pickers use. It follows the phone's "touch feedback" setting and needs
 * no permission.
 */
@CapacitorPlugin(name = "Tick")
public class TickPlugin extends Plugin {
    @PluginMethod
    public void tick(PluginCall call) {
        // SEGMENT_TICK (Android 14+) is "moved to another of a row of choices"; CLOCK_TICK is its older twin
        final int kind = Build.VERSION.SDK_INT >= 34 ? HapticFeedbackConstants.SEGMENT_TICK : HapticFeedbackConstants.CLOCK_TICK;
        getActivity().runOnUiThread(() -> {
            try {
                getBridge().getWebView().performHapticFeedback(kind);
            } catch (Exception ignored) {}
            call.resolve();
        });
    }
}
