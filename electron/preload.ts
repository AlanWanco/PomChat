/* eslint-disable @typescript-eslint/no-explicit-any */
/* eslint-disable @typescript-eslint/no-require-imports */
const { contextBridge, ipcRenderer, webUtils } = require('electron');

contextBridge.exposeInMainWorld('electron', {
  ping: () => ipcRenderer.invoke('ping'),
  platform: process.platform,
  biliup: {
    load: () => ipcRenderer.invoke('biliup-load'),
    save: (preferences: unknown) => ipcRenderer.invoke('biliup-save', preferences),
    check: (directory: string) => ipcRenderer.invoke('biliup-check', directory),
    inspect: (directory: string) => ipcRenderer.invoke('biliup-inspect', directory),
    seasons: (directory: string) => ipcRenderer.invoke('biliup-seasons', directory),
    seasonContents: (directory: string, seasonId: number) => ipcRenderer.invoke('biliup-season-contents', directory, seasonId),
    videoParts: (videoId: string) => ipcRenderer.invoke('biliup-video-parts', videoId),
    testLines: () => ipcRenderer.invoke('biliup-test-lines'),
    login: (directory: string, method: 'qr' | 'sms') => ipcRenderer.invoke('biliup-login', directory, method),
    attachCaptchaView: (webContentsId: number) => ipcRenderer.invoke('biliup-attach-captcha', webContentsId),
    dismissCaptchaView: () => ipcRenderer.invoke('biliup-dismiss-captcha'),
    input: (phase: string, value: string) => ipcRenderer.invoke('biliup-input', phase, value),
    upload: (request: unknown) => ipcRenderer.invoke('biliup-upload', request),
    cancel: () => ipcRenderer.invoke('biliup-cancel'),
    state: () => ipcRenderer.invoke('biliup-state'),
    onState: (callback: (state: unknown) => void) => {
      const listener = (_event: unknown, state: unknown) => callback(state);
      ipcRenderer.on('biliup-state', listener);
      return () => ipcRenderer.removeListener('biliup-state', listener);
    },
  },
  exportVideo: (config: any) => ipcRenderer.invoke('export-video', config),
  cancelExport: () => ipcRenderer.invoke('cancel-export'),
  getExportPaths: (options: any) => ipcRenderer.invoke('get-export-paths', options),
  showOpenDialog: (options: any) => ipcRenderer.invoke('show-open-dialog', options),
  getRenderCacheInfo: () => ipcRenderer.invoke('get-render-cache-info'),
  clearRenderCache: (type: 'remote-assets' | 'remotion-temp') => ipcRenderer.invoke('clear-render-cache', type),
  cacheRemoteAsset: (assetUrl: string) => ipcRenderer.invoke('cache-remote-asset', assetUrl),
  saveClipboardImageToCache: (payload: { bytes: number[]; contentType?: string; preferredName?: string }) => ipcRenderer.invoke('save-clipboard-image-to-cache', payload),
  importProjectAsset: (payload: { projectFilePath: string; sourcePath: string; preferredName?: string }) => ipcRenderer.invoke('import-project-asset', payload),
  persistPresetAvatar: (payload: { value: string; projectFilePath?: string | null; preferredName?: string }) => ipcRenderer.invoke('persist-preset-avatar', payload),
  saveClipboardImageToProjectAssets: (payload: { projectFilePath: string; bytes: number[]; contentType?: string; preferredName?: string }) => ipcRenderer.invoke('save-clipboard-image-to-project-assets', payload),
  showSaveDialog: (options: any) => ipcRenderer.invoke('show-save-dialog', options),
  showItemInFolder: (filePath: string) => ipcRenderer.invoke('show-item-in-folder', filePath),
  openExportLogDir: () => ipcRenderer.invoke('open-export-log-dir'),
  getDroppedFilePath: (file: File) => webUtils.getPathForFile(file),
  readFile: (filePath: string) => ipcRenderer.invoke('read-file', filePath),
  readBinaryFile: (payload: string | { filePath: string; projectFilePath?: string | null }) => ipcRenderer.invoke('read-binary-file', payload),
  readAudioFile: (payload: string | { filePath: string; projectFilePath?: string | null }) => ipcRenderer.invoke('read-audio-file', payload),
  probeAudioDuration: (payload: { audioPath: string; projectFilePath?: string | null }) => ipcRenderer.invoke('probe-audio-duration', payload),
  generateAudioWaveformSamples: (payload: { audioPath: string; projectFilePath?: string | null }) => ipcRenderer.invoke('generate-audio-waveform-samples', payload),
  generateAudioVizGrid: (payload: { audioPath: string; projectFilePath?: string | null }) => ipcRenderer.invoke('generate-audio-viz-grid', payload),
  inspectProjectResources: (payload: { projectFilePath: string; resources: Array<{ id: string; value: string }> }) => ipcRenderer.invoke('inspect-project-resources', payload),
  writeFile: (filePath: string, content: string) => ipcRenderer.invoke('write-file', filePath, content),
  writeBinaryFile: (payload: { filePath: string; bytes: number[] }) => ipcRenderer.invoke('write-binary-file', payload),
  backupAssFile: (filePath: string) => ipcRenderer.invoke('backup-ass-file', filePath),
  captureRectToClipboard: (rect: { x: number; y: number; width: number; height: number }) => ipcRenderer.invoke('capture-rect-to-clipboard', rect),
  capturePreviewToClipboard: (payload: { html: string; width: number; height: number }) => ipcRenderer.invoke('capture-preview-to-clipboard', payload),
  copyImageBytesToClipboard: (payload: { bytes: number[] }) => ipcRenderer.invoke('copy-image-bytes-to-clipboard', payload),
  copyImageDataUrlToClipboard: (payload: { dataUrl: string }) => ipcRenderer.invoke('copy-image-data-url-to-clipboard', payload),
  writeImageDataUrlToFile: (payload: { filePath: string; dataUrl: string }) => ipcRenderer.invoke('write-image-data-url-to-file', payload),
  renderSvgDataUrlToPng: (payload: { dataUrl: string; width: number; height: number }) => ipcRenderer.invoke('render-svg-data-url-to-png', payload),
  renderHtmlToPng: (payload: { html: string; width: number; height: number; scale?: number }) => ipcRenderer.invoke('render-html-to-png', payload),
  loadConfig: () => ipcRenderer.invoke('load-config'),
  saveConfig: (config: any) => ipcRenderer.invoke('save-config', config),
  setProxy: (proxy: string) => ipcRenderer.invoke('set-proxy', proxy),
  openExternal: (url: string) => ipcRenderer.invoke('open-external', url),
  checkForUpdates: () => ipcRenderer.invoke('check-for-updates'),
  confirmAppClose: () => ipcRenderer.invoke('confirm-app-close'),
  cancelAppClose: () => ipcRenderer.invoke('cancel-app-close'),
  setProjectOpenListenerReady: (ready: boolean) => ipcRenderer.invoke('project-open-listener-ready', ready),
  setAppCloseListenerReady: (ready: boolean) => ipcRenderer.invoke('app-close-listener-ready', ready),
  onProjectOpenRequested: (callback: (filePath: string) => void) => {
    const listener = (_event: any, filePath: string) => callback(filePath);
    ipcRenderer.on('project-open-requested', listener);
    return () => ipcRenderer.removeListener('project-open-requested', listener);
  },
  onAppCloseRequested: (callback: () => void) => {
    const listener = () => callback();
    ipcRenderer.on('app-close-requested', listener);
    return () => ipcRenderer.removeListener('app-close-requested', listener);
  },
  onExportProgress: (callback: (progress: any) => void) => {
    const listener = (_event: any, value: any) => callback(value);
    ipcRenderer.on('export-progress', listener);
    return () => ipcRenderer.removeListener('export-progress', listener);
  },
  showNotification: (payload: { title: string; body: string }) => ipcRenderer.invoke('show-notification', payload),
  showMessageBox: (options: any) => ipcRenderer.invoke('show-message-box', options)
});
