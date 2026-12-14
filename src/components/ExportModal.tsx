import { Dialog } from './ui/Dialog';
import { parseTimeInput as parseFlexibleTime, correctTimeEndpoint } from '../utils/timeInput';
import { memo, useEffect, useId, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { ArrowLeftRight, Check, Download, FolderOpen, Sparkles, Timer, Trash2, X } from 'lucide-react';
import { translate, type Language } from '../i18n';
import { createThemeTokens, getSecondaryTextColor, rgba } from '../theme';
import { Tooltip } from './ui/Tooltip';
import { BiliupExportControls } from './BiliupModal';
import { getExportProgressSnapshot, subscribeExportProgress } from '../exportProgressStore';

const copyToClipboard = async (text: string) => {
  if (!text) return false;
  try {
    if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(text);
      return true;
    }
    const textarea = document.createElement('textarea');
    textarea.value = text;
    textarea.style.position = 'fixed';
    textarea.style.opacity = '0';
    document.body.appendChild(textarea);
    textarea.select();
    const ok = document.execCommand('copy');
    textarea.remove();
    return ok;
  } catch {
    return false;
  }
};

interface ExportModalProps {
  isOpen: boolean;
  isDarkMode: boolean;
  language: Language;
  themeColor: string;
  secondaryThemeColor: string;
  outputPath: string;
  quickSaveDir: string;
  rangeStart: number;
  rangeEnd: number;
  defaultRangeStart: number;
  audioEndTime?: number;
  subtitleEndTime?: number;
  isExporting: boolean;
  exportSucceeded: boolean;
  statusMessage: string | null;
  renderCacheInfo?: {
    remoteAssets: { path: string; files: number; bytes: number };
    remotionTemp: { path: string; entries: string[]; files: number; bytes: number };
  } | null;
  exportQuality?: 'fast' | 'balance' | 'high';
  exportHardware?: 'auto' | 'gpu' | 'cpu';
  exportParallelSegments?: boolean;
  exportFormat?: 'mp4' | 'mov-alpha' | 'webm-alpha';
  exportLogEnabled?: boolean;
  projectTitle?: string;
  filenameTemplate?: 'default' | 'timestamp' | 'unix' | 'custom';
  filenameEditorMode?: 'simple' | 'advanced';
  customFilename?: string;
  onClose: () => void;
  onCancelExport: () => void | Promise<void>;
  onOutputPathChange: (value: string) => void;
  onChoosePath: () => void | Promise<void>;
  onQuickSave: () => void;
  onRangeChange: (next: { start?: number; end?: number }) => void;
  onStartExport: () => void | Promise<void>;
  onRevealOutput: () => void | Promise<void>;
  onClearRenderCache?: (type: 'remote-assets' | 'remotion-temp') => void | Promise<void>;
  onCopyRemoteAssetsToProject?: () => void | Promise<void>;
  onQualityChange?: (quality: 'fast' | 'balance' | 'high') => void;
  onHardwareChange?: (mode: 'auto' | 'gpu' | 'cpu') => void;
  onExportParallelSegmentsChange?: (enabled: boolean) => void;
  onExportFormatChange?: (format: 'mp4' | 'mov-alpha' | 'webm-alpha') => void;
  onExportLogEnabledChange?: (enabled: boolean) => void;
  onOpenExportLogDirectory?: () => void;
  onFilenameEditorModeChange?: (mode: 'simple' | 'advanced') => void;
  onFilenameTemplateChange?: (template: 'default' | 'timestamp' | 'unix' | 'custom') => void;
  onCustomFilenameChange?: (filename: string) => void;
}

const formatTime = (seconds: number) => {
  if (!Number.isFinite(seconds) || seconds < 0) return '00:00.00';
  const h = Math.floor(seconds / 3600);
  const m = Math.floor((seconds % 3600) / 60);
  const s = Math.floor(seconds % 60);
  const cs = Math.floor((seconds % 1) * 100);

  if (h > 0) {
    return `${h.toString().padStart(2, '0')}:${m.toString().padStart(2, '0')}:${s.toString().padStart(2, '0')}.${cs.toString().padStart(2, '0')}`;
  }

  return `${m.toString().padStart(2, '0')}:${s.toString().padStart(2, '0')}.${cs.toString().padStart(2, '0')}`;
};

const formatDuration = (ms: number | null) => {
  if (ms === null || !Number.isFinite(ms) || ms < 0) return '--:--';
  const totalSeconds = Math.round(ms / 1000);
  const hours = Math.floor(totalSeconds / 3600);
  const minutes = Math.floor((totalSeconds % 3600) / 60);
  const seconds = totalSeconds % 60;

  if (hours > 0) {
    return `${hours.toString().padStart(2, '0')}:${minutes.toString().padStart(2, '0')}:${seconds.toString().padStart(2, '0')}`;
  }

  return `${minutes.toString().padStart(2, '0')}:${seconds.toString().padStart(2, '0')}`;
};

const formatBytes = (bytes: number) => {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 B';
  const units = ['B', 'KB', 'MB', 'GB'];
  let value = bytes;
  let idx = 0;
  while (value >= 1024 && idx < units.length - 1) {
    value /= 1024;
    idx += 1;
  }
  return `${value.toFixed(value >= 10 || idx === 0 ? 0 : 1)} ${units[idx]}`;
};

