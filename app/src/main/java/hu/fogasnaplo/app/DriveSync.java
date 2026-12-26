package hu.fogasnaplo.app;

import android.content.Context;
import android.content.SharedPreferences;
import android.net.ConnectivityManager;
import android.net.Uri;

import org.json.JSONArray;
import org.json.JSONObject;

import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URLEncoder;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.HashSet;
import java.util.LinkedHashMap;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.UUID;

/**
 * The Google Drive backup: the log and every photo, video and thumbnail, each file once, full size, in a "Kapás mentés"
 * folder of the user's own Drive. Scope drive.file: the app sees only the files it created there, nothing else.
 *
 * Safety rules, so a backup never destroys a backup:
 *  - the log on Drive is never overwritten in place: every backup is a new file, checked (size + MD5) after the upload, and
 *    only then does the one before it go to the trash. An interrupted upload leaves the old backup as it was;
 *  - only logs whose content is already in this phone's log are replaced ("known": this phone wrote or merged them). Any other
 *    log stops the backup until the page has merged it, whatever its date or number of catches. Two phones saving at the same
 *    moment leave two logs side by side, and both get merged;
 *  - an empty log, or one that suddenly lost most of its catches, never replaces the backup on its own;
 *  - a photo on Drive is never replaced by a smaller one of the same name (a phone restored by Google has small copies);
 *  - only files this phone's own last backup used and its log no longer does go to Drive's trash (30 days to undo);
 *  - videos wait for Wi-Fi unless the user allows mobile data.
 * Everything here runs on a background thread; results go to the page through Host.js.
 */
final class DriveSync {
    static final String SCOPE = "https://www.googleapis.com/auth/drive.file";
    private static final String API = "https://www.googleapis.com/drive/v3/";
    private static final String UPLOAD = "https://www.googleapis.com/upload/drive/v3/files";
    private static final String FOLDER = "Kapás mentés", LOG = "fogasnaplo.json", THUMB = "thumb-";

    interface Host {
        Context ctx();
        void js(String fn, JSONObject arg);
        /** A fresh access token (silently, no screen); null when the user must sign in again. */
        String token(boolean refresh) throws Exception;
        /** The mirrored log (files/naplo.json), or "". */
        String log();
    }

    static class NeedsLogin extends Exception {}

    private final Host host;
    private String token;

    DriveSync(Host host) { this.host = host; }

    private SharedPreferences prefs() { return host.ctx().getSharedPreferences("fogasnaplo", Context.MODE_PRIVATE); }
    private File dir(String d) { File f = new File(host.ctx().getFilesDir(), d); f.mkdirs(); return f; }

    /* ---------- HTTP with the bearer token (one silent refresh on 401) ---------- */
    private HttpURLConnection open(String method, String url) throws Exception {
        HttpURLConnection c = (HttpURLConnection) java.net.URI.create(url).toURL().openConnection();
        try {
            c.setRequestMethod(method); // Android's HttpURLConnection takes PATCH
        } catch (java.net.ProtocolException e) {
            c.setRequestMethod("POST"); // elsewhere: Google APIs honour the override header
            c.setRequestProperty("X-HTTP-Method-Override", method);
        }
        c.setRequestProperty("Authorization", "Bearer " + token);
        c.setConnectTimeout(15000);
        c.setReadTimeout(60000);
        return c;
    }

    private static String body(HttpURLConnection c) throws Exception {
        int code = c.getResponseCode();
        InputStream in = code >= 400 ? c.getErrorStream() : c.getInputStream();
        if (in == null) return "";
        ByteArrayOutputStream bo = new ByteArrayOutputStream();
        try (InputStream i = in) { byte[] b = new byte[16384]; int n; while ((n = i.read(b)) > 0) bo.write(b, 0, n); }
        return new String(bo.toByteArray(), StandardCharsets.UTF_8);
    }

