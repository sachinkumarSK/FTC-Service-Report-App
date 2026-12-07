// "View PDF" with the proper file name. A PDF opened from a blob: URL shows a random id as its name in the browser
// tab, and the viewer's save button offers "<random id>.pdf". Instead the PDF is put in the browser's cache under
// view-pdf/<n>/<file name>, and the service worker (public/sw.js) serves it from there, so the tab and the save
// button show the same name as Download PDF. Without a service worker (first visit, dev server) this returns null
// and the caller falls back to the blob: URL. The same file in the Quotation, Delivery Challan and Service Report apps.
export const VIEW_CACHE = 'ftc-pdf-view';

/** A same-origin URL ending in the file name that shows the PDF, or null when that is not possible. */
export async function namedPdfUrl(blob, filename) {
  try {
    if (!('serviceWorker' in navigator) || !window.caches) return null;
    const reg = await navigator.serviceWorker.getRegistration();
    if (!reg?.active) return null;
    const name = String(filename || 'document.pdf').replace(/[\/]+/g, '-');
    const url = new URL(`view-pdf/${Date.now().toString(36)}/${encodeURIComponent(name)}`, reg.scope).href;
    const cache = await caches.open(VIEW_CACHE);
    // keep only the last few PDFs opened
    const old = await cache.keys();
    await Promise.all(old.slice(0, Math.max(0, old.length - 4)).map((k) => cache.delete(k)));
    await cache.put(
      url,
      new Response(blob, {
        headers: { 'Content-Type': 'application/pdf', 'Content-Disposition': `inline; filename*=UTF-8''${encodeURIComponent(name)}` },
      })
    );
    // just after an update the previous service worker (without view-pdf) may still be in charge: then the URL
    // would open the app instead of the PDF, so it is used only when it really answers with the PDF
    const check = await fetch(url, { cache: 'no-store' });
    if (!check.ok || !/application\/pdf/i.test(check.headers.get('Content-Type') || '')) return null;
    return url;
  } catch {
    return null;
  }
}
