// The PDF maker (jsPDF + fonts) is downloaded only when a PDF is first asked for.
let pending = null;
export function loadPdf() {
  pending ||= import('./index.js').catch((e) => {
    pending = null; // allow a retry
    throw e;
  });
  return pending;
}

/** Show a PDF: opens in a new tab (print from there); on phones, offers to share or save it. */
export async function showPdf(blob, fileName, how = 'open') {
  const file = new File([blob], fileName, { type: 'application/pdf' });
  if (how === 'share' && navigator.canShare?.({ files: [file] })) {
    await navigator.share({ files: [file], title: fileName }).catch(() => {});
    return;
  }
  const url = URL.createObjectURL(blob);
  if (how === 'download') {
    const a = document.createElement('a');
    a.href = url;
    a.download = fileName;
    a.click();
  } else if (!window.open(url, '_blank')) window.location.href = url; // pop-up blocked: open here
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
}

export const pdfName = (...parts) =>
  parts
    .filter(Boolean)
    .join(' ')
    .replace(/[\/:*?"<>|]+/g, '-')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 120) + '.pdf';
