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
    static File dir;
    static final Map<String, Object> pages = new ConcurrentHashMap<>(); // the token of each page, as MainActivity keeps one per activity

    static String name(String uri) { return uri.substring(uri.lastIndexOf('/') + 1); }

    static String call(String what, String who, String body) throws Exception {
        Object page = pages.computeIfAbsent(who, k -> new Object());
        switch (what) {
            case "own": LogStore.own(page); return ""; // MainActivity.takeOver()
            case "write": return String.valueOf(LogStore.write(dir, page, body));
            case "read": return LogStore.read(dir);
            case "keepOpen": LogStore.keepOpen(dir, page, body); return "";
            case "open": return LogStore.open(dir);
            case "cleanup": {
                Set<String> keep = new HashSet<>();
                JSONArray a = new JSONArray(body);
                for (int i = 0; i < a.length(); i++) keep.add(name(a.getString(i)));
                LogStore.sweep(dir, page, keep);
                return "";
            }
            case "delete": for (String d : new String[]{"photos", "thumbs"}) if (body.contains("/" + d + "/")) new File(new File(dir, d), name(body)).delete(); return "";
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
            if (!LogStore.write(dir, p, log(rev, 18, "c"))) throw new Exception("write");
            System.out.println(rev);
            System.out.flush();
        }
    }

    static void ok(boolean c, String m) { System.out.println((c ? "OK   " : "FAIL ") + m); }
    static void put(String name, String s) throws Exception { File f = new File(dir, name); if (s == null) f.delete(); else Files.write(f.toPath(), s.getBytes(StandardCharsets.UTF_8)); }

    static void check() throws Exception {
        Object a = new Object(), b = new Object();
        LogStore.own(a);
        ok(LogStore.write(dir, a, log(1, 17, "c")), "a lap menthet, amíg ő a legújabb");
        LogStore.own(b);
        ok(LogStore.write(dir, b, log(2, 18, "c")) && !LogStore.write(dir, a, log(3, 17, "c")) && new JSONObject(LogStore.read(dir)).getJSONArray("catches").length() == 18,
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
            boolean goes = LogStore.write(dir, a, log(12, 19, "c")) && rev() == 12;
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
                try { for (long r = from + 1; r < from + 60; r++) if (LogStore.write(dir, me, log(r, 18, "p"))) synchronized (top) { top[0] = Math.max(top[0], r); } }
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
        LogStore.sweep(dir, new Object(), new HashSet<>());
        ok(new File(dir, "photos").list().length == 5 && new File(dir, "thumbs").list().length == 1, "fotótakarítás: régi lap kérésére egyetlen fájl sem törlődik");
        LogStore.sweep(dir, a, keep);
        Set<String> is = new HashSet<>(java.util.Arrays.asList(new File(dir, "photos").list()));
        ok(is.size() == 4 && !is.contains("ki.jpg") && new File(dir, "thumbs").list().length == 0,
            "fotótakarítás: csak az a kép törlődik, amit sem a lap, sem a napló, sem az előző napló nem említ, és egy óránál régebbi");
        // the open editor
        LogStore.keepOpen(dir, a, "{\"ed\":1}");
        LogStore.keepOpen(dir, new Object(), "");
        boolean stays = LogStore.open(dir).equals("{\"ed\":1}");
        LogStore.keepOpen(dir, a, "");
        ok(stays && LogStore.open(dir).isEmpty(), "nyitva hagyott szerkesztő: megmarad, régi lap nem törli, bezáráskor eltűnik");
    }

    public static void main(String[] a) throws Exception {
        System.setOut(new java.io.PrintStream(System.out, true, "UTF-8"));
        dir = new File(a[1]);
        dir.mkdirs();
        if (a[0].equals("serve")) serve(); else if (a[0].equals("loop")) loop(); else check();
    }
}
