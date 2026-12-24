package hu.fogasnaplo.app;

import com.sun.net.httpserver.HttpExchange;
import com.sun.net.httpserver.HttpServer;

import org.json.JSONArray;
import org.json.JSONObject;

import java.io.File;
import java.net.InetSocketAddress;
import java.net.URLDecoder;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.concurrent.Executors;

/**
 * Drives the real DriveSync.java against an in-memory Google Drive; the phones' folders are temp directories.
 * No account, no network: everything is on 127.0.0.1. Phones are addressed as /phone/NAME/CALL, the test's own
 * questions and faults as /ctl/... . Prints its port on the first line.
 */
public class DriveHarness {
    static final Map<String, JSONObject> files = new LinkedHashMap<>();
    static final Map<String, byte[]> data = new HashMap<>();
    static final Map<String, Phone> phones = new HashMap<>();
    static final JSONArray history = new JSONArray(); // what happened on Drive, in order
    static File root;
    static int seq, port;
    static String fault = ""; // "cut-log", "cut-media", "corrupt-log", "lose-answer"
    static String hook = "";  // a phone that saves just before the next log upload, after the uploading one has looked at Drive

    static class Phone {
        final android.content.Context ctx;
        final File log;
        final List<JSONObject> events = new ArrayList<>();
        DriveSync drive;
        Phone(String name) {
            File d = new File(root, name);
            ctx = new android.content.Context(d);
            log = new File(ctx.getFilesDir(), "naplo.json");
            ctx.getSharedPreferences("fogasnaplo", 0).edit().putString("gEmail", "teszt@example.com").apply();
            restart();
        }
        void restart() { // like a new activity: nothing kept in memory
            drive = new DriveSync(new DriveSync.Host() {
                public android.content.Context ctx() { return ctx; }
                public void js(String fn, JSONObject arg) { synchronized (events) { events.add(new JSONObject().put("fn", fn).put("arg", arg)); } }
                public String token(boolean refresh) { return "t"; }
                public String log() { try { return log.exists() ? new String(Files.readAllBytes(log.toPath()), StandardCharsets.UTF_8) : ""; } catch (Exception e) { return ""; } }
            });
        }
    }

    static synchronized Phone phone(String n) { return phones.computeIfAbsent(n, Phone::new); }

    static String md5(byte[] b) throws Exception {
        return String.format("%032x", new java.math.BigInteger(1, java.security.MessageDigest.getInstance("MD5").digest(b)));
    }

    static void send(HttpExchange x, int code, String s) throws java.io.IOException {
        byte[] b = s.getBytes(StandardCharsets.UTF_8);
        x.sendResponseHeaders(code, b.length == 0 ? -1 : b.length);
        if (b.length > 0) x.getResponseBody().write(b);
        x.close();
    }

    static JSONObject meta(JSONObject f) throws Exception {
        JSONObject o = new JSONObject(f.toString());
        byte[] b = data.get(f.getString("id"));
        if (b != null) o.put("size", String.valueOf(b.length)).put("md5Checksum", md5(b));
        return o;
    }

