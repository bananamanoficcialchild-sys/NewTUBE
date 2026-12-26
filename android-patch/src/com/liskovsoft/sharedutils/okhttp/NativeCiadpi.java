package com.liskovsoft.sharedutils.okhttp;

/**
 * JNI lifecycle wrapper for the embedded native ciadpi (hufrea/byedpi v0.17.3, MIT) DPI bypass
 * engine. Runs strictly on a local loopback ephemeral port (127.0.0.1:0) with zero root, zero
 * Android VpnService permission, and zero external servers.
 */
public final class NativeCiadpi {
    private static final String TAG = "AntiBlock";

    private static final String[] DEFAULT_ARGS = new String[] {
            "ciadpi", "-i", "127.0.0.1", "-N", "-U", "-c", "256", "-L", "3", "-T", "3",
            "--tlsrec", "1+s", "--split", "0+sm",
            "--auto", "torst,ssl_err", "--disorder", "1", "--tlsrec", "1+s",
            "--auto", "torst,ssl_err", "--disoob", "1+s", "--tlsrec", "3+s",
            "--auto", "torst,ssl_err", "--split", "1", "--split", "1+s", "--split", "0+sm", "--split", "-1+se", "--tlsrec", "1+s",
            "--auto", "torst,ssl_err", "--fake", "-1+s", "--ttl", "5", "--fake-sni", "www.google.com", "--fake-tls-mod", "rand", "--tlsrec", "1+s",
            "--auto", "torst,ssl_err", "--oob", "1+s"
    };

    private static final boolean sAvailable;
    private static volatile int sPort = -1;
    private static Thread sLoopThread;

    static {
        boolean loaded = false;
        try {
            System.loadLibrary("ciadpi");
            loaded = true;
        } catch (UnsatisfiedLinkError e) {
            safeLog("NativeCiadpi unavailable: " + e.getMessage());
        }
        sAvailable = loaded;
    }

    private NativeCiadpi() {
    }

    private static native int nativeCreateSocket(String[] args);

    private static native int nativeStartLoop();

    private static native void nativeStop();

    private static void safeLog(String msg) {
        try {
            android.util.Log.i(TAG, msg);
        } catch (Throwable ignored) {
            System.out.println("[" + TAG + "] " + msg);
        }
    }

    public static boolean isAvailable() {
        return sAvailable;
    }

    public static int getActivePort() {
        return sPort;
    }

    public static boolean isRunning() {
        return sPort > 0;
    }

    public static synchronized int ensureStarted() {
        return ensureStarted(DEFAULT_ARGS);
    }

    public static synchronized int ensureStarted(String[] args) {
        if (sPort > 0) {
            return sPort;
        }
        if (!sAvailable) {
            return -1;
        }
        if (sLoopThread != null && sLoopThread.isAlive()) {
            try {
                nativeStop();
                sLoopThread.join(1500);
            } catch (InterruptedException e) {
                Thread.currentThread().interrupt();
            }
            sLoopThread = null;
        }
        int port;
        try {
            port = nativeCreateSocket(args != null ? args : DEFAULT_ARGS);
        } catch (Throwable t) {
            safeLog("NativeCiadpi create failed: " + t.getMessage());
            return -1;
        }
        if (port <= 0) {
            safeLog("NativeCiadpi bind failed (port=" + port + ")");
            return -1;
        }
        sPort = port;
        Thread t = new Thread(() -> {
            try {
                nativeStartLoop();
            } catch (Throwable err) {
                safeLog("NativeCiadpi loop error: " + err.getMessage());
            } finally {
                sPort = -1;
            }
        }, "ciadpi-loop");
        t.setDaemon(true);
        sLoopThread = t;
        t.start();
        safeLog("NativeCiadpi started on 127.0.0.1:" + port);
        return port;
    }

    public static synchronized void stop() {
        Thread t = sLoopThread;
        int port = sPort;
        if (port <= 0 && (t == null || !t.isAlive())) {
            sPort = -1;
            sLoopThread = null;
            return;
        }
        try {
            nativeStop();
        } catch (Throwable tErr) {
            safeLog("NativeCiadpi stop error: " + tErr.getMessage());
        }
        if (t != null && t != Thread.currentThread()) {
            try {
                t.join(1500);
            } catch (InterruptedException e) {
                Thread.currentThread().interrupt();
            }
        }
        sLoopThread = null;
        sPort = -1;
        safeLog("NativeCiadpi stopped");
    }
}
