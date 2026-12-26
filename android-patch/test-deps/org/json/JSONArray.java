package org.json;

import java.util.ArrayList;
import java.util.List;

public class JSONArray {
    private final List<Object> mList = new ArrayList<>();

    public JSONArray() {
    }

    public JSONArray put(Object value) {
        mList.add(value);
        return this;
    }

    public int length() {
        return mList.size();
    }

    public Object get(int index) throws JSONException {
        if (index < 0 || index >= mList.size()) {
            throw new JSONException("Index out of bounds: " + index);
        }
        return mList.get(index);
    }

    public String getString(int index) throws JSONException {
        Object v = get(index);
        if (v instanceof String) {
            return (String) v;
        }
        throw new JSONException("Value is not a String at " + index);
    }
}
