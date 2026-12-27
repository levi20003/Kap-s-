package hu.fogasnaplo.app;

import org.json.JSONObject;

import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.List;
import java.util.Set;
import java.util.function.ToLongFunction;
import java.util.zip.Deflater;
import java.util.zip.ZipEntry;
import java.util.zip.ZipInputStream;
import java.util.zip.ZipOutputStream;

/** The backup as one file: fogasnaplo.json, photos/ and thumbs/. No Android in here, so the tests run the real class. */
final class ZipLog {
    private static final String LOG = "fogasnaplo.json";
    private static final long KEEP = 50L << 20, STEP = 1 << 20; // the log itself must still fit on the phone after pictures came in
    static ToLongFunction<File> space = File::getUsableSpace;    // replaced in the tests

    /** Too little room is left on the phone. */
    static final class Full extends IOException { Full() { super("No space left"); } }

    static final class Written { int photos, missing, entries; }

    private ZipLog() {}

    /** Was it the full storage? (a written file says ENOSPC, wrapped or not) */
    static boolean full(Throwable t) {
        for (int i = 0; t != null && i < 8; i++, t = t.getCause()) {
            String m = String.valueOf(t.getMessage());
            if (t instanceof Full || m.contains("ENOSPC") || m.contains("No space left") || m.contains("EDQUOT")) return true;
        }
        return false;
    }

    /** Before more of a picture is written: is there room for it, and for the log after it? */
    static void room(File dir) throws Full { if (space.applyAsLong(dir) < KEEP) throw new Full(); }

    /** Writes the log and every photo/thumbnail file it names (not those of deleted catches, which stay on the phone for a while). */
    static Written write(OutputStream os, String json, File files) throws IOException {
        Written w = new Written();
        Set<String> named = LogStore.pictures(json);
        try (ZipOutputStream z = new ZipOutputStream(os)) {
            z.setLevel(Deflater.BEST_SPEED); // jpegs do not shrink anyway
            z.putNextEntry(new ZipEntry(LOG));
            z.write(json.getBytes(StandardCharsets.UTF_8));
            z.closeEntry();
            w.entries = 1;
            byte[] buf = new byte[65536];
            for (String d : new String[]{"photos", "thumbs"}) for (String n : named) {
                if (!n.endsWith(".jpg") && !n.endsWith(".mp4") || !json.contains("/" + d + "/" + n)) continue;
                File f = new File(new File(files, d), n);
                if (!f.isFile()) { if (d.equals("photos")) w.missing++; continue; } // a thumbnail can be made again
                z.putNextEntry(new ZipEntry(d + "/" + n));
                try (InputStream in = new FileInputStream(f)) { for (int k; (k = in.read(buf)) > 0; ) z.write(buf, 0, k); }
                z.closeEntry();
                w.entries++;
                if (d.equals("photos")) w.photos++;
            }
        }
        return w;
    }

    /** Reads a finished backup back: the same log, every file, every checksum. */
    static boolean whole(InputStream in, String json, int entries) {
        byte[] buf = new byte[65536];
        int n = 0;
        boolean same = false;
        try (ZipInputStream z = new ZipInputStream(in)) {
            for (ZipEntry e; (e = z.getNextEntry()) != null; n++) {
                if (e.getName().equals(LOG)) same = json.equals(text(z, buf));
                else while (z.read(buf) > 0) { /* the checksum is compared at the end of the file */ }
            }
        } catch (Exception | OutOfMemoryError e) { return false; }
        return same && n == entries;
    }

    /**
     * Unpacks a backup: pictures go to photos/ and thumbs/ under their own names, one that is there already stays. {json, part?}; part: the file is
     * broken after the log, so some of the pictures are missing. Full: no room, and what this call unpacked is gone again. "" for json: no log in it.
     */
    static JSONObject read(InputStream in, File files) throws Exception {
        List<File> made = new ArrayList<>();
        byte[] buf = new byte[65536];
        String json = null;
        boolean part = false;
        try {
            ZipInputStream z = new ZipInputStream(in);
            for (ZipEntry e; (e = z.getNextEntry()) != null; ) {
                String n = e.getName();
                if (n.equals(LOG)) json = text(z, buf);
                else if (n.matches("(photos|thumbs)/[A-Za-z0-9-]+\\.(jpg|mp4)")) {
                    File f = new File(files, n), tmp = new File(files, n + ".tmp");
                    if (f.exists()) continue;
                    f.getParentFile().mkdirs();
                    try {
                        try (FileOutputStream os = new FileOutputStream(tmp)) {
                            long since = STEP;
                            for (int k; (k = z.read(buf)) > 0; since += k) {
                                if (since >= STEP) { room(files); since = 0; }
                                os.write(buf, 0, k);
                            }
                            os.getFD().sync();
                        }
                        if (!tmp.renameTo(f)) throw new IOException("rename");
                        made.add(f);
                    } finally { tmp.delete(); }
                }
            }
        } catch (Exception e) {
            if (full(e)) { for (File f : made) f.delete(); throw new Full(); }
            if (json == null) throw e;
            part = true; // the log is whole and it is what matters most
        }
        JSONObject o = new JSONObject().put("json", json == null ? "" : json);
        return part ? o.put("part", true) : o;
    }

    static String text(InputStream in, byte[] buf) throws IOException {
        ByteArrayOutputStream bo = new ByteArrayOutputStream();
        for (int k; (k = in.read(buf)) > 0 && bo.size() < 64 << 20; ) bo.write(buf, 0, k);
        return bo.toString("UTF-8");
    }
}
