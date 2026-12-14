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
    subprocess.check_call(["adb", *args], timeout=20)


def visible_labels():
    root = ET.fromstring(dump_hierarchy())
    return [
        (node.get("content-desc", "") + " " + node.get("text", "") + " " + node.get("hint", "")).strip()
        for node in root.iter("node")
        if node.get("content-desc") or node.get("text") or node.get("hint")
    ], root


def locate(phrase, *, tap=False, scroll=False):
    last_labels = []
    for attempt in range(24):
        try:
            last_labels, root = visible_labels()
        except Exception as error:
            print(f"Retrying Android UI hierarchy read: {error}", flush=True)
            time.sleep(1)
            continue
        for node in root.iter("node"):
            label = (node.get("content-desc", "") + " " + node.get("text", "") + " " + node.get("hint", "")).strip()
            if phrase not in label:
                continue
            if tap:
                left, top, right, bottom = map(int, re.findall(r"\d+", node.get("bounds", "")))
                adb("shell", "input", "tap", str((left + right) // 2), str((top + bottom) // 2))
                time.sleep(1)
            print("Verified:", phrase, flush=True)
            return
        if scroll and attempt >= 2 and attempt % 2 == 0:
            adb("shell", "input", "swipe", "480", "1600", "480", "850", "350")
        time.sleep(1)
    raise RuntimeError(f"Missing {phrase!r}. Visible labels: {last_labels[:45]}")


def locate_any(phrases, *, tap=False, scroll=False):
    last_labels = []
    for attempt in range(24):
        try:
            last_labels, root = visible_labels()
        except Exception as error:
            print(f"Retrying Android UI hierarchy read: {error}", flush=True)
            time.sleep(1)
            continue
        for node in root.iter("node"):
            label = (node.get("content-desc", "") + " " + node.get("text", "") + " " + node.get("hint", "")).strip()
            matched = next((phrase for phrase in phrases if phrase in label), None)
            if matched is None:
                continue
            if tap:
                left, top, right, bottom = map(int, re.findall(r"\d+", node.get("bounds", "")))
                adb("shell", "input", "tap", str((left + right) // 2), str((top + bottom) // 2))
                time.sleep(1)
            print("Verified:", matched, flush=True)
            return
        if scroll and attempt >= 2 and attempt % 2 == 0:
            adb("shell", "input", "swipe", "480", "1600", "480", "850", "350")
        time.sleep(1)
    raise RuntimeError(f"Missing any of {phrases!r}. Visible labels: {last_labels[:45]}")


labels, _ = visible_labels()
if any("رمز التحقق" in label or "مصادقة ثنائية" in label for label in labels):
    raise RuntimeError("Unexpected two-factor prompt on admin login")

locate("اسم المستخدم")
locate("كلمة المرور")
locate("إظهار", tap=True)
locate("إخفاء")
locate("إخفاء", tap=True)
locate("دخول الإدارة", tap=True)
locate("يرجى إدخال اسم المستخدم وكلمة المرور")

locate("نسيان الكلمة", tap=True, scroll=True)
locate("استعادة كلمة المرور")
locate("إرسال رابط إلى بريدي الإلكتروني")
adb("shell", "input", "keyevent", "4")

locate("شروط التطبيق", tap=True, scroll=True)
locate("شروط الخدمة")
locate("الحساب وأمانه")
adb("shell", "input", "keyevent", "4")

locate("الدعم الفني", tap=True, scroll=True)
locate("تذكرة جديدة")
locate("متابعة تذكرة", tap=True)
locate_any(["رقم التذكرة", "بحث"])
locate("بحث", tap=True)
locate("لم يتم العثور على تذكرة بهذا الرقم")
locate("تذكرة جديدة", tap=True)
locate("إرسال التذكرة", tap=True)
locate("يرجى اختيار سبب المشكلة")

# Keep this check non-destructive: do not submit a live support ticket.

print("Admin login and support UI checks passed", flush=True)
