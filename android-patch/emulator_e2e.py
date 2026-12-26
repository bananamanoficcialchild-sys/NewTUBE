#!/usr/bin/env python3
import argparse
import os
import re
import subprocess
import sys
import time
import xml.etree.ElementTree as ET

PKG = "io.github.aleixrodriala.arc.debug"
LAUNCHER = f"{PKG}/com.newtube.mobile.LauncherNewTube"
SETTINGS_ACT = f"{PKG}/com.newtube.mobile.ui.settings.MobileSettingsActivity"
FATAL_PATTERNS = [
    "FATAL EXCEPTION",
    "VerifyError",
    "NoSuchMethodError",
    "NoSuchFieldError",
    "ClassNotFoundException",
    "NoClassDefFoundError",
    "LinkageError",
]


def adb(*args, check=True):
    cmd = ["adb", *args]
    res = subprocess.run(cmd, capture_output=True, text=True, check=False)
    if check and res.returncode != 0:
        raise RuntimeError(f"Command failed ({res.returncode}): {' '.join(cmd)}\nstdout: {res.stdout}\nstderr: {res.stderr}")
    return res


def check_logcat_clean(stage):
    res = adb("logcat", "-d", "-v", "brief", check=False)
    log = res.stdout or ""
    bad_lines = []
    lines = log.splitlines()
    for i, line in enumerate(lines):
        if any(pat in line for pat in FATAL_PATTERNS):
            ctx = "\n".join(lines[max(0, i - 1) : min(len(lines), i + 12)])
            if PKG in ctx or "newtube" in ctx.lower() or "liskovsoft" in ctx.lower() or "AntiBlock" in ctx or "FATAL EXCEPTION" in line:
                # Ignore Android system-server unrelated noise if clearly another process
                if "Process: " in ctx and PKG not in ctx and "AndroidRuntime" in ctx:
                    continue
                bad_lines.append(ctx)
    if bad_lines:
        print(f"=== LOGCAT ERRORS AT STAGE: {stage} ===")
        for b in bad_lines[:5]:
            print(b)
            print("---")
        raise AssertionError(f"Crash/linkage error detected in logcat at stage: {stage}")
    print(f"[OK] logcat clean at stage: {stage}")


def dump_ui():
    adb("shell", "rm", "-f", "/sdcard/window_dump.xml", check=False)
    res = adb("shell", "uiautomator", "dump", "/sdcard/window_dump.xml", check=False)
    if res.returncode != 0:
        time.sleep(1.0)
        adb("shell", "uiautomator", "dump", "/sdcard/window_dump.xml")
    xml_text = adb("shell", "cat", "/sdcard/window_dump.xml").stdout
    return ET.fromstring(xml_text)


