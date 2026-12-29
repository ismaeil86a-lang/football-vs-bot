package game.football.vsbot;

import android.app.PendingIntent;
import android.content.Context;
import android.content.Intent;
import android.content.pm.PackageInstaller;
import android.net.wifi.WifiManager;
import android.os.Build;
import android.webkit.JavascriptInterface;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;

/** What the page can ask the phone for: the save on the disk, a match on the same network, and an update. */
public class Bridge {
  static final String FILES = "https://github.com/ismaeil86a-lang/football-vs-bot/releases/download/v";
  static final long BIGGEST = 300L << 20;
  final MainActivity app;
  final Lan lan;
  WifiManager.MulticastLock ears; // without it many phones do not hear a question to the whole network
  volatile boolean busy;

  Bridge(MainActivity app) {
    this.app = app;
    lan = new Lan(new Lan.Tell() { @Override public void tell(String what, String data) { if (what.equals("end")) listen(false); Bridge.this.app.tell(what, data); } });
  }
  void close() { new Thread() { @Override public void run() { lan.leave(); } }.start(); listen(false); }

  synchronized void listen(boolean on) {
    if (on && ears == null) try {
      ears = ((WifiManager) app.getApplicationContext().getSystemService(Context.WIFI_SERVICE)).createMulticastLock("fvb"); ears.setReferenceCounted(false); ears.acquire();
    } catch (RuntimeException e) { ears = null; }
    else if (!on && ears != null) { try { ears.release(); } catch (RuntimeException e) { /* gone already */ } ears = null; }
  }

  @JavascriptInterface public String version() { return app.version(); }

  @JavascriptInterface public void leave() { app.runOnUiThread(new Runnable() { @Override public void run() { app.finishAndRemoveTask(); } }); }

  // ---- the save. The old file stays until the new one is complete
  @JavascriptInterface public synchronized String load() {
    for (String n : new String[] {"save.json", "save.json.bak"}) {
      File f = new File(app.getFilesDir(), n);
      if (f.length() > 0) try (FileInputStream in = new FileInputStream(f)) {
        byte[] b = new byte[(int) f.length()]; int at = 0, k; while (at < b.length && (k = in.read(b, at, b.length - at)) > 0) at += k;
        String t = new String(b, 0, at, StandardCharsets.UTF_8); new org.json.JSONObject(t); return t;
      } catch (Exception e) { /* the copy is next */ }
    }
    return "";
  }
  @JavascriptInterface public synchronized boolean save(String text) {
    if (text == null || text.length() > 1000000) return false;
    File d = app.getFilesDir(), f = new File(d, "save.json"), t = new File(d, "save.json.tmp"), b = new File(d, "save.json.bak");
    try (FileOutputStream o = new FileOutputStream(t)) { o.write(text.getBytes(StandardCharsets.UTF_8)); o.getFD().sync(); } catch (Exception e) { return false; }
    if (f.exists()) f.renameTo(b);
    return t.renameTo(f);
  }

  // ---- the daily reminder
  @JavascriptInterface public void notifyPlan(String list) { if (list != null && list.length() < 20000) Remind.keep(app, list); }
  @JavascriptInterface public void notifyAsk(final String id) { app.runOnUiThread(new Runnable() { @Override public void run() { app.askNotes("r" + id); } }); }
  @JavascriptInterface public void notifyNow() { if (app.debug) Remind.show(app, "test note", "from the test"); }

  // ---- a match with somebody on the same network
  @JavascriptInterface public void lanHost(final String id) { new Thread() { @Override public void run() { listen(true); String r = lan.host(); if (r.startsWith("!")) listen(false); app.tell("r" + id, r); } }.start(); }
  @JavascriptInterface public void lanJoin(final String id, final String code) { new Thread() { @Override public void run() { app.tell("r" + id, lan.join(code)); } }.start(); }
  @JavascriptInterface public void lanLeave() { lan.leave(); listen(false); }
  @JavascriptInterface public void lanSend(String text) { if (text != null) lan.send(text); }

  // ---- a login with Google. Google allows it only in a real browser, so the page is opened there
  volatile Google google;
  @JavascriptInterface public void googleStop() { Google g = google; if (g != null) g.stop(); }
  @JavascriptInterface public void google(final String id, final String more) {
    googleStop();
    new Thread() { @Override public void run() {
      String r = "!gopen";
      try {
        java.io.ByteArrayOutputStream b = new java.io.ByteArrayOutputStream(); byte[] q = new byte[8192];
        try (InputStream in = app.getAssets().open("app/google.html")) { for (int n; (n = in.read(q)) > 0; ) b.write(q, 0, n); }
        Google g = google = new Google(b.toByteArray());
        try { app.startActivity(new Intent(Intent.ACTION_VIEW, android.net.Uri.parse(g.link(more)))); r = g.answer(); if (r.isEmpty()) r = "!gstop"; } finally { g.stop(); }
      } catch (Exception e) { /* no browser on this phone */ }
      app.tell("r" + id, r);
    } }.start();
  }

