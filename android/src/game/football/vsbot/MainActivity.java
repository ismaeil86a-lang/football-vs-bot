package game.football.vsbot;

import android.app.Activity;
import android.app.AlertDialog;
import android.content.Intent;
import android.content.pm.ApplicationInfo;
import android.content.pm.PackageManager;
import android.graphics.Rect;
import android.net.Uri;
import android.os.Bundle;
import android.view.View;
import android.view.ViewGroup;
import android.view.ViewTreeObserver;
import android.view.WindowManager;
import android.webkit.ValueCallback;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import java.io.ByteArrayInputStream;
import java.io.IOException;
import java.util.Arrays;
import java.util.List;
import java.util.regex.Matcher;
import java.util.regex.Pattern;
import org.json.JSONObject;

/** Shows the game page from inside the app. Every file comes from the app itself. Only the account server, the server for online matches and the update check are asked over the internet. */
public class MainActivity extends Activity {
  static final String HOST = "appassets.androidplatform.net"; // Google keeps this name free for files inside an app
  static final String DOWNLOADS = "https://github.com/ismaeil86a-lang/football-vs-bot/releases/latest";
  static final List<String> NET = Arrays.asList("identitytoolkit.googleapis.com", "securetoken.googleapis.com", "firestore.googleapis.com", "api.github.com", "human-vs-bot.ismaeil86a.workers.dev");
  static final int OLDEST = 105; // the first Chrome that knows everything the page uses
  WebView web;
  static MainActivity now;
  Bridge bridge;
  boolean debug;

  /** Tells the page that something happened. Works from every thread. */
  void tell(String what, String data) {
    final String js = "window.fvbIn&&fvbIn(" + JSONObject.quote(what) + "," + JSONObject.quote(data == null ? "" : data) + ")";
    runOnUiThread(new Runnable() { @Override public void run() { if (web != null) web.evaluateJavascript(js, null); } });
  }

  @Override protected void onCreate(Bundle state) {
    super.onCreate(state);
    now = this;
    getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
    debug = (getApplicationInfo().flags & ApplicationInfo.FLAG_DEBUGGABLE) != 0; // only the test build
    if (debug) WebView.setWebContentsDebuggingEnabled(true);
    web = new WebView(this);
    web.setBackgroundColor(0xFF10333A);
    web.setOverScrollMode(View.OVER_SCROLL_NEVER);
    web.setHapticFeedbackEnabled(false);
    WebSettings s = web.getSettings();
    s.setJavaScriptEnabled(true);
    s.setDomStorageEnabled(true); // the save
    s.setMediaPlaybackRequiresUserGesture(false);
    s.setAllowFileAccess(false);
    s.setAllowContentAccess(false);
    s.setTextZoom(100);
    String ua = s.getUserAgentString();
    s.setUserAgentString(ua + " FootballVsBotAndroid/" + version());
    bridge = new Bridge(this);
    web.addJavascriptInterface(bridge, "fvbNative"); // only the page of this app is ever opened in here
    web.setWebViewClient(new Files());
    setContentView(web);
    web.getViewTreeObserver().addOnGlobalLayoutListener(new Keyboard());
    full();
    Matcher m = Pattern.compile("Chrome/(\\d+)").matcher(ua);
    if (m.find() && Integer.parseInt(m.group(1)) < OLDEST) old();
    else web.loadUrl("https://" + HOST + "/index.html");
  }

  /** The keyboard would lie over the page, because the game fills the whole screen. While it is open the page gets smaller. */
  class Keyboard implements ViewTreeObserver.OnGlobalLayoutListener {
    int was = -1;
    @Override public void onGlobalLayout() {
      if (web == null) return;
      Rect r = new Rect(); web.getWindowVisibleDisplayFrame(r);
      int[] at = new int[2]; web.getLocationOnScreen(at);
      int all = web.getRootView().getHeight(), h = all - r.bottom > all / 5 ? r.bottom - at[1] : -1;
      if (h == was) return;
      was = h; ViewGroup.LayoutParams p = web.getLayoutParams(); p.height = h; web.setLayoutParams(p); // -1: as tall as the screen
      if (h == -1) full();
    }
  }

