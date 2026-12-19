// GET /api/health — makes one tiny real call to each LLM provider and reports
// ok / latency / model / error. Never returns key values.
import { getConfig, PROVIDERS } from './_lib/providers.js';

// Health checks get a longer timeout than live requests, so a slow cold start
// shows up as "slow" (high ms) rather than as a false failure.
const HEALTH_TIMEOUT_MS = 10000;

const PING = {
  system: 'You are a health check. Reply with the single word OK.',
  user: 'ping',
  maxTokens: 20,
};

export async function checkProvider(name, cfg) {
  const started = Date.now();
  const result = { ok: false, ms: 0, model: cfg.model || null };
  try {
    await PROVIDERS[name](PING, cfg, HEALTH_TIMEOUT_MS);
    result.ok = true;
  } catch (err) {
    result.error = String(err.message || err);
  }
  result.ms = Date.now() - started;
  return result;
}

export async function getHealth(env = process.env) {
  const cfg = getConfig(env);
  const names = Object.keys(PROVIDERS);
  const results = await Promise.all(names.map((n) => checkProvider(n, cfg[n])));
  const body = Object.fromEntries(names.map((n, i) => [n, results[i]]));
  body.time = new Date().toISOString();
  return body;
}

export async function GET() {
  const body = await getHealth();
  return Response.json(body, { headers: { 'Cache-Control': 'no-store' } });
}
