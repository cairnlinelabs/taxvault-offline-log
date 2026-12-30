# TaxVault: Receipt & Mile Log

A **100% offline-first, privacy-first** tax deduction receipt tracker and IRS/HMRC/ATO/CRA mileage log built with vanilla HTML/CSS/JS and wrapped with **Capacitor 7** for **Android API 34+** (`compileSdk 35`, `targetSdk 35`, `minSdk 23`).

- **Package ID:** `com.taxvault.offlinelog`
- **No backend, no user login, no cloud database, no background GPS tracking, no subscriptions.**
- **Zero outbound network requests** (`INTERNET` and legacy `WRITE_EXTERNAL_STORAGE` permissions are intentionally omitted from `AndroidManifest.xml`).
- **On-device persistence:**
  - **IndexedDB** (`taxvault_media_db`) stores compressed receipt images (`max 1200px width`, `JPEG 0.75`) plus optional high-contrast B&W thermal-receipt enhanced copies.
  - **Capacitor Preferences** (with `localStorage` fallback) stores settings, tax year, mileage rate, currency, Pro unlock state, receipt metadata, and mileage trip logs.

---

## Features

1. **Dashboard (Tax Summary)**
   - Combined Write-Off Total, Total Receipts, and Total Mileage Deduction for the selected tax year.
   - Tax Year filter pills (`2025`, `2026`, `2027`).
   - Category breakdown bars (`Fuel`, `Meals`, `Supplies`, `Equipment`, `Software`, `Travel`, `Home Office`, `Other`).
   - Two large quick-action buttons: **+ Snap Receipt** and **+ Log Trip**.
   - Free tier usage bar (`25 receipts + 25 trips`) and optional **Load Demo** button for instant preview.

2. **Receipts (Snap & Manage)**
   - Search bar (vendor, notes, category, or `#R-001` Ref ID) + category filter chips.
   - Camera capture / Gallery upload via `@capacitor/camera` (with HTML file-input browser fallbacks).
   - Client-side Canvas compression (max `1200px` width, JPEG quality `0.75`).
   - **Auto-Enhance B&W toggle** (percentile contrast stretch + high-contrast luminance grayscale) for faded thermal paper receipts.
   - Full receipt detail modal to inspect full-size photo, edit fields, or delete.

3. **Mileage (Trip Log)**
   - Entry mode toggle: **Quick Distance Mode** or **Odometer Mode** (Start/End odometer auto-calculates distance).
   - **Round Trip toggle** (`×2` distance) with live deduction preview.
   - Configurable country presets:
     - **US IRS:** `$0.70 / mi` (USD)
     - **UK HMRC:** `£0.45 / mi` (GBP)
     - **Australia ATO:** `A$0.88 / km` (AUD)
     - **Canada CRA:** `C$0.72 / km` (CAD)
   - Editable rate field with compliance reminder: *"Verify current year official rate before filing."*

4. **Export & Settings (Accountant Bundle)**
   - **100% offline PDF bundling** (`jsPDF` + `jspdf-autotable` vendored locally in `www/vendor/` — zero CDN calls!).
   - **Export Receipts CSV:** `Ref ID, Date, Vendor, Category, Payment Method, Amount, Notes`
   - **Export Mileage CSV:** `Ref ID, Date, Purpose, From, To, Distance, Unit, Rate, Deduction`
   - **Export Accountant PDF Bundle:**
     - Page 1: Tax Deduction Summary Sheet (totals by category + mileage deduction).
     - Next pages: Itemized Mileage Log table.
     - Following pages: Itemized Receipt Log table + embedded receipt images labeled `#R-001`, `#R-002`, etc.
   - **Full JSON Backup / Restore:** Transfers logs, settings, and IndexedDB receipt photos across devices.
   - **Free vs. Pro Unlock (client-side stub):** Free tier allows 25 receipts + 25 trips and watermarked preview exports. Pro (`$6.99` one-time stub, ready to wire to Google Play Billing SKU `taxvault_pro_lifetime`) unlocks unlimited entries and clean watermark-free exports.

---

## Project Structure

