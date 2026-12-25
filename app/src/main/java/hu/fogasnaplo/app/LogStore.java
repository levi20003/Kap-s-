package hu.fogasnaplo.app;

import org.json.JSONObject;

import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.InputStream;
import java.nio.charset.StandardCharsets;
import java.util.Set;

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
 */
final class LogStore {
    private static final String CUR = "naplo.json", PREV = "naplo.prev.json", TMP = "naplo.json.tmp", OPEN = "nyitva.json";
    private static final long MAX = 64L * 1024 * 1024;
    private static Object page; // whoever may write

    private LogStore() {}

    static synchronized void own(Object newest) { page = newest; }

    /** Saves the log; true once it is on the disk. False: it could not be written, or a newer page has the log. */
    static synchronized boolean write(File dir, Object p, String json) {
        return p == page && json != null && json.length() > 1 && put(new File(dir, TMP), json) && replace(dir);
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
        if (rev(tmp) > rev) { replace(dir); return tmp; }
        if (rev >= 0) return cur;
        String prev = text(dir, PREV);
        return rev(prev) >= 0 ? prev : "";
    }

    /** Deletes the pictures that are no longer in the log: files of photos/ and thumbs/ the page does not keep. Not one that any saved copy of the log
     *  still names, whatever the page says; none younger than an hour (it may not be saved to a catch yet); nothing for a page left behind. */
    static synchronized void sweep(File dir, Object p, Set<String> keep) {
        if (p != page) return;
        String logs = text(dir, CUR) + text(dir, PREV) + text(dir, TMP);
        for (String d : new String[]{"photos", "thumbs"}) {
            File[] fs = new File(dir, d).listFiles();
            if (fs != null) for (File f : fs)
                if (!keep.contains(f.getName()) && System.currentTimeMillis() - f.lastModified() > 3600000L && !logs.contains(f.getName())) f.delete();
        }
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
        try (InputStream in = new FileInputStream(f)) {
            ByteArrayOutputStream bo = new ByteArrayOutputStream();
            byte[] b = new byte[65536];
            int n;
            while ((n = in.read(b)) > 0) bo.write(b, 0, n);
            return new String(bo.toByteArray(), StandardCharsets.UTF_8);
        } catch (Exception e) { return null; }
    }

    /** The log's own number (every save has a higher one), 0 in logs from before it; -1: missing or not a whole log. */
    private static long rev(String s) {
        try { return s == null ? -1 : new JSONObject(s).optLong("rev", 0); } catch (Exception e) { return -1; }
    }
}
