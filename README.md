# حافظه خودرو - نسخه اصلاح‌شده برای GitHub Pages

## مشکل حل‌شده
این نسخه برای اجرای درست از روی `Add to Home Screen` در GitHub Pages اصلاح شده است.

اصلاحات اصلی:
- `manifest.json` با `start_url: "./index.html"`
- `scope: "./"`
- مسیرهای `sw.js` به‌صورت relative
- پاک‌سازی cache قدیمی service worker

## آپلود روی GitHub Pages
محتوای همین پوشه را داخل repository خود آپلود کنید.

اگر سایت شما روی مسیر زیر است:
- `https://username.github.io/repo-name/`

این نسخه باید درست باز شود.

## بعد از آپلود
1. صبر کنید تا GitHub Pages deploy شود.
2. آیکون قدیمی برنامه را از Home Screen حذف کنید.
3. در Safari کش سایت را پاک کنید.
4. سایت را دوباره باز کنید.
5. دوباره `Add to Home Screen` بزنید.

## اجرای محلی
```bash
python3 -m http.server 8080
```

سپس:
```text
http://localhost:8080
```
