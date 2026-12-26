package com.newtube.mobile.ui.settings;

import java.util.function.BooleanSupplier;

public final class SettingsRow {
    public interface Toggle {
        void set(boolean on);
    }

    public static SettingsRow toggle(CharSequence title, CharSequence summary, BooleanSupplier checked, Toggle toggle) {
        return null;
    }

    public SettingsRow keywords(CharSequence words) {
        return this;
    }
}