    /** JSON call; retries once with a new token after a 401. */
    private JSONObject call(String method, String url, JSONObject json) throws Exception {
        for (int attempt = 0; ; attempt++) {
            HttpURLConnection c = open(method, url);
            if (json != null) {
                byte[] b = json.toString().getBytes(StandardCharsets.UTF_8);
                c.setDoOutput(true);
                c.setRequestProperty("Content-Type", "application/json; charset=UTF-8");
                c.setFixedLengthStreamingMode(b.length);
                try (OutputStream o = c.getOutputStream()) { o.write(b); }
            }
            int code = c.getResponseCode();
            String s = body(c);
            if (code == 401 && attempt == 0) { refresh(); continue; }
            if (code >= 400) throw new Exception("Drive " + code + ": " + s);
            return s.isEmpty() ? new JSONObject() : new JSONObject(s);
        }
    }

    private void refresh() throws Exception {
        token = host.token(true);
        if (token == null) throw new NeedsLogin();
    }

    private static String q(String s) throws Exception { return URLEncoder.encode(s, "UTF-8"); }

    /* ---------- the folder and what is in it ---------- */
    /** The backup folder to write into first, then any other of the same name (two phones may have created one each). */
    private List<String> folders(boolean create) throws Exception {
        Set<String> ids = new LinkedHashSet<>();
        String id = prefs().getString("driveFolder", null);
        if (id != null) {
            try {
                JSONObject f = call("GET", API + "files/" + id + "?fields=id,trashed", null);
                if (!f.optBoolean("trashed")) ids.add(id);
            } catch (Exception ignored) {}
        }
        JSONArray found = call("GET", API + "files?spaces=drive&orderBy=createdTime&fields=files(id)&q=" +
                q("name='" + FOLDER + "' and mimeType='application/vnd.google-apps.folder' and trashed=false"), null).optJSONArray("files");
        if (found != null) for (int i = 0; i < found.length(); i++) ids.add(found.getJSONObject(i).getString("id"));
        if (ids.isEmpty() && create) ids.add(call("POST", API + "files?fields=id", new JSONObject().put("name", FOLDER)
                .put("mimeType", "application/vnd.google-apps.folder")).getString("id"));
        List<String> l = new ArrayList<>(ids);
        if (!l.isEmpty()) prefs().edit().putString("driveFolder", l.get(0)).apply();
        return l;
    }

    /** Photos, videos: name -> {id, size}; the logs (there can be more than one) go into logs, oldest first. */
    private Map<String, JSONObject> list(List<String> folders, List<JSONObject> logs) throws Exception {
        Map<String, JSONObject> m = new HashMap<>();
        for (String folder : folders) {
            String page = null;
            do {
                JSONObject r = call("GET", API + "files?spaces=drive&pageSize=1000&orderBy=createdTime&fields=nextPageToken,files(id,name,size,md5Checksum,appProperties)&q=" +
                        q("'" + folder + "' in parents and trashed=false") + (page != null ? "&pageToken=" + q(page) : ""), null);
                JSONArray fs = r.optJSONArray("files");
                if (fs != null) for (int i = 0; i < fs.length(); i++) {
                    JSONObject f = fs.getJSONObject(i);
                    String n = f.getString("name");
                    if (n.equals(LOG)) { logs.add(f); continue; }
                    JSONObject had = m.get(n);
                    if (had == null || had.optLong("size", -1) < f.optLong("size", -1)) m.put(n, f);
                }
                page = r.optString("nextPageToken", null);
            } while (page != null && !page.isEmpty());
        }
        return m;
    }

    /* ---------- what this phone knows about the logs on Drive (no_backup/: a restored phone starts knowing nothing) ----------
       known: MD5s of logs whose content is in this phone's log; aside: known, but to be kept under another name;
       bad: logs that cannot be read. drive-base.json: the log of this phone's last finished backup. */
    private final Object stLock = new Object();
    private final Map<String, Set<String>> offered = new HashMap<>(); // MD5 -> catch ids of the logs handed to the page for merging

