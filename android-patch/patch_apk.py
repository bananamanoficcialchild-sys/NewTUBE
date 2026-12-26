#!/usr/bin/env python3
import argparse
import glob
import os
import re
import shutil
import subprocess
import tempfile


def find_single(root, pattern):
    matches = glob.glob(os.path.join(root, "smali*", pattern))
    if len(matches) != 1:
        raise RuntimeError(f"Expected 1 match for {pattern}, found {len(matches)}: {matches}")
    return matches[0]


def replace_method_region(path, method_header_sub, transform):
    with open(path, "r", encoding="utf-8") as f:
        text = f.read()

    pattern = re.compile(
        rf"(^\.method [^\n]*{re.escape(method_header_sub)}[^\n]*\n)(.*?)(^\.end method\b)",
        re.MULTILINE | re.DOTALL,
    )
    matches = list(pattern.finditer(text))
    if len(matches) != 1:
        raise RuntimeError(f"Expected 1 method matching {method_header_sub!r} in {path}, found {len(matches)}")

    m = matches[0]
    new_body = transform(m.group(2))
    updated = text[: m.start(2)] + new_body + text[m.end(2) :]
    with open(path, "w", encoding="utf-8") as f:
        f.write(updated)
    print(f"  [hooked] {os.path.basename(path)} :: {method_header_sub}")


def next_smali_dir(unpacked_dir):
    max_idx = 1
    for name in os.listdir(unpacked_dir):
        if name == "smali":
            max_idx = max(max_idx, 1)
        elif name.startswith("smali_classes"):
            suffix = name[len("smali_classes") :]
            if suffix.isdigit():
                max_idx = max(max_idx, int(suffix))
    return os.path.join(unpacked_dir, f"smali_classes{max_idx + 1}")


def run(cmd):
    print("+", " ".join(cmd))
    subprocess.run(cmd, check=True)


def hook_mobile_main_application(unpacked):
    path = find_single(unpacked, "com/newtube/mobile/MobileMainApplication.smali")

    def tx(body):
        target = "    move-object/from16 v0, p0\n"
        if body.count(target) != 1:
            raise RuntimeError("Could not find unique move-object/from16 v0, p0 in MobileMainApplication.onCreate")
        inject = (
            target
            + "\n    invoke-static {v0}, Lcom/newtube/mobile/ui/common/AntiBlockPrefs;->init(Landroid/content/Context;)V\n"
        )
        return body.replace(target, inject, 1)

    replace_method_region(path, " onCreate()V", tx)


def hook_okhttp_commons(unpacked):
    path = find_single(unpacked, "com/liskovsoft/sharedutils/okhttp/OkHttpCommons.smali")

    def tx(body):
        proxy_call = "    invoke-static {p0}, Lcom/liskovsoft/sharedutils/okhttp/OkHttpCommons;->setupProxy(Lokhttp3/OkHttpClient$Builder;)V\n"
        if body.count(proxy_call) != 1:
            raise RuntimeError("Could not find unique setupProxy call in OkHttpCommons.setupBuilder")
        # Keep .locals and .param lines, replace the DNS switch block before setupProxy, and strip :pswitch_data_0.
        head_match = re.match(r"(\s*\.locals \d+\s*\n(?:\s*\.param[^\n]*\n)*)", body)
        if not head_match:
            raise RuntimeError("Could not find locals/param preamble in OkHttpCommons.setupBuilder")
        prefix = head_match.group(1)
        idx = body.index(proxy_call)
        tail = body[idx:]
        tail = re.sub(r"\n\s*:pswitch_data_0\s*\n\s*\.packed-switch[\s\S]*?\.end packed-switch\s*\n?", "\n", tail)
        hook_line = (
            "\n    invoke-static {p0}, Lcom/liskovsoft/sharedutils/okhttp/AntiBlockHook;->configureApiBuilder(Lokhttp3/OkHttpClient$Builder;)V\n\n"
        )
        return prefix + hook_line + tail

    replace_method_region(path, "setupBuilder(Lokhttp3/OkHttpClient$Builder;)Lokhttp3/OkHttpClient$Builder;", tx)


