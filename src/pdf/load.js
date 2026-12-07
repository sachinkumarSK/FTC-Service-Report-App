// The PDF maker (jsPDF + fonts) is downloaded only when a PDF is first asked for.
import { namedPdfUrl } from '../lib/pdfView.js';

let pending = null;
export function loadPdf() {
  pending ||= import('./index.js').catch((e) => {
    pending = null; // allow a retry
    throw e;
  });
  return pending;
}

const isPhone = () => /Android|iPhone|iPad/i.test(navigator.userAgent);

/** Prints a PDF straight away (a hidden frame and the browser's print dialog); on phones it opens the PDF instead. */
async function printPdf(blob, fileName) {
  if (isPhone()) return showPdf(blob, fileName, 'open');
  const url = URL.createObjectURL(blob);
  const frame = document.createElement('iframe');
  frame.style.cssText = 'position:fixed;right:0;bottom:0;width:1px;height:1px;border:0;opacity:0';
  frame.setAttribute('aria-hidden', 'true');
  frame.src = url;
  document.body.appendChild(frame);
  await new Promise((resolve) => {
    frame.onload = () => {
      // the PDF viewer inside the frame needs a moment before it can print
      setTimeout(() => {
        try {
          frame.contentWindow.focus();
          frame.contentWindow.print();
        } catch {
          window.open(url, '_blank');
        }
        resolve();
      }, 350);
    };
  });
  // removed later: some browsers keep printing from the frame after print() returns
  setTimeout(() => {
    frame.remove();
    URL.revokeObjectURL(url);
  }, 5 * 60_000);
}

/** Show a PDF. how: 'open' (view in a new tab), 'print', 'download' or 'share' (on phones: share or save it). */
export async function showPdf(blob, fileName, how = 'open') {
  if (how === 'print') return printPdf(blob, fileName);
  const file = new File([blob], fileName, { type: 'application/pdf' });
  if (how === 'share' && navigator.canShare?.({ files: [file] })) {
    await navigator.share({ files: [file], title: fileName }).catch(() => {});
    return;
  }
  // viewing: with its file name (as Download PDF) when the service worker can serve it, else as a blob: URL
  const named = how === 'download' ? null : await namedPdfUrl(blob, fileName);
  const url = named || URL.createObjectURL(blob);
  if (how === 'download') {
    const a = document.createElement('a');
    a.href = url;
    a.download = fileName;
    a.click();
  } else if (!window.open(url, '_blank')) window.location.href = url; // pop-up blocked: open here
  if (!named) setTimeout(() => URL.revokeObjectURL(url), 60_000);
}

export const pdfName = (...parts) =>
  parts
    .filter(Boolean)
    .join(' ')
    .replace(/[\/:*?"<>|]+/g, '-')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 120) + '.pdf';
