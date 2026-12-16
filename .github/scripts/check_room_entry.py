import re
import subprocess
import time
import xml.etree.ElementTree as ET

import uiautomator2 as u2

DEVICE = u2.connect()
DEVICE.jsonrpc.setConfigurator({"waitForIdleTimeout": 0, "waitForSelectorTimeout": 0})


def dump_hierarchy():
    global DEVICE
    try:
        return DEVICE.dump_hierarchy()
    except Exception as error:
        if "offline" not in str(error).lower():
            raise
        print("Android emulator went offline; reconnecting UI automation...", flush=True)
        subprocess.run(["adb", "wait-for-device"], check=True, timeout=45,
                       stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
        DEVICE = u2.connect()
        DEVICE.jsonrpc.setConfigurator({"waitForIdleTimeout": 0, "waitForSelectorTimeout": 0})
        return DEVICE.dump_hierarchy()


def adb(*args):
    return subprocess.check_output(["adb", *args], text=True, timeout=20)


def node_label(node):
    return (node.get("content-desc", "") + " " + node.get("text", "")).strip()


def tap_node(node):
    left, top, right, bottom = map(int, re.findall(r"\d+", node.get("bounds", "")))
    adb("shell", "input", "tap", str((left + right) // 2), str((top + bottom) // 2))


def dismiss_optional_update(root):
    """Dismiss only a skippable update prompt; mandatory updates still fail.

    A freshly built APK can be older than the published app_version.json
    latest_build, so the optional update dialog may cover guest entry.
    The app only renders «لاحقاً» when skipping is allowed (not mandatory),
    and requiring «تحديث الآن» alongside it avoids tapping unrelated UI.
    """
    nodes = list(root.iter("node"))
    labels = [node_label(node) for node in nodes]
    if not any("تحديث الآن" in label for label in labels):
        return False
    for node, label in zip(nodes, labels):
        if "لاحقاً" in label:
            tap_node(node)
            print("Dismissed optional update dialog via: لاحقاً", flush=True)
            time.sleep(1)
            return True
    return False


def locate(phrase, *, tap=False, scroll=False):
    last_labels = []
    for attempt in range(18):
        try:
            root = ET.fromstring(dump_hierarchy())
        except Exception as error:
            print(f"Retrying Android UI hierarchy read: {error}", flush=True)
            time.sleep(1)
            continue
        if any("Pixel Launcher isn't responding" in node.get("text", "") for node in root.iter("node")):
            # On a busy runner the launcher may time out during APK replacement.
            DEVICE(text="Close app").click(timeout=2)
            adb("shell", "am", "start", "-W", "-n",
                "com.halla.halaa_user_app.rooms/com.halla.halaa_user_app.MainActivity")
            continue
        if dismiss_optional_update(root):
            continue
        last_labels = []
        for node in root.iter("node"):
            label = node_label(node)
            if label:
                last_labels.append(label)
            if phrase not in label:
                continue
            if tap:
                tap_node(node)
            print("Verified:", phrase, flush=True)
            return
        if scroll and attempt >= 2 and attempt % 2 == 0:
            adb("shell", "input", "swipe", "480", "1600", "480", "850", "350")
        time.sleep(1)
    raise RuntimeError(f"Missing {phrase!r} on guest test device. Visible labels: {last_labels[:45]}")



def locate_any(phrases, timeout=45):
    last_labels = []
    for _ in range(timeout):
        try:
            root = ET.fromstring(dump_hierarchy())
        except Exception as error:
            print(f"Retrying Android UI hierarchy read: {error}", flush=True)
            time.sleep(1)
            continue
        if dismiss_optional_update(root):
            continue
        last_labels = []
        for node in root.iter("node"):
            label = node_label(node)
            if label:
                last_labels.append(label)
            for phrase in phrases:
                if phrase in label:
                    print("Verified:", phrase, flush=True)
                    return phrase
        time.sleep(1)
    raise RuntimeError(f"Missing any of {phrases!r}. Visible labels: {last_labels[:45]}")


locate("دخول زائر", tap=True)
locate("هلاا | الألعاب والغرف")
locate("ديوانية نجوم هلا", tap=True, scroll=True)
entry_state = locate_any(
    [
        "ديوانية نجوم هلا",
        "غرفة halaa_r1",
        "HALAA ID: halaa_r1",
        "دخول الزائر للغرفة متوقف حالياً من الإدارة",
    ],
    timeout=45,
)
if entry_state == "دخول الزائر للغرفة متوقف حالياً من الإدارة":
    locate("تسجيل الدخول / الربط")
adb("shell", "input", "keyevent", "4")
locate("هلاا | الألعاب والغرف")
locate("دخول زائر")
