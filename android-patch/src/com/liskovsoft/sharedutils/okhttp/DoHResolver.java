package com.liskovsoft.sharedutils.okhttp;

import java.io.ByteArrayOutputStream;
import java.io.DataOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.InetAddress;
import java.net.Proxy;
import java.net.URL;
import java.net.UnknownHostException;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.Collections;
import java.util.List;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.atomic.AtomicInteger;

import javax.net.ssl.HttpsURLConnection;

import okhttp3.Dns;

/**
 * Encrypted DNS-over-HTTPS (RFC 8484) resolver using hardcoded bootstrap IPs.
 *
 * <p>Avoids system DNS (and NSDI tampering / UDP:53 hijacking) by connecting directly to
 * Cloudflare, Google, Quad9, and AdGuard DoH IP endpoints over HTTPS with automatic failover.
 * Falls back to the provided fallback Dns (e.g. Google UDP DNS) and finally {@link Dns#SYSTEM}
 * only if all DoH endpoints are unreachable.
 */
public final class DoHResolver implements Dns {
    static final int QTYPE_A = 1;
    static final int QTYPE_AAAA = 28;
    private static final int MAX_CACHE_ENTRIES = 256;
    private static final long MIN_TTL_MS = 30_000L;
    private static final long MAX_TTL_MS = 300_000L;
    private static final int CONNECT_TIMEOUT_MS = 2_500;
    private static final int READ_TIMEOUT_MS = 2_500;
    private static final int MAX_RESPONSE_BYTES = 16_384;

    private static final String[] DOH_ENDPOINTS = {
            "https://1.1.1.1/dns-query",
            "https://8.8.8.8/dns-query",
            "https://9.9.9.9/dns-query",
            "https://94.140.14.14/dns-query",
    };

    private static final class CacheEntry {
        final List<InetAddress> addresses;
        final long expiresAtMs;

        CacheEntry(List<InetAddress> addresses, long expiresAtMs) {
            this.addresses = addresses;
            this.expiresAtMs = expiresAtMs;
        }
    }

    static final class ParsedResponse {
        final List<InetAddress> addresses;
        final long ttlSeconds;

        ParsedResponse(List<InetAddress> addresses, long ttlSeconds) {
            this.addresses = addresses;
            this.ttlSeconds = ttlSeconds;
        }
    }

    private final Dns mFallbackDns;
    private final ConcurrentHashMap<String, CacheEntry> mCache = new ConcurrentHashMap<>();
    private final AtomicInteger mPreferredEndpoint = new AtomicInteger(0);

    public DoHResolver(Dns fallbackDns) {
        mFallbackDns = fallbackDns != null ? fallbackDns : Dns.SYSTEM;
    }

    @Override
    public List<InetAddress> lookup(String hostname) throws UnknownHostException {
        if (hostname == null || hostname.isEmpty()) {
            throw new UnknownHostException("Empty hostname");
        }
        String normalized = hostname.trim();
        if (isIpLiteral(normalized)) {
            return Collections.singletonList(InetAddress.getByName(normalized));
        }

        String key = normalized.toLowerCase();
        long now = System.currentTimeMillis();
        CacheEntry cached = mCache.get(key);
        if (cached != null && now < cached.expiresAtMs && !cached.addresses.isEmpty()) {
            return cached.addresses;
        }

        ParsedResponse parsed = queryWithFailover(key, QTYPE_A);
        if (parsed == null || parsed.addresses.isEmpty()) {
            parsed = queryWithFailover(key, QTYPE_AAAA);
        }

        if (parsed != null && !parsed.addresses.isEmpty()) {
            long ttlMs = Math.max(MIN_TTL_MS, Math.min(MAX_TTL_MS, parsed.ttlSeconds * 1000L));
            List<InetAddress> unmod = Collections.unmodifiableList(parsed.addresses);
            if (mCache.size() >= MAX_CACHE_ENTRIES) {
                mCache.clear();
            }
            mCache.put(key, new CacheEntry(unmod, now + ttlMs));
            return unmod;
        }

        // Fall back to configured resolver (Google UDP DNS), then system DNS.
        try {
            List<InetAddress> fb = mFallbackDns.lookup(normalized);
            if (fb != null && !fb.isEmpty()) {
                return fb;
            }
        } catch (UnknownHostException ignored) {
        }
        return Dns.SYSTEM.lookup(normalized);
    }

    private ParsedResponse queryWithFailover(String host, int qtype) {
        byte[] query;
        try {
            query = encodeDnsQuery(host, qtype);
        } catch (IOException e) {
            return null;
        }

        int start = Math.abs(mPreferredEndpoint.get()) % DOH_ENDPOINTS.length;
        for (int i = 0; i < DOH_ENDPOINTS.length; i++) {
            int idx = (start + i) % DOH_ENDPOINTS.length;
            try {
                byte[] resp = postDnsMessage(DOH_ENDPOINTS[idx], query);
                ParsedResponse parsed = parseDnsResponse(resp, qtype);
                if (parsed != null && !parsed.addresses.isEmpty()) {
                    mPreferredEndpoint.set(idx);
                    return parsed;
                }
            } catch (IOException ignored) {
                // Try next DoH endpoint.
            }
        }
        return null;
    }

