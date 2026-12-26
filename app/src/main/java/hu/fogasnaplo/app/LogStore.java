package hu.fogasnaplo.app;

import org.json.JSONArray;
import org.json.JSONObject;

import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.InputStream;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.HashSet;
import java.util.List;
import java.util.Locale;
import java.util.Set;
import java.util.zip.GZIPInputStream;
import java.util.zip.GZIPOutputStream;

/**
 * The log as a plain file (files/naplo.json), next to the WebView's localStorage. localStorage reaches the disk only seconds after a save, so this is
 * the copy that survives a killed app; it also survives a broken or full localStorage, and Android's cloud backup carries it to a new install.
 *
 * A page keeps the whole log in memory and hands over all of it at every save. A page left behind by an earlier activity would therefore put an old
 * log over a newer one. Hence two rules, for the whole process (everything here is static, under one lock):
 *  - only the newest page may write. own() is called before a page starts to load; from then on the pages before it are refused. A write that has
 *    begun finishes first, so what the new page reads is the last thing that was written;
 *  - a write counts whole or not at all: the text goes to a temp file and onto the disk, and only then takes the place of the log before it, which
 *    stays as naplo.prev.json. If the app dies before the last step, read() finds the finished temp file and completes the step.
 *
 * Besides these, earlier states of the log are kept for a while in a folder of their own (`past`, see remember()).
 */
final class LogStore {
    private static final String CUR = "naplo.json", PREV = "naplo.prev.json", TMP = "naplo.json.tmp", OPEN = "nyitva.json";
    private static final long MAX = 64L * 1024 * 1024;
    private static Object page;        // whoever may write
    private static Set<String> known;  // the ids in naplo.json; null: not looked at since this page (or this process) started
    private static boolean whole;      // naplo.json was read or written in this process and is not damaged

    private LogStore() {}

    static synchronized void own(Object newest) { page = newest; known = null; }

    /** Saves the log; true once it is on the disk. False: it could not be written, or a newer page has the log. */
    static synchronized boolean write(File dir, File past, Object p, String json) {
        if (p != page || json == null || json.length() <= 1) return false;
        Set<String> ids = ids(json);
        // first of all: a finished temp file is completed by read(), and that one does not look at what it leaves out
        try { remember(dir, past, ids); } catch (Exception | OutOfMemoryError e) { /* the save itself goes on */ }
        whole = put(new File(dir, TMP), json) && replace(dir);
        known = whole ? ids : null;
        return whole;
    }

    private static boolean put(File f, String text) {
        try (FileOutputStream out = new FileOutputStream(f)) {
            out.write(text.getBytes(StandardCharsets.UTF_8));
            out.getFD().sync();
            return true;
        } catch (Exception e) { f.delete(); return false; }
    }

    private static boolean replace(File dir) {
        File cur = new File(dir, CUR);
        if (cur.exists()) cur.renameTo(new File(dir, PREV));
        return new File(dir, TMP).renameTo(cur);
    }

    /** The saved log, or "" when there is none (the one before it if the last cannot be read). */
    static synchronized String read(File dir) {
        String cur = text(dir, CUR), tmp = text(dir, TMP);
        long rev = rev(cur);
        // a finished write that did not get to its last step. Completed here: the next write would reuse the file that holds the newest log
        if (rev(tmp) > rev) { whole = replace(dir); known = null; return tmp; }
        if (rev >= 0) { whole = true; return cur; }
        String prev = text(dir, PREV);
        return rev(prev) >= 0 ? prev : "";
    }

    /** The same for the page, but when no copy is whole, the longest damaged one as it is: whole records can still be read from it. */
    static synchronized String readAny(File dir) {
        String best = read(dir);
        if (best.isEmpty()) for (String n : new String[]{CUR, TMP, PREV}) { String s = text(dir, n); if (s != null && s.length() > best.length()) best = s; }
        return best;
    }

