package com.liskovsoft.sharedutils.okhttp;

import com.newtube.mobile.ui.common.AntiBlockUpdateGate;

import org.json.JSONArray;
import org.json.JSONObject;

import java.io.ByteArrayOutputStream;
import java.io.DataOutputStream;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.InetAddress;
import java.net.ServerSocket;
import java.net.Socket;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.Collections;
import java.util.List;
import java.util.concurrent.atomic.AtomicReference;

import okhttp3.Dns;

/**
 * Unit and integration tests for AntiBlockSocketFactory (TLS Record-Layer Splitting + SOCKS5
 * over DoH-resolved IP), DoHResolver (RFC 1035 wire codec), NativeCiadpi (real host libciadpi.so
 * loopback proxy test), AntiBlockHook, and AntiBlockUpdateGate.
 */
public final class AntiBlockSelfTest {
    private static int passed = 0;

    private static void assertTrue(String msg, boolean cond) {
        if (!cond) {
            throw new AssertionError("FAIL: " + msg);
        }
    }

    private static void assertEquals(String msg, Object expected, Object actual) {
        if (expected == null ? actual != null : !expected.equals(actual)) {
            throw new AssertionError("FAIL: " + msg + " expected=" + expected + " actual=" + actual);
        }
    }

    private static void assertArrayEquals(String msg, byte[] expected, byte[] actual) {
        if (!Arrays.equals(expected, actual)) {
            throw new AssertionError("FAIL: " + msg + " expectedLen=" + expected.length + " actualLen=" + (actual == null ? -1 : actual.length));
        }
    }

    private static void pass(String name) {
        passed++;
        System.out.println("  [PASS] " + name);
    }

    private static byte[] buildSyntheticClientHello(String sniHost) {
        ByteArrayOutputStream ext = new ByteArrayOutputStream();
        byte[] hostBytes = sniHost.getBytes(StandardCharsets.US_ASCII);
        int listLen = 3 + hostBytes.length;
        int sniExtLen = 2 + listLen;
        ext.write(0x00); ext.write(0x00);
        ext.write((sniExtLen >> 8) & 0xFF); ext.write(sniExtLen & 0xFF);
        ext.write((listLen >> 8) & 0xFF); ext.write(listLen & 0xFF);
        ext.write(0x00);
        ext.write((hostBytes.length >> 8) & 0xFF); ext.write(hostBytes.length & 0xFF);
        ext.write(hostBytes, 0, hostBytes.length);
        byte[] extBytes = ext.toByteArray();

        ByteArrayOutputStream hs = new ByteArrayOutputStream();
        hs.write(0x03); hs.write(0x03);
        for (int i = 0; i < 32; i++) hs.write(i);
        hs.write(0x00); // session_id len
        hs.write(0x00); hs.write(0x02); hs.write(0x13); hs.write(0x01); // cipher_suites
        hs.write(0x01); hs.write(0x00); // compression
        hs.write((extBytes.length >> 8) & 0xFF); hs.write(extBytes.length & 0xFF);
        hs.write(extBytes, 0, extBytes.length);
        byte[] hsBody = hs.toByteArray();

        ByteArrayOutputStream rec = new ByteArrayOutputStream();
        int hsTotal = 4 + hsBody.length;
        rec.write(0x16); rec.write(0x03); rec.write(0x01);
        rec.write((hsTotal >> 8) & 0xFF); rec.write(hsTotal & 0xFF);
        rec.write(0x01);
        rec.write((hsBody.length >> 16) & 0xFF);
        rec.write((hsBody.length >> 8) & 0xFF);
        rec.write(hsBody.length & 0xFF);
        rec.write(hsBody, 0, hsBody.length);
        return rec.toByteArray();
    }

    private static final class RecordingOutputStream extends OutputStream {
        final List<byte[]> chunks = new ArrayList<>();
        final ByteArrayOutputStream all = new ByteArrayOutputStream();
        int flushes = 0;

        @Override public void write(int b) {
            chunks.add(new byte[] { (byte) b });
            all.write(b);
        }

        @Override public void write(byte[] b, int off, int len) {
            chunks.add(Arrays.copyOfRange(b, off, off + len));
            all.write(b, off, len);
        }

        @Override public void flush() {
            flushes++;
        }
    }

