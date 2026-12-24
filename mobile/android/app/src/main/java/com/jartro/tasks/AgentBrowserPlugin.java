package com.jartro.tasks;

import android.annotation.SuppressLint;
import android.graphics.Bitmap;
import android.graphics.Color;
import android.net.Uri;
import android.net.http.SslError;
import android.os.Handler;
import android.os.Looper;
import android.util.TypedValue;
import android.view.Gravity;
import android.view.View;
import android.view.ViewGroup;
import android.webkit.CookieManager;
import android.webkit.GeolocationPermissions;
import android.webkit.JsPromptResult;
import android.webkit.JsResult;
import android.webkit.PermissionRequest;
import android.webkit.SslErrorHandler;
import android.webkit.ValueCallback;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceRequest;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.Button;
import android.widget.FrameLayout;
import android.widget.LinearLayout;
import android.widget.TextView;

import androidx.activity.OnBackPressedCallback;
import androidx.core.graphics.Insets;
import androidx.core.view.ViewCompat;
import androidx.core.view.WindowInsetsCompat;
import androidx.webkit.Profile;
import androidx.webkit.ProfileStore;
import androidx.webkit.WebViewCompat;
import androidx.webkit.WebViewFeature;

import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

import java.net.InetAddress;
import java.util.Locale;

/**
 * Romulus's browser on the phone (renderer/js/phone-browser.js): a second web view inside the app that the
 * Agent works one step at a time, so a task that needs clicking around runs with no computer on.
 * - It sits behind the app's own page, laid out full size so sites draw as they would on screen. "show" brings
 *   it to the front with a bar on top (the address, and Done) so the person can watch or sign in; Done or Back
 *   puts it behind again.
 * - It is a plain web view: no bridge to the app, no access to files, the camera, the microphone or the
 *   location. Web addresses only, never this phone or its own network. Where the phone's web view allows it,
 *   it has a profile of its own, so its sign-ins and site data are apart from the app's own page.
 * - The page only ever gets the scripts phone-browser.js sends (reading the page, a tap, typing in a field).
 *   What may be tapped or typed is decided there, before the call.
 */
@CapacitorPlugin(name = "AgentBrowser")
public class AgentBrowserPlugin extends Plugin {
    private static final String PROFILE = "romulus-agent";
    private final Handler main = new Handler(Looper.getMainLooper());
    private LinearLayout box;      // the bar and the web view
    private TextView address;
    private WebView web;
    private Profile profile;       // null: this phone's web view has one profile for the whole app
    private boolean shown = false;
    private boolean loading = false;
    private long changed = 0;      // when the page last started, finished or made progress
    private OnBackPressedCallback back;

    private int dp(int n) { return Math.round(TypedValue.applyDimension(TypedValue.COMPLEX_UNIT_DIP, n, getContext().getResources().getDisplayMetrics())); }

    /** http(s) on the public web: not this phone, its Wi-Fi or a private range. */
    static boolean webAddress(String url) {
        if (url == null) return false;
        if ("about:blank".equals(url)) return true;
        Uri u = Uri.parse(url);
        String scheme = u.getScheme() == null ? "" : u.getScheme().toLowerCase(Locale.ROOT);
        if (!scheme.equals("http") && !scheme.equals("https")) return false;
        String h = u.getHost() == null ? "" : u.getHost().toLowerCase(Locale.ROOT).replaceAll("^\\[|\\]$", "");
        if (h.isEmpty() || h.equals("localhost") || h.matches(".*\\.(localhost|local|internal|home|lan|arpa|test|invalid)$")) return false;
        if (h.matches("[0-9.]+") || h.contains(":")) { // a bare number: only when it is a public one
            try {
                InetAddress a = InetAddress.getByName(h); // a literal address: no lookup is made
                if (a.isAnyLocalAddress() || a.isLoopbackAddress() || a.isLinkLocalAddress() || a.isSiteLocalAddress() || a.isMulticastAddress()) return false;
                byte[] b = a.getAddress();
                if (b.length == 4 && (b[0] & 0xff) == 100 && (b[1] & 0xff) >= 64 && (b[1] & 0xff) <= 127) return false; // shared address space
                if (b.length == 16 && ((b[0] & 0xfe) == 0xfc)) return false; // fc00::/7
            } catch (Exception e) { return false; }
            return true;
        }
        return h.contains(".");
    }

