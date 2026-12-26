package com.newtube.mobile.ui.common;

import android.content.Context;

import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

import java.util.Iterator;

/**
 * Gates Anti-block-only app updates in {@code newtube.json} behind the user's Anti-block toggle
 * using a dedicated {@code antiBlockHash} tag.
 *
 * <ul>
 *   <li><b>Pattern A (recommended, backwards-compatible):</b> Public release stays at top level of
 *       {@code newtube.json}; an Anti-block-only release is attached under {@code package.antiblock}
 *       with a non-empty {@code antiBlockHash}, {@code versionName}, {@code versionCode},
 *       {@code changelog}, and {@code downloadUrlList*}. Only users with Anti-block enabled see
 *       that release (and only if it is newer than both their installed app and the public release).
 *       Older installs automatically ignore {@code package.antiblock}.</li>
 *   <li><b>Pattern B (fallback):</b> If {@code package.antiBlockOnly} is {@code true} (or a
 *       release entry sets {@code antiBlockOnly: true}), users with Anti-block disabled do not get
 *       notified and stay quietly at "up to date" until a public update arrives.</li>
 * </ul>
 */
public final class AntiBlockUpdateGate {
    private static final String KEY_PACKAGE = "package";
    private static final String KEY_ANTIBLOCK = "antiblock";
    private static final String KEY_HASH = "antiBlockHash";
    private static final String KEY_ONLY = "antiBlockOnly";
    private static final String KEY_VERSION_CODE = "versionCode";
    private static final String KEY_VERSION_NAME = "versionName";
    private static final String KEY_CHANGELOG = "changelog";

    private AntiBlockUpdateGate() {
    }

    public static JSONObject transformManifest(Context context, JSONObject jo, int currentAppVersion) {
        boolean enabled = false;
        try {
            enabled = context != null && AntiBlockPrefs.isEnabled(context);
        } catch (Throwable ignored) {
            enabled = false;
        }
        return transformManifest(jo, currentAppVersion, enabled);
    }

    public static JSONObject transformManifest(JSONObject jo, int currentAppVersion, boolean antiBlockEnabled) {
        if (jo == null) {
            return null;
        }
        try {
            JSONObject pkg = jo.optJSONObject(KEY_PACKAGE);
            if (pkg == null) {
                return jo;
            }

            // Pattern A: Nested package.antiblock gated by antiBlockHash.
            JSONObject ab = pkg.optJSONObject(KEY_ANTIBLOCK);
            if (ab != null && antiBlockEnabled) {
                String hash = ab.optString(KEY_HASH, "");
                int abVerCode = ab.optInt(KEY_VERSION_CODE, -1);
                String abVerName = ab.optString(KEY_VERSION_NAME, "");
                int highestPublic = findHighestPublicVersionCode(jo);
                if (!hash.isEmpty()
                        && !abVerName.isEmpty()
                        && abVerCode > currentAppVersion
                        && abVerCode > highestPublic) {
                    return promoteAntiBlockRelease(jo, ab, abVerName, abVerCode, hash);
                }
            }

            // Pattern B: Top-level package.antiBlockOnly or per-version antiBlockOnly when OFF.
            if (!antiBlockEnabled) {
                boolean topLevelOnly = pkg.optBoolean(KEY_ONLY, false)
                        || (pkg.has(KEY_HASH)
                        && !pkg.optString(KEY_HASH, "").isEmpty()
                        && pkg.optBoolean(KEY_ONLY, true));
                if (topLevelOnly) {
                    return clampAllVersionsTo(jo, currentAppVersion);
                }
                if (hasAnyAntiBlockOnlyRelease(jo)) {
                    return filterOutAntiBlockOnlyReleases(jo, currentAppVersion);
                }
            }

            return jo;
        } catch (JSONException ignored) {
            return jo;
        }
    }

    private static int findHighestPublicVersionCode(JSONObject jo) {
        int max = -1;
        Iterator<String> keys = jo.keys();
        while (keys.hasNext()) {
            String key = keys.next();
            if (KEY_PACKAGE.equals(key)) {
                continue;
            }
            JSONObject entry = jo.optJSONObject(key);
            if (entry != null && !entry.optBoolean(KEY_ONLY, false)) {
                int vc = entry.optInt(KEY_VERSION_CODE, -1);
                if (vc > max) {
                    max = vc;
                }
            }
        }
        return max;
    }