    static void drive(HttpExchange x, String path, String body, byte[] raw) throws Exception {
        String method = x.getRequestHeaders().getFirst("X-HTTP-Method-Override");
        if (method == null) method = x.getRequestMethod();
        String q = x.getRequestURI().getRawQuery();
        q = q == null ? "" : URLDecoder.decode(q, "UTF-8");
        String id = path.substring(path.lastIndexOf('/') + 1);
        if (path.startsWith("/put/")) { // the content of a resumable upload
            JSONObject s = files.get("session-" + id);
            boolean log = s.optString("name").equals("fogasnaplo.json");
            if ((log && fault.equals("cut-log")) || (!log && fault.equals("cut-media"))) { history.put("cut " + s.optString("name")); send(x, 503, "{}"); return; }
            files.remove("session-" + id);
            byte[] b = raw;
            if (log && fault.equals("corrupt-log")) b = java.util.Arrays.copyOf(raw, raw.length / 2);
            String target = s.optString("target", "");
            JSONObject f = target.isEmpty() ? new JSONObject().put("id", "f" + (++seq)).put("trashed", false) : files.get(target);
            for (String k : new String[]{"name", "parents", "appProperties"}) if (s.has(k)) f.put(k, s.get(k));
            files.put(f.getString("id"), f);
            data.put(f.getString("id"), b);
            history.put((target.isEmpty() ? "new " : "replace ") + f.getString("name"));
            if (log && fault.equals("lose-answer")) { fault = ""; send(x, 500, "{}"); return; }
            send(x, 200, meta(f).toString());
        } else if (path.startsWith("/upload/")) {
            String target = path.endsWith("/files") ? "" : id, sid = "s" + (++seq);
            JSONObject s = new JSONObject(body).put("id", "session-" + sid).put("target", target);
            if (!target.isEmpty()) s.put("name", files.get(target).getString("name"));
            files.put("session-" + sid, s);
            x.getResponseHeaders().add("Location", "http://127.0.0.1:" + port + "/put/" + sid);
            send(x, 200, "");
        } else if (path.endsWith("/files") && method.equals("POST")) {
            JSONObject f = new JSONObject(body).put("id", "d" + (++seq)).put("trashed", false);
            files.put(f.getString("id"), f);
            send(x, 200, f.toString());
        } else if (path.endsWith("/files")) {
            JSONArray a = new JSONArray();
            for (JSONObject f : files.values()) {
                if (f.optString("id").startsWith("session-") || f.optBoolean("trashed")) continue;
                boolean folder = f.optString("mimeType").endsWith("folder");
                if (q.contains("name='")) { if (folder) a.put(f); }
                else if (!folder && q.contains("'" + f.getJSONArray("parents").getString(0) + "' in parents")) a.put(meta(f));
            }
            send(x, 200, new JSONObject().put("files", a).toString());
        } else if (method.equals("PATCH")) {
            JSONObject f = files.get(id), p = new JSONObject(body);
            for (String k : p.keySet()) f.put(k, p.get(k));
            history.put((p.optBoolean("trashed") ? "trash " : "rename ") + f.getString("name"));
            send(x, 200, meta(f).toString());
        } else if (!files.containsKey(id)) send(x, 404, "{}");
        else if (q.contains("alt=media")) {
            byte[] b = data.get(id);
            x.sendResponseHeaders(200, b.length);
            x.getResponseBody().write(b);
            x.close();
        } else send(x, 200, meta(files.get(id)).toString());
    }

    static String call(String who, String what, String body) throws Exception {
        Phone p = phone(who);
        switch (what) {
            case "writeLog": {
                Files.write(p.log.toPath(), body.getBytes(StandardCharsets.UTF_8));
                return "true";
            }
            case "readLog": return p.log.exists() ? new String(Files.readAllBytes(p.log.toPath()), StandardCharsets.UTF_8) : "";
            case "events": synchronized (p.events) { JSONArray a = new JSONArray(p.events); p.events.clear(); return a.toString(); }
            case "sync": case "keepBoth": case "restore":
                synchronized (p) {
                    try { if (what.equals("restore")) p.drive.restore(); else p.drive.sync(true, what.equals("keepBoth")); return "ok"; }
                    catch (Exception e) {
                        synchronized (p.events) { p.events.add(new JSONObject().put("fn", "__fnDrive").put("arg", new JSONObject().put("state", "error").put("error", "teszthiba"))); }
                        return "error: " + e.getMessage();
                    }
                }
            case "merged": return String.valueOf(p.drive.merged(body));
            case "restart": p.restart(); return "ok";
            case "forgetState": // what a version before the fix left behind: a device id and nothing else
                new File(p.ctx.getNoBackupFilesDir(), "drive-state.json").delete();
                new File(p.ctx.getNoBackupFilesDir(), "drive-base.json").delete();
                return "ok";
            case "putFile": { // body: photos/NAME SIZE
                String[] a = body.split(" ");
                File f = new File(p.ctx.getFilesDir(), a[0]);
                f.getParentFile().mkdirs();
                Files.write(f.toPath(), new byte[Integer.parseInt(a[1])]);
                return "ok";
            }
            case "delFile": return String.valueOf(new File(p.ctx.getFilesDir(), body).delete());
            case "files": {
                JSONObject o = new JSONObject();
                for (String d : new String[]{"photos", "thumbs"}) {
                    File[] fs = new File(p.ctx.getFilesDir(), d).listFiles();
                    if (fs != null) for (File f : fs) o.put(d + "/" + f.getName(), f.length());
                }
                return o.toString();
            }
            default: throw new Exception(what);
        }
    }

