/* Shared ALPINNO navigation and forms. Analytics is optional and independent. */
(() => {
"use strict";
    const mobileNavigation = window.matchMedia("(max-width: 1120px)");
    const navigationMenu = document.querySelector(".nav-menu");

    const syncNavigation = () => {
      if (navigationMenu) navigationMenu.open = !mobileNavigation.matches;
    };

    syncNavigation();
    if (mobileNavigation.addEventListener) {
      mobileNavigation.addEventListener("change", syncNavigation);
    } else {
      mobileNavigation.addListener(syncNavigation);
    }
    document.querySelectorAll(".nav-links a").forEach((link) => {
      link.addEventListener("click", () => {
        if (mobileNavigation.matches) navigationMenu.open = false;
      });
    });
    document.querySelectorAll(".language-menu a").forEach((link) => {
      const target = new URL(link.href, window.location.href);
      // Preserve the selected service, without copying private query strings.
      const topic = new URLSearchParams(location.search).get("topic");
      if (topic && Array.from(document.querySelectorAll('#contact-form option')).some(o => o.value === topic)) {
        target.searchParams.set("topic", topic);
      }
      target.hash = window.location.hash;
      link.href = target.href;
    });

    const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)");
    const logoVideo = document.querySelector(".hero-logo-video");

    if (logoVideo && !reducedMotion.matches) {
      logoVideo.play().catch(() => {});
    }

    const handleMotionPreference = (event) => {
      if (logoVideo && event.matches) {
        logoVideo.pause();
        logoVideo.currentTime = 0;
      }
    };

    if (reducedMotion.addEventListener) {
      reducedMotion.addEventListener("change", handleMotionPreference);
    } else {
      reducedMotion.addListener(handleMotionPreference);
    }

    document.querySelectorAll(".contact-topic-link").forEach((link) => {
      link.addEventListener("click", () => {
        const topic = link.dataset.contactTopic;
        const option = Array.from(document.querySelectorAll('#contact-form select[name="topic"] option'))
          .find((item) => item.value === topic || item.textContent === topic);
        if (option) option.selected = true;
      });
    });

    // Keep previously shared homepage fragment links useful after the page split.
    if (document.body.dataset.sitePage === "home") {
      const legacyPages = {
        about: "about.html", founder: "about.html", services: "services.html",
        engagements: "services.html", "how-we-work": "services.html",
        AIdea: "aidea.html", "AIdea-workflow": "aidea.html", "AIdea-proof": "aidea.html",
        "deployment-section": "aidea.html", contact: "contact.html", "contact-form": "contact.html"
      };
      const followLegacyLink = () => {
        let id;
        try { id = decodeURIComponent(window.location.hash.slice(1)); } catch { return; }
        const page = Object.hasOwn(legacyPages, id) && legacyPages[id];
        if (page) {
          const target = page.replace(".html", (document.body.dataset.localeSuffix || "") + ".html");
          document.body.dataset.redirecting = "true";
          window.location.replace(target + window.location.search + window.location.hash);
        }
      };
      window.addEventListener("hashchange", followLegacyLink);
      followLegacyLink();
    }
    const requestedTopic = new URLSearchParams(window.location.search).get("topic");
    const topicSelect = document.querySelector('#contact-form select[name="topic"]');
    if (requestedTopic && topicSelect) {
      const option = Array.from(topicSelect.options).find(item => item.value === requestedTopic || item.textContent === requestedTopic);
      if (option) option.selected = true;
    }
    const formMessages = {
      en: ["Sending your enquiry…", "Thank you. Your enquiry was submitted.", "We could not confirm submission. Please try again or email us.", "Complete your registration in the new tab."],
      it: ["Invio della richiesta…", "Grazie. La richiesta è stata inviata.", "Invio non confermato. Riprova o scrivici via email.", "Completa l’iscrizione nella nuova scheda."],
      fr: ["Envoi de votre demande…", "Merci. Votre demande a été envoyée.", "Envoi non confirmé. Veuillez réessayer ou nous écrire par e-mail.", "Terminez votre inscription dans le nouvel onglet."],
      de: ["Ihre Anfrage wird gesendet…", "Vielen Dank. Ihre Anfrage wurde gesendet.", "Der Versand konnte nicht bestätigt werden. Bitte versuchen Sie es erneut oder schreiben Sie uns eine E-Mail.", "Schließen Sie die Anmeldung im neuen Tab ab."],
      ja: ["お問い合わせを送信しています…", "お問い合わせを送信しました。ありがとうございます。", "送信を確認できませんでした。もう一度お試しいただくか、メールでご連絡ください。", "新しいタブで登録を完了してください。"],
      zh: ["正在发送您的咨询…", "谢谢，您的咨询已提交。", "无法确认是否提交成功。请重试或发邮件联系我们。", "请在新标签页中完成注册。"]
    };
    const messages = formMessages[document.documentElement.lang.split("-")[0]] || formMessages.en;
    document.querySelectorAll("form[data-form-kind]").forEach(form => {
      const status = form.querySelector(".form-status");
      const button = form.querySelector('button[type="submit"]');
      if (form.dataset.formKind === "newsletter") {
        // Brevo opens its own confirmation tab. We cannot observe its result here.
        form.addEventListener("submit", () => { status.textContent = messages[3]; });
        form.addEventListener("input", () => { status.textContent = ""; });
        return;
      }
      if (!window.fetch || !window.FormData || form.dataset.formKind !== "contact") return;
      form.addEventListener("submit", async event => {
        event.preventDefault();
        if (button.disabled) return;
        button.disabled = true;
        status.textContent = messages[0];
        const abort = new AbortController();
        const timeout = setTimeout(() => abort.abort(), 30000);
        try {
          const data = new FormData(form);
          const response = await fetch(form.action, {
            method: "POST", body: data, headers: { Accept: "application/json" },
            referrerPolicy: "strict-origin", signal: abort.signal
          });
          const result = await response.json();
          if (!response.ok || response.redirected || result.ok !== true || result.errors?.length || data.get("_gotcha")) {
            throw new Error("Unconfirmed submission");
          }
          status.textContent = messages[1];
          form.reset();
          form.dispatchEvent(new Event("enquiry-accepted"));
        } catch {
          status.textContent = messages[2];
        } finally {
          clearTimeout(timeout);
          button.disabled = false;
        }
      });
    });

    document.addEventListener("keydown", event => {
      if (event.key !== "Escape") return;
      document.querySelectorAll('.site-navigation details[open]').forEach(menu => {
        if (menu.classList.contains("nav-menu") && !mobileNavigation.matches) return;
        menu.open = false;
        menu.querySelector("summary")?.focus();
      });
    });

})();
