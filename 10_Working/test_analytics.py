"""Local-only GA4 regression tests. Requires installed Python Playwright and Chromium.

The browser receives repository files via routing, with synthetic form responses
and an inert Google script. No external traffic or browser profile is needed.
"""
from pathlib import Path
from urllib.parse import urlsplit

from playwright.sync_api import sync_playwright
from build_site import PROJECT_ROOT as ROOT, PUBLIC_FILES, PUBLIC_SHAREWISE_FILES

ORIGIN = "https://alpinno-solutions.ch"
TAG = "https://www.googletagmanager.com/gtag/js?id=G-D6LRPZDVQY"
PAGES = [f for f in PUBLIC_FILES if f.endswith(".html")] + [
    "sharewise/" + f for f in PUBLIC_SHAREWISE_FILES if f.endswith(".html")
]
EXCLUDED = {f for f in PAGES if f.startswith("sharewise/")} | {"analytics-frame.html"}
CAMPAIGN = "utm_source=linkedin&utm_medium=organic_social&utm_campaign=aidea_introduction"
SENSITIVE = "personal-example"
LANGUAGES = ["en", "de", "fr", "it", "ja", "zh"]


class Intercept:
    def __init__(self):
        self.tags = 0
        self.forms = []
        self.brevo = 0
        self.reply = (200, {"ok": True})
        self.errors = []

    def route(self, route):
        url = route.request.url
        if url == TAG:
            assert "referer" not in route.request.headers
            self.tags += 1
            return route.fulfill(content_type="text/javascript", body="window.mockTag = true;")
        parts = urlsplit(url)
        if parts.hostname == "formspree.io":
            if route.request.method == "OPTIONS":
                return route.fulfill(status=204, headers={"Access-Control-Allow-Origin": ORIGIN,
                                     "Access-Control-Allow-Methods": "POST"})
            self.forms.append(route.request.method)
            status, body = self.reply
            return route.fulfill(status=status, headers={"Access-Control-Allow-Origin": ORIGIN}, json=body)
        if parts.hostname == "6236316d.sibforms.com":
            self.brevo += 1
            return route.fulfill(content_type="text/html", body="Mock Brevo")
        if parts.hostname == "alpinno-solutions.ch":
            path = parts.path.lstrip("/")
            if parts.path.endswith("/"):
                path += "index.html"
            if path in PUBLIC_FILES or (path.startswith("sharewise/") and path[10:] in PUBLIC_SHAREWISE_FILES):
                if not path.endswith((".html", ".js", ".css")):
                    return route.fulfill(status=204)
                kind = {".html": "text/html", ".js": "text/javascript", ".css": "text/css"}
                return route.fulfill(path=ROOT / path, content_type=kind[Path(path).suffix] + "; charset=utf-8")
            if path.startswith("images/"):
                return route.fulfill(status=204)
            if path.startswith("missing/"):
                return route.fulfill(path=ROOT / "404.html", status=404, content_type="text/html; charset=utf-8")
        self.errors.append("Unexpected request to " + str(parts.hostname) + parts.path)
        route.abort()


def commands(p):
    return p.evaluate("""() => Array.from(document.querySelector('iframe[title="Analytics"]')
      ?.contentWindow.dataLayer || [], entry => Array.from(entry))""")


def events(p, name=None):
    return [c[2] for c in commands(p) if c[0] == "event" and (name is None or c[1] == name)]


def check_page(p, name):
    p.wait_for_load_state()
    wait_tag(p)
    queued = commands(p)
    assert sum(c[:2] == ["event", "page_view"] for c in queued) == 1, (name, queued)
    cfg = next(c[2] for c in queued if c[0] == "config")
    assert not cfg["send_page_view"] and not cfg["allow_google_signals"] and not cfg["allow_ad_personalization_signals"]
    assert cfg["page_location"] == ORIGIN + "/" + name.replace("index.html", ""), (name, cfg)
    assert cfg["page_category"] and cfg["page_language"] in LANGUAGES
    assert SENSITIVE not in str(queued)
    assert p.evaluate("document.documentElement.scrollWidth <= innerWidth + 1"), ("overflow", name)


def wait_tag(p):
    p.wait_for_function("() => !!document.querySelector('iframe[title=Analytics]')?.contentWindow.dataLayer")
    p.wait_for_function("() => !!document.querySelector('iframe[title=Analytics]').contentWindow.mockTag")
    assert p.evaluate("document.querySelector('iframe[title=Analytics]').contentDocument.referrer") == ""


def click_link(p, selector):
    # Cancel only the navigation, after measurement listeners have run.
    p.evaluate("""selector => {
      const a = document.querySelector(selector);
      window.addEventListener("click", e => e.preventDefault(), { once: true });
      a.click();
    }""", selector)


def visit(p, path):
    return p.goto(ORIGIN + "/" + path, wait_until="load")


