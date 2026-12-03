import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';

export default defineConfig({
  plugins: [react(), tailwindcss()],
  test: {
    // Engine code is plain JS with no DOM, so the default Node environment is enough.
    environment: 'node',
    include: ['src/**/*.test.js', 'scripts/**/*.test.js'],
  },
});
