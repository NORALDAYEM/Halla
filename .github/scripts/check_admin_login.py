import re
import subprocess
import time
import xml.etree.ElementTree as ET

import uiautomator2 as u2

DEVICE = u2.connect()
DEVICE.jsonrpc.setConfigurator({"waitForIdleTimeout": 0, "waitForSelectorTimeout": 0})


def adb(*args):
    subprocess.check_call(["adb", *args], timeout=20)


def visible_labels():
    root = ET.fromstring(DEVICE.dump_hierarchy())
    return [
        (node.get("content-desc", "") + " " + node.get("text", "")).strip()
        for node in root.iter("node")
        if node.get("content-desc") or node.get("text")
    ], root


def locate(phrase, *, tap=False, scroll=False):
    last_labels = []
    for attempt in range(24):
        try:
            last_labels, root = visible_labels()
        except (subprocess.SubprocessError, ET.ParseError):
            time.sleep(1)
            continue
        for node in root.iter("node"):
            label = (node.get("content-desc", "") + " " + node.get("text", "")).strip()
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
adb("shell", "keyevent", "4")

locate("شروط التطبيق", tap=True, scroll=True)
locate("شروط الخدمة")
locate("الحساب وأمانه")
adb("shell", "keyevent", "4")

locate("الدعم الفني", tap=True, scroll=True)
locate("تذكرة جديدة")
locate("متابعة تذكرة", tap=True)
locate("رقم التذكرة")
locate("بحث", tap=True)
locate("لم يتم العثور على تذكرة بهذا الرقم")
locate("تذكرة جديدة", tap=True)
locate("إرسال التذكرة", tap=True)
locate("يرجى اختيار سبب المشكلة")
locate("اختر سبب المشكلة", tap=True)
locate("الحساب لا يعمل", tap=True)
locate("إرسال التذكرة", tap=True)
locate("تم استلام تذكرتك بنجاح")
locate("نسخ الرقم", tap=True)

print("Admin login and support UI checks passed", flush=True)