    private static void testTlsRecordLayerSplitting() throws Exception {
        byte[] hello = buildSyntheticClientHello("www.youtube.com");
        assertTrue("should detect TLS ClientHello", AntiBlockSocketFactory.isTlsClientHello(hello, 0, hello.length));

        byte[][] records = AntiBlockSocketFactory.splitTlsClientHelloRecords(hello, 0, hello.length);
        assertTrue("records must not be null", records != null && records.length == 2);

        for (int i = 0; i < 2; i++) {
            byte[] r = records[i];
            assertEquals("TLS handshake type", (byte) 0x16, r[0]);
            assertEquals("TLS major version", (byte) 0x03, r[1]);
            assertEquals("TLS minor version", (byte) 0x01, r[2]);
            int recLen = ((r[3] & 0xFF) << 8) | (r[4] & 0xFF);
            assertEquals("TLS record len matches body", r.length - 5, recLen);
            String recAscii = new String(r, StandardCharsets.US_ASCII);
            assertTrue("record " + i + " must not contain full youtube.com", !recAscii.contains("youtube.com"));
        }

        // Reassembled handshake payloads must match original byte-for-byte.
        ByteArrayOutputStream joined = new ByteArrayOutputStream();
        joined.write(records[0], 5, records[0].length - 5);
        joined.write(records[1], 5, records[1].length - 5);
        assertArrayEquals("reassembled handshake payload",
                Arrays.copyOfRange(hello, 5, hello.length), joined.toByteArray());

        // Stream writes both TLS records with flushes, then passes subsequent write unchanged.
        RecordingOutputStream rec = new RecordingOutputStream();
        AntiBlockSocketFactory.ClientHelloSplittingOutputStream out =
                new AntiBlockSocketFactory.ClientHelloSplittingOutputStream(new Socket(), rec);
        out.write(hello, 0, hello.length);
        assertEquals("two TLS records written", 2, rec.chunks.size());
        assertEquals("two flushes", 2, rec.flushes);

        byte[] second = new byte[] { 0x17, 0x03, 0x03, 0x00, 0x05, 1, 2, 3, 4, 5 };
        out.write(second, 0, second.length);
        assertEquals("third chunk passthrough", 3, rec.chunks.size());
        assertArrayEquals("second chunk unchanged", second, rec.chunks.get(2));
        pass("testTlsRecordLayerSplitting");
    }

    private static void testSniMidpoint() {
        String host = "www.youtube.com";
        byte[] hello = buildSyntheticClientHello(host);
        int mid = AntiBlockSocketFactory.findSniHostnameMidpoint(hello, 0, hello.length);
        String ascii = new String(hello, StandardCharsets.US_ASCII);
        int start = ascii.indexOf(host);
        assertTrue("SNI host found", start > 43);
        assertTrue("midpoint inside host: mid=" + mid + " start=" + start, mid > start && mid < start + host.length());
        pass("testSniMidpoint");
    }

    private static void testNonTlsPassthrough() throws Exception {
        byte[] http = "GET /generate_204 HTTP/1.1\r\nHost: www.youtube.com\r\n\r\n".getBytes(StandardCharsets.US_ASCII);
        assertTrue("HTTP is not ClientHello", !AntiBlockSocketFactory.isTlsClientHello(http, 0, http.length));
        RecordingOutputStream rec = new RecordingOutputStream();
        AntiBlockSocketFactory.ClientHelloSplittingOutputStream out =
                new AntiBlockSocketFactory.ClientHelloSplittingOutputStream(new Socket(), rec);
        out.write(http, 0, http.length);
        assertEquals("single chunk", 1, rec.chunks.size());
        assertEquals("no flushes", 0, rec.flushes);
        assertArrayEquals("bytes unchanged", http, rec.all.toByteArray());
        pass("testNonTlsPassthrough");
    }

