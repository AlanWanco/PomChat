import type { BrowserWindow } from 'electron';

export function createNativeProgress(getWindow: () => BrowserWindow | null) {
  let exporting: number | null = null;
  let uploading: number | null = null;

  function display(value: number) {
    const win = getWindow();
    if (!win || win.isDestroyed()) return;
    try {
      win.setProgressBar(value);
    } catch {
      // Native progress is optional on some desktop environments.
    }
  }

  return {
    setExport(progress: number | null) {
      exporting = progress === null ? null : Number.isFinite(progress) ? Math.max(0, Math.min(1, progress)) : 0;
      display(exporting ?? uploading ?? -1);
    },
    setUpload(percent: number | null) {
      const next = percent === null ? null : percent / 100;
      if (next === uploading) return;
      uploading = next;
      // Export owns the single progress bar until it finishes.
      if (exporting === null) display(uploading ?? -1);
    },
  };
}
