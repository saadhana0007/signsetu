import { defineConfig, loadEnv } from 'vite';
import basicSsl from '@vitejs/plugin-basic-ssl';
import { devApi } from './scripts/dev-api.js';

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
    plugins: [ssl && basicSsl(), devApi()].filter(Boolean),
    server: ssl ? { host: true } : { host: 'localhost', port: 5180 },
    preview: { host: true },
    test: {
      environment: 'node',
      include: ['tests/**/*.test.js'],
      // tfjs-core's deep ESM files are bundler-style; let Vite transform them in tests.
      server: { deps: { inline: [/@tensorflow\/tfjs-core/] } },
    },
  };
});
