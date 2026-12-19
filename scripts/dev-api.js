// Vite plugin: serves api/*.js on the same server as the app, so a phone on the
// same Wi-Fi can test the app and /api together. Works for `vite` (dev) and
// `vite preview` (the production build, used to test offline/PWA locally).
// In production, Vercel runs the same files as serverless functions.
import { Readable } from 'node:stream';
import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

function middleware(loadModule) {
  return async (req, res, next) => {
    const match = req.url.match(/^\/api\/([a-z0-9-]+)(?:\?.*)?$/i);
    if (!match) return next();
    try {
      const mod = await loadModule(match[1]);
      if (!mod) return next();
      const handler = mod[req.method];
      if (typeof handler !== 'function') {
        res.statusCode = 405;
        return res.end(JSON.stringify({ error: `${req.method} not allowed` }));
      }
      const hasBody = !['GET', 'HEAD'].includes(req.method);
      // Copy plain string headers only (HTTP/2 adds ":pseudo" and symbol keys).
      const headers = new Headers();
      for (const [key, value] of Object.entries(req.headers)) {
        if (!key.startsWith(':') && value !== undefined) headers.set(key, String(value));
      }
      const host = req.headers.host || req.headers[':authority'] || 'localhost';
      const request = new Request(`https://${host}${req.url}`, {
        method: req.method,
        headers,
        body: hasBody ? Readable.toWeb(req) : undefined,
        duplex: hasBody ? 'half' : undefined,
      });
      const response = await handler(request);
      res.statusCode = response.status;
      response.headers.forEach((value, key) => res.setHeader(key, value));
      res.end(Buffer.from(await response.arrayBuffer()));
    } catch (err) {
      if (err?.code === 'ERR_LOAD_URL' || /Failed to load url/.test(err?.message)) return next();
      console.error('[dev-api]', err);
      res.statusCode = 500;
      res.end(JSON.stringify({ error: 'dev api error: ' + err.message }));
    }
  };
}

export function devApi() {
  return {
    name: 'signsetu-dev-api',
    configureServer(server) {
      server.middlewares.use(middleware((name) => server.ssrLoadModule(`/api/${name}.js`)));
    },
    configurePreviewServer(server) {
      server.middlewares.use(
        middleware((name) => {
          const file = resolve(process.cwd(), 'api', `${name}.js`);
          return existsSync(file) ? import(pathToFileURL(file).href) : null;
        }),
      );
    },
  };
}
