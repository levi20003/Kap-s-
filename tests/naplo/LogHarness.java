package hu.fogasnaplo.app;

import com.sun.net.httpserver.HttpExchange;
import com.sun.net.httpserver.HttpServer;

import org.json.JSONArray;
import org.json.JSONObject;

import java.io.File;
import java.net.InetSocketAddress;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.util.HashSet;
import java.util.Map;
import java.util.Set;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.atomic.AtomicBoolean;
import java.util.concurrent.atomic.AtomicReference;

/**
 * The process of the app without Android: the real LogStore.java on a folder. "serve": behind HTTP, for the real page in naplo.test.js (one process =
 * one started app, so killing the app is killing this). "loop": saves without a pause until it is killed. "check": what needs neither a page nor a kill.
 */
public class LogHarness {
    static File dir, past; // files/, and the folder of the earlier states
    static final Map<String, Object> pages = new ConcurrentHashMap<>(); // the token of each page, as MainActivity keeps one per activity

    static String name(String uri) { return uri.substring(uri.lastIndexOf('/') + 1); }

    static String call(String what, String who, String body) throws Exception {
        Object page = pages.computeIfAbsent(who, k -> new Object());
        switch (what) {
            case "own": LogStore.own(page); return ""; // MainActivity.takeOver()
            case "write": return String.valueOf(LogStore.write(dir, past, page, body));
            case "read": return LogStore.readAny(dir);
            case "lost": return LogStore.lost(dir, past);
            case "forget": LogStore.forget(past, page); return "";
            case "broken": return String.valueOf(LogStore.keepBroken(past, body));
            case "keepOpen": LogStore.keepOpen(dir, page, body); return "";
            case "open": return LogStore.open(dir);
            case "cleanup": {
                Set<String> keep = new HashSet<>();
                JSONArray a = new JSONArray(body);
                for (int i = 0; i < a.length(); i++) keep.add(name(a.getString(i)));
                LogStore.sweep(dir, past, page, keep);
                return "";
            }
            case "delete": for (String d : new String[]{"photos", "thumbs"}) if (body.contains("/" + d + "/")) LogStore.drop(past, new File(new File(dir, d), name(body))); return "";
            default: throw new Exception(what);
        }
    }

    static void serve() throws Exception {
        HttpServer s = HttpServer.create(new InetSocketAddress("127.0.0.1", 0), 0);
        s.createContext("/", x -> {
            String out;
            int code = 200;
            try { out = call(x.getRequestURI().getPath().substring(1), String.valueOf(x.getRequestURI().getQuery()), new String(x.getRequestBody().readAllBytes(), StandardCharsets.UTF_8)); }
            catch (Exception e) { e.printStackTrace(); out = String.valueOf(e); code = 500; }
            byte[] b = out.getBytes(StandardCharsets.UTF_8);
            x.getResponseHeaders().add("Access-Control-Allow-Origin", "*");
            x.sendResponseHeaders(code, b.length == 0 ? -1 : b.length);
            if (b.length > 0) x.getResponseBody().write(b);
            x.close();
        });
        s.start(); // one thread: the calls of all pages come one after the other, as on Android's JavaBridge thread
        System.out.println(s.getAddress().getPort());
        System.in.read();
        System.exit(0);
    }

    /** A log of n catches; the text is long enough to be cut anywhere. */
    static String log(long rev, int n, String mark) throws Exception {
        JSONArray c = new JSONArray();
        for (int i = 0; i < n; i++) c.put(new JSONObject().put("id", mark + i).put("sp", "s1").put("note", "őű " + rev));
        return new JSONObject().put("species", new JSONArray().put(new JSONObject().put("id", "s1").put("name", "Balin"))).put("catches", c).put("rev", rev).toString();
    }

    static long rev() throws Exception { String s = LogStore.read(dir); return s.isEmpty() ? -1 : new JSONObject(s).getLong("rev"); }

    /** Prints the number of a save once LogStore says it is on the disk; the test kills the process and looks for the last number printed. */
    static void loop() throws Exception {
        Object p = new Object();
        LogStore.own(p);
        for (long rev = rev() + 1; ; rev++) {
            if (!LogStore.write(dir, past, p, log(rev, 18, "c"))) throw new Exception("write");
            System.out.println(rev);
            System.out.flush();
        }
    }

