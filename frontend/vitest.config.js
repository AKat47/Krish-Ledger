import { defineConfig } from 'vitest/config';
import react from '@vitejs/plugin-react';

// Pin the timezone so date bucketing (monthKey etc.) is deterministic.
// Asia/Kolkata matches the app's users (en-IN formatting, Tamil seasons).
process.env.TZ = 'Asia/Kolkata';

export default defineConfig({
  plugins: [react()],
  test: {
    environment: 'jsdom',
    setupFiles: ['./src/test/setup.js'],
    restoreMocks: true,
  },
});
