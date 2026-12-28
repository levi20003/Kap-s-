package hu.fogasnaplo.app;

import android.Manifest;
import android.app.Activity;
import android.content.ClipData;
import android.content.ContentResolver;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.database.Cursor;
import android.content.pm.PackageManager;
import android.content.pm.ShortcutInfo;
import android.content.pm.ShortcutManager;
import android.content.res.Configuration;
import android.graphics.drawable.Icon;
import android.os.Build;
import android.graphics.Bitmap;
import android.graphics.BitmapFactory;
import android.graphics.Insets;
import android.graphics.Matrix;
import android.location.Location;
import android.location.LocationListener;
import android.location.LocationManager;
import android.media.ExifInterface;
import android.net.Uri;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.os.SystemClock;
import android.provider.DocumentsContract;
import android.provider.MediaStore;
import android.util.Base64;
import android.view.View;
import android.view.WindowInsets;
import android.view.WindowInsetsController;
import android.webkit.JavascriptInterface;
import android.webkit.RenderProcessGoneDetail;
import android.webkit.ValueCallback;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.FrameLayout;
import android.widget.Toast;
import android.window.OnBackInvokedDispatcher;

import org.json.JSONArray;
import org.json.JSONObject;

import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.util.HashSet;
import java.util.Set;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.Collections;
import java.util.List;
import java.util.UUID;
import java.util.zip.Deflater;
import java.util.zip.ZipEntry;
import java.util.zip.ZipInputStream;
import java.util.zip.ZipOutputStream;

public class MainActivity extends Activity {
    private static final int REQ_SAVE = 1;
    private static final int REQ_OPEN = 2;
    private static final int REQ_CAM = 3;
    private static final int REQ_GAL = 4;
    private static final int REQ_VID = 8;
    private static final int REQ_TREE = 5;
    private static final int REQ_ZIP_OUT = 6;
    private static final int REQ_ZIP_IN = 7;
    private static final int REQ_GAUTH = 9;
    private static final int KEEP_BACKUPS = 4;
    private static final int PERM_LOC = 10;
    private static final int PERM_NOTIF = 11;
    private static final int PERM_NOTIF_TRIP = 12;
    static final String ACTION_QUICK = "hu.fogasnaplo.app.QUICK";

    /** A per-install secret that our own shortcuts, widget and notifications carry with ACTION_QUICK. MainActivity is exported (the
     *  launcher needs it), so any app could send ACTION_QUICK: without this key the page only opens an unsaved new catch for the user to confirm. */
    static String quickKey(Context c) {
        android.content.SharedPreferences sp = c.getSharedPreferences("fogasnaplo", Context.MODE_PRIVATE);
        String k = sp.getString("quickKey", null);
        if (k == null) { k = java.util.UUID.randomUUID().toString(); sp.edit().putString("quickKey", k).apply(); }
        return k;
    }
    static final String ACTION_TRIP_END = "hu.fogasnaplo.app.TRIP_END";
    private static final String TRIP_CHANNEL = "trip";
    private static final int TRIP_NOTIF = 4242;
    private boolean pendingTripEnd, pendingTripStart, pendingWidgetSettings, pendingCommunity;
    // test build self-update: CI publishes the latest test APK and its version here
    private static final String UPDATE_BASE = "https://github.com/levi20003/Kap-s-/releases/download/teszt/";
    private static final String UA = "Kapas/1.8 (hu.fogasnaplo.app; Android personal fishing log)";

    private WebView web;
    private boolean webDead = false;
    private boolean pageReady = false;
    private FrameLayout root;
    private String pendingQuick; // species id from a home-screen shortcut, delivered once the page is loaded
    private boolean pendingTrusted; // the intent carried our quickKey (our own shortcut / widget / notification)
    private ValueCallback<Uri[]> fileCallback;
    private static final List<String> waiting = new ArrayList<>(); // calls for the page (js) while there is none that has loaded; main thread only
    private final Handler main = new Handler(Looper.getMainLooper());

    /* ---------- one page at a time ----------
       The page keeps the whole log in memory and writes all of it back at every save. A page that outlived its activity did so with an old log:
       a weather answer 15 s after the app was left was enough to undo a catch recorded since in the reopened app. So leaving with the back button
       keeps the page (handleBack), an activity takes its page along when it goes (onDestroy), and a new one ends the page of the one before it and
       takes over the log (takeOver) before its own page reads it. */
    private static MainActivity shown;        // the activity with the living page; main thread only
    private static int deaths;                // renderers that died within a minute of each other
    private static long lastDeath;
    private final Object page = new Object(); // its page, as LogStore knows it

    private void takeOver() {
        if (shown != null && shown != this) shown.endPage();
        shown = this;
        LogStore.own(page);
    }

    private void endPage() {
        if (webDead || web == null) return;
        webDead = true;
        pageReady = false;
        root.removeView(web);
        web.destroy();
    }

    @Override
    protected void onDestroy() {
        endPage();
        if (shown == this) shown = null;
        super.onDestroy();
    }

    /* ---------- crash notes for the feedback e-mail: one line per crash in no_backup/crash.txt, taken by the page on the next start ---------- */
    private static boolean crashHook;

    static void noteCrash(android.content.Context ctx, String line) {
        try {
            File f = new File(ctx.getNoBackupFilesDir(), "crash.txt");
            if (f.length() > 16384) f.delete();
            String t = new java.text.SimpleDateFormat("yyyy-MM-dd HH:mm", java.util.Locale.ROOT).format(new java.util.Date());
            try (OutputStream o = new FileOutputStream(f, true)) { o.write((t + " " + line.replace('\n', ' ') + "\n").getBytes(StandardCharsets.UTF_8)); }
        } catch (Exception ignored) {}
    }

    /** Why Android ended the app since the last look (11+): what the crash hook cannot see. An app closed in the background for memory is normal, not noted. */
    private void noteExits() {
        if (Build.VERSION.SDK_INT < 30) return;
        try {
            long seen = prefs().getLong("exitSeen", 0), last = seen;
            for (android.app.ApplicationExitInfo x : ((android.app.ActivityManager) getSystemService(ACTIVITY_SERVICE)).getHistoricalProcessExitReasons(null, 0, 8)) {
                if (x.getTimestamp() <= seen) continue;
                last = Math.max(last, x.getTimestamp());
                boolean used = x.getImportance() <= android.app.ActivityManager.RunningAppProcessInfo.IMPORTANCE_VISIBLE;
                String why;
                switch (x.getReason()) {
                    case android.app.ApplicationExitInfo.REASON_ANR: why = "nem válaszolt"; break;
                    case android.app.ApplicationExitInfo.REASON_CRASH_NATIVE: why = "natív összeomlás"; break;
                    case android.app.ApplicationExitInfo.REASON_INITIALIZATION_FAILURE: why = "nem tudott elindulni"; break;
                    case android.app.ApplicationExitInfo.REASON_EXCESSIVE_RESOURCE_USAGE: why = "túl sok erőforrás"; break;
                    case android.app.ApplicationExitInfo.REASON_LOW_MEMORY: why = used ? "kevés memória használat közben" : null; break;
                    default: why = null;
                }
                if (why != null && seen > 0) noteCrash(this, "leállás: " + why + " (" + new java.text.SimpleDateFormat("MM-dd HH:mm", java.util.Locale.ROOT).format(new java.util.Date(x.getTimestamp())) + ")");
            }
            if (seen == 0 && last == 0) last = 1;
            if (last != seen) prefs().edit().putLong("exitSeen", last).apply();
        } catch (Exception ignored) {}
    }

    private void installCrashHook() {
        if (crashHook) return;
        crashHook = true;
        noteExits();
        final android.content.Context app = getApplicationContext();
        final Thread.UncaughtExceptionHandler prev = Thread.getDefaultUncaughtExceptionHandler();
        Thread.setDefaultUncaughtExceptionHandler((th, ex) -> {
            StringBuilder b = new StringBuilder(ex.getClass().getSimpleName()).append(": ").append(String.valueOf(ex.getMessage()));
            int n = 0;
            for (StackTraceElement e : ex.getStackTrace()) {
                if (n++ >= 4) break;
                b.append(" @ ").append(e.getClassName().replaceAll("^.*\\.", "")).append('.').append(e.getMethodName()).append(':').append(e.getLineNumber());
            }
            noteCrash(app, b.length() > 400 ? b.substring(0, 400) : b.toString());
            if (prev != null) prev.uncaughtException(th, ex);
        });
    }

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        installCrashHook();
        takeOver();
        restoreBackupPhotos(); // before the page asks for any picture
        web = new WebView(this);
        root = new FrameLayout(this);
        root.setBackgroundColor(0xFF0D120F); // shows behind the status and navigation bars; the page sets it per theme
        root.addView(web, new FrameLayout.LayoutParams(FrameLayout.LayoutParams.MATCH_PARENT, FrameLayout.LayoutParams.MATCH_PARENT));
        setContentView(root);
        if (Build.VERSION.SDK_INT >= 35) {
            // Android 15+ draws apps edge to edge: keep the page clear of the system bars and the keyboard
            root.setOnApplyWindowInsetsListener((v, in) -> {
                Insets bars = in.getInsets(WindowInsets.Type.systemBars() | WindowInsets.Type.displayCutout());
                Insets ime = in.getInsets(WindowInsets.Type.ime());
                v.setPadding(bars.left, bars.top, bars.right, Math.max(bars.bottom, ime.bottom));
                return WindowInsets.CONSUMED;
            });
        }
        if (Build.VERSION.SDK_INT >= 33) {
            // Android 13+ (and always from Android 16): back arrives here instead of onBackPressed
            getOnBackInvokedDispatcher().registerOnBackInvokedCallback(OnBackInvokedDispatcher.PRIORITY_DEFAULT, this::handleBack);
        }

        WebSettings s = web.getSettings();
        s.setJavaScriptEnabled(true);
        s.setDomStorageEnabled(true);
        s.setAllowFileAccess(true);
        s.setTextZoom(100);