    private File own(String n) { return new File(host.ctx().getNoBackupFilesDir(), n); }

    private JSONObject st() {
        try { return new JSONObject(new String(read(own("drive-state.json")), StandardCharsets.UTF_8)); } catch (Exception e) { return new JSONObject(); }
    }

    private Set<String> set(String key) {
        synchronized (stLock) {
            Set<String> s = new LinkedHashSet<>();
            JSONArray a = st().optJSONArray(key);
            if (a != null) for (int i = 0; i < a.length(); i++) s.add(a.optString(i));
            return s;
        }
    }

    private void mark(String key, String md5, boolean on) throws Exception {
        synchronized (stLock) {
            Set<String> s = set(key);
            if (on ? !s.add(md5) : !s.remove(md5)) return;
            JSONArray a = new JSONArray();
            int old = s.size() - 100; // the newest 100 are plenty
            for (String x : s) if (old-- <= 0) a.put(x);
            write(own("drive-state.json"), st().put(key, a).toString());
        }
    }

    private void forget() {
        synchronized (stLock) { own("drive-state.json").delete(); own("drive-base.json").delete(); offered.clear(); }
    }

    /** What was learnt with one Google account says nothing about another one's Drive. */
    private void checkAccount() throws Exception {
        String a = prefs().getString("gEmail", "");
        synchronized (stLock) {
            if (st().optString("account", "").equals(a)) return;
            forget();
            write(own("drive-state.json"), new JSONObject().put("account", a).toString());
        }
    }

    private static byte[] read(File f) throws Exception {
        try (InputStream in = new FileInputStream(f)) {
            ByteArrayOutputStream bo = new ByteArrayOutputStream();
            byte[] b = new byte[65536]; int n; while ((n = in.read(b)) > 0) bo.write(b, 0, n);
            return bo.toByteArray();
        }
    }

    private static void write(File f, String s) throws Exception {
        File tmp = new File(f.getPath() + ".tmp");
        try (FileOutputStream o = new FileOutputStream(tmp)) { o.write(s.getBytes(StandardCharsets.UTF_8)); o.getFD().sync(); }
        if (!tmp.renameTo(f)) { tmp.delete(); throw new Exception("rename"); }
    }

    private static String md5(byte[] b) throws Exception {
        StringBuilder sb = new StringBuilder();
        for (byte x : java.security.MessageDigest.getInstance("MD5").digest(b)) sb.append(String.format("%02x", x & 255));
        return sb.toString();
    }

    /** A log, or null when the text is not one. */
    private static JSONObject parse(String s) {
        try { JSONObject o = new JSONObject(s); return o.optJSONArray("catches") != null && o.optJSONArray("species") != null ? o : null; }
        catch (Exception e) { return null; }
    }

    private JSONObject base() {
        try { return parse(new String(read(own("drive-base.json")), StandardCharsets.UTF_8)); } catch (Exception e) { return null; }
    }

    private static Set<String> ids(JSONObject log) {
        Set<String> s = new HashSet<>();
        JSONArray a = log.optJSONArray("catches");
        if (a != null) for (int i = 0; i < a.length(); i++) {
            JSONObject c = a.optJSONObject(i);
            if (c != null && !c.optString("id", "").isEmpty()) s.add(c.optString("id"));
        }
        return s;
    }

    /** A log file's text; a download that differs from what Drive holds is an error, not a damaged backup. */
    private String fetch(JSONObject f) throws Exception {
        File tmp = new File(host.ctx().getCacheDir(), "drive-log.json");
        try {
            download(f.getString("id"), tmp, -1);
            byte[] b = read(tmp);
            String sum = f.optString("md5Checksum", "");
            if (!sum.isEmpty() && !sum.equals(md5(b))) throw new Exception("incomplete download");
            return new String(b, StandardCharsets.UTF_8);
        } finally { tmp.delete(); }
    }