def sweep(p, net):
    for name in PAGES:
        if name in EXCLUDED:
            before = net.tags
            p.evaluate("localStorage.setItem('alpinno-analytics-consent', 'granted')")
            visit(p, name)
            assert not commands(p) and net.tags == before
            p.evaluate("localStorage.clear()")
            continue
        before = net.tags
        visit(p, name)
        assert p.locator("#analytics-consent").is_visible(), name
        assert net.tags == before and not commands(p), name
        accept = p.locator("#analytics-accept")
        decline = p.locator("#analytics-decline")
        assert abs(accept.bounding_box()["width"] - decline.bounding_box()["width"]) < 1
        assert p.locator("#analytics-consent").evaluate("a => a.scrollWidth <= a.clientWidth + 1"), name
        accept.click()
        check_page(p, name)
        p.wait_for_load_state()
        assert net.tags == before + 1, (name, net.tags, before)
        p.locator("#analytics-settings").click()
        assert p.evaluate("document.activeElement.id") == "analytics-accept"
        decline.click()
        assert not commands(p)
        assert p.evaluate("document.activeElement.id") == "analytics-settings"
        p.evaluate("localStorage.clear()")
    print("Consent / withdrawal / privacy / layout:", len(PAGES) - len(EXCLUDED),
          "tagged pages and", len(EXCLUDED), "exclusions", p.viewport_size, flush=True)


def exercise(p, net):
    visit(p, "")
    p.locator("#analytics-close").click()
    before = net.tags
    visit(p, "aidea-de.html")
    assert net.tags == before and not commands(p) and p.locator("#analytics-consent").is_hidden()
    p.locator("#analytics-settings").click()
    p.locator("#analytics-accept").click()
    wait_tag(p)
    p.locator("#analytics-settings").click()
    p.locator("#analytics-accept").click()
    assert len(events(p, "page_view")) == 1
    click_link(p, '.language-menu a[lang="fr"]')
    assert events(p, "language_switch")[0]["target_language"] == "fr"
    p.locator(".language-menu summary").click()
    p.locator('.language-menu a[lang="fr"]').click()
    check_page(p, "aidea-fr.html")
    p.wait_for_timeout(2150)
    assert len(events(p, "aidea_view")) == 1
    click_link(p, 'main a[href*="contact-fr"]')
    assert len(events(p, "aidea_cta_click")) == len(events(p, "contact_click")) == 1
    p.locator('main a[href*="contact-fr"]').first.click()
    p.wait_for_load_state()
    assert p.locator('#contact-form select').input_value().startswith("AIdea")
    assert "topic=" not in str(commands(p))
    click_link(p, 'main a[href*="linkedin.com"]')
    assert len(events(p, "linkedin_click")) == 1
    p.evaluate("""() => {
        const doc = document.querySelector("iframe").contentDocument;
        doc.cookie = "_ga=123; path=/; domain=alpinno-solutions.ch";
        doc.cookie = "_ga_D6LRPZDVQY=123; path=/; domain=alpinno-solutions.ch";
    }""")
    assert "_ga=123" in p.evaluate("document.cookie")
    q = p.context.new_page()
    visit(q, "privacy-zh.html")
    check_page(q, "privacy-zh.html")
    q.locator("#analytics-settings").click()
    q.locator("#analytics-decline").click()
    p.wait_for_function("() => !document.querySelector('iframe')")
    assert "_ga" not in p.evaluate("document.cookie")
    q.close()
    p.evaluate("localStorage.clear()")
    p.goto(ORIGIN + "/aidea.html?" + CAMPAIGN + "&email=" + SENSITIVE + "#" + SENSITIVE,
           referer="https://www.google.ch/path?" + SENSITIVE)
    assert not commands(p)
    assert SENSITIVE not in p.locator('.language-menu a[lang="de"]').get_attribute("href").split("#")[0]
    p.locator("#analytics-accept").click()
    wait_tag(p)
    first = events(p, "page_view")[0]
    assert first["page_location"] == ORIGIN + "/aidea.html?" + CAMPAIGN
    assert first["page_referrer"] == "https://google.ch/" and SENSITIVE not in str(commands(p))
    for fields in [
        ("linkedin", "organic_social", "aidea_introduction", "personal"),
        ("linkedin", "organic_social", "innovation_excellence", "company"),
        ("newsletter", "email", "alpinno_updates", "services"),
        ("signature", "email", "contact", "team"),
        ("conference", "presentation", "innovation_talk", "slides"),
        ("print", "qr", "innovation_talk", "handout"),
        ("demo", "presentation", "aidea_demo", "closing_slide"),
    ]:
        query = "?utm_source=%s&utm_medium=%s&utm_campaign=%s&utm_content=%s" % fields
        visit(p, "services.html" + query + "&secret=" + SENSITIVE)
        wait_tag(p)
        assert events(p, "page_view")[0]["page_location"] == ORIGIN + "/services.html" + query
        assert SENSITIVE not in str(commands(p))
    for url in ["?utm_source=" + SENSITIVE, "?utm_source=linkedin&utm_medium=organic_social&utm_campaign=" + SENSITIVE]:
        visit(p, "index.html" + url)
        check_page(p, "index.html")
    before = net.tags
    visit(p, "de.html?" + CAMPAIGN + "#AIdea")
    p.wait_for_url("**/aidea-de.html?*#AIdea")
    p.wait_for_load_state()
    wait_tag(p)
    assert net.tags == before + 1 and len(events(p, "page_view")) == 1, (before, net.tags, commands(p))
    assert events(p, "page_view")[0]["page_location"].endswith("?" + CAMPAIGN)
    visit(p, "missing/" + SENSITIVE + "?email=" + SENSITIVE)
    check_page(p, "404.html")
    print("Persistence, cross-tab withdrawal, links, legacy redirect and attribution passed", flush=True)

