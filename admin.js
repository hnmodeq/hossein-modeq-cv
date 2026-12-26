(() => {
  "use strict";

  const DEFAULTS = JSON.parse(JSON.stringify(window.SITE_DATA_DEFAULTS || {}));
  const STORAGE_KEY = "hnmodeq-site-data-v1";
  const $ = (selector, root = document) => root.querySelector(selector);
  const $$ = (selector, root = document) => Array.from(root.querySelectorAll(selector));
  const clone = (value) => JSON.parse(JSON.stringify(value));
  const escapeHtml = (value) => String(value ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;");
  const attr = escapeHtml;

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

  function readSaved() {
    try { return JSON.parse(localStorage.getItem(STORAGE_KEY) || "null"); } catch (_) { return null; }
  }

  let draft = readSaved() ? mergeData(clone(DEFAULTS), readSaved()) : clone(DEFAULTS);
  let activeSection = "profile";
  let dirty = false;
  let toastTimer;

  const main = $("#admin-main");
  const nav = $("#admin-nav");
  const saveState = $("#save-state");

  const sections = [
    { id: "profile", number: "01", title: "اطلاعات اصلی", description: "نام، معرفی، راه‌های تماس و متن دسکتاپ" },
    { id: "about", number: "02", title: "درباره من", description: "بیوگرافی، فرآیند، مسیر و پرسش‌های متداول" },
    { id: "projects", number: "03", title: "نمونه‌کارها", description: "پروژه‌ها، تصاویر و صفحه جزئیات هر کار" },
    { id: "services", number: "04", title: "سرویس‌ها", description: "خدمات، قیمت شروع و زمان تقریبی پروژه" },
    { id: "journal", number: "05", title: "مجله", description: "مقاله‌ها، تاریخ و دسته‌بندی‌ها" },
    { id: "contact", number: "06", title: "تماس", description: "ایمیل، شبکه‌های اجتماعی و فرم تماس" },
    { id: "cv", number: "07", title: "رزومه", description: "خلاصه، مهارت‌ها، تحصیلات و سابقه شغلی" },
    { id: "appearance", number: "08", title: "ظاهر و سیستم", description: "رنگCRT، افکت تصویر و صدای رابط" },
    { id: "backup", number: "09", title: "بک‌آپ و انتقال", description: "خروجی، ورود JSON و بازنشانی به نسخه اصلی" }
  ];

  function getPath(object, path) {
    return path.split(".").reduce((value, key) => value == null ? undefined : value[key], object);
  }

  function setPath(object, path, value) {
    const keys = path.split(".");
    const last = keys.pop();
    const target = keys.reduce((current, key) => {
      if (!current[key] || typeof current[key] !== "object") current[key] = {};
      return current[key];
    }, object);
    target[last] = value;
  }

  function toast(message) {
    const element = $("#admin-toast");
    element.textContent = message;
    element.classList.add("is-visible");
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => element.classList.remove("is-visible"), 3000);
  }

  function setSaveState(text, className = "") {
    saveState.textContent = text;
    saveState.className = `save-state ${className}`.trim();
  }

  function markDirty() {
    dirty = true;
    setSaveState("تغییرات ذخیره‌نشده", "is-dirty");
  }

  function renderNav() {
    nav.innerHTML = sections.map((section) => `<button class="admin-nav-item ${section.id === activeSection ? "is-active" : ""}" type="button" data-section="${section.id}"><span>${section.number}</span><span>${escapeHtml(section.title)}</span></button>`).join("");
  }

  function pageHead(title, description, action = "") {
    return `<div class="admin-page-head"><div><h2>${escapeHtml(title)}</h2><p>${escapeHtml(description)}</p></div>${action}</div>`;
  }

  function card(title, description, content, extraClass = "") {
    return `<section class="admin-card ${extraClass}"><h3>${escapeHtml(title)}</h3>${description ? `<p>${escapeHtml(description)}</p>` : ""}${content}</section>`;
  }

  function field(path, label, options = {}) {
    const value = getPath(draft, path);
    const type = options.type || "text";
    const full = options.full ? " admin-field--full" : "";
    const dir = options.dir ? ` dir="${attr(options.dir)}"` : "";
    const placeholder = options.placeholder ? ` placeholder="${attr(options.placeholder)}"` : "";
    if (type === "textarea") {
      return `<div class="admin-field${full}"><label for="field-${attr(path)}">${escapeHtml(label)}</label><textarea id="field-${attr(path)}" data-path="${attr(path)}"${dir}${placeholder}>${escapeHtml(value)}</textarea>${options.help ? `<small>${escapeHtml(options.help)}</small>` : ""}</div>`;
    }
    if (type === "checkbox") {
      return `<label class="admin-check${full}"><input type="checkbox" data-path="${attr(path)}" ${value ? "checked" : ""} /><span>${escapeHtml(label)}</span></label>`;
    }
    return `<div class="admin-field${full}"><label for="field-${attr(path)}">${escapeHtml(label)}</label><input id="field-${attr(path)}" type="${attr(type)}" data-path="${attr(path)}" value="${attr(value)}"${dir}${placeholder} ${options.min !== undefined ? `min="${attr(options.min)}"` : ""} ${options.step !== undefined ? `step="${attr(options.step)}"` : ""} /></div>`;
  }

  function jsonField(path, label, short = false) {
    const value = getPath(draft, path);
    return `<div class="admin-field admin-field--full"><label>${escapeHtml(label)}</label><textarea class="admin-json ${short ? "admin-json--short" : ""}" data-json-path="${attr(path)}" spellcheck="false">${escapeHtml(JSON.stringify(value, null, 2))}</textarea><small>قالب JSON؛ هر تغییر را قبل از ذخیره بررسی کنید.</small></div>`;
  }

  function linesField(path, label, separator = "\n") {
    const value = getPath(draft, path) || [];
    const text = Array.isArray(value) ? value.join(separator === "\\n\\n" ? "\n\n" : "\n") : String(value || "");
    return `<div class="admin-field admin-field--full"><label>${escapeHtml(label)}</label><textarea data-lines-path="${attr(path)}" data-separator="${attr(separator)}">${escapeHtml(text)}</textarea><small>هر مورد را در یک خط جداگانه بنویسید.${separator === "\\n\\n" ? " برای جداسازی پاراگراف‌ها یک خط خالی بگذارید." : ""}</small></div>`;
  }

  function renderProfile() {
    const p = draft.profile;
    const home = draft.home;
    const meta = draft.meta;
    return pageHead("اطلاعات اصلی", "این بخش در دسکتاپ و تگ‌های سایت استفاده می‌شود.") +
      card("هویت و معرفی", "نام فارسی و انگلیسی، نقش و متن معرفی", `<div class="admin-form-grid">
        ${field("profile.nameFa", "نام فارسی", { dir: "rtl" })}
        ${field("profile.nameEn", "نام انگلیسی", { dir: "ltr" })}
        ${field("profile.roleFa", "نقش فارسی", { dir: "rtl" })}
        ${field("profile.roleEn", "نقش انگلیسی", { dir: "ltr" })}
        ${field("profile.introFa", "معرفی فارسی دسکتاپ", { type: "textarea", full: true, dir: "rtl" })}
        ${field("profile.introEn", "معرفی انگلیسی دسکتاپ", { type: "textarea", full: true, dir: "ltr" })}
        ${field("profile.location", "موقعیت انگلیسی", { dir: "ltr" })}
        ${field("profile.locationFa", "موقعیت فارسی", { dir: "rtl" })}
        ${field("profile.booking", "وضعیت رزرو", {})}
        ${field("profile.profileImage", "مسیر تصویر پروفایل", { dir: "ltr", full: true })}
      </div>`) +
      card("تماس و لینک‌ها", "ایمیل و لینک‌های عمومی", `<div class="admin-form-grid">
        ${field("profile.email", "ایمیل", { dir: "ltr" })}
        ${field("profile.instagram", "اینستاگرام", { dir: "ltr" })}
        ${field("profile.resume", "لینک رزومه", { dir: "ltr", full: true })}
      </div>`) +
      card("متن دسکتاپ", "پیام بوت، راهنما و وضعیت فعلی", `<div class="admin-form-grid">
        ${field("home.bootHint", "متن صفحه بوت", { full: true })}
        ${field("home.hint", "راهنای آیکون‌ها", {})}
        ${field("home.now", "وضعیت فعلی", { full: true })}
        ${field("home.footer", "متن پایین سیستم", { full: true })}
      </div>`) +
      card("سئو و شناسه سیستم", "عنوان و توضیح صفحه اصلی", `<div class="admin-form-grid">
        ${field("meta.title", "عنوان صفحه", { full: true })}
        ${field("meta.description", "توضیح صفحه", { type: "textarea", full: true })}
        ${field("meta.version", "شناسه نسخه", { dir: "ltr" })}
      </div>`);
  }

  function renderAbout() {
    const about = draft.about;
    return pageHead("درباره من", "متن‌های صفحه About و اجزای آن را ویرایش کنید.") +
      card("بیوگرافی", "عنوان و پاراگراف‌های معرفی", `<div class="admin-form-grid">
        ${field("about.title", "عنوان پنجره", {})}
        ${field("about.heading", "جمله اصلی", { full: true })}
        ${linesField("about.bio", "پاراگراف‌های بیوگرافی", "\\n\\n")}
      </div>`) +
      card("اطلاعات سریع", "فکت‌ها، فرآیند و timeline به صورت JSON", `<div class="admin-form-grid">
        ${jsonField("about.facts", "فکت‌ها (label و value)", true)}
        ${jsonField("about.process", "مراحل پروژه", true)}
        ${jsonField("about.timeline", "timeline", true)}
        ${linesField("about.clients", "مشتریان", "\n")}
      </div>`) +
      card("تحسین‌ها و پرسش‌ها", "نمونه نظرات و FAQ", `<div class="admin-form-grid">
        ${jsonField("about.testimonials", "تحسین‌ها", true)}
        ${jsonField("about.faqs", "پرسش‌های متداول", true)}
      </div>`);
  }

  const projectFields = [
    { key: "title", label: "عنوان", type: "text" },
    { key: "slug", label: "اسلاگ", type: "text", dir: "ltr" },
    { key: "year", label: "سال", type: "text" },
    { key: "category", label: "دسته‌بندی", type: "text" },
    { key: "client", label: "مشتری", type: "text" },
    { key: "role", label: "نقش", type: "text" },
    { key: "image", label: "مسیر تصویر", type: "text", dir: "ltr", full: true },
    { key: "live", label: "لینک زنده (اختیاری)", type: "text", dir: "ltr", full: true },
    { key: "description", label: "توضیح کوتاه", type: "textarea", full: true },
    { key: "body", label: "متن صفحه جزئیات", type: "textarea", full: true }
  ];
  const serviceFields = [
    { key: "title", label: "عنوان", type: "text" },
    { key: "slug", label: "اسلاگ", type: "text", dir: "ltr" },
    { key: "price", label: "قیمت شروع", type: "text" },
    { key: "duration", label: "مدت زمان", type: "text" },
    { key: "description", label: "توضیح", type: "textarea", full: true },
    { key: "items", label: "ویژگی‌ها (هر مورد در یک خط)", type: "lines", full: true }
  ];
  const journalFields = [
    { key: "title", label: "عنوان", type: "text" },
    { key: "slug", label: "اسلاگ", type: "text", dir: "ltr" },
    { key: "date", label: "تاریخ", type: "text" },
    { key: "category", label: "دسته‌بندی", type: "text" },
    { key: "image", label: "مسیر تصویر", type: "text", dir: "ltr", full: true },
    { key: "excerpt", label: "خلاصه", type: "textarea", full: true },
    { key: "body", label: "متن مقاله", type: "textarea", full: true }
  ];

  function collectionEditor(collection, fields, emptyItem) {
    const items = draft[collection] || [];
    const list = items.length ? `<div class="collection-list">${items.map((item, index) => `
      <details class="collection-item" ${index === 0 ? "open" : ""}>
        <summary><span class="collection-number">${String(index + 1).padStart(2, "0")}</span><span class="collection-title"><strong>${escapeHtml(item.title || item.slug || "مورد بدون عنوان")}</strong><small>${escapeHtml(item.year || item.date || item.category || item.slug || "")}</small></span></summary>
        <div class="collection-body"><div class="admin-form-grid">${fields.map((itemField) => {
          const value = item[itemField.key] ?? "";
          const full = itemField.full ? " admin-field--full" : "";
          if (itemField.type === "textarea") return `<div class="admin-field${full}"><label>${escapeHtml(itemField.label)}</label><textarea data-collection-path="${collection}" data-index="${index}" data-field="${itemField.key}">${escapeHtml(value)}</textarea></div>`;
          if (itemField.type === "lines") return `<div class="admin-field${full}"><label>${escapeHtml(itemField.label)}</label><textarea data-collection-lines="${collection}" data-index="${index}" data-field="${itemField.key}">${escapeHtml(Array.isArray(value) ? value.join("\n") : value)}</textarea></div>`;
          return `<div class="admin-field${full}"><label>${escapeHtml(itemField.label)}</label><input type="text" data-collection-path="${collection}" data-index="${index}" data-field="${itemField.key}" value="${attr(value)}" ${itemField.dir ? `dir="${attr(itemField.dir)}"` : ""} /></div>`;
        }).join("")}</div><div class="collection-actions"><span>برای تغییر ترتیب از دکمه‌های جابه‌جایی استفاده کنید.</span><div class="admin-toolbar"><button class="admin-btn admin-btn--small" type="button" data-action="move-item" data-collection="${collection}" data-index="${index}" data-direction="-1">↑ بالاتر</button><button class="admin-btn admin-btn--small" type="button" data-action="move-item" data-collection="${collection}" data-index="${index}" data-direction="1">↓ پایین‌تر</button><button class="admin-btn admin-btn--small admin-btn--danger" type="button" data-action="delete-item" data-collection="${collection}" data-index="${index}">حذف</button></div></div></div>
      </details>`).join("")}</div>` : `<div class="admin-empty">هنوز موردی ثبت نشده است.</div>`;
    return `${list}<div class="admin-toolbar"><button class="admin-btn admin-btn--primary" type="button" data-action="add-item" data-collection="${collection}">+ افزودن مورد جدید</button></div>`;
  }

  function renderProjects() {
    return pageHead("نمونه‌کارها", "هر پروژه یک کارت در Work و یک صفحه جزئیات دارد.", `<button class="admin-btn admin-btn--primary" type="button" data-action="add-item" data-collection="projects">+ پروژه جدید</button>`) +
      card("فهرست پروژه‌ها", "برای ویرایش هر پروژه روی عنوان آن بزنید.", collectionEditor("projects", projectFields, {}));
  }

  function renderServices() {
    return pageHead("سرویس‌ها", "کارت‌های Services و لینک رزرو هر سرویس.", `<button class="admin-btn admin-btn--primary" type="button" data-action="add-item" data-collection="services">+ سرویس جدید</button>`) +
      card("فهرست سرویس‌ها", "ویژگی‌ها را در یک خط جداگانه بنویسید.", collectionEditor("services", serviceFields, {}));
  }

  function renderJournal() {
    return pageHead("مجله", "مقاله‌ها در صفحه Journal و مسیر جزئیات هر مقاله نمایش داده می‌شوند.", `<button class="admin-btn admin-btn--primary" type="button" data-action="add-item" data-collection="journal">+ مقاله جدید</button>`) +
      card("فهرست مقاله‌ها", "برای مقاله جدید می‌توانید اسلاگ و تصویر را بعداً تکمیل کنید.", collectionEditor("journal", journalFields, {}));
  }

  function renderContact() {
    const c = draft.contact;
    return pageHead("تماس", "اطلاعات تماس و لینک‌های شبکه‌های اجتماعی.") +
      card("اطلاعات تماس", "این مقادیر در پنجره Contact استفاده می‌شوند.", `<div class="admin-form-grid">
        ${field("contact.title", "عنوان", {})}
        ${field("contact.heading", "عنوان فرم", {})}
        ${field("contact.email", "ایمیل", { dir: "ltr" })}
        ${field("contact.studio", "موقعیت استودیو", {})}
        ${field("contact.booking", "وضعیت رزرو", { full: true })}
        ${field("contact.note", "یادداشت پاسخ‌گویی", {})}
        ${field("contact.instagram", "اینستاگرام", { dir: "ltr" })}
        ${field("contact.behance", "Behance", { dir: "ltr" })}
        ${field("contact.linkedin", "LinkedIn", { dir: "ltr" })}
      </div>`) +
      card("فرم تماس", "فرم سایت از سرویس ایمیل مرورگر استفاده می‌کند؛ برای دریافت دائمی پیام‌ها می‌توان در آینده یک endpoint متصل کرد.", `<div class="admin-note"><strong>نکته:</strong> فرم تماس یک لینک mailto می‌سازد و پیام را به ایمیل سایت می‌فرستد. هیچ پیام یا اطلاعاتی در این پنل ذخیره نمی‌شود.</div>`);
  }

  function renderCV() {
    const cv = draft.cv;
    return pageHead("رزومه", "محتوای پنجره CV و فایل متنی دانلودی.") +
      card("خلاصه و آمار", "متن معرفی و سه آمار اصلی", `<div class="admin-form-grid">
        ${field("cv.title", "عنوان رزومه", { dir: "rtl", full: true })}
        ${field("cv.summary", "خلاصه", { type: "textarea", full: true, dir: "rtl" })}
        ${jsonField("cv.stats", "آمار (value و label)", true)}
        ${linesField("cv.skills", "مهارت‌ها و ابزارها", "\n")}
      </div>`) +
      card("تحصیلات و تجربه", "ساختار JSON برای حفظ ترتیب و جزئیات", `<div class="admin-form-grid">
        ${jsonField("cv.education", "تحصیلات", true)}
        ${jsonField("cv.experience", "سابقه شغلی", true)}
        ${linesField("cv.projects", "پروژه‌های منتخب", "\n")}
      </div>`);
  }

  function renderAppearance() {
    return pageHead("ظاهر و سیستم", "تنظیمات بصری رابط کاربری retro PC.") +
      card("رنگ و افکت CRT", "تغییر رنگ تأثیری بر فایل‌های تصویر ندارد.", `<div class="admin-form-grid">
        ${field("appearance.accent", "رنگ کهربایی", { type: "color" })}
        ${field("appearance.bootDelay", "تأخیر صفحه بوت (میلی‌ثانیه)", { type: "number", min: 300, step: 100 })}
        ${field("appearance.crt", "افکت اسکن‌لاین و گلیر CRT", { type: "checkbox" })}
        ${field("appearance.sound", "صدای رابط (بعد از اولین کلیک)", { type: "checkbox" })}
      </div><div class="admin-note">برای دیدن نتیجه، تغییرات را ذخیره کنید و سایت را در تب جدید باز کنید.</div>`) +
      card("درباره طراحی", "سایت با HTML، CSS و JavaScript بدون dependency ساخته شده است.", `<div class="admin-note">تصویر اتاق و نمونه‌کارها به صورت محلی در پوشه <code>assets</code> قرار دارند؛ بنابراین سایت بدون سرویس خارجی هم قابل نمایش است.</div>`);
  }

  function renderBackup() {
    const counts = `projects: ${draft.projects.length} · services: ${draft.services.length} · journal: ${draft.journal.length}`;
    return pageHead("بک‌آپ و انتقال", "از محتوا نسخه بگیرید یا آن را به مرورگر دیگری منتقل کنید.") +
      `<div class="admin-backup-grid">
        <section class="admin-card"><h3>خروجی JSON</h3><p>یک نسخه خوانا و قابل import از تمام محتوا.</p><button class="admin-btn" type="button" data-action="export-json">دریافت JSON</button></section>
        <section class="admin-card"><h3>خروجی data.js</h3><p>فایل آماده جایگزینی برای انتشار دائمی سایت.</p><button class="admin-btn admin-btn--primary" type="button" data-action="export-js">دانلود data.js</button></section>
        <section class="admin-card"><h3>ورود JSON</h3><p>فایل JSON قبلی را انتخاب کنید. changes را می‌توانید قبل از ذخیره مرور کنید.</p><button class="admin-btn" type="button" data-action="import-json">انتخاب فایل JSON</button><input class="admin-file-input" id="import-file" type="file" accept=".json,application/json" /></section>
        <section class="admin-card"><h3>بازنشانی</h3><p>حذف تغییرات localStorage و بازگشت به data.js فعلی.</p><button class="admin-btn admin-btn--danger" type="button" data-action="reset">بازنشانی به نسخه اصلی</button></section>
      </div>
      <section class="admin-card"><h3>وضعیت محتوا</h3><p>${escapeHtml(counts)}</p><div class="admin-note"><strong>یادآوری:</strong> ذخیره پنل در همین مرورگر انجام می‌شود. برای اینکه همه بازدیدکنندگان تغییر را ببینند، خروجی <code>data.js</code> را در ریپو جایگزین و منتشر کنید.</div></section>`;
  }

  function renderSection() {
    renderNav();
    const renderers = {
      profile: renderProfile,
      about: renderAbout,
      projects: renderProjects,
      services: renderServices,
      journal: renderJournal,
      contact: renderContact,
      cv: renderCV,
      appearance: renderAppearance,
      backup: renderBackup
    };
    main.innerHTML = (renderers[activeSection] || renderProfile)();
  }

  function syncJsonFields(showErrors = true) {
    let valid = true;
    $$(".admin-json", main).forEach((element) => {
      try {
        const parsed = JSON.parse(element.value);
        setPath(draft, element.dataset.jsonPath, parsed);
        element.style.borderColor = "";
      } catch (error) {
        valid = false;
        element.style.borderColor = "#b86b5b";
        if (showErrors) toast(`JSON بخش ${element.dataset.jsonPath} معتبر نیست: ${error.message}`);
      }
    });
    return valid;
  }

  function saveDraft() {
    if (!syncJsonFields()) return;
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(draft));
      dirty = false;
      setSaveState("در این مرورگر ذخیره شد", "is-saved");
      toast("تغییرات با موفقیت ذخیره شد");
    } catch (error) {
      setSaveState("خطا در ذخیره", "is-dirty");
      toast(`ذخیره نشد: ${error.message}`);
    }
  }

  function downloadFile(name, content, type) {
    const blob = new Blob([content], { type });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url; link.download = name; link.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  function emptyItem(collection) {
    if (collection === "projects") return { slug: "new-project", title: "Project title", year: "2026", category: "Category", client: "Client", role: "Role", description: "Short description", image: "assets/work/bolo.jpg", live: "", body: "Project description" };
    if (collection === "services") return { slug: "new-service", title: "New service", price: "From €0", duration: "4 weeks", description: "Service description", items: ["Feature one", "Feature two"] };
    return { slug: "new-post", title: "New post", date: "Jan 1, 2026", category: "Process", image: "assets/work/bolo.jpg", excerpt: "Post excerpt", body: "Post body" };
  }

  nav.addEventListener("click", (event) => {
    const button = event.target.closest("[data-section]");
    if (!button) return;
    if (!syncJsonFields()) return;
    activeSection = button.dataset.section;
    renderSection();
    window.scrollTo({ top: 0, behavior: "smooth" });
  });

  main.addEventListener("input", (event) => {
    const element = event.target;
    if (element.dataset.path) {
      const value = element.type === "checkbox" ? element.checked : element.value;
      setPath(draft, element.dataset.path, value);
      markDirty();
    } else if (element.dataset.collectionPath) {
      const collection = element.dataset.collectionPath;
      const index = Number(element.dataset.index);
      if (draft[collection]?.[index]) {
        draft[collection][index][element.dataset.field] = element.value;
        markDirty();
      }
    } else if (element.dataset.collectionLines) {
      const collection = element.dataset.collectionLines;
      const index = Number(element.dataset.index);
      if (draft[collection]?.[index]) {
        draft[collection][index][element.dataset.field] = element.value.split("\n").map((line) => line.trim()).filter(Boolean);
        markDirty();
      }
    } else if (element.dataset.linesPath) {
      const separator = element.dataset.separator === "\\n\\n" ? /\n\s*\n/ : /\n/;
      setPath(draft, element.dataset.linesPath, element.value.split(separator).map((line) => line.trim()).filter(Boolean));
      markDirty();
    } else if (element.dataset.jsonPath) {
      markDirty();
    }
  });

  main.addEventListener("click", (event) => {
    const button = event.target.closest("[data-action]");
    if (!button) return;
    const action = button.dataset.action;
    const collection = button.dataset.collection;
    const index = Number(button.dataset.index);
    if (action === "add-item") {
      if (!Array.isArray(draft[collection])) draft[collection] = [];
      draft[collection].push(emptyItem(collection));
      markDirty(); renderSection();
    } else if (action === "delete-item") {
      if (!window.confirm("این مورد حذف شود؟")) return;
      draft[collection].splice(index, 1);
      markDirty(); renderSection();
    } else if (action === "move-item") {
      const destination = index + Number(button.dataset.direction);
      if (destination < 0 || destination >= draft[collection].length) return;
      [draft[collection][index], draft[collection][destination]] = [draft[collection][destination], draft[collection][index]];
      markDirty(); renderSection();
    } else if (action === "export-json") {
      if (!syncJsonFields()) return;
      downloadFile("hnmodeq-site-data.json", JSON.stringify(draft, null, 2), "application/json;charset=utf-8");
      toast("فایل JSON دانلود شد");
    } else if (action === "export-js") {
      if (!syncJsonFields()) return;
      downloadFile("data.js", `window.SITE_DATA_DEFAULTS = ${JSON.stringify(draft, null, 2)};\n`, "text/javascript;charset=utf-8");
      toast("فایل data.js دانلود شد");
    } else if (action === "import-json") {
      $("#import-file")?.click();
    } else if (action === "reset") {
      if (!window.confirm("تغییرات ذخیره‌شده در این مرورگر پاک شود و نسخه اصلی بازگردد؟")) return;
      try { localStorage.removeItem(STORAGE_KEY); } catch (_) { /* optional */ }
      draft = clone(DEFAULTS); dirty = false; activeSection = "profile";
      setSaveState("نسخه اصلی", "is-saved"); renderSection(); toast("به نسخه اصلی بازنشانی شد");
    }
  });

  main.addEventListener("change", (event) => {
    if (event.target.id === "import-file" && event.target.files?.[0]) {
      const file = event.target.files[0];
      const reader = new FileReader();
      reader.onload = () => {
        try {
          const parsed = JSON.parse(String(reader.result));
          if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) throw new Error("root must be an object");
          draft = mergeData(clone(DEFAULTS), parsed);
          activeSection = "profile"; markDirty(); renderSection();
          toast("فایل JSON خوانده شد؛ برای اعمال، ذخیره کنید");
        } catch (error) { toast(`فایل معتبر نیست: ${error.message}`); }
      };
      reader.readAsText(file);
    }
  });

  $("#btn-save").addEventListener("click", saveDraft);
  window.addEventListener("beforeunload", (event) => {
    if (!dirty) return;
    event.preventDefault(); event.returnValue = "";
  });

  if (readSaved()) setSaveState("نسخه ذخیره‌شده", "is-saved");
  renderSection();
})();
