import { defineConfig } from 'vitest/config';

// Only the pure-TypeScript core is unit tested here; screens need a phone.
export default defineConfig({ test: { include: ['src/core/**/*.test.ts'] } });
