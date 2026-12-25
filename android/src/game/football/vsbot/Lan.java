package game.football.vsbot;

import java.io.ByteArrayOutputStream;
import java.io.DataInputStream;
import java.io.OutputStream;
import java.net.DatagramPacket;
import java.net.DatagramSocket;
import java.net.Inet4Address;
import java.net.InetAddress;
import java.net.InetSocketAddress;
import java.net.InterfaceAddress;
import java.net.NetworkInterface;
import java.net.ServerSocket;
import java.net.Socket;
import java.net.SocketTimeoutException;
import java.nio.ByteBuffer;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.SecureRandom;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.Collections;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Set;
import java.util.concurrent.LinkedBlockingQueue;
import java.util.concurrent.TimeUnit;
import javax.crypto.Cipher;
import javax.crypto.Mac;
import javax.crypto.spec.GCMParameterSpec;
import javax.crypto.spec.SecretKeySpec;

/**
 * A match with somebody on the same network: the same language as lan.js in the Windows game, so a phone can play against a computer.
 * The room code is random and holds no address, and everything after the first question is encrypted with a key made from it.
 */
public class Lan {
  /** What happens in the room: "up", "text" and "end". Called from a background thread. */
  public interface Tell { void tell(String what, String data); }

  static final String LETTERS = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"; // no 0 O 1 I
  static final int SIZE = 6, MOST = 1 << 16, PATIENCE = 9000, PORT = 47811;
  static final byte[] TAG = "FVBLAN1".getBytes(StandardCharsets.US_ASCII);
  static final SecureRandom RANDOM = new SecureRandom();

  final Tell tell;
  final Object lock = new Object();
  int room = 0; // goes up when a room closes. Work that belongs to an older one stops
  Line line;
  final List<Runnable> shut = new ArrayList<>();

  public Lan(Tell tell) { this.tell = tell; }

  /** Opens a room. Gives back its code, or "!" and the reason. Takes a moment: not for the main thread. */
  public String host() {
    leave();
    final int me = now();
    try {
      StringBuilder b = new StringBuilder();
      for (int i = 0; i < SIZE; i++) b.append(LETTERS.charAt(RANDOM.nextInt(32)));
      final byte[] keys = keys(b.toString()), id = Arrays.copyOf(keys, 16), key = Arrays.copyOfRange(keys, 16, 48);
      final ServerSocket srv = new ServerSocket();
      if (!keep(me, new Runnable() { @Override public void run() { quiet(srv); } })) return "!closed";
      srv.bind(new InetSocketAddress("0.0.0.0", 0));
      final DatagramSocket ear = new DatagramSocket(null);
      if (!keep(me, new Runnable() { @Override public void run() { ear.close(); } })) return "!closed";
      ear.setReuseAddress(true); ear.setBroadcast(true); ear.bind(new InetSocketAddress("0.0.0.0", PORT));
      go(new Runnable() { @Override public void run() { // question: tag, room, 12 random bytes. Answer: tag, the same 12 bytes, the port in encrypted form
        byte[] in = new byte[256];
        while (me == now()) try {
          DatagramPacket p = new DatagramPacket(in, in.length); ear.receive(p); int t = TAG.length;
          if (p.getLength() != t + 28 || !Arrays.equals(Arrays.copyOf(in, t), TAG) || !MessageDigest.isEqual(Arrays.copyOfRange(in, t, t + 16), id) || !near(p.getAddress())) continue;
          byte[] iv = Arrays.copyOfRange(in, t + 16, t + 28), out = join(TAG, iv, seal(key, iv, String.valueOf(srv.getLocalPort()).getBytes(StandardCharsets.US_ASCII)));
          ear.send(new DatagramPacket(out, out.length, p.getSocketAddress()));
        } catch (Exception e) { if (ear.isClosed()) return; }
      } });
      final int[] waiting = {0};
      go(new Runnable() { @Override public void run() { 
        while (me == now()) try {
          final Socket s = srv.accept();
          synchronized (lock) { if (line != null || waiting[0] > 3 || !near(s.getInetAddress())) { quiet(s); continue; } waiting[0]++; }
          go(new Runnable() { @Override public void run() { try { new Line(s, key, true, me).read(); } finally { synchronized (lock) { waiting[0]--; } } } });
        } catch (Exception e) { if (srv.isClosed()) return; }
      } });
      return me == now() ? b.toString() : "!closed";
    } catch (Exception e) { if (me == now()) leave(); return "!port"; }
  }

