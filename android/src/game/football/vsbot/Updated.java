package game.football.vsbot;

import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.content.pm.PackageInstaller;

/** Android's answer about an update: first it wants the player's yes. */
public class Updated extends BroadcastReceiver {
  @Override public void onReceive(Context c, Intent i) {
    int s = i.getIntExtra(PackageInstaller.EXTRA_STATUS, PackageInstaller.STATUS_FAILURE);
    MainActivity app = MainActivity.now;
    if (s == PackageInstaller.STATUS_PENDING_USER_ACTION) {
      Intent ask = i.getParcelableExtra(Intent.EXTRA_INTENT);
      if (ask != null) try { (app != null ? app : c).startActivity(app != null ? ask : ask.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)); return; } catch (RuntimeException e) { /* told below */ }
    } else if (s == PackageInstaller.STATUS_SUCCESS) return;
    if (app != null) app.tell("installed", s == PackageInstaller.STATUS_FAILURE_ABORTED ? "stopped" : "no");
  }
}