    /** The same, but every save leaves out a catch the one before had, so each of them puts a state away first. */
    static void shed() throws Exception {
        Object p = new Object();
        LogStore.own(p);
        for (long rev = rev() + 1; ; rev++) {
            if (!LogStore.write(dir, past, p, log(rev, 18, "r" + rev + "-"))) throw new Exception("write");
            System.out.println(rev);
            System.out.flush();
        }
    }

    static void ok(boolean c, String m) { System.out.println((c ? "OK   " : "FAIL ") + m); }
    static void put(String name, String s) throws Exception { File f = new File(dir, name); if (s == null) f.delete(); else Files.write(f.toPath(), s.getBytes(StandardCharsets.UTF_8)); }

    static void check() throws Exception {
        Object a = new Object(), b = new Object();
        LogStore.own(a);
        ok(LogStore.write(dir, past, a, log(1, 17, "c")), "a lap menthet, amíg ő a legújabb");
        LogStore.own(b);
        ok(LogStore.write(dir, past, b, log(2, 18, "c")) && !LogStore.write(dir, past, a, log(3, 17, "c")) && new JSONObject(LogStore.read(dir)).getJSONArray("catches").length() == 18,
            "új lap után a régi lap mentését a natív oldal visszautasítja: 18 fogás marad, hiába nagyobb a régi sorszáma");
        LogStore.own(a); // (does not happen: every activity has its own token)
        // the app died between two steps of a save: what each step leaves behind
        String old = log(10, 17, "c"), now = log(11, 18, "c"), half = now.substring(0, now.length() / 2);
        Object[][] left = {
            {"az ideiglenes fájl félig kész", old, half, log(9, 16, "c"), 10L},
            {"az ideiglenes fájl kész, még nincs a helyén", old, now, log(9, 16, "c"), 11L},
            {"a régi már félretéve, az új még nincs a helyén", null, now, old, 11L},
            {"minden lépés kész", now, null, old, 11L},
            {"a napló sérült, az előző ép", half, null, old, 10L},
            {"a napló sérült, az ideiglenes ép", half, now, old, 11L},
            {"üres ideiglenes fájl", old, "", null, 10L},
            {"semmi nincs", null, null, null, -1L}};
        for (Object[] l : left) {
            put("naplo.json", (String) l[1]); put("naplo.json.tmp", (String) l[2]); put("naplo.prev.json", (String) l[3]);
            long r1 = rev(), r2 = rev(); // reading completes the interrupted step, so a second read must find the same
            boolean goes = LogStore.write(dir, past, a, log(12, 19, "c")) && rev() == 12;
            ok(r1 == (Long) l[4] && r2 == r1 && goes, "leállás mentés közben (" + l[0] + "): a legújabb ép napló töltődik be, és utána is menthető");
        }
        // pages one after the other, each still saving while the next takes over; a reader all the time
        final AtomicBoolean end = new AtomicBoolean();
        final AtomicReference<String> bad = new AtomicReference<>();
        Thread reader = new Thread(() -> {
            long last = -1;
            try { while (!end.get()) { long r = rev(); if (r < last) bad.set(last + " után " + r); last = r; } } catch (Exception e) { bad.set("fél napló olvasva: " + e); }
        });
        reader.start();
        Thread[] ts = new Thread[8];
        final long[] top = {100};
        for (int k = 0; k < ts.length; k++) {
            final Object me = new Object();
            final long from;
            synchronized (top) { LogStore.own(me); from = Math.max(rev(), top[0]); }
            ts[k] = new Thread(() -> {
                try { for (long r = from + 1; r < from + 60; r++) if (LogStore.write(dir, past, me, log(r, 18, "p"))) synchronized (top) { top[0] = Math.max(top[0], r); } }
                catch (Exception e) { bad.set("" + e); }
            });
            ts[k].start();
            Thread.sleep(15);
        }
        for (Thread t : ts) t.join();
        end.set(true);
        reader.join();
        ok(bad.get() == null && rev() == top[0], "8 lap egymás után, átfedő mentésekkel: mindig ép napló olvasható, és sosem régebbi, mint az előző" + (bad.get() == null ? "" : " – " + bad.get()));
        LogStore.own(a);
        // pictures
        String[] names = {"photos/ki.jpg", "photos/naplo.jpg", "photos/elozo.jpg", "photos/uj.jpg", "photos/marad.jpg", "thumbs/ki-t.jpg"};
        for (String d : new String[]{"photos", "thumbs"}) new File(dir, d).mkdirs();
        for (String n : names) { put(n, "x"); if (!n.contains("uj")) new File(dir, n).setLastModified(System.currentTimeMillis() - 7200000L); }
        put("naplo.json", log(200, 1, "c").replace("\"c0\"", "\"c0\",\"src\":\"file:///data/photos/naplo.jpg\""));
        put("naplo.prev.json", log(199, 1, "c").replace("\"c0\"", "\"c0\",\"src\":\"file:///data/photos/elozo.jpg\""));
        Set<String> keep = new HashSet<>();
        keep.add("marad.jpg");
        states("");
        LogStore.sweep(dir, past, new Object(), new HashSet<>());
        ok(new File(dir, "photos").list().length == 5 && new File(dir, "thumbs").list().length == 1, "fotótakarítás: régi lap kérésére egyetlen fájl sem törlődik");
        LogStore.sweep(dir, past, a, keep);
        Set<String> is = new HashSet<>(java.util.Arrays.asList(new File(dir, "photos").list()));
        ok(is.size() == 4 && !is.contains("ki.jpg") && new File(dir, "thumbs").list().length == 0,
            "fotótakarítás: csak az a kép törlődik, amit sem a lap, sem a napló, sem az előző napló nem említ, és egy óránál régebbi");
        // the open editor
        LogStore.keepOpen(dir, a, "{\"ed\":1}");
        LogStore.keepOpen(dir, new Object(), "");
        boolean stays = LogStore.open(dir).equals("{\"ed\":1}");
        LogStore.keepOpen(dir, a, "");
        ok(stays && LogStore.open(dir).isEmpty(), "nyitva hagyott szerkesztő: megmarad, régi lap nem törli, bezáráskor eltűnik");
        checkStates(a);
    }

