package game.football.vsbot;

import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.InetAddress;
import java.net.ServerSocket;
import java.net.Socket;
import java.nio.charset.StandardCharsets;

/** Gives google.html to the browser of this phone and waits for its answer. Only this phone can reach it, and only with the key in the link. */
class Google {
  static final int WAIT = 300000;
  final ServerSocket door;
  final String key = new java.math.BigInteger(130, new java.security.SecureRandom()).toString(32);
  final byte[] page;

  Google(byte[] page) throws IOException { this.page = page; door = new ServerSocket(0, 8, InetAddress.getByName("127.0.0.1")); }
  String link(String more) { return "http://localhost:" + door.getLocalPort() + "/?k=" + key + more; }
  void stop() { try { door.close(); } catch (IOException e) { /* closed already */ } }

  /** What Google said, or nothing if the player gave up. */
  String answer() {
    long end = System.currentTimeMillis() + WAIT;
    try {
      while (true) {
        door.setSoTimeout((int) Math.max(1, end - System.currentTimeMillis()));
        try (Socket s = door.accept()) { s.setSoTimeout(5000); String r = one(s); if (r != null) return r; }
        catch (java.net.SocketTimeoutException e) { if (System.currentTimeMillis() >= end) return ""; } // a browser may open a line and say nothing
        catch (IOException e) { if (door.isClosed()) return ""; }
      }
    } catch (IOException e) { return ""; } finally { stop(); }
  }

  String one(Socket s) throws IOException {
    InputStream in = s.getInputStream(); ByteArrayOutputStream b = new ByteArrayOutputStream(); int c;
    while (b.size() < 16000 && (c = in.read()) >= 0) { b.write(c); if (c == '\n' && b.toString("ISO-8859-1").endsWith("\r\n\r\n")) break; }
    String head = b.toString("ISO-8859-1"), what = head.split("\r\n", 2)[0];
    if (what.startsWith("GET /?k=" + key + "&")) { say(s, "200 OK", page); return null; }
    if (!what.startsWith("POST /done?k=" + key + " ")) { say(s, "404 Not Found", new byte[0]); return null; }
    java.util.regex.Matcher m = java.util.regex.Pattern.compile("(?i)\r\ncontent-length: *(\\d{1,5})\r\n").matcher(head);
    int n = m.find() ? Integer.parseInt(m.group(1)) : 0, at = 0, k; byte[] t = new byte[Math.min(n, 9000)];
    while (at < t.length && (k = in.read(t, at, t.length - at)) > 0) at += k;
    String id = new String(t, 0, at, StandardCharsets.US_ASCII);
    if (at != n || !id.matches("[\\w.-]{1,9000}")) { say(s, "400 Bad Request", new byte[0]); return null; }
    say(s, "200 OK", new byte[0]); return id;
  }

  static void say(Socket s, String code, byte[] body) throws IOException {
    OutputStream o = s.getOutputStream();
    o.write(("HTTP/1.1 " + code + "\r\nContent-Type: text/html; charset=utf-8\r\nCache-Control: no-store\r\nContent-Length: " + body.length + "\r\nConnection: close\r\n\r\n").getBytes(StandardCharsets.US_ASCII));
    o.write(body); o.flush();
  }
}