    private static void testRealLoopbackTlsRecordSplit() throws Exception {
        byte[] hello = buildSyntheticClientHello("www.youtube.com");
        AtomicReference<byte[]> received = new AtomicReference<>();
        AtomicReference<Throwable> serverErr = new AtomicReference<>();

        try (ServerSocket server = new ServerSocket(0, 1, InetAddress.getLoopbackAddress())) {
            int port = server.getLocalPort();
            Thread t = new Thread(() -> {
                try (Socket client = server.accept(); InputStream in = client.getInputStream()) {
                    ByteArrayOutputStream buf = new ByteArrayOutputStream();
                    byte[] tmp = new byte[512];
                    int n;
                    while ((n = in.read(tmp)) != -1) {
                        buf.write(tmp, 0, n);
                        if (buf.size() >= hello.length + 5) {
                            break;
                        }
                    }
                    received.set(buf.toByteArray());
                } catch (Throwable e) {
                    serverErr.set(e);
                }
            });
            t.start();

            // Disable ciadpi explicitly so we verify the pure-Java TLS Record Split fallback on loopback.
            AntiBlockSocketFactory factory = new AntiBlockSocketFactory(-1);
            try (Socket sock = factory.createSocket("127.0.0.1", port)) {
                OutputStream os = sock.getOutputStream();
                os.write(hello);
                os.flush();
            }
            t.join(5000);
        }

        if (serverErr.get() != null) {
            throw new AssertionError("Server error", serverErr.get());
        }
        byte[] raw = received.get();
        assertTrue("received 2 TLS records (+5 header bytes)", raw != null && raw.length == hello.length + 5);
        int r1Len = ((raw[3] & 0xFF) << 8) | (raw[4] & 0xFF);
        int r2Off = 5 + r1Len;
        int r2Len = ((raw[r2Off + 3] & 0xFF) << 8) | (raw[r2Off + 4] & 0xFF);
        ByteArrayOutputStream reassembled = new ByteArrayOutputStream();
        reassembled.write(raw, 5, r1Len);
        reassembled.write(raw, r2Off + 5, r2Len);
        assertArrayEquals("loopback reassembled TLS ClientHello payload",
                Arrays.copyOfRange(hello, 5, hello.length), reassembled.toByteArray());
        pass("testRealLoopbackTlsRecordSplit");
    }

    private static void testDoHWireCodec() throws Exception {
        byte[] q = DoHResolver.encodeDnsQuery("www.youtube.com", DoHResolver.QTYPE_A);
        assertTrue("query header >= 12", q.length > 12);
        assertEquals("QDCOUNT=1", 1, ((q[4] & 0xFF) << 8) | (q[5] & 0xFF));
        assertEquals("label 1 len 'www'", 3, q[12] & 0xFF);
        assertEquals("label 2 len 'youtube'", 7, q[16] & 0xFF);
        assertEquals("label 3 len 'com'", 3, q[24] & 0xFF);
        assertEquals("null terminator", 0, q[28] & 0xFF);
        assertEquals("QTYPE A", 1, ((q[29] & 0xFF) << 8) | (q[30] & 0xFF));

        // Build synthetic DNS response with compression pointer 0xC00C and two A records.
        ByteArrayOutputStream resp = new ByteArrayOutputStream();
        DataOutputStream dos = new DataOutputStream(resp);
        dos.writeShort(0x0000);
        dos.writeShort(0x8180); // QR=1, RD=1, RA=1, NOERROR
        dos.writeShort(1); // QDCOUNT
        dos.writeShort(2); // ANCOUNT
        dos.writeShort(0);
        dos.writeShort(0);
        dos.write(q, 12, q.length - 12);

        // Answer 1: compressed name 0xC00C, A, IN, TTL=5 (clamped to 30), 142.250.74.14
        dos.writeShort(0xC00C);
        dos.writeShort(1);
        dos.writeShort(1);
        dos.writeInt(5);
        dos.writeShort(4);
        dos.write(new byte[] { (byte) 142, (byte) 250, 74, 14 });

        // Answer 2: compressed name 0xC00C, A, IN, TTL=600, 142.250.74.78
        dos.writeShort(0xC00C);
        dos.writeShort(1);
        dos.writeShort(1);
        dos.writeInt(600);
        dos.writeShort(4);
        dos.write(new byte[] { (byte) 142, (byte) 250, 74, 78 });
        dos.flush();

        DoHResolver.ParsedResponse parsed = DoHResolver.parseDnsResponse(resp.toByteArray(), DoHResolver.QTYPE_A);
        assertTrue("parsed response not null", parsed != null);
        assertEquals("2 A records", 2, parsed.addresses.size());
        assertEquals("first IP", "142.250.74.14", parsed.addresses.get(0).getHostAddress());
        assertEquals("second IP", "142.250.74.78", parsed.addresses.get(1).getHostAddress());
        assertEquals("TTL clamped min 30s", 30L, parsed.ttlSeconds);
        assertTrue("IPv4 literal check", DoHResolver.isIpLiteral("1.1.1.1"));
        assertTrue("hostname is not IP literal", !DoHResolver.isIpLiteral("www.youtube.com"));
        pass("testDoHWireCodec");
    }