    /* ---------- the earlier states ---------- */
    /** The states there are, sorted; `kind` "" clears the folder first. */
    static String[] states(String kind) {
        String[] l = past.list();
        if (kind.isEmpty() && l != null) for (String n : l) new File(past, n).delete();
        l = l == null || kind.isEmpty() ? new String[0] : java.util.Arrays.stream(l).filter(n -> n.startsWith(kind)).sorted().toArray(String[]::new);
        return l;
    }
    static void older(String kind, double days) { for (String n : states(kind)) { File f = new File(past, n); f.setLastModified(f.lastModified() - (long) (days * 864e5)); } }

    /** A log with exactly these catches, "c3" or "c3:text"; the pictures are photos/<id>.jpg. */
    static String of(long rev, String... cs) throws Exception {
        StringBuilder b = new StringBuilder("{\"species\":[{\"id\":\"s1\",\"name\":\"Balin\"}],\"catches\":[");
        for (int i = 0; i < cs.length; i++) {
            String[] p = cs[i].split(":", 2);
            b.append(i > 0 ? "," : "").append("{\"id\":\"").append(p[0]).append("\",\"sp\":\"s1\",\"at\":\"2026-06-01T10:00:00Z\",\"note\":").append(JSONObject.quote(p.length > 1 ? p[1] : "a \"idézet\" {\\ és"))
             .append(",\"media\":[{\"src\":\"file:///data/photos/").append(p[0]).append(".jpg\",\"thumb\":\"file:///data/thumbs/").append(p[0]).append(".jpg\"}]}");
        }
        return b.append("],\"lures\":[{\"id\":\"l1\",\"name\":\"Gumi\"}],\"rev\":").append(rev).append("}").toString();
    }
    static Set<String> lost(String list) throws Exception {
        Set<String> out = new java.util.TreeSet<>();
        JSONArray a = new JSONObject(LogStore.lost(dir, past)).getJSONArray(list);
        for (int i = 0; i < a.length(); i++) out.add(a.getJSONObject(i).getString("id"));
        return out;
    }