def hook_media_http_client(unpacked):
    path = find_single(unpacked, "com/newtube/mobile/player/MediaHttpClient.smali")

    def tx(body):
        anchor = "    invoke-static {}, Lcom/newtube/mobile/player/MediaAddressPreference;->shared()Lcom/newtube/mobile/player/MediaAddressPreference;\n"
        dns_line = "    sget-object v2, Lokhttp3/Dns;->SYSTEM:Lokhttp3/Dns;\n"
        if body.count(anchor) != 1:
            raise RuntimeError("Could not find unique MediaAddressPreference.shared() anchor in MediaHttpClient.build")
        if body.count(dns_line) != 1:
            raise RuntimeError("Could not find unique Dns.SYSTEM line in MediaHttpClient.build")
        body = body.replace(
            anchor,
            "    invoke-static {v0}, Lcom/liskovsoft/sharedutils/okhttp/AntiBlockHook;->configureMediaBuilder(Lokhttp3/OkHttpClient$Builder;)V\n\n"
            + anchor,
            1,
        )
        body = body.replace(
            dns_line,
            "    invoke-static {}, Lcom/liskovsoft/sharedutils/okhttp/AntiBlockHook;->getMediaUpstreamDns()Lokhttp3/Dns;\n\n    move-result-object v2\n",
            1,
        )
        return body

    replace_method_region(path, "build(Lokhttp3/OkHttpClient;)Lokhttp3/OkHttpClient;", tx)


def hook_settings_page_fragment(unpacked):
    path = find_single(unpacked, "com/newtube/mobile/ui/settings/SettingsPageFragment.smali")

    def tx(body):
        head_match = re.match(r"(\s*\.locals \d+\s*\n(?:\s*\.param[^\n]*\n)*)", body)
        if not head_match:
            raise RuntimeError("Could not find locals/param preamble in SettingsPageFragment.onRowClicked")
        prefix = head_match.group(1)
        inject = (
            "\n    invoke-static {p0}, Lcom/newtube/mobile/ui/settings/AntiBlockSettingsHelper;->setActivePage(Lcom/newtube/mobile/ui/settings/SettingsPageFragment;)V\n"
        )
        return prefix + inject + body[head_match.end() :]

    replace_method_region(path, "onRowClicked(Lcom/newtube/mobile/ui/settings/SettingsRow;)V", tx)


def hook_player_pages(unpacked):
    path = find_single(unpacked, "com/newtube/mobile/ui/settings/PlayerPages.smali")

    def tx_append(body):
        anchor = '    .local v2, "networkData":Lcom/liskovsoft/smartyoutubetv2/common/prefs/NetworkData;\n'
        if body.count(anchor) != 1:
            raise RuntimeError("Could not find unique networkData local in PlayerPages.appendAdvancedNetworkRows")
        return body.replace(
            anchor,
            anchor
            + "\n    invoke-static {p0, p1}, Lcom/newtube/mobile/ui/settings/AntiBlockSettingsHelper;->appendRow(Landroid/content/Context;Ljava/util/List;)V\n",
            1,
        )

    def tx_proxy(body):
        block = re.compile(
            r"    if-eqz p3, :cond_0\s*\n\s*const/4 v0, 0x1\s*\n\s*goto :goto_0\s*\n\s*:cond_0\s*\n\s*const/4 v0, 0x2\s*\n\s*:goto_0\s*\n"
        )
        if len(block.findall(body)) != 1:
            raise RuntimeError("Could not find unique proxy dataSource branch in lambda$appendAdvancedNetworkRows$0")
        return block.sub(
            "    invoke-static {p2, p3}, Lcom/newtube/mobile/ui/settings/AntiBlockSettingsHelper;->proxyDataSource(Landroid/content/Context;Z)I\n\n    move-result v0\n\n",
            body,
            count=1,
        )

    replace_method_region(path, "appendAdvancedNetworkRows(", tx_append)
    replace_method_region(path, "lambda$appendAdvancedNetworkRows$0(", tx_proxy)


def hook_app_version_checker(unpacked):
    path = find_single(unpacked, "com/liskovsoft/appupdatechecker2/core/AppVersionChecker.smali")

    def tx(body):
        head_match = re.match(r"(\s*\.locals \d+\s*\n(?:\s*\.param[^\n]*\n)*)", body)
        if not head_match:
            raise RuntimeError("Could not find locals/param preamble in AppVersionChecker.triggerFromJson")
        prefix = head_match.group(1)
        inject = (
            "\n    iget-object v0, p0, Lcom/liskovsoft/appupdatechecker2/core/AppVersionChecker;->mContext:Landroid/content/Context;\n\n"
            "    iget v1, p0, Lcom/liskovsoft/appupdatechecker2/core/AppVersionChecker;->mCurrentAppVersion:I\n\n"
            "    invoke-static {v0, p1, v1}, Lcom/newtube/mobile/ui/common/AntiBlockUpdateGate;->transformManifest(Landroid/content/Context;Lorg/json/JSONObject;I)Lorg/json/JSONObject;\n\n"
            "    move-result-object p1\n"
        )
        return prefix + inject + body[head_match.end() :]

    replace_method_region(path, "triggerFromJson(Lorg/json/JSONObject;)V", tx)