    private static void testNativeCiadpiLoopbackAndRestart() throws Exception {
        assertTrue("NativeCiadpi libciadpi.so must load in host tests", NativeCiadpi.isAvailable());
        int port = NativeCiadpi.ensureStarted();
        assertTrue("ciadpi bound to valid ephemeral port: " + port, port > 0 && port < 65536);

        byte[] hello = buildSyntheticClientHello("www.youtube.com");
        // Minimal valid TLS ServerHello (record hdr 5B + hs hdr 4B + version 2B + random 32B + sid_len 1B + cipher 2B + comp 1B = 47B)
        byte[] serverHello = new byte[47];
        serverHello[0] = 0x16; serverHello[1] = 0x03; serverHello[2] = 0x03;
        serverHello[3] = 0x00; serverHello[4] = 42;
        serverHello[5] = 0x02; // ServerHello
        serverHello[6] = 0x00; serverHello[7] = 0x00; serverHello[8] = 38;
        serverHello[9] = 0x03; serverHello[10] = 0x03; // legacy version
        serverHello[43] = 0x00; // session_id_len = 0 (matches ClientHello)
        serverHello[44] = 0x13; serverHello[45] = 0x01; // TLS_AES_128_GCM_SHA256
        serverHello[46] = 0x00; // compression = null

        AtomicReference<byte[]> received = new AtomicReference<>();
        AtomicReference<Throwable> serverErr = new AtomicReference<>();

        try (ServerSocket echo = new ServerSocket(0, 1, InetAddress.getLoopbackAddress())) {
            int echoPort = echo.getLocalPort();
            Thread t = new Thread(() -> {
                try (Socket client = echo.accept();
                     InputStream in = client.getInputStream();
                     OutputStream out = client.getOutputStream()) {
                    ByteArrayOutputStream buf = new ByteArrayOutputStream();
                    byte[] tmp = new byte[512];
                    while (true) {
                        int n = in.read(tmp);
                        if (n < 0) break;
                        buf.write(tmp, 0, n);
                        if (isCompleteTlsHandshakeStream(buf.toByteArray(), hello.length - 5)) {
                            break;
                        }
                    }
                    byte[] captured = buf.toByteArray();
                    received.set(captured);
                    out.write(serverHello);
                    out.flush();
                } catch (Throwable e) {
                    serverErr.set(e);
                }
            });
            t.start();

            AntiBlockSocketFactory factory = AntiBlockSocketFactory.forLoopbackTest(port);
            byte[] reply = new byte[serverHello.length];
            try (Socket sock = factory.createSocket("127.0.0.1", echoPort)) {
                sock.setSoTimeout(5000);
                OutputStream os = sock.getOutputStream();
                os.write(hello);
                os.flush();
                int gotLen = 0;
                InputStream is = sock.getInputStream();
                while (gotLen < reply.length) {
                    int r = is.read(reply, gotLen, reply.length - gotLen);
                    if (r < 0) break;
                    gotLen += r;
                }
                assertEquals("ServerHello reply length", serverHello.length, gotLen);
            }
            t.join(5000);
            assertArrayEquals("ServerHello echoed intact", serverHello, reply);
        } finally {
            NativeCiadpi.stop();
        }

        if (serverErr.get() != null) {
            throw new AssertionError("Echo server error", serverErr.get());
        }
        byte[] got = received.get();
        assertTrue("ciadpi forwarded TLS data", got != null && got.length >= hello.length);
        byte[] reassembled = reassembleTlsPayload(got);
        assertArrayEquals("ciadpi-transformed TLS ClientHello payload matches original",
                Arrays.copyOfRange(hello, 5, hello.length), reassembled);
        assertTrue("ciadpi stopped cleanly", !NativeCiadpi.isRunning());

        // Verify clean restartability (optind + global params reset).
        int port2 = NativeCiadpi.ensureStarted();
        assertTrue("ciadpi restarted on valid port: " + port2, port2 > 0 && port2 < 65536);
        NativeCiadpi.stop();
        assertTrue("ciadpi stopped again cleanly", !NativeCiadpi.isRunning());
        pass("testNativeCiadpiLoopbackAndRestart");
    }