    /** Versions before this one kept no "known" list: this phone's own log on Drive, not newer than the one here, counts as known. */
    private boolean adoptOwn(JSONObject f, long rev) throws Exception {
        JSONObject p = f.optJSONObject("appProperties");
        String dev = deviceId();
        if (own("drive-base.json").exists() || !set("known").isEmpty() || p == null || dev.equals("unknown")
                || !dev.equals(p.optString("device", "")) || p.optLong("rev", Long.MAX_VALUE) > rev) return false;
        String s = fetch(f);
        if (parse(s) == null) { mark("bad", f.optString("md5Checksum", ""), true); return false; }
        write(own("drive-base.json"), s);
        mark("known", f.optString("md5Checksum", ""), true);
        return true;
    }

    /** The page has merged the logs of the last restore: they are known now, if this phone's saved log really has them.
        arg: {md5: [...], skipped: [catch ids the merge could not take], same}; a log with skipped catches is kept on Drive.
        same: the merged log says nothing the one on Drive does not, so it need not go up (two phones would keep asking each other). */
    boolean merged(String arg) {
        try {
            JSONObject o = new JSONObject(arg);
            JSONArray sums = o.getJSONArray("md5"), skip = o.optJSONArray("skipped");
            String raw = host.log();
            Set<String> have = ids(new JSONObject(raw));
            if (skip != null) for (int i = 0; i < skip.length(); i++) have.add(skip.optString(i));
            for (int i = 0; i < sums.length(); i++) {
                Set<String> want;
                synchronized (stLock) { want = offered.get(sums.getString(i)); }
                if (want == null || !have.containsAll(want)) return false;
            }
            for (int i = 0; i < sums.length(); i++) {
                if (skip != null && skip.length() > 0) mark("aside", sums.getString(i), true);
                mark("known", sums.getString(i), true);
            }
            if (o.optBoolean("same") && sums.length() == 1) mark("same", md5(raw.getBytes(StandardCharsets.UTF_8)) + ":" + sums.getString(0), true);
            return true;
        } catch (Exception e) { return false; }
    }

    /** Resumable upload (works for 200 MB videos): a new file, or new content for fileId. */
    private JSONObject upload(String folder, String fileId, String name, String mime, InputStream data, long len, JSONObject props) throws Exception {
        for (int attempt = 0; ; attempt++) {
            JSONObject meta = new JSONObject();
            if (fileId == null) meta.put("name", name).put("parents", new JSONArray().put(folder));
            if (props != null) meta.put("appProperties", props);
            HttpURLConnection c = open(fileId == null ? "POST" : "PATCH", UPLOAD + (fileId == null ? "" : "/" + fileId) + "?uploadType=resumable&fields=id,size,md5Checksum");
            byte[] mb = meta.toString().getBytes(StandardCharsets.UTF_8);
            c.setDoOutput(true);
            c.setRequestProperty("Content-Type", "application/json; charset=UTF-8");
            c.setRequestProperty("X-Upload-Content-Type", mime);
            c.setRequestProperty("X-Upload-Content-Length", String.valueOf(len));
            c.setFixedLengthStreamingMode(mb.length);
            try (OutputStream o = c.getOutputStream()) { o.write(mb); }
            int code = c.getResponseCode();
            if (code == 401 && attempt == 0) { body(c); refresh(); continue; }
            if (code >= 400) throw new Exception("Drive " + code + ": " + body(c));
            String loc = c.getHeaderField("Location");
            body(c);
            if (loc == null) throw new Exception("no upload url");
            HttpURLConnection u = (HttpURLConnection) java.net.URI.create(loc).toURL().openConnection();
            u.setRequestMethod("PUT");
            u.setDoOutput(true);
            u.setConnectTimeout(15000);
            u.setReadTimeout(120000);
            u.setRequestProperty("Content-Type", mime);
            u.setFixedLengthStreamingMode(len);
            try (OutputStream o = u.getOutputStream(); InputStream in = data) {
                byte[] b = new byte[65536]; int n; while ((n = in.read(b)) > 0) o.write(b, 0, n);
            }
            int uc = u.getResponseCode();
            String ub = body(u);
            if (uc >= 400) throw new Exception("Drive upload " + uc + ": " + ub);
            JSONObject f = new JSONObject(ub);
            if (!f.has("size")) f = call("GET", API + "files/" + f.getString("id") + "?fields=id,size,md5Checksum", null);
            if (f.optLong("size", -1) != len) {
                if (fileId == null) try { trash(f.getString("id")); } catch (Exception ignored) {} // only the damaged new one
                throw new Exception("incomplete upload");
            }
            return f;
        }
    }

