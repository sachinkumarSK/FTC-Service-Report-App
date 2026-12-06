// Security headers for the web app's pages and files. Used by the Node server directly, and written to
// dist/_headers at build time for Cloudflare (static files there are served without the Worker).

// What the app may load: only its own files. Exceptions, each needed by a feature:
//   style 'unsafe-inline' - React style={...} attributes (no inline <style> or <script> is used)
//   img data: blob:       - the signature picture, and the PDF preview pages
//   worker blob:          - pdf.js
//   frame blob:           - the PDF shown beside a quotation on wide screens
export const CSP = [
  "default-src 'self'",
  "script-src 'self'",
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob:",
  "font-src 'self' data:",
  "connect-src 'self'",
  "worker-src 'self' blob:",
  "frame-src 'self' blob:",
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'self'",
  "frame-ancestors 'none'",
  "manifest-src 'self'",
].join('; ');

export const WEB_HEADERS = {
  'Content-Security-Policy': CSP,
  'X-Content-Type-Options': 'nosniff',
  'X-Frame-Options': 'DENY',
  'Referrer-Policy': 'same-origin',
  'Permissions-Policy': 'camera=(), microphone=(), geolocation=(), payment=(), usb=(), interest-cohort=()',
};

// HTTPS only (Cloudflare); not sent by the office server, which runs on plain http inside the office
export const HTTPS_HEADERS = { 'Strict-Transport-Security': 'max-age=31536000' };

/** contents of a Cloudflare _headers file */
export function headersFile() {
  const lines = ['/*'];
  for (const [k, v] of Object.entries({ ...WEB_HEADERS, ...HTTPS_HEADERS })) lines.push(`  ${k}: ${v}`);
  return lines.join('\n') + '\n';
}
