import { describe, it, beforeAll, afterAll, beforeEach } from 'vitest';
import {
  initializeTestEnvironment,
  assertFails,
  assertSucceeds,
  type RulesTestEnvironment,
} from '@firebase/rules-unit-testing';
import { doc, getDoc, setDoc, deleteDoc, collection, query, where, limit, getDocs, serverTimestamp } from 'firebase/firestore';
import fs from 'fs';
import path from 'path';

let testEnv: RulesTestEnvironment;

beforeAll(async () => {
  testEnv = await initializeTestEnvironment({
    projectId: 'gen-lang-client-0350636404',
    firestore: {
      rules: fs.readFileSync(path.resolve(__dirname, '../../firestore.rules'), 'utf8'),
      host: '127.0.0.1',
      port: 8080,
    },
  });
});

afterAll(async () => {
  await testEnv?.cleanup();
});

beforeEach(async () => {
  await testEnv?.clearFirestore();
});

describe('Firestore Security Rules', () => {
  it('denies anonymous reads and writes to /users and /scans', async () => {
    const anonDb = testEnv.unauthenticatedContext().firestore();
    await assertFails(getDoc(doc(anonDb, 'users/userA')));
    await assertFails(getDoc(doc(anonDb, 'scans/scan1')));
    await assertFails(setDoc(doc(anonDb, 'scans/scan1'), { userId: 'userA', resumeText: 'hi' }));
  });

  it('denies unverified email users', async () => {
    const unverifiedDb = testEnv
      .authenticatedContext('userA', { email: 'a@example.com', email_verified: false })
      .firestore();
    await assertFails(getDoc(doc(unverifiedDb, 'users/userA')));
    await assertFails(
      setDoc(doc(unverifiedDb, 'users/userA'), {
        uid: 'userA',
        email: 'a@example.com',
      })
    );
  });

  it('allows User A to read/write/delete own profile, denies User B', async () => {
    const userADb = testEnv
      .authenticatedContext('userA', { email: 'a@example.com', email_verified: true })
      .firestore();
    const userBDb = testEnv
      .authenticatedContext('userB', { email: 'b@example.com', email_verified: true })
      .firestore();

    await assertSucceeds(
      setDoc(doc(userADb, 'users/userA'), {
        uid: 'userA',
        email: 'a@example.com',
        displayName: 'User A',
      })
    );
    await assertSucceeds(getDoc(doc(userADb, 'users/userA')));
    await assertFails(getDoc(doc(userBDb, 'users/userA')));
    await assertFails(deleteDoc(doc(userBDb, 'users/userA')));
    await assertSucceeds(deleteDoc(doc(userADb, 'users/userA')));
  });

  it('enforces owner-only /scans access, size caps, and bounded queries', async () => {
    const userADb = testEnv
      .authenticatedContext('userA', { email: 'a@example.com', email_verified: true })
      .firestore();
    const userBDb = testEnv
      .authenticatedContext('userB', { email: 'b@example.com', email_verified: true })
      .firestore();

    await assertSucceeds(
      setDoc(doc(userADb, 'scans/scan1'), {
        userId: 'userA',
        resumeText: 'Software Engineer',
        jobDescription: 'React',
        results: [],
        metadata: {},
        createdAt: serverTimestamp(),
      })
    );

    // User B cannot read, delete, or create scans owned by User A
    await assertFails(getDoc(doc(userBDb, 'scans/scan1')));
    await assertFails(deleteDoc(doc(userBDb, 'scans/scan1')));
    await assertFails(
      setDoc(doc(userBDb, 'scans/scan2'), {
        userId: 'userA',
        resumeText: 'Spoofed',
        results: [],
        metadata: {},
        createdAt: serverTimestamp(),
      })
    );

    // Oversized resumeText (>55,000 chars) is rejected
    await assertFails(
      setDoc(doc(userADb, 'scans/scan_big'), {
        userId: 'userA',
        resumeText: 'x'.repeat(60_000),
        results: [],
        metadata: {},
        createdAt: serverTimestamp(),
      })
    );

    // Bounded query (limit <= 50) succeeds; unbounded fails
    await assertSucceeds(
      getDocs(query(collection(userADb, 'scans'), where('userId', '==', 'userA'), limit(50)))
    );
    await assertFails(
      getDocs(query(collection(userADb, 'scans'), where('userId', '==', 'userA')))
    );
  });

  it('denies access to _rate_limits and unknown collections', async () => {
    const userADb = testEnv
      .authenticatedContext('userA', { email: 'a@example.com', email_verified: true })
      .firestore();
    await assertFails(getDoc(doc(userADb, '_rate_limits/user_userA')));
    await assertFails(setDoc(doc(userADb, '_rate_limits/user_userA'), { dayCount: 0 }));
    await assertFails(getDoc(doc(userADb, 'admin/config')));
  });
});
