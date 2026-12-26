# Hossein Modeq — Portfolio

یک پورتفولیوی استاتیک فارسی/انگلیسی با طراحی retro PC inspired by the **Nostalgia Computer** Framer template. سایت با HTML، CSS و JavaScript خالص ساخته شده و نیازی به build یا dependency ندارد.

## اجرا

```bash
python3 -m http.server 8080 --bind 0.0.0.0
```

سپس `http://localhost:8080` را باز کنید. برای انتشار نیز می‌توان همین پوشه را روی Vercel، GitHub Pages یا هر هاست استاتیک دیگری قرار داد.

## پنل مدیریت

آدرس `/admin.html` را باز کنید. پنل امکان ویرایش موارد زیر را می‌دهد:

- اطلاعات شخصی، معرفی، تماس و متن دسکتاپ
- درباره من، فرآیند پروژه، timeline، مشتریان و FAQ
- نمونه‌کارها و صفحه جزئیات هر پروژه
- سرویس‌ها، مجله و رزومه
- رنگ و افکت‌های CRT
- خروجی JSON، خروجی `data.js`، ورود JSON و بازنشانی

**نکته مهم:** در نسخه استاتیک، «ذخیره» در `localStorage` همین مرورگر انجام می‌شود. برای اینکه تغییر برای همه بازدیدکنندگان دائمی شود، از بخش بک‌آپ خروجی `data.js` بگیرید و فایل را با نسخه موجود در ریپو جایگزین کنید. هیچ رمز عبور یا کلید خصوصی در این پروژه ذخیره نشده است.

## ساختار

```text
index.html       پوسته دسکتاپ و پنجره‌های retro PC
styles.css       طراحی CRT، پنجره‌ها و responsive layout
app.js           روتر hash، پنجره‌ها، drag، contact و CV
data.js          منبع اصلی محتوای عمومی سایت
admin.html       پوسته پنل مدیریت
admin.css        طراحی پنل
admin.js         ویرایشگر، localStorage و backup
assets/          تصویر اتاق، نمونه‌کارها، پروفایل و فونت‌های محلی
```

مسیرهای سایت با hash کار می‌کنند؛ مثلاً `#/work`، `#/about`، `#/journal/put-your-brief-on-one-page` و `#/contact`.

## Framer read-only export

منبع تأییدشده برای export این پروژه است:

```text
https://framer.com/projects/Nostalgia-Computer-copy--UWQe2r8MlthvfAMEx3lc-iFpWo
```

`api/framer.js` یک connection server-side فقط‌خواندنی است و `FRAMER_API` را از محیط Vercel می‌خواند. endpointهای `info`، `meta`، `page`، `code`، `collections` و `export` فقط GET را می‌پذیرند. هیچ متد Framer write، `publish` یا `deploy` در exporter استفاده نشده است.

برای ساخت یک export محلی در محیطی که به Framer و Framer CDN دسترسی دارد:

```bash
npm install
FRAMER_API='your-api-key' node scripts/export-framer.mjs --out framer-export
```

برای دریافت ساختار و manifest بدون دانلود binary assets:

```bash
FRAMER_API='your-api-key' node scripts/export-framer.mjs --manifest-only --out framer-export
```

خروجی شامل `project.json`، `pages.json`، `components.json`، `layouts.json`، `settings.json`، `collections.json`، `code-files.json`، نودهای `nodes/`، code fileهای `code/` و `assets/manifest` در `manifest.json` است. هر asset دانلودشده با SHA-256 و URL اصلی ثبت می‌شود. خطاها و assetهای ناموفق در manifest باقی می‌مانند و `complete` برابر `false` می‌شود؛ export ناقص به‌عنوان کامل علامت‌گذاری نمی‌شود.

این export یک representation ساخت‌یافته از source، CMS، code و asset references است، نه یک فایل editor-project اختصاصی Framer. برای بازسازی editor file باید از export رسمی Framer یا فرمت پروژه استفاده شود. URL پیش‌فرض production فقط `https://hossein-modeq-cv.vercel.app/` است؛ هیچ کار DNS یا دامین شخصی/پول‌ی در این فرآیند انجام نمی‌شود.