    private static JSONObject promoteAntiBlockRelease(
            JSONObject original, JSONObject ab, String abVerName, int abVerCode, String hash) throws JSONException {
        JSONObject result = new JSONObject();

        JSONObject abPkg = new JSONObject();
        abPkg.put(KEY_HASH, hash);
        Iterator<String> abKeys = ab.keys();
        while (abKeys.hasNext()) {
            String k = abKeys.next();
            if (k.startsWith("downloadUrlList") || k.startsWith("downloadSize") || "downloadUrl".equals(k)) {
                abPkg.put(k, ab.get(k));
            }
        }
        result.put(KEY_PACKAGE, abPkg);

        JSONObject abRelease = new JSONObject();
        abRelease.put(KEY_VERSION_CODE, abVerCode);
        abRelease.put(KEY_HASH, hash);
        abRelease.put(KEY_ONLY, true);
        if (ab.has(KEY_CHANGELOG)) {
            abRelease.put(KEY_CHANGELOG, ab.get(KEY_CHANGELOG));
        } else {
            abRelease.put(KEY_CHANGELOG, new JSONArray());
        }
        Iterator<String> abKeys2 = ab.keys();
        while (abKeys2.hasNext()) {
            String k = abKeys2.next();
            if (k.startsWith("changelog_")) {
                abRelease.put(k, ab.get(k));
            }
        }
        result.put(abVerName, abRelease);

        Iterator<String> origKeys = original.keys();
        while (origKeys.hasNext()) {
            String key = origKeys.next();
            if (!KEY_PACKAGE.equals(key) && !abVerName.equals(key)) {
                result.put(key, original.get(key));
            }
        }
        return result;
    }

    private static JSONObject clampAllVersionsTo(JSONObject jo, int maxVersionCode) throws JSONException {
        JSONObject result = new JSONObject();
        Iterator<String> keys = jo.keys();
        while (keys.hasNext()) {
            String key = keys.next();
            if (KEY_PACKAGE.equals(key)) {
                result.put(key, jo.get(key));
                continue;
            }
            JSONObject entry = jo.optJSONObject(key);
            if (entry != null) {
                JSONObject copy = copyObject(entry);
                int vc = copy.optInt(KEY_VERSION_CODE, maxVersionCode);
                if (vc > maxVersionCode) {
                    copy.put(KEY_VERSION_CODE, maxVersionCode);
                }
                result.put(key, copy);
            } else {
                result.put(key, jo.get(key));
            }
        }
        return result;
    }

    private static boolean hasAnyAntiBlockOnlyRelease(JSONObject jo) {
        Iterator<String> keys = jo.keys();
        while (keys.hasNext()) {
            String key = keys.next();
            if (KEY_PACKAGE.equals(key)) {
                continue;
            }
            JSONObject entry = jo.optJSONObject(key);
            if (entry != null && entry.optBoolean(KEY_ONLY, false)) {
                return true;
            }
        }
        return false;
    }

    private static JSONObject filterOutAntiBlockOnlyReleases(JSONObject jo, int currentAppVersion) throws JSONException {
        JSONObject result = new JSONObject();
        result.put(KEY_PACKAGE, jo.get(KEY_PACKAGE));
        int kept = 0;
        Iterator<String> keys = jo.keys();
        while (keys.hasNext()) {
            String key = keys.next();
            if (KEY_PACKAGE.equals(key)) {
                continue;
            }
            JSONObject entry = jo.optJSONObject(key);
            if (entry != null && entry.optBoolean(KEY_ONLY, false)) {
                continue;
            }
            result.put(key, jo.get(key));
            kept++;
        }
        if (kept == 0) {
            return clampAllVersionsTo(jo, currentAppVersion);
        }
        return result;
    }

    private static JSONObject copyObject(JSONObject src) throws JSONException {
        JSONObject copy = new JSONObject();
        Iterator<String> keys = src.keys();
        while (keys.hasNext()) {
            String k = keys.next();
            copy.put(k, src.get(k));
        }
        return copy;
    }
}