def parse_bounds(bounds_str):
    m = re.match(r"\[(\d+),(\d+)\]\[(\d+),(\d+)\]", bounds_str or "")
    if not m:
        return None
    x1, y1, x2, y2 = map(int, m.groups())
    return ((x1 + x2) // 2, (y1 + y2) // 2)


def find_node_by_text(root, target_text):
    for node in root.iter("node"):
        txt = node.attrib.get("text", "")
        cd = node.attrib.get("content-desc", "")
        if txt == target_text or cd == target_text:
            return node
    for node in root.iter("node"):
        txt = node.attrib.get("text", "")
        if target_text.lower() in txt.lower():
            return node
    return None


def find_all_texts(root):
    out = []
    for node in root.iter("node"):
        t = node.attrib.get("text", "").strip()
        if t:
            out.append(t)
    return out


def scroll_down():
    size_out = adb("shell", "wm", "size").stdout
    m = re.search(r"(\d+)x(\d+)", size_out)
    w, h = (int(m.group(1)), int(m.group(2))) if m else (1080, 1920)
    adb("shell", "input", "swipe", str(w // 2), str(int(h * 0.78)), str(w // 2), str(int(h * 0.25)), "400")
    time.sleep(1.0)


def find_with_scroll(label, max_scrolls=8):
    for attempt in range(max_scrolls + 1):
        root = dump_ui()
        node = find_node_by_text(root, label)
        if node is not None:
            return root, node
        if attempt < max_scrolls:
            scroll_down()
    texts = find_all_texts(dump_ui())
    raise AssertionError(f"Could not find UI text {label!r} after {max_scrolls} scrolls. Visible texts: {texts[:30]}")


def find_switch_checked_for_row(root, label):
    for parent in root.iter("node"):
        texts = [n.attrib.get("text", "") for n in parent.iter("node")]
        if label in texts:
            switches = [n for n in parent.iter("node") if "Switch" in n.attrib.get("class", "") or n.attrib.get("checkable") == "true"]
            if len(switches) == 1:
                return switches[0].attrib.get("checked")
    # Fallback: check content-desc
    for node in root.iter("node"):
        if label in node.attrib.get("content-desc", "") and node.attrib.get("checkable") == "true":
            return node.attrib.get("checked")
    return None


def read_antiblock_pref():
    for cmd in [
        ("shell", "run-as", PKG, "cat", "shared_prefs/newtube_anti_block.xml"),
        ("shell", "cat", f"/data/data/{PKG}/shared_prefs/newtube_anti_block.xml"),
    ]:
        res = adb(*cmd, check=False)
        if res.returncode == 0 and res.stdout.strip():
            return res.stdout.strip()
    return ""


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--apk", required=True)
    parser.add_argument("--expected-version-code", default="11736")
    parser.add_argument("--expected-version-name", default="1.17.36")
    args = parser.parse_args()

    print(f"=== E2E Testing {args.apk} on Android Emulator ===")
    adb("wait-for-device")
    adb("root", check=False)
    time.sleep(1)

    # Dismiss any ANR / lockscreen before starting
    adb("shell", "wm", "dismiss-keyguard", check=False)
    adb("shell", "input", "keyevent", "82", check=False)
    adb("logcat", "-c")

    print("[1/7] Installing APK...")
    adb("install", "-r", args.apk)

    print("[2/7] Verifying installed version...")
    pkg_info = adb("shell", "dumpsys", "package", PKG).stdout
    assert f"versionCode={args.expected_version_code}" in pkg_info, f"Expected versionCode={args.expected_version_code}"
    assert f"versionName={args.expected_version_name}" in pkg_info, f"Expected versionName={args.expected_version_name}"
    print(f"[OK] Installed {PKG} versionCode={args.expected_version_code} versionName={args.expected_version_name}")

    print("[3/7] Launching via real default launcher alias LauncherNewTube...")
    start_out = adb("shell", "am", "start", "-W", "-n", LAUNCHER).stdout
    print(start_out.strip())
    time.sleep(6)
    pid = adb("shell", "pidof", PKG, check=False).stdout.strip()
    assert pid, "App process is not running 6s after launch!"
    print(f"[OK] App running with PID={pid}")
    check_logcat_clean("app launch")

    print("[4/7] Opening MobileSettingsActivity...")
    adb("shell", "am", "start", "-W", "-n", SETTINGS_ACT)
    time.sleep(2.5)
    check_logcat_clean("open settings")

    print("[5/7] Finding and tapping 'Advanced'...")
    _, adv_node = find_with_scroll("Advanced", max_scrolls=8)
    cx, cy = parse_bounds(adv_node.attrib.get("bounds"))
    adb("shell", "input", "tap", str(cx), str(cy))
    time.sleep(2.0)
    check_logcat_clean("open Advanced settings")

    print("[6/7] Finding 'Anti-block' row and testing live toggle...")
    root, ab_node = find_with_scroll("Anti-block", max_scrolls=10)
    before = find_switch_checked_for_row(root, "Anti-block")
    print(f"[OK] Found Anti-block row! checked_before={before}")
    cx, cy = parse_bounds(ab_node.attrib.get("bounds"))
    adb("shell", "input", "tap", str(cx), str(cy))

    outcome = None
    for sec in range(1, 20):
        time.sleep(1.0)
        check_logcat_clean(f"anti-block probe +{sec}s")
        ui = dump_ui()
        texts = find_all_texts(ui)
        if any("Testing anti-block" in t for t in texts):
            print(f"  ... still testing (+{sec}s)")
            continue
        if any("couldn't connect" in t.lower() or "turn on a vpn" in t.lower() for t in texts):
            outcome = "failed_dialog"
            print(f"[OK] Live test failed gracefully and showed Wi-Fi/VPN dialog (+{sec}s): {texts[:10]}")
            ok_btn = find_node_by_text(ui, "OK")
            if ok_btn is not None:
                ox, oy = parse_bounds(ok_btn.attrib.get("bounds"))
                adb("shell", "input", "tap", str(ox), str(oy))
                time.sleep(1.0)
            break
        checked_after = find_switch_checked_for_row(ui, "Anti-block")
        if checked_after == "true":
            outcome = "enabled"
            print(f"[OK] Live test PASSED and Anti-block toggled ON (+{sec}s)!")
            break

    if outcome is None:
        raise AssertionError(f"Anti-block toggle did not reach enabled or VPN-dialog state! Visible: {find_all_texts(dump_ui())[:25]}")

    pref_xml = read_antiblock_pref()
    print(f"[OK] SharedPrefs newtube_anti_block.xml: {pref_xml}")
    if outcome == "enabled":
        assert 'value="true"' in pref_xml, f"Expected pref true, got: {pref_xml}"
        log_on = adb("logcat", "-d", "-v", "brief", check=False).stdout or ""
        assert "NativeCiadpi started on 127.0.0.1:" in log_on, (
            "Expected NativeCiadpi to start on 127.0.0.1 during live test! Relevant logcat:\n"
            + "\n".join(l for l in log_on.splitlines() if "AntiBlock" in l or "ciadpi" in l.lower())
        )
        print("[OK] Confirmed NativeCiadpi started on 127.0.0.1 in logcat!")
        print("[7/7] Toggling Anti-block back OFF and verifying persistence...")
        root2, ab_node2 = find_with_scroll("Anti-block", max_scrolls=2)
        cx, cy = parse_bounds(ab_node2.attrib.get("bounds"))
        adb("shell", "input", "tap", str(cx), str(cy))
        time.sleep(2.0)
        root3 = dump_ui()
        checked_off = find_switch_checked_for_row(root3, "Anti-block")
        pref_xml_off = read_antiblock_pref()
        print(f"[OK] After toggle OFF: checked={checked_off}, pref={pref_xml_off}")
        assert checked_off == "false", f"Expected switch OFF, got {checked_off}"
        assert 'value="false"' in pref_xml_off, f"Expected pref false, got {pref_xml_off}"
        log_off = adb("logcat", "-d", "-v", "brief", check=False).stdout or ""
        assert "NativeCiadpi stopped" in log_off, (
            "Expected NativeCiadpi stopped message in logcat after toggling OFF!"
        )
        print("[OK] Confirmed NativeCiadpi stopped cleanly in logcat!")
    else:
        assert 'value="true"' not in pref_xml, f"Expected pref NOT true on failure, got: {pref_xml}"
        log_fail = adb("logcat", "-d", "-v", "brief", check=False).stdout or ""
        assert "NativeCiadpi started on 127.0.0.1:" in log_fail, "Expected NativeCiadpi to be probed during live test"
        print("[7/7] Verified Anti-block stayed OFF after failed/slow live probe.")

    # Confirm app is still alive and completely crash-free
    pid_end = adb("shell", "pidof", PKG, check=False).stdout.strip()
    assert pid_end, "App died before end of E2E test!"
    check_logcat_clean("final")
    print(f"=== E2E PASSED (outcome={outcome}, pid={pid_end}) ===")


if __name__ == "__main__":
    main()
