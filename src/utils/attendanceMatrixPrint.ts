export interface NativeAttendancePrintHost {
  printHtml(html: string, jobName: string): void;
}

declare global {
  interface Window {
    ScholarCardAndroidPrint?: NativeAttendancePrintHost;
  }
}

function nativePrintHost(): NativeAttendancePrintHost | null {
  const host = window.ScholarCardAndroidPrint;
  return host && typeof host.printHtml === 'function' ? host : null;
}

export function printAttendanceMatrixHtml(html: string, jobName: string): void {
  const native = nativePrintHost();
  if (native) {
    native.printHtml(html, jobName);
    return;
  }

  const iframe = document.createElement('iframe');
  iframe.setAttribute('aria-hidden', 'true');
  iframe.setAttribute('data-attendance-matrix-print-frame', '1');
  iframe.style.position = 'fixed';
  iframe.style.right = '0';
  iframe.style.bottom = '0';
  iframe.style.width = '0';
  iframe.style.height = '0';
  iframe.style.border = '0';
  document.body.appendChild(iframe);

  const frameWindow = iframe.contentWindow;
  const frameDocument = iframe.contentDocument;
  if (!frameWindow || !frameDocument) {
    iframe.remove();
    window.print();
    return;
  }

  frameDocument.open();
  frameDocument.write(html);
  frameDocument.close();

  const cleanup = () => {
    window.setTimeout(() => iframe.remove(), 1500);
  };
  frameWindow.addEventListener('afterprint', cleanup);
  window.setTimeout(() => {
    frameWindow.focus();
    frameWindow.print();
    cleanup();
  }, 50);
}