    private static byte[] postDnsMessage(String endpoint, byte[] query) throws IOException {
        HttpsURLConnection conn = (HttpsURLConnection) new URL(endpoint).openConnection(Proxy.NO_PROXY);
        try {
            conn.setRequestMethod("POST");
            conn.setConnectTimeout(CONNECT_TIMEOUT_MS);
            conn.setReadTimeout(READ_TIMEOUT_MS);
            conn.setUseCaches(false);
            conn.setDoOutput(true);
            conn.setRequestProperty("Content-Type", "application/dns-message");
            conn.setRequestProperty("Accept", "application/dns-message");
            conn.setFixedLengthStreamingMode(query.length);

            try (OutputStream out = conn.getOutputStream()) {
                out.write(query);
                out.flush();
            }

            int code = conn.getResponseCode();
            if (code != 200) {
                throw new IOException("DoH HTTP " + code);
            }

            try (InputStream in = conn.getInputStream();
                 ByteArrayOutputStream buf = new ByteArrayOutputStream()) {
                byte[] tmp = new byte[1024];
                int total = 0;
                int n;
                while ((n = in.read(tmp)) != -1) {
                    total += n;
                    if (total > MAX_RESPONSE_BYTES) {
                        throw new IOException("DoH response too large");
                    }
                    buf.write(tmp, 0, n);
                }
                return buf.toByteArray();
            }
        } finally {
            conn.disconnect();
        }
    }

    static byte[] encodeDnsQuery(String host, int qtype) throws IOException {
        ByteArrayOutputStream baos = new ByteArrayOutputStream(64);
        DataOutputStream dos = new DataOutputStream(baos);
        // Header: ID=0 (RFC 8484 recommends 0 for HTTP caching), RD=1, QDCOUNT=1
        dos.writeShort(0x0000);
        dos.writeShort(0x0100);
        dos.writeShort(1);
        dos.writeShort(0);
        dos.writeShort(0);
        dos.writeShort(0);

        String trimmed = host;
        if (trimmed.endsWith(".")) {
            trimmed = trimmed.substring(0, trimmed.length() - 1);
        }
        String[] labels = trimmed.split("\\.");
        for (String label : labels) {
            byte[] bytes = label.getBytes(StandardCharsets.US_ASCII);
            if (bytes.length == 0 || bytes.length > 63) {
                throw new IOException("Invalid DNS label: " + label);
            }
            dos.writeByte(bytes.length);
            dos.write(bytes);
        }
        dos.writeByte(0);
        dos.writeShort(qtype);
        dos.writeShort(1); // QCLASS IN
        dos.flush();
        return baos.toByteArray();
    }

    static ParsedResponse parseDnsResponse(byte[] resp, int expectedQtype) {
        if (resp == null || resp.length < 12) {
            return null;
        }
        int flags = readU16(resp, 2);
        int rcode = flags & 0x0F;
        if (rcode != 0) {
            return null;
        }
        int qdCount = readU16(resp, 4);
        int anCount = readU16(resp, 6);
        int pos = 12;

        // Skip questions.
        for (int i = 0; i < qdCount; i++) {
            pos = skipDnsName(resp, pos);
            if (pos < 0 || pos + 4 > resp.length) {
                return null;
            }
            pos += 4;
        }

        List<InetAddress> addrs = new ArrayList<>();
        long minTtl = MAX_TTL_MS / 1000L;
        for (int i = 0; i < anCount; i++) {
            pos = skipDnsName(resp, pos);
            if (pos < 0 || pos + 10 > resp.length) {
                break;
            }
            int type = readU16(resp, pos);
            int clazz = readU16(resp, pos + 2);
            long ttl = readU32(resp, pos + 4);
            int rdLen = readU16(resp, pos + 8);
            pos += 10;
            if (pos + rdLen > resp.length) {
                break;
            }
            if (clazz == 1 && type == expectedQtype) {
                int expectedLen = (expectedQtype == QTYPE_A) ? 4 : 16;
                if (rdLen == expectedLen) {
                    byte[] raw = new byte[rdLen];
                    System.arraycopy(resp, pos, raw, 0, rdLen);
                    try {
                        addrs.add(InetAddress.getByAddress(raw));
                        if (ttl < minTtl) {
                            minTtl = ttl;
                        }
                    } catch (UnknownHostException ignored) {
                    }
                }
            }
            pos += rdLen;
        }

        if (addrs.isEmpty()) {
            return null;
        }
        long clampedTtl = Math.max(MIN_TTL_MS / 1000L, Math.min(MAX_TTL_MS / 1000L, minTtl));
        return new ParsedResponse(addrs, clampedTtl);
    }

    private static int skipDnsName(byte[] buf, int start) {
        int pos = start;
        int jumps = 0;
        while (pos < buf.length && jumps < 32) {
            int len = buf[pos] & 0xFF;
            if (len == 0) {
                return pos + 1;
            }
            if ((len & 0xC0) == 0xC0) {
                if (pos + 2 > buf.length) {
                    return -1;
                }
                return pos + 2;
            }
            if (len > 63) {
                return -1;
            }
            pos += 1 + len;
            jumps++;
        }
        return -1;
    }

    private static int readU16(byte[] buf, int off) {
        return ((buf[off] & 0xFF) << 8) | (buf[off + 1] & 0xFF);
    }

    private static long readU32(byte[] buf, int off) {
        return ((long) (buf[off] & 0xFF) << 24)
                | ((long) (buf[off + 1] & 0xFF) << 16)
                | ((long) (buf[off + 2] & 0xFF) << 8)
                | ((long) (buf[off + 3] & 0xFF));
    }

    static boolean isIpLiteral(String s) {
        if (s.indexOf(':') >= 0) {
            return true;
        }
        boolean hasDigit = false;
        for (int i = 0; i < s.length(); i++) {
            char c = s.charAt(i);
            if (c >= '0' && c <= '9') {
                hasDigit = true;
            } else if (c != '.') {
                return false;
            }
        }
        return hasDigit;
    }
}
