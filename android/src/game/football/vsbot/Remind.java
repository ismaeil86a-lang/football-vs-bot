package game.football.vsbot;

import android.app.AlarmManager;
import android.app.Notification;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.os.Build;
import org.json.JSONArray;
import org.json.JSONObject;

/** The daily reminder. The page says what and when, the phone keeps the list and wakes this up at those times. Nothing is asked from the internet. */
public class Remind extends BroadcastReceiver {
  static final int MOST = 20;

  @Override public void onReceive(Context c, Intent i) {
    if (i.hasExtra("title")) show(c, i.getStringExtra("title"), i.getStringExtra("text"));
    else plan(c, prefs(c).getString("list", "[]")); // the phone was switched on, or the game was updated: alarms are gone then
  }

  static SharedPreferences prefs(Context c) { return c.getSharedPreferences("remind", Context.MODE_PRIVATE); }

  static void keep(Context c, String list) { prefs(c).edit().putString("list", list).apply(); plan(c, list); }

  static void plan(Context c, String list) {
    AlarmManager alarms = (AlarmManager) c.getSystemService(Context.ALARM_SERVICE);
    try {
      JSONArray a = new JSONArray(list);
      for (int n = 0; n < MOST; n++) {
        Intent i = new Intent(c, Remind.class);
        JSONObject o = a.optJSONObject(n);
        long t = o == null ? 0 : o.optLong("t");
        if (t > System.currentTimeMillis()) i.putExtra("title", o.optString("title")).putExtra("text", o.optString("text"));
        PendingIntent p = PendingIntent.getBroadcast(c, n, i, PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
        if (t > System.currentTimeMillis()) alarms.set(AlarmManager.RTC, t, p); else alarms.cancel(p);
      }
    } catch (Exception e) { /* no reminders then */ }
  }

  static boolean allowed(Context c) {
    if (Build.VERSION.SDK_INT < 24) return true;
    try { return (Boolean) NotificationManager.class.getMethod("areNotificationsEnabled").invoke(c.getSystemService(Context.NOTIFICATION_SERVICE)); }
    catch (Exception e) { return true; }
  }

  static void show(Context c, String title, String text) {
    try {
      NotificationManager m = (NotificationManager) c.getSystemService(Context.NOTIFICATION_SERVICE);
      Notification.Builder b = new Notification.Builder(c).setSmallIcon(c.getResources().getIdentifier("bell", "drawable", c.getPackageName())).setContentTitle(title).setContentText(text)
        .setStyle(new Notification.BigTextStyle().bigText(text)).setAutoCancel(true)
        .setContentIntent(PendingIntent.getActivity(c, 0, new Intent(c, MainActivity.class), PendingIntent.FLAG_IMMUTABLE));
      if (Build.VERSION.SDK_INT >= 26) { // a channel came with Android 8. Asked for by name, so that the app also builds with older tools
        Class<?> channel = Class.forName("android.app.NotificationChannel");
        Object ch = channel.getConstructor(String.class, CharSequence.class, int.class).newInstance("remind", "Reminders", 3);
        NotificationManager.class.getMethod("createNotificationChannel", channel).invoke(m, ch);
        Notification.Builder.class.getMethod("setChannelId", String.class).invoke(b, "remind");
      }
      m.notify(1, b.build());
    } catch (Exception e) { /* not allowed, or an unusual phone */ }
  }
}
