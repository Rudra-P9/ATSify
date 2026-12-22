import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    exclude: [
      '**/node_modules/**',
      '**/dist/**',
      'tests/e2e/**',
      'tests/security/firestore.rules.test.ts',
      'tests/security/rate-limit.emulator.test.ts',
    ],
  },
});