def forms(p, net):
    for lang in LANGUAGES:
        suf = "" if lang == "en" else "-" + lang
        visit(p, "contact" + suf + ".html")
        form = p.locator("#contact-form")
        form.locator("button").click()
        assert not events(p, "generate_lead")
        form.locator("input[name=name]").fill(SENSITIVE)
        form.locator("input[name=email]").fill(SENSITIVE + "@example.invalid")
        form.locator("textarea").fill(SENSITIVE + " 0041 000000")
        form.locator("select").select_option(index=1)
        form.locator("input[type=checkbox]").check()
        assert len(events(p, "form_start")) == 1
        for reply in [(422, {"ok": False}), (200, {"errors": ["mock"]}), (200, {"ok": True})]:
            net.reply = reply
            before = len(net.forms)
            form.locator("button").click()
            p.wait_for_function("() => !document.querySelector('#contact-form button').disabled")
            assert len(net.forms) == before + 1
            success = reply[1].get("ok") is True
            assert len(events(p, "generate_lead")) == int(success)
            assert form.locator("textarea").input_value().startswith(SENSITIVE) != success
        p.locator("#newsletter-email").fill(SENSITIVE + "@example.invalid")
        with p.expect_popup() as popup:
            p.locator(".newsletter-form button").click()
        popup.value.wait_for_load_state()
        popup.value.close()
        assert len(events(p, "newsletter_handoff")) == 1 and not events(p, "newsletter_signup")
        assert p.locator(".newsletter-form button").is_enabled()
        assert SENSITIVE not in str(commands(p))
    print("Mocked negative and accepted enquiries and newsletter handoffs passed", flush=True)


def engagement(p):
    visit(p, "services.html")
    card = p.locator("[data-service]").first
    card.evaluate("e => e.scrollIntoView({block:'center',behavior:'instant'})")
    p.wait_for_timeout(650)
    assert not events(p, "service_view")
    p.evaluate("window.scrollTo({top:document.body.scrollHeight,behavior:'instant'})")
    p.wait_for_timeout(1600)
    assert not events(p, "service_view")
    card.evaluate("e => e.scrollIntoView({block:'center',behavior:'instant'})")
    p.wait_for_timeout(2200)
    names = [e["service_name"] for e in events(p, "service_view")]
    assert "ai_transformation" in names and len(names) == len(set(names)), names
    p.locator("#engagements").evaluate("e => e.scrollIntoView({block:'center',behavior:'instant'})")
    p.wait_for_timeout(2150)
    assert any(e["section_name"] == "engagements" for e in events(p, "section_view"))
    visit(p, "tools.html")
    p.locator("[data-project]").last.evaluate("e => e.scrollIntoView({block:'center',behavior:'instant'})")
    p.wait_for_timeout(2200)
    assert any(e["project_name"] == "sharewise" for e in events(p, "project_view"))
    if "sharewise/index.html" not in EXCLUDED:
        visit(p, "sharewise/")
        click_link(p, 'a[href$=".pdf"]')
        assert events(p, "file_download")[0]["document_name"] == "sharewise_technical_note"
        for name in ("playing", "playing", "ended", "ended"):
            p.locator("video[controls]").dispatch_event(name)
        assert len(events(p, "video_start")) == len(events(p, "video_complete")) == 1
    print("Dwell, interruption, deduplication and product interactions passed", flush=True)


def main():
    with sync_playwright() as pw:
        browser = pw.chromium.launch()
        for mobile in [False, True]:
            size = {"width": 390, "height": 844} if mobile else {"width": 1440, "height": 960}
            ctx = browser.new_context(viewport=size, is_mobile=mobile, has_touch=mobile,
                                      reduced_motion="reduce", service_workers="block")
            net = Intercept()
            ctx.route("**/*", net.route)
            ctx.on("weberror", lambda error: net.errors.append(str(error.error)))
            p = ctx.new_page()
            p.set_default_timeout(6000)
            exercise(p, net)
            forms(p, net)
            engagement(p)
            p.evaluate("localStorage.clear()")
            sweep(p, net)
            p.add_init_script("Object.defineProperty(window, 'localStorage', { get(){ throw Error('blocked') } })")
            visit(p, "contact.html")
            assert not commands(p)
            p.locator("#analytics-accept").click()
            check_page(p, "contact.html")
            p.locator("#analytics-settings").click()
            p.locator("#analytics-decline").click()
            assert not commands(p)
            assert not net.errors, net.errors[:5]
            print("Storage blocked, no uncaught errors or unmocked requests", flush=True)
            ctx.close()
        browser.close()


if __name__ == "__main__":
    main()
