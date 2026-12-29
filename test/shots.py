import json,urllib.request
from playwright.sync_api import sync_playwright
B="http://localhost:8799"
def ctl(b): urllib.request.build_opener(urllib.request.ProxyHandler({})).open(urllib.request.Request("http://127.0.0.1:9911/ctl",json.dumps(b).encode()))
with sync_playwright() as p:
    b=p.chromium.launch(executable_path="/usr/bin/google-chrome",args=["--no-proxy-server"])
    def user(i,w=1200,ht=900):
        c=b.new_context(viewport={"width":w,"height":ht}); pg=c.new_page(); errs=[]
        pg.on("pageerror",lambda e:errs.append(str(e))); pg.on("console",lambda m:errs.append(m.text) if m.type=="error" and "fonts" not in m.text else None)
        pg.on("dialog",lambda d:d.accept())
        r=pg.request.get(B+"/auth/login",max_redirects=0); st=[x for x in c.cookies() if x["name"]=="__Host-state"][0]["value"]
        pg.goto(f"{B}/auth/callback?code={i}&state={st}"); pg.wait_for_selector(".top"); return pg,errs
    m,me=user("7")
    def go(pg,t): pg.locator('nav').get_by_text(t,exact=True).click(); pg.wait_for_timeout(300)
    go(m,"Leaders")
    for r,i in {"Landlord":"10","Weed":"4","Meth":"3"}.items(): m.get_by_label(r).select_option(i); m.wait_for_timeout(300)
    m.screenshot(path="/tmp/lead.png",full_page=True)
    go(m,"Payments")
    for n in ["Nova","Tash","Flint"]:
        for k in [1,2]:
            bx=m.get_by_label(f"{n} paid Goal {k}")
            if not bx.is_checked(): bx.click(); m.wait_for_timeout(300)
        for _ in range(7 if n=="Nova" else 5): m.get_by_label(f"Add one for {n}, Weed plants").click(); m.wait_for_timeout(200)
        m.get_by_label(f"Add one for {n}, Reagents").click(); m.wait_for_timeout(300)
    m.get_by_label("Extra money from Flint").click(); m.wait_for_selector("dialog input"); m.fill("dialog input","750k"); m.screenshot(path="/tmp/dialog.png"); m.click("dialog >> text=Save"); m.wait_for_timeout(500)
    print("dialog closed",m.locator("dialog").count()==0)
    m.get_by_label("Add weed money from Nova").click(); m.fill("dialog input","600k"); m.click("dialog >> text=Save"); m.wait_for_timeout(500)
    m.screenshot(path="/tmp/pay.png",full_page=True)
    m.get_by_label("Add meth money from Dusty").click(); m.fill("dialog input","11m"); m.click("dialog >> text=Save"); m.wait_for_timeout(500)
    m.get_by_label("Set as not moving: Pip").click(); m.wait_for_timeout(500); m.screenshot(path="/tmp/pay2.png",full_page=True)
    m.get_by_text("Give these 2 plots").click(); m.wait_for_timeout(600); m.screenshot(path="/tmp/pay3.png",full_page=True)
    for k in [1,2]: m.get_by_label(f"Dusty paid Goal {k}").click(); m.wait_for_timeout(300)
    m.get_by_text("Record $2M").click(); m.wait_for_timeout(600); m.screenshot(path="/tmp/pay4.png",full_page=True)
    go(m,"Goals"); m.screenshot(path="/tmp/goals2.png",full_page=True); go(m,"Payments")
    r,re_=user("4"); r.screenshot(path="/tmp/goals.png",full_page=True)
    go(r,"Leaderboard"); r.screenshot(path="/tmp/board.png",full_page=True); r.click("text=All wipes"); r.wait_for_timeout(600); r.screenshot(path="/tmp/all.png",full_page=True)
    go(r,"Roles"); r.screenshot(path="/tmp/roles.png",full_page=True); go(r,"Rules"); r.screenshot(path="/tmp/rules.png",full_page=True); go(r,"Help"); r.screenshot(path="/tmp/help.png",full_page=True)
    o,oe=user("1"); go(o,"Setup"); o.wait_for_selector("form.wide"); o.screenshot(path="/tmp/setup.png",full_page=True)
    f,fe=user("4",390,844)
    for t in ["Goals","Leaderboard","Roles","Payments","Rules","Help"]: go(f,t); f.screenshot(path=f"/tmp/ph-{t}.png"); print(t,f.evaluate("document.documentElement.scrollWidth"))
    go(o,"Leaders"); o.screenshot(path="/tmp/leaduid.png",full_page=True); o.locator("button[aria-label^='Add UID for']").first.click(); o.wait_for_selector("dialog input"); o.screenshot(path="/tmp/uiddlg.png")
    h2,he=user("2"); h2.screenshot(path="/tmp/banner.png"); h2.click("text=Add it now"); h2.wait_for_timeout(200); h2.screenshot(path="/tmp/myuid.png")
    f2,f2e=user("2",390,844); f2.click("text=Add it now"); f2.wait_for_timeout(200); f2.screenshot(path="/tmp/ph-uid.png"); print("uid",f2.evaluate("document.documentElement.scrollWidth"),he,f2e)
    print("errors",me,re_,oe,fe); b.close()
