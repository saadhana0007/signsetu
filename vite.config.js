import { defineConfig, loadEnv } from 'vite';
import basicSsl from '@vitejs/plugin-basic-ssl';
import { VitePWA } from 'vite-plugin-pwa';
import { execSync } from 'node:child_process';

/** "<commit> · <build time IST>", e.g. "8b44758 · 20 Dec 09:20". */
function appVersion() {
  let commit = (process.env.VERCEL_GIT_COMMIT_SHA || '').slice(0, 7);
  if (!commit) {
    try {
      commit = execSync('git rev-parse --short HEAD', { stdio: ['ignore', 'pipe', 'ignore'] }).toString().trim();
    } catch {
      commit = 'dev';
    }
  }
  const time = new Date().toLocaleString('en-IN', { timeZone: 'Asia/Kolkata', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', hour12: false });
  return `${commit} · ${time}`;
}
import { devApi } from './scripts/dev-api.js';

// Offline support (PWA). After the first visit, the app, the sign model, the
// MediaPipe hand model and its WASM runtime are all cached on the phone, so the
// app opens and recognises signs in airplane mode. /api is never cached:
// with no network the app uses the offline phrase table instead.
const pwa = VitePWA({
  registerType: 'autoUpdate',
  injectRegister: 'auto',
  includeAssets: ['favicon.svg'],
  manifest: {
    name: 'SignSetu: ISL → தமிழ் / English',
    short_name: 'SignSetu',
    description: 'Indian Sign Language to spoken Tamil and English, in the browser.',
    lang: 'ta',
    start_url: '/',
    display: 'standalone',
    orientation: 'portrait',
    background_color: '#0f1720',
    theme_color: '#0f1720',
    icons: [{ src: '/favicon.svg', sizes: 'any', type: 'image/svg+xml', purpose: 'any' }],
  },
  workbox: {
    globPatterns: ['**/*.{js,css,html,svg,json,bin,wasm,task}'],
    maximumFileSizeToCacheInBytes: 20 * 1024 * 1024, // the MediaPipe WASM is ~13 MB
    navigateFallback: '/index.html',
    navigateFallbackDenylist: [/^\/api\//, /^\/scripts\//],
    cleanupOutdatedCaches: true,
  },
});

export default defineConfig(({ mode }) => {
  // Make .env.local values visible to the dev /api handlers (server side only).
  // Nothing here is exposed to the browser: only VITE_* vars ever reach client code.
  // loadEnv lets existing process.env values win, so reset to the original
  // environment first; otherwise edits to .env are ignored after a restart.
  globalThis.__signsetuBaseEnv ??= { ...process.env };
  for (const key of Object.keys(process.env)) {
    if (!(key in globalThis.__signsetuBaseEnv)) delete process.env[key];
  }
  Object.assign(process.env, loadEnv(mode, process.cwd(), ''));

  // Phones need HTTPS for the camera. `npm run dev:http` (mode "http") is for
  // laptop-only testing on localhost, which browsers already treat as secure.
  const ssl = mode !== 'http';

  return {
    plugins: [ssl && basicSsl(), devApi(), pwa].filter(Boolean),
    // Shown at the bottom of the page, so we can tell which version a phone is running.
    define: { __APP_VERSION__: JSON.stringify(appVersion()) },
    server: ssl ? { host: true } : { host: 'localhost', port: 5180 },
    preview: ssl ? { host: true } : { host: 'localhost', port: 5181 },
    test: {
      environment: 'node',
      include: ['tests/**/*.test.js'],
      // tfjs-core's deep ESM files are bundler-style; let Vite transform them in tests.
      server: { deps: { inline: [/@tensorflow\/tfjs-core/] } },
    },
  };
});
