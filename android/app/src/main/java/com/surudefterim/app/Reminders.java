package com.surudefterim.app;

import android.app.AlarmManager;
import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;

import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

/** Günlük görev bildirimleri. Yaklaşık zamanlı alarm kullanır; özel alarm izni istemez. */
public class Reminders extends BroadcastReceiver {
    private static final String CHANNEL = "tasks";
    private static final int MAX = 60;

    static synchronized void schedule(Context context, String json) {
        SharedPreferences prefs = context.getSharedPreferences("reminders", Context.MODE_PRIVATE);
        prefs.edit().putString("list", json).apply();
        AlarmManager alarms = context.getSystemService(AlarmManager.class);
        for (int i = 0; i < MAX; i++) alarms.cancel(pending(context, i, new Intent(context, Reminders.class)));
        try {
            JSONArray list = new JSONArray(json);
            for (int i = 0; i < Math.min(list.length(), MAX); i++) {
                JSONObject o = list.getJSONObject(i);
                long at = o.getLong("at");
                if (at <= System.currentTimeMillis()) continue;
                Intent intent = new Intent(context, Reminders.class)
                        .putExtra("title", o.getString("title"))
                        .putExtra("body", o.getString("body"));
                alarms.setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, at, pending(context, i, intent));
            }
        } catch (JSONException ignored) { }
    }

    private static PendingIntent pending(Context context, int id, Intent intent) {
        return PendingIntent.getBroadcast(context, id, intent,
                PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
    }

    @Override
    public void onReceive(Context context, Intent intent) {
        if (Intent.ACTION_BOOT_COMPLETED.equals(intent.getAction())
                || Intent.ACTION_MY_PACKAGE_REPLACED.equals(intent.getAction())) {
            schedule(context, context.getSharedPreferences("reminders", Context.MODE_PRIVATE).getString("list", "[]"));
            return;
        }
        String title = intent.getStringExtra("title");
        if (title == null) return;
        NotificationManager manager = context.getSystemService(NotificationManager.class);
        manager.createNotificationChannel(new NotificationChannel(
                CHANNEL, context.getString(R.string.app_name), NotificationManager.IMPORTANCE_DEFAULT));
        PendingIntent open = PendingIntent.getActivity(context, 0,
                new Intent(context, MainActivity.class).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_CLEAR_TOP),
                PendingIntent.FLAG_IMMUTABLE);
        Notification n = new Notification.Builder(context, CHANNEL)
                .setSmallIcon(R.drawable.ic_stat)
                .setContentTitle(title)
                .setContentText(intent.getStringExtra("body"))
                .setContentIntent(open)
                .setAutoCancel(true)
                .build();
        try {
            manager.notify((int) (System.currentTimeMillis() / 60000), n);
        } catch (SecurityException ignored) { }
    }
}
