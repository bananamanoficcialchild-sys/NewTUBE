package com.newtube.mobile.ui.common;

import android.content.Context;
import android.content.SharedPreferences;

import com.liskovsoft.sharedutils.okhttp.AntiBlockHook;
import com.liskovsoft.sharedutils.okhttp.OkHttpManager;
import com.liskovsoft.smartyoutubetv2.common.prefs.GeneralData;
import com.liskovsoft.smartyoutubetv2.common.prefs.PlayerTweaksData;

/**
 * Persists and applies the Anti-block toggle for v1.17.35+.
 */
public final class AntiBlockPrefs {
    private static final String PREFS_NAME = "newtube_anti_block";
    private static final String KEY_ENABLED = "anti_block_enabled";

    private AntiBlockPrefs() {
    }

    private static SharedPreferences prefs(Context context) {
        Context app = context.getApplicationContext();
        if (app == null) {
            app = context;
        }
        return app.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE);
    }

    public static boolean isEnabled(Context context) {
        return prefs(context).getBoolean(KEY_ENABLED, false);
    }

    public static void init(Context context) {
        AntiBlockHook.setEnabled(isEnabled(context));
    }

    public static void apply(Context context, boolean enabled) {
        Context app = context.getApplicationContext();
        if (app == null) {
            app = context;
        }
        prefs(app).edit().putBoolean(KEY_ENABLED, enabled).apply();
        AntiBlockHook.setEnabled(enabled);

        PlayerTweaksData tweaks = PlayerTweaksData.instance(app);
        GeneralData generalData = GeneralData.instance(app);
        int dataSource = (enabled || generalData.isProxyEnabled()) ? 1 : 2;
        tweaks.setPlayerDataSource(dataSource);

        // Closing pooled Conscrypt TLS sockets sends close_notify over the network; never run on main thread.
        Thread evictThread = new Thread(OkHttpManager::evictConnections, "anti-block-evict");
        evictThread.setDaemon(true);
        evictThread.start();
    }
}
