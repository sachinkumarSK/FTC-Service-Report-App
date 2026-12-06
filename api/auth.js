// Simple password login: the password lives only in the APP_PASSWORD secret.
// A successful login returns a signed token (HMAC-SHA256) that the app sends as "Authorization: Bearer ...".
// Changing APP_PASSWORD (or TOKEN_SECRET) logs everyone out.

const enc = new TextEncoder();
const dec = new TextDecoder();

function b64url(buf) {
  const bytes = new Uint8Array(buf);
  let s = '';
  for (const b of bytes) s += String.fromCharCode(b);
  return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}
function fromB64url(s) {
  const t = s.replace(/-/g, '+').replace(/_/g, '/');
  const bin = atob(t + '==='.slice((t.length + 3) % 4));
  return Uint8Array.from(bin, (c) => c.charCodeAt(0));
}

async function signingKey(env) {
  const material = await crypto.subtle.digest('SHA-256', enc.encode(`${env.TOKEN_SECRET || ''}|${env.APP_PASSWORD || ''}`));
  return crypto.subtle.importKey('raw', material, { name: 'HMAC', hash: 'SHA-256' }, false, ['sign', 'verify']);
}

export const loginRequired = (env) => !!env.APP_PASSWORD || env.REQUIRE_LOGIN === 'true';

export async function issueToken(env, days = 180) {
  const payload = b64url(enc.encode(JSON.stringify({ exp: Date.now() + days * 864e5 })));
  const sig = await crypto.subtle.sign('HMAC', await signingKey(env), enc.encode(payload));
  return `${payload}.${b64url(sig)}`;
}

export async function verifyToken(token, env) {
  if (!token || !token.includes('.')) return false;
  const [payload, sig] = token.split('.');
  try {
    const ok = await crypto.subtle.verify('HMAC', await signingKey(env), fromB64url(sig), enc.encode(payload));
    if (!ok) return false;
    const { exp } = JSON.parse(dec.decode(fromB64url(payload)));
    return Number(exp) > Date.now();
  } catch {
    return false;
  }
}

// Constant-time comparison of SHA-256 digests
export async function passwordMatches(input, env) {
  if (!env.APP_PASSWORD) return false;
  const a = new Uint8Array(await crypto.subtle.digest('SHA-256', enc.encode(String(input || ''))));
  const b = new Uint8Array(await crypto.subtle.digest('SHA-256', enc.encode(env.APP_PASSWORD)));
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a[i] ^ b[i];
  return diff === 0;
}
