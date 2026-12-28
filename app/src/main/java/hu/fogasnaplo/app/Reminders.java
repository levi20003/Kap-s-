package hu.fogasnaplo.app;

import org.json.JSONArray;
import org.json.JSONObject;

import java.util.List;

/**
 * What the stored reminders mean at a given moment. The page hands them over as {at, title, text} and, where it matters:
 * k (the notification channel), end (until when it is still worth showing), late + lateAt (another title from that moment on:
 * "Holnaptól tilalom" is no longer true the next day). Nothing of Android in here, so tests/native.test.js can run it.
 */
final class Reminders {
    private static final long STALE = 12 * 3600 * 1000L; // the phone was off: an older one is skipped, unless it says how long it is good for

    private Reminders() {}

    /** Sorts the list into due (to be shown now, or in "early" ms) and later. Broken ones and those out of date are dropped. */
    static void split(JSONArray all, long now, long early, List<JSONObject> due, JSONArray later) {
        for (int i = 0; i < all.length(); i++) {
            JSONObject r = all.optJSONObject(i);
            if (r == null || r.optLong("at") <= 0) continue;
            long at = r.optLong("at");
            if (at > now + early) later.put(r);
            else if (now <= r.optLong("end", at + STALE)) due.add(r);
        }
    }

    /** When to wake up next; Long.MAX_VALUE when nothing is left. */
    static long next(JSONArray all, long now) {
        long next = Long.MAX_VALUE;
        for (int i = 0; i < all.length(); i++) {
            JSONObject r = all.optJSONObject(i);
            long at = r == null ? 0 : r.optLong("at");
            if (at > now && at < next) next = at;
        }
        return next;
    }

    /** The notification's id. Two reminders often fall on the same minute (a closed season and a tip for the evening): both must stay. */
    static int id(JSONObject r) { return (int) (r.optLong("at") / 60000) * 31 + r.optString("title").hashCode(); }

    static String title(JSONObject r, long now) { return r.has("late") && now >= r.optLong("lateAt") ? r.optString("late") : r.optString("title"); }

    /** {channel id, its name in the phone's settings}: the closed seasons can stay on while the rest is switched off there. */
    static String[] channel(JSONObject r) {
        switch (r.optString("k")) {
            case "ido": return new String[]{"horgaszido", "Jó horgászidő, sorozat"};
            case "kihivas": return new String[]{"kihivas", "Kihívások, heti összefoglaló"};
            default: return new String[]{"tilalom", "Tilalmi idők, naplóleadás, papírok"};
        }
    }
}