        web.addJavascriptInterface(new Bridge(), "FogasnaploAndroid");
        web.setWebViewClient(new WebViewClient() {
            @Override
            public void onPageStarted(WebView view, String url, Bitmap icon) { pageReady = false; } // also when the page reloads itself after midnight

            @Override
            public void onPageFinished(WebView view, String url) {
                if (webDead) return;
                pageReady = true;
                for (String code : waiting) web.evaluateJavascript(code, null);
                waiting.clear();
                deliverQuick();
            }

            @Override
            public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest req) {
                Uri u = req.getUrl();
                if ("file".equals(u.getScheme())) return false;
                try { startActivity(new Intent(Intent.ACTION_VIEW, u)); } catch (Exception ignored) {}
                return true;
            }

            @Override
            public WebResourceResponse shouldInterceptRequest(WebView view, WebResourceRequest req) {
                Uri u = req.getUrl();
                if ("tile.openstreetmap.org".equals(u.getHost())) return tile(u);
                return null;
            }

            // the page renderer can be killed for memory (big photos, long map use): start over instead of crashing
            @Override
            public boolean onRenderProcessGone(WebView view, RenderProcessGoneDetail detail) {
                if (view == web) {
                    noteCrash(MainActivity.this, "A WebView megjelenítője leállt (" + (detail.didCrash() ? "összeomlás" : "kevés memória") + "), az app újraindult");
                    webDead = true;
                    ((android.view.ViewGroup) view.getParent()).removeView(view);
                    view.destroy();
                    long now = android.os.SystemClock.elapsedRealtime();
                    deaths = now - lastDeath < 60000 ? deaths + 1 : 1;
                    lastDeath = now;
                    if (deaths < 3) recreate(); else finish(); // a page that takes its renderer down at every start must not go round and round
                }
                return true;
            }
        });
        web.setWebChromeClient(new WebChromeClient() {
            @Override
            public boolean onShowFileChooser(WebView view, ValueCallback<Uri[]> cb, FileChooserParams params) {
                if (fileCallback != null) fileCallback.onReceiveValue(null);
                fileCallback = cb;
                Intent i = new Intent(Intent.ACTION_OPEN_DOCUMENT);
                i.addCategory(Intent.CATEGORY_OPENABLE);
                i.setType("*/*");
                try {
                    startActivityForResult(i, REQ_OPEN);
                } catch (Exception e) {
                    fileCallback = null;
                    return false;
                }
                return true;
            }
        });

        web.loadUrl("file:///android_asset/index.html"); // always: there is one page, and what it needs is in the log (a saved state could come back blank)
        // a recreated activity still carries the old intent: only a fresh start may add a catch
        if (savedInstanceState == null) handleIntent(getIntent());
    }

    /* ---------- map tiles with a local cache (works offline for areas seen before) ---------- */
    private WebResourceResponse tile(Uri u) {
        File dir = new File(getCacheDir(), "tiles");
        dir.mkdirs();
        File f = new File(dir, u.getPath().replaceAll("[^0-9]+", "_") + ".png");
        long maxAge = 30L * 24 * 3600 * 1000;
        try {
            if (f.exists() && System.currentTimeMillis() - f.lastModified() < maxAge) {
                return new WebResourceResponse("image/png", null, new FileInputStream(f));
            }
            HttpURLConnection c = (HttpURLConnection) java.net.URI.create(u.toString()).toURL().openConnection();
            c.setRequestProperty("User-Agent", UA);
            c.setConnectTimeout(8000);
            c.setReadTimeout(10000);
            if (c.getResponseCode() == 200) {
                File tmp = new File(dir, f.getName() + ".tmp");
                try (InputStream in = c.getInputStream(); OutputStream out = new FileOutputStream(tmp)) {
                    byte[] buf = new byte[16384];
                    int n;
                    while ((n = in.read(buf)) > 0) out.write(buf, 0, n);
                }
                tmp.renameTo(f);
                return new WebResourceResponse("image/png", null, new FileInputStream(f));
            }
        } catch (Exception ignored) {
        }
        try {
            if (f.exists()) return new WebResourceResponse("image/png", null, new FileInputStream(f));
        } catch (Exception ignored) {
        }
        return new WebResourceResponse("image/png", null, 404, "Not found", null, new java.io.ByteArrayInputStream(new byte[0]));
    }

    /* ---------- test build self-update ---------- */
    private boolean isTestBuild() { return !getPackageName().equals("hu.fogasnaplo.app"); }

    @SuppressWarnings("deprecation")
    private long ownVersion() {
        try {
            android.content.pm.PackageInfo pi = getPackageManager().getPackageInfo(getPackageName(), 0);
            return Build.VERSION.SDK_INT >= 28 ? pi.getLongVersionCode() : pi.versionCode;
        } catch (Exception e) { return 0; }
    }

    /** SHA-256 of this install's signing certificate (lowercase hex), as apksigner prints it; "" if unknown. */
    @SuppressWarnings("deprecation")
    private String ownCert() {
        try {
            android.content.pm.Signature[] sigs;
            if (Build.VERSION.SDK_INT >= 28) {
                android.content.pm.PackageInfo pi = getPackageManager().getPackageInfo(getPackageName(), android.content.pm.PackageManager.GET_SIGNING_CERTIFICATES);
                sigs = pi.signingInfo.getApkContentsSigners();
            } else {
                sigs = getPackageManager().getPackageInfo(getPackageName(), android.content.pm.PackageManager.GET_SIGNATURES).signatures;
            }
            byte[] h = java.security.MessageDigest.getInstance("SHA-256").digest(sigs[0].toByteArray());
            StringBuilder b = new StringBuilder();
            for (byte x : h) b.append(String.format("%02x", x));
            return b.toString();
        } catch (Exception e) { return ""; }
    }

    /** The new test build is signed with another key: Android will refuse it as an update, a reinstall is needed. */
    private void needsReinstall(JSONObject v) {
        resign = true;
        updateApk().delete();
        readyInfo = null;
        try { js("__fnUpdateState", new JSONObject().put("state", "resign").put("notes", v != null ? v.optString("notes") : "")); } catch (Exception ignored) {}
    }

    private static HttpURLConnection open(String url) throws Exception {
        HttpURLConnection c = (HttpURLConnection) java.net.URI.create(url).toURL().openConnection();
        c.setRequestProperty("User-Agent", UA);
        c.setConnectTimeout(10000);
        c.setReadTimeout(30000);
        c.setInstanceFollowRedirects(true); // github -> objects.githubusercontent (https to https)
        return c;
    }

    /* The test build updates itself: a newer CI build is downloaded in the background and installed when the app
       goes to the background (never mid-use). From Android 12 that is silent once this app is the installer of record;
       otherwise (first time, or older Android) the system asks once, when you come back to the app. */
    static MainActivity live;      // the resumed activity, so the installer's confirmation can be shown
    static Intent pendingConfirm;  // the system's "update this app?" screen, waiting for the app to be in front
    static boolean installing;
    private volatile JSONObject readyInfo; // version.json of the downloaded build
    private volatile boolean busy;
    private volatile boolean resign; // the published build has another signing key (see needsReinstall)
    private boolean awaitingResult;
    private long lastCheck;

    private File updateApk() {
        File dir = new File(getCacheDir(), "update");
        dir.mkdirs();
        return new File(dir, "Fogasnaplo-TESZT.apk");
    }

    @SuppressWarnings("deprecation")
    private long archiveVersion(File f) {
        if (!f.exists()) return -1;
        android.content.pm.PackageInfo pi = getPackageManager().getPackageArchiveInfo(f.getPath(), 0);
        if (pi == null || !getPackageName().equals(pi.packageName)) return -1;
        return Build.VERSION.SDK_INT >= 28 ? pi.getLongVersionCode() : pi.versionCode;
    }

    private SharedPreferences updPrefs() { return getSharedPreferences("update", MODE_PRIVATE); }

    /** Looks for a newer build and downloads it; true when one is ready to install. */
    private boolean fetchUpdate() throws Exception {
        HttpURLConnection c = open(UPDATE_BASE + "version.json");
        if (c.getResponseCode() != 200) return readyInfo != null;
        ByteArrayOutputStream bo = new ByteArrayOutputStream();
        try (InputStream in = c.getInputStream()) {
            byte[] buf = new byte[8192];
            int n;
            while ((n = in.read(buf)) > 0 && bo.size() < 65536) bo.write(buf, 0, n);
        }
        JSONObject v = new JSONObject(bo.toString("UTF-8"));
        long code = v.optLong("versionCode");
        File apk = updateApk();
        if (code <= ownVersion()) { apk.delete(); readyInfo = null; return false; }
        String cert = v.optString("cert").toLowerCase(java.util.Locale.ROOT), mine = ownCert();
        if (!cert.isEmpty() && !mine.isEmpty() && !cert.equals(mine)) { needsReinstall(v); return false; } // no 10 MB download that cannot install
        js("__fnUpdate", v);
        if (archiveVersion(apk) != code) {
            File tmp = new File(apk.getPath() + ".part");
            HttpURLConnection d = open(UPDATE_BASE + "Fogasnaplo-TESZT.apk");
            if (d.getResponseCode() != 200) throw new Exception("http " + d.getResponseCode());
            try (InputStream in = d.getInputStream(); OutputStream out = new FileOutputStream(tmp)) {
                byte[] buf = new byte[65536];
                int n;
                while ((n = in.read(buf)) > 0) out.write(buf, 0, n);
            }
            if (!tmp.renameTo(apk) || archiveVersion(apk) != code) { tmp.delete(); apk.delete(); throw new Exception("bad apk"); }
        }
        readyInfo = v;
        js("__fnUpdateState", new JSONObject().put("state", "downloaded"));
        return true;
    }

    private void checkUpdate() {
        if (!isTestBuild() || busy) return;
        busy = true;
        lastCheck = System.currentTimeMillis();
        new Thread(() -> {
            try { fetchUpdate(); } catch (Exception ignored) {} // offline: try again later
            finally { busy = false; }
        }).start();
    }

    /** "Frissítés most": install right away (downloads first if needed). */
    private void installUpdate() {
        if (!isTestBuild()) return;
        updPrefs().edit().remove("declined").apply();
        new Thread(() -> {
            try {
                if (readyInfo == null && !fetchUpdate()) { if (readyInfo == null && !resign) js("__fnUpdateState", err("Nincs újabb verzió.")); return; }
                commitInstall();
            } catch (Exception e) {
                js("__fnUpdateState", err("A letöltés nem sikerült. Próbáld újra wifin."));
            }
        }).start();
    }

    /** Hands the downloaded APK to the system installer; the result arrives in UpdateReceiver. */
    private synchronized void commitInstall() {
        if (installing || readyInfo == null) return;
        installing = true;
        try {
            js("__fnUpdateState", new JSONObject().put("state", "installing"));
            File apk = updateApk();
            android.content.pm.PackageInstaller pi = getPackageManager().getPackageInstaller();
            android.content.pm.PackageInstaller.SessionParams sp =
                    new android.content.pm.PackageInstaller.SessionParams(android.content.pm.PackageInstaller.SessionParams.MODE_FULL_INSTALL);
            sp.setAppPackageName(getPackageName());
            if (Build.VERSION.SDK_INT >= 31) sp.setRequireUserAction(android.content.pm.PackageInstaller.SessionParams.USER_ACTION_NOT_REQUIRED);
            int id = pi.createSession(sp);
            try (android.content.pm.PackageInstaller.Session s = pi.openSession(id)) {
                try (OutputStream out = s.openWrite("app.apk", 0, apk.length()); InputStream in = new FileInputStream(apk)) {
                    byte[] buf = new byte[65536];
                    int n;
                    while ((n = in.read(buf)) > 0) out.write(buf, 0, n);
                    s.fsync(out);
                }
                Intent cb = new Intent(this, UpdateReceiver.class).putExtra("versionCode", readyInfo.optLong("versionCode"));
                android.app.PendingIntent pend = android.app.PendingIntent.getBroadcast(this, id, cb,
                        android.app.PendingIntent.FLAG_UPDATE_CURRENT | (Build.VERSION.SDK_INT >= 31 ? android.app.PendingIntent.FLAG_MUTABLE : 0));
                s.commit(pend.getIntentSender());
            }
        } catch (Exception e) {
            installing = false;
            js("__fnUpdateState", err("A telepítés nem indult el."));
        }
    }

    void updateFailed(long versionCode, boolean declined, String msg) {
        if (msg != null && msg.contains("INSTALL_FAILED_UPDATE_INCOMPATIBLE")) { needsReinstall(readyInfo); return; }
        if (declined) updPrefs().edit().putLong("declined", versionCode).apply(); // no auto-install of this one; the button still works
        js("__fnUpdateState", err(declined ? "A frissítést elhalasztottad. A sávon bármikor elindíthatod." : "A frissítés nem sikerült" + (msg != null ? ": " + msg : ".")));
    }

    void showConfirm() {
        Intent c = pendingConfirm;
        if (c == null) return;
        pendingConfirm = null;
        try { startActivity(c); } catch (Exception e) { installing = false; }
    }

    @Override
    public void startActivityForResult(Intent intent, int requestCode, Bundle options) {
        awaitingResult = true; // camera, gallery, file pickers: going to the background then is not leaving the app
        super.startActivityForResult(intent, requestCode, options);
    }

    @Override
    protected void onResume() {
        super.onResume();
        live = this;
        if (!isTestBuild()) return;
        if (pendingConfirm != null) showConfirm();
        else if (lastCheck > 0 && System.currentTimeMillis() - lastCheck > 30 * 60 * 1000L) checkUpdate();
    }

    @Override
    protected void onPause() {
        super.onPause();
        if (live == this) live = null;
    }

    @Override
    protected void onStop() {
        super.onStop();
        // left the app (not just opened the camera or a picker): a good moment to update
        if (isTestBuild() && readyInfo != null && !awaitingResult && !isChangingConfigurations()
                && updPrefs().getLong("declined", -1) != readyInfo.optLong("versionCode")) {
            new Thread(this::commitInstall).start();
        }
    }

    /* ---------- theme: the page picks light/dark sage, the window follows ---------- */
    private boolean isNight() {
        return (getResources().getConfiguration().uiMode & Configuration.UI_MODE_NIGHT_MASK) == Configuration.UI_MODE_NIGHT_YES;
    }

    @Override
    public void onConfigurationChanged(Configuration c) {
        super.onConfigurationChanged(c); // uiMode is in configChanges: no restart when the phone switches dark mode
        JSONObject o = new JSONObject();
        try { o.put("night", isNight()); } catch (Exception ignored) {}
        js("__fnSysTheme", o);
    }

    @SuppressWarnings("deprecation")
    private void applyWindowTheme(boolean light) {
        root.setBackgroundColor(light ? 0xFFEDE7DE : 0xFF0D120F);
        if (Build.VERSION.SDK_INT >= 30) {
            int bars = WindowInsetsController.APPEARANCE_LIGHT_STATUS_BARS | WindowInsetsController.APPEARANCE_LIGHT_NAVIGATION_BARS;
            WindowInsetsController c = getWindow().getInsetsController();
            if (c != null) c.setSystemBarsAppearance(light ? bars : 0, bars);
        } else if (Build.VERSION.SDK_INT >= 26) {
            View d = getWindow().getDecorView();
            int f = d.getSystemUiVisibility(), m = View.SYSTEM_UI_FLAG_LIGHT_STATUS_BAR | View.SYSTEM_UI_FLAG_LIGHT_NAVIGATION_BAR;
            d.setSystemUiVisibility(light ? f | m : f & ~m);
        }
        if (Build.VERSION.SDK_INT < 35) { // before edge to edge the bars have their own colour
            getWindow().setStatusBarColor(light ? 0xFFF0EBE1 : 0xFF101612);
            getWindow().setNavigationBarColor(light ? 0xFFFDFBF7 : 0xFF18211B);
        }
    }

    @Override
    protected void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
        handleIntent(intent);
    }

    /* ---------- home-screen shortcuts: "+ Csuka" opens straight into a new catch ---------- */
    private void handleIntent(Intent i) {
        if (i != null && KapasWidget.ACTION_TRIP_START.equals(i.getAction())) {
            pendingTripStart = true;
            setIntent(new Intent(this, MainActivity.class));
            deliverQuick();
            return;
        }
        if (i != null && WidgetConfig.ACTION_SETTINGS.equals(i.getAction())) { // the widget's "edit" (long press → settings)
            pendingWidgetSettings = true;
            setIntent(new Intent(this, MainActivity.class));
            deliverQuick();
            return;
        }
        if (i != null && CommunityPoll.ACTION_OPEN.equals(i.getAction())) { // tapped a community notification
            pendingCommunity = true;
            setIntent(new Intent(this, MainActivity.class));
            deliverQuick();
            return;
        }
        if (i != null && ACTION_TRIP_END.equals(i.getAction())) {
            pendingTripEnd = true;
            setIntent(new Intent(this, MainActivity.class));
            deliverQuick();
            return;
        }
        if (i == null || !ACTION_QUICK.equals(i.getAction())) return;
        pendingQuick = i.getStringExtra("sp");
        pendingTrusted = quickKey(this).equals(i.getStringExtra("k"));
        setIntent(new Intent(this, MainActivity.class));
        deliverQuick();
    }

    private void deliverQuick() {
        if (pageReady && pendingTripEnd) { pendingTripEnd = false; js("__fnTripEnd", new JSONObject()); }
        if (pageReady && pendingTripStart) { pendingTripStart = false; js("__fnTripStart", new JSONObject()); }
        if (pageReady && pendingWidgetSettings) { pendingWidgetSettings = false; js("__fnWidgetSettings", new JSONObject()); }
        if (pageReady && pendingCommunity) { pendingCommunity = false; js("__fnCommunityNotes", new JSONObject()); }
        if (!pageReady || pendingQuick == null) return;
        JSONObject o = new JSONObject();
        try { o.put("sp", pendingQuick); o.put("trusted", pendingTrusted); } catch (Exception ignored) {}
        pendingQuick = null;
        js("__fnQuick", o);
    }

    /* ---------- fishing trip: an ongoing notification with a running clock, "+ fish" buttons and "Befejezés" ----------
       json: {start (ms), title, text, sp: [{id, name}] (max 2)}; "" removes it. The clock runs by itself (setUsesChronometer),
       so nothing has to update it every minute. The buttons open the app the same way as the home-screen shortcuts. */
    private void setTripNotification(String json) {
        android.app.NotificationManager nm = (android.app.NotificationManager) getSystemService(NOTIFICATION_SERVICE);
        if (nm == null) return;
        if (json == null || json.isEmpty()) { nm.cancel(TRIP_NOTIF); return; }
        try {
            JSONObject o = new JSONObject(json);
            if (Build.VERSION.SDK_INT >= 26 && nm.getNotificationChannel(TRIP_CHANNEL) == null) {
                android.app.NotificationChannel ch = new android.app.NotificationChannel(TRIP_CHANNEL, "Horgászat folyamatban", android.app.NotificationManager.IMPORTANCE_LOW);
                ch.setShowBadge(false);
                nm.createNotificationChannel(ch);
            }
            int flags = android.app.PendingIntent.FLAG_IMMUTABLE | android.app.PendingIntent.FLAG_UPDATE_CURRENT;
            android.app.Notification.Builder b = Build.VERSION.SDK_INT >= 26 ? new android.app.Notification.Builder(this, TRIP_CHANNEL) : new android.app.Notification.Builder(this);
            b.setSmallIcon(R.drawable.ic_stat_fish).setColor(0xFF2F4A3A)
                    .setContentTitle(o.optString("title")).setContentText(o.optString("text"))
                    .setWhen(o.optLong("start")).setShowWhen(true).setUsesChronometer(true)
                    .setOngoing(true).setOnlyAlertOnce(true).setCategory(android.app.Notification.CATEGORY_STATUS)
                    .setContentIntent(android.app.PendingIntent.getActivity(this, 40, new Intent(this, MainActivity.class), flags));
            JSONArray sp = o.optJSONArray("sp");
            for (int i = 0; sp != null && i < sp.length() && i < 2; i++) {
                JSONObject x = sp.getJSONObject(i);
                Intent in = new Intent(this, MainActivity.class).setAction(ACTION_QUICK).putExtra("sp", x.optString("id")).putExtra("k", quickKey(this))
                        .setData(Uri.parse("kapas://trip/" + x.optString("id"))); // distinct per fish, so the PendingIntents do not merge
                b.addAction(new android.app.Notification.Action.Builder(Icon.createWithResource(this, R.drawable.ic_shortcut_add),
                        "+ " + x.optString("name"), android.app.PendingIntent.getActivity(this, 41 + i, in, flags)).build());
            }
            Intent end = new Intent(this, MainActivity.class).setAction(ACTION_TRIP_END);
            b.addAction(new android.app.Notification.Action.Builder(Icon.createWithResource(this, R.drawable.ic_stat_fish),
                    "Befejezés", android.app.PendingIntent.getActivity(this, 45, end, flags)).build());
            nm.notify(TRIP_NOTIF, b.build());
        } catch (SecurityException ignored) { // notifications not allowed: the trip still runs in the app
        } catch (Exception ignored) {}
    }

    private boolean canNotify() {
        if (Build.VERSION.SDK_INT >= 33 && checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED) return false;
        android.app.NotificationManager nm = (android.app.NotificationManager) getSystemService(NOTIFICATION_SERVICE);
        return nm == null || nm.areNotificationsEnabled();
    }

    private void setShortcuts(String json) {
        if (Build.VERSION.SDK_INT < 25) return;
        try {
            ShortcutManager sm = getSystemService(ShortcutManager.class);
            JSONArray a = new JSONArray(json);
            List<ShortcutInfo> list = new ArrayList<>();
            for (int i = 0; i < a.length() && i < Math.min(4, sm.getMaxShortcutCountPerActivity()); i++) {
                JSONObject sp = a.getJSONObject(i);
                String id = sp.getString("id"), name = sp.getString("name");
                Intent in = new Intent(this, MainActivity.class).setAction(ACTION_QUICK).putExtra("sp", id).putExtra("k", quickKey(this));
                list.add(new ShortcutInfo.Builder(this, "sp-" + id).setShortLabel("+ " + name).setLongLabel("Új fogás: " + name)
                        .setIcon(Icon.createWithResource(this, R.drawable.ic_shortcut_add)).setIntent(in).build());
            }
            sm.setDynamicShortcuts(list);
        } catch (Exception ignored) {}
    }

    @Override
    public void onBackPressed() {
        handleBack();
    }

    /** The page closes its own sheets and pickers first; the app leaves the screen only when it has nothing left. Like the home button, and like
     *  Android 12+ does for every app: the page stays, so coming back right away finds it as it was instead of starting a second one. */
    private void handleBack() {
        if (webDead) { finish(); return; }
        web.evaluateJavascript("(window.__fnBack&&window.__fnBack())===true", v -> {
            if (!"true".equals(v) && !moveTaskToBack(true)) finish();
        });
    }

    /** Calls a function of the page. While there is none that has loaded, the calls wait for it, in order: the system may have stopped the app behind
     *  the camera, or closed this activity while a picture was being prepared. */
    private void js(String fn, JSONObject arg) {
        String code = "window." + fn + "&&window." + fn + "(" + arg.toString() + ")";
        main.post(() -> {
            if (shown != null && shown.pageReady) shown.web.evaluateJavascript(code, null);
            else if (!arg.has("done")) waiting.add(code); // how far a Drive run has got ("done": n) is of no use later
        });
    }

    private static JSONObject err(String msg) {
        JSONObject o = new JSONObject();
        try { o.put("error", msg); } catch (Exception ignored) {}
        return o;
    }

    /* ---------- location ---------- */
    private boolean locBusy = false;

    private void startLocation() {
        if (checkSelfPermission(Manifest.permission.ACCESS_FINE_LOCATION) != PackageManager.PERMISSION_GRANTED
                && checkSelfPermission(Manifest.permission.ACCESS_COARSE_LOCATION) != PackageManager.PERMISSION_GRANTED) {
            requestPermissions(new String[]{Manifest.permission.ACCESS_FINE_LOCATION, Manifest.permission.ACCESS_COARSE_LOCATION}, PERM_LOC);
            return;
        }
        if (locBusy) return;
        final LocationManager lm = (LocationManager) getSystemService(LOCATION_SERVICE);
        final PlacePick pick = new PlacePick();
        try {
            for (String p : lm.getProviders(true)) offer(pick, lm.getLastKnownLocation(p));
        } catch (SecurityException ignored) {
        }
        if (pick.enough(0)) {
            sendLocation(pick);
            return;
        }
        final long start = SystemClock.elapsedRealtime();
        final boolean[] done = {false};
        final LocationListener[] holder = new LocationListener[1];
        final Runnable finish = () -> {
            if (done[0]) return;
            done[0] = true;
            locBusy = false;
            try { lm.removeUpdates(holder[0]); } catch (Exception ignored) {}
            if (pick.any()) sendLocation(pick);
            else js("__fnLocation", err("Nem sikerült meghatározni a helyed. Szabad ég alatt jobban megy, vagy jelöld be kézzel."));
        };
        holder[0] = new LocationListener() {
            @Override public void onLocationChanged(Location l) {
                offer(pick, l);
                if (pick.enough(SystemClock.elapsedRealtime() - start)) finish.run();
            }
            @Override public void onStatusChanged(String p, int s, Bundle b) {}
            @Override public void onProviderEnabled(String p) {}
            @Override public void onProviderDisabled(String p) {}
        };
        boolean any = false;
        for (String p : new String[]{LocationManager.GPS_PROVIDER, LocationManager.NETWORK_PROVIDER}) {
            try {
                if (!lm.isProviderEnabled(p)) continue;
                lm.requestLocationUpdates(p, 0, 0, holder[0], Looper.getMainLooper());
                any = true;
            } catch (SecurityException ignored) { // only the approximate place is allowed: the other provider can still answer
            }
        }
        if (!any) {
            if (pick.any()) sendLocation(pick);
            else js("__fnLocation", err("Kapcsold be a helymeghatározást a telefonon, aztán próbáld újra."));
            return;
        }
        locBusy = true;
        main.postDelayed(() -> { if (pick.enough(PlacePick.SOON)) finish.run(); }, PlacePick.SOON);
        main.postDelayed(finish, PlacePick.LAST);
    }

    private static void offer(PlacePick pick, Location l) {
        if (l != null) pick.offer(l.getLatitude(), l.getLongitude(), l.hasAccuracy() ? l.getAccuracy() : 0, (SystemClock.elapsedRealtimeNanos() - l.getElapsedRealtimeNanos()) / 1000000);
    }

    private void sendLocation(PlacePick l) {
        JSONObject o = new JSONObject();
        try {
            o.put("lat", l.lat);
            o.put("lng", l.lng);
            o.put("acc", l.acc);
        } catch (Exception ignored) {}
        js("__fnLocation", o);
    }

    @Override
    public void onRequestPermissionsResult(int req, String[] perms, int[] res) {
        super.onRequestPermissionsResult(req, perms, res);
        if (req == PERM_NOTIF) {
            boolean ok = res.length > 0 && res[0] == PackageManager.PERMISSION_GRANTED;
            js("__fnNotify", ok ? new JSONObject() : err("Az értesítések tiltva vannak. A telefon Beállítások → Alkalmazások → Kapás részében engedélyezheted."));
        }
        if (req == PERM_NOTIF_TRIP) js("__fnTripNotify", new JSONObject());
        if (req == PERM_LOC) {
            boolean ok = false;
            for (int r : res) if (r == PackageManager.PERMISSION_GRANTED) ok = true;
            if (ok) startLocation();
            else js("__fnLocation", err("Helyhozzáférés nélkül a térképen kézzel jelölheted be a helyet."));
        }
    }

    /* ---------- photos ---------- */
    private static boolean picked; // this process has opened the camera or the gallery, or has had its answer

    private void startCamera() {
        Uri out = Uri.parse("content://" + getPackageName() + ".shot/shot.jpg"); // authority follows the package (test build)
        Intent i = new Intent(MediaStore.ACTION_IMAGE_CAPTURE);
        i.putExtra(MediaStore.EXTRA_OUTPUT, out);
        i.setClipData(ClipData.newRawUri("", out));
        i.addFlags(Intent.FLAG_GRANT_WRITE_URI_PERMISSION | Intent.FLAG_GRANT_READ_URI_PERMISSION);
        try {
            startActivityForResult(i, REQ_CAM);
        } catch (Exception e) {
            js("__fnPhoto", err("Nem találtam kamera alkalmazást. Válaszd a Galériából gombot."));
        }
    }

    private void startVideo() {
        Uri out = Uri.parse("content://" + getPackageName() + ".shot/clip.mp4");
        Intent i = new Intent(MediaStore.ACTION_VIDEO_CAPTURE);
        i.putExtra(MediaStore.EXTRA_OUTPUT, out);
        i.putExtra(MediaStore.EXTRA_DURATION_LIMIT, 30);
        i.putExtra(MediaStore.EXTRA_SIZE_LIMIT, 120L * 1024 * 1024);
        i.setClipData(ClipData.newRawUri("", out));
        i.addFlags(Intent.FLAG_GRANT_WRITE_URI_PERMISSION | Intent.FLAG_GRANT_READ_URI_PERMISSION);
        try {
            startActivityForResult(i, REQ_VID);
        } catch (Exception e) {
            js("__fnPhoto", err("Nem találtam videófelvevő alkalmazást. Válaszd a Galéria gombot."));
        }
    }

    private static final int PICK_MAX = 30; // pictures of one choice for "Régi fotókból": the page (BULK_MAX) has the same number
    private boolean onlyPhotos;

    private void startGallery() {
        Intent i = new Intent(Intent.ACTION_GET_CONTENT);
        i.setType(onlyPhotos ? "image/*" : "*/*");
        if (!onlyPhotos) i.putExtra(Intent.EXTRA_MIME_TYPES, new String[]{"image/*", "video/*"});
        i.putExtra(Intent.EXTRA_ALLOW_MULTIPLE, true);
        i.addCategory(Intent.CATEGORY_OPENABLE);
        try {
            startActivityForResult(Intent.createChooser(i, onlyPhotos ? "Fotók kiválasztása" : "Fotók, videók kiválasztása"), REQ_GAL);
        } catch (Exception e) {
            js("__fnPhoto", err("Nem sikerült megnyitni a galériát."));
        }
    }

    private interface StreamSource { InputStream open() throws Exception; }

    /** Photos and videos one after the other, in order; each arrives in the page through __fnPhoto. */
    private void processMedia(List<Uri> all) {
        final int left = onlyPhotos ? Math.max(0, all.size() - PICK_MAX) : 0;
        final List<Uri> uris = all.subList(0, all.size() - left);
        new Thread(() -> {
            for (int k = 0; k < uris.size(); k++) {
                Uri u = uris.get(k);
                String type = getContentResolver().getType(u);
                StreamSource src = () -> getContentResolver().openInputStream(u);
                boolean video = type != null && type.startsWith("video/");
                JSONObject r;
                try { r = video ? videoFrom(src) : photoFrom(src); }
                catch (TooBig t) { r = err("A videó túl nagy (legfeljebb 200 MB)."); }
                catch (Throwable t) { r = err(ZipLog.full(t) ? FULL : video ? "A videót nem sikerült betölteni." : "A fotót nem sikerült betölteni."); }
                try { r.put("more", k < uris.size() - 1); if (left > 0) r.put("left", left); if (!video) r.putOpt("taken", takenOf(src)); } catch (Exception ignored) {}
                js("__fnPhoto", r);
            }
        }).start();
    }

    private void processPhoto(StreamSource src) {
        new Thread(() -> {
            try { js("__fnPhoto", photoFrom(src)); }
            catch (Throwable t) { js("__fnPhoto", err(ZipLog.full(t) ? FULL : "A fotót nem sikerült betölteni.")); }
        }).start();
    }

    private void processVideo(StreamSource src) {
        new Thread(() -> {
            try { js("__fnPhoto", videoFrom(src)); }
            catch (TooBig t) { js("__fnPhoto", err("A videó túl nagy (legfeljebb 200 MB).")); }
            catch (Throwable t) { js("__fnPhoto", err(ZipLog.full(t) ? FULL : "A videót nem sikerült menteni.")); }
        }).start();
    }

    /** When a picture of the gallery was taken ("2024:06:12 05:14:33", local time), or null. The page offers it as the time of the catch. */
    private static String takenOf(StreamSource src) {
        try (InputStream in = src.open()) { return new ExifInterface(in).getAttribute(ExifInterface.TAG_DATETIME_ORIGINAL); }
        catch (Throwable t) { return null; }
    }

    private JSONObject photoFrom(StreamSource src) throws Exception {
        BitmapFactory.Options b = new BitmapFactory.Options();
        b.inJustDecodeBounds = true;
        try (InputStream in = src.open()) { BitmapFactory.decodeStream(in, null, b); }
        if (b.outWidth <= 0) throw new Exception("decode");
        int sample = 1;
        while (Math.max(b.outWidth, b.outHeight) / (sample * 2) >= 1600) sample *= 2;
        BitmapFactory.Options o = new BitmapFactory.Options();
        o.inSampleSize = sample;
        Bitmap bmp;
        try (InputStream in = src.open()) { bmp = BitmapFactory.decodeStream(in, null, o); }
        int rot = 0;
        try (InputStream in = src.open()) {
            int ori = new ExifInterface(in).getAttributeInt(ExifInterface.TAG_ORIENTATION, ExifInterface.ORIENTATION_NORMAL);
            if (ori == ExifInterface.ORIENTATION_ROTATE_90) rot = 90;
            else if (ori == ExifInterface.ORIENTATION_ROTATE_180) rot = 180;
            else if (ori == ExifInterface.ORIENTATION_ROTATE_270) rot = 270;
        } catch (Exception ignored) {}
        Bitmap full = fit(bmp, 1600, rot);
        if (full != bmp) bmp.recycle();
        File dir = new File(getFilesDir(), "photos");
        dir.mkdirs();
        File outF = new File(dir, UUID.randomUUID().toString() + ".jpg");
        ZipLog.room(dir);
        // on the disk before the page hears of it; a full storage is an error, not half a picture
        try (FileOutputStream os = new FileOutputStream(outF)) {
            if (!full.compress(Bitmap.CompressFormat.JPEG, 85, os)) throw new Exception("write");
            os.getFD().sync();
        } catch (Exception e) { outF.delete(); throw e; }
        JSONObject r = new JSONObject();
        r.put("src", Uri.fromFile(outF).toString());
        r.put("thumb", thumbOf(full, 240));
        full.recycle();
        return r;
    }

    private static class TooBig extends Exception {}

    /** Copies the clip into the photo folder (max 200 MB) and takes its first frame as the thumbnail. */
    private JSONObject videoFrom(StreamSource src) throws Exception {
        File dir = new File(getFilesDir(), "photos");
        dir.mkdirs();
        File outF = new File(dir, UUID.randomUUID().toString() + ".mp4");
        long total = 0, max = 200L * 1024 * 1024;
        try (InputStream in = src.open(); FileOutputStream os = new FileOutputStream(outF)) {
            byte[] buf = new byte[65536];
            int n;
            while ((n = in.read(buf)) > 0) {
                if (total >> 20 != total + n >> 20 || total == 0) ZipLog.room(dir); // at every megabyte
                total += n;
                if (total > max) throw new TooBig();
                os.write(buf, 0, n);
            }
            os.getFD().sync();
        } catch (Exception e) {
            outF.delete();
            throw e;
        }
        if (total == 0) { outF.delete(); throw new Exception("empty"); }
        long dur = 0;
        String thumb = null;
        android.media.MediaMetadataRetriever mr = new android.media.MediaMetadataRetriever();
        try {
            mr.setDataSource(outF.getPath());
            String d = mr.extractMetadata(android.media.MediaMetadataRetriever.METADATA_KEY_DURATION);
            if (d != null) dur = Long.parseLong(d);
            Bitmap fr = mr.getFrameAtTime(Math.min(500000L, dur * 500L), android.media.MediaMetadataRetriever.OPTION_CLOSEST_SYNC);
            if (fr != null) { thumb = thumbOf(fr, 360); fr.recycle(); }
        } catch (Exception ignored) {
        } finally {
            try { mr.release(); } catch (Exception ignored) {}
        }
        JSONObject r = new JSONObject();
        r.put("src", Uri.fromFile(outF).toString());
        if (thumb != null) r.put("thumb", thumb);
        r.put("video", true);
        r.put("dur", dur);
        return r;
    }

    /** A small jpeg of the picture, as a file:// uri (or a data url if the file cannot be written). */
    private String thumbOf(Bitmap src, int max) {
        Bitmap th = fit(src, max, 0);
        ByteArrayOutputStream bo = new ByteArrayOutputStream();
        th.compress(Bitmap.CompressFormat.JPEG, 72, bo);
        if (th != src) th.recycle();
        File thF = writeThumb(bo.toByteArray());
        return thF != null ? Uri.fromFile(thF).toString() : "data:image/jpeg;base64," + Base64.encodeToString(bo.toByteArray(), Base64.NO_WRAP);
    }

    /* ---------- thumbnails as files (localStorage holds only ~5 MB) ---------- */
    private File thumbDir() {
        File dir = new File(getFilesDir(), "thumbs");
        dir.mkdirs();
        return dir;
    }

    private File writeThumb(byte[] jpeg) {
        File f = new File(thumbDir(), UUID.randomUUID().toString() + ".jpg");
        try (FileOutputStream os = new FileOutputStream(f)) {
            os.write(jpeg);
            os.getFD().sync();
            return f;
        } catch (Exception e) {
            f.delete();
            return null;
        }
    }

    /** The file behind a file:// uri, only if it lives in one of our photo folders. */
    private File ownFile(String src) {
        try {
            File f = new File(Uri.parse(src).getPath()).getCanonicalFile();
            for (String d : new String[]{"photos", "thumbs"}) {
                if (f.getPath().startsWith(new File(getFilesDir(), d).getCanonicalPath() + File.separator)) return f;
            }
        } catch (Exception ignored) {}
        return null;
    }

    /* ---------- "Save as…" (REQ_SAVE: a .json, REQ_ZIP_OUT: the log with its photos) ----------
       The system may stop the app while the file picker is open, so the text to save waits in a file, not in memory: the picker has already made
       the empty document, and it must not stay empty without a word. */
    private File outbox(int req) { return new File(getCacheDir(), req == REQ_ZIP_OUT ? "mentes-zip.json" : "mentes.json"); }

    private void saveAs(int req, String json, String filename) {
        Intent i = new Intent(Intent.ACTION_CREATE_DOCUMENT);
        i.addCategory(Intent.CATEGORY_OPENABLE);
        i.setType(req == REQ_ZIP_OUT ? "application/zip" : "application/json");
        i.putExtra(Intent.EXTRA_TITLE, filename);
        try (FileOutputStream out = new FileOutputStream(outbox(req))) {
            out.write(json.getBytes(StandardCharsets.UTF_8));
            startActivityForResult(i, req);
        } catch (Exception e) {
            outbox(req).delete();
            Toast.makeText(this, "Nem sikerült megnyitni a fájlválasztót", Toast.LENGTH_LONG).show();
        }
    }

    private void writeSaved(boolean zip, File from, Uri to) {
        ZipLog.Written w = null;
        boolean begun = false, full = false;
        try {
            final String json;
            try (InputStream in = new FileInputStream(from)) { json = ZipLog.text(in, new byte[65536]); }
            if (json.isEmpty()) throw new Exception("empty");
            begun = true;
            try (OutputStream os = emptied(to)) {
                if (zip) w = ZipLog.write(os, json, getFilesDir());
                else { os.write(json.getBytes(StandardCharsets.UTF_8)); w = new ZipLog.Written(); }
            }
            if (zip && !whole(to, json, w)) w = null;
        } catch (Exception e) { w = null; full = ZipLog.full(e); }
        from.delete();
        final boolean ok = w != null;
        if (!ok && (begun || isEmpty(to))) dropDoc(to); // half a file must not look like a backup; an earlier one chosen again and not touched yet stays
        if (zip) js("__fnZipDone", ok ? done(null, w, false) : err(full ? "A mentés nem sikerült: a kiválasztott helyen nincs elég hely." : "A mentés nem sikerült. Próbáld újra, vagy válassz másik helyet."));
        else main.post(() -> Toast.makeText(this, ok ? "Mentés elkészült" : "A mentés nem sikerült", Toast.LENGTH_LONG).show());
    }

    private boolean isEmpty(Uri u) {
        try (InputStream in = getContentResolver().openInputStream(u)) { return in == null || in.read() < 0; } catch (Exception e) { return false; }
    }

    /** Opens a document for writing from scratch; with a plain "w" the end of a longer old file could stay behind the new text. */
    private OutputStream emptied(Uri u) throws Exception {
        try { return getContentResolver().openOutputStream(u, "wt"); }
        catch (Exception e) { return getContentResolver().openOutputStream(u, "w"); }
    }

    /** The folder of the earlier states of the log (LogStore). Not part of Google's backup, which has room for 25 MB. */
    private File past() { return new File(getNoBackupFilesDir(), "allapot"); }

    /** Deletes photos/thumbs nobody refers to any more, and map tiles not used for 60 days. */
    private void sweepFiles(Set<String> keep) {
        LogStore.sweep(getFilesDir(), past(), page, keep);
        long now = System.currentTimeMillis();
        File[] tiles = new File(getCacheDir(), "tiles").listFiles();
        if (tiles != null) for (File f : tiles) if (now - f.lastModified() > 60L * 24 * 3600 * 1000) f.delete();
    }

    /* ---------- photos in Android's Google-account backup ----------
       That backup holds at most 25 MB per app, and above that it saves nothing at all, so photos/ stays out of it.
       Instead files/bkphotos/ keeps smaller copies (1280 px, JPEG 72) of the newest photos, as many as fit next to the
       rest of the app's data under a safe budget. A new install gets them back into photos/ (same names, so the log's
       file:// uris work again). Videos are too big for this; they travel in the ZIP / folder backup only. */
    private static final long BACKUP_LIMIT = 22L * 1024 * 1024; // under Google's 25 MB, with room for the log to grow
    private static final Object bkLock = new Object();

    private static long sizeOf(File f) {
        if (f == null || !f.exists()) return 0;
        if (f.isFile()) return f.length();
        long n = 0;
        File[] fs = f.listFiles();
        if (fs != null) for (File x : fs) n += sizeOf(x);
        return n;
    }

    /** Everything the cloud backup takes besides the photo copies (the rules leave out cache, photos/ and the temp file). */
    private long backupBaseline() {
        long n = 0;
        File[] fs = getFilesDir().getParentFile().listFiles();
        if (fs != null) for (File f : fs) {
            String name = f.getName();
            if (name.equals("cache") || name.equals("code_cache") || name.equals("no_backup") || name.equals("files")) continue;
            n += sizeOf(f);
        }
        File[] in = getFilesDir().listFiles();
        if (in != null) for (File f : in) {
            String name = f.getName();
            if (name.equals("photos") || name.equals("bkphotos") || name.endsWith(".tmp")) continue;
            n += sizeOf(f);
        }
        return n;
    }

    /** srcs: the log's photo uris, newest first. Answers through __fnBkPhotos {n, total, bytes}. */
    private void syncBackupPhotos(List<String> srcs) {
        synchronized (bkLock) {
            File photos = new File(getFilesDir(), "photos"), bk = new File(getFilesDir(), "bkphotos");
            bk.mkdirs();
            long budget = BACKUP_LIMIT - backupBaseline(), used = 0;
            Set<String> keep = new HashSet<>();
            int n = 0, total = 0;
            boolean full = false;
            for (String u : srcs) {
                String name = Uri.parse(u).getLastPathSegment();
                if (name == null || !name.toLowerCase(java.util.Locale.ROOT).endsWith(".jpg")) continue;
                File src = new File(photos, name), copy = new File(bk, name);
                if (!src.exists() && !copy.exists()) continue;
                total++;
                if (full) continue;
                if (!copy.exists()) {
                    try {
                        BitmapFactory.Options o = new BitmapFactory.Options();
                        o.inSampleSize = 1;
                        BitmapFactory.Options b = new BitmapFactory.Options();
                        b.inJustDecodeBounds = true;
                        BitmapFactory.decodeFile(src.getPath(), b);
                        while (Math.max(b.outWidth, b.outHeight) / (o.inSampleSize * 2) >= 1280) o.inSampleSize *= 2;
                        Bitmap bmp = BitmapFactory.decodeFile(src.getPath(), o);
                        if (bmp == null) continue;
                        Bitmap small = fit(bmp, 1280, 0);
                        if (small != bmp) bmp.recycle();
                        File tmp = new File(bk, name + ".tmp");
                        try (OutputStream os = new FileOutputStream(tmp)) { small.compress(Bitmap.CompressFormat.JPEG, 72, os); }
                        small.recycle();
                        if (used + tmp.length() > budget) { tmp.delete(); full = true; continue; }
                        tmp.renameTo(copy);
                    } catch (Throwable e) { continue; } // out of memory on one picture: skip it, try the rest
                }
                if (used + copy.length() > budget) { full = true; continue; }
                used += copy.length();
                keep.add(name);
                n++;
            }
            File[] old = bk.listFiles();
            if (old != null) for (File f : old) if (!keep.contains(f.getName())) f.delete();
            try { js("__fnBkPhotos", new JSONObject().put("n", n).put("total", total).put("bytes", used)); } catch (Exception ignored) {}
        }
    }

    /** After a restore onto a new phone: the backed-up copies stand in for the missing full photos. */
    private void restoreBackupPhotos() {
        File[] fs = new File(getFilesDir(), "bkphotos").listFiles();
        if (fs == null) return;
        File photos = new File(getFilesDir(), "photos");
        photos.mkdirs();
        for (File f : fs) {
            File dst = new File(photos, f.getName());
            if (f.getName().endsWith(".tmp") || dst.exists()) continue;
            File half = new File(photos, f.getName() + ".tmp"); // the app may be stopped halfway: only a whole picture gets its name
            try (InputStream in = new FileInputStream(f); OutputStream out = new FileOutputStream(half)) {
                byte[] buf = new byte[65536];
                int k;
                while ((k = in.read(buf)) > 0) out.write(buf, 0, k);
            } catch (Exception e) { half.delete(); continue; }
            half.renameTo(dst);
        }
    }

    private static Bitmap fit(Bitmap src, int max, int rot) {
        float r = Math.min(1f, (float) max / Math.max(src.getWidth(), src.getHeight()));
        Matrix m = new Matrix();
        m.postScale(r, r);
        if (rot != 0) m.postRotate(rot);
        return Bitmap.createBitmap(src, 0, 0, src.getWidth(), src.getHeight(), m, true);
    }

    @Override
    protected void onActivityResult(int req, int res, Intent data) {
        super.onActivityResult(req, res, data);
        awaitingResult = false;
        if (req == REQ_CAM || req == REQ_VID || req == REQ_GAL) picked = true;
        if (req == REQ_OPEN) {
            if (fileCallback != null) {
                Uri u = (res == RESULT_OK && data != null) ? data.getData() : null;
                fileCallback.onReceiveValue(u != null ? new Uri[]{u} : null);
                fileCallback = null;
            }
        } else if (req == REQ_SAVE || req == REQ_ZIP_OUT) {
            final File f = outbox(req);
            final Uri u = res == RESULT_OK && data != null ? data.getData() : null;
            if (u == null) f.delete(); else new Thread(() -> writeSaved(req == REQ_ZIP_OUT, f, u)).start();
        } else if (req == REQ_CAM) {
            final File f = ShotProvider.shotFile(this);
            if (res == RESULT_OK && f.exists() && f.length() > 0) processPhoto(() -> new FileInputStream(f));
            else js("__fnPhoto", new JSONObject()); // none taken
        } else if (req == REQ_VID) {
            final File f = ShotProvider.clipFile(this);
            if (res == RESULT_OK && f.exists() && f.length() > 0) processVideo(() -> new FileInputStream(f));
            else if (res == RESULT_OK && data != null && data.getData() != null) { final Uri u = data.getData(); processVideo(() -> getContentResolver().openInputStream(u)); }
            else js("__fnPhoto", new JSONObject());
        } else if (req == REQ_GAL) {
            List<Uri> uris = new ArrayList<>();
            if (res == RESULT_OK && data != null) {
                ClipData cd = data.getClipData();
                if (cd != null) for (int k = 0; k < cd.getItemCount(); k++) { Uri u = cd.getItemAt(k).getUri(); if (u != null) uris.add(u); }
                else if (data.getData() != null) uris.add(data.getData());
            }
            if (!uris.isEmpty()) processMedia(uris); else js("__fnPhoto", new JSONObject());
        } else if (req == REQ_GAUTH) {
            if (res != RESULT_OK) { try { js("__fnDrive", new JSONObject().put("state", keepPrevAccount() ? "needsLogin" : "out")); } catch (Exception ignored) {} return; }
            try {
                signedIn(com.google.android.gms.auth.api.identity.Identity.getAuthorizationClient(this).getAuthorizationResultFromIntent(data).getAccessToken());
            } catch (Exception e) { driveFail(e); }
        } else if (req == REQ_TREE) {
            if (res == RESULT_OK && data != null && data.getData() != null) setBackupTree(data.getData());
            else js("__fnBackupFolder", err(""));
        } else if (req == REQ_ZIP_IN) {
            if (res == RESULT_OK && data != null && data.getData() != null) {
                final Uri u = data.getData();
                new Thread(() -> readZip(u)).start();
            }
        }
    }

    /* ---------- Google sign-in (Play services AuthorizationClient, scope drive.file) and the Drive backup ----------
       The sign-in is Google's own account picker and consent screen: the app never sees a password. Without an OAuth client
       for this package + signing key in the developer's Google Cloud project, Google answers DEVELOPER_ERROR (10). */
    private final Object driveLock = new Object();
    private volatile boolean driveBusy, driveAgain, driveVideosOnMobile, driveKeepBoth;
    private String lastToken;
    private static final Object driveRun = new Object(); // a sync and a restore never run at the same time, not even those of two activities
    private String prevEmail; // the account before "sign in again": a cancelled picker must not sign the user out

    private com.google.android.gms.auth.api.identity.AuthorizationRequest authRequest() {
        com.google.android.gms.auth.api.identity.AuthorizationRequest.Builder b = com.google.android.gms.auth.api.identity.AuthorizationRequest.builder()
                .setRequestedScopes(java.util.Collections.singletonList(new com.google.android.gms.common.api.Scope(DriveSync.SCOPE)));
        String email = prefs().getString("gEmail", null);
        if (email != null) b.setAccount(new android.accounts.Account(email, "com.google"));
        return b.build();
    }

    /** Silent token for background work; null when Google wants the user to sign in again. */
    private String silentToken(boolean refresh) throws Exception {
        if (refresh && lastToken != null) {
            try { com.google.android.gms.auth.GoogleAuthUtil.clearToken(this, lastToken); } catch (Exception ignored) {}
        }
        com.google.android.gms.auth.api.identity.AuthorizationResult r = com.google.android.gms.tasks.Tasks.await(
                com.google.android.gms.auth.api.identity.Identity.getAuthorizationClient(this).authorize(authRequest()), 30, java.util.concurrent.TimeUnit.SECONDS);
        if (r.hasResolution()) return null;
        lastToken = r.getAccessToken();
        return lastToken;
    }

    private final DriveSync drive = new DriveSync(new DriveSync.Host() {
        public android.content.Context ctx() { return MainActivity.this; }
        public void js(String fn, JSONObject arg) { MainActivity.this.js(fn, arg); }
        public String token(boolean refresh) throws Exception { return silentToken(refresh); }
        public String log() { return LogStore.read(getFilesDir()); }
    });

    /** A readable message for the page (Hungarian), from whatever went wrong. */
    private static String driveError(Throwable e) {
        Throwable t = e;
        while (t.getCause() != null && !(t instanceof com.google.android.gms.common.api.ApiException)) t = t.getCause();
        if (t instanceof com.google.android.gms.common.api.ApiException) {
            int c = ((com.google.android.gms.common.api.ApiException) t).getStatusCode();
            if (c == 10) return "A Google-bejelentkezés ehhez az apphoz még nincs beállítva (a fejlesztő Google Cloud-beállítása hiányzik).";
            if (c == 7) return "Nincs internet. Próbáld újra, ha lesz kapcsolat.";
            if (c == 16 || c == 12501) return "";
            return "A Google-bejelentkezés nem sikerült (" + c + ").";
        }
        if (t instanceof java.net.UnknownHostException || t instanceof java.net.SocketTimeoutException || t instanceof java.net.ConnectException)
            return "Nincs internet. Amint lesz, folytatom.";
        String m = String.valueOf(t.getMessage());
        if (m.contains("Drive 403") && m.contains("storageQuotaExceeded")) return "Megtelt a Google Drive-od, nem fér fel több fájl.";
        if (m.contains("Drive 403") && m.contains("accessNotConfigured")) return "A Google Drive API nincs bekapcsolva a fejlesztő Google Cloud-projektjében.";
        return "A Drive-mentés nem sikerült. Később újra megpróbálom.";
    }

    private void driveFail(Throwable e) {
        try {
            if (e instanceof DriveSync.NeedsLogin) { js("__fnDrive", new JSONObject().put("state", "needsLogin")); return; }
            js("__fnDrive", new JSONObject().put("state", "error").put("error", driveError(e)));
        } catch (Exception ignored) {}
    }

    private boolean playServicesOk() {
        int r = com.google.android.gms.common.GoogleApiAvailability.getInstance().isGooglePlayServicesAvailable(this);
        if (r == com.google.android.gms.common.ConnectionResult.SUCCESS) return true;
        try { js("__fnDrive", new JSONObject().put("state", "error").put("error", "Ezen a telefonon nincs (vagy elavult) a Google Play-szolgáltatás, ezért a Google-bejelentkezés nem működik. A mappás mentés igen.")); } catch (Exception ignored) {}
        return false;
    }

    /** "Bejelentkezés Google-fiókkal": the account picker and the consent screen, then who it is, then a first backup. */
    private void googleSignIn() {
        if (!playServicesOk()) return;
        prevEmail = prefs().getString("gEmail", null);
        prefs().edit().remove("gEmail").apply(); // let the user pick the account
        com.google.android.gms.auth.api.identity.Identity.getAuthorizationClient(this).authorize(authRequest())
                .addOnSuccessListener(r -> {
                    if (r.hasResolution()) {
                        try {
                            startIntentSenderForResult(r.getPendingIntent().getIntentSender(), REQ_GAUTH, null, 0, 0, 0);
                            awaitingResult = true;
                        } catch (Exception e) { keepPrevAccount(); driveFail(e); }
                    } else signedIn(r.getAccessToken());
                })
                .addOnFailureListener(e -> { keepPrevAccount(); driveFail(e); });
    }

    /** The picker was cancelled or failed: someone who was signed in stays signed in (and is asked again later). */
    private boolean keepPrevAccount() {
        if (prevEmail == null || prefs().getString("gEmail", null) != null) return false;
        prefs().edit().putString("gEmail", prevEmail).apply();
        prevEmail = null;
        return true;
    }

    private void signedIn(String token) {
        lastToken = token;
        new Thread(() -> {
            try {
                JSONObject u = drive.about(token);
                prefs().edit().putString("gEmail", u.optString("emailAddress")).putString("gName", u.optString("displayName")).apply();
                prevEmail = null;
                js("__fnDrive", new JSONObject().put("state", "in").put("email", u.optString("emailAddress")).put("name", u.optString("displayName")));
            } catch (Exception e) { keepPrevAccount(); driveFail(e); }
        }).start();
    }

    private void driveSync() {
        if (prefs().getString("gEmail", null) == null) return;
        synchronized (driveLock) { if (driveBusy) { driveAgain = true; return; } driveBusy = true; }
        new Thread(() -> {
            try {
                do {
                    driveAgain = false;
                    boolean both = driveKeepBoth;
                    driveKeepBoth = false;
                    try { synchronized (driveRun) { drive.sync(driveVideosOnMobile, both); } } catch (Exception e) { driveFail(e); break; }
                } while (driveAgain);
            } finally { synchronized (driveLock) { driveBusy = false; } }
        }).start();
    }

    /* ---------- backup with photos: zip of the log + photos/ + thumbs/ ---------- */
    private SharedPreferences prefs() { return getSharedPreferences("fogasnaplo", MODE_PRIVATE); }

    private void setBackupTree(Uri tree) {
        try {
            getContentResolver().takePersistableUriPermission(tree, Intent.FLAG_GRANT_READ_URI_PERMISSION | Intent.FLAG_GRANT_WRITE_URI_PERMISSION);
            String old = prefs().getString("backupTree", null);
            if (old != null && !old.equals(tree.toString())) releaseTree(Uri.parse(old));
            String name = treeName(tree);
            prefs().edit().putString("backupTree", tree.toString()).putString("backupName", name).apply();
            JSONObject o = new JSONObject();
            o.put("name", name);
            js("__fnBackupFolder", o);
        } catch (Exception e) {
            js("__fnBackupFolder", err("Ezt a mappát nem lehet használni. Válassz másikat."));
        }
    }

    private void releaseTree(Uri tree) {
        try {
            getContentResolver().releasePersistableUriPermission(tree, Intent.FLAG_GRANT_READ_URI_PERMISSION | Intent.FLAG_GRANT_WRITE_URI_PERMISSION);
        } catch (Exception ignored) {}
    }

    private String treeName(Uri tree) {
        Uri doc = DocumentsContract.buildDocumentUriUsingTree(tree, DocumentsContract.getTreeDocumentId(tree));
        try (Cursor c = getContentResolver().query(doc, new String[]{DocumentsContract.Document.COLUMN_DISPLAY_NAME}, null, null, null)) {
            if (c != null && c.moveToFirst()) return c.getString(0);
        } catch (Exception ignored) {}
        return "kiválasztott mappa";
    }

    private static final String FULL = "Nincs elég hely a telefonon. Szabadíts fel helyet, és próbáld újra.";

    /** Reads a finished backup back. A storage that cannot be read back yet (some cloud folders) counts as good. */
    private boolean whole(Uri u, String json, ZipLog.Written w) {
        InputStream in = null;
        try { in = getContentResolver().openInputStream(u); } catch (Exception ignored) {}
        return in == null || ZipLog.whole(in, json, w.entries);
    }

    private static JSONObject done(String name, ZipLog.Written w, boolean auto) {
        JSONObject o = new JSONObject();
        try {
            o.put("ok", true);
            if (name != null) o.put("name", name);
            o.put("photos", w.photos);
            if (w.missing > 0) o.put("missing", w.missing);
            o.put("auto", auto);
        } catch (Exception ignored) {}
        return o;
    }

    /** Backup into the chosen folder, one a day, only the newest few kept. The new file gets a working name first: the earlier one of the same
     *  day goes only when this one is whole (the app can be stopped, the storage can fill up halfway). */
    private void zipToFolder(String json, String name, boolean auto) {
        String t = prefs().getString("backupTree", null);
        if (t == null) { js("__fnZipDone", err("Nincs kiválasztva mentési mappa.")); return; }
        Uri tree = Uri.parse(t);
        ContentResolver cr = getContentResolver();
        Uri dir = DocumentsContract.buildDocumentUriUsingTree(tree, DocumentsContract.getTreeDocumentId(tree));
        final String half = name.substring(0, name.length() - 4) + HALF; // "fogasnaplo-2026-12-24-uj"
        Uri out = null;
        ZipLog.Written w;
        String why = "A mentési mappa nem érhető el. Válaszd ki újra a Mentés résznél.";
        try {
            out = DocumentsContract.createDocument(cr, dir, "application/zip", half + ".zip");
            if (out == null) throw new Exception("create");
            try (OutputStream os = cr.openOutputStream(out, "w")) { w = ZipLog.write(os, json, getFilesDir()); }
            if (!whole(out, json, w)) { why = "Az elkészült mentés hibásnak bizonyult, ezért töröltem. Próbáld újra, vagy válassz másik mappát."; throw new Exception("broken"); }
        } catch (Exception e) {
            if (out != null) dropDoc(out);
            JSONObject o = err(ZipLog.full(e) ? "A mentési mappában nincs elég hely. Szabadíts fel helyet, vagy válassz másik mappát." : why);
            try { o.put("auto", auto); } catch (Exception ignored) {}
            js("__fnZipDone", o);
            return;
        }
        try { // from here on the backup is safe; what follows is only tidying up
            final String mine = DocumentsContract.getDocumentId(out);
            for (String[] b : backupsIn(tree)) if ((b[1].equals(name) || b[1].startsWith(half)) && !b[0].equals(mine)) dropDoc(DocumentsContract.buildDocumentUriUsingTree(tree, b[0]));
            boolean named = false; // not every storage app can rename: then the working name stays, and such names are not leftovers there
            try { named = DocumentsContract.renameDocument(cr, out, name) != null; } catch (Exception ignored) {}
            int kept = 0;
            for (String[] b : backupsIn(tree)) if ((named && b[1].contains(HALF)) || ++kept > KEEP_BACKUPS) dropDoc(DocumentsContract.buildDocumentUriUsingTree(tree, b[0]));
        } catch (Exception ignored) {}
        js("__fnZipDone", done(name, w, auto));
    }

    private static final String HALF = "-uj"; // in the name of a backup being written: still ours for backupsIn

    private void dropDoc(Uri u) { try { DocumentsContract.deleteDocument(getContentResolver(), u); } catch (Exception ignored) {} }

    /** {documentId, name} of our backups in the folder, newest first (names carry the date). */
    private List<String[]> backupsIn(Uri tree) {
        List<String[]> out = new ArrayList<>();
        Uri kids = DocumentsContract.buildChildDocumentsUriUsingTree(tree, DocumentsContract.getTreeDocumentId(tree));
        try (Cursor c = getContentResolver().query(kids, new String[]{DocumentsContract.Document.COLUMN_DOCUMENT_ID, DocumentsContract.Document.COLUMN_DISPLAY_NAME}, null, null, null)) {
            while (c != null && c.moveToNext()) {
                String n = c.getString(1);
                if (n != null && n.startsWith("fogasnaplo-") && n.endsWith(".zip")) out.add(new String[]{c.getString(0), n});
            }
        }
        Collections.sort(out, (a, b) -> b[1].compareTo(a[1]));
        return out;
    }

    /** Zip backup: unpacks the photos (keeping their names). A plain .json backup works too. The page asks before merging. */
    private void readZip(Uri u) {
        boolean zip = false;
        try (java.io.BufferedInputStream in = new java.io.BufferedInputStream(getContentResolver().openInputStream(u))) {
            in.mark(8);
            zip = in.read() == 'P' && in.read() == 'K';
            in.reset();
            // a .json backup has no photo files to unpack
            JSONObject o = zip ? ZipLog.read(in, getFilesDir()) : new JSONObject().put("json", ZipLog.text(in, new byte[65536]));
            if (o.getString("json").isEmpty()) { js("__fnZipIn", err("Ez a fájl nem Kapás mentés.")); return; }
            o.put("photos", Uri.fromFile(new File(getFilesDir(), "photos")) + "/");
            o.put("thumbs", Uri.fromFile(new File(getFilesDir(), "thumbs")) + "/");
            js("__fnZipIn", o);
        } catch (Exception ex) {
            js("__fnZipIn", err(ZipLog.full(ex) ? "Nincs elég hely a telefonon a mentés fotóihoz. Szabadíts fel helyet, és próbáld újra. A naplód nem változott."
                : zip ? "Ez a mentésfájl sérült vagy hiányos, nem tudom betölteni. A naplód nem változott." : "Nem tudom megnyitni ezt a fájlt. A naplód nem változott."));
        }
    }

    private class Bridge {
        @JavascriptInterface
        public void saveBackup(String json, String filename) { runOnUiThread(() -> saveAs(REQ_SAVE, json, filename)); }

        /** Test build only: asks GitHub for a newer test version; answers through __fnUpdate if there is one. */
        @JavascriptInterface
        public void checkUpdate() { MainActivity.this.checkUpdate(); }

        @JavascriptInterface
        public void installUpdate() { MainActivity.this.installUpdate(); }

        @JavascriptInterface
        public boolean isTestBuild() { return MainActivity.this.isTestBuild(); }

        /** This phone: the same until the app is reinstalled, and never carried over to another phone by a backup. */
        @JavascriptInterface
        public String deviceId() { return drive.deviceId(); }

        /** "1.6 (12)" style version of this install, for the settings page. */
        @JavascriptInterface
        public String appVersion() {
            try {
                android.content.pm.PackageInfo pi = getPackageManager().getPackageInfo(getPackageName(), 0);
                return pi.versionName + " (" + ownVersion() + ")";
            } catch (Exception e) {
                return "–";
            }
        }

        /** Opens the mail app with a prepared message; without a mail app the text goes to the clipboard. */
        @JavascriptInterface
        public void sendFeedback(String to, String subject, String body) {
            runOnUiThread(() -> {
                String addr = to == null ? "" : to.trim();
                Intent i = new Intent(Intent.ACTION_SENDTO, Uri.parse("mailto:" + addr));
                i.putExtra(Intent.EXTRA_SUBJECT, subject);
                i.putExtra(Intent.EXTRA_TEXT, body);
                if (!addr.isEmpty()) i.putExtra(Intent.EXTRA_EMAIL, new String[]{addr});
                if (i.resolveActivity(getPackageManager()) != null) {
                    try { startActivity(Intent.createChooser(i, "Visszajelzés küldése")); return; } catch (Exception ignored) {}
                }
                android.content.ClipboardManager cm = (android.content.ClipboardManager) getSystemService(CLIPBOARD_SERVICE);
                if (cm != null) cm.setPrimaryClip(android.content.ClipData.newPlainText("Kapás visszajelzés", body));
                Toast.makeText(MainActivity.this, "Nincs levelező alkalmazás: a diagnosztikát a vágólapra másoltam.", Toast.LENGTH_LONG).show();
            });
        }

        /** True when the phone is in dark mode (the page's "automatic" theme follows it). */
        @JavascriptInterface
        public boolean isNight() {
            return MainActivity.this.isNight();
        }

        @JavascriptInterface
        public void setTheme(boolean light) {
            runOnUiThread(() -> applyWindowTheme(light));
        }

        /** The season's palette for the window background and, before edge to edge (Android 15), the system bars. "#rrggbb" values. */
        @JavascriptInterface
        public void setWindowColors(String bg, String top, String nav) {
            runOnUiThread(() -> {
                try {
                    root.setBackgroundColor(android.graphics.Color.parseColor(bg.trim()));
                    if (Build.VERSION.SDK_INT < 35) {
                        getWindow().setStatusBarColor(android.graphics.Color.parseColor(top.trim()));
                        getWindow().setNavigationBarColor(android.graphics.Color.parseColor(nav.trim()));
                    }
                } catch (Exception ignored) {} // a colour the page could not resolve: keep the theme's own
            });
        }

        /** Opens the official e-napló app (HORGÁSZ, MOHOSZ); not installed: its page in the store. Only opens it: nothing about the catch goes along. */
        @JavascriptInterface
        public void openOfficialLog() {
            runOnUiThread(() -> {
                String app = "hu.mohosz.horgaszapp";
                Intent[] ways = {getPackageManager().getLaunchIntentForPackage(app), new Intent(Intent.ACTION_VIEW, Uri.parse("market://details?id=" + app)),
                    new Intent(Intent.ACTION_VIEW, Uri.parse("https://play.google.com/store/apps/details?id=" + app))};
                for (Intent i : ways) if (i != null) try { startActivity(i); return; } catch (Exception ignored) {}
                Toast.makeText(MainActivity.this, "Nem tudtam megnyitni. Keresd a HORGÁSZ appot a telefonodon vagy a Play Áruházban.", Toast.LENGTH_LONG).show();
            });
        }

        /** Puts text on the clipboard (the official catch-log summary); true when it worked. */
        @JavascriptInterface
        public boolean copyText(String label, String text) {
            try {
                android.content.ClipboardManager cm = (android.content.ClipboardManager) getSystemService(CLIPBOARD_SERVICE);
                if (cm == null) return false;
                cm.setPrimaryClip(android.content.ClipData.newPlainText(label, text));
                return true;
            } catch (Exception e) { return false; }
        }

        /** A short vibration in the phone's own style (no permission; follows the system's touch-feedback setting).
            kind: tap | confirm | reject | success (two quick confirms). */
        @JavascriptInterface
        public void haptic(String kind) {
            runOnUiThread(() -> {
                View v = root != null ? root : web;
                if (v == null) return;
                int confirm = Build.VERSION.SDK_INT >= 30 ? android.view.HapticFeedbackConstants.CONFIRM : android.view.HapticFeedbackConstants.VIRTUAL_KEY;
                int reject = Build.VERSION.SDK_INT >= 30 ? android.view.HapticFeedbackConstants.REJECT : android.view.HapticFeedbackConstants.LONG_PRESS;
                if ("tap".equals(kind)) v.performHapticFeedback(android.view.HapticFeedbackConstants.KEYBOARD_TAP);
                else if ("reject".equals(kind)) v.performHapticFeedback(reject);
                else if ("success".equals(kind)) { v.performHapticFeedback(confirm); v.postDelayed(() -> v.performHapticFeedback(confirm), 140); }
                else v.performHapticFeedback(confirm);
            });
        }

        /** The home-screen widget's data (see KapasWidget); redraws every widget. */
        @JavascriptInterface
        public void setWidget(String json) { KapasWidget.push(MainActivity.this, json == null ? "{}" : json); }

        /** The optional always-on card in the notification shade (PinnedCard). */
        @JavascriptInterface
        public void setPinned(boolean on) { PinnedCard.set(MainActivity.this, on); }
        @JavascriptInterface
        public void setCommunityPoll(String json) { CommunityPoll.set(MainActivity.this, json); }
        @JavascriptInterface
        public String communitySession() { return CommunityPoll.session(MainActivity.this); }

        /** The fishing trip's ongoing notification ("" removes it). */
        @JavascriptInterface
        public void setTripNotification(String json) { runOnUiThread(() -> MainActivity.this.setTripNotification(json)); }

        /** True when the app may show notifications (permission + not switched off). */
        @JavascriptInterface
        public boolean canNotify() { return MainActivity.this.canNotify(); }

        /** Asks for the notification permission without turning the closed-season reminders on (Android 13+). */
        @JavascriptInterface
        public void askNotifyPermission() {
            runOnUiThread(() -> {
                if (Build.VERSION.SDK_INT >= 33 && checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED)
                    requestPermissions(new String[]{Manifest.permission.POST_NOTIFICATIONS}, PERM_NOTIF_TRIP);
            });
        }

        /** Asks for the notification permission where needed (Android 13+); answers through __fnNotify. */
        @JavascriptInterface
        public void enableNotifications() {
            runOnUiThread(() -> {
                if (Build.VERSION.SDK_INT >= 33 && checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED) {
                    requestPermissions(new String[]{Manifest.permission.POST_NOTIFICATIONS}, PERM_NOTIF);
                } else js("__fnNotify", new JSONObject());
            });
        }

        /** [{at, title, text}] — every upcoming reminder; "[]" turns them off. */
        @JavascriptInterface
        public void setReminders(String json) {
            ReminderReceiver.save(MainActivity.this, json);
        }

        /** [{id, name}] of the most used species, for the launcher's long-press menu. */
        @JavascriptInterface
        public void setShortcuts(String json) {
            MainActivity.this.setShortcuts(json);
        }

        /** Manual zip backup: the user picks where to save it. */
        @JavascriptInterface
        public void saveZip(String json, String filename) {
            runOnUiThread(() -> saveAs(REQ_ZIP_OUT, json, filename));
        }

        /** Automatic backup into the chosen folder (background thread). */
        @JavascriptInterface
        public void zipToFolder(String json, String filename, boolean auto) {
            new Thread(() -> MainActivity.this.zipToFolder(json, filename, auto)).start();
        }

        @JavascriptInterface
        public void pickBackupFolder() {
            runOnUiThread(() -> {
                Intent i = new Intent(Intent.ACTION_OPEN_DOCUMENT_TREE);
                i.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION | Intent.FLAG_GRANT_WRITE_URI_PERMISSION
                        | Intent.FLAG_GRANT_PERSISTABLE_URI_PERMISSION | Intent.FLAG_GRANT_PREFIX_URI_PERMISSION);
                try {
                    startActivityForResult(i, REQ_TREE);
                } catch (Exception e) {
                    js("__fnBackupFolder", err("Ezen a telefonon nem lehet mappát választani."));
                }
            });
        }

        /** Display name of the backup folder, or "" when none is set. */
        @JavascriptInterface
        public String backupFolder() {
            return prefs().getString("backupTree", null) == null ? "" : prefs().getString("backupName", "mappa");
        }

        @JavascriptInterface
        public void clearBackupFolder() {
            String t = prefs().getString("backupTree", null);
            if (t != null) releaseTree(Uri.parse(t));
            prefs().edit().remove("backupTree").remove("backupName").apply();
        }

        @JavascriptInterface
        public void restoreZip() {
            runOnUiThread(() -> {
                Intent i = new Intent(Intent.ACTION_OPEN_DOCUMENT);
                i.addCategory(Intent.CATEGORY_OPENABLE);
                i.setType("*/*"); // the zip or the .json backup: the file's first bytes decide
                try {
                    startActivityForResult(i, REQ_ZIP_IN);
                } catch (Exception e) {
                    js("__fnZipIn", err("Nem sikerült megnyitni a fájlválasztót."));
                }
            });
        }

        @JavascriptInterface
        public void getLocation() {
            runOnUiThread(MainActivity.this::startLocation);
        }

        @JavascriptInterface
        public void pickPhoto(String source) {
            runOnUiThread(() -> {
                picked = true;
                ShotProvider.shotFile(MainActivity.this).delete(); // what is there from now on belongs to this one
                ShotProvider.clipFile(MainActivity.this).delete();
                if ("camera".equals(source)) startCamera();
                else if ("video".equals(source)) startVideo();
                else { onlyPhotos = "photos".equals(source); startGallery(); }
            });
        }

        /** A page that is still waiting for a picture asks at its start: when the app was stopped while the picture was being prepared, no answer of the
         *  camera comes any more, but the file it left is still there. */
        @JavascriptInterface
        public void latePhoto() {
            main.post(() -> {
                if (picked) return; // it comes by itself
                picked = true;
                File shot = ShotProvider.shotFile(MainActivity.this), clip = ShotProvider.clipFile(MainActivity.this);
                if (shot.length() > 0) processPhoto(() -> new FileInputStream(shot));
                else if (clip.length() > 0) processVideo(() -> new FileInputStream(clip));
                else js("__fnPhoto", new JSONObject());
            });
        }

        @JavascriptInterface
        public void deletePhoto(String src) {
            File f = ownFile(src);
            if (f != null) new Thread(() -> LogStore.drop(past(), f)).start(); // reads the earlier states: not on the page's thread
        }

        /** data:image/jpeg;base64,... -> file:// uri of a saved thumbnail, or "" on failure. */
        @JavascriptInterface
        public String saveThumb(String dataUrl) {
            try {
                int comma = dataUrl.indexOf(',');
                if (!dataUrl.startsWith("data:image/") || comma < 0) return "";
                File f = writeThumb(Base64.decode(dataUrl.substring(comma + 1), Base64.DEFAULT));
                return f != null ? Uri.fromFile(f).toString() : "";
            } catch (Exception e) {
                return "";
            }
        }

        /** file:// uri of a thumbnail -> data url, so a backup file carries the picture. "" if missing. */
        @JavascriptInterface
        public String readThumb(String src) {
            File f = ownFile(src);
            if (f == null || !f.isFile() || f.length() > 512 * 1024) return "";
            try (InputStream in = new FileInputStream(f)) {
                byte[] b = new byte[(int) f.length()];
                int off = 0, n;
                while (off < b.length && (n = in.read(b, off, b.length - off)) > 0) off += n;
                return "data:image/jpeg;base64," + Base64.encodeToString(b, 0, off, Base64.NO_WRAP);
            } catch (Exception e) {
                return "";
            }
        }

        /** file:// uri of a full photo -> data url, for drawing the share card. "" if missing or too big. */
        @JavascriptInterface
        public String readPhoto(String src) {
            File f = ownFile(src);
            if (f == null || !f.isFile() || !f.getName().endsWith(".jpg") || f.length() > 10 * 1024 * 1024) return "";
            try (InputStream in = new FileInputStream(f)) {
                byte[] b = new byte[(int) f.length()];
                int off = 0, n;
                while (off < b.length && (n = in.read(b, off, b.length - off)) > 0) off += n;
                return "data:image/jpeg;base64," + Base64.encodeToString(b, 0, off, Base64.NO_WRAP);
            } catch (Exception e) {
                return "";
            }
        }

        /** The catch card (a jpeg data url) to the share sheet. */
        @JavascriptInterface
        public void shareImage(String dataUrl, String text) {
            int comma = dataUrl.indexOf(',');
            if (!dataUrl.startsWith("data:image/jpeg") || comma < 0) return;
            File f = ShotProvider.shareFile(MainActivity.this);
            try (OutputStream os = new FileOutputStream(f)) {
                os.write(Base64.decode(dataUrl.substring(comma + 1), Base64.DEFAULT));
            } catch (Exception e) {
                runOnUiThread(() -> Toast.makeText(MainActivity.this, "A kártyát nem sikerült menteni", Toast.LENGTH_SHORT).show());
                return;
            }
            Uri u = Uri.parse("content://" + getPackageName() + ".shot/share.jpg");
            Intent i = new Intent(Intent.ACTION_SEND).setType("image/jpeg").putExtra(Intent.EXTRA_STREAM, u).putExtra(Intent.EXTRA_TEXT, text);
            i.setClipData(ClipData.newRawUri("", u));
            i.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
            runOnUiThread(() -> {
                try { startActivity(Intent.createChooser(i, "Fogás megosztása")); }
                catch (Exception e) { Toast.makeText(MainActivity.this, "Nincs alkalmazás a megosztáshoz", Toast.LENGTH_SHORT).show(); }
            });
        }

        /** Saves the log into the app's own file (LogStore); true once it is on the disk. False from any page but the newest. */
        @JavascriptInterface
        public boolean writeLog(String json) { return LogStore.write(getFilesDir(), past(), page, json); }

        /** The log from that file, or "" when there is none. If every copy is damaged, the longest one as it is: the page reads what it can from it. */
        @JavascriptInterface
        public String readLog() { return LogStore.readAny(getFilesDir()); }

        /** Looks for catches and lures the earlier states of the log have and the log does not (LogStore.lost). Answers through __fnLost; {} on failure. */
        @JavascriptInterface
        public void findLost() {
            new Thread(() -> {
                JSONObject r = new JSONObject();
                try { r = new JSONObject(LogStore.lost(getFilesDir(), past())); } catch (Exception | OutOfMemoryError ignored) {}
                js("__fnLost", r);
            }).start();
        }

        /** Deletes the earlier states: what is not in the log now cannot be brought back any more. */
        @JavascriptInterface
        public void forgetLost() { LogStore.forget(past(), page); }

        /** Keeps a log text the page could not (fully) read, untouched. */
        @JavascriptInterface
        public boolean keepBrokenLog(String raw) { return LogStore.keepBroken(past(), raw); }

        /** The newest text set aside, into a file the user picks. */
        @JavascriptInterface
        public void saveBrokenLog(String filename) {
            final String text = LogStore.broken(past());
            if (!text.isEmpty()) runOnUiThread(() -> saveAs(REQ_SAVE, text, filename));
        }

        /** The editor left open ("" when it is closed): it comes back if the app gets stopped while out of sight. Not part of any backup. */
        @JavascriptInterface
        public void keepOpen(String json) { LogStore.keepOpen(getNoBackupFilesDir(), page, json); }

        @JavascriptInterface
        public String readOpen() { return LogStore.open(getNoBackupFilesDir()); }

        /** Google account of the Drive backup: {email, name, synced} or {} when signed out. */
        @JavascriptInterface
        public String googleAccount() {
            JSONObject o = new JSONObject();
            try {
                String e = prefs().getString("gEmail", null);
                if (e != null) o.put("email", e).put("name", prefs().getString("gName", "")).put("synced", prefs().getLong("driveSynced", 0));
            } catch (Exception ignored) {}
            return o.toString();
        }

        /** Free room on the phone, in MB. */
        @JavascriptInterface
        public int freeMb() { return (int) Math.min(Integer.MAX_VALUE, getFilesDir().getUsableSpace() >> 20); }

        /** The crash notes since the last start (and forgets them), one per line; "" when none. */
        @JavascriptInterface
        public String takeCrashes() {
            File f = new File(getNoBackupFilesDir(), "crash.txt");
            if (!f.exists()) return "";
            try (InputStream in = new FileInputStream(f)) {
                ByteArrayOutputStream bo = new ByteArrayOutputStream();
                byte[] b = new byte[8192]; int k; while ((k = in.read(b)) > 0) bo.write(b, 0, k);
                return new String(bo.toByteArray(), StandardCharsets.UTF_8);
            } catch (Exception e) { return ""; } finally { f.delete(); }
        }

        @JavascriptInterface
        public void googleSignIn() { runOnUiThread(MainActivity.this::googleSignIn); }

        /** Backs up what is new (videos only on Wi-Fi unless videosOnMobile). Answers through __fnDrive. */
        @JavascriptInterface
        public void driveSync(boolean videosOnMobile) { driveVideosOnMobile = videosOnMobile; MainActivity.this.driveSync(); }

        /** The user chose to back up this phone's log although Drive's is damaged or fuller: that one stays there, renamed. */
        @JavascriptInterface
        public void driveKeepBoth(boolean videosOnMobile) { driveKeepBoth = true; driveSync(videosOnMobile); }

        /** The page merged (and saved) the logs of the last restore; false: not all of it is in the saved log, nothing changes. */
        @JavascriptInterface
        public boolean driveMerged(String json) { return drive.merged(json); }

        /** Downloads the Drive backup and hands it to the page's merge (__fnZipIn), like a ZIP restore. */
        @JavascriptInterface
        public void driveRestore() {
            new Thread(() -> { try { synchronized (driveRun) { drive.restore(); } } catch (Exception e) { driveFail(e); } }).start();
        }

        @JavascriptInterface
        public void googleSignOut() {
            new Thread(() -> {
                String t = null;
                try { t = silentToken(false); } catch (Exception ignored) {}
                drive.signOut(t);
                lastToken = null;
                try { js("__fnDrive", new JSONObject().put("state", "out")); } catch (Exception ignored) {}
            }).start();
        }

        /** srcsJson: the log's photo uris, newest first; small copies of as many as fit go into the Google backup. */
        @JavascriptInterface
        public void syncBackupPhotos(String srcsJson) {
            final List<String> list = new ArrayList<>();
            try {
                JSONArray a = new JSONArray(srcsJson);
                for (int i = 0; i < a.length(); i++) list.add(a.getString(i));
            } catch (Exception e) { return; }
            new Thread(() -> MainActivity.this.syncBackupPhotos(list)).start();
        }

        /** keepJson: array of every photo/thumb uri still in the log. */
        @JavascriptInterface
        public void cleanup(String keepJson) {
            final Set<String> keep = new HashSet<>();
            try {
                JSONArray a = new JSONArray(keepJson);
                for (int i = 0; i < a.length(); i++) {
                    String p = Uri.parse(a.getString(i)).getLastPathSegment();
                    if (p != null) keep.add(p);
                }
            } catch (Exception e) {
                return;
            }
            new Thread(() -> sweepFiles(keep)).start();
        }
    }
}