  /** Goes into a room. Gives back "" when the two are connected, or "!" and the reason. */
  public String join(String text) {
    String code = text.toUpperCase(java.util.Locale.ROOT).replaceAll("[^A-Z0-9]", "");
    if (!code.matches("[" + LETTERS + "]{" + SIZE + "}")) return "!code";
    leave();
    int me = now();
    try {
      byte[] keys = keys(code), id = Arrays.copyOf(keys, 16), key = Arrays.copyOfRange(keys, 16, 48);
      InetSocketAddress found = null;
      final DatagramSocket s = new DatagramSocket();
      if (!keep(me, new Runnable() { @Override public void run() { s.close(); } })) return "!closed";
      s.setBroadcast(true); s.setSoTimeout(600);
      byte[] iv = new byte[12], in = new byte[256]; RANDOM.nextBytes(iv);
      byte[] q = join(TAG, id, iv); int t = TAG.length;
      for (int turn = 0; turn < 10 && found == null && me == now(); turn++) {
        for (InetAddress to : everybody()) try { s.send(new DatagramPacket(q, q.length, to, PORT)); } catch (Exception e) { /* a network without broadcast */ }
        long end = System.nanoTime() + 600_000_000L;
        while (found == null && System.nanoTime() < end) try {
          DatagramPacket p = new DatagramPacket(in, in.length); s.receive(p);
          if (p.getLength() < t + 29 || !Arrays.equals(Arrays.copyOf(in, t), TAG) || !Arrays.equals(Arrays.copyOfRange(in, t, t + 12), iv) || !near(p.getAddress())) continue;
          int port = Integer.parseInt(new String(open(key, iv, Arrays.copyOfRange(in, t + 12, p.getLength())), StandardCharsets.US_ASCII));
          if (port > 0 && port < 65536) found = new InetSocketAddress(p.getAddress(), port);
        } catch (SocketTimeoutException e) { break; } catch (Exception e) { if (s.isClosed()) break; }
      }
      s.close();
      if (me != now()) return "!closed";
      if (found == null) return "!nobody";
      final Socket k = new Socket();
      if (!keep(me, new Runnable() { @Override public void run() { synchronized (lock) { if (line != null && line.sock == k) return; } quiet(k); } })) return "!closed";
      try { k.connect(found, 5000); } catch (Exception e) { return "!wall"; }
      final Line l = new Line(k, key, false, me);
      go(new Runnable() { @Override public void run() { l.read(); } });
      synchronized (l) { while (!l.up && !l.dead) l.wait(200); }
      return l.up ? "" : me != now() ? "!closed" : l.why.equals("quiet") ? "!wall" : "!full";
    } catch (Exception e) { return me == now() ? "!nobody" : "!closed"; }
  }

  public void leave() {
    Line l; List<Runnable> f;
    synchronized (lock) { room++; l = line; line = null; f = new ArrayList<>(shut); shut.clear(); }
    if (l != null) l.bye();
    for (Runnable r : f) try { r.run(); } catch (Exception e) { /* closed already */ }
  }

  public void send(String text) { Line l; synchronized (lock) { l = line; } if (l != null && text.length() < MOST - 64) l.put(text); }

  int now() { synchronized (lock) { return room; } }
  /** Remembers how to close something, or closes it at once when the room is gone. */
  boolean keep(int me, Runnable f) { synchronized (lock) { if (me == room) { shut.add(f); return true; } } f.run(); return false; }
  static void go(Runnable f) { Thread t = new Thread(f, "lan"); t.setDaemon(true); t.start(); }
  static void quiet(java.io.Closeable c) { try { c.close(); } catch (Exception e) { /* closed already */ } }

  /** One encrypted line. Both sides send 16 random bytes first, so no recording can be played back. */
  class Line {
    final Socket sock; final byte[] key; final boolean host; final int me;
    final LinkedBlockingQueue<byte[]> out = new LinkedBlockingQueue<>(4000); // written by a thread of its own, so the game never waits for the network
    volatile boolean up, dead, leaving; volatile String why = "";
    Line(Socket sock, byte[] key, boolean host, int me) { this.sock = sock; this.key = key; this.host = host; this.me = me; }

    void put(String text) { if (!dead && !out.offer(text.getBytes(StandardCharsets.UTF_8))) end("lost"); }
    void bye() { if (dead) return; out.offer("{\"t\":\"bye\"}".getBytes(StandardCharsets.UTF_8)); leaving = true; out.offer(new byte[0]); }

