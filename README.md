# Resume - BuiltToWin
use live site https://mayankrealsahai.github.io/Resume---BuiltToWin/. (install pwa from here too)
> **Why Build when you can chill pill**

A 100% client-side, offline-ready **Progressive Web App (PWA)** for building ATS-safe, high-performing resumes—with zero logins, zero servers, and zero tracking.

## Features

- **Privacy-First & Browser-Only Storage:** Your resume data never leaves your device. Enforced with a strict Content Security Policy (`connect-src 'none'`).
- **ATS-Safe Single-Column Layout:** Fixed reverse-chronological structure optimized for Applicant Tracking Systems (auto-promotes Projects above Education if Experience is empty).
- **Multi-Title / Promotion Support:** Add multiple roles and date ranges under the same company.
- **Direct PDF & Word Downloads (+ JSON Backup):**
  - **Download PDF (+ JSON):** Real selectable text PDF (never a screenshot) with clickable links, A4/Letter support, and embedded resume data.
  - **Download Word (+ JSON):** Clean `.docx` matching the PDF layout with clickable hyperlinks and embedded resume data.
- **Upload Existing Resume (JSON / PDF / DOCX):**
  - **JSON Resume Compatible:** Re-upload any exported `.resume.json` (or standard [JSON Resume](https://jsonresume.org) file) to restore every field losslessly.
  - **Lossless PDF/DOCX Round-Trip:** PDFs and DOCX files created by `resumesBuiltToWin` restore 100% accurately.
  - **Heuristic Import + Review Screen:** Upload external PDF or DOCX resumes to auto-fill fields with a mandatory review modal before applying.
- **Rule-Based ATS Checker (No AI, No Mock Scores):** Transparent point deductions for missing required fields, weak bullet openers, missing metrics, date issues, >1 page warnings, plus a real PDF parse-back verification test.
- **Local Job Description Matcher:** Paste a job description to see matched and missing keywords ranked by Required vs. Preferred, powered by a bundled skills dictionary.
- **Workspace Essentials:** Live Split / Full Preview toggle, ATS Plain Text View, Project Rename, New / Clear All, Undo/Redo (`Ctrl/Cmd+Z`), Autosave, and Multi-Tab overwrite protection.
- **Installable Offline PWA:** Works without an internet connection and prompts automatically when a new version is deployed.

## Run Locally

Because the app uses ES modules and a Service Worker, serve it over HTTP rather than opening `index.html` via `file://`:

```bash
npx serve .
```

Then open the local URL printed in your terminal.

## Deploy on GitHub Pages

1. Push this repository to GitHub.
2. Go to **Settings → Pages**.
3. Under **Build and deployment**, choose **Deploy from a branch**, select `main` and `/ (root)`, and save.
4. Your PWA will be live at `https://mayankREALsahai.github.io/<repo-name>/`.

---

Made by **Mayank Sahai** · GitHub: [@mayankREALsahai](https://github.com/mayankREALsahai) · © 2026 resumesBuiltToWin™
