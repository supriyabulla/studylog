# Browser test (needs: pip install playwright && playwright install chromium). Run from the project folder: python tests/ui_test.py
import subprocess, sys, time, tempfile, json, urllib.request, datetime, os
from playwright.sync_api import sync_playwright

PORT=8792; BASE=f"http://127.0.0.1:{PORT}"
tmp=tempfile.mkdtemp()
def start():
    p=subprocess.Popen([sys.executable,"app.py","--data-dir",tmp,"--port",str(PORT),"--no-browser"],stdout=subprocess.PIPE,stderr=subprocess.STDOUT)
    for _ in range(50):
        try: urllib.request.urlopen(BASE+"/api/ping",timeout=1); return p
        except Exception: time.sleep(0.1)
    raise SystemExit("no start")
def stop(p): p.terminate(); p.wait(5)
def check(c,m):
    print(("PASS " if c else "FAIL ")+m)
    if not c: raise SystemExit(1)

errors=[]
p=start()
with sync_playwright() as pw:
    b=pw.chromium.launch()
    ctx=b.new_context(bypass_csp=True,accept_downloads=True,viewport={"width":1280,"height":900}); pg=ctx.new_page()
    pg.on("pageerror", lambda e: errors.append(str(e)))
    pg.on("console", lambda m: errors.append(m.text) if m.type=="error" else None)
    pg.goto(BASE)
    pg.wait_for_selector(".quick-form")
    check("Your log starts" in pg.inner_text("main"), "empty state on first launch")
    pg.screenshot(path="/tmp/s_empty.png")
    # create entry through the dashboard form
    pg.fill(".quick-form input[name=title]","Gradient descent notes")
    pg.fill(".quick-form input[name=subject]","Machine Learning")
    pg.fill(".quick-form textarea[name=body]","Derived the update rule.\nImplemented batch GD in NumPy.")
    pg.fill(".quick-form input[name=time]","1h 30m")
    pg.select_option(".quick-form select[name=status]","completed")
    pg.fill(".quick-form input[name=tags]","ml, revision")
    pg.click(".quick-form button[type=submit]")
    pg.wait_for_selector(".toast")
    check("Entry saved" in pg.inner_text("#toasts"), "saved toast shown")
    pg.wait_for_selector(".stats")
    check("1h 30m" in pg.inner_text(".stats") or "1h" in pg.inner_text(".stats"), "dashboard shows time")
    # validation
    pg.fill(".quick-form input[name=time]","abc"); pg.fill(".quick-form input[name=title]","x")
    pg.click(".quick-form button[type=submit]")
    check("Enter time as minutes" in pg.inner_text(".form-error"), "invalid time message")
    pg.fill(".quick-form input[name=time]","")
    # more data via API for visuals
    today=datetime.date.today()
    import random; random.seed(3)
    subs=["Machine Learning","Statistics","DBMS","Operating Systems","Research paper"]
    for i in range(1,26):
        if i%3==0: continue
        d=today-datetime.timedelta(days=i)
        req=urllib.request.Request(BASE+"/api/entries",data=json.dumps({"date":d.isoformat(),"title":f"Session {i}: {random.choice(['revision','problem set','lecture notes','lab'])}","subject":random.choice(subs),"body":"Notes "*random.randint(1,70),"minutes":random.choice([25,45,60,90,150,210]),"status":random.choice(["completed","in_progress","completed"]),"tags":random.choice(["exam","lab","exam, ml",""])}).encode(),headers={"Content-Type":"application/json","Origin":BASE},method="POST")
        urllib.request.urlopen(req)
    pg.reload(); pg.wait_for_selector(".stats")
    pg.screenshot(path="/tmp/s_dash.png", full_page=True)
    stop(p); p=start()   # relaunch
    pg.goto(BASE+"/#/entries"); pg.wait_for_selector(".entry")
    check("Gradient descent notes" in pg.inner_text("main"), "entry still there after relaunch")
    # search
    pg.fill("#flt-q","gradient")
    check(pg.locator(".entry").count()==1, "search narrows to 1 entry")
    pg.fill("#flt-q","zzzz-nothing"); check("Nothing matches" in pg.inner_text("main"),"no-match state")
    pg.fill("#flt-q",""); pg.select_option("#flt-subject","Machine Learning"); n=pg.locator(".entry").count(); chips=pg.locator(".entry .chip").all_inner_texts(); check(n>=1 and all(c=="Machine Learning" for c in chips) and len(chips)==n,f"subject filter ({n} entries, all Machine Learning)")
    pg.click("text=Clear filters"); pg.select_option("#flt-tag","revision"); check(pg.locator(".entry").count()==1,"tag filter")
    pg.click("text=Clear filters")
    # edit
    pg.locator(".entry",has_text="Gradient descent notes").get_by_role("button",name="Edit").click()
    pg.wait_for_selector("#entry-dialog[open]")
    pg.fill("#entry-dialog input[name=title]","Gradient descent notes (edited)")
    pg.click("#entry-dialog button[type=submit]")
    pg.wait_for_selector("#entry-dialog:not([open])", state="attached")
    check("(edited)" in pg.inner_text("main"), "edit shown")
    stop(p); p=start()
    pg.reload(); pg.wait_for_selector(".entry")
    pg.fill("#flt-q","edited"); check(pg.locator(".entry").count()==1,"edit persisted across restart")
    pg.fill("#flt-q","")
    pg.screenshot(path="/tmp/s_entries.png")
    # delete with confirmation
    cnt=pg.locator(".entry").count()
    pg.locator(".entry").first.get_by_role("button",name="Delete").click()
    pg.wait_for_selector("#confirm-dialog[open]")
    pg.click("#confirm-cancel"); check(pg.locator(".entry").count()==cnt,"cancel keeps entry")
    pg.locator(".entry").first.get_by_role("button",name="Delete").click()
    pg.click("#confirm-ok"); pg.wait_for_function(f"document.querySelectorAll('.entry').length=={cnt-1}")
    check(True,"delete after confirm")
    # calendar
    pg.click("#nav a[data-route=calendar]"); pg.wait_for_selector(".cal-day")
    check(pg.locator(".cal-day.l1, .cal-day.l2, .cal-day.l3, .cal-day.l4").count()>0,"calendar shades logged days")
    pg.screenshot(path="/tmp/s_cal.png", full_page=True)
    # export
    pg.click("#nav a[data-route=backup]"); pg.wait_for_selector(".kv")
    with pg.expect_download() as dl: pg.click("text=Export JSON")
    path=dl.value.path(); data=json.load(open(path)); check(len(data["entries"])==17,f"JSON export has {len(data['entries'])} entries")
    with pg.expect_download() as dl: pg.click("text=Export CSV")
    check(open(dl.value.path(),encoding="utf-8-sig").read().startswith("id,date,title"),"CSV export")
    pg.click("text=Save a backup now"); pg.wait_for_selector("text=Backup saved")
    # import UI flow
    exp=data; exp["entries"][0]["title"]="Changed in file"; exp["entries"].append({"date":"2025-01-05","title":"Imported one"})
    open("/tmp/imp.json","w").write(json.dumps(exp))
    pg.set_input_files("#import-file","/tmp/imp.json"); pg.wait_for_selector(".preview-grid")
    pg.screenshot(path="/tmp/s_backup.png", full_page=True)
    check("Keep my current versions" in pg.inner_text(".import-out"),"conflict choice shown")
    pg.click("text=Import 1 entry"); pg.wait_for_selector("#confirm-dialog[open]"); pg.click("#confirm-ok")
    pg.wait_for_selector("text=Import finished")
    check(True,"import applied")
    # mobile
    m=b.new_context(bypass_csp=True,viewport={"width":390,"height":800}).new_page(); m.goto(BASE); m.wait_for_selector(".stats"); m.screenshot(path="/tmp/s_mobile.png", full_page=True)
    m.goto(BASE+"/#/calendar"); m.wait_for_selector(".cal-day"); m.screenshot(path="/tmp/s_mobile_cal.png")
    check(m.evaluate("document.documentElement.scrollWidth<=window.innerWidth+1"),"no horizontal scroll on phone")
    b.close()
stop(p)
print("JS errors:",errors)
