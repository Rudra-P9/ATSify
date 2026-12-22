import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    include: [
      'tests/security/firestore.rules.test.ts',
      'tests/security/rate-limit.emulator.test.ts',
    ],
  },
});
