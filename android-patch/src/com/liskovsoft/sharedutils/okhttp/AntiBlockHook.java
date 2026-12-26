package com.liskovsoft.sharedutils.okhttp;

import com.liskovsoft.sharedutils.prefs.GlobalPreferences;

import java.net.InetAddress;
import java.net.UnknownHostException;
import java.util.List;

import okhttp3.Dns;
import okhttp3.OkHttpClient;

/**
 * Dynamic Anti-block coordinator hooked into OkHttpCommons and MediaHttpClient.
 * Checking {@link #isEnabled()} dynamically means cached OkHttpClient instances (including
 * RetrofitOkHttpHelper's lazy singleton) immediately pick up toggling without needing a restart.
 */
public final class AntiBlockHook {
    private static volatile boolean sEnabled = false;
    private static final AntiBlockSocketFactory.DynamicAntiBlockSocketFactory SOCKET_FACTORY =
            new AntiBlockSocketFactory.DynamicAntiBlockSocketFactory();
    private static volatile Dns sGoogleDns;
    private static volatile Dns sDohDns;

    private AntiBlockHook() {
    }

    public static void setEnabled(boolean enabled) {
        sEnabled = enabled;
        if (enabled) {
            Thread startThread = new Thread(NativeCiadpi::ensureStarted, "anti-block-start");
            startThread.setDaemon(true);
            startThread.start();
        } else {
            Thread stopThread = new Thread(NativeCiadpi::stop, "anti-block-stop");
            stopThread.setDaemon(true);
            stopThread.start();
        }
    }

    public static boolean isEnabled() {
        return sEnabled;
    }

    private static Dns googleDns() {
        Dns dns = sGoogleDns;
        if (dns == null) {
            synchronized (AntiBlockHook.class) {
                dns = sGoogleDns;
                if (dns == null) {
                    dns = PublicDnsResolver.google();
                    sGoogleDns = dns;
                }
            }
        }
        return dns;
    }

    static Dns dohDns() {
        Dns dns = sDohDns;
        if (dns == null) {
            synchronized (AntiBlockHook.class) {
                dns = sDohDns;
                if (dns == null) {
                    dns = new DoHResolver(googleDns());
                    sDohDns = dns;
                }
            }
        }
        return dns;
    }

    /**
     * Replaces OkHttpCommons.setupBuilder's DNS switch while preserving exact stock behavior when
     * Anti-block is OFF, and layering DynamicAntiBlockSocketFactory + Encrypted DoH when ON.
     */
    public static void configureApiBuilder(OkHttpClient.Builder builder) {
        Dns stockDns = Dns.SYSTEM;
        if (GlobalPreferences.sInstance != null) {
            int dnsType = GlobalPreferences.sInstance.getPreferredDnsType();
            if (dnsType == GlobalPreferences.DNS_TYPE_IPV4) {
                stockDns = new OkHttpDNSSelector(OkHttpDNSSelector.IPvMode.IPV4_FIRST);
            } else if (dnsType == GlobalPreferences.DNS_TYPE_GOOGLE) {
                stockDns = googleDns();
            }
        }
        builder.dns(new DynamicAntiBlockDns(stockDns));
        builder.socketFactory = SOCKET_FACTORY;
    }

    public static void configureMediaBuilder(OkHttpClient.Builder builder) {
        builder.socketFactory = SOCKET_FACTORY;
    }

    public static Dns getMediaUpstreamDns() {
        return new DynamicAntiBlockDns(Dns.SYSTEM);
    }

    static final class DynamicAntiBlockDns implements Dns {
        private final Dns mStockDns;

        DynamicAntiBlockDns(Dns stockDns) {
            mStockDns = stockDns;
        }

        @Override
        public List<InetAddress> lookup(String hostname) throws UnknownHostException {
            if (sEnabled) {
                return dohDns().lookup(hostname);
            }
            return mStockDns.lookup(hostname);
        }
    }
}