```text
taxvault/
├── package.json
├── capacitor.config.json
├── scripts/
│   └── copy-vendor.js        # Copies jsPDF & jspdf-autotable into www/vendor/
├── www/
│   ├── index.html            # Mobile-first 4-tab shell & bottom-sheet modals
│   ├── manifest.json         # PWA manifest
│   ├── assets/icon.svg       # App icon
│   ├── css/styles.css        # Minimalist fintech design system (Slate / Emerald)
│   ├── vendor/               # Offline-bundled jsPDF + autotable UMD files
│   └── js/
│       ├── config.js         # Country presets, categories, limits
│       ├── plugins.js        # Capacitor plugin bridge + web fallbacks
│       ├── storage.js        # Capacitor Preferences + localStorage layer
│       ├── db.js             # IndexedDB store for receipt photos
│       ├── image-utils.js    # Canvas compressor & B&W thermal enhancer
│       ├── export.js         # CSV, multi-page PDF bundle, JSON backup/restore
│       ├── ui.js             # Formatters, XSS escaping, toasts, modals
│       └── app.js            # Main state manager & UI controller
└── android/                  # Pre-configured Capacitor Android project (API 35)
```

---

## Configured Capacitor Plugins

| Plugin | Purpose | Browser Fallback |
| --- | --- | --- |
| `@capacitor/camera` | Capture or pick receipt photos | `<input type="file" capture="environment">` / gallery picker |
| `@capacitor/filesystem` | Save exported CSV, PDF & JSON locally (`CACHE` / `DOCUMENTS`) | Blob `<a download>` |
| `@capacitor/share` | Share exported files via Email, Drive, WhatsApp | Local browser download |
| `@capacitor/preferences` | Persist settings, logs & Pro unlock state | `localStorage` |

---

## Step-by-Step Build Command Checklist

### Prerequisites
- Node.js 18+ (tested with Node 22)
- JDK 21 (required by Capacitor 7 / Android Gradle Plugin)
- Android Studio with **Android SDK Platform 34 or 35** installed

### Build Steps

1. **Install dependencies** (automatically copies `jspdf` & `jspdf-autotable` into `www/vendor/` via `postinstall`):
   ```bash
   npm install
   ```

2. **Preview in a local browser (optional):**
   ```bash
   npm run dev
   ```
   Open `http://localhost:4173` in Chrome DevTools mobile view to test all 4 tabs, IndexedDB persistence, image enhancement, and PDF/CSV exports.

3. **Initialize Capacitor (already done in this repo — run only if recreating from scratch):**
   ```bash
   npx cap init "TaxVault: Receipt & Mile Log" com.taxvault.offlinelog --web-dir www
   ```

4. **Add the Android platform (already added in `android/` — run only if recreating):**
   ```bash
   npx cap add android
   ```

5. **Sync web assets and Capacitor plugins into Android:**
   ```bash
   npx cap sync android
   ```

6. **Open in Android Studio to build a signed APK or AAB:**
   ```bash
   npx cap open android
   ```
   Inside Android Studio:
   - Wait for Gradle sync to finish.
   - To test on a phone/emulator: click **Run ▶**.
   - To build a release bundle for Google Play: **Build → Generate Signed Bundle / APK… → Android App Bundle (AAB)** using your upload keystore.

7. **Command-line debug APK build (optional, without opening Android Studio):**
   ```bash
   cd android && ./gradlew assembleDebug
   ```
   Output APK: `android/app/build/outputs/apk/debug/app-debug.apk`.

---

## Android API 34+ & Play Store Notes

- `compileSdkVersion = 35` and `targetSdkVersion = 35` in `android/variables.gradle` (meets and exceeds Android API 34+ requirements).
- `android.permission.CAMERA` is declared with `<uses-feature android:name="android.hardware.camera" android:required="false" />`.
- No legacy `WRITE_EXTERNAL_STORAGE` permission is used; exports write to app-scoped `CACHE` / `DOCUMENTS` directories and share securely via Android `FileProvider` (`res/xml/file_paths.xml`).
- **Google Play Billing wiring:** Replace `activateProStub()` in `www/js/app.js` with your Play Billing plugin purchase flow for one-time non-consumable SKU `taxvault_pro_lifetime`.

## License

MIT