    /* ---------- earlier states of the log ----------
       The log has one step back, and the next save takes that. So the log as it was is put away compressed in a folder of its own, before the first save
       of a day, and before a save that leaves out a record the file still has (a catch, a fish, a lure), whether the user deleted it or a mistake of the
       app lost it. lost() finds what is missing today; the page puts it back the way it merges any backup. The pictures of these records stay as well.
       After LAST_DAYS nothing remains of a deleted record. A state that cannot be written never holds up the save. */
    private static final String DAY = "nap-", BEFORE = "elott-", BROKEN = "serult-", GZ = ".json.gz";
    private static final int DAYS = 14, BEFORES = 60, BROKENS = 20;
    private static final long HOUR = 3600000L, LAST_DAYS = 30, SPACE = 32L << 20;
    private static Set<String> pictured; // the pictures the states name; null: not known

    private static void remember(File dir, File past, Set<String> next) {
        String cur = null;
        if (!whole) { // a damaged file found at the start is not a "previous state": it is set aside, not rotated away
            cur = text(dir, CUR);
            if (cur != null && !cur.isEmpty() && rev(cur) < 0) { if (keepBroken(past, cur)) new File(dir, CUR).delete(); return; }
        }
        Set<String> had = known;
        if (had == null) { if (cur == null) cur = text(dir, CUR); had = cur == null ? new HashSet<String>() : ids(cur); }
        if (had.isEmpty()) return;
        String day = DAY + new java.text.SimpleDateFormat("yyyyMMdd", Locale.ROOT).format(new java.util.Date());
        boolean first = !new File(past, day + GZ).exists(), less = !next.containsAll(had);
        if (!first && !less || dir.getUsableSpace() < SPACE) return;
        if (cur == null) cur = text(dir, CUR);
        if (rev(cur) < 0) return;
        if (first) pack(past, day, cur);
        if (less) { Set<String> gone = new HashSet<>(had); gone.removeAll(next); if (!covered(past, cur, gone)) pack(past, BEFORE + System.currentTimeMillis(), cur); }
        prune(past);
    }

    /** Several records deleted one after the other: the state before the first one has them all, as they were. */
    private static boolean covered(File past, String cur, Set<String> gone) {
        List<File> l = states(past, BEFORE);
        if (l.isEmpty() || Math.abs(System.currentTimeMillis() - l.get(0).lastModified()) > HOUR) return false;
        String s = unpack(l.get(0));
        if (s == null) return false;
        for (String id : gone) { String r = record(cur, id); if (r == null || !s.contains(r)) return false; }
        return true;
    }

    /** The ids in a log text. A quote inside a value is escaped, so only keys match. */
    private static Set<String> ids(String s) {
        Set<String> out = new HashSet<>();
        String key = "\"id\":\"";
        for (int i = s.indexOf(key); i >= 0; ) {
            int a = i + key.length(), b = s.indexOf('"', a);
            if (b < 0) break;
            out.add(s.substring(a, b));
            i = s.indexOf(key, b);
        }
        return out;
    }

    /** One record of a log text, from its brace to the closing one; null when the id is not its first key. */
    private static String record(String s, String id) {
        int a = s.indexOf("{\"id\":\"" + id + "\""), deep = 0;
        boolean str = false;
        if (a >= 0) for (int i = a; i < s.length(); i++) {
            char c = s.charAt(i);
            if (str) { if (c == '\\') i++; else if (c == '"') str = false; }
            else if (c == '"') str = true;
            else if (c == '{') deep++;
            else if (c == '}' && --deep == 0) return s.substring(a, i + 1);
        }
        return null;
    }

    private static boolean pack(File past, String name, String text) {
        File f = new File(past, name + GZ), tmp = new File(past, "uj.tmp");
        past.mkdirs();
        try (FileOutputStream out = new FileOutputStream(tmp)) {
            GZIPOutputStream z = new GZIPOutputStream(out, 65536);
            z.write(text.getBytes(StandardCharsets.UTF_8));
            z.finish();
            out.getFD().sync();
        } catch (Exception e) { tmp.delete(); return false; }
        pictured = null;
        return tmp.renameTo(f);
    }

