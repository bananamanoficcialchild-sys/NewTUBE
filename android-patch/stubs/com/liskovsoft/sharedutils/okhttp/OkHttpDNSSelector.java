package com.liskovsoft.sharedutils.okhttp;

import java.net.InetAddress;
import java.net.UnknownHostException;
import java.util.List;
import okhttp3.Dns;

public class OkHttpDNSSelector implements Dns {
    public enum IPvMode { IPV4_FIRST }
    public OkHttpDNSSelector(IPvMode mode) {}
    @Override public List<InetAddress> lookup(String hostname) throws UnknownHostException { return null; }
}
