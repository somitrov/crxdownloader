# crxdownloader
⚡ Zero-server Chrome Extension (.crx) downloader and .zip unpacker built with Next.js. Converts CRX2/CRX3 files into clean ZIP archives 100% locally in your browser with zero backend cost.

# 🧩 CRX2ZIP — Zero-Server Chrome Extension Extractor

A fast, privacy-first web utility that downloads Chrome Web Store extensions and unpacks `.crx` packages into clean, inspectable `.zip` archives **100% locally in your browser**—with zero backend servers or file uploads.

---

## ✨ Key Features

- 🔗 **Smart Store URL Parser:** Paste any Chrome Web Store URL or 32-character Extension ID to generate the official `.crx` download link instantly.
- ⚡ **In-Browser CRX2 & CRX3 Slicing:** Strips the digital signature header right inside browser memory (`ArrayBuffer`) and outputs a clean `.zip` file in milliseconds.
- 🔒 **100% Client-Side & Private:** Your files never leave your computer. Zero server processing, zero tracking, and zero storage limits.
- 📦 **Instant Archive Inspection:** View unpacked extension contents and `manifest.json` details right after conversion.
- 🚀 **Static Edge Ready:** Built as a pure static Next.js export (`output: 'export'`) for unlimited, zero-cost hosting on Cloudflare Pages.

---

## 🛠️ Tech Stack

- **Framework:** Next.js (App Router — Static Export)
- **Language:** TypeScript
- **Styling:** Tailwind CSS
- **Icons:** Lucide React
- **Hosting:** Cloudflare Pages

