// Cloudflare Access (Zero Trust) login.
// When ACCESS_TEAM_DOMAIN and ACCESS_AUD are set, every API request must carry a valid Access token
// ("Cf-Access-Jwt-Assertion" header, added by Cloudflare after the user signs in). Checking it here
// as well means the data stays protected even if the Access application is ever removed by mistake.

const enc = new TextEncoder();
const dec = new TextDecoder();

function b64urlBytes(s) {
  const t = s.replace(/-/g, '+').replace(/_/g, '/');
  const bin = atob(t + '==='.slice((t.length + 3) % 4));
  return Uint8Array.from(bin, (c) => c.charCodeAt(0));
}
const b64urlJson = (s) => JSON.parse(dec.decode(b64urlBytes(s)));

export const accessConfigured = (env) => !!(env.ACCESS_TEAM_DOMAIN && env.ACCESS_AUD);
const teamUrl = (env) => String(env.ACCESS_TEAM_DOMAIN).replace(/\/+$/, '').replace(/^(?!https?:\/\/)/, 'https://');

let certCache = { team: '', at: 0, keys: [] };
async function signingKeys(team, force = false) {
  const age = Date.now() - certCache.at;
  // a forced refresh (unknown key id) at most once a minute, so random key ids cannot flood Cloudflare
  if (certCache.team === team && (age < (force ? 60e3 : 3600e3))) return certCache.keys;
  const res = await fetch(`${team}/cdn-cgi/access/certs`);
  if (!res.ok) throw new Error(`Could not load Access certificates (${res.status})`);
  const { keys = [] } = await res.json();
  certCache = { team, at: Date.now(), keys };
  return keys;
}

/** Returns the signed-in user's claims ({ email, ... }) or null. */
export async function verifyAccessJwt(token, env) {
  if (!token || !accessConfigured(env)) return null;
  const parts = token.split('.');
  if (parts.length !== 3) return null;
  try {
    const [h, p, sig] = parts;
    const header = b64urlJson(h);
    const claims = b64urlJson(p);
    const team = teamUrl(env);
    let jwk = (await signingKeys(team)).find((k) => k.kid === header.kid);
    if (!jwk) jwk = (await signingKeys(team, true)).find((k) => k.kid === header.kid); // keys rotate
    if (!jwk) return null;
    const key = await crypto.subtle.importKey('jwk', jwk, { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' }, false, ['verify']);
    const ok = await crypto.subtle.verify('RSASSA-PKCS1-v1_5', key, b64urlBytes(sig), enc.encode(`${h}.${p}`));
    if (!ok) return null;
    const aud = Array.isArray(claims.aud) ? claims.aud : [claims.aud];
    if (!aud.includes(env.ACCESS_AUD)) return null;
    if (typeof claims.iss !== 'string' || claims.iss.replace(/\/+$/, '') !== team) return null; // issued by our team only
    if (header.alg && header.alg !== 'RS256') return null;
    const now = Date.now() / 1000;
    if (!claims.exp || claims.exp < now) return null;
    if (claims.nbf && claims.nbf > now + 60) return null;
    return claims;
  } catch {
    return null;
  }
}
