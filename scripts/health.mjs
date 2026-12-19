// npm run health — calls /api/health locally and on the deployed URL and prints a table.
// Usage: npm run health [-- <url> ...]
// Defaults: https://localhost:5173 and DEPLOY_URL from .env.local (if set).
import { readFileSync, existsSync } from 'node:fs';

function envLocal(name) {
  for (const file of ['.env.local', '.env']) {
    if (!existsSync(file)) continue;
    const line = readFileSync(file, 'utf8')
      .split(/\r?\n/)
      .find((l) => l.startsWith(name + '='));
    const value = line?.slice(name.length + 1).trim();
    if (value) return value;
  }
  return undefined;
}

const targets = process.argv.slice(2);
if (!targets.length) {
  targets.push('https://localhost:5173');
  const deployed = process.env.DEPLOY_URL || envLocal('DEPLOY_URL');
  if (deployed) targets.push(deployed);
}

for (const base of targets) {
  const url = base.replace(/\/$/, '') + '/api/health';
  // The local dev server uses a self-signed certificate; trust it for localhost only.
  process.env.NODE_TLS_REJECT_UNAUTHORIZED = /\/\/(localhost|127\.0\.0\.1)/.test(url) ? '0' : '1';
  console.log(`\n${url}`);
  try {
    const res = await fetch(url, { signal: AbortSignal.timeout(20000) });
    const body = await res.json();
    if (!res.ok || !('time' in body)) throw new Error(`HTTP ${res.status}: ${JSON.stringify(body).slice(0, 200)}`);
    const rows = Object.entries(body)
      .filter(([k]) => k !== 'time')
      .map(([provider, r]) => ({ provider, ok: r.ok ? '✓' : '✗', ms: r.ms, model: r.model ?? '', error: r.error ?? '' }));
    console.table(rows);
    console.log('time:', body.time);
  } catch (err) {
    console.log('  unreachable:', err.cause?.code || err.message);
  }
}