    private static String unpack(File f) {
        try (InputStream in = new GZIPInputStream(new FileInputStream(f), 65536)) { return all(in); } catch (Exception e) { return null; }
    }

    /** The states of these kinds, newest first. */
    private static List<File> states(File past, String... kinds) {
        List<File> out = new ArrayList<>();
        File[] fs = past.listFiles();
        if (fs != null) for (File f : fs) for (String k : kinds) if (f.getName().startsWith(k) && f.getName().endsWith(GZ)) out.add(f);
        out.sort((a, b) -> a.lastModified() != b.lastModified() ? Long.compare(b.lastModified(), a.lastModified()) : b.getName().compareTo(a.getName()));
        return out;
    }

    private static void prune(File past) {
        for (String k : new String[]{DAY, BEFORE}) {
            int n = 0;
            for (File f : states(past, k))
                if (++n > (k.equals(DAY) ? DAYS : BEFORES) || System.currentTimeMillis() - f.lastModified() > LAST_DAYS * 24 * HOUR) { f.delete(); pictured = null; }
        }
    }

    /** What the earlier states have and the log does not, each as it was last seen: {species, catches, lures, trips, when: {id: time of that state}}.
     *  species: every fish these records can refer to. A picture whose file is gone is left out. Reads finished files only, so it needs no lock. */
    static String lost(File dir, File past) throws Exception {
        Set<String> have = ids(read(dir)), seen = new HashSet<>();
        JSONObject out = new JSONObject(), when = new JSONObject();
        String[] lists = {"catches", "lures", "trips", "species"};
        for (String k : lists) out.put(k, new JSONArray());
        for (File f : states(past, DAY, BEFORE)) {
            String s = unpack(f);
            JSONObject o;
            try { o = new JSONObject(s); } catch (Exception e) { continue; }
            for (String k : lists) {
                JSONArray a = o.optJSONArray(k);
                if (a != null) for (int i = 0; i < a.length(); i++) {
                    JSONObject r = a.optJSONObject(i);
                    String id = r == null ? "" : r.optString("id", "");
                    if (id.isEmpty() || (!k.equals("species") && have.contains(id)) || !seen.add(id)) continue;
                    if (k.equals("catches") || k.equals("lures")) onDisk(dir, r);
                    out.getJSONArray(k).put(r);
                    if (!k.equals("species")) when.put(id, f.lastModified());
                }
            }
        }
        return out.put("when", when).toString();
    }

    private static void onDisk(File dir, JSONObject r) throws Exception {
        JSONArray m = r.optJSONArray("media");
        if (m != null) {
            JSONArray left = new JSONArray();
            for (int i = 0; i < m.length(); i++) { JSONObject x = m.optJSONObject(i); if (x != null && has(dir, x)) left.put(x); }
            if (left.length() > 0) r.put("media", left); else r.remove("media");
        }
        JSONObject p = r.optJSONObject("photo");
        if (p != null && !has(dir, p)) r.remove("photo");
    }

    /** Is there anything left of this picture? What is not on the disk any more is taken out of it. */
    private static boolean has(File dir, JSONObject x) {
        for (String k : new String[]{"src", "thumb"}) {
            String u = x.optString(k, "");
            if (!u.startsWith("file:")) continue;
            for (String n : pictures("\"" + u + "\"")) if (!new File(dir, (u.contains("/thumbs/") ? "thumbs/" : "photos/") + n).exists()) x.remove(k);
        }
        return x.has("src") || x.has("thumb");
    }

    /** For good: the earlier states go at once. The clean-up takes the pictures only they had. */
    static synchronized void forget(File past, Object p) {
        File[] fs = p == page ? past.listFiles() : null;
        if (fs != null) for (File f : fs) f.delete();
        pictured = null;
    }

    /** Keeps a log text that cannot be (fully) read, untouched and once; true when it is safely there. */
    static synchronized boolean keepBroken(File past, String text) {
        if (text == null || text.isEmpty()) return false;
        List<File> l = states(past, BROKEN);
        for (File f : l) if (text.equals(unpack(f))) return true;
        return l.size() < BROKENS && pack(past, BROKEN + System.currentTimeMillis() + "-" + l.size(), text);
    }

