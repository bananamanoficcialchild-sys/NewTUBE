package com.liskovsoft.sharedutils.okhttp;

import java.io.ByteArrayOutputStream;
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
 * Dependency-free unit tests for AntiBlockSocketFactory and AntiBlockHook.
 * Compiles and runs directly on any JDK 21 with zero external jars.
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
            throw new AssertionError("FAIL: " + msg + " expectedLen=" + expected.length + " actualLen=" + actual.length);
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

    private static void testClientHelloSplitting() throws Exception {
        byte[] hello = buildSyntheticClientHello("www.youtube.com");
        assertTrue("should detect TLS ClientHello", AntiBlockSocketFactory.isTlsClientHello(hello, 0, hello.length));

        RecordingOutputStream rec = new RecordingOutputStream();
        Socket dummy = new Socket();
        AntiBlockSocketFactory.ClientHelloSplittingOutputStream out =
                new AntiBlockSocketFactory.ClientHelloSplittingOutputStream(dummy, rec);
        out.write(hello, 0, hello.length);

        assertEquals("chunk count", 3, rec.chunks.size());
        assertEquals("first chunk length", 2, rec.chunks.get(0).length);
        assertEquals("flush count", 3, rec.flushes);
        assertArrayEquals("reconstructed ClientHello", hello, rec.all.toByteArray());

        // Subsequent write must pass through in one chunk.
        byte[] second = new byte[] { 0x17, 0x03, 0x03, 0x00, 0x05, 1, 2, 3, 4, 5 };
        out.write(second, 0, second.length);
        assertEquals("chunk count after second write", 4, rec.chunks.size());
        assertArrayEquals("second chunk", second, rec.chunks.get(3));
        pass("testClientHelloSplitting");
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

    private static void testRealLoopbackTcpSocket() throws Exception {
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
                        if (buf.size() >= hello.length) {
                            break;
                        }
                    }
                    received.set(buf.toByteArray());
                } catch (Throwable e) {
                    serverErr.set(e);
                }
            });
            t.start();

            AntiBlockSocketFactory factory = new AntiBlockSocketFactory();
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
        assertArrayEquals("loopback ClientHello bytes", hello, received.get());
        pass("testRealLoopbackTcpSocket");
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

        // Re-check toggling OFF leaves no residue.
        AntiBlockHook.setEnabled(false);
        assertTrue("isEnabled false", !AntiBlockHook.isEnabled());
        pass("testDynamicSocketFactoryAndDns");
    }

    public static void main(String[] args) throws Exception {
        System.out.println("Running AntiBlockSelfTest...");
        testClientHelloSplitting();
        testSniMidpoint();
        testNonTlsPassthrough();
        testRealLoopbackTcpSocket();
        testDynamicSocketFactoryAndDns();
        System.out.println("ALL " + passed + " TESTS PASSED.");
    }
}
