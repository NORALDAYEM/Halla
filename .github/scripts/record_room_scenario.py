"""Record Android emulator scenario: guest/username entry, room, mic seat.

Run inside CI emulator job. Outputs emulator-artifacts/*.mp4/png/log.
Guest mic may be policy-blocked; that state is captured, not hidden.
"""
import os, re, signal, subprocess, time, xml.etree.ElementTree as ET
import uiautomator2 as u2

OUT=os.environ.get('EMULATOR_ARTIFACTS','emulator-artifacts'); os.makedirs(OUT,exist_ok=True)
D=u2.connect(); D.jsonrpc.setConfigurator({'waitForIdleTimeout':0,'waitForSelectorTimeout':0})
def adb(*a,check=False): return subprocess.run(['adb',*a],text=True,capture_output=True,check=check)
def shot(name):
    p=os.path.join(OUT,name+'.png')
    with open(p,'wb') as f: subprocess.run(['adb','exec-out','screencap','-p'],stdout=f)
    print('screenshot',p,flush=True)
def labels(root): return [((n.get('content-desc','')+' '+n.get('text','')).strip(),n) for n in root.iter('node')]
def tap(n):
    x1,y1,x2,y2=map(int,re.findall(r'\d+',n.get('bounds',''))); adb('shell','input','tap',str((x1+x2)//2),str((y1+y2)//2))
def find(phrases,timeout=45,tap_it=False,scroll=False):
    if isinstance(phrases,str): phrases=[phrases]
    last=[]
    for i in range(timeout):
        try: root=ET.fromstring(D.dump_hierarchy())
        except Exception: time.sleep(1); continue
        ls=labels(root); last=[x for x,_ in ls if x]
        # dismiss optional update only
        if any('تحديث الآن' in x for x in last):
            for x,n in ls:
                if 'لاحقاً' in x: tap(n); time.sleep(1); break
            continue
        for phrase in phrases:
            for x,n in ls:
                if phrase in x:
                    print('found',phrase,flush=True)
                    if tap_it: tap(n); time.sleep(2)
                    return phrase
        if scroll and i>=2 and i%2==0: adb('shell','input','swipe','480','1600','480','850','350')
        time.sleep(1)
    raise RuntimeError(f'Missing {phrases}; visible={last[:45]}')

rec=subprocess.Popen(['adb','shell','screenrecord','--time-limit','180','/sdcard/halla-room-scenario.mp4'])
try:
    time.sleep(2); shot('01-start')
    # Username field if present is only filled when CI provides a test username;
    # otherwise guest entry is the deterministic no-secret path.
    user=os.environ.get('HALAA_TEST_USERNAME','').strip()
    if user:
        try:
            find(['اسم المستخدم','البريد الإلكتروني أو اسم المستخدم'],timeout=5,tap_it=True)
            adb('shell','input','text',user.replace(' ','%s')); shot('02-username')
        except Exception as e: print('username entry unavailable, guest fallback:',e)
    try: find('دخول زائر',timeout=20,tap_it=True)
    except Exception: print('already signed in / guest session restored')
    shot('03-home')
    find('هلاا | الألعاب والغرف',timeout=30)
    find('ديوانية نجوم هلا',timeout=45,tap_it=True,scroll=True)
    find(['ديوانية نجوم هلا','غرفة halaa_r1','HALAA ID: halaa_r1'],timeout=45)
    time.sleep(3); shot('04-room')
    # Tap an empty seat (semantic label), then take/request mic.
    find(['فارغ','مقعد'],timeout=20,tap_it=True)
    shot('05-seat-menu')
    state=find(['الجلوس على المايك','طلب الجلوس على المايك','المشاركة بالمايك غير متاحة للضيوف','دخول الزائر للغرفة متوقف'],timeout=20,tap_it=True)
    # Android mic permission dialog, if shown.
    try: find(['While using the app','أثناء استخدام التطبيق','Allow','السماح'],timeout=8,tap_it=True)
    except Exception: pass
    time.sleep(4); shot('06-on-mic-or-policy')
    print('mic step result:',state)
finally:
    shot('07-final')
    adb('shell','pkill','-INT','screenrecord'); time.sleep(3)
    if rec.poll() is None:
        try: rec.wait(timeout=10)
        except Exception: rec.kill()
    adb('pull','/sdcard/halla-room-scenario.mp4',os.path.join(OUT,'halla-room-scenario.mp4'))
    with open(os.path.join(OUT,'logcat.txt'),'w') as f: f.write(adb('logcat','-d','-t','500').stdout)
print('artifacts in',OUT)