  // ---- a picture for the other apps of the phone. It lies in the cache, and only the app the player picks may read it
  @JavascriptInterface public void share(final String png, final String text) {
    if (png == null || png.length() > 12000000) return;
    new Thread() { @Override public void run() {
      try {
        try (FileOutputStream o = new FileOutputStream(Picture.file(app))) { o.write(android.util.Base64.decode(png, android.util.Base64.DEFAULT)); }
        android.net.Uri u = android.net.Uri.parse("content://" + app.getPackageName() + ".picture/rusty-striker.png");
        final android.content.Intent i = new android.content.Intent(android.content.Intent.ACTION_SEND).setType("image/png").putExtra(android.content.Intent.EXTRA_STREAM, u).putExtra(android.content.Intent.EXTRA_TEXT, text == null ? "" : text).addFlags(android.content.Intent.FLAG_GRANT_READ_URI_PERMISSION);
        i.setClipData(android.content.ClipData.newRawUri("", u));
        final android.content.Intent c = android.content.Intent.createChooser(i, null).addFlags(android.content.Intent.FLAG_GRANT_READ_URI_PERMISSION);
        app.runOnUiThread(new Runnable() { @Override public void run() { try { app.startActivity(c); } catch (RuntimeException e) { app.tell("share", "0"); } } });
      } catch (Exception e) { app.tell("share", "0"); }
    } }.start();
  }

  // ---- an update. Android itself checks that it is signed with the same key, and asks the player
  File apk() { return new File(app.getCacheDir(), "update.apk"); }

  @JavascriptInterface public void updateGet(final String version, final String test) {
    if (busy || version == null || !version.matches("\\d{1,3}\\.\\d{1,3}\\.\\d{1,3}")) return;
    busy = true;
    new Thread() { @Override public void run() {
      HttpURLConnection c = null;
      try {
        c = (HttpURLConnection) new URL(app.debug && test != null && !test.isEmpty() ? test : FILES + version + "/Rusty-Striker-" + version + ".apk").openConnection();
        c.setConnectTimeout(12000); c.setReadTimeout(20000);
        if (c.getResponseCode() != 200) throw new Exception("answer " + c.getResponseCode());
        long all = c.getContentLength(), got = 0; int last = -1; byte[] b = new byte[1 << 16];
        try (InputStream in = c.getInputStream(); OutputStream o = new FileOutputStream(apk())) {
          for (int n; (n = in.read(b)) > 0; ) {
            o.write(b, 0, n); got += n; if (got > BIGGEST) throw new Exception("too big");
            int now = all > 0 ? (int) (got * 100 / all) : 0; if (now != last) app.tell("progress", String.valueOf(last = now));
          }
        }
        if (got == 0 || all > 0 && got != all) throw new Exception("cut off");
        app.tell("got", "1");
      } catch (Exception e) { apk().delete(); app.tell("got", ""); } finally { busy = false; if (c != null) c.disconnect(); }
    } }.start();
  }

  @JavascriptInterface public void updateInstall() {
    new Thread() { @Override public void run() {
      PackageInstaller.Session s = null;
      try {
        PackageInstaller pi = app.getPackageManager().getPackageInstaller();
        PackageInstaller.SessionParams p = new PackageInstaller.SessionParams(PackageInstaller.SessionParams.MODE_FULL_INSTALL);
        p.setAppPackageName(app.getPackageName());
        int id = pi.createSession(p); s = pi.openSession(id);
        try (InputStream in = new FileInputStream(apk()); OutputStream o = s.openWrite("game", 0, apk().length())) {
          byte[] b = new byte[1 << 16]; for (int n; (n = in.read(b)) > 0; ) o.write(b, 0, n); s.fsync(o);
        }
        int flags = PendingIntent.FLAG_UPDATE_CURRENT | (Build.VERSION.SDK_INT >= 31 ? 1 << 25 : 0); // Android writes its answer into it
        s.commit(PendingIntent.getBroadcast(app, id, new Intent(app, Updated.class), flags).getIntentSender());
      } catch (Exception e) { if (s != null) s.abandon(); app.tell("installed", "no"); }
    } }.start();
  }
}