    private void download(String id, File to, long size) throws Exception {
        for (int attempt = 0; ; attempt++) {
            HttpURLConnection c = open("GET", API + "files/" + id + "?alt=media");
            int code = c.getResponseCode();
            if (code == 401 && attempt == 0) { body(c); refresh(); continue; }
            if (code >= 400) throw new Exception("Drive " + code + ": " + body(c));
            File tmp = new File(to.getPath() + ".tmp");
            try (InputStream in = c.getInputStream(); OutputStream out = new FileOutputStream(tmp)) {
                byte[] b = new byte[65536]; int n; while ((n = in.read(b)) > 0) out.write(b, 0, n);
            }
            if (size >= 0 && tmp.length() != size) { tmp.delete(); throw new Exception("incomplete download"); }
            if (!tmp.renameTo(to)) { tmp.delete(); throw new Exception("rename"); }
            return;
        }
    }

    /* ---------- the files the log points at ---------- */
    /** Drive name -> local file, for every photo, video and thumbnail in the log (catches and lures). */
    private Map<String, File> filesOf(JSONObject log) {
        Map<String, File> m = new LinkedHashMap<>();
        File photos = dir("photos"), thumbs = dir("thumbs");
        JSONArray cs = log.optJSONArray("catches");
        if (cs != null) for (int i = 0; i < cs.length(); i++) {
            JSONObject c = cs.optJSONObject(i);
            if (c == null) continue;
            JSONArray media = c.optJSONArray("media");
            if (media != null) for (int k = 0; k < media.length(); k++) addMedia(m, media.optJSONObject(k), photos, thumbs);
            addMedia(m, c.optJSONObject("photo"), photos, thumbs);
        }
        JSONArray lures = log.optJSONArray("lures");
        if (lures != null) for (int i = 0; i < lures.length(); i++) {
            JSONObject l = lures.optJSONObject(i);
            if (l != null) addMedia(m, l.optJSONObject("photo"), photos, thumbs);
        }
        return m;
    }

    private static void addMedia(Map<String, File> m, JSONObject x, File photos, File thumbs) {
        if (x == null) return;
        for (String key : new String[]{"src", "thumb"}) {
            String u = x.optString(key, "");
            if (!u.startsWith("file:")) continue;
            String name = Uri.parse(u).getLastPathSegment();
            if (name == null || !name.matches("[A-Za-z0-9-]+\\.(jpg|mp4)")) continue;
            boolean thumb = u.contains("/thumbs/");
            m.put(thumb ? THUMB + name : name, new File(thumb ? thumbs : photos, name));
        }
    }

    private boolean metered() {
        try {
            ConnectivityManager cm = (ConnectivityManager) host.ctx().getSystemService(Context.CONNECTIVITY_SERVICE);
            return cm != null && cm.isActiveNetworkMetered();
        } catch (Exception e) { return true; }
    }

    /** This phone, for telling its log from another phone's on Drive, and its community sign-in (see the page). Kept in no_backup/, so a restored phone gets its own. */
    String deviceId() {
        File f = new File(host.ctx().getNoBackupFilesDir(), "device-id");
        synchronized (DriveSync.class) { try { // asked by the page and by the sync at the same time: one id
            if (f.exists()) {
                try (InputStream in = new FileInputStream(f)) { byte[] b = new byte[64]; int n = in.read(b); if (n > 0) return new String(b, 0, n, StandardCharsets.UTF_8).trim(); }
            }
            String id = UUID.randomUUID().toString();
            try (OutputStream o = new FileOutputStream(f)) { o.write(id.getBytes(StandardCharsets.UTF_8)); }
            return id;
        } catch (Exception e) { return "unknown"; } }
    }

