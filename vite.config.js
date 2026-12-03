import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";

export default defineConfig({
  plugins: [react(), tailwindcss()],
  test: {
    // Engine code is plain JS with no DOM, so the default Node environment is enough.
    environment: "node",
    // API tests live in tests/, not api/: Vercel turns every file in api/ into an endpoint.
    include: ["src/**/*.test.js", "scripts/**/*.test.js", "tests/**/*.test.js"],
  },
});
