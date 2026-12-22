# ATSify Incident Response Runbook

## 1. Exposed `GEMINI_API_KEY`
1. **Revoke & Rotate**: Immediately revoke the exposed key in Google AI Studio / Google Cloud Console and generate a new key.
2. **Update Vercel**: Set the new `GEMINI_API_KEY` in Vercel Project Settings -> Environment Variables (Server-side only, never `VITE_*`).
3. **Redeploy**: Trigger a new Vercel production deployment.

## 2. Emergency AI Shutdown (Denial of Wallet)
1. Set `AI_EMERGENCY_DISABLE=true` in Vercel Environment Variables and redeploy (or toggle via Vercel CLI).
2. `/api/analyze` will immediately return `503` and the frontend will gracefully fall back to the deterministic local scoring engine.

## 3. Exposed Firebase Admin Credentials
1. Revoke the compromised service account key in Google Cloud Console -> IAM & Admin -> Service Accounts.
2. Generate a new key and update `FIREBASE_SERVICE_ACCOUNT_JSON` in Vercel.
3. Audit Firestore `_rate_limits`, `users`, and `scans` collections for anomalous activity.

## 4. Suspected Unauthorized Account / Data Access
1. Revoke refresh tokens for affected users via Firebase Admin SDK (`revokeRefreshTokens(uid)`).
2. Review Vercel function logs (structured JSON logs by `requestId` and `uid` prefix).
3. Preserve logs and notify affected users if personal resume data was exposed.