def inject_native_libs(unpacked, native_libs_dir):
    lib_root = os.path.join(unpacked, "lib")
    if not os.path.isdir(lib_root):
        raise RuntimeError(f"No lib/ directory found in unpacked APK: {lib_root}")
    abis = sorted(d for d in os.listdir(lib_root) if os.path.isdir(os.path.join(lib_root, d)))
    if not abis:
        raise RuntimeError(f"No ABI subdirectories found under {lib_root}")
    for abi in abis:
        src = os.path.join(native_libs_dir, abi, "libciadpi.so")
        if not os.path.isfile(src):
            raise RuntimeError(f"Missing native library for ABI {abi}: {src}")
        dst = os.path.join(lib_root, abi, "libciadpi.so")
        shutil.copy2(src, dst)
        print(f"  [native] Injected lib/{abi}/libciadpi.so ({os.path.getsize(dst)} bytes)")


def bump_version(unpacked, version_code, version_name):
    yml_path = os.path.join(unpacked, "apktool.yml")
    with open(yml_path, "r", encoding="utf-8") as f:
        yml = f.read()

    yml, n1 = re.subn(r"(?m)^(\s*versionCode:\s*)['\"]?\d+['\"]?$", rf"\g<1>{version_code}", yml)
    yml, n2 = re.subn(r"(?m)^(\s*versionName:\s*)['\"]?[^'\"\n]+['\"]?$", rf"\g<1>{version_name}", yml)
    if n1 != 1 or n2 != 1:
        raise RuntimeError(f"Failed to update versionInfo in apktool.yml (n1={n1}, n2={n2})")
    with open(yml_path, "w", encoding="utf-8") as f:
        f.write(yml)
    print(f"  [version] versionCode={version_code}, versionName={version_name}")


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--input", required=True)
    parser.add_argument("--output", required=True)
    parser.add_argument("--smali-dir", required=True)
    parser.add_argument("--apktool", required=True)
    parser.add_argument("--build-tools", required=True)
    parser.add_argument("--keystore", required=True)
    parser.add_argument("--native-libs", default=None)
    parser.add_argument("--version-code", default="11737")
    parser.add_argument("--version-name", default="1.17.37")
    args = parser.parse_args()

    work = tempfile.mkdtemp(prefix="newtube-patch-")
    try:
        unpacked = os.path.join(work, "apk")
        unsigned_apk = os.path.join(work, "unsigned.apk")
        aligned_apk = os.path.join(work, "aligned.apk")

        run(["java", "-jar", args.apktool, "d", "-f", "-o", unpacked, args.input])

        target_smali = next_smali_dir(unpacked)
        print(f"  [inject] Copying patch smali into {target_smali}")
        shutil.copytree(args.smali_dir, target_smali)

        if args.native_libs:
            inject_native_libs(unpacked, args.native_libs)

        hook_mobile_main_application(unpacked)
        hook_okhttp_commons(unpacked)
        hook_media_http_client(unpacked)
        hook_settings_page_fragment(unpacked)
        hook_player_pages(unpacked)
        hook_app_version_checker(unpacked)
        bump_version(unpacked, args.version_code, args.version_name)

        run(["java", "-jar", args.apktool, "b", "-f", "-o", unsigned_apk, unpacked])
        run([os.path.join(args.build_tools, "zipalign"), "-p", "-f", "4", unsigned_apk, aligned_apk])

        os.makedirs(os.path.dirname(os.path.abspath(args.output)), exist_ok=True)
        run(
            [
                os.path.join(args.build_tools, "apksigner"),
                "sign",
                "--v4-signing-enabled",
                "false",
                "--ks",
                args.keystore,
                "--ks-pass",
                "pass:android",
                "--key-pass",
                "pass:android",
                "--ks-key-alias",
                "androiddebugkey",
                "--out",
                args.output,
                aligned_apk,
            ]
        )
        run([os.path.join(args.build_tools, "apksigner"), "verify", args.output])
        print(f"SUCCESS: {args.output}")
    finally:
        shutil.rmtree(work, ignore_errors=True)


if __name__ == "__main__":
    main()
