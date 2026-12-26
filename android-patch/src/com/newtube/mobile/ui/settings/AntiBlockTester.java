package com.newtube.mobile.ui.settings;

import android.os.Handler;
import android.os.Looper;
import android.os.SystemClock;

import com.liskovsoft.sharedutils.okhttp.AntiBlockHook;
import com.liskovsoft.sharedutils.okhttp.AntiBlockSocketFactory;
import com.liskovsoft.sharedutils.okhttp.DoHResolver;
import com.liskovsoft.sharedutils.okhttp.NativeCiadpi;
import com.liskovsoft.sharedutils.okhttp.PublicDnsResolver;

import java.io.IOException;
import java.io.InputStream;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.TimeUnit;

import okhttp3.OkHttpClient;
import okhttp3.Request;
import okhttp3.Response;
import okhttp3.ResponseBody;

/**
 * Tests reachability, latency, and media download throughput through Encrypted DoH + embedded
 * ciadpi (with TLS Record-Layer Splitting fallback) before enabling the toggle.
 */
public final class AntiBlockTester {
    static final String PROBE_LATENCY_URL = "https://www.youtube.com/generate_204";
    static final String PROBE_MEDIA_URL = "https://i.ytimg.com/vi/aqz-KE-bpKQ/maxresdefault.jpg";

    static final long MAX_LATENCY_MS = 5_000;
    static final long MAX_MEDIA_ELAPSED_MS = 8_000;
    static final long MIN_SPEED_KBPS = 40;

    private static final ExecutorService EXECUTOR = Executors.newSingleThreadExecutor(r -> {
        Thread t = new Thread(r, "anti-block-tester");
        t.setDaemon(true);
        return t;
    });

    private AntiBlockTester() {
    }

    public static final class Result {
        public final boolean ok;
        public final boolean tooSlow;
        public final long latencyMs;
        public final long speedKbps;
        public final String errorDetail;
        public final String engineLabel;

        public Result(boolean ok, boolean tooSlow, long latencyMs, long speedKbps, String errorDetail, String engineLabel) {
            this.ok = ok;
            this.tooSlow = tooSlow;
            this.latencyMs = latencyMs;
            this.speedKbps = speedKbps;
            this.errorDetail = errorDetail;
            this.engineLabel = engineLabel;
        }
    }

    public interface Callback {
        void onComplete(Result result);
    }

    public static void testAsync(final Callback callback) {
        final Handler main = new Handler(Looper.getMainLooper());
        EXECUTOR.execute(() -> {
            boolean wasRunning = NativeCiadpi.isRunning();
            int port = NativeCiadpi.ensureStarted();
            String engineLabel = port > 0 ? "DPI engine" : "TLS record split";
            OkHttpClient client = createTestClient(port);
            final Result result = runTest(client, PROBE_LATENCY_URL, PROBE_MEDIA_URL, SystemClock::elapsedRealtime, engineLabel);
            if (!result.ok && !wasRunning && !AntiBlockHook.isEnabled()) {
                NativeCiadpi.stop();
            }
            main.post(() -> callback.onComplete(result));
        });
    }

    static OkHttpClient createTestClient(int ciadpiPort) {
        OkHttpClient.Builder builder = new OkHttpClient.Builder()
                .dns(new DoHResolver(PublicDnsResolver.google()))
                .connectTimeout(6, TimeUnit.SECONDS)
                .readTimeout(6, TimeUnit.SECONDS)
                .writeTimeout(6, TimeUnit.SECONDS)
                .callTimeout(12, TimeUnit.SECONDS);
        builder.socketFactory = new AntiBlockSocketFactory(ciadpiPort);
        return builder.build();
    }

    interface Clock {
        long elapsedMs();
    }

    static Result runTest(OkHttpClient client, String latencyUrl, String mediaUrl, Clock clock, String engineLabel) {
        long t0 = clock.elapsedMs();
        long latencyMs;
        try {
            Request req = new Request.Builder().url(latencyUrl).get().build();
            try (Response resp = client.newCall(req).execute()) {
                latencyMs = Math.max(0, clock.elapsedMs() - t0);
                int code = resp.code();
                if (code != 204 && code != 200) {
                    return new Result(false, false, latencyMs, 0, "HTTP " + code, engineLabel);
                }
            }
        } catch (IOException e) {
            latencyMs = Math.max(0, clock.elapsedMs() - t0);
            return new Result(false, false, latencyMs, 0, e.getClass().getSimpleName(), engineLabel);
        }

        if (latencyMs > MAX_LATENCY_MS) {
            return new Result(false, true, latencyMs, 0, "Latency " + latencyMs + " ms", engineLabel);
        }

        long m0 = clock.elapsedMs();
        long totalBytes = 0;
        long elapsedMs;
        try {
            Request req = new Request.Builder().url(mediaUrl).get().build();
            try (Response resp = client.newCall(req).execute()) {
                if (!resp.isSuccessful()) {
                    return new Result(false, false, latencyMs, 0, "Media HTTP " + resp.code(), engineLabel);
                }
                ResponseBody body = resp.body();
                if (body == null) {
                    return new Result(false, false, latencyMs, 0, "Empty media body", engineLabel);
                }
                byte[] buf = new byte[8192];
                try (InputStream in = body.byteStream()) {
                    int n;
                    while ((n = in.read(buf)) != -1) {
                        totalBytes += n;
                        if (clock.elapsedMs() - m0 > MAX_MEDIA_ELAPSED_MS) {
                            long soFarMs = Math.max(1, clock.elapsedMs() - m0);
                            long kbps = (totalBytes * 1000L) / (soFarMs * 1024L);
                            return new Result(false, true, latencyMs, kbps, "Media timeout", engineLabel);
                        }
                    }
                }
            }
            elapsedMs = Math.max(1, clock.elapsedMs() - m0);
        } catch (IOException e) {
            return new Result(false, false, latencyMs, 0, e.getClass().getSimpleName(), engineLabel);
        }

        if (totalBytes <= 0) {
            return new Result(false, false, latencyMs, 0, "Zero bytes", engineLabel);
        }

        long speedKbps = (totalBytes * 1000L) / (elapsedMs * 1024L);
        if (elapsedMs > MAX_MEDIA_ELAPSED_MS || speedKbps < MIN_SPEED_KBPS) {
            return new Result(false, true, latencyMs, speedKbps, "Too slow: " + speedKbps + " KB/s", engineLabel);
        }

        return new Result(true, false, latencyMs, speedKbps, null, engineLabel);
    }
}
