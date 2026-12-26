package hu.fogasnaplo.app;

import android.app.AlarmManager;
import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.os.Build;

import org.json.JSONArray;
import org.json.JSONObject;

import java.io.ByteArrayOutputStream;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;

/**
 * Community notifications on the phone (opt-in: Profil → Közösségi fiók → "Értesítés a telefonra").
 * There is no push server: every ~3 hours, while the app is not on screen, an alarm wakes this receiver, which renews the
 * community session with its refresh token, asks the server for unread notifications newer than the last one shown,
 * and posts one local notification ("3 új értesítés a Közösségben"). Only the counts and the server's own short texts
 * are shown; nothing from the fishing log is sent.
 *
 * Refresh tokens are single use, so the session is shared with the page: the page hands over every new token
 * (setCommunityPoll), and before it renews the session itself it takes the newer one from here (communitySession).
 * While the app is on screen this receiver does nothing, so the two never renew at the same time.
 */
public class CommunityPoll extends BroadcastReceiver {
    static final String ACTION = "hu.fogasnaplo.app.COMMUNITY_POLL";
    static final String ACTION_OPEN = "hu.fogasnaplo.app.COMMUNITY_NOTES";
    private static final String CHANNEL = "kozosseg";
    private static final int NOTIF = 7401;
    private static final long EVERY = 3 * 3600 * 1000L;

    private static SharedPreferences prefs(Context c) { return c.getSharedPreferences("kozosseg", Context.MODE_PRIVATE); }

    /** From the page: {on, url, key, refresh, saved, lastId?}. on:false (or no refresh token) stops it and forgets the session. */
    static void set(Context c, String json) {
        JSONObject o;
        try { o = new JSONObject(json); } catch (Exception e) { return; }
        SharedPreferences p = prefs(c);
        boolean on = o.optBoolean("on") && !o.optString("refresh").isEmpty() && o.optString("url").startsWith("https://");
        if (!on) { p.edit().clear().apply(); schedule(c, false); cancelShown(c); return; }
        long saved = o.optLong("saved");
        SharedPreferences.Editor e = p.edit().putBoolean("on", true).putString("url", o.optString("url")).putString("key", o.optString("key"));
        // the page's token wins only when it is at least as new as the one renewed here
        if (saved >= p.getLong("saved", 0)) e.putString("refresh", o.optString("refresh")).putLong("saved", saved);
        if (o.has("lastId")) e.putLong("lastId", Math.max(p.getLong("lastId", 0), o.optLong("lastId")));
        e.apply();
        schedule(c, true);
    }

    /** For the page: the session renewed here, if any: {refresh, saved}, or "{}". */
    static String session(Context c) {
        SharedPreferences p = prefs(c);
        try {
            if (!p.getBoolean("on", false)) return "{}";
            return new JSONObject().put("refresh", p.getString("refresh", "")).put("saved", p.getLong("saved", 0)).toString();
        } catch (Exception e) { return "{}"; }
    }

    static void cancelShown(Context c) {
        NotificationManager nm = (NotificationManager) c.getSystemService(Context.NOTIFICATION_SERVICE);
        if (nm != null) nm.cancel(NOTIF);
    }