    void end(String reason) {
      boolean mine;
      synchronized (this) { if (dead) return; dead = true; why = reason; notifyAll(); }
      quiet(sock);
      synchronized (lock) { mine = line == this; if (mine) line = null; }
      if (mine) tell.tell("end", reason);
    }

    void write(byte[] k) {
      long n = 0;
      try {
        OutputStream o = sock.getOutputStream();
        while (!dead) {
          byte[] t = out.poll(2, TimeUnit.SECONDS); if (t == null) t = new byte[0]; // an empty word now and then shows that this side is still there
          byte[] d = seal(k, iv(host ? 1 : 2, n++), t);
          o.write(ByteBuffer.allocate(4 + d.length).putInt(d.length).put(d).array());
          if (leaving && out.isEmpty()) { sock.shutdownOutput(); Thread.sleep(400); dead = true; quiet(sock); }
        }
      } catch (Exception e) { end("lost"); }
    }

    void read() {
      try {
        sock.setTcpNoDelay(true); sock.setSoTimeout(5000);
        byte[] mine = new byte[16], theirs = new byte[16]; RANDOM.nextBytes(mine);
        sock.getOutputStream().write(mine);
        DataInputStream in = new DataInputStream(new java.io.BufferedInputStream(sock.getInputStream(), MOST)); in.readFully(theirs);
        final byte[] k = hkdf(key, host ? join(mine, theirs) : join(theirs, mine), "match");
        out.offer(new byte[0]); go(new Runnable() { @Override public void run() { write(k); } });
        for (long n = 0; !dead; n++) {
          int len = in.readInt(); if (len < 16 || len > MOST) { end("bad"); return; }
          byte[] d = new byte[len]; in.readFully(d);
          String t;
          try { t = new String(open(k, iv(host ? 2 : 1, n), d), StandardCharsets.UTF_8); } catch (Exception e) { end("bad"); return; } // a wrong code cannot even say hello
          if (!up) {
            boolean ok; synchronized (lock) { ok = line == null && me == room; if (ok) line = this; }
            if (!ok) { bye(); return; }
            sock.setSoTimeout(PATIENCE);
            synchronized (this) { up = true; notifyAll(); }
            tell.tell("up", "");
          }
          boolean ours; synchronized (lock) { ours = line == this; }
          if (!t.isEmpty() && ours) tell.tell("text", t);
        }
      } catch (SocketTimeoutException e) { end("quiet"); } catch (Exception e) { end("lost"); }
    }
  }

  // ---- networks this device is part of
  static List<InterfaceAddress> nets() throws Exception {
    List<InterfaceAddress> l = new ArrayList<>();
    for (NetworkInterface n : Collections.list(NetworkInterface.getNetworkInterfaces())) try {
      if (n.isUp()) for (InterfaceAddress a : n.getInterfaceAddresses()) if (a != null && a.getAddress() instanceof Inet4Address) l.add(a);
    } catch (Exception e) { /* gone in the meantime */ }
    return l;
  }
  static int bits(InetAddress a) { return ByteBuffer.wrap(a.getAddress()).getInt(); }
  static int mask(InterfaceAddress a) { int n = a.getNetworkPrefixLength(); return n <= 0 ? 0 : -1 << (32 - Math.min(32, n)); }
  /** Only devices of a network this one is part of. */
  static boolean near(InetAddress ip) {
    if (!(ip instanceof Inet4Address)) return false;
    try { for (InterfaceAddress a : nets()) if (mask(a) != 0 && (bits(ip) & mask(a)) == (bits(a.getAddress()) & mask(a))) return true; } catch (Exception e) { /* no network */ }
    return false;
  }
  static Set<InetAddress> everybody() throws Exception {
    Set<InetAddress> l = new LinkedHashSet<>();
    l.add(InetAddress.getByAddress(new byte[] {-1, -1, -1, -1}));
    for (InterfaceAddress a : nets()) l.add(a.getAddress().isLoopbackAddress() ? a.getAddress() : InetAddress.getByAddress(ByteBuffer.allocate(4).putInt(bits(a.getAddress()) | ~mask(a)).array()));
    return l;
  }

