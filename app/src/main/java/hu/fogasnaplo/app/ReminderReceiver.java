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

import java.util.ArrayList;
import java.util.List;

/**
 * Reminders: closed seasons, good fishing days, challenges. The page works out the dates (it knows the rules) and hands over a list
 * (see Reminders); this posts each one when its time comes, one alarm at a time, and survives reboots.
 */
public class ReminderReceiver extends BroadcastReceiver {
    static final String ACTION = "hu.fogasnaplo.app.REMINDER";
    private static final long WINDOW = 10 * 60000; // the shortest one Android gives

    private static SharedPreferences prefs(Context c) { return c.getSharedPreferences("fogasnaplo", Context.MODE_PRIVATE); }

    static synchronized void save(Context c, String json) { // the page's thread; an alarm (main thread) must not write its older list over this one
        postDue(c, 0); // the alarm is inexact: one that is due but not shown yet is not in the page's new list any more
        prefs(c).edit().putString("reminders", json).apply();
        scheduleNext(c);
    }

    private static JSONArray load(Context c) {
        try { return new JSONArray(prefs(c).getString("reminders", "[]")); } catch (Exception e) { return new JSONArray(); }
    }

    static void scheduleNext(Context c) {
        AlarmManager am = (AlarmManager) c.getSystemService(Context.ALARM_SERVICE);
        long next = Reminders.next(load(c), System.currentTimeMillis());
        // Inexact is fine and needs no permission. Two alarms, the first to arrive shows the reminder: the one with a window comes within ten minutes
        // but not while the phone sleeps deeply, the other one wakes it up even then, but Android may hold it back for up to an hour.
        for (int i = 0; i < 2; i++) {
            PendingIntent pi = PendingIntent.getBroadcast(c, i, new Intent(c, ReminderReceiver.class).setAction(ACTION),
                    PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
            if (next == Long.MAX_VALUE) am.cancel(pi);
            else if (i == 0) am.setWindow(AlarmManager.RTC_WAKEUP, next, WINDOW, pi);
            else am.setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, next, pi);
        }
    }

    @Override
    public void onReceive(Context c, Intent intent) {
        String act = intent.getAction();
        boolean back = Intent.ACTION_BOOT_COMPLETED.equals(act) || Intent.ACTION_MY_PACKAGE_REPLACED.equals(act);
        if (!back && !ACTION.equals(act)) return;
        synchronized (ReminderReceiver.class) {
            postDue(c, 60000); // after a restart too: what fell due while the phone was off
            scheduleNext(c);
        }
        if (back) { PinnedCard.refresh(c); CommunityPoll.rearm(c); } // the always-on card and the community check come back
    }

    private static void postDue(Context c, long early) {
        JSONArray later = new JSONArray();
        List<JSONObject> due = new ArrayList<>();
        long now = System.currentTimeMillis();
        Reminders.split(load(c), now, early, due, later);
        if (due.isEmpty()) return;
        NotificationManager nm = (NotificationManager) c.getSystemService(Context.NOTIFICATION_SERVICE);
        PendingIntent open = PendingIntent.getActivity(c, 0, new Intent(c, MainActivity.class), PendingIntent.FLAG_IMMUTABLE);
        for (JSONObject r : due) {
            String[] ch = Reminders.channel(r);
            if (Build.VERSION.SDK_INT >= 26) nm.createNotificationChannel(new NotificationChannel(ch[0], ch[1], NotificationManager.IMPORTANCE_DEFAULT)); // an existing one keeps the user's settings
            Notification.Builder b = Build.VERSION.SDK_INT >= 26 ? new Notification.Builder(c, ch[0]) : new Notification.Builder(c);
            b.setSmallIcon(R.drawable.ic_stat_fish).setColor(0xFFFF7A45)
                    .setContentTitle(Reminders.title(r, now)).setContentText(r.optString("text"))
                    .setStyle(new Notification.BigTextStyle().bigText(r.optString("text")))
                    .setContentIntent(open).setAutoCancel(true);
            try { nm.notify(Reminders.id(r), b.build()); } catch (SecurityException ignored) {} // permission withdrawn
        }
        prefs(c).edit().putString("reminders", later.toString()).apply();
    }
}