    static synchronized String ctl(String what, String body) throws Exception {
        switch (what) {
            case "reset": files.clear(); data.clear(); phones.clear(); fault = hook = ""; while (history.length() > 0) history.remove(0);
                root = Files.createTempDirectory(root.getParentFile().toPath(), "run").toFile(); return "ok";
            case "fault": fault = body; return "ok";
            case "hook": hook = body; return "ok";
            case "putLog": { // a log as another program (or an older version) would have left it: {folder?, text, props}
                JSONObject o = new JSONObject(body);
                String folder = null;
                for (JSONObject f : files.values()) if (f.optString("mimeType").endsWith("folder")) folder = f.getString("id");
                if (folder == null || o.optBoolean("newFolder")) {
                    folder = "d" + (++seq);
                    files.put(folder, new JSONObject().put("id", folder).put("name", "Kapás mentés").put("mimeType", "application/vnd.google-apps.folder").put("trashed", false));
                }
                String id = "f" + (++seq);
                files.put(id, new JSONObject().put("id", id).put("name", "fogasnaplo.json").put("trashed", false).put("parents", new JSONArray().put(folder)).put("appProperties", o.getJSONObject("props")));
                data.put(id, o.getString("text").getBytes(StandardCharsets.UTF_8));
                return id;
            }
            case "untrash": files.get(body).put("trashed", false); return "ok";
            case "state": {
                JSONArray a = new JSONArray();
                for (JSONObject f : files.values()) {
                    if (f.optString("id").startsWith("session-") || f.optString("mimeType").endsWith("folder")) continue;
                    JSONObject m = meta(f);
                    if (f.getString("name").endsWith(".json")) m.put("text", new String(data.get(f.getString("id")), StandardCharsets.UTF_8));
                    a.put(m);
                }
                return new JSONObject().put("files", a).put("history", history).toString();
            }
            default: throw new Exception(what);
        }
    }

    static void handle(HttpExchange x) throws java.io.IOException {
        try {
            byte[] raw = x.getRequestBody().readAllBytes();
            String path = x.getRequestURI().getPath(), body = new String(raw, StandardCharsets.UTF_8);
            x.getResponseHeaders().add("Access-Control-Allow-Origin", "*");
            if (path.startsWith("/phone/")) { String[] a = path.split("/"); send(x, 200, call(a[2], a[3], body)); return; }
            if (path.startsWith("/ctl/")) { send(x, 200, ctl(path.substring(5), body)); return; }
            // two phones at the same moment: neither has seen the other's log when it looked at Drive
            String other = "";
            synchronized (DriveHarness.class) {
                if (!hook.isEmpty() && path.startsWith("/upload/") && body.contains("fogasnaplo.json")) { other = hook; hook = ""; }
            }
            if (!other.isEmpty()) call(other, "sync", "");
            synchronized (DriveHarness.class) { drive(x, path, body, raw); }
        } catch (Exception e) {
            e.printStackTrace();
            send(x, 500, String.valueOf(e));
        }
    }

    public static void main(String[] a) throws Exception {
        port = Integer.parseInt(a[1]);
        root = Files.createTempDirectory(new File(a[0]).toPath(), "run").toFile();
        HttpServer s = HttpServer.create(new InetSocketAddress("127.0.0.1", port), 0);
        s.setExecutor(Executors.newCachedThreadPool(r -> { Thread t = new Thread(r); t.setDaemon(true); return t; }));
        s.createContext("/", DriveHarness::handle);
        s.start();
        System.out.println("ready");
        while (System.in.read() >= 0) {} // ends with the test that started it
        System.exit(0);
    }
}