    @SuppressLint("SetJavaScriptEnabled")
    private void ensure() {
        if (web != null) return;
        // a profile of its own, before the web view does anything else
        web = new WebView(getActivity());
        try {
            if (WebViewFeature.isFeatureSupported(WebViewFeature.MULTI_PROFILE)) {
                profile = ProfileStore.getInstance().getOrCreateProfile(PROFILE);
                WebViewCompat.setProfile(web, PROFILE);
            }
        } catch (Exception e) { profile = null; }
        WebSettings s = web.getSettings();
        s.setJavaScriptEnabled(true);
        s.setDomStorageEnabled(true);
        s.setAllowFileAccess(false);
        s.setAllowContentAccess(false);
        s.setGeolocationEnabled(false);
        s.setSaveFormData(false);
        s.setSupportMultipleWindows(false); // a link that opens a new window opens here instead
        s.setMediaPlaybackRequiresUserGesture(true);
        s.setMixedContentMode(WebSettings.MIXED_CONTENT_NEVER_ALLOW);
        try {
            CookieManager cm = profile != null ? profile.getCookieManager() : CookieManager.getInstance();
            cm.setAcceptCookie(true);
            cm.setAcceptThirdPartyCookies(web, true); // store sign-ins and payment frames need them
        } catch (Exception ignored) {}
        web.setWebViewClient(new WebViewClient() {
            @Override
            public boolean shouldOverrideUrlLoading(WebView v, WebResourceRequest r) {
                // only the page itself is held to web addresses here; phone-browser.js checks where it ended up too
                return r.isForMainFrame() && !webAddress(r.getUrl().toString());
            }
            @Override
            public void onPageStarted(WebView v, String url, Bitmap icon) {
                loading = true; changed = System.currentTimeMillis();
                if (!webAddress(url)) { v.stopLoading(); v.loadUrl("about:blank"); }
                showAddress(url);
            }
            @Override
            public void onPageFinished(WebView v, String url) { loading = false; changed = System.currentTimeMillis(); showAddress(url); }
            @Override
            public void onReceivedSslError(WebView v, SslErrorHandler h, SslError e) { h.cancel(); }
        });
        web.setWebChromeClient(new WebChromeClient() {
            @Override
            public void onProgressChanged(WebView v, int p) { changed = System.currentTimeMillis(); }
            // a page's own pop-ups: seen and answered by the person when the browser is showing; otherwise an
            // alert is closed and a question is answered "Cancel", so nothing is agreed to on their behalf
            @Override
            public boolean onJsAlert(WebView v, String url, String msg, JsResult r) { if (shown) return false; r.confirm(); return true; }
            @Override
            public boolean onJsConfirm(WebView v, String url, String msg, JsResult r) { if (shown) return false; r.cancel(); return true; }
            @Override
            public boolean onJsPrompt(WebView v, String url, String msg, String def, JsPromptResult r) { if (shown) return false; r.cancel(); return true; }
            @Override
            public boolean onJsBeforeUnload(WebView v, String url, String msg, JsResult r) { r.confirm(); return true; }
            @Override
            public void onPermissionRequest(PermissionRequest r) { r.deny(); } // no camera, microphone or anything else
            @Override
            public void onGeolocationPermissionsShowPrompt(String origin, GeolocationPermissions.Callback cb) { cb.invoke(origin, false, false); }
            @Override
            public boolean onShowFileChooser(WebView v, ValueCallback<Uri[]> cb, FileChooserParams p) { cb.onReceiveValue(null); return true; } // no files from the phone
        });

        box = new LinearLayout(getActivity());
        box.setOrientation(LinearLayout.VERTICAL);
        box.setBackgroundColor(Color.WHITE);
        LinearLayout bar = new LinearLayout(getActivity());
        bar.setOrientation(LinearLayout.HORIZONTAL);
        bar.setGravity(Gravity.CENTER_VERTICAL);
        bar.setBackgroundColor(Color.rgb(24, 24, 27));
        bar.setPadding(dp(14), dp(6), dp(6), dp(6));
        address = new TextView(getActivity());
        address.setTextColor(Color.WHITE);
        address.setTextSize(TypedValue.COMPLEX_UNIT_SP, 14);
        address.setSingleLine(true);
        address.setText("Romulus’s browser");
        bar.addView(address, new LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f));
        Button done = new Button(getActivity());
        done.setText("Done");
        done.setAllCaps(false);
        done.setOnClickListener(v -> hideNow(true));
        bar.addView(done, new LinearLayout.LayoutParams(ViewGroup.LayoutParams.WRAP_CONTENT, ViewGroup.LayoutParams.WRAP_CONTENT));
        box.addView(bar, new LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT));
        box.addView(web, new LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, 0, 1f));
        // clear of the status bar, the navigation bar and the keyboard
        ViewCompat.setOnApplyWindowInsetsListener(box, (v, in) -> {
            Insets i = in.getInsets(WindowInsetsCompat.Type.systemBars() | WindowInsetsCompat.Type.displayCutout() | WindowInsetsCompat.Type.ime());
            v.setPadding(i.left, i.top, i.right, i.bottom);
            return in;
        });
        box.setImportantForAccessibility(View.IMPORTANT_FOR_ACCESSIBILITY_NO_HIDE_DESCENDANTS); // behind the app: not read out
        ViewGroup root = getActivity().findViewById(android.R.id.content);
        root.addView(box, 0, new FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT)); // index 0: behind the app's page

        back = new OnBackPressedCallback(false) {
            @Override
            public void handleOnBackPressed() { if (web.canGoBack()) web.goBack(); else hideNow(true); }
        };
        getActivity().getOnBackPressedDispatcher().addCallback(getActivity(), back);
    }

    private void showAddress(String url) {
        if (address == null) return;
        String host = null;
        try { host = Uri.parse(url).getHost(); } catch (Exception ignored) {}
        address.setText(host == null || host.isEmpty() ? "Romulus’s browser" : host);
    }

    private void hideNow(boolean tell) {
        if (box == null || !shown) return;
        shown = false;
        back.setEnabled(false);
        ViewGroup root = getActivity().findViewById(android.R.id.content);
        root.removeView(box);
        root.addView(box, 0); // behind the app's page again
        box.setImportantForAccessibility(View.IMPORTANT_FOR_ACCESSIBILITY_NO_HIDE_DESCENDANTS);
        View page = getBridge().getWebView();
        if (page != null) page.requestFocus();
        if (tell) notifyListeners("hidden", new JSObject());
    }

    private JSObject where() {
        JSObject o = new JSObject();
        String url = web == null ? null : web.getUrl();
        o.put("url", url == null ? "" : url);
        o.put("title", web == null || web.getTitle() == null ? "" : web.getTitle());
        o.put("shown", shown);
        return o;
    }

    /** Resolves once the page has been still for a moment, or after ms at most. */
    private void whenStill(PluginCall call, long ms) {
        final long start = System.currentTimeMillis();
        changed = start;
        main.postDelayed(new Runnable() {
            @Override
            public void run() {
                long now = System.currentTimeMillis();
                if (web == null) { call.reject("closed"); return; }
                if ((!loading && now - changed >= 700 && now - start >= 400) || now - start >= ms) { call.resolve(where()); return; }
                main.postDelayed(this, 150);
            }
        }, 150);
    }

    @PluginMethod
    public void open(PluginCall call) {
        String url = call.getString("url", "");
        if (!webAddress(url)) { call.reject("Not a web address"); return; }
        getActivity().runOnUiThread(() -> {
            try { ensure(); web.loadUrl(url); loading = true; whenStill(call, 20000); }
            catch (Exception e) { call.reject("The browser could not start: " + e.getMessage()); }
        });
    }

    @PluginMethod
    public void run(PluginCall call) {
        String js = call.getString("js", "");
        getActivity().runOnUiThread(() -> {
            if (web == null) { JSObject o = new JSObject(); o.put("value", "null"); call.resolve(o); return; }
            web.evaluateJavascript(js, value -> { JSObject o = new JSObject(); o.put("value", value == null ? "null" : value); call.resolve(o); });
        });
    }

    @PluginMethod
    public void settle(PluginCall call) {
        int ms = call.getInt("ms", 8000);
        getActivity().runOnUiThread(() -> { if (web == null) call.resolve(where()); else whenStill(call, Math.max(500, Math.min(ms, 30000))); });
    }

    @PluginMethod
    public void back(PluginCall call) {
        getActivity().runOnUiThread(() -> {
            if (web == null || !web.canGoBack()) { call.resolve(where()); return; }
            web.goBack(); loading = true; whenStill(call, 15000);
        });
    }

    @PluginMethod
    public void info(PluginCall call) { getActivity().runOnUiThread(() -> call.resolve(where())); }

    @PluginMethod
    public void show(PluginCall call) {
        getActivity().runOnUiThread(() -> {
            try {
                ensure();
                if (web.getUrl() == null) web.loadUrl("about:blank");
                shown = true;
                box.bringToFront();
                box.setImportantForAccessibility(View.IMPORTANT_FOR_ACCESSIBILITY_AUTO);
                ViewCompat.requestApplyInsets(box);
                back.setEnabled(true);
                web.requestFocus();
                call.resolve(where());
            } catch (Exception e) { call.reject("The browser could not start: " + e.getMessage()); }
        });
    }

    @PluginMethod
    public void hide(PluginCall call) { getActivity().runOnUiThread(() -> { hideNow(false); call.resolve(where()); }); }

    /** Signs it out of every site: its cookies and site data go. With a profile of its own, only that profile's. */
    @PluginMethod
    public void clear(PluginCall call) {
        getActivity().runOnUiThread(() -> {
            try {
                ensure();
                web.loadUrl("about:blank");
                web.clearHistory();
                web.clearCache(true);
                if (profile != null) {
                    profile.getCookieManager().removeAllCookies(null);
                    profile.getWebStorage().deleteAllData();
                } else {
                    // one profile for the whole app: only cookies go (the app's own page keeps nothing in them);
                    // site storage is shared with the app's lists, so it is left alone
                    CookieManager.getInstance().removeAllCookies(null);
                }
                call.resolve(where());
            } catch (Exception e) { call.reject("Could not clear it: " + e.getMessage()); }
        });
    }
}
