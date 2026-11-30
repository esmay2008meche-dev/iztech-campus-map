import { defineConfig } from 'vite';
import { fileURLToPath } from 'node:url';
import { apiFromEnv } from './server/api.mjs';

const root = fileURLToPath(new URL('.', import.meta.url));

// Runs the shared data API inside "npm run dev" and "npm run preview"
const campusApi = {
  name: 'campus-api',
  configureServer(server) { server.middlewares.use(apiFromEnv(root)); },
  configurePreviewServer(server) { server.middlewares.use(apiFromEnv(root)); }
};

export default defineConfig({
  plugins: [campusApi],
  server: { watch: { ignored: ['**/data/**'] } }
});