  // ---- encryption
  static byte[] join(byte[]... parts) { ByteArrayOutputStream b = new ByteArrayOutputStream(); for (byte[] p : parts) b.write(p, 0, p.length); return b.toByteArray(); }
  static byte[] iv(int side, long n) { byte[] b = ByteBuffer.allocate(12).putInt(0).putLong(n).array(); b[0] = (byte) side; return b; }
  static byte[] gcm(int mode, byte[] key, byte[] iv, byte[] d) throws Exception { Cipher c = Cipher.getInstance("AES/GCM/NoPadding"); c.init(mode, new SecretKeySpec(key, "AES"), new GCMParameterSpec(128, iv)); return c.doFinal(d); }
  static byte[] seal(byte[] key, byte[] iv, byte[] d) throws Exception { return gcm(Cipher.ENCRYPT_MODE, key, iv, d); }
  static byte[] open(byte[] key, byte[] iv, byte[] d) throws Exception { return gcm(Cipher.DECRYPT_MODE, key, iv, d); }
  static byte[] mac(byte[] key, byte[]... d) throws Exception { Mac m = Mac.getInstance("HmacSHA256"); m.init(new SecretKeySpec(key, "HmacSHA256")); for (byte[] x : d) m.update(x); return m.doFinal(); }
  static byte[] hkdf(byte[] key, byte[] salt, String info) throws Exception { return mac(mac(salt, key), info.getBytes(StandardCharsets.US_ASCII), new byte[] {1}); }

  /** scrypt (RFC 7914) with N 32768, r 8, p 1. Slow on purpose, so nobody who listens to the network can try all codes. */
  static byte[] keys(String code) throws Exception { return scrypt(code.getBytes(StandardCharsets.UTF_8), "football-vs-bot room".getBytes(StandardCharsets.UTF_8), 1 << 15, 48); }
  static byte[] scrypt(byte[] pw, byte[] salt, int N, int len) throws Exception {
    final int words = 256; // 128 * r bytes
    byte[] b = pbkdf2(pw, salt, 1024);
    int[] x = new int[words], y = new int[words], v = new int[N * words];
    for (int i = 0; i < words; i++) x[i] = (b[4 * i] & 255) | (b[4 * i + 1] & 255) << 8 | (b[4 * i + 2] & 255) << 16 | (b[4 * i + 3] & 255) << 24;
    for (int i = 0; i < N; i++) { System.arraycopy(x, 0, v, i * words, words); mix(x, y); }
    for (int i = 0; i < N; i++) { int j = (x[words - 16] & (N - 1)) * words; for (int k = 0; k < words; k++) x[k] ^= v[j + k]; mix(x, y); }
    for (int i = 0; i < words; i++) for (int k = 0; k < 4; k++) b[4 * i + k] = (byte) (x[i] >>> 8 * k);
    return pbkdf2(pw, b, len);
  }
  static byte[] pbkdf2(byte[] pw, byte[] salt, int len) throws Exception { // one round is all scrypt needs
    ByteArrayOutputStream o = new ByteArrayOutputStream();
    for (int i = 1; o.size() < len; i++) o.write(mac(pw, salt, ByteBuffer.allocate(4).putInt(i).array()));
    return Arrays.copyOf(o.toByteArray(), len);
  }
  static void mix(int[] b, int[] y) {
    int[] x = Arrays.copyOfRange(b, b.length - 16, b.length), z = new int[16];
    for (int i = 0; i < b.length / 16; i++) {
      for (int k = 0; k < 16; k++) x[k] ^= b[i * 16 + k];
      System.arraycopy(x, 0, z, 0, 16);
      for (int r = 0; r < 4; r++) {
        quarter(z, 0, 4, 8, 12); quarter(z, 5, 9, 13, 1); quarter(z, 10, 14, 2, 6); quarter(z, 15, 3, 7, 11);
        quarter(z, 0, 1, 2, 3); quarter(z, 5, 6, 7, 4); quarter(z, 10, 11, 8, 9); quarter(z, 15, 12, 13, 14);
      }
      for (int k = 0; k < 16; k++) x[k] += z[k];
      System.arraycopy(x, 0, y, (i / 2 + (i & 1) * (b.length / 32)) * 16, 16);
    }
    System.arraycopy(y, 0, b, 0, b.length);
  }
  static void quarter(int[] z, int a, int b, int c, int d) {
    z[b] ^= Integer.rotateLeft(z[a] + z[d], 7); z[c] ^= Integer.rotateLeft(z[b] + z[a], 9);
    z[d] ^= Integer.rotateLeft(z[c] + z[b], 13); z[a] ^= Integer.rotateLeft(z[d] + z[c], 18);
  }
}
