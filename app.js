(() => {
  "use strict";

  const DEFAULTS = window.SITE_DATA_DEFAULTS || {};
  const STORAGE_KEY = "hnmodeq-site-data-v1";
  const $ = (selector, root = document) => root.querySelector(selector);
  const $$ = (selector, root = document) => Array.from(root.querySelectorAll(selector));
  const clone = (value) => JSON.parse(JSON.stringify(value));

  function mergeData(base, override) {
    if (Array.isArray(base)) return Array.isArray(override) ? clone(override) : clone(base);
    if (base && typeof base === "object") {
      const result = { ...base };
      if (override && typeof override === "object") {
        Object.keys(override).forEach((key) => {
          result[key] = key in base ? mergeData(base[key], override[key]) : clone(override[key]);
        });
      }
      return result;
    }
    return override === undefined ? base : override;
  }

  function loadData() {
    let saved = null;
    try { saved = JSON.parse(localStorage.getItem(STORAGE_KEY) || "null"); } catch (_) { saved = null; }
    return saved && typeof saved === "object" ? mergeData(clone(DEFAULTS), saved) : clone(DEFAULTS);
  }

  const data = loadData();
  const screen = $("#crt-screen");
  const bootScreen = $("#boot-screen");
  const desktop = $("#desktop");
  const layer = $("#window-layer");
  const toastElement = $("#toast");
  let toastTimer;
  let booted = false;
  let soundOn = data.appearance && data.appearance.sound;
  let audioContext;

  const escapeHtml = (value) => String(value ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
  const attr = escapeHtml;
  const safeUrl = (value) => {
    const url = String(value || "").trim();
    if (!url) return "#";
    if (/^(https?:\/\/|mailto:|tel:|\/|#|assets\/)/i.test(url)) return attr(url);
    return "#";
  };
  const slugify = (value) => String(value || "section").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || "section";

  const iconPaths = {
    folder: '<path d="M3 8h10l3 3h13v16H3z"/><path d="M3 12h26"/>',
    document: '<path d="M8 3h12l5 5v21H8z"/><path d="M20 3v6h5M12 14h9M12 18h9M12 22h7"/>',
    briefcase: '<path d="M4 10h24v17H4zM11 10V5h10v5M4 16h24M13 16v3h6v-3"/>',
    journal: '<path d="M7 4h18v24H7zM11 4v24M15 10h7M15 14h7M15 18h5"/>',
    mail: '<path d="M3 7h26v19H3zM3 8l13 10L29 8"/>',
    cv: '<path d="M7 3h18v26H7zM11 9h10M11 14h10M11 19h6M11 24h10"/><path d="M22 19v7M19 22h6"/>',
    power: '<path d="M16 3v10M9 7a11 11 0 1 0 14 0"/>',
    close: '<path d="M6 6l20 20M26 6L6 26"/>',
    maximize: '<path d="M5 5h22v22H5zM10 10h12v12H10z"/>',
    arrow: '<path d="M4 16h23M19 8l8 8-8 8"/>',
    download: '<path d="M16 3v18M9 14l7 7 7-7M5 25h22"/>',
    external: '<path d="M14 5H5v22h22V18M18 5h9v9M27 5L14 18"/>'
  };
  const icon = (name, className = "") => `<svg class="${attr(className)}" viewBox="0 0 32 32" aria-hidden="true">${iconPaths[name] || iconPaths.document}</svg>`;

  const navItems = [
    { route: "work", label: "Work", icon: "folder" },
    { route: "about", label: "About me", icon: "document" },
    { route: "services", label: "Services", icon: "briefcase" },
    { route: "journal", label: "Journal", icon: "journal" },
    { route: "contact", label: "Contact", icon: "mail" },
    { route: "cv", label: "CV", icon: "cv" }
  ];

  function toast(message) {
    if (!toastElement) return;
    toastElement.textContent = message;
    toastElement.classList.add("is-visible");
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => toastElement.classList.remove("is-visible"), 2800);
  }

  function beep(frequency = 440, duration = 0.055) {
    if (!soundOn) return;
    try {
      audioContext = audioContext || new (window.AudioContext || window.webkitAudioContext)();
      const oscillator = audioContext.createOscillator();
      const gain = audioContext.createGain();
      oscillator.frequency.value = frequency;
      gain.gain.setValueAtTime(0.035, audioContext.currentTime);
      gain.gain.exponentialRampToValueAtTime(0.0001, audioContext.currentTime + duration);
      oscillator.connect(gain); gain.connect(audioContext.destination);
      oscillator.start(); oscillator.stop(audioContext.currentTime + duration);
    } catch (_) { /* Audio is an optional enhancement. */ }
  }

  function renderRichText(value) {
    const blocks = String(value || "").split(/\n\s*\n/);
    return blocks.map((block) => {
      const clean = block.trim();
      if (!clean) return "";
      if (clean.startsWith("### ")) return `<h3>${escapeHtml(clean.slice(4))}</h3>`;
      if (clean.startsWith("## ")) return `<h2 id="section-${slugify(clean.slice(3))}">${escapeHtml(clean.slice(3))}</h2>`;
      if (clean.startsWith("# ")) return `<h1>${escapeHtml(clean.slice(2))}</h1>`;
      const lines = clean.split("\n");
      if (lines.every((line) => line.trim().startsWith("- "))) {
        return `<ul>${lines.map((line) => `<li>${escapeHtml(line.trim().slice(2))}</li>`).join("")}</ul>`;
      }
      if (lines.every((line) => line.trim().startsWith("> "))) {
        return `<blockquote>${lines.map((line) => escapeHtml(line.trim().slice(2))).join("<br>")}</blockquote>`;
      }
      return `<p>${escapeHtml(clean).replace(/\n/g, "<br>")}</p>`;
    }).join("");
  }

  function renderDesktop() {
    const profile = data.profile || {};
    $("#desktop-icons").innerHTML = navItems.map((item) => `
      <button class="desktop-icon" type="button" data-route="${attr(item.route)}" title="${attr(item.label)}">
        ${icon(item.icon)}<span>${attr(item.label)}</span>
      </button>`).join("");

    $("#home-content").innerHTML = `
      <div class="home-copy" dir="ltr">
        <p class="home-kicker">${attr(data.meta.version)}</p>
        <p class="home-intro-fa" dir="rtl">${escapeHtml(profile.introFa)}</p>
        <p class="home-intro-en">${escapeHtml(profile.introEn)}</p>
        <p class="home-location">${escapeHtml(profile.location)}</p>
      </div>
      <h1 class="home-name" dir="rtl">
        <span class="home-name-fa">${escapeHtml(profile.nameFa || profile.nameEn)}</span>
        <span class="home-name-en" dir="ltr">${escapeHtml(profile.nameEn)}</span>
      </h1>
      <p class="home-hint">${escapeHtml(data.home.hint)}</p>
      <p class="home-status">${escapeHtml(data.home.now)} &nbsp;·&nbsp; ${escapeHtml(profile.booking)}</p>`;

    $("#taskbar-icons").innerHTML = navItems.map((item) => `
      <button class="taskbar-icon" type="button" data-route="${attr(item.route)}" title="${attr(item.label)}" aria-label="${attr(item.label)}">${icon(item.icon)}</button>`).join("");
    $("#boot-hint").textContent = data.home.bootHint;
    document.title = data.meta.title;
    $("meta[name='description']")?.setAttribute("content", data.meta.description);
  }

  function parseRoute() {
    let raw = location.hash.replace(/^#\/?/, "");
    try { raw = decodeURIComponent(raw); } catch (_) { /* keep the raw hash */ }
    const parts = raw.split("/").filter(Boolean);
    return { page: parts[0] || "home", slug: parts[1] || null, parts };
  }

  function navigate(route) {
    const clean = String(route || "").replace(/^\/+/, "").replace(/\/$/, "");
    const hash = clean ? `#/${clean}` : "#/";
    if (location.hash === hash) renderRoute();
    else location.hash = hash;
  }

  function projectBySlug(slug) { return (data.projects || []).find((project) => project.slug === slug); }
  function postBySlug(slug) { return (data.journal || []).find((post) => post.slug === slug); }

  function renderWork() {
    return `<div class="section-head"><h1>Work</h1><span>Newest first</span></div>
      <div class="work-grid">${(data.projects || []).map((project) => `
        <button class="project-card" type="button" data-route="work/${attr(project.slug)}">
          <span class="project-image"><img src="${attr(project.image)}" alt="${attr(project.title)}" loading="lazy" /></span>
          <strong>${escapeHtml(project.title)}</strong><small>${escapeHtml(project.year)}</small>
        </button>`).join("")}</div>`;
  }

  function renderProject(slug) {
    const project = projectBySlug(slug);
    if (!project) return renderNotFound("Project not found");
    const index = (data.projects || []).findIndex((item) => item.slug === slug);
    const next = data.projects[(index + 1) % data.projects.length];
    return `<div class="project-detail-hero">
        <div><p class="eyebrow">${escapeHtml(project.category)}</p><h1>${escapeHtml(project.title)}</h1><p>${escapeHtml(project.description)}</p></div>
        <div class="meta-grid">
          <div class="meta-item"><dt>Client</dt><dd>${escapeHtml(project.client)}</dd></div>
          <div class="meta-item"><dt>Year</dt><dd>${escapeHtml(project.year)}</dd></div>
          <div class="meta-item"><dt>Work</dt><dd>${escapeHtml(project.category)}</dd></div>
          <div class="meta-item"><dt>Role</dt><dd>${escapeHtml(project.role)}</dd></div>
        </div>
      </div>
      ${project.live ? `<div class="button-row"><a class="button" href="${safeUrl(project.live)}" target="_blank" rel="noopener noreferrer">View live site ${icon("external")}</a></div>` : ""}
      <img class="project-image--large" src="${attr(project.image)}" alt="${attr(project.title)}" />
      <div class="rich-text">${renderRichText(project.body)}</div>
      ${next ? `<div class="next-project"><span>Next project</span><a href="#" data-route="work/${attr(next.slug)}">${escapeHtml(next.title)} ${icon("arrow")}</a></div>` : ""}`;
  }

  function renderAbout() {
    const about = data.about || {};
    return `<p class="eyebrow">HN / ABOUT</p><h1>${escapeHtml(about.title)}</h1>
      <div class="about-intro"><h2>${escapeHtml(about.heading)}</h2>${(about.bio || []).map((paragraph) => `<p>${escapeHtml(paragraph)}</p>`).join("")}</div>
      <dl class="facts-grid">${(about.facts || []).map((fact) => `<div class="fact"><dt>${escapeHtml(fact.label)}</dt><dd>${escapeHtml(fact.value)}</dd></div>`).join("")}</dl>
      <h2>${escapeHtml(about.processTitle)}</h2><div class="process-list">${(about.process || []).map((step) => `
        <div class="process-step"><div><h3>${escapeHtml(step.title)}</h3><div class="when">${escapeHtml(step.when)}</div></div><div><p>${escapeHtml(step.text)}</p><p class="result">You get: ${escapeHtml(step.result)}</p></div></div>`).join("")}</div>
      <h2>Timeline</h2><div class="timeline">${(about.timeline || []).map((item) => `<div class="timeline-item"><strong>${escapeHtml(item.year)}</strong><p>${escapeHtml(item.text)}</p></div>`).join("")}</div>
      <h2>${escapeHtml(about.clientsTitle)}</h2><div class="client-list">${(about.clients || []).map((client) => `<span>${escapeHtml(client)}</span>`).join("")}</div>
      <h2>${escapeHtml(about.testimonialsTitle)}</h2><div class="testimonials">${(about.testimonials || []).map((item) => `
        <div class="testimonial"><h3>${escapeHtml(item.name)}</h3><div class="company">${escapeHtml(item.company)} &nbsp;·&nbsp; <span class="date">${escapeHtml(item.date)}</span></div><blockquote>${escapeHtml(item.quote)}</blockquote><p>${escapeHtml(item.text)}</p></div>`).join("")}</div>
      <h2>${escapeHtml(about.faqTitle)}</h2><div class="faq-list">${(about.faqs || []).map((item) => `<details><summary>${escapeHtml(item.q)}</summary><p>${escapeHtml(item.a)}</p></details>`).join("")}</div>
      <div class="button-row"><a class="button" href="#" data-route="contact">Write to me ${icon("arrow")}</a></div>`;
  }

  function renderServices() {
    return `<p class="eyebrow">HN / SERVICES</p><h1>Services</h1><p class="services-intro">Four things I do, alone or together. Most projects use two. Prices are where projects usually start.</p>
      <div class="services-grid">${(data.services || []).map((service) => `
        <article class="service-card"><h2>${escapeHtml(service.title)}</h2><p>${escapeHtml(service.description)}</p><div class="service-price">${escapeHtml(service.price)}</div><div class="service-duration">${escapeHtml(service.duration)}</div><ul>${(service.items || []).map((item) => `<li>${escapeHtml(item)}</li>`).join("")}</ul><a class="button" href="#" data-route="contact">Book ${escapeHtml(service.title.toLowerCase())} ${icon("arrow")}</a></article>`).join("")}</div>
      <div class="rule"></div><p class="muted">${escapeHtml(data.profile.booking)}</p>`;
  }

  function renderJournal() {
    return `<div class="section-head"><h1>Journal</h1><span>Newest first</span></div><div class="journal-list">${(data.journal || []).map((post) => `
      <a class="journal-row" href="#" data-route="journal/${attr(post.slug)}"><time>${escapeHtml(post.date)}</time><div><h2>${escapeHtml(post.title)}</h2><p>${escapeHtml(post.excerpt)}</p></div><span class="category">${escapeHtml(post.category)}</span></a>`).join("")}</div>`;
  }

  function renderArticle(slug) {
    const post = postBySlug(slug);
    if (!post) return renderNotFound("Post not found");
    const headings = (post.body.match(/^## (.+)$/gm) || []).map((line) => line.slice(3));
    const shareUrl = location.href;
    return `<div class="article-layout">
        <aside class="article-sidebar"><a href="#" data-route="journal">All posts</a><h3>Contents</h3>${headings.map((heading) => `<a href="#" data-scroll="section-${slugify(heading)}">${escapeHtml(heading)}</a>`).join("")}<h3>Share</h3><div class="share-row"><a href="https://x.com/intent/post?text=${encodeURIComponent(post.title)}" target="_blank" rel="noopener">X</a><a href="mailto:?subject=${encodeURIComponent(post.title)}">Email</a><button type="button" data-action="copy-link" data-url="${attr(shareUrl)}">Copy link</button></div></aside>
        <article><div class="article-meta"><span>${escapeHtml(post.date)}</span><span>${escapeHtml(data.profile.nameEn)}</span><span>${escapeHtml(post.category)}</span></div><h1 class="article-title">${escapeHtml(post.title)}</h1><p>${escapeHtml(post.excerpt)}</p><img class="article-image" src="${attr(post.image)}" alt="${attr(post.title)}" /><div class="rich-text">${renderRichText(post.body)}</div><div class="rule"></div><p class="muted">${escapeHtml(post.category)} &nbsp;·&nbsp; ${escapeHtml(post.date)}</p></article>
      </div>`;
  }

  function renderContact() {
    const contact = data.contact || {};
    return `<div class="contact-layout"><div class="contact-info"><p class="eyebrow">HN / CONTACT</p><h1>${escapeHtml(contact.title)}</h1><h2>${escapeHtml(contact.heading)}</h2><a class="contact-email" href="mailto:${attr(contact.email)}">${escapeHtml(contact.email)}</a><p>${escapeHtml(contact.studio)}</p><p>${escapeHtml(contact.booking)}</p><div class="social-links"><a href="${safeUrl(contact.instagram)}" target="_blank" rel="noopener">Instagram ↗</a><a href="${safeUrl(contact.behance)}" target="_blank" rel="noopener">Behance ↗</a><a href="${safeUrl(contact.linkedin)}" target="_blank" rel="noopener">LinkedIn ↗</a></div><p class="muted">${escapeHtml(contact.note)}</p></div>
      <form class="contact-form" id="contact-form"><label>Name<input name="name" required autocomplete="name" /></label><label>Email<input name="email" type="email" required autocomplete="email" /></label><label>Message<textarea name="message" required></textarea></label><button class="button button--solid" type="submit">Send message ${icon("arrow")}</button></form></div>`;
  }

  function renderCV() {
    const cv = data.cv || {};
    const profile = data.profile || {};
    return `<div class="cv-header"><img src="${attr(profile.profileImage)}" alt="${attr(profile.nameFa)}" /><div><h1>${escapeHtml(cv.title)}</h1><p>${escapeHtml(profile.roleFa)}</p></div></div>
      <div class="button-row" dir="rtl"><button class="button" type="button" data-action="download-cv">${icon("download")} دریافت رزومه</button><a class="button" href="${safeUrl(profile.resume)}" target="_blank" rel="noopener">نسخه‌ی آنلاین ↗</a></div>
      <div class="cv-section"><p>${escapeHtml(cv.summary)}</p></div>
      <div class="cv-stats">${(cv.stats || []).map((stat) => `<div class="cv-stat"><strong>${escapeHtml(stat.value)}</strong><span>${escapeHtml(stat.label)}</span></div>`).join("")}</div>
      <section class="cv-section"><h2>مهارت‌ها و ابزارها</h2><ul>${(cv.skills || []).map((skill) => `<li>${escapeHtml(skill)}</li>`).join("")}</ul></section>
      <section class="cv-section"><h2>تحصیلات</h2>${(cv.education || []).map((item) => `<div class="cv-job"><h3>${escapeHtml(item.title)}</h3><p>${escapeHtml(item.school)} &nbsp;·&nbsp; ${escapeHtml(item.years)}</p></div>`).join("")}</section>
      <section class="cv-section"><h2>سابقه‌ی شغلی</h2>${(cv.experience || []).map((item) => `<div class="cv-job"><h3>${escapeHtml(item.role)}</h3><p class="when">${escapeHtml(item.when)} &nbsp;·&nbsp; ${escapeHtml(item.where)}</p><p>${escapeHtml(item.desc)}</p></div>`).join("")}</section>
      <section class="cv-section"><h2>پروژه‌های منتخب</h2><ul>${(cv.projects || []).map((project) => `<li>${escapeHtml(project)}</li>`).join("")}</ul></section>`;
  }

  function renderNotFound(message = "Page not found") {
    return `<p class="eyebrow">ERROR / 404</p><h1>${escapeHtml(message)}</h1><p>The page you requested could not be opened.</p><div class="button-row"><a class="button" href="#" data-route="">Back to desktop ${icon("arrow")}</a></div>`;
  }

  function windowShell(item, index, total) {
    const isDetail = index > 0;
    const style = isDetail
      ? "left:22%;top:4%;width:72%;height:86%;"
      : total === 1 ? "left:8%;top:5%;width:84%;height:84%;" : "left:8%;top:5%;width:80%;height:82%;";
    return `<article class="window ${item.id === "work" ? "window--work" : ""}" data-window-id="${attr(item.id)}" data-window-index="${index}" style="${style};z-index:${10 + index}">
      <header class="window-titlebar"><span class="window-title">${escapeHtml(item.title)}</span><div class="window-controls"><button class="window-control" type="button" data-action="maximize-window" aria-label="Maximize">□</button><button class="window-control" type="button" data-action="close-window" aria-label="Close">×</button></div></header>
      <div class="window-breadcrumb">${escapeHtml(item.breadcrumb || `Desktop / ${item.title}`)}</div>
      <div class="window-content">${item.content}</div>
      ${item.footer ? `<footer class="window-footer"><span>${escapeHtml(item.footer)}</span><span>${escapeHtml(item.footerRight || "")}</span></footer>` : ""}
    </article>`;
  }

  function renderWindows(chain, route) {
    layer.innerHTML = chain.map((item, index) => windowShell(item, index, chain.length)).join("");
    $$(".window-titlebar", layer).forEach(setupDrag);
    updateTaskbar(chain, route);
  }

  function updateTaskbar(chain, route) {
    $$(".taskbar-icon").forEach((button) => button.classList.toggle("is-active", button.dataset.route === route.page));
    $("#taskbar-windows").innerHTML = chain.map((item, index) => `<button class="taskbar-window ${index === chain.length - 1 ? "is-active" : ""}" type="button" data-focus-window="${index}">${escapeHtml(item.title)}</button>`).join("");
  }

  function renderRoute() {
    const route = parseRoute();
    let chain = [];
    if (route.page === "work") {
      chain.push({ id: "work", title: "Work", breadcrumb: "Desktop / Work", content: renderWork(), footer: "Work", footerRight: "Newest first" });
      if (route.slug) chain.push({ id: `work-${route.slug}`, title: projectBySlug(route.slug)?.title || "Not found", breadcrumb: `Desktop / Work / ${route.slug}`, content: renderProject(route.slug), footer: projectBySlug(route.slug)?.category || "404", footerRight: projectBySlug(route.slug)?.year || "" });
    } else if (route.page === "about") {
      chain.push({ id: "about", title: "About me", breadcrumb: "Desktop / About me", content: renderAbout(), footer: "About me", footerRight: "Replies within two working days" });
    } else if (route.page === "services") {
      chain.push({ id: "services", title: "Services", breadcrumb: "Desktop / Services", content: renderServices(), footer: "Services", footerRight: data.profile.booking });
    } else if (route.page === "journal") {
      chain.push({ id: "journal", title: "Journal", breadcrumb: "Desktop / Journal", content: renderJournal(), footer: "Journal", footerRight: "Newest first" });
      if (route.slug) chain.push({ id: `journal-${route.slug}`, title: postBySlug(route.slug)?.title || "Not found", breadcrumb: `Desktop / Journal / ${route.slug}`, content: renderArticle(route.slug), footer: postBySlug(route.slug)?.category || "404", footerRight: postBySlug(route.slug)?.date || "" });
    } else if (route.page === "contact") {
      chain.push({ id: "contact", title: "Contact", breadcrumb: "Desktop / Contact", content: renderContact(), footer: "Contact", footerRight: data.contact.note });
    } else if (route.page === "cv") {
      chain.push({ id: "cv", title: "CV", breadcrumb: "Desktop / CV", content: renderCV(), footer: "CV", footerRight: data.profile.nameFa });
    } else if (route.page !== "home") {
      chain.push({ id: "not-found", title: "404", breadcrumb: "Desktop / 404", content: renderNotFound() });
    }
    renderWindows(chain, route);
    const current = chain[chain.length - 1];
    document.title = current ? `${current.title} — ${data.profile.nameEn}` : data.meta.title;
  }

  function setupDrag(titlebar) {
    titlebar.addEventListener("pointerdown", (event) => {
      if (event.target.closest("button")) return;
      const win = titlebar.closest(".window");
      if (win.classList.contains("is-maximized")) return;
      const screenRect = screen.getBoundingClientRect();
      const startX = event.clientX;
      const startY = event.clientY;
      const startLeft = win.offsetLeft;
      const startTop = win.offsetTop;
      const width = win.offsetWidth;
      const height = win.offsetHeight;
      titlebar.setPointerCapture(event.pointerId);
      const move = (moveEvent) => {
        const maxLeft = Math.max(0, screenRect.width - width);
        const maxTop = Math.max(0, screenRect.height - height - 30);
        const left = Math.min(maxLeft, Math.max(0, startLeft + moveEvent.clientX - startX));
        const top = Math.min(maxTop, Math.max(0, startTop + moveEvent.clientY - startY));
        win.style.left = `${left}px`; win.style.top = `${top}px`;
      };
      const up = () => {
        titlebar.removeEventListener("pointermove", move);
        titlebar.removeEventListener("pointerup", up);
        titlebar.removeEventListener("pointercancel", up);
      };
      titlebar.addEventListener("pointermove", move);
      titlebar.addEventListener("pointerup", up);
      titlebar.addEventListener("pointercancel", up);
    });
    titlebar.addEventListener("dblclick", (event) => {
      if (!event.target.closest("button")) titlebar.closest(".window").classList.toggle("is-maximized");
    });
  }

  function downloadCV() {
    const profile = data.profile;
    const cv = data.cv;
    const lines = [
      cv.title, profile.roleFa, profile.locationFa, profile.email, "",
      cv.summary, "", "آمار", ...(cv.stats || []).map((stat) => `${stat.value} — ${stat.label}`), "",
      "مهارت‌ها و ابزارها", ...(cv.skills || []).map((skill) => `- ${skill}`), "",
      "تحصیلات", ...(cv.education || []).map((item) => `- ${item.title} — ${item.school} (${item.years})`), "",
      "سابقه‌ی شغلی", ...(cv.experience || []).flatMap((item) => [`${item.when} — ${item.role}`, `${item.where}`, item.desc, ""]),
      "پروژه‌های منتخب", ...(cv.projects || []).map((project) => `- ${project}`)
    ];
    const blob = new Blob([lines.join("\n")], { type: "text/plain;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a"); link.href = url; link.download = "hossein-modeq-cv.txt"; link.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    toast("رزومه دانلود شد");
  }

  function sizeScreen() {
    if (!screen) return;
    const width = screen.clientWidth || 450;
    const scale = Math.max(.72, Math.min(2.25, width / 420));
    screen.style.setProperty("--screen-font", `${(10 * scale).toFixed(2)}px`);
  }

  function startBoot() {
    if (booted) return;
    booted = true;
    bootScreen.classList.add("is-off");
    desktop.hidden = false;
    beep(330, .08);
    setTimeout(() => { bootScreen.hidden = true; }, 500);
  }

  function updateClock() {
    const clock = $("#taskbar-clock");
    if (clock) clock.textContent = new Date().toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" });
  }

  document.addEventListener("click", (event) => {
    const scrollTarget = event.target.closest("[data-scroll]");
    if (scrollTarget) {
      event.preventDefault();
      const target = document.getElementById(scrollTarget.dataset.scroll);
      target?.scrollIntoView({ behavior: "smooth", block: "start" });
      return;
    }
    const routeTarget = event.target.closest("[data-route]");
    if (routeTarget) {
      event.preventDefault();
      navigate(routeTarget.dataset.route);
      beep(520);
      return;
    }
    const focusTarget = event.target.closest("[data-focus-window]");
    if (focusTarget) {
      const windows = $$(".window", layer);
      const win = windows[Number(focusTarget.dataset.focusWindow)];
      if (win) {
        windows.forEach((item) => item.classList.remove("is-active"));
        win.classList.add("is-active");
        win.style.zIndex = String(20 + windows.length);
        $$(".taskbar-window").forEach((button) => button.classList.toggle("is-active", button === focusTarget));
      }
      return;
    }
    const actionTarget = event.target.closest("[data-action]");
    if (!actionTarget) return;
    const action = actionTarget.dataset.action;
    if (action === "close-window") {
      const route = parseRoute();
      if (route.slug) navigate(route.page); else navigate("");
    } else if (action === "maximize-window") {
      actionTarget.closest(".window")?.classList.toggle("is-maximized");
    } else if (action === "download-cv") {
      downloadCV();
    } else if (action === "copy-link") {
      const url = actionTarget.dataset.url || location.href;
      navigator.clipboard?.writeText(url).then(() => toast("Link copied")).catch(() => toast(url));
    } else if (action === "scroll-to") {
      const target = $(`#${actionTarget.dataset.scroll}`);
      target?.scrollIntoView({ behavior: "smooth", block: "start" });
    }
  });

  document.addEventListener("submit", (event) => {
    if (event.target.id !== "contact-form") return;
    event.preventDefault();
    const form = new FormData(event.target);
    const subject = `Project enquiry from ${form.get("name") || "website"}`;
    const body = `Name: ${form.get("name")}\nEmail: ${form.get("email")}\n\n${form.get("message")}`;
    toast("در حال باز کردن ایمیل…");
    window.location.href = `mailto:${data.contact.email}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`;
  });

  document.addEventListener("keydown", (event) => {
    if (!booted) { startBoot(); return; }
    if (event.key === "Escape") {
      const route = parseRoute();
      if (route.slug) navigate(route.page); else if (route.page !== "home") navigate("");
    }
  });
  $("#power-button").addEventListener("click", startBoot);
  bootScreen.addEventListener("click", startBoot);
  $("#sound-toggle").addEventListener("click", () => {
    soundOn = !soundOn;
    $("#sound-toggle").classList.toggle("is-muted", !soundOn);
    $("#sound-toggle").setAttribute("aria-pressed", String(soundOn));
    if (soundOn) beep(660);
    try { localStorage.setItem("hnmodeq-sound", String(soundOn)); } catch (_) { /* optional */ }
  });
  window.addEventListener("hashchange", renderRoute);
  window.addEventListener("resize", sizeScreen);

  // Apply the small, editable appearance settings without needing a build step.
  if (data.appearance?.accent) {
    document.documentElement.style.setProperty("--amber", data.appearance.accent);
    document.documentElement.style.setProperty("--amber-bright", data.appearance.accent);
  }
  screen.classList.toggle("no-crt", data.appearance?.crt === false);
  try {
    const savedSound = localStorage.getItem("hnmodeq-sound");
    if (savedSound !== null) soundOn = savedSound === "true";
  } catch (_) { /* optional */ }
  $("#sound-toggle").classList.toggle("is-muted", !soundOn);
  $("#sound-toggle").setAttribute("aria-pressed", String(soundOn));

  renderDesktop();
  renderRoute();
  sizeScreen();
  updateClock();
  setInterval(updateClock, 1000);
  setTimeout(startBoot, Math.max(300, Number(data.appearance?.bootDelay) || 1100));
})();