    private static boolean isCompleteTlsHandshakeStream(byte[] raw, int expectedPayloadLen) {
        int pos = 0;
        int payloadSum = 0;
        while (pos + 5 <= raw.length) {
            if (raw[pos] != 0x16) {
                return false;
            }
            int len = ((raw[pos + 3] & 0xFF) << 8) | (raw[pos + 4] & 0xFF);
            if (pos + 5 + len > raw.length) {
                return false;
            }
            payloadSum += len;
            pos += 5 + len;
        }
        return payloadSum >= expectedPayloadLen;
    }

    private static byte[] reassembleTlsPayload(byte[] raw) {
        ByteArrayOutputStream out = new ByteArrayOutputStream();
        int pos = 0;
        while (pos + 5 <= raw.length && raw[pos] == 0x16) {
            int len = ((raw[pos + 3] & 0xFF) << 8) | (raw[pos + 4] & 0xFF);
            if (pos + 5 + len > raw.length) {
                break;
            }
            out.write(raw, pos + 5, len);
            pos += 5 + len;
        }
        return out.toByteArray();
    }

    private static void testDynamicSocketFactoryAndDns() throws Exception {
        AntiBlockSocketFactory.DynamicAntiBlockSocketFactory df =
                new AntiBlockSocketFactory.DynamicAntiBlockSocketFactory();

        AntiBlockHook.setEnabled(false);
        try (Socket sOff = df.createSocket()) {
            assertTrue("OFF must not wrap socket", !(sOff instanceof AntiBlockSocketFactory.SplittingSocket));
        }

        AntiBlockHook.setEnabled(true);
        try (Socket sOn = df.createSocket()) {
            assertTrue("ON must wrap socket", sOn instanceof AntiBlockSocketFactory.SplittingSocket);
        }

        InetAddress stockIp = InetAddress.getByAddress(new byte[] { 10, 0, 0, 1 });
        Dns stockDns = host -> Collections.singletonList(stockIp);
        AntiBlockHook.DynamicAntiBlockDns dynDns = new AntiBlockHook.DynamicAntiBlockDns(stockDns);

        AntiBlockHook.setEnabled(false);
        assertEquals("DNS OFF delegates to stock", Collections.singletonList(stockIp), dynDns.lookup("example.com"));
        // Give async stop thread a moment before test suite exits.
        Thread.sleep(200);
        NativeCiadpi.stop();
        assertTrue("isEnabled false", !AntiBlockHook.isEnabled());
        pass("testDynamicSocketFactoryAndDns");
    }

    private static JSONObject makeBaseManifest(String pubVer, int pubCode) throws Exception {
        JSONObject root = new JSONObject();
        JSONObject pkg = new JSONObject();
        JSONArray urls = new JSONArray();
        urls.put("https://example.com/" + pubVer + ".apk");
        pkg.put("downloadUrlList", urls);
        pkg.put("downloadSize", 1000L);
        root.put("package", pkg);

        JSONObject rel = new JSONObject();
        rel.put("versionCode", pubCode);
        JSONArray cl = new JSONArray();
        cl.put("Public release " + pubVer);
        rel.put("changelog", cl);
        root.put(pubVer, rel);
        return root;
    }

    private static JSONObject attachAntiBlockRelease(JSONObject manifest, String abVer, int abCode, String hash) throws Exception {
        JSONObject pkg = manifest.getJSONObject("package");
        JSONObject ab = new JSONObject();
        ab.put("versionName", abVer);
        ab.put("versionCode", abCode);
        ab.put("antiBlockHash", hash);
        JSONArray urls = new JSONArray();
        urls.put("https://example.com/" + abVer + "-antiblock.apk");
        ab.put("downloadUrlList", urls);
        ab.put("downloadSize", 2000L);
        JSONArray cl = new JSONArray();
        cl.put("Anti-block strategy update " + abVer);
        ab.put("changelog", cl);
        pkg.put("antiblock", ab);
        return manifest;
    }