    private void state(String s, JSONObject extra) {
        try {
            JSONObject o = extra != null ? extra : new JSONObject();
            o.put("state", s);
            host.js("__fnDrive", o);
        } catch (Exception ignored) {}
    }

    /** Who is signed in: Drive's about.user (works with drive.file). */
    JSONObject about(String fresh) throws Exception {
        token = fresh != null ? fresh : host.token(false); // right after the picker: that account's token (the account is not stored yet)
        if (token == null) throw new NeedsLogin();
        JSONObject u = call("GET", API + "about?fields=user(emailAddress,displayName)", null).optJSONObject("user");
        return u != null ? u : new JSONObject();
    }

    /** Uploads what is missing. videosOnMobile: send videos over mobile data too. keepBoth: the user chose to back this phone's log
        up although Drive's is damaged or has far more catches; that one stays there under another name. */
    void sync(boolean videosOnMobile, boolean keepBoth) throws Exception {
        token = host.token(false);
        if (token == null) throw new NeedsLogin();
        checkAccount();
        Set<String> known = set("known"); // before the log is read: whatever is known by now is in it
        String raw = host.log();
        JSONObject log = raw.isEmpty() ? null : new JSONObject(raw);
        if (log == null) { state("idle", null); return; } // no saved log to back up yet
        int catches = log.optJSONArray("catches") != null ? log.getJSONArray("catches").length() : 0;
        long rev = log.optLong("rev", 0);
        byte[] lb = raw.getBytes(StandardCharsets.UTF_8);
        String sum = md5(lb);
        List<String> folders = folders(true);
        List<JSONObject> logs = new ArrayList<>();
        Map<String, JSONObject> remote = list(folders, logs);

        // never let a log replace one it does not contain: the page offers the merge instead
        List<JSONObject> strange = new ArrayList<>();
        int most = 0;
        for (JSONObject f : logs) {
            String m = f.optString("md5Checksum", "");
            JSONObject p = f.optJSONObject("appProperties");
            if (stillListed(f)) continue;
            most = Math.max(most, p != null ? p.optInt("catches", 1) : 1);
            if (m.equals(sum) || known.contains(m)) continue;
            if (adoptOwn(f, rev)) known.add(m); else strange.add(f);
        }
        if (catches == 0 && most > 0) { remoteState(logs, rev, 0); return; }
        if (!strange.isEmpty() && !(keepBoth && allBad(strange))) { remoteState(strange, rev, 0); return; }
        JSONObject base = base();
        if (base != null && !logs.isEmpty() && !keepBoth) {
            Set<String> gone = ids(base);
            int before = gone.size();
            gone.removeAll(ids(log));
            // however small the log: a lost one starts empty, and its first new catch must not replace the backup
            if (gone.size() * 2 > before) { remoteState(logs, rev, gone.size()); return; }
        }

        Map<String, File> want = filesOf(log);
        boolean metered = metered();
        int total = want.size(), done = 0, waiting = 0, uploaded = 0, lost = 0; // lost: neither here nor on Drive
        for (Map.Entry<String, File> e : want.entrySet()) {
            File f = e.getValue();
            JSONObject r = remote.get(e.getKey());
            if (!f.exists()) { if (r != null) done++; else lost++; continue; }
            if (r != null && r.optLong("size", -1) >= f.length()) { done++; continue; }
            boolean video = f.getName().endsWith(".mp4");
            if (video && metered && !videosOnMobile) { waiting++; continue; }
            state("syncing", new JSONObject().put("done", done).put("total", total));
            try (InputStream in = new FileInputStream(f)) { // closed even when the upload fails before reading it
                upload(folders.get(0), r != null ? r.getString("id") : null, e.getKey(), video ? "video/mp4" : "image/jpeg", in, f.length(), null);
            }
            done++;
            uploaded++;
        }

        // the log: a new file next to the old one
        String mine = null, up = sum; // up: the MD5 this log has on Drive
        Set<String> same = set("same");
        for (JSONObject f : logs) {
            String m = f.optString("md5Checksum", "");
            if (mine == null && known.contains(m) && same.contains(sum + ":" + m)) { mine = f.getString("id"); up = m; }
            if (sum.equals(m)) { mine = f.getString("id"); up = m; break; }
        }
        if (mine == null) {
            mark("known", sum, true); // first: if the answer gets lost, the next run still recognises its own file
            JSONObject props = new JSONObject().put("catches", String.valueOf(catches)).put("rev", String.valueOf(rev)).put("device", deviceId());
            JSONObject f = upload(folders.get(0), null, LOG, "application/json", new java.io.ByteArrayInputStream(lb), lb.length, props);
            if (!sum.equals(f.optString("md5Checksum", ""))) {
                try { trash(f.getString("id")); } catch (Exception ignored) {}
                throw new Exception("the uploaded log differs");
            }
            mine = f.getString("id");
        }
        JSONObject check = call("GET", API + "files/" + mine + "?fields=id,md5Checksum,trashed", null);
        if (check.optBoolean("trashed") || !up.equals(check.optString("md5Checksum", ""))) throw new Exception("the new log is not there");
        // the new one is up and checked: look again (another phone may have saved meanwhile), then retire the logs it replaces
        List<JSONObject> now = new ArrayList<>(), others = new ArrayList<>();
        list(folders, now);
        boolean aside = keepBoth;
        write(own("drive-base.json"), raw);
        mark("known", up, true);
        Set<String> keep = set("aside");
        Set<String> bad = new HashSet<>();
        for (JSONObject f : strange) bad.add(f.optString("md5Checksum", ""));
        for (JSONObject f : now) {
            String m = f.optString("md5Checksum", "");
            if (m.equals(up) || stillListed(f)) continue;
            if (!known.contains(m) && !bad.contains(m)) { others.add(f); continue; }
            try {
                if (keepBoth || keep.contains(m)) {
                    aside = true;
                    call("PATCH", API + "files/" + f.getString("id"), new JSONObject().put("name", "fogasnaplo-regi-" +
                            new java.text.SimpleDateFormat("yyyy-MM-dd-HHmmss", java.util.Locale.US).format(new java.util.Date()) + ".json"));
                } else {
                    trash(f.getString("id"));
                    mark("retired", f.getString("id"), true);
                }
                mark("known", m, false); // brought back from the trash later, it is offered for merging, not trashed again
                mark("aside", m, false);
            } catch (Exception ignored) {} // still known: retired next time
        }
        // photos the last backup had and the log dropped since; anything else on Drive is not ours to judge
        int trashed = 0;
        if (base != null && !aside && others.isEmpty()) for (String n : filesOf(base).keySet()) {
            JSONObject r = remote.get(n);
            if (r == null || want.containsKey(n)) continue;
            try { trash(r.getString("id")); trashed++; } catch (Exception ignored) {}
        }
        prefs().edit().putLong("driveSynced", System.currentTimeMillis()).apply();
        if (!others.isEmpty()) { remoteState(others, rev, 0); return; }
        state("synced", new JSONObject().put("up", done).put("total", total).put("uploaded", uploaded).put("waiting", waiting).put("lost", lost)
                .put("trashed", trashed).put("ts", System.currentTimeMillis()));
    }