    private static PendingIntent alarm(Context c) {
        return PendingIntent.getBroadcast(c, 74, new Intent(c, CommunityPoll.class).setAction(ACTION),
                PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
    }

    static void schedule(Context c, boolean on) {
        AlarmManager am = (AlarmManager) c.getSystemService(Context.ALARM_SERVICE);
        if (am == null) return;
        if (!on) { am.cancel(alarm(c)); return; }
        am.set(AlarmManager.RTC, System.currentTimeMillis() + EVERY, alarm(c)); // inexact: the system may batch it, which is fine
    }

    /** Boot and app update bring the alarm back. */
    static void rearm(Context c) { if (prefs(c).getBoolean("on", false)) schedule(c, true); }

    @Override
    public void onReceive(Context c, Intent intent) {
        if (!prefs(c).getBoolean("on", false)) return;
        schedule(c, true);
        if (MainActivity.live != null) return; // the page is on screen and talks to the server itself
        final Context app = c.getApplicationContext();
        final PendingResult done = goAsync();
        new Thread(() -> { try { check(app); } catch (Exception ignored) {} finally { done.finish(); } }).start();
    }

    private static void check(Context c) throws Exception {
        SharedPreferences p = prefs(c);
        String url = p.getString("url", ""), key = p.getString("key", ""), refresh = p.getString("refresh", "");
        if (url.isEmpty() || refresh.isEmpty()) return;
        // 1. a fresh access token (the refresh token is replaced, so keep the new one at once)
        Res r = http("POST", url + "/auth/v1/token?grant_type=refresh_token", key, null, new JSONObject().put("refresh_token", refresh).toString());
        if (r.code == 400 || r.code == 401 || r.code == 403) { p.edit().clear().apply(); schedule(c, false); return; } // signed out elsewhere: stop quietly
        if (r.code / 100 != 2) return; // offline or server trouble: try again next time
        JSONObject t = new JSONObject(r.body);
        String access = t.optString("access_token"), next = t.optString("refresh_token");
        if (access.isEmpty() || next.isEmpty()) return;
        p.edit().putString("refresh", next).putLong("saved", System.currentTimeMillis()).commit(); // on the disk before anything else: the old token is used up
        // 2. unread notifications newer than the last one shown
        long last = p.getLong("lastId", 0);
        Res n = http("GET", url + "/rest/v1/notifications?select=id,kind,text&read_at=is.null&id=gt." + last + "&order=id.desc&limit=20", key, access, null);
        if (n.code / 100 != 2) return;
        JSONArray a = new JSONArray(n.body);
        if (a.length() == 0) return;
        long max = last;
        for (int i = 0; i < a.length(); i++) max = Math.max(max, a.getJSONObject(i).optLong("id"));
        p.edit().putLong("lastId", max).apply();
        show(c, a);
    }

    private static String line(JSONObject o) {
        String text = o.isNull("text") ? "" : o.optString("text");
        if (!text.isEmpty() && Character.isUpperCase(text.codePointAt(0))) return text; // a sentence of its own; the others come after a name, which is not known here
        switch (o.optString("kind")) {
            case "follow": return text.isEmpty() ? "Új követőd van." : "Elfogadták a követési kérelmedet.";
            case "follow_request": return "Valaki követni szeretne.";
            case "like": return "Kedvelték egy bejegyzésedet.";
            case "comment": return "Hozzászóltak egy bejegyzésedhez.";
            case "followed_post": return "Egy követett horgász új bejegyzést írt.";
            case "invite": return "Meghívtak egy csoportba.";
            default: return "Új értesítés a Közösségben.";
        }
    }

    private static void show(Context c, JSONArray a) {
        NotificationManager nm = (NotificationManager) c.getSystemService(Context.NOTIFICATION_SERVICE);
        if (nm == null) return;
        if (Build.VERSION.SDK_INT >= 26 && nm.getNotificationChannel(CHANNEL) == null) {
            NotificationChannel ch = new NotificationChannel(CHANNEL, "Közösség", NotificationManager.IMPORTANCE_DEFAULT);
            ch.setDescription("Új követő, kedvelés, hozzászólás a Kapás Közösségben (kb. 3 óránként nézi meg).");
            nm.createNotificationChannel(ch);
        }
        int n = a.length();
        String title = n == 1 ? "Kapás Közösség" : n + " új értesítés a Közösségben";
        Notification.InboxStyle inbox = new Notification.InboxStyle();
        for (int i = 0; i < Math.min(5, n); i++) inbox.addLine(line(a.optJSONObject(i)));
        Intent open = new Intent(c, MainActivity.class).setAction(ACTION_OPEN).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
        Notification.Builder b = Build.VERSION.SDK_INT >= 26 ? new Notification.Builder(c, CHANNEL) : new Notification.Builder(c);
        b.setSmallIcon(R.drawable.ic_stat_fish).setColor(0xFF2F4A3A)
                .setContentTitle(title).setContentText(line(a.optJSONObject(0))).setStyle(inbox).setNumber(n)
                .setAutoCancel(true).setCategory(Notification.CATEGORY_SOCIAL)
                .setContentIntent(PendingIntent.getActivity(c, 75, open, PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT));
        try { nm.notify(NOTIF, b.build()); } catch (SecurityException ignored) {} // notifications not allowed
    }

    private static final class Res { int code; String body = ""; }

    private static Res http(String method, String url, String key, String bearer, String body) {
        Res r = new Res();
        HttpURLConnection h = null;
        try {
            h = (HttpURLConnection) new URL(url).openConnection();
            h.setConnectTimeout(10000); h.setReadTimeout(10000); h.setRequestMethod(method);
            h.setRequestProperty("apikey", key);
            if (bearer != null) h.setRequestProperty("Authorization", "Bearer " + bearer);
            if (body != null) {
                h.setDoOutput(true); h.setRequestProperty("Content-Type", "application/json");
                try (OutputStream o = h.getOutputStream()) { o.write(body.getBytes(StandardCharsets.UTF_8)); }
            }
            r.code = h.getResponseCode();
            InputStream in = r.code < 400 ? h.getInputStream() : h.getErrorStream();
            if (in != null) {
                ByteArrayOutputStream out = new ByteArrayOutputStream(); byte[] buf = new byte[8192]; int k;
                while ((k = in.read(buf)) > 0 && out.size() < 256 * 1024) out.write(buf, 0, k);
                in.close(); r.body = out.toString("UTF-8");
            }
        } catch (Exception e) { r.code = 0; }
        finally { if (h != null) h.disconnect(); }
        return r;
    }
}
