package org.json;

import java.util.Iterator;
import java.util.LinkedHashMap;
import java.util.Map;

public class JSONObject {
    private final Map<String, Object> mMap = new LinkedHashMap<>();

    public JSONObject() {
    }

    public boolean has(String name) {
        return mMap.containsKey(name);
    }

    public JSONObject put(String name, Object value) throws JSONException {
        if (name == null) {
            throw new JSONException("Null key");
        }
        if (value == null) {
            mMap.remove(name);
        } else {
            mMap.put(name, value);
        }
        return this;
    }

    public JSONObject put(String name, int value) throws JSONException {
        return put(name, Integer.valueOf(value));
    }

    public JSONObject put(String name, long value) throws JSONException {
        return put(name, Long.valueOf(value));
    }

    public JSONObject put(String name, boolean value) throws JSONException {
        return put(name, Boolean.valueOf(value));
    }

    public Object get(String name) throws JSONException {
        if (!mMap.containsKey(name)) {
            throw new JSONException("No value for " + name);
        }
        return mMap.get(name);
    }

    public JSONObject getJSONObject(String name) throws JSONException {
        Object v = get(name);
        if (v instanceof JSONObject) {
            return (JSONObject) v;
        }
        throw new JSONException("Value for " + name + " is not JSONObject");
    }

    public JSONObject optJSONObject(String name) {
        Object v = mMap.get(name);
        return (v instanceof JSONObject) ? (JSONObject) v : null;
    }

    public JSONArray optJSONArray(String name) {
        Object v = mMap.get(name);
        return (v instanceof JSONArray) ? (JSONArray) v : null;
    }

    public String optString(String name, String fallback) {
        Object v = mMap.get(name);
        if (v == null) {
            return fallback;
        }
        return String.valueOf(v);
    }

    public int optInt(String name, int fallback) {
        Object v = mMap.get(name);
        if (v instanceof Number) {
            return ((Number) v).intValue();
        }
        if (v instanceof String) {
            try {
                return Integer.parseInt((String) v);
            } catch (NumberFormatException ignored) {
            }
        }
        return fallback;
    }

    public boolean optBoolean(String name, boolean fallback) {
        Object v = mMap.get(name);
        if (v instanceof Boolean) {
            return (Boolean) v;
        }
        if (v instanceof String) {
            return Boolean.parseBoolean((String) v);
        }
        return fallback;
    }

    public Iterator<String> keys() {
        return mMap.keySet().iterator();
    }
}
