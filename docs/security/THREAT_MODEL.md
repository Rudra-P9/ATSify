# ATSify Security Threat Model

**Baseline Commit SHA:** `c7f52b6fe9d8d61e3e7dec23c5ebdab87ebf0e91`  
**Audit Target:** OWASP ASVS Level 2, OWASP Top 10, OWASP API Security Top 10, OWASP LLM Top 10, WCAG 2.2 AA  
**Repository Visibility:** Public (`https://github.com/Rudra-P9/ATSify`)  
**Production URL:** `https://atsify-scanner.vercel.app/`

---

## 1. System Architecture & Trust Boundaries

| Trust Boundary | Description | Untrusted / External Inputs |
|---|---|---|
| **Anonymous Visitor -> Browser** | Public landing page, static assets, client-side bundle | URL params, browser storage, uploaded files |
| **Authenticated User -> Browser** | Google OAuth via Firebase Auth; scan history UI | Resume files (PDF/DOCX), pasted resume text, job descriptions |
| **Browser -> Vercel/Express `/api/analyze`** | Serverless/Express API endpoint for Gemini AI analysis | HTTP headers, JSON body, Firebase ID token |
| **Backend -> Google Gemini API** | Paid LLM inference (`gemini-3-flash-preview`) | Prompt-wrapped resume text & job description |
| **Browser -> Firebase Auth & Firestore** | Direct client SDK access to `/users/{uid}` and `/scans/{scanId}` | Firestore queries, document writes, Auth tokens |
| **CI/CD (GitHub Actions) -> Hosting (Vercel / GH Pages)** | Build & deployment pipelines | Secrets, third-party actions, npm dependencies |

---

## 2. Threat Matrix

| ID | Threat Category | Affected Asset | Existing Protection | Missing Protection | Severity | Likelihood | Impact | Proposed Remediation |
|---|---|---|---|---|---|---|---|---|
| **TM-01** | Credential Exposure | `GEMINI_API_KEY` | `.env*` in `.gitignore` | `vite.config.ts` injects `process.env.GEMINI_API_KEY` into client bundle; `src/lib/gemini.ts` initializes `GoogleGenAI` in browser; `.github/workflows/deploy.yml` passes key to frontend build | **Critical** | High | High (API key theft, denial of wallet) | Remove `define` from `vite.config.ts`, remove browser `GoogleGenAI` from `src/lib/gemini.ts`, remove key from `deploy.yml`, add canary build test |
| **TM-02** | Broken Authentication / Unauthenticated Paid API | `api/analyze.ts` | None (anyone can POST) | Firebase ID token verification (`firebase-admin`) | **Critical** | High | High (unauthenticated Gemini usage, denial of wallet) | Require valid Firebase ID token with verified email on `/api/analyze` |
| **TM-03** | Denial of Wallet / DDoS | `api/analyze.ts`, Gemini API | None | Rate limiting, concurrency limits, daily/monthly spending cutoffs, request size limits | **Critical** | High | High (unbounded AI billing) | Implement atomic Firestore-backed rate limiting, per-user/global quotas, spending cutoffs, 256 KB body limit, timeouts |
| **TM-04** | Cross-Account Data Leakage | `src/App.tsx` | `onAuthStateChanged` listener | Clearing previous user's `history`, `analysis`, `selectedScan`, and cancelling in-flight requests on account switch/sign-out | **High** | Medium | High (User B sees User A's resume/scans) | Clear all user state immediately on auth change; use request generation IDs to discard stale responses |
| **TM-05** | Firestore Abuse / Missing Field Limits | `firestore.rules` | Owner-only `get`/`list`/`create`/`delete` | Field allowlists, size limits on `resumeText`/`results`/`metadata`, `isValidId`, `update`/`delete` protections, bounded queries | **High** | Medium | Medium (oversized docs, DoS, cost) | Harden `firestore.rules` with strict field allowlists, size caps, and immutable ownership; add emulator tests |
| **TM-06** | Prompt Injection & Unvalidated AI Output | `api/analyze.ts`, `src/lib/gemini/prompts.ts` | `responseSchema` in Gemini config | Delimiter isolation, strict Zod output validation, score/array/string bounds, sanitized error responses | **High** | High | Medium (corrupted UI, XSS risk, unexpected output) | Isolate untrusted resume/JD text, validate AI output with Zod, clamp scores 0–100, strip raw provider errors |
| **TM-07** | Malicious Document Parsing (PDF/DOCX) | `src/lib/parser/pdf.ts`, `docx.ts` | Browser `accept` attribute | File-size limits (5 MB), magic-byte validation, max PDF pages, max extracted text (50k chars), parser timeout, ZIP/decompression bomb protection | **Medium** | Medium | Medium (browser DoS, crash) | Enforce magic-byte checks, size/page/char caps, and timeouts in parsers |
| **TM-08** | Missing Security Headers & XSS | `server.ts`, `vercel.json` | Vite COOP header in dev | Production `vercel.json` & Express security headers (CSP, HSTS, X-Content-Type-Options, Referrer-Policy, Permissions-Policy, Cache-Control) | **Medium** | Medium | Medium (clickjacking, MIME sniffing, XSS) | Add `vercel.json` and Express middleware with tuned security headers |
| **TM-09** | Privacy Misrepresentation | `StaticPage.tsx`, `ScannerSection.tsx` | Privacy policy page exists | Claims "100% private / local" while sending text to Gemini & storing in Firestore; no account-data deletion | **Medium** | High | Medium (compliance/trust) | Update privacy disclosures accurately; add PII minimization option & account-data deletion |
| **TM-10** | Accessibility (WCAG 2.2 AA) | UI Components | Basic semantic HTML | Keyboard-accessible upload, ARIA labels on icon buttons, focus management, `prefers-reduced-motion` | **Medium** | High | Medium (exclusion of assistive tech users) | Audit and fix keyboard nav, ARIA labels, focus rings, reduced motion; add `axe-core` tests |
| **TM-11** | Dependency & Supply Chain | `package.json`, `.github/workflows/` | `package-lock.json` | 23 `npm audit` vulnerabilities (3 critical, 12 high); unpinned GitHub Actions | **High** | Medium | High (known CVEs, supply chain) | Audit and upgrade vulnerable packages safely; pin GitHub Actions to commit SHAs |

---

## 3. Baseline Application Behavior

- `npm run lint` (`tsc --noEmit`): **PASS** (0 errors)
- `npm test` (`vitest run`): **FAIL** (`ReferenceError: DOMMatrix is not defined` when importing `pdfjs-dist` in Node)
- `npm audit`: **23 vulnerabilities** (2 low, 6 moderate, 12 high, 3 critical)