    /** The newest text set aside, or "". */
    static synchronized String broken(File past) {
        List<File> l = states(past, BROKEN);
        String s = l.isEmpty() ? null : unpack(l.get(0));
        return s == null ? "" : s;
    }

    /** The file names of the pictures and videos a log text names. */
    static Set<String> pictures(String s) {
        Set<String> out = new HashSet<>();
        if (s != null) for (String d : new String[]{"/photos/", "/thumbs/"})
            for (int i = s.indexOf(d); i >= 0; i = s.indexOf(d, i + 1)) {
                int a = i + d.length(), b = a;
                while (b < s.length() && s.charAt(b) != '"' && s.charAt(b) != '/' && s.charAt(b) != '\\') b++;
                out.add(s.substring(a, b));
            }
        return out;
    }

    /** The pictures the earlier states name; null when one of them cannot be read (then nothing may be deleted for not being named). */
    private static Set<String> pictured(File past) {
        if (pictured == null) {
            Set<String> out = new HashSet<>();
            for (File f : states(past, DAY, BEFORE)) { String s = unpack(f); if (s == null) return null; out.addAll(pictures(s)); }
            pictured = out;
        }
        return pictured;
    }

    /** Deletes a picture now, unless an earlier state has it: then the clean-up takes it once that state is gone. */
    static synchronized void drop(File past, File picture) {
        Set<String> in = pictured(past);
        if (in != null && !in.contains(picture.getName())) picture.delete();
    }

    /** Deletes the pictures that are no longer in the log: files of photos/ and thumbs/ the page does not keep. Not one that any saved copy or earlier
     *  state of the log still names, whatever the page says; none younger than an hour (it may not be saved to a catch yet); nothing for a page left behind. */
    static synchronized void sweep(File dir, File past, Object p, Set<String> keep) {
        if (p != page) return;
        prune(past);
        List<File> out = new ArrayList<>();
        for (String d : new String[]{"photos", "thumbs"}) {
            File[] fs = new File(dir, d).listFiles();
            if (fs != null) for (File f : fs) if (!keep.contains(f.getName()) && System.currentTimeMillis() - f.lastModified() > HOUR) out.add(f);
        }
        Set<String> in = out.isEmpty() ? null : pictured(past);
        if (in == null) return;
        String logs = text(dir, CUR) + text(dir, PREV) + text(dir, TMP);
        for (File f : out) if (!in.contains(f.getName()) && !logs.contains(f.getName())) f.delete();
    }

    /* The open editor of the page (a catch being filled in), while the app is out of sight: the system may stop the app behind the camera. */
    static synchronized void keepOpen(File dir, Object p, String json) {
        File f = new File(dir, OPEN), tmp = new File(dir, OPEN + ".tmp");
        if (p != page) return;
        if (json == null || json.isEmpty()) f.delete(); else if (put(tmp, json)) tmp.renameTo(f);
    }

    static synchronized String open(File dir) { String s = text(dir, OPEN); return s == null ? "" : s; }

    private static String text(File dir, String name) {
        File f = new File(dir, name);
        if (!f.exists() || f.length() > MAX) return null;
        try (InputStream in = new FileInputStream(f)) { return all(in); } catch (Exception e) { return null; }
    }

    private static String all(InputStream in) throws java.io.IOException {
        ByteArrayOutputStream bo = new ByteArrayOutputStream();
        byte[] b = new byte[65536];
        int n;
        while ((n = in.read(b)) > 0) bo.write(b, 0, n);
        return new String(bo.toByteArray(), StandardCharsets.UTF_8);
    }

    /** The log's own number (every save has a higher one), 0 in logs from before it; -1: missing or not a whole log. */
    private static long rev(String s) {
        try { return s == null ? -1 : new JSONObject(s).optLong("rev", 0); } catch (Exception e) { return -1; }
    }
}