const sanitizeExportFileStem = (value: string) => {
  const trimmed = value.trim();
  const base = trimmed || 'pomchat-export';
  return base.replace(/[<>:"/\\|?*]+/g, '-').replace(/\s+/g, '-');
};

const normalizeFilenameWithExtension = (value: string, extension: string) => {
  const trimmed = value.trim();
  const normalized = trimmed || 'pomchat-export';
  const extensionMatch = normalized.match(/\.([A-Za-z0-9]+)$/);
  const stem = extensionMatch ? normalized.slice(0, -extensionMatch[0].length) : normalized;
  const safeStem = sanitizeExportFileStem(stem);
  const resolvedExtension = extensionMatch ? extensionMatch[1].toLowerCase() : extension;
  return `${safeStem}.${resolvedExtension}`;
};

const buildPreviewTimestampParts = (now: Date) => {
  const dateStr = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
  const timeStr = `${String(now.getHours()).padStart(2, '0')}-${String(now.getMinutes()).padStart(2, '0')}-${String(now.getSeconds()).padStart(2, '0')}`;
  const unixTime = String(Math.floor(now.getTime() / 1000));

  return { dateStr, timeStr, unixTime };
};

const buildFilenamePreview = (
  projectTitle: string,
  exportFormat: 'mp4' | 'mov-alpha' | 'webm-alpha',
  filenameTemplate: 'default' | 'timestamp' | 'unix' | 'custom',
  filenameEditorMode: 'simple' | 'advanced',
  customFilename: string,
  now: Date,
) => {
  const extension = exportFormat === 'mov-alpha' ? 'mov' : exportFormat === 'webm-alpha' ? 'webm' : 'mp4';
  const projectName = sanitizeExportFileStem(projectTitle || 'pomchat');
  const { dateStr, timeStr, unixTime } = buildPreviewTimestampParts(now);

  if (filenameTemplate === 'custom' && customFilename.trim()) {
    if (filenameEditorMode === 'simple') {
      return normalizeFilenameWithExtension(customFilename, extension);
    }
    const resolvedName = customFilename
      .replace(/\{\$ProjectName\}/g, projectName)
      .replace(/\{\$Unix\}/g, unixTime)
      .replace(/\{\$yyyy-mm-dd\}/g, dateStr)
      .replace(/\{\$HH-mm-ss\}/g, timeStr);
    return normalizeFilenameWithExtension(resolvedName, extension);
  }

  if (filenameTemplate === 'timestamp') {
    return `${projectName}_${dateStr}_${timeStr}.${extension}`;
  }
  if (filenameTemplate === 'unix') {
    return `${projectName}_${unixTime}.${extension}`;
  }
  return `${projectName}.${extension}`;
};

interface ExportProgressPanelProps {
  canExport: boolean;
  language: Language;
  isDarkMode: boolean;
  themeColor: string;
  secondaryThemeColor: string;
  isExporting: boolean;
  exportSucceeded: boolean;
  exportFormat: 'mp4' | 'mov-alpha' | 'webm-alpha';
  outputPath: string;
  statusMessage: string | null;
  onCancelExport: () => void | Promise<void>;
  onClose: () => void;
  onStartExport: () => void | Promise<void>;
  onRevealOutput: () => void | Promise<void>;
}

const ExportProgressPanel = memo(function ExportProgressPanel({
  canExport,
  language,
  isDarkMode,
  themeColor,
  secondaryThemeColor,
  isExporting,
  exportSucceeded,
  exportFormat,
  outputPath,
  statusMessage,
  onCancelExport,
  onClose,
  onStartExport,
  onRevealOutput,
}: ExportProgressPanelProps) {
  const t = (key: string, vars?: Record<string, string | number>) => translate(language, key, vars);
  const uiTheme = createThemeTokens(themeColor, isDarkMode);
  const secondaryTextColor = getSecondaryTextColor(secondaryThemeColor, isDarkMode);
  const secondaryUiTheme = createThemeTokens(secondaryThemeColor, isDarkMode);
  const progress = useSyncExternalStore(subscribeExportProgress, getExportProgressSnapshot, getExportProgressSnapshot);
  const progressPercent = Math.max(0, Math.min(100, Math.round((progress?.progress || 0) * 100)));
  const isErrorStatus = Boolean(statusMessage && /error|failed|超时|失败|异常/i.test(statusMessage));
  const [copySuccess, setCopySuccess] = useState(false);

  return <div className="flex-1 flex flex-col">
    <div className="mb-4"><BiliupExportControls language={language} isDarkMode={isDarkMode} themeColor={themeColor} secondaryThemeColor={secondaryThemeColor} isExporting={isExporting} exportFormat={exportFormat} /></div>
    <div className="mb-4 flex items-center gap-2">
      <Timer size={16} style={{ color: secondaryTextColor }} />
      <div className="text-sm font-medium">{t('export.progress')}</div>
    </div>

    <div className="rounded-2xl border p-3" style={{ borderColor: rgba(secondaryThemeColor, 0.18), backgroundColor: rgba(themeColor, isDarkMode ? 0.08 : 0.04) }}>
      <div className="mb-2 flex items-center justify-between text-xs" style={{ color: uiTheme.textMuted }}>
        <span>{progress?.stage || t('export.waiting')}</span>
        <span style={{ color: getSecondaryTextColor(secondaryUiTheme.accent, isDarkMode) }}>{progressPercent}%</span>
      </div>
      <div className="h-3 overflow-hidden rounded-full" style={{ backgroundColor: rgba(uiTheme.accent, isDarkMode ? 0.2 : 0.1) }}>
        <div
          className="h-full rounded-full transition-all duration-300"
          style={{ width: `${progressPercent}%`, background: `linear-gradient(90deg, ${uiTheme.accent} 0%, ${secondaryUiTheme.accent} 100%)`, boxShadow: `0 0 18px ${rgba(secondaryUiTheme.accent, 0.28)}` }}
        />
      </div>
      <div className="mt-3 grid grid-cols-2 gap-2 text-xs">
        <div className="rounded-xl border px-3 py-2" style={{ borderColor: uiTheme.border, backgroundColor: rgba(themeColor, isDarkMode ? 0.08 : 0.04) }}>
          <div style={{ color: uiTheme.textMuted }}>{t('export.elapsed')}</div>
          <div className="mt-1 font-mono text-sm">{formatDuration(progress?.elapsedMs || 0)}</div>
        </div>
        <div className="rounded-xl border px-3 py-2" style={{ borderColor: uiTheme.border, backgroundColor: rgba(secondaryThemeColor, isDarkMode ? 0.08 : 0.04) }}>
          <div style={{ color: uiTheme.textMuted }}>{t('export.remaining')}</div>
          <div className="mt-1 font-mono text-sm">{formatDuration(progress?.estimatedRemainingMs ?? null)}</div>
        </div>
      </div>
    </div>

    <div className="mt-4 min-w-0 rounded-2xl border px-4 py-3 text-sm" style={{ borderColor: rgba(secondaryThemeColor, 0.18), backgroundColor: rgba(secondaryThemeColor, isDarkMode ? 0.09 : 0.05), color: statusMessage ? uiTheme.text : uiTheme.textMuted }}>
      <div className="max-h-36 overflow-auto whitespace-pre-wrap break-all pr-1">
        {statusMessage || t('export.statusIdle')}
      </div>
      {isErrorStatus && (
        <div className="mt-2 flex justify-end">
          <button
            type="button"
            onClick={async () => {
              const ok = await copyToClipboard(statusMessage || '');
              setCopySuccess(ok);
              if (ok) window.setTimeout(() => setCopySuccess(false), 1200);
            }}
            className="inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1 text-xs border"
            style={{ borderColor: `${secondaryThemeColor}55`, color: secondaryTextColor, backgroundColor: `${secondaryThemeColor}12` }}
          >
            {copySuccess ? `${t('common.copy')} ✓` : t('common.copy')}
          </button>
        </div>
      )}
    </div>

    <div className="mt-3 rounded-2xl border px-4 py-3 text-sm" style={{ borderColor: rgba(themeColor, 0.16), backgroundColor: rgba(themeColor, isDarkMode ? 0.08 : 0.04), color: uiTheme.textMuted }}>
      {t('export.previewDiffNotice')}
    </div>

    {exportSucceeded && !isExporting && outputPath ? (
      <button
        type="button"
        onClick={() => void onRevealOutput()}
        className="mt-4 inline-flex w-full items-center justify-center gap-2 rounded-2xl px-4 py-3 text-sm font-medium transition-colors"
        style={{ backgroundColor: rgba(secondaryThemeColor, 0.14), color: secondaryTextColor, border: `1px solid ${rgba(secondaryThemeColor, 0.22)}` }}
      >
        <FolderOpen size={15} />
        {t('export.openFolder')}
      </button>
    ) : null}

    <div className="mt-5 flex gap-2">
      <button
        type="button"
        onClick={() => {
          if (isExporting) void onCancelExport();
          else onClose();
        }}
        className="flex-1 rounded-2xl px-4 py-3 text-sm font-medium transition-colors disabled:cursor-not-allowed disabled:opacity-50"
        style={{ backgroundColor: rgba(themeColor, isDarkMode ? 0.16 : 0.08), color: uiTheme.text, border: `1px solid ${uiTheme.border}` }}
      >
        {isExporting ? t('export.cancel') : t('common.cancel')}
      </button>
      <button
        type="button"
        onClick={() => { if (canExport) void onStartExport(); }}
        disabled={isExporting || !canExport}
        className="flex-1 rounded-2xl px-4 py-3 text-sm font-semibold text-white transition-transform disabled:cursor-not-allowed disabled:opacity-70"
        style={{ background: `linear-gradient(135deg, ${themeColor} 0%, ${secondaryThemeColor} 100%)`, boxShadow: `0 16px 30px ${rgba(secondaryThemeColor, 0.25)}` }}
      >
        {isExporting ? t('export.exporting') : t('export.startButton')}
      </button>
    </div>
  </div>;
});

export const ExportModal = memo(function ExportModal({

  isOpen,
  isDarkMode,
  language,
  themeColor,
  secondaryThemeColor,
  outputPath,
  quickSaveDir,
  rangeStart,
  rangeEnd,
  defaultRangeStart,
  audioEndTime = 0,
  subtitleEndTime = 0,
  isExporting,
  exportSucceeded,
  statusMessage,
  renderCacheInfo,
  exportQuality = 'balance',
  exportHardware = 'auto',
  exportParallelSegments = false,
  exportFormat = 'mp4',
  exportLogEnabled = false,
  projectTitle = 'PomChat Project',
  filenameTemplate = 'default',
  filenameEditorMode = 'simple',
  customFilename = '',
  onClose,
  onCancelExport,
  onOutputPathChange,
  onChoosePath,
  onQuickSave,
  onRangeChange,
  onStartExport,
  onRevealOutput,
  onClearRenderCache,
  onCopyRemoteAssetsToProject,
  onQualityChange,
  onHardwareChange,
  onExportParallelSegmentsChange,
  onExportFormatChange,
  onExportLogEnabledChange,
  onOpenExportLogDirectory,
  onFilenameEditorModeChange,
  onFilenameTemplateChange,
  onCustomFilenameChange
}: ExportModalProps) {
  const t = (key: string, vars?: Record<string, string | number>) => translate(language, key, vars);
  const uiTheme = createThemeTokens(themeColor, isDarkMode);
  const secondaryTextColor = getSecondaryTextColor(secondaryThemeColor, isDarkMode);
  const primaryInk = `color-mix(in srgb, ${themeColor}, ${uiTheme.text} ${isDarkMode ? 65 : 40}%)`;
  const primaryActionStyle = {
    color: primaryInk,
    backgroundColor: rgba(themeColor, isDarkMode ? 0.22 : 0.09),
    borderColor: `color-mix(in srgb, ${primaryInk} 45%, transparent)`,
  };
  const [rangeMessage, setRangeMessage] = useState('');
  const rangeMessageId = useId();
  const [startInput, setStartInput] = useState(formatTime(rangeStart));
  const [endInput, setEndInput] = useState(formatTime(rangeEnd));
  const [localCustomFilename, setLocalCustomFilename] = useState(customFilename);
  const syncedInputsRef = useRef({ rangeStart, rangeEnd, customFilename });
  const [previewNow] = useState(() => new Date());

  useEffect(() => {
    const previous = syncedInputsRef.current;
    const updateStart = previous.rangeStart !== rangeStart;
    const updateEnd = previous.rangeEnd !== rangeEnd;
    const updateFilename = previous.customFilename !== customFilename;
    syncedInputsRef.current = { rangeStart, rangeEnd, customFilename };
    if (!updateStart && !updateEnd && !updateFilename) return;

    const frame = window.requestAnimationFrame(() => {
      if (updateStart) setStartInput(formatTime(rangeStart));
      if (updateEnd) setEndInput(formatTime(rangeEnd));
      if (updateFilename) setLocalCustomFilename(customFilename);
    });
    return () => window.cancelAnimationFrame(frame);
  }, [rangeStart, rangeEnd, customFilename]);

  const exportSpan = useMemo(() => Math.max(0, rangeEnd - rangeStart), [rangeEnd, rangeStart]);
  const filenamePreview = useMemo(
    () => buildFilenamePreview(projectTitle, exportFormat, filenameTemplate, filenameEditorMode, localCustomFilename, previewNow),
    [projectTitle, exportFormat, filenameTemplate, filenameEditorMode, localCustomFilename, previewNow],
  );
  const simpleTemplates = ['default', 'timestamp', 'unix'] as const;

  const commitRangeInput = (field: 'start' | 'end', value: string) => {
    const parsed = parseFlexibleTime(value);
    const next = parsed === null ? (field === 'start' ? rangeStart : rangeEnd) : correctTimeEndpoint(parsed, field, rangeStart, rangeEnd);
    setRangeMessage(parsed === null ? t('input.timeInvalid') : next !== parsed ? t('input.timeRange') : '');
    if (field === 'start') setStartInput(formatTime(next)); else setEndInput(formatTime(next));
    onRangeChange(field === 'start' ? { start: next } : { end: next });
  };

  if (!isOpen) return null;

  return (
    <Dialog aria-label={t('export.title')} onClose={() => { if (!isExporting) onClose(); }} className="fixed inset-0 z-[160] flex items-start justify-center bg-black/55 px-4 py-4 overflow-y-auto">
      <div
        className="w-full max-w-[60rem] max-h-[calc(100dvh-2rem)] overflow-hidden rounded-[28px] border shadow-2xl [&_.text-xs]:text-sm flex flex-col"
        style={{
          background: `linear-gradient(180deg, ${uiTheme.panelBgElevated} 0%, ${uiTheme.panelBg} 68%, ${rgba(secondaryThemeColor, isDarkMode ? 0.12 : 0.08)} 100%)`,
          borderColor: rgba(secondaryThemeColor, isDarkMode ? 0.32 : 0.26),
          color: uiTheme.text,
          boxShadow: `0 26px 80px ${rgba(secondaryThemeColor, 0.18)}`
        }}
      >
        <div className="flex items-start justify-between gap-4 border-b px-6 py-5" style={{ borderColor: uiTheme.border, backgroundColor: rgba(themeColor, isDarkMode ? 0.1 : 0.06) }}>
          <div>
            <div className="mb-2 inline-flex items-center gap-2 rounded-full px-3 py-1 text-xs font-medium" style={{ backgroundColor: rgba(secondaryThemeColor, 0.14), color: secondaryTextColor, border: `1px solid ${rgba(secondaryThemeColor, 0.24)}` }}>
              <Sparkles size={12} />
              {t('export.badge')}
            </div>
            <h3 className="text-xl font-semibold">{t('export.title')}</h3>
            <p className="mt-1 text-sm" style={{ color: uiTheme.textMuted }}>{t('export.subtitle')}</p>
          </div>
          <button
            type="button"
            onClick={onClose}
            disabled={isExporting}
            className="rounded-full p-2 transition-colors disabled:cursor-not-allowed disabled:opacity-40"
            style={{ backgroundColor: rgba(themeColor, isDarkMode ? 0.16 : 0.08) }}
            title={t('common.cancel')}
          >
            <X size={18} />
          </button>
        </div>

        <div className="grid gap-5 px-6 py-6 md:grid-cols-[1.15fr_0.85fr] overflow-y-auto">
          <div className="space-y-5">
              <section className="rounded-2xl border p-4" style={{ borderColor: uiTheme.border, backgroundColor: rgba(themeColor, isDarkMode ? 0.08 : 0.04) }}>
              <div className="mb-3 flex items-center justify-between gap-3">
                <div>
                  <div className="text-sm font-medium">{t('export.path')}</div>
                  <div className="text-xs mt-1" style={{ color: uiTheme.textMuted }}>{t('export.pathHint')}</div>
                </div>
                <div className="flex flex-wrap items-center justify-end gap-2 sm:flex-nowrap">
                  <button
                    type="button"
                    onClick={() => void onChoosePath()}
                    disabled={isExporting}
                    className="inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full px-4 py-2 text-xs font-medium transition-colors disabled:cursor-not-allowed disabled:opacity-50"
                    style={{ backgroundColor: rgba(themeColor, isDarkMode ? 0.16 : 0.08), border: `1px solid ${uiTheme.border}` }}
                  >
                    <FolderOpen size={13} />
                    {t('export.choosePath')}
                  </button>
                  <button
                    type="button"
                    onClick={onQuickSave}
                    disabled={isExporting}
                    className="inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full px-4 py-2 text-xs font-medium text-white transition-colors disabled:cursor-not-allowed disabled:opacity-50"
                    style={{ backgroundColor: secondaryThemeColor, boxShadow: `0 10px 20px ${rgba(secondaryThemeColor, 0.24)}` }}
                  >
                    <Download size={13} />
                    {t('export.quickSave')}
                  </button>
                </div>
              </div>
              <input
                value={outputPath}
                onChange={(event) => onOutputPathChange(event.target.value)}
                disabled={isExporting}
                className="w-full rounded-2xl border px-4 py-3 text-sm outline-none transition-colors disabled:cursor-not-allowed disabled:opacity-60"
                style={{ backgroundColor: uiTheme.inputBg, borderColor: rgba(secondaryThemeColor, 0.22), color: uiTheme.text }}
                placeholder={t('export.pathPlaceholder')}
              />
              <div className="mt-3 text-xs" style={{ color: uiTheme.textMuted }}>
                {t('export.quickSaveHint')}: <span style={{ color: secondaryTextColor }}>{quickSaveDir || '--'}</span>
              </div>
            </section>

            <section className="rounded-2xl border p-4" style={{ borderColor: uiTheme.border, backgroundColor: rgba(secondaryThemeColor, isDarkMode ? 0.08 : 0.05) }}>
              <div className="mb-4 flex items-center justify-between gap-3">
                <div>
                  <div className="text-sm font-medium">{t('export.range')}</div>
                  <div className="text-xs mt-1" style={{ color: uiTheme.textMuted }}>{t('export.rangeHint')}</div>
                  <p id={rangeMessageId} role="status" className="text-xs mt-1" style={{ color: rangeMessage || exportSpan === 0 ? (isDarkMode ? '#fbbf24' : '#92400e') : uiTheme.textMuted }}>{rangeMessage || (exportSpan === 0 ? t('input.zeroDuration') : t('input.timeHint'))}</p>
                  <div className="text-[0.6875rem] mt-1" style={{ color: uiTheme.textMuted }}>
                    {t('export.rangeSourceTimes', { subtitle: formatTime(Math.max(0, subtitleEndTime)), audio: formatTime(Math.max(0, audioEndTime)) })}
                  </div>
                </div>
                <div className="rounded-full px-3 py-1 text-xs font-medium" style={primaryActionStyle}>
                  {t('export.rangeDuration', { duration: formatTime(exportSpan) })}
                </div>
              </div>

              <div className="grid gap-3 md:grid-cols-2">
                 <div className="rounded-2xl border p-3" style={{ borderColor: rgba(themeColor, 0.18), backgroundColor: rgba(themeColor, isDarkMode ? 0.08 : 0.05) }}>
                   <div className="mb-2 flex items-center justify-between gap-2">
                     <span className="text-xs font-semibold uppercase tracking-[0.18em]" style={{ color: primaryInk }}>{t('export.start')}</span>
                       <div className="flex flex-nowrap gap-1">
                        <button
                          type="button"
                          onClick={() => onRangeChange({ start: defaultRangeStart })}
                          disabled={isExporting}
                          className="cursor-pointer rounded-full border px-2.5 py-1 text-[0.6875rem] font-medium disabled:cursor-not-allowed disabled:opacity-50"
                          style={primaryActionStyle}
                          title={t('export.useEarliest')}
                        >
                          {t('export.useEarliest')}
                        </button>
                      </div>
                   </div>
                  <input
                    aria-label={t('input.start')} aria-describedby={rangeMessageId} value={startInput}
                    onChange={(event) => setStartInput(event.target.value)}
                    onBlur={() => commitRangeInput('start', startInput)}
                    onKeyDown={(event) => {
                      if (event.key === 'Enter') commitRangeInput('start', startInput);
                      if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); setStartInput(formatTime(rangeStart)); }
                    }}
                    disabled={isExporting}
                    className="w-full rounded-xl border px-3 py-2 text-sm font-mono outline-none disabled:cursor-not-allowed disabled:opacity-60"
                    style={{ backgroundColor: uiTheme.inputBg, borderColor: rgba(themeColor, 0.24), color: uiTheme.text }}
                  />
                </div>

                 <div className="rounded-2xl border p-3" style={{ borderColor: rgba(secondaryThemeColor, 0.18), backgroundColor: rgba(secondaryThemeColor, isDarkMode ? 0.08 : 0.05) }}>
                   <div className="mb-2 flex items-center justify-between gap-2">
                     <span className="text-xs font-semibold uppercase tracking-[0.18em]" style={{ color: secondaryTextColor }}>{t('export.end')}</span>
                      <div className="flex flex-nowrap gap-1">
                        <button
                          type="button"
                          onClick={() => onRangeChange({ end: subtitleEndTime })}
                          disabled={isExporting}
                          className="cursor-pointer rounded-full px-2.5 py-1 text-[0.6875rem] font-medium disabled:cursor-not-allowed disabled:opacity-50"
                          style={{ backgroundColor: rgba(secondaryThemeColor, 0.12), color: secondaryTextColor }}
                          title={t('export.useSubtitleEnd')}
                        >
                          {t('export.useSubtitleEnd')}
                        </button>
                        <button
                          type="button"
                          onClick={() => onRangeChange({ end: audioEndTime })}
                          disabled={isExporting}
                          className="cursor-pointer rounded-full px-2.5 py-1 text-[0.6875rem] font-medium disabled:cursor-not-allowed disabled:opacity-50"
                          style={{ backgroundColor: rgba(secondaryThemeColor, 0.12), color: secondaryTextColor }}
                          title={t('export.useAudioEnd')}
                        >
                          {t('export.useAudioEnd')}
                        </button>
                      </div>
                   </div>
                  <input
                    aria-label={t('input.end')} aria-describedby={rangeMessageId} value={endInput}
                    onChange={(event) => setEndInput(event.target.value)}
                    onBlur={() => commitRangeInput('end', endInput)}
                    onKeyDown={(event) => {
                      if (event.key === 'Enter') commitRangeInput('end', endInput);
                      if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); setEndInput(formatTime(rangeEnd)); }
                    }}
                    disabled={isExporting}
                    className="w-full rounded-xl border px-3 py-2 text-sm font-mono outline-none disabled:cursor-not-allowed disabled:opacity-60"
                    style={{ backgroundColor: uiTheme.inputBg, borderColor: rgba(secondaryThemeColor, 0.24), color: uiTheme.text }}
                  />
                </div>
              </div>
            </section>

             <section className="rounded-2xl border p-4" style={{ borderColor: uiTheme.border, backgroundColor: rgba(themeColor, isDarkMode ? 0.08 : 0.04) }}>
               <div className="mb-4 flex items-center justify-between gap-3">
                 <div>
                   <div className="text-sm font-medium">{t('export.quality')}</div>
                   <div className="text-xs mt-1" style={{ color: uiTheme.textMuted }}>{t('export.qualityHint')}</div>
                 </div>
                 <div className="rounded-full px-3 py-1 text-xs font-medium" style={{ backgroundColor: rgba(secondaryThemeColor, isDarkMode ? 0.18 : 0.09), color: secondaryTextColor }}>
                   {exportQuality}
                 </div>
               </div>

                <div className="flex gap-2">
                  {(['fast', 'balance', 'high'] as const).map((quality) => (
                   <button
                     key={quality}
                     type="button"
                     aria-pressed={exportQuality === quality}
                     onClick={() => onQualityChange?.(quality)}
                     disabled={isExporting}
                     className="flex-1 rounded-xl px-3 py-2.5 text-xs font-medium transition-colors disabled:cursor-not-allowed disabled:opacity-50"
                     style={{
                       backgroundColor: exportQuality === quality ? rgba(secondaryThemeColor, 0.18) : rgba(themeColor, isDarkMode ? 0.08 : 0.04),
                       color: exportQuality === quality ? secondaryTextColor : uiTheme.text,
                       border: `1px solid ${exportQuality === quality ? rgba(secondaryThemeColor, 0.24) : uiTheme.border}`
                     }}
                   >
                     {t(`export.quality${quality.charAt(0).toUpperCase()}${quality.slice(1)}`)}
                   </button>
                  ))}
                 </div>

                  <div className="mt-3">
                    <div className="text-xs font-medium mb-1" style={{ color: uiTheme.text }}>{t('export.hardware')}</div>
                   <div className="grid grid-cols-3 gap-2">
                     {(['auto', 'gpu', 'cpu'] as const).map((mode) => (
                       <button
                         key={mode}
                         type="button"
                         aria-pressed={exportHardware === mode}
                         onClick={() => onHardwareChange?.(mode)}
                         disabled={isExporting}
                         className="rounded-xl px-2.5 py-2 text-xs font-medium transition-colors disabled:cursor-not-allowed disabled:opacity-50"
                         style={{
                           backgroundColor: exportHardware === mode ? rgba(secondaryThemeColor, 0.18) : rgba(themeColor, isDarkMode ? 0.08 : 0.04),
                           color: exportHardware === mode ? secondaryTextColor : uiTheme.text,
                           border: `1px solid ${exportHardware === mode ? rgba(secondaryThemeColor, 0.24) : uiTheme.border}`
                         }}
                       >
                         {t(`export.hardware.${mode}`)}
                       </button>
                     ))}
                    </div>
                    <div className="text-[0.6875rem] mt-1" style={{ color: uiTheme.textMuted }}>{t('export.hardwareHint')}</div>
                  </div>

                  <div className="mt-3 rounded-2xl border px-3 py-3" style={{ borderColor: uiTheme.border, backgroundColor: rgba(themeColor, isDarkMode ? 0.06 : 0.03) }}>
                    <label className="flex items-start gap-3 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={exportParallelSegments}
                        onChange={(event) => onExportParallelSegmentsChange?.(event.target.checked)}
                        disabled={isExporting}
                        className="mt-0.5 h-4 w-4 rounded border"
                        style={{ accentColor: secondaryThemeColor }}
                      />
                      <div>
                        <div className="text-xs font-medium" style={{ color: uiTheme.text }}>{t('export.parallelSegments')}</div>
                        <div className="text-[0.6875rem] mt-1" style={{ color: uiTheme.textMuted }}>{t('export.parallelSegmentsHint')}</div>
                      </div>
                    </label>
                  </div>

                  <div className="mt-3">
                    <div className="text-xs font-medium mb-1" style={{ color: uiTheme.text }}>{t('export.format')}</div>
                    <div className="grid grid-cols-3 gap-2">
                      {(['mp4', 'webm-alpha', 'mov-alpha'] as const).map((format) => {
                        const tooltipKey = format === 'mov-alpha'
                          ? 'export.format.mov-alpha.tip'
                          : format === 'webm-alpha'
                            ? 'export.format.webm-alpha.tip'
                            : 'export.format.mp4.tip';
                        return (
                          <Tooltip
                            key={format}
                            content={t(tooltipKey)}
                            placement="top"
                            width={260}
                            backgroundColor={isDarkMode ? 'rgba(17, 24, 39, 0.82)' : 'rgba(255, 255, 255, 0.9)'}
                            borderColor={rgba(secondaryThemeColor, 0.24)}
                            textColor={uiTheme.text}
                            className="block"
                          >
                            <button
                              type="button"
                              aria-pressed={exportFormat === format}
                              onClick={() => onExportFormatChange?.(format)}
                              disabled={isExporting}
                              className="w-full rounded-xl px-2.5 py-2 text-xs font-medium transition-colors disabled:cursor-not-allowed disabled:opacity-50"
                              style={{
                                backgroundColor: exportFormat === format ? rgba(secondaryThemeColor, 0.18) : rgba(themeColor, isDarkMode ? 0.08 : 0.04),
                                color: exportFormat === format ? secondaryTextColor : uiTheme.text,
                                border: `1px solid ${exportFormat === format ? rgba(secondaryThemeColor, 0.24) : uiTheme.border}`
                              }}
                            >
                              {t(`export.format.${format}`)}
                            </button>
                          </Tooltip>
                        );
                      })}
                    </div>
                    <div className="text-[0.6875rem] mt-1" style={{ color: uiTheme.textMuted }}>{t('export.formatHint')}</div>
                  </div>

                  <div className="mt-3 rounded-2xl border px-3 py-3" style={{ borderColor: uiTheme.border, backgroundColor: rgba(themeColor, isDarkMode ? 0.06 : 0.03) }}>
                    <label className="flex items-start gap-3 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={exportLogEnabled}
                        onChange={(event) => onExportLogEnabledChange?.(event.target.checked)}
                        disabled={isExporting}
                        className="mt-0.5 h-4 w-4 rounded border"
                        style={{ accentColor: secondaryThemeColor }}
                      />
                      <div>
                        <div className="text-xs font-medium" style={{ color: uiTheme.text }}>{t('export.logEnabled')}</div>
                        <div className="text-[0.6875rem] mt-1" style={{ color: uiTheme.textMuted }}>{t('export.logEnabledHint')}</div>
                        <button
                          type="button"
                          onClick={() => void onOpenExportLogDirectory?.()}
                          disabled={isExporting || !window.electron}
                          className="text-[0.6875rem] mt-1 font-mono break-all underline-offset-2 disabled:opacity-50"
                          style={{ color: secondaryTextColor, textDecoration: 'underline' }}
                        >
                          {t('export.logPath')}: `~/.config/pomchat/export-logs/`
                        </button>
                      </div>
                    </label>
                  </div>
                </section>

              {window.electron && renderCacheInfo ? (
                <section className="rounded-2xl border p-4" style={{ borderColor: rgba(secondaryThemeColor, 0.2), backgroundColor: rgba(secondaryThemeColor, isDarkMode ? 0.08 : 0.04) }}>
                  <div className="mb-2 text-sm font-medium" style={{ color: uiTheme.text }}>{t('export.cacheSectionTitle')}</div>
                  <div className="space-y-2 text-xs" style={{ color: uiTheme.textMuted }}>
                    <div className="rounded-xl border p-2" style={{ borderColor: uiTheme.border }}>
                      <div className="font-medium" style={{ color: uiTheme.text }}>{t('export.cacheRemoteAssets')}</div>
                      <div className="font-mono break-all mt-1">{renderCacheInfo.remoteAssets.path}</div>
                      <div className="mt-1">{t('export.cacheStats', { files: renderCacheInfo.remoteAssets.files, size: formatBytes(renderCacheInfo.remoteAssets.bytes) })}</div>
                      <div className="mt-1 text-[0.6875rem]" style={{ color: uiTheme.textMuted }}>{t('export.cacheRemoteAssetsWarning')}</div>
                      <div className="mt-2 flex flex-wrap gap-2">
                        <button
                          type="button"
                          disabled={isExporting}
                          onClick={() => void onClearRenderCache?.('remote-assets')}
                          className="inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs border disabled:opacity-50"
                          style={{ borderColor: `${secondaryThemeColor}55`, color: secondaryTextColor, backgroundColor: `${secondaryThemeColor}12` }}
                        >
                          <Trash2 size={12} />
                          {t('export.clearRemoteAssetsCache')}
                        </button>
                        <button
                          type="button"
                          disabled={isExporting || !onCopyRemoteAssetsToProject}
                          onClick={() => void onCopyRemoteAssetsToProject?.()}
                          className="inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs border disabled:opacity-60 disabled:cursor-not-allowed"
                          style={primaryActionStyle}
                        >
                          <FolderOpen size={12} />
                          {t('global.copyRemoteAssetsToProject')}
                        </button>
                      </div>
                    </div>

                    <div className="rounded-xl border p-2" style={{ borderColor: uiTheme.border }}>
                      <div className="font-medium" style={{ color: uiTheme.text }}>{t('export.cacheRemotionTemp')}</div>
                      <div className="font-mono break-all mt-1">{renderCacheInfo.remotionTemp.path}</div>
                      <div className="mt-1">{t('export.cacheStats', { files: renderCacheInfo.remotionTemp.files, size: formatBytes(renderCacheInfo.remotionTemp.bytes) })}</div>
                      <button
                        type="button"
                        disabled={isExporting}
                        onClick={() => void onClearRenderCache?.('remotion-temp')}
                        className="mt-2 inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs border disabled:opacity-50"
                        style={{ borderColor: `${secondaryThemeColor}55`, color: secondaryTextColor, backgroundColor: `${secondaryThemeColor}12` }}
                      >
                        <Trash2 size={12} />
                        {t('export.clearRemotionTempCache')}
                      </button>
                    </div>
                  </div>
                </section>
              ) : null}
            </div>

           <section className="rounded-[24px] border p-4 flex flex-col" style={{ borderColor: uiTheme.border, background: `linear-gradient(180deg, ${rgba(secondaryThemeColor, isDarkMode ? 0.14 : 0.08)} 0%, ${uiTheme.panelBgSubtle} 100%)` }}>
             {/* Filename Template Section - at the top */}
             <div className="mb-5 flex items-start justify-between gap-3">
               <div className="min-w-0 flex-1">
                 <div className="text-sm font-medium">{t('export.filenameTemplate')}</div>
                 <div className="text-xs mt-1" style={{ color: uiTheme.textMuted }}>{t('export.filenameTemplateHint')}</div>
               </div>
               <button
                 type="button"
                 onClick={() => onFilenameEditorModeChange?.(filenameEditorMode === 'advanced' ? 'simple' : 'advanced')}
                 disabled={isExporting}
                 className="inline-flex shrink-0 whitespace-nowrap items-center gap-2 rounded-full px-3 py-1.5 text-xs font-medium transition-colors disabled:cursor-not-allowed disabled:opacity-50"
                 style={{
                   backgroundColor: rgba(secondaryThemeColor, isDarkMode ? 0.18 : 0.09),
                   color: uiTheme.text,
                   border: `1px solid ${rgba(uiTheme.text, 0.32)}`,
                 }}
               >
                 <ArrowLeftRight size={14} aria-hidden="true" />
                 {filenameEditorMode === 'advanced' ? t('export.filenameModeAdvanced') : t('export.filenameModeSimple')}
               </button>
             </div>

             <div className="mb-5 rounded-2xl border p-4" style={{ borderColor: uiTheme.border, backgroundColor: rgba(secondaryThemeColor, isDarkMode ? 0.08 : 0.05) }}>
                {filenameEditorMode === 'simple' ? (
                  <div className="space-y-3">
                    <div className="grid gap-2 md:grid-cols-2">
                      {simpleTemplates.map((template) => {
                        const example = buildFilenamePreview(projectTitle, exportFormat, template, 'simple', '', previewNow);
                        const templateButton = (
                          <button
                            type="button"
                            aria-pressed={filenameTemplate === template}
                            onClick={() => onFilenameTemplateChange?.(template)}
                            disabled={isExporting}
                            className="relative w-full rounded-xl px-3 py-2.5 text-xs font-medium transition-colors disabled:cursor-not-allowed disabled:opacity-50"
                            style={{
                              backgroundColor: filenameTemplate === template ? rgba(secondaryThemeColor, 0.2) : uiTheme.inputBg,
                              color: uiTheme.text,
                              border: `1px solid ${filenameTemplate === template ? rgba(uiTheme.text, 0.55) : uiTheme.border}`
                            }}
                          >
                            {filenameTemplate === template && <Check aria-hidden="true" size={14} className="mr-1 inline-block" />}
                            {t(`export.filenameTemplate${template.charAt(0).toUpperCase()}${template.slice(1)}`)}
                          </button>
                        );

                        return (
                          <Tooltip key={template} content={example} placement="top" width={220} backgroundColor={isDarkMode ? 'rgba(17, 24, 39, 0.78)' : 'rgba(255, 255, 255, 0.78)'} borderColor={rgba(secondaryThemeColor, 0.24)} textColor={uiTheme.text} className="block">
                            {templateButton}
                          </Tooltip>
                        );
                      })}
                    </div>

                    <div>
                      <div className="mb-2 text-[0.6875rem] font-medium" style={{ color: uiTheme.textMuted }}>{t('export.customFilenameDirect')}</div>
                      <input
                        value={localCustomFilename}
                        onChange={(event) => {
                          setLocalCustomFilename(event.target.value);
                          onFilenameTemplateChange?.('custom');
                          onCustomFilenameChange?.(event.target.value);
                        }}
                        disabled={isExporting}
                        className="w-full rounded-xl border px-3 py-2 text-sm outline-none transition-colors disabled:cursor-not-allowed disabled:opacity-60"
                        style={{
                          backgroundColor: uiTheme.inputBg,
                          borderColor: filenameTemplate === 'custom' ? rgba(themeColor, 0.24) : uiTheme.border,
                          color: uiTheme.text,
                        }}
                        placeholder={t('export.customFilenameSimplePlaceholder')}
                      />
                    </div>
                  </div>
                ) : (
                  <div className="space-y-3">
                    <input
                      value={localCustomFilename}
                      onChange={(event) => {
                        setLocalCustomFilename(event.target.value);
                        onCustomFilenameChange?.(event.target.value);
                      }}
                      disabled={isExporting}
                      className="w-full rounded-xl border px-3 py-2 text-sm outline-none transition-colors disabled:cursor-not-allowed disabled:opacity-60"
                      style={{ backgroundColor: uiTheme.inputBg, borderColor: rgba(themeColor, 0.24), color: uiTheme.text }}
                      placeholder={t('export.customFilenamePlaceholder')}
                    />
                    <div className="rounded-xl border p-3" style={{ borderColor: rgba(secondaryThemeColor, 0.18), backgroundColor: rgba(secondaryThemeColor, isDarkMode ? 0.08 : 0.04) }}>
                      <div className="mb-2 text-[0.6875rem] font-medium" style={{ color: uiTheme.textMuted }}>{t('export.filenameVariables')}</div>
                      <div className="flex flex-wrap gap-2">
                        {['{$ProjectName}', '{$yyyy-mm-dd}', '{$HH-mm-ss}', '{$Unix}'].map((token) => (
                          <button
                            key={token}
                            type="button"
                            onClick={() => {
                              const nextValue = `${localCustomFilename}${token}`;
                              setLocalCustomFilename(nextValue);
                              onCustomFilenameChange?.(nextValue);
                            }}
                            disabled={isExporting}
                            className="rounded-full px-2.5 py-1 text-[0.6875rem] font-mono transition-colors disabled:cursor-not-allowed disabled:opacity-50"
                            style={{ backgroundColor: rgba(secondaryThemeColor, isDarkMode ? 0.16 : 0.08), color: uiTheme.text, border: `1px solid ${uiTheme.border}` }}
                          >
                            {token}
                          </button>
                        ))}
                      </div>
                    </div>
                  </div>
                )}

                <div className="rounded-xl border px-3 py-2.5" style={{ borderColor: rgba(secondaryThemeColor, 0.2), backgroundColor: rgba(themeColor, isDarkMode ? 0.08 : 0.04) }}>
                  <div className="text-[0.6875rem] font-medium" style={{ color: uiTheme.textMuted }}>{t('export.filenamePreview')}</div>
                  <div className="mt-1 font-mono text-sm break-all">{filenamePreview}</div>
                </div>
              </div>

             <ExportProgressPanel
               canExport={exportSpan > 0}
               language={language}
               isDarkMode={isDarkMode}
               themeColor={themeColor}
               secondaryThemeColor={secondaryThemeColor}
               isExporting={isExporting}
               exportSucceeded={exportSucceeded}
               exportFormat={exportFormat}
               outputPath={outputPath}
               statusMessage={statusMessage}
               onCancelExport={onCancelExport}
               onClose={onClose}
               onStartExport={onStartExport}
               onRevealOutput={onRevealOutput}
             />
           </section>
        </div>
      </div>
    </Dialog>
  );
});