    static void checkStates(Object a) throws Exception {
        String[] five = {"c1", "c2", "c3", "c4", "c5"};
        for (String n : new String[]{"naplo.json", "naplo.prev.json", "naplo.json.tmp"}) put(n, null);
        for (String d : new String[]{"photos", "thumbs"}) { File[] fs = new File(dir, d).listFiles(); if (fs != null) for (File f : fs) f.delete();
            for (String c : five) { put(d + "/" + c + ".jpg", "x"); new File(dir, d + "/" + c + ".jpg").setLastModified(System.currentTimeMillis() - 7200000L); } }
        states("");
        LogStore.own(a);
        LogStore.write(dir, past, a, of(1, five));
        boolean none = states("nap-").length == 0;
        LogStore.write(dir, past, a, of(2, "c1", "c2", "c3", "c4", "c5", "c6"));
        LogStore.write(dir, past, a, of(3, "c1", "c2", "c3", "c4", "c5", "c6:más"));
        ok(none && states("nap-").length == 1 && states("elott-").length == 0, "napi állapot: a nap első mentése előtt egyszer, új vagy módosított fogásnál nem készül több");
        for (int i = 5; i > 0; i--) LogStore.write(dir, past, a, of(9 - i, java.util.Arrays.copyOfRange(new String[]{"c6:más", "c1", "c2", "c3", "c4", "c5"}, 0, i)));
        ok(states("elott-").length == 1 && lost("catches").equals(new java.util.TreeSet<>(java.util.Arrays.asList(five))) && lost("lures").isEmpty(),
            "öt fogás törlése egymás után: egyetlen állapot készül, és mind az öt megvan benne");
        JSONObject c5 = new JSONObject(LogStore.lost(dir, past)).getJSONArray("catches").getJSONObject(0);
        ok(c5.getString("note").equals("a \"idézet\" {\\ és") && c5.getJSONArray("media").length() == 1, "a visszakapott fogás minden adata és fotója megvan");
        // the pictures of deleted catches
        for (String c : five) for (String d : new String[]{"photos", "thumbs"}) LogStore.drop(past, new File(dir, d + "/" + c + ".jpg"));
        LogStore.sweep(dir, past, a, new HashSet<>());
        ok(new File(dir, "photos").list().length == 5 && new File(dir, "thumbs").list().length == 5, "a törölt fogások fotóit sem a törlés, sem a takarítás nem viszi el, amíg visszahozhatók");
        put("photos/x9.jpg", "x");
        LogStore.drop(past, new File(dir, "photos/x9.jpg"));
        ok(!new File(dir, "photos/x9.jpg").exists(), "naplóba nem került fotó azonnal törlődik");
        // changed, then deleted: the last version counts
        LogStore.write(dir, past, a, of(20, "c6:más", "c7:első"));
        LogStore.write(dir, past, a, of(21, "c6:más", "c7:javított"));
        LogStore.write(dir, past, a, of(22, "c6:más"));
        boolean two = states("elott-").length == 2;
        String note = "";
        JSONArray l = new JSONObject(LogStore.lost(dir, past)).getJSONArray("catches");
        for (int i = 0; i < l.length(); i++) if (l.getJSONObject(i).getString("id").equals("c7")) note = l.getJSONObject(i).getString("note");
        ok(two && note.equals("javított"), "módosítás után törölt fogás: a módosított változat hozható vissza (" + note + ")");
        // a lure, a missing picture
        put("photos/c2.jpg", null);
        LogStore.write(dir, past, a, of(23, "c6:más").replace("{\"id\":\"l1\",\"name\":\"Gumi\"}", ""));
        put("thumbs/c2.jpg", null); put("photos/c3.jpg", null);
        l = new JSONObject(LogStore.lost(dir, past)).getJSONArray("catches");
        String pics = "";
        for (int i = 0; i < l.length(); i++) { JSONObject c = l.getJSONObject(i); JSONArray m = c.optJSONArray("media"); if (c.getString("id").matches("c[123]")) pics += c.getString("id") + (m == null ? "-" : m.getJSONObject(0).has("src") ? "src" : "thumb"); }
        ok(lost("lures").toString().equals("[l1]") && pics.contains("c1src") && pics.contains("c2-") && pics.contains("c3thumb"), "törölt csali is visszahozható; a telefonról már hiányzó kép nem kerül vissza üres képként (" + pics + ")");
        // expiry
        older("nap-", 13); older("elott-", 29);
        LogStore.sweep(dir, past, a, new HashSet<>());
        boolean still = lost("catches").size() >= 6;
        older("nap-", 18); older("elott-", 2);
        LogStore.sweep(dir, past, a, new HashSet<>());
        ok(still && states("nap-").length == 0 && states("elott-").length == 0 && lost("catches").isEmpty() && new File(dir, "photos").list().length == 0 && new File(dir, "thumbs").list().length == 0,
            "a 29. napon még minden visszahozható, a 31.-en a törölt fogásoknak és a fotóiknak nyoma sincs");
        // many days, and many deletions
        states("");
        for (int i = 0; i < 20; i++) { // each round is a new day: the state made today gets another name, and all of them become a day older
            LogStore.write(dir, past, a, of(100 + 2 * i, "c6", "d" + i));
            for (String n : states("nap-")) if (!n.contains("x")) new File(past, n).renameTo(new File(past, "nap-" + (10 + i) + "xxxxxx.json.gz"));
            older("nap-", 1); older("elott-", 0.1);
            LogStore.write(dir, past, a, of(101 + 2 * i, "c6"));
        }
        ok(states("nap-").length == 14 && states("elott-").length == 20 && lost("catches").size() == 20, "húsz nap után a 14 legutóbbi napi állapot marad, és mind a húsz törölt fogás visszahozható (" + states("nap-").length + ", " + states("elott-").length + ")");
        // for good
        LogStore.forget(past, new Object());
        boolean kept = states("elott-").length == 20;
        LogStore.forget(past, a);
        ok(kept && lost("catches").isEmpty() && past.list().length == 0, "végleges törlés: azonnal eltűnik minden korábbi állapot; régi lap kérésére semmi");
        // the states cannot be written: the save itself goes on
        past.delete(); Files.write(past.toPath(), new byte[]{1});
        ok(LogStore.write(dir, past, a, of(200, "c6", "c8")) && LogStore.write(dir, past, a, of(201, "c6")) && rev() == 201, "ha az állapotot nem lehet elmenteni, a napló mentése akkor is megtörténik");
        past.delete();
        // damaged files
        String good = of(300, "c1", "c2"), cut = good.substring(0, good.length() - 60);
        put("naplo.json", cut); put("naplo.prev.json", good.substring(0, 80)); put("naplo.json.tmp", null);
        LogStore.own(a);
        ok(LogStore.read(dir).isEmpty() && LogStore.readAny(dir).equals(cut), "ha minden példány sérült: a Drive-mentés semmit nem kap, a lap a leghosszabbat");
    }

