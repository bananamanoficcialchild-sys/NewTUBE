package com.liskovsoft.sharedutils.prefs;

public class GlobalPreferences {
    public static final int DNS_TYPE_SYSTEM = 0;
    public static final int DNS_TYPE_IPV4 = 1;
    public static final int DNS_TYPE_GOOGLE = 2;
    public static GlobalPreferences sInstance;
    public int getPreferredDnsType() { return 0; }
}
