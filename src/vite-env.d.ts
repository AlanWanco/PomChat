/// <reference types="vite/client" />
/* eslint-disable @typescript-eslint/no-explicit-any */

declare const __APP_VERSION__: string;
declare const __APP_COMMIT__: string;

interface HTMLWebViewElement extends HTMLElement {
  getWebContentsId: () => number;
}

declare namespace JSX {
  interface IntrinsicElements {
    webview: React.DetailedHTMLProps<React.HTMLAttributes<HTMLWebViewElement>, HTMLWebViewElement> & {
      src?: string;
      partition?: string;
      allowpopups?: boolean;
    };
  }
}

interface Window {
  electron: {
    biliup: import('./biliup').BiliupApi;
    ping: () => Promise<string>;
    platform: string;
    exportVideo: (config: any) => Promise<{ success: boolean; cancelled?: boolean; error?: string; message?: string; placeholder?: boolean; outputPath?: string; manifestPath?: string | null; elapsedMs?: number; realTimeFactor?: number }>;
    cancelExport: () => Promise<boolean>;
    getExportPaths: (options: any) => Promise<{ runtimeDir: string; quickSavePath: string; suggestedPath: string }>;
    showOpenDialog: (options: any) => Promise<any>;
    getRenderCacheInfo: () => Promise<{
      remoteAssets: { path: string; files: number; bytes: number };
      presetAvatars?: { path: string; files: number; bytes: number };
      remotionTemp: { path: string; entries: string[]; files: number; bytes: number };
    }>;
    clearRenderCache: (type: 'remote-assets' | 'remotion-temp') => Promise<{ cleared: boolean; type: string; targets?: string[] }>;
    cacheRemoteAsset: (assetUrl: string) => Promise<string | null>;
    saveClipboardImageToCache: (payload: { bytes: number[]; contentType?: string; preferredName?: string }) => Promise<string | null>;
    importProjectAsset: (payload: { projectFilePath: string; sourcePath: string; preferredName?: string }) => Promise<{ storedPath: string; absolutePath: string } | null>;
    persistPresetAvatar: (payload: { value: string; projectFilePath?: string | null; preferredName?: string }) => Promise<string | null>;
    saveClipboardImageToProjectAssets: (payload: { projectFilePath: string; bytes: number[]; contentType?: string; preferredName?: string }) => Promise<{ storedPath: string; absolutePath: string } | null>;
    showSaveDialog: (options: any) => Promise<any>;
    showItemInFolder: (filePath: string) => Promise<boolean>;
    openExportLogDir: () => Promise<boolean>;
    getDroppedFilePath: (file: File) => string;
    readFile: (filePath: string) => Promise<string>;
    readBinaryFile: (payload: string | { filePath: string; projectFilePath?: string | null }) => Promise<Uint8Array | number[] | null>;
    readAudioFile: (payload: string | { filePath: string; projectFilePath?: string | null }) => Promise<{ bytes: Uint8Array | number[]; mimeType: string | null } | null>;
    probeAudioDuration: (payload: { audioPath: string; projectFilePath?: string | null }) => Promise<number | null>;
    generateAudioWaveformSamples: (payload: { audioPath: string; projectFilePath?: string | null }) => Promise<{ samples: Float32Array; durationSeconds: number } | null>;
    generateAudioVizGrid: (payload: { audioPath: string; projectFilePath?: string | null }) => Promise<ArrayBuffer | Uint8Array | null>;
    inspectProjectResources: (payload: { projectFilePath: string; resources: Array<{ id: string; value: string }> }) => Promise<Array<{ id: string; state: 'ok' | 'updated-relative' | 'missing'; resolvedValue: string; suggestedValue?: string }>>;
    writeFile: (filePath: string, content: string) => Promise<boolean>;
    writeBinaryFile: (payload: { filePath: string; bytes: number[] }) => Promise<boolean>;
    backupAssFile: (filePath: string) => Promise<string | null>;
    captureRectToClipboard: (rect: { x: number; y: number; width: number; height: number }) => Promise<boolean>;
    capturePreviewToClipboard: (payload: { html: string; width: number; height: number }) => Promise<boolean>;
    copyImageBytesToClipboard: (payload: { bytes: number[] }) => Promise<boolean>;
    copyImageDataUrlToClipboard: (payload: { dataUrl: string }) => Promise<boolean>;
    writeImageDataUrlToFile: (payload: { filePath: string; dataUrl: string }) => Promise<boolean>;
    renderSvgDataUrlToPng: (payload: { dataUrl: string; width: number; height: number }) => Promise<number[] | null>;
    renderHtmlToPng: (payload: { html: string; width: number; height: number; scale?: number }) => Promise<number[] | null>;
    loadConfig: () => Promise<any>;
    saveConfig: (config: any) => Promise<boolean>;
    setProxy: (proxy: string) => Promise<boolean>;
    openExternal: (url: string) => Promise<boolean>;
    checkForUpdates: () => Promise<{ ok: boolean; latestVersion?: string; currentVersion?: string; htmlUrl?: string; publishedAt?: string; hasUpdate?: boolean; error?: string }>;
    confirmAppClose: () => Promise<boolean>;
    cancelAppClose: () => Promise<boolean>;
    setProjectOpenListenerReady: (ready: boolean) => Promise<void>;
    setAppCloseListenerReady: (ready: boolean) => Promise<void>;
    onProjectOpenRequested: (callback: (filePath: string) => void) => () => void;
    onAppCloseRequested: (callback: () => void) => () => void;
    onExportProgress: (callback: (progress: { progress: number; elapsedMs: number; estimatedRemainingMs: number | null; stage: string }) => void) => () => void;
    showNotification: (payload: { title: string; body: string }) => Promise<boolean>;
    showMessageBox: (options: any) => Promise<{ response: number }>;
  };
}