    /** A log this phone has just trashed can stay in Drive's listing for a moment. One the user took back from the trash counts again. */
    private boolean stillListed(JSONObject f) throws Exception {
        if (!set("retired").contains(f.getString("id"))) return false;
        if (call("GET", API + "files/" + f.getString("id") + "?fields=id,trashed", null).optBoolean("trashed")) return true;
        mark("retired", f.getString("id"), false);
        return false;
    }

    private void trash(String id) throws Exception { call("PATCH", API + "files/" + id, new JSONObject().put("trashed", true)); }

    private boolean allBad(List<JSONObject> logs) {
        Set<String> bad = set("bad");
        for (JSONObject f : logs) if (!bad.contains(f.optString("md5Checksum", ""))) return false;
        return !logs.isEmpty();
    }

    /** Nothing was replaced: the page tells what is on Drive and offers the choice. gone: catches of the last backup this phone has lost. */
    private void remoteState(List<JSONObject> logs, long rev, int gone) throws Exception {
        int most = 0;
        boolean newer = false;
        for (JSONObject f : logs) {
            JSONObject p = f.optJSONObject("appProperties");
            if (p == null) continue;
            most = Math.max(most, p.optInt("catches", 0));
            newer |= p.optLong("rev", 0) > rev;
        }
        state("remote", new JSONObject().put("catches", most).put("newer", newer).put("shrunk", gone > 0).put("gone", gone).put("bad", allBad(logs)));
    }

