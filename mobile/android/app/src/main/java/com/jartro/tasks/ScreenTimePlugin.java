package com.jartro.tasks;

import android.app.AppOpsManager;
import android.app.usage.UsageEvents;
import android.app.usage.UsageStatsManager;
import android.content.Context;
import android.content.Intent;
import android.content.pm.ApplicationInfo;
import android.content.pm.PackageManager;
import android.content.pm.ResolveInfo;
import android.net.Uri;
import android.os.Build;
import android.os.Process;
import android.provider.Settings;

import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

import java.util.HashMap;
import java.util.Map;

/**
 * The Screen time tab on a phone (renderer/js/screen-time-view.js): which app was in front and when, from
 * Android's own usage list. It never sees the screen, only the app's name and the times, and only after he
 * switches on "usage access" for Romulus in the phone's settings (open() takes him there). Android keeps the
 * list for a few days, so the page reads the last two each time and the app does not have to be running.
 *
 * status() → {allowed}
 * open()   → opens the phone's usage access settings
 * read({from, to}) (ms) → {spans: [{pkg, label, sys, start, end}]}; sys is Android's own kind for the app
 *                         (ApplicationInfo.category, -1 when it has none). The home screen is left out.
 */
@CapacitorPlugin(name = "ScreenTime")
public class ScreenTimePlugin extends Plugin {
    private boolean allowed() {
        Context c = getContext();
        AppOpsManager ops = (AppOpsManager) c.getSystemService(Context.APP_OPS_SERVICE);
        if (ops == null) return false;
        int mode;
        if (Build.VERSION.SDK_INT >= 29) {
            mode = ops.unsafeCheckOpNoThrow(AppOpsManager.OPSTR_GET_USAGE_STATS, Process.myUid(), c.getPackageName());
        } else {
            mode = ops.checkOpNoThrow(AppOpsManager.OPSTR_GET_USAGE_STATS, Process.myUid(), c.getPackageName());
        }
        return mode == AppOpsManager.MODE_ALLOWED;
    }

    @PluginMethod
    public void status(PluginCall call) {
        JSObject out = new JSObject();
        out.put("allowed", allowed());
        call.resolve(out);
    }

    @PluginMethod
    public void open(PluginCall call) {
        try {
            Intent i = new Intent(Settings.ACTION_USAGE_ACCESS_SETTINGS);
            i.setData(Uri.parse("package:" + getContext().getPackageName())); // straight to Romulus's own switch, where the phone allows it
            i.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            getContext().startActivity(i);
        } catch (Exception first) {
            try {
                Intent i = new Intent(Settings.ACTION_USAGE_ACCESS_SETTINGS);
                i.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                getContext().startActivity(i);
            } catch (Exception e) {
                call.reject("Could not open the phone's usage access settings.");
                return;
            }
        }
        call.resolve();
    }

    // the home screen's own app: being on it is not using anything
    private String homePackage(PackageManager pm) {
        try {
            Intent home = new Intent(Intent.ACTION_MAIN);
            home.addCategory(Intent.CATEGORY_HOME);
            ResolveInfo r = pm.resolveActivity(home, PackageManager.MATCH_DEFAULT_ONLY);
            return r != null && r.activityInfo != null ? r.activityInfo.packageName : null;
        } catch (Exception e) {
            return null;
        }
    }

    @PluginMethod
    public void read(PluginCall call) {
        if (!allowed()) { call.reject("not allowed"); return; }
        Long fromArg = call.getLong("from"), toArg = call.getLong("to");
        final long now = System.currentTimeMillis();
        final long to = toArg == null ? now : Math.min(toArg, now);
        final long from = fromArg == null ? to - 2L * 86400000L : Math.max(fromArg, to - 8L * 86400000L);
        try {
            Context c = getContext();
            UsageStatsManager usm = (UsageStatsManager) c.getSystemService(Context.USAGE_STATS_SERVICE);
            PackageManager pm = c.getPackageManager();
            String home = homePackage(pm);
            Map<String, JSObject> apps = new HashMap<>();
            JSArray spans = new JSArray();
            UsageEvents events = usm.queryEvents(from - 6L * 3600000L, to); // from earlier on, so an app already in front at `from` is known
            UsageEvents.Event e = new UsageEvents.Event();
            String cur = null, curScreen = null;
            long curStart = 0, last = 0;
            while (events.hasNextEvent()) {
                events.getNextEvent(e);
                int type = e.getEventType();
                long at = e.getTimeStamp();
                last = at;
                String pkg = e.getPackageName();
                if (type == 1) { // an app's screen came to the front
                    if (cur != null && !cur.equals(pkg)) { add(spans, apps, pm, home, cur, Math.max(curStart, from), at); cur = null; }
                    if (cur == null) { cur = pkg; curStart = at; }
                    curScreen = e.getClassName();
                } else if (type == 2 || type == 23) { // it left the front (paused or stopped)
                    // only the screen in front ends the span: moving inside one app, the old screen's "stopped"
                    // comes after the new one is already up
                    String screen = e.getClassName();
                    if (cur != null && cur.equals(pkg) && (curScreen == null || screen == null || curScreen.equals(screen))) { add(spans, apps, pm, home, cur, Math.max(curStart, from), at); cur = null; }
                } else if (type == 16 || type == 17 || type == 26) { // screen off, locked, or the phone shut down
                    if (cur != null) { add(spans, apps, pm, home, cur, Math.max(curStart, from), at); cur = null; }
                }
            }
            // still in front as the list ends: counted to now, but never more than ten minutes past its last word
            if (cur != null) add(spans, apps, pm, home, cur, Math.max(curStart, from), Math.min(to, Math.max(last, curStart) + 600000L));
            JSObject out = new JSObject();
            out.put("spans", spans);
            call.resolve(out);
        } catch (Exception ex) {
            call.reject("Could not read app usage: " + ex.getMessage());
        }
    }

    private void add(JSArray spans, Map<String, JSObject> apps, PackageManager pm, String home, String pkg, long start, long end) {
        if (pkg == null || end - start < 1000 || pkg.equals(home) || pkg.equals("com.android.systemui")) return;
        JSObject app = apps.get(pkg);
        if (app == null) {
            app = new JSObject();
            String label = pkg;
            int sys = -1;
            try {
                ApplicationInfo info = pm.getApplicationInfo(pkg, 0);
                CharSequence l = pm.getApplicationLabel(info);
                if (l != null && l.length() > 0) label = l.toString();
                sys = info.category;
            } catch (Exception ignored) {}
            app.put("label", label);
            app.put("sys", sys);
            apps.put(pkg, app);
        }
        JSObject s = new JSObject();
        s.put("pkg", pkg);
        s.put("label", app.getString("label"));
        s.put("sys", app.getInteger("sys"));
        s.put("start", start);
        s.put("end", end);
        spans.put(s);
    }
}
