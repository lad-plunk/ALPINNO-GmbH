/* Optional first-party controls for GA4. Only declared page and campaign data may leave the site. */
(() => {
  "use strict";
  const measurement = document.querySelector('meta[name="alpinno:ga4-measurement-id"]')?.content;
  const banner = document.getElementById("analytics-consent");
  const settings = document.getElementById("analytics-settings");
  if (!/^G-[A-Z0-9]+$/.test(measurement || "") || !banner || !settings || document.body.dataset.redirecting) return;

  const key = "alpinno-analytics-consent";
  const language = document.documentElement.lang.split("-")[0];
  const page = document.body.dataset.sitePage;
  const origin = "https://alpinno-solutions.ch";
  const canonical = document.querySelector('link[rel="canonical"]')?.href
    || origin + (page === "aviation" ? "/third-pilot.html" : "/404.html");

  // Extend this list for new campaigns. Never forward a free-form URL, fragment or UTM value.
  const campaigns = {
    linkedin: ["organic_social", ["aidea_introduction", "innovation_excellence", "ai_training"], ["personal", "company"]],
    newsletter: ["email", ["alpinno_updates"], ["services"]],
    signature: ["email", ["contact"], ["team"]],
    conference: ["presentation", ["innovation_talk"], ["slides"]],
    print: ["qr", ["innovation_talk"], ["handout"]],
    demo: ["presentation", ["aidea_demo"], ["closing_slide"]]
  };
  function campaignQuery() {
    const params = new URLSearchParams(location.search);
    const source = params.get("utm_source");
    if (!Object.hasOwn(campaigns, source)) return "";
    const [medium, names, contents] = campaigns[source];
    const name = params.get("utm_campaign");
    const content = params.get("utm_content");
    if (params.get("utm_medium") !== medium || !names.includes(name)) return "";
    const safe = new URLSearchParams({ utm_source: source, utm_medium: medium, utm_campaign: name });
    if (contents.includes(content)) safe.set("utm_content", content);
    return "?" + safe;
  }

  function referral() {
    if (!document.referrer) return "";
    const host = new URL(document.referrer).hostname;
    // Include only known public domains, without user information, paths or query strings.
    const sources = ["linkedin.com", "lnkd.in", "google.com", "google.ch", "google.de", "google.at",
      "google.fr", "google.it", "google.co.uk", "google.co.jp", "bing.com", "duckduckgo.com",
      "yahoo.com", "baidu.com", "artemontico.it", "imaginationbridge.com"];
    const domain = sources.find(item => host === item || host === "www." + item);
    return domain ? "https://" + domain + "/" : "";
  }

  const tags = campaignQuery();
  const context = {
    page_location: canonical + tags, page_referrer: referral(), page_title: document.title,
    page_language: language, page_category: page, source_page: page
  };
  let frame;
  let send;
  let sentPage = false;
  let stopViews;
  const seen = new Set();

  function track(name, fields = {}) {
    if (send) send("event", name, { ...context, ...fields });
  }
  function once(id, name, fields) {
    if (!frame || seen.has(id)) return;
    seen.add(id);
    track(name, fields);
  }

  function start() {
    if (frame || document.body.dataset.redirecting) return;
    // A separate empty document keeps enhanced measurement off the site's links,
    // fields and navigation history. It shares first-party cookies, not DOM events.
    frame = document.createElement("iframe");
    frame.hidden = true;
    frame.title = "Analytics";
    frame.referrerPolicy = "no-referrer";
    // A plain about:blank frame would inherit the complete parent URL as
    // its referrer, even with referrerPolicy set. Use an explicit document.
    frame.src = "/analytics-frame.html";
    const layer = [];
    send = function () { layer.push(arguments); };
    frame.addEventListener("load", event => {
      if (event.target !== frame || frame.contentDocument?.title !== "ALPINNO analytics") return;
      const ga = frame.contentWindow;
      ga.dataLayer = layer;
      ga.gtag = send;
      const script = ga.document.createElement("script");
      script.async = true;
      script.referrerPolicy = "no-referrer";
      script.src = "https://www.googletagmanager.com/gtag/js?id=" + measurement;
      ga.document.head.append(script);
    }, { once: true });
    send("consent", "default", {
      analytics_storage: "granted", ad_storage: "denied",
      ad_user_data: "denied", ad_personalization: "denied"
    });
    send("js", new Date());
    send("config", measurement, {
      ...context, send_page_view: false, allow_google_signals: false,
      allow_ad_personalization_signals: false, allow_enhanced_conversions: false,
      cookie_domain: "alpinno-solutions.ch"
    });
    if (!sentPage) {
      track("page_view");
      sentPage = true;
    }
    document.body.append(frame);
    stopViews = observeViews();
  }

  function stop() {
    if (frame) {
      frame.contentWindow["ga-disable-" + measurement] = true;
      frame.remove();
      frame = null;
      send = null;
      stopViews?.();
    }
    try {
      for (const name of ["_ga", "_ga_" + measurement.slice(2)]) {
        for (const domain of ["", "; Domain=" + location.hostname, "; Domain=alpinno-solutions.ch"]) {
          document.cookie = name + "=; Max-Age=0; Path=/" + domain;
        }
      }
    } catch { /* Browser storage is disabled. */ }
  }

  function preference() {
    try { return localStorage.getItem(key); } catch { return null; }
  }
  function sync() {
    const saved = preference();
    banner.hidden = saved === "denied" || saved === "granted";
    if (saved === "granted") start();
    else if (frame) stop();
  }
  function choose(allow) {
    try { localStorage.setItem(key, allow ? "granted" : "denied"); } catch { /* This page only. */ }
    banner.hidden = true;
    if (allow) start();
    else stop();
    if (returnFocus) settings.focus();
    returnFocus = false;
  }
  const accept = document.getElementById("analytics-accept");
  let returnFocus = false;
  settings.addEventListener("click", () => {
    returnFocus = true;
    banner.hidden = false;
    accept.focus();
  });
  accept.addEventListener("click", () => choose(true));
  for (const id of ["analytics-decline", "analytics-close"]) {
    document.getElementById(id).addEventListener("click", () => choose(false));
  }
  window.addEventListener("storage", event => {
    if (event.key === key || event.key === null) sync();
  });
  window.addEventListener("pageshow", event => { if (event.persisted) sync(); });

  // Preserve only public campaign codes on a language change before the first choice.
  if (tags && !preference()) {
    document.querySelectorAll(".language-menu a").forEach(link => {
      const url = new URL(link.href);
      for (const [k, v] of new URLSearchParams(tags)) url.searchParams.set(k, v);
      link.href = url.href;
    });
  }

  // Measure exposure, not reading. Clipping against the viewport lets tall mobile
  // sections qualify. Any interruption starts a fresh two seconds of visible time.
  function observeViews() {
    const targets = new Map();
    function watch(selector, name, fields) {
      const element = document.querySelector(selector);
      if (element) targets.set(element, { name, fields });
    }
    const sections = {
      ".home-overview": "offerings", ".home-pathways": "pathways", "#engagements": "engagements",
      "#how-we-work": "how_we_work", ".AIdea-workflow": "aidea_workflow", ".AIdea-proof": "aidea_proof",
      ".deployment-section": "deployment", "#founder": "founder", "#specialist-network": "network",
      "#contact-form": "enquiry", "#system": "system", "#journey": "journey", "#method": "method",
      "#experts": "experts", "#evidence": "evidence", "#availability": "availability"
    };
    for (const [selector, section_name] of Object.entries(sections)) {
      watch(selector, "section_view", { section_name });
    }
    for (const card of document.querySelectorAll("[data-service]")) {
      targets.set(card, { name: "service_view", fields: { service_name: card.dataset.service } });
    }
    for (const card of document.querySelectorAll("[data-project]")) {
      targets.set(card, { name: "project_view", fields: { project_name: card.dataset.project } });
    }
    if (page === "aidea") watch("#AIdea", "aidea_view", { product_name: "aidea" });
    if (page === "innovation_excellence") watch(".ie-hero", "service_view", { service_name: page });
    if (page === "sharewise") watch(".sw-hero", "project_view", { project_name: page });
    if (page === "aviation") watch(".hero-copy", "project_view", { project_name: "flight_crew_augmentation" });

    function visible(element) {
      if (document.visibilityState !== "visible") return false;
      const r = element.getBoundingClientRect();
      const h = Math.min(innerHeight, r.bottom) - Math.max(0, r.top);
      const w = Math.min(innerWidth, r.right) - Math.max(0, r.left);
      return r.height > 0 && r.width > 0 && h >= Math.min(innerHeight, r.height) / 2
        && w >= Math.min(innerWidth, r.width) / 2;
    }
    function check() {
      for (const [element, target] of targets) {
        if (!visible(element)) {
          clearTimeout(target.timer);
          target.timer = null;
        } else if (!target.timer) {
          target.timer = setTimeout(() => {
            target.timer = null;
            if (!visible(element)) return;
            once(target.name + JSON.stringify(target.fields), target.name, target.fields);
            targets.delete(element);
          }, 2000);
        }
      }
    }
    const events = ["scroll", "resize", "visibilitychange", "toggle", "pageshow"];
    for (const type of events) window.addEventListener(type, check, { capture: true, passive: true });
    check();
    return () => {
      for (const type of events) window.removeEventListener(type, check, true);
      for (const target of targets.values()) clearTimeout(target.timer);
      targets.clear();
    };
  }

  function interaction(event) {
    const link = event.target.closest("a[href]");
    if (!frame || !link || event.defaultPrevented) return;
    const url = new URL(link.href);
    const cta_location = link.closest("nav") ? "navigation" : link.closest("footer") ? "footer"
      : link.closest(".page-contact-cta") ? "closing" : link.closest("header") ? "hero" : "content";
    if (link.closest(".language-menu")) {
      const target_language = link.lang.split("-")[0];
      if (target_language !== language) track("language_switch", { target_language });
      return;
    }
    if (url.hostname === "www.linkedin.com" || url.hostname === "linkedin.com") {
      track("linkedin_click", { cta_location });
      return;
    }
    if (url.protocol === "mailto:" || url.protocol === "tel:") {
      track("contact_click", { cta_location, contact_method: url.protocol === "mailto:" ? "email" : "phone" });
      return;
    }
    if (url.origin !== location.origin) return;
    if (/\/contact(?:-[a-z]{2})?\.html$/.test(url.pathname)) {
      track("contact_click", { cta_location, contact_method: "form" });
      if (page === "aidea") track("aidea_cta_click", { cta_location, product_name: "aidea" });
    } else if (/\/aidea(?:-[a-z]{2})?\.html$/.test(url.pathname) && page !== "aidea") {
      track("aidea_cta_click", { cta_location, product_name: "aidea" });
    } else if (/\/sharewise-technical-note_en_original_v\d+\.pdf$/.test(url.pathname)) {
      track("file_download", { document_name: "sharewise_technical_note", file_extension: "pdf", cta_location });
    }
  }
  document.addEventListener("click", interaction);
  document.addEventListener("auxclick", event => { if (event.button === 1) interaction(event); });
  document.querySelectorAll("form[data-form-kind]").forEach(form => {
    const form_kind = form.dataset.formKind;
    form.addEventListener("input", event => {
      if (!event.target.closest(".form-honeypot")) once(form_kind, "form_start", { form_kind });
    });
    if (form_kind === "contact") {
      form.addEventListener("enquiry-accepted", () => {
        track("generate_lead", { form_kind });
        seen.delete(form_kind);
      });
    } else {
      form.addEventListener("submit", event => {
        if (!event.defaultPrevented) track("newsletter_handoff", { form_kind });
      });
    }
  });
  document.querySelectorAll(".sharewise-page video[controls]").forEach(video => {
    const fields = { product_name: "sharewise", video_title: "sharewise_demo" };
    video.addEventListener("playing", () => once("demo_start", "video_start", fields));
    video.addEventListener("ended", () => {
      if (seen.has("demo_start")) once("demo_complete", "video_complete", fields);
    });
  });
  sync();
})();