    /** Its own process: a damaged file found at the start must not push the good one before it out. */
    static void checkBroken() throws Exception {
        Object a = new Object();
        String good = of(300, "c1", "c2"), cut = of(301, "c1", "c2", "c3").substring(0, 200);
        put("naplo.json", cut); put("naplo.prev.json", good);
        LogStore.own(a);
        boolean read = LogStore.read(dir).equals(good);
        ok(read && LogStore.write(dir, past, a, of(302, "c1", "c2", "c4")) && rev() == 302 && states("serult-").length == 1 && LogStore.broken(past).equals(cut),
            "sérült naplófájl induláskor: az előző ép példány töltődik be, a sérült félre van téve");
        ok(new String(Files.readAllBytes(new File(dir, "naplo.prev.json").toPath()), StandardCharsets.UTF_8).equals(good), "a sérült fájl nem szorítja ki az előző ép naplót");
        for (int i = 0; i < 3; i++) LogStore.keepBroken(past, cut);
        LogStore.sweep(dir, past, a, new HashSet<>());
        older("serult-", 40);
        LogStore.sweep(dir, past, a, new HashSet<>());
        ok(states("serult-").length == 1, "a félretett sérült napló egyszer van meg, és magától nem törlődik");
    }

    public static void main(String[] a) throws Exception {
        System.setOut(new java.io.PrintStream(System.out, true, "UTF-8"));
        dir = new File(a[1]);
        dir.mkdirs();
        past = new File(dir, "allapot");
        if (a[0].equals("serve")) serve(); else if (a[0].equals("loop")) loop(); else if (a[0].equals("shed")) shed(); else if (a[0].equals("broken")) checkBroken(); else check();
    }
}
