import { initializeApp, getApps, cert, type App } from 'firebase-admin/app';
import { getAuth, type DecodedIdToken } from 'firebase-admin/auth';
import { getFirestore, type Firestore } from 'firebase-admin/firestore';

const EXPECTED_PROJECT_ID = process.env.FIREBASE_PROJECT_ID || 'gen-lang-client-0350636404';
const FIRESTORE_DATABASE_ID =
  process.env.FIREBASE_DATABASE_ID || 'ai-studio-f89b6aa0-e278-4d29-a20c-8dcc12210eb0';

let adminApp: App | null = null;

function getAdminApp(): App | null {
  if (adminApp) return adminApp;
  const existing = getApps();
  if (existing.length > 0) {
    adminApp = existing[0];
    return adminApp;
  }

  const serviceAccountJson = process.env.FIREBASE_SERVICE_ACCOUNT_JSON;
  if (serviceAccountJson) {
    try {
      const parsed = JSON.parse(serviceAccountJson);
      adminApp = initializeApp({
        credential: cert(parsed),
        projectId: EXPECTED_PROJECT_ID,
      });
      return adminApp;
    } catch {
      return null;
    }
  }

  // Fallback to Application Default Credentials (e.g., GCP / Firebase Emulator)
  if (
    process.env.GOOGLE_APPLICATION_CREDENTIALS ||
    process.env.FIREBASE_AUTH_EMULATOR_HOST ||
    process.env.FIRESTORE_EMULATOR_HOST
  ) {
    adminApp = initializeApp({ projectId: EXPECTED_PROJECT_ID });
    return adminApp;
  }

  return null;
}

export function getAdminFirestore(): Firestore | null {
  const app = getAdminApp();
  if (!app) return null;
  return getFirestore(app, FIRESTORE_DATABASE_ID);
}

export interface AuthResult {
  ok: true;
  uid: string;
  token: DecodedIdToken;
}

export interface AuthError {
  ok: false;
  status: 401 | 403 | 503;
  error: string;
}

export async function verifyFirebaseRequest(
  authHeader: string | undefined
): Promise<AuthResult | AuthError> {
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    return { ok: false, status: 401, error: 'Authentication required' };
  }

  const idToken = authHeader.slice(7).trim();
  if (!idToken || idToken.length > 4096) {
    return { ok: false, status: 401, error: 'Invalid authentication token' };
  }

  const app = getAdminApp();
  if (!app) {
    return { ok: false, status: 503, error: 'Authentication service unavailable' };
  }

  try {
    const decoded = await getAuth(app).verifyIdToken(idToken, true);
    if (!decoded.email_verified) {
      return { ok: false, status: 403, error: 'Verified email required' };
    }
    if (decoded.aud !== EXPECTED_PROJECT_ID) {
      return { ok: false, status: 401, error: 'Invalid token audience' };
    }
    return { ok: true, uid: decoded.uid, token: decoded };
  } catch {
    return { ok: false, status: 401, error: 'Invalid or expired authentication token' };
  }
}