    /** Downloads every log and every file they point at that this phone lacks, then hands the logs to the page's merge (__fnZipIn). */
    void restore() throws Exception {
        token = host.token(false);
        if (token == null) throw new NeedsLogin();
        checkAccount();
        List<JSONObject> logs = new ArrayList<>();
        Map<String, JSONObject> remote = list(folders(false), logs);
        if (logs.isEmpty()) { state("empty", null); return; }
        JSONArray texts = new JSONArray(), sums = new JSONArray();
        Map<String, Set<String>> offer = new HashMap<>();
        Map<String, File> want = new LinkedHashMap<>();
        for (JSONObject f : logs) {
            String s = fetch(f), m = f.optString("md5Checksum", "");
            JSONObject l = parse(s);
            if (l == null) { mark("bad", m, true); continue; }
            texts.put(s);
            sums.put(m);
            offer.put(m, ids(l));
            want.putAll(filesOf(l));
        }
        if (texts.length() == 0) { remoteState(logs, 0, 0); return; }
        int total = want.size(), done = 0, missing = 0;
        for (Map.Entry<String, File> e : want.entrySet()) {
            File f = e.getValue();
            JSONObject r = remote.get(e.getKey());
            if (f.exists() && (r == null || f.length() >= r.optLong("size", -1))) { done++; continue; }
            if (r == null) { missing++; continue; }
            state("restoring", new JSONObject().put("done", done).put("total", total));
            download(r.getString("id"), f, r.optLong("size", -1));
            done++;
        }
        synchronized (stLock) { offered.clear(); offered.putAll(offer); }
        JSONObject o = new JSONObject(), base = base();
        o.put("logs", texts);
        o.put("md5", sums);
        if (base != null) o.put("base", base.toString());
        o.put("photos", Uri.fromFile(dir("photos")) + "/");
        o.put("thumbs", Uri.fromFile(dir("thumbs")) + "/");
        o.put("drive", true);
        o.put("missing", missing);
        state("restored", new JSONObject().put("files", done).put("missing", missing));
        host.js("__fnZipIn", o);
    }

    /** Signs out: the grant is revoked at Google, the local state is forgotten. The files on Drive stay. */
    void signOut(String tok) {
        if (tok != null) try {
            HttpURLConnection c = (HttpURLConnection) java.net.URI.create("https://oauth2.googleapis.com/revoke?token=" + q(tok)).toURL().openConnection();
            c.setRequestMethod("POST");
            c.setDoOutput(true);
            c.setFixedLengthStreamingMode(0);
            c.getOutputStream().close();
            c.getResponseCode();
        } catch (Exception ignored) {}
        prefs().edit().remove("driveFolder").remove("gEmail").remove("gName").remove("driveSynced").apply();
        forget();
    }
}