    private static void testUpdateGate() throws Exception {
        // Case 1: Normal public update visible to both OFF and ON.
        JSONObject normal = makeBaseManifest("1.17.37", 11737);
        assertEquals("normal OFF sees 11737", 11737,
                AntiBlockUpdateGate.transformManifest(normal, 11736, false).getJSONObject("1.17.37").optInt("versionCode", -1));
        assertEquals("normal ON sees 11737", 11737,
                AntiBlockUpdateGate.transformManifest(normal, 11736, true).getJSONObject("1.17.37").optInt("versionCode", -1));

        // Case 2: Nested package.antiblock with antiBlockHash (public=11737, antiblock=11738).
        JSONObject gated = attachAntiBlockRelease(makeBaseManifest("1.17.37", 11737), "1.17.38", 11738, "ab-deadbeef12345678");
        JSONObject offRes = AntiBlockUpdateGate.transformManifest(gated, 11737, false);
        assertTrue("OFF must NOT see 1.17.38", !offRes.has("1.17.38"));
        assertEquals("OFF keeps public URL", "https://example.com/1.17.37.apk",
                offRes.getJSONObject("package").optJSONArray("downloadUrlList").getString(0));

        JSONObject onRes = AntiBlockUpdateGate.transformManifest(gated, 11737, true);
        assertTrue("ON MUST see 1.17.38", onRes.has("1.17.38"));
        assertEquals("ON gets 11738 versionCode", 11738, onRes.getJSONObject("1.17.38").optInt("versionCode", -1));
        assertEquals("ON gets 1.17.38 URL", "https://example.com/1.17.38-antiblock.apk",
                onRes.getJSONObject("package").optJSONArray("downloadUrlList").getString(0));
        assertEquals("ON keeps antiBlockHash", "ab-deadbeef12345678",
                onRes.getJSONObject("package").optString("antiBlockHash", ""));

        JSONObject oldOff = AntiBlockUpdateGate.transformManifest(gated, 11735, false);
        assertTrue("older OFF user gets public 1.17.37 not 1.17.38", oldOff.has("1.17.37") && !oldOff.has("1.17.38"));

        // Case 3: Newer public release (11739) supersedes stale antiblock (11738).
        JSONObject newerPublic = attachAntiBlockRelease(makeBaseManifest("1.17.39", 11739), "1.17.38", 11738, "ab-stale");
        JSONObject onNewer = AntiBlockUpdateGate.transformManifest(newerPublic, 11737, true);
        assertTrue("ON gets newer public 1.17.39, not stale 1.17.38", onNewer.has("1.17.39") && !onNewer.has("1.17.38"));

        // Case 4: Top-level package.antiBlockOnly = true.
        JSONObject topOnly = makeBaseManifest("1.17.38", 11738);
        topOnly.getJSONObject("package").put("antiBlockOnly", true);
        topOnly.getJSONObject("package").put("antiBlockHash", "ab-toponly");
        assertEquals("top-level only OFF clamped to current", 11737,
                AntiBlockUpdateGate.transformManifest(topOnly, 11737, false).getJSONObject("1.17.38").optInt("versionCode", -1));
        assertEquals("top-level only ON sees 11738", 11738,
                AntiBlockUpdateGate.transformManifest(topOnly, 11737, true).getJSONObject("1.17.38").optInt("versionCode", -1));

        // Case 5: Empty antiBlockHash must be ignored.
        JSONObject noHash = attachAntiBlockRelease(makeBaseManifest("1.17.37", 11737), "1.17.38", 11738, "");
        assertTrue("empty hash must not promote", !AntiBlockUpdateGate.transformManifest(noHash, 11737, true).has("1.17.38"));

        pass("testUpdateGate");
    }

    public static void main(String[] args) throws Exception {
        System.out.println("Running AntiBlockSelfTest...");
        testTlsRecordLayerSplitting();
        testSniMidpoint();
        testNonTlsPassthrough();
        testRealLoopbackTlsRecordSplit();
        testDoHWireCodec();
        testNativeCiadpiLoopbackAndRestart();
        testDynamicSocketFactoryAndDns();
        testUpdateGate();
        System.out.println("ALL " + passed + " TESTS PASSED.");
    }
}