  String version() {
    try { return getPackageManager().getPackageInfo(getPackageName(), 0).versionName; }
    catch (PackageManager.NameNotFoundException e) { return "0"; }
  }

  void old() {
    new AlertDialog.Builder(this).setTitle("One update is missing")
      .setMessage("The game needs a newer \"Android System WebView\". Open the Play Store, search for it, press Update, then start the game again.")
      .setCancelable(false).setPositiveButton("OK", new android.content.DialogInterface.OnClickListener() {
        @Override public void onClick(android.content.DialogInterface d, int w) { finish(); }
      }).show();
  }

  void full() {
    getWindow().getDecorView().setSystemUiVisibility(View.SYSTEM_UI_FLAG_IMMERSIVE_STICKY | View.SYSTEM_UI_FLAG_FULLSCREEN | View.SYSTEM_UI_FLAG_HIDE_NAVIGATION
      | View.SYSTEM_UI_FLAG_LAYOUT_STABLE | View.SYSTEM_UI_FLAG_LAYOUT_FULLSCREEN | View.SYSTEM_UI_FLAG_LAYOUT_HIDE_NAVIGATION);
  }

  String askedNotes;
  /** May the game show notifications? Android 13 and newer ask the player. */
  void askNotes(String id) {
    if (android.os.Build.VERSION.SDK_INT >= 33 && checkSelfPermission("android.permission.POST_NOTIFICATIONS") != PackageManager.PERMISSION_GRANTED) {
      askedNotes = id; requestPermissions(new String[] {"android.permission.POST_NOTIFICATIONS"}, 7);
    } else tell(id, Remind.allowed(this) ? "1" : "0");
  }
  @Override public void onRequestPermissionsResult(int code, String[] what, int[] said) {
    if (code != 7 || askedNotes == null) return;
    tell(askedNotes, said.length > 0 && said[0] == PackageManager.PERMISSION_GRANTED ? "1" : "0"); askedNotes = null;
  }

  @Override public void onWindowFocusChanged(boolean on) { super.onWindowFocusChanged(on); if (on) full(); }
  @Override protected void onPause() { web.evaluateJavascript("window.appPause&&appPause(1)", null); web.onPause(); super.onPause(); }
  @Override protected void onResume() { super.onResume(); web.onResume(); web.evaluateJavascript("window.appPause&&appPause(0)", null); }
  @Override protected void onDestroy() { if (now == this) now = null; bridge.close(); WebView w = web; web = null; w.destroy(); super.onDestroy(); }

  /** Back closes what is open or pauses the match. On the menu it leaves the game. */
  @Override public void onBackPressed() {
    web.evaluateJavascript("window.appBack?appBack():1", new ValueCallback<String>() {
      @Override public void onReceiveValue(String v) { if (!"0".equals(v)) moveTaskToBack(true); }
    });
  }

  class Files extends WebViewClient {
    @Override public WebResourceResponse shouldInterceptRequest(WebView v, WebResourceRequest r) {
      String p = r.getUrl().getPath();
      if (HOST.equals(r.getUrl().getHost()) && p != null && !p.contains("..")) try {
        String type = p.endsWith(".html") ? "text/html" : p.endsWith(".js") ? "text/javascript" : p.endsWith(".woff2") ? "font/woff2" : "application/octet-stream";
        return new WebResourceResponse(type, type.startsWith("text") ? "utf-8" : null, getAssets().open("app" + p));
      } catch (IOException e) { /* not in the app: the empty answer below */ }
      if ("https".equals(r.getUrl().getScheme()) && NET.contains(r.getUrl().getHost()) || debug && "127.0.0.1".equals(r.getUrl().getHost())) return null; // the only places the game may ask
      return new WebResourceResponse("text/plain", "utf-8", 404, "Not found", null, new ByteArrayInputStream(new byte[0]));
    }

    /* overrides the method that came with Android 7 */ public boolean shouldOverrideUrlLoading(WebView v, WebResourceRequest r) {
      if ("game-update".equals(r.getUrl().getScheme())) try { startActivity(new Intent(Intent.ACTION_VIEW, Uri.parse(DOWNLOADS))); } catch (RuntimeException e) { /* no browser */ }
      return !HOST.equals(r.getUrl().getHost());
    }
  }
}
