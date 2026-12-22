import { isNumberEditing } from './utils/inputSession';
import { handleAvatarError } from './utils/avatarFallback';
import { clampWaveformZoom } from './utils/waveformZoom';
import { Toast, type ToastType } from './components/ui/Toast';
import { Dialog } from './components/ui/Dialog';
import { SettingsDialogPanel } from './components/ui/SettingsDialogPanel';
import { hasOpenDialog } from './utils/dialogStack';
import { runThemeColorTransition } from './utils/themeTransition';
import { flushSync } from 'react-dom';
/* eslint-disable @typescript-eslint/no-explicit-any */
/* eslint-disable react-hooks/exhaustive-deps */
import React, { useState, useEffect, useRef, useCallback, useLayoutEffect, useMemo } from 'react';
import { SettingsPanel } from './components/SettingsPanel';
import { PlayerControls } from './components/PlayerControls';
import { SubtitlePanel } from './components/SubtitlePanel';
import { MenuBar } from './components/MenuBar';
import { WelcomeScreen } from './components/WelcomeScreen';
import { AssImportModal } from './components/AssImportModal';
import { ExportModal } from './components/ExportModal';
import { AboutModal, type UpdateCheckResult } from './components/AboutModal';
import { StyleManagerModal } from './components/StyleManagerModal';
import { BubbleSnapshotModal } from './components/BubbleSnapshotModal';
import { ChatAnnotationBubble, ChatMessageBubble, computeInterruptedMessageRows, computeSimpleMessageRows, extractMarkdownImageLinks, getActiveBubbleItems, replaceMarkdownImageLinkSrcAt, replaceMarkdownImageLinkSrcs } from './components/chat/SharedChatBubbles';
import { getBubbleAnimationWindow, getBubbleMotionState } from './components/chat/SharedChatBubbles';
import { HistoryController, MediaUrlRegistry, usesNativeTextUndo } from './history/HistoryController';
import { useLiveState } from './hooks/useLiveState';
import { useAssSubtitle, parseSubtitleSource } from './hooks/useAssSubtitle';
import { translate, type Language } from './i18n';
import { createThemeTokens, getScrollbarColors, getSecondaryThemeColor, getSecondaryTextColor, rgba } from './theme';
import { buildFontFaceCss, createFontPresetFamilyName, findMatchingFontPresetId, formatFontFamilyValue, replaceFontPresetFamilyReferences, withCjkFontFallback, type FontPresetMap } from './fontPresets';
import { PanelLeftClose, PanelLeftOpen, PanelRightClose, PanelRightOpen, Redo2, Settings, Undo2, X } from 'lucide-react';
import { PreviewControls } from './components/PreviewControls';
import { Tooltip } from './components/ui/Tooltip';
import type { BackgroundSlideItem } from './remotion/types';
import { AudioVizAsset } from './remotion/AudioVizAsset';
import {
  AUDIO_VIZ_DEFAULT_ALIGNMENT,
  AUDIO_VIZ_DEFAULT_COLOR,
  AUDIO_VIZ_DEFAULT_COLORS,
  AUDIO_VIZ_DEFAULT_MODE,
  AUDIO_VIZ_MAX_COLORS,
  AUDIO_VIZ_MIN_COLORS,
  getAudioVizBounds,
} from './remotion/audioVizLayout';
import {
  AUDIO_VIZ_BAR_LIMITS,
  AUDIO_VIZ_GAIN_LIMITS,
  AUDIO_VIZ_SAMPLE_RATE,
  AUDIO_VIZ_SMOOTHING_LIMITS,
  decodeAudioVizGrid,
  type AudioVizGrid,
} from './remotion/audioVizGrid';
import { buildAudioVizGridAsync } from './remotion/audioVizAnalysis';
import { getTextAssetLayout, getTextAssetSvgMetrics } from './remotion/textAssetLayout';
import { buildAssContent } from './assExport';
import './App.css';
import { useBiliupActions } from './components/BiliupContext';
import { isProjectAssetResource } from './utils/projectResources';
import { setExportProgressSnapshot } from './exportProgressStore';
import { DEFAULT_EXPORT_PREFERENCES, readExportPreferences, type ExportPreferences } from './utils/exportPreferences';

const LIGHT_THEME_DEFAULT = '#9ca4b8';
const DARK_THEME_DEFAULT = '#545454';
const SECONDARY_THEME_DEFAULT = '#ed7e96';
const THEME_COLOR_VALUES = ['#545454', '#ed7e96', '#e7d600', '#01b7ee', '#485ec6', '#ff5800', '#a764a1', '#d71c30', '#83c36e', '#9ca4b8', '#36b583', '#aaa898', '#f8c9c4'];
const MESSAGE_FALLBACK_COUNT = 32;
const HISTORY_LIMIT = 80;
const guessAudioMimeType = (filePath: string) => {
  const lower = (filePath || '').toLowerCase();
  if (lower.endsWith('.mp3')) return 'audio/mpeg';
  if (lower.endsWith('.wav')) return 'audio/wav';
  if (lower.endsWith('.aac') || lower.endsWith('.adts')) return 'audio/aac';
  if (lower.endsWith('.m4a')) return 'audio/mp4';
  if (lower.endsWith('.flac')) return 'audio/flac';
  if (lower.endsWith('.ogg')) return 'audio/ogg';
  if (lower.endsWith('.opus')) return 'audio/opus';
  return 'application/octet-stream';
};

const AUDIO_EXTENSIONS = ['mp3', 'wav', 'aac', 'adts', 'm4a', 'flac', 'ogg', 'opus'];
const AUDIO_IMPORT_EXTENSIONS = [...AUDIO_EXTENSIONS, 'mp4', 'webm', 'mov', 'mkv'];
const AUDIO_IMPORT_ACCEPT = ['audio/*', 'video/*', ...AUDIO_IMPORT_EXTENSIONS.map(ext => `.${ext}`)].join(',');
const hasAudioExtension = (name: string) => AUDIO_EXTENSIONS.some(ext => name.toLowerCase().endsWith(`.${ext}`));

type ImportedPresetCollections = {
  imported: Record<string, any>;
  importedAnnotations: Record<string, any>;
  speakerCount: number;
};

const cloneImportedPresetValue = <T,>(value: T): T => JSON.parse(JSON.stringify(value));

const normalizeImportedPresetValue = (value: any) => {
  const source = value && typeof value === 'object' ? value : {};
  const style = Object.prototype.hasOwnProperty.call(source, 'style')
    ? source.style
    : source;
  return {
    style: cloneImportedPresetValue(style && typeof style === 'object' ? style : {}),
    avatar: typeof source.avatar === 'string' ? source.avatar : '',
    side: typeof source.side === 'string' ? source.side : 'left',
  };
};

const collectImportedPresets = (
  parsed: any,
  existing: Record<string, any>,
  existingAnnotationPresets: Record<string, any>,
): ImportedPresetCollections => {
  const imported: Record<string, any> = {};
  const importedAnnotations: Record<string, any> = {};
  const isObjectRecord = (value: any): value is Record<string, any> => Boolean(value && typeof value === 'object' && !Array.isArray(value));
  const addPreset = (
    target: Record<string, any>,
    existingTarget: Record<string, any>,
    requestedName: string,
    value: any,
  ) => {
    const baseName = (typeof requestedName === 'string' ? requestedName : String(requestedName ?? '')).trim() || 'Preset';
    let presetName = baseName;
    let counter = 2;
    while (existingTarget[presetName] || target[presetName]) {
      presetName = `${baseName} (${counter})`;
      counter += 1;
    }
    target[presetName] = normalizeImportedPresetValue(value);
  };

  const uiPresets = isObjectRecord(parsed?.ui?.presets) ? parsed.ui.presets : null;
  const uiAnnotationPresets = isObjectRecord(parsed?.ui?.annotationPresets) ? parsed.ui.annotationPresets : null;
  const hasUiPresets = Boolean(uiPresets && Object.keys(uiPresets).length > 0);
  const hasUiAnnotationPresets = Boolean(uiAnnotationPresets && Object.keys(uiAnnotationPresets).length > 0);

  if (uiPresets) {
    Object.entries(uiPresets).forEach(([presetName, presetValue]) => {
      addPreset(imported, existing, presetName, presetValue);
    });
  }
  if (uiAnnotationPresets) {
    Object.entries(uiAnnotationPresets).forEach(([presetName, presetValue]) => {
      addPreset(importedAnnotations, existingAnnotationPresets, presetName, presetValue);
    });
  }

  const annotations = isObjectRecord(parsed?.annotations) ? parsed.annotations : null;
  const hasAnnotations = Boolean(annotations && Object.keys(annotations).length > 0);
  const speakers = isObjectRecord(parsed?.speakers) ? parsed.speakers : null;
  if (speakers) {
    Object.entries(speakers).forEach(([speakerKey, speaker]: [string, any]) => {
      const isAnnotation = speakerKey === 'ANNOTATION' || speaker?.type === 'annotation';
      if (isAnnotation) {
        if (!hasUiAnnotationPresets && !hasAnnotations) {
          addPreset(importedAnnotations, existingAnnotationPresets, speaker?.name || speakerKey, speaker);
        }
        return;
      }
      // A project file stores actual speakers here. If it also contains the
      // optional UI preset collection, that collection is the canonical source.
      if (!hasUiPresets) {
        addPreset(imported, existing, speaker?.name || speakerKey, speaker);
      }
    });
  }

  if (annotations && !hasUiAnnotationPresets) {
    Object.entries(annotations).forEach(([presetName, presetValue]) => {
      addPreset(importedAnnotations, existingAnnotationPresets, presetName, presetValue);
    });
  }

  const hasStructuredSource = Boolean(
    uiPresets || uiAnnotationPresets || speakers || annotations,
  );
  if (isObjectRecord(parsed) && !hasStructuredSource) {
    Object.entries(parsed).forEach(([presetName, presetValue]) => {
      addPreset(imported, existing, presetName, presetValue);
    });
  }

  return {
    imported,
    importedAnnotations,
    speakerCount: speakers ? Object.keys(speakers).length : 0,
  };
};

type HistorySnapshot = {
  config: any;
  subtitles: any[];
  webAssContent: string | null;
  webAudioObjectUrl: string;
  exportHardware: 'auto' | 'gpu' | 'cpu';
  filenameDrafts: { simple: string; advanced: string };
  exportRange: { start: number; end: number };
  exportRangeTouched: boolean;
  exportQuality: 'fast' | 'balance' | 'high';
  exportParallelSegments: boolean;
  exportFormat: 'mp4' | 'mov-alpha' | 'webm-alpha';
  exportLogEnabled: boolean;
  filenameTemplate: 'default' | 'timestamp' | 'unix' | 'custom';
  customFilename: string;
  persistedCustomFilename: string;
};

type ProjectLifecycleToken = {
  epoch: number;
  projectPath: string | null;
};

type ProjectResourceOperationToken = ProjectLifecycleToken & {
  revision: number;
  projectLoadRequestId: number;
};

type ImportAssData = {
  path: string;
  content: string;
  lifecycle: ProjectLifecycleToken;
  revision: number;
};

type SpeakerReplaceDialogState = {
  speakerKey: string;
  replacementKey: string;
  affectedCount: number;
};

type SpeakerImportConflictAction = 'overwrite' | 'duplicate' | 'skip';

type SpeakerImportConflict = {
  sourceKey: string;
  targetKey: string;
  sourceSpeaker: any;
  existingSpeaker: any;
  action: SpeakerImportConflictAction;
  changedFields: string[];
};

type ImportProjectSettingsSelection = {
  speakers: boolean;
  layout: {
    dimensions: boolean;
    fps: boolean;
    chatLayout: boolean;
  };
  background: {
    image: boolean;
    fit: boolean;
    blur: boolean;
    brightness: boolean;
  };
};

type ImportProjectSettingsDialogState = {
  sourcePath: string;
  lifecycle: ProjectLifecycleToken;
  revision: number;
  importedConfig: any;
  conflicts: SpeakerImportConflict[];
  templates: Array<{ slide: BackgroundSlideItem; missingImage: boolean; selected: boolean }>;
  selection: ImportProjectSettingsSelection;
};

type ProjectResourceEntry = {
  id: string;
  label: string;
  value: string;
  kind: 'file' | 'url';
};

type MissingProjectResource = ProjectResourceEntry & {
  replacement: string;
  resolvedValue: string;
};

type UpdatedProjectResource = ProjectResourceEntry & {
  nextValue: string;
};

type ProjectResourceCheckDialogState = {
  filePath: string;
  originalContent: string;
  config: any;
  missing: MissingProjectResource[];
  updated: UpdatedProjectResource[];
  loadToken: ProjectResourceOperationToken;
};

type UnsavedProjectDialogState = {
  title: string;
  description: string;
};

type ProjectResourceFileType = 'audio' | 'subtitle' | 'image' | 'video' | 'font' | 'media';

type RenderCacheInfo = {
  remoteAssets: { path: string; files: number; bytes: number };
  presetAvatars?: { path: string; files: number; bytes: number };
  remotionTemp: { path: string; entries: string[]; files: number; bytes: number };
};

// Web-only local storage key
const STORAGE_KEY = 'pomchat_config';
const DEFAULT_I18N_LANGUAGE: Language = 'en';

const DEFAULT_BUBBLE_STYLE = {
  bgColor: '#2563eb',
  textColor: '#ffffff',
  nameColor: '#ffffff',
  nameStrokeWidth: 0,
  nameStrokeColor: '#000000',
  borderRadius: 28,
  opacity: 0.9,
  borderWidth: 0,
  avatarBorderColor: '#ffffff',
  avatarBorderWidth: 4,
  borderColor: '#ffffff',
  borderOpacity: 1,
  margin: 14,
  paddingX: 20,
  paddingY: 12,
  shadowSize: 1,
  fontFamily: 'system-ui',
  fontSize: 30,
  fontWeight: 'normal',
  trackIndex: 1,
  trackPaddingLeft: 5,
  trackPaddingRight: 5,
};

const DEFAULT_CHAT_LAYOUT = {
  paddingTop: 0,
  paddingBottom: 40,
  paddingX: 48,
  paddingLeft: 48,
  paddingRight: 48,
  bubbleScale: 1.5,
  bubbleMaxWidthPercent: 70,
  bubbleLineHeight: 1.35,
  avatarSize: 80,
  speakerNameSize: 22,
  timestampFontFamily: 'ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace',
  timestampSize: 16,
  timestampColor: '#FFFFFFA6',
  animationStyle: 'rise',
  animationDuration: 0.2,
  maxVisibleBubbles: 15,
  showAvatar: true,
  showSpeakerName: true,
  showTimestamp: true,
  interruptionEnabled: false,
  showMeta: true,
  compactMode: false,
  compactSpacing: 14,
  independentTracksEnabled: false,
  trackCount: 1,
};

const DEFAULT_UI_CONFIG = {
  isDarkMode: true,
  themeColor: DARK_THEME_DEFAULT,
  secondaryThemeColor: SECONDARY_THEME_DEFAULT,
  autoSaveProject: false,
  projectAssetsCacheEnabled: false,
  proxy: '',
  settingsPosition: 'right' as 'left' | 'right',
  uiFontScale: 1,
  audioVolume: 0.8,
  waveformZoomLevel: 50,
  exportFilenameEditorMode: 'simple' as 'simple' | 'advanced',
  exportPreferences: { ...DEFAULT_EXPORT_PREFERENCES },
  subtitlePanelCompactMode: true,
  recentProject: null as string | null,
  recentProjects: [] as string[],
  bubbleSnapshotBackgroundMode: 'project' as 'project' | 'transparent' | 'solid' | 'custom-image',
  bubbleSnapshotBackgroundColor: '#0F172A',
  bubbleSnapshotCustomBackgroundImage: '',
  bubbleSnapshotBackgroundImageSizing: 'fit-width' as 'fit-width' | 'tile',
  bubbleSnapshotTileAlign: 'center' as 'left' | 'center' | 'right',
  bubbleSnapshotBackgroundBlur: 8,
  bubbleSnapshotBackgroundBrightness: 1,
  bubbleSnapshotSidePadding: 40,
  bubbleSnapshotBubbleWidthPercent: 70,
  bubbleSnapshotExportScale: 1,
  playbackPositions: {} as Record<string, number>,
  presets: {} as Record<string, any>,
  annotationPresets: {} as Record<string, any>,
  fontPresets: {} as FontPresetMap
};

type SubtitleFormat = 'ass' | 'srt' | 'lrc';

const DEFAULT_PROJECT_CONFIG = {
  projectId: 'pomchat-project',
  projectTitle: 'PomChat Project',
  fps: 60,
  dimensions: { width: 1920, height: 1080 },
  chatLayout: { ...DEFAULT_CHAT_LAYOUT },
  background: {
    image: 'https://images.unsplash.com/photo-1579546929518-9e396f3cc809?auto=format&fit=crop&w=1920&q=80',
    blur: 8,
    brightness: 1,
    fit: 'contain',
    position: 'center',
    slides: [] as BackgroundSlideItem[]
  },
  audioPath: '',
  assPath: '',
  subtitleFormat: 'ass' as SubtitleFormat,
  exportRange: { start: 0, end: 0 },
  exportRangeCustomized: false,
  exportHardware: 'auto' as 'auto' | 'gpu' | 'cpu',
  exportConcurrency: null as number | null,
  exportParallelSegments: false,
  exportFormat: 'mp4' as 'mp4' | 'mov-alpha' | 'webm-alpha',
  exportLogEnabled: true,
  content: [] as any[],
  speakers: {
    A: {
      name: translate(DEFAULT_I18N_LANGUAGE, 'defaults.speakerA'),
      avatar: 'https://api.dicebear.com/7.x/adventurer/svg?seed=A',
      side: 'left',
      style: {
        ...DEFAULT_BUBBLE_STYLE,
        bgColor: '#2563eb',
        textColor: '#ffffff',
        nameColor: '#ffffff'
      }
    },
    B: {
      name: translate(DEFAULT_I18N_LANGUAGE, 'defaults.speakerB'),
      avatar: 'https://api.dicebear.com/7.x/adventurer/svg?seed=B',
      side: 'right',
      style: {
        ...DEFAULT_BUBBLE_STYLE,
        bgColor: '#f3f4f6',
        textColor: '#111827',
        nameColor: '#ffffff'
      }
    },
    ANNOTATION: {
      name: translate(DEFAULT_I18N_LANGUAGE, 'defaults.annotationSpeaker'),
      avatar: '',
      side: 'center',
      type: 'annotation',
      style: {
        ...DEFAULT_BUBBLE_STYLE,
        bgColor: '#111827',
        textColor: '#ffffff',
        borderRadius: 28,
        annotationBorderRadius: 28,
        paddingX: 24,
        paddingY: 12,
        maxWidth: 720,
        fontSize: 24,
        annotationPosition: 'bottom',
        annotationAlign: 'center',
        annotationTextAlign: 'center',
        annotationMarginX: 0,
        annotationFollowGlobalPadding: true,
      }
    }
  }
};

const makeFontPresetId = () => `font-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;

const sanitizeImportedAssContent = (content: string) => {
  const lines = content.split(/\r?\n/);
  const sanitizedLines = lines.filter((line) => {
    if (!line.startsWith('Dialogue:')) {
      return true;
    }

    const parts = line.split(',');
    if (parts.length < 10) {
      return true;
    }

    const text = parts.slice(9).join(',').replace(/\\N/g, '\n').trim();
    return text.length > 0;
  });

  return sanitizedLines.join('\n');
};

const sanitizeProjectConfig = (parsed: any) => {
  const parsedExportRange = parsed?.exportRange;
  const legacyPaddingX = parsed?.chatLayout?.paddingX;
  const merged = {
    ...DEFAULT_PROJECT_CONFIG,
    ...parsed,
    exportRange: {
      start: typeof parsedExportRange?.start === 'number' && Number.isFinite(parsedExportRange.start)
        ? parsedExportRange.start
        : DEFAULT_PROJECT_CONFIG.exportRange.start,
      end: typeof parsedExportRange?.end === 'number' && Number.isFinite(parsedExportRange.end)
        ? parsedExportRange.end
        : DEFAULT_PROJECT_CONFIG.exportRange.end,
    },
    exportRangeCustomized: parsed?.exportRangeCustomized === true,
    dimensions: { ...DEFAULT_PROJECT_CONFIG.dimensions, ...(parsed?.dimensions || {}) },
    content: Array.isArray(parsed?.content)
      ? parsed.content.map((item: any) => ({
          ...item,
          clearBubblesBefore: item?.clearBubblesBefore === true,
        }))
      : DEFAULT_PROJECT_CONFIG.content,
    chatLayout: {
      ...DEFAULT_CHAT_LAYOUT,
      ...DEFAULT_PROJECT_CONFIG.chatLayout,
      ...(parsed?.chatLayout || {}),
      paddingLeft: parsed?.chatLayout?.paddingLeft ?? legacyPaddingX ?? (DEFAULT_PROJECT_CONFIG.chatLayout as any)?.paddingLeft ?? DEFAULT_PROJECT_CONFIG.chatLayout?.paddingX ?? DEFAULT_CHAT_LAYOUT.paddingLeft,
      paddingRight: parsed?.chatLayout?.paddingRight ?? legacyPaddingX ?? (DEFAULT_PROJECT_CONFIG.chatLayout as any)?.paddingRight ?? DEFAULT_PROJECT_CONFIG.chatLayout?.paddingX ?? DEFAULT_CHAT_LAYOUT.paddingRight
    },
    background: {
      ...DEFAULT_PROJECT_CONFIG.background,
      ...(parsed?.background || {}),
      slides: Array.isArray(parsed?.background?.slides)
        ? parsed.background.slides.map((slide: any, index: number) => ({
            id: typeof slide?.id === 'string' && slide.id ? slide.id : `slide-${index + 1}`,
            isTemplate: slide?.isTemplate === true,
            type: slide?.type === 'text' ? 'text' : slide?.type === 'audio-viz' ? 'audio-viz' : 'image',
            name: typeof slide?.name === 'string'
              ? slide.name
              : translate(
                DEFAULT_I18N_LANGUAGE,
                slide?.type === 'text' ? 'defaults.textAssetName' : slide?.type === 'audio-viz' ? 'defaults.audioVizAssetName' : 'defaults.imageAssetName',
                { index: index + 1 },
              ),
            image: typeof slide?.image === 'string' ? slide.image : '',
            text: typeof slide?.text === 'string' ? slide.text : translate(DEFAULT_I18N_LANGUAGE, 'project.defaultTextAssetContent'),
            start: typeof slide?.start === 'number' && Number.isFinite(slide.start) ? slide.start : 0,
            end: typeof slide?.end === 'number' && Number.isFinite(slide.end) ? slide.end : 3,
            fit: slide?.fit === 'contain' || slide?.fit === 'fill' ? slide.fit : 'cover',
            position: typeof slide?.position === 'string' ? slide.position : 'center',
            scale: typeof slide?.scale === 'number' && Number.isFinite(slide.scale) ? slide.scale : 1,
            offsetX: typeof slide?.offsetX === 'number' && Number.isFinite(slide.offsetX) ? slide.offsetX : 0,
            offsetY: typeof slide?.offsetY === 'number' && Number.isFinite(slide.offsetY) ? slide.offsetY : 0,
            rotation: typeof slide?.rotation === 'number' && Number.isFinite(slide.rotation) ? slide.rotation : 0,
            backgroundOrder: typeof slide?.backgroundOrder === 'number' && Number.isFinite(slide.backgroundOrder) ? slide.backgroundOrder : index,
            overlayOrder: typeof slide?.overlayOrder === 'number' && Number.isFinite(slide.overlayOrder) ? slide.overlayOrder : index,
            layer: slide?.layer === 'overlay' ? 'overlay' : 'background',
            inheritBackgroundFilters: slide?.inheritBackgroundFilters !== false,
            animationStyle: ['none', 'fade', 'rise', 'pop', 'slide', 'blur'].includes(slide?.animationStyle) ? slide.animationStyle : 'none',
            animationDuration: typeof slide?.animationDuration === 'number' && Number.isFinite(slide.animationDuration) ? slide.animationDuration : 0,
            opacity: typeof slide?.opacity === 'number' && Number.isFinite(slide.opacity) ? slide.opacity : 1,
            imageBorderColor: typeof slide?.imageBorderColor === 'string' ? slide.imageBorderColor : '#FFFFFF',
            imageBorderWidth: typeof slide?.imageBorderWidth === 'number' && Number.isFinite(slide.imageBorderWidth) ? slide.imageBorderWidth : 0,
            imageShadowColor: typeof slide?.imageShadowColor === 'string' ? slide.imageShadowColor : '#00000066',
            imageShadowSize: typeof slide?.imageShadowSize === 'number' && Number.isFinite(slide.imageShadowSize) ? slide.imageShadowSize : 0,
            textColor: typeof slide?.textColor === 'string' ? slide.textColor : '#FFFFFF',
            textStrokeColor: typeof slide?.textStrokeColor === 'string' ? slide.textStrokeColor : '#000000',
            textStrokeWidth: typeof slide?.textStrokeWidth === 'number' && Number.isFinite(slide.textStrokeWidth) ? slide.textStrokeWidth : 0,
            textShadowColor: typeof slide?.textShadowColor === 'string' ? slide.textShadowColor : '#00000088',
            textShadowSize: typeof slide?.textShadowSize === 'number' && Number.isFinite(slide.textShadowSize) ? slide.textShadowSize : 0,
            fontFamily: typeof slide?.fontFamily === 'string' ? slide.fontFamily : 'system-ui',
            fontSize: typeof slide?.fontSize === 'number' && Number.isFinite(slide.fontSize) ? slide.fontSize : 96,
            fontWeight: typeof slide?.fontWeight === 'string' ? slide.fontWeight : '700',
            textAlign: typeof slide?.textAlign === 'string' && ['left', 'center', 'right'].includes(slide.textAlign) ? slide.textAlign : 'center',
            audioVizMode: slide?.audioVizMode === 'energy' ? 'energy' : AUDIO_VIZ_DEFAULT_MODE,
            audioVizColorMode: slide?.audioVizColorMode === 'gradient' ? 'gradient' : 'solid',
            audioVizColor: typeof slide?.audioVizColor === 'string' && slide.audioVizColor ? slide.audioVizColor : AUDIO_VIZ_DEFAULT_COLOR,
            audioVizColors: (() => {
              const colors = Array.isArray(slide?.audioVizColors)
                ? slide.audioVizColors.filter((color: any) => typeof color === 'string' && color).slice(0, AUDIO_VIZ_MAX_COLORS)
                : [];
              return colors.length >= AUDIO_VIZ_MIN_COLORS ? colors : [...AUDIO_VIZ_DEFAULT_COLORS];
            })(),
            audioVizCornerStyle: slide?.audioVizCornerStyle === 'square' ? 'square' : 'rounded',
            audioVizAlignment: slide?.audioVizAlignment === 'center' ? 'center' : AUDIO_VIZ_DEFAULT_ALIGNMENT,
            audioVizBars: typeof slide?.audioVizBars === 'number' && Number.isFinite(slide.audioVizBars)
              ? Math.min(AUDIO_VIZ_BAR_LIMITS.max, Math.max(AUDIO_VIZ_BAR_LIMITS.min, Math.round(slide.audioVizBars)))
              : undefined,
            audioVizGain: typeof slide?.audioVizGain === 'number' && Number.isFinite(slide.audioVizGain)
              ? Math.min(AUDIO_VIZ_GAIN_LIMITS.max, Math.max(AUDIO_VIZ_GAIN_LIMITS.min, slide.audioVizGain))
              : undefined,
            audioVizSmoothing: typeof slide?.audioVizSmoothing === 'number' && Number.isFinite(slide.audioVizSmoothing)
              ? Math.min(AUDIO_VIZ_SMOOTHING_LIMITS.max, Math.max(AUDIO_VIZ_SMOOTHING_LIMITS.min, slide.audioVizSmoothing))
              : undefined,
            audioVizWidth: typeof slide?.audioVizWidth === 'number' && Number.isFinite(slide.audioVizWidth) && slide.audioVizWidth > 0 ? Math.round(slide.audioVizWidth) : undefined,
            audioVizHeight: typeof slide?.audioVizHeight === 'number' && Number.isFinite(slide.audioVizHeight) && slide.audioVizHeight > 0 ? Math.round(slide.audioVizHeight) : undefined,
            visible: slide?.visible === false ? false : true,
          }))
        : []
    },
    speakers: (() => {
      const parsedSpeakers = parsed?.speakers || {};
      const hasNonAnnotationSpeaker = Object.values(parsedSpeakers).some((s: any) => s?.type !== 'annotation');
      const baseSpeakers = hasNonAnnotationSpeaker
        ? { ANNOTATION: DEFAULT_PROJECT_CONFIG.speakers.ANNOTATION, ...parsedSpeakers }
        : { ...DEFAULT_PROJECT_CONFIG.speakers, ...parsedSpeakers };
      return Object.fromEntries(
        Object.entries(baseSpeakers).map(([speakerId, speaker]: [string, any]) => [
          speakerId,
          {
            ...speaker,
            showAvatar: speaker?.showAvatar !== false,
            style: {
              ...DEFAULT_BUBBLE_STYLE,
              ...(speaker?.style || {})
            }
          }
        ])
      );
    })(),
    ui: {
      ...DEFAULT_UI_CONFIG,
      ...(parsed?.ui || {}),
      themeColor: typeof parsed?.ui?.themeColor === 'string' && THEME_COLOR_VALUES.includes(parsed.ui.themeColor)
        ? parsed.ui.themeColor
        : DEFAULT_UI_CONFIG.themeColor,
      secondaryThemeColor: typeof parsed?.ui?.secondaryThemeColor === 'string' && THEME_COLOR_VALUES.includes(parsed.ui.secondaryThemeColor)
        ? parsed.ui.secondaryThemeColor
        : DEFAULT_UI_CONFIG.secondaryThemeColor,
      autoSaveProject: parsed?.ui?.autoSaveProject === true,
      projectAssetsCacheEnabled: parsed?.ui?.projectAssetsCacheEnabled === true,
      proxy: typeof parsed?.ui?.proxy === 'string' ? parsed.ui.proxy : '',
      settingsPosition: parsed?.ui?.settingsPosition === 'left' ? 'left' : 'right',
      uiFontScale: typeof parsed?.ui?.uiFontScale === 'number' && Number.isFinite(parsed.ui.uiFontScale) ? Math.max(0.8, Math.min(1.4, parsed.ui.uiFontScale)) : DEFAULT_UI_CONFIG.uiFontScale,
      audioVolume: typeof parsed?.ui?.audioVolume === 'number' && Number.isFinite(parsed.ui.audioVolume) ? Math.max(0, Math.min(1, parsed.ui.audioVolume)) : DEFAULT_UI_CONFIG.audioVolume,
      waveformZoomLevel: typeof parsed?.ui?.waveformZoomLevel === 'number' && Number.isFinite(parsed.ui.waveformZoomLevel) ? clampWaveformZoom(parsed.ui.waveformZoomLevel) : 50,
      exportFilenameEditorMode: readExportPreferences(parsed).filenameEditorMode,
      exportPreferences: readExportPreferences(parsed),
      subtitlePanelCompactMode: parsed?.ui?.subtitlePanelCompactMode !== false,
      recentProject: typeof parsed?.ui?.recentProject === 'string' ? parsed.ui.recentProject : null,
      recentProjects: Array.isArray(parsed?.ui?.recentProjects) ? parsed.ui.recentProjects.filter((item: unknown) => typeof item === 'string').slice(0, 10) : [],
      bubbleSnapshotBackgroundMode: parsed?.ui?.bubbleSnapshotBackgroundMode === 'transparent' || parsed?.ui?.bubbleSnapshotBackgroundMode === 'solid' || parsed?.ui?.bubbleSnapshotBackgroundMode === 'custom-image' ? parsed.ui.bubbleSnapshotBackgroundMode : DEFAULT_UI_CONFIG.bubbleSnapshotBackgroundMode,
      bubbleSnapshotBackgroundColor: typeof parsed?.ui?.bubbleSnapshotBackgroundColor === 'string' ? parsed.ui.bubbleSnapshotBackgroundColor : DEFAULT_UI_CONFIG.bubbleSnapshotBackgroundColor,
      bubbleSnapshotCustomBackgroundImage: typeof parsed?.ui?.bubbleSnapshotCustomBackgroundImage === 'string' ? parsed.ui.bubbleSnapshotCustomBackgroundImage : DEFAULT_UI_CONFIG.bubbleSnapshotCustomBackgroundImage,
      bubbleSnapshotBackgroundImageSizing: parsed?.ui?.bubbleSnapshotBackgroundImageSizing === 'tile' ? 'tile' : DEFAULT_UI_CONFIG.bubbleSnapshotBackgroundImageSizing,
      bubbleSnapshotTileAlign: parsed?.ui?.bubbleSnapshotTileAlign === 'left' || parsed?.ui?.bubbleSnapshotTileAlign === 'right' ? parsed.ui.bubbleSnapshotTileAlign : 'center',
      bubbleSnapshotBackgroundBlur: typeof parsed?.ui?.bubbleSnapshotBackgroundBlur === 'number' && Number.isFinite(parsed.ui.bubbleSnapshotBackgroundBlur) ? parsed.ui.bubbleSnapshotBackgroundBlur : DEFAULT_UI_CONFIG.bubbleSnapshotBackgroundBlur,
      bubbleSnapshotBackgroundBrightness: typeof parsed?.ui?.bubbleSnapshotBackgroundBrightness === 'number' && Number.isFinite(parsed.ui.bubbleSnapshotBackgroundBrightness) ? parsed.ui.bubbleSnapshotBackgroundBrightness : DEFAULT_UI_CONFIG.bubbleSnapshotBackgroundBrightness,
      bubbleSnapshotSidePadding: typeof parsed?.ui?.bubbleSnapshotSidePadding === 'number' && Number.isFinite(parsed.ui.bubbleSnapshotSidePadding) ? parsed.ui.bubbleSnapshotSidePadding : DEFAULT_UI_CONFIG.bubbleSnapshotSidePadding,
      bubbleSnapshotBubbleWidthPercent: typeof parsed?.ui?.bubbleSnapshotBubbleWidthPercent === 'number' && Number.isFinite(parsed.ui.bubbleSnapshotBubbleWidthPercent) ? parsed.ui.bubbleSnapshotBubbleWidthPercent : DEFAULT_UI_CONFIG.bubbleSnapshotBubbleWidthPercent,
      bubbleSnapshotExportScale: typeof parsed?.ui?.bubbleSnapshotExportScale === 'number' && Number.isFinite(parsed.ui.bubbleSnapshotExportScale) ? parsed.ui.bubbleSnapshotExportScale : DEFAULT_UI_CONFIG.bubbleSnapshotExportScale,
      playbackPositions: parsed?.ui?.playbackPositions && typeof parsed.ui.playbackPositions === 'object' ? parsed.ui.playbackPositions : {},
      presets: parsed?.ui?.presets && typeof parsed.ui.presets === 'object' ? parsed.ui.presets : {},
      annotationPresets: parsed?.ui?.annotationPresets && typeof parsed.ui.annotationPresets === 'object' ? parsed.ui.annotationPresets : {},
      fontPresets: parsed?.ui?.fontPresets && typeof parsed.ui.fontPresets === 'object' ? parsed.ui.fontPresets : {}
    }
  };

  return merged;
};

const createBlankProjectConfig = (projectTitle: string, language: Language) => ({
  ...DEFAULT_PROJECT_CONFIG,
  fps: 30,
  projectId: `project-${Date.now()}`,
  projectTitle,
  audioPath: '',
  assPath: '',
  subtitleFormat: 'ass' as SubtitleFormat,
  content: [],
  speakers: {
    A: {
      name: translate(language, 'defaults.speakerGeneric'),
      avatar: 'https://api.dicebear.com/7.x/adventurer/svg?seed=A',
      side: 'left',
      style: { ...DEFAULT_BUBBLE_STYLE }
    },
    ANNOTATION: {
      name: translate(language, 'defaults.annotationSpeaker'),
      avatar: '',
      side: 'center',
      type: 'annotation',
      style: {
        ...DEFAULT_BUBBLE_STYLE,
        bgColor: '#111827',
        textColor: '#ffffff',
        borderRadius: 28,
        annotationBorderRadius: 28,
        paddingX: 24,
        paddingY: 12,
        maxWidth: 720,
        fontSize: 24,
        annotationPosition: 'bottom',
        annotationAlign: 'center',
        annotationTextAlign: 'center',
        annotationMarginX: 0,
        annotationFollowGlobalPadding: true,
      }
    }
  },
  ui: { ...DEFAULT_UI_CONFIG }
});

const getProjectContentEnd = (projectConfig: any, audioDuration = 0) => {
  const subtitleEnd = Array.isArray(projectConfig?.content)
    ? projectConfig.content.reduce((max: number, item: any) => {
        const end = typeof item?.end === 'number' && Number.isFinite(item.end) ? item.end : 0;
        return Math.max(max, end);
      }, 0)
    : 0;

  return Number(Math.max(audioDuration || 0, subtitleEnd, 0).toFixed(2));
};

const sanitizeProjectOverrides = (value: unknown) => {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    return {};
  }

  const candidate = value as Record<string, unknown>;
  const overrides: Record<string, unknown> = {};

  if (typeof candidate.audioPath === 'string') {
    overrides.audioPath = candidate.audioPath;
  }

  if (typeof candidate.assPath === 'string') {
    overrides.assPath = candidate.assPath;
  }

  if (candidate.subtitleFormat === 'ass' || candidate.subtitleFormat === 'srt' || candidate.subtitleFormat === 'lrc') {
    overrides.subtitleFormat = candidate.subtitleFormat;
  }

  if (Array.isArray(candidate.content)) {
    overrides.content = candidate.content;
  }

  if (candidate.speakers && typeof candidate.speakers === 'object' && !Array.isArray(candidate.speakers)) {
    overrides.speakers = candidate.speakers;
  }

  return overrides;
};
const PREVIEW_VIDEO_SRC_RE = /\.(mp4|webm|mov|mkv|m4v)(\?|$)/i;

const renderPreviewBubble = ({ outerStyle, contentStyle, children }: { outerStyle: React.CSSProperties; contentStyle: React.CSSProperties; children: React.ReactNode }) => (
  <div style={{ ...outerStyle, pointerEvents: 'none' }}>
    <div style={{ ...contentStyle, pointerEvents: 'none' }}>{children}</div>
  </div>
);


function PreviewAvatar({
  src,
  alt,
  style,
  currentTime = 0,
  isPlaying = false,
}: {
  src: string;
  alt: string;
  style: React.CSSProperties;
  currentTime?: number;
  isPlaying?: boolean;
}) {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const isVideo = /\.(mp4|webm|mov|mkv|m4v)(\?|$)/i.test(src);

  useEffect(() => {
    const video = videoRef.current;
    if (!video || !isVideo) return;
    const targetTime = Math.max(0, currentTime);
    if (video.readyState >= 1 && Math.abs((video.currentTime || 0) - targetTime) > 0.08) {
      try {
        video.currentTime = targetTime;
      } catch {
        // Ignore not-ready seek errors; loadedmetadata will retry once.
      }
    }
  }, [currentTime, isVideo, src]);

  useEffect(() => {
    const video = videoRef.current;
    if (!video || !isVideo) return;
    if (isPlaying) {
      void video.play().catch(() => undefined);
    } else {
      video.pause();
    }
  }, [isPlaying, isVideo, src]);

  if (isVideo) {
    return (
      <video
        ref={videoRef}
        src={src}
        muted
        playsInline
        className="rounded-full shrink-0 object-cover"
        style={style}
        onLoadedMetadata={(event) => {
          const video = event.currentTarget;
          try {
            video.currentTime = Math.max(0, currentTime);
          } catch {
            // Ignore not-ready seek errors.
          }
          if (isPlaying) {
            void video.play().catch(() => undefined);
          }
        }}
      />
    );
  }

  return <img src={src} alt={alt} onError={handleAvatarError} referrerPolicy="no-referrer" className="rounded-full shrink-0 object-cover" style={style} />;
}

function PreviewInlineMedia({
  src,
  alt,
  style,
  currentTime = 0,
  isPlaying = false,
}: {
  src: string;
  alt: string;
  style: React.CSSProperties;
  currentTime?: number;
  isPlaying?: boolean;
}) {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const isVideo = /\.(mp4|webm|mov|mkv|m4v)(\?|$)/i.test(src);

  useEffect(() => {
    const video = videoRef.current;
    if (!video || !isVideo) return;
    const targetTime = Math.max(0, currentTime);
    if (video.readyState >= 1 && Math.abs((video.currentTime || 0) - targetTime) > 0.08) {
      try {
        video.currentTime = targetTime;
      } catch {
        // Ignore not-ready seek errors; loadedmetadata will retry once.
      }
    }
  }, [currentTime, isVideo, src]);

  useEffect(() => {
    const video = videoRef.current;
    if (!video || !isVideo) return;
    if (isPlaying) {
      void video.play().catch(() => undefined);
    } else {
      video.pause();
    }
  }, [isPlaying, isVideo, src]);

  if (isVideo) {
    return (
      <video
        ref={videoRef}
        src={src}
        muted
        playsInline
        preload="auto"
        className="object-contain"
        style={style}
        onLoadedMetadata={(event) => {
          try {
            event.currentTarget.currentTime = Math.max(0, currentTime);
          } catch {
            // Ignore not-ready seek errors.
          }
          if (isPlaying) {
            void event.currentTarget.play().catch(() => undefined);
          }
        }}
      />
    );
  }

  return <img src={src} alt={alt} referrerPolicy="no-referrer" style={style} />;
}

function PreviewBackgroundAsset({
  src,
  alt,
  blur,
  brightness,
  canvasWidth,
  canvasHeight,
  scale = 1,
  offsetX = 0,
  offsetY = 0,
  rotation = 0,
  intrinsicWidth,
  intrinsicHeight,
  animationStyle = 'none',
  animationDuration = 0.2,
  opacity = 1,
  imageBorderColor = '#FFFFFF',
  imageBorderWidth = 0,
  imageShadowColor = '#00000066',
  imageShadowSize = 0,
  currentTime,
  start = 0,
  end,
  draggable = false,
  onPointerDown,
  onDoubleClick,
  editOverlay,
  onEditBoxChange,
  onNaturalSizeChange,
  isPlaying = false,
}: {
  src?: string;
  alt: string;
  blur: number;
  brightness: number;
  canvasWidth: number;
  canvasHeight: number;
  scale?: number;
  offsetX?: number;
  offsetY?: number;
  rotation?: number;
  intrinsicWidth?: number;
  intrinsicHeight?: number;
  animationStyle?: 'none' | 'fade' | 'rise' | 'pop' | 'slide' | 'blur';
  animationDuration?: number;
  opacity?: number;
  imageBorderColor?: string;
  imageBorderWidth?: number;
  imageShadowColor?: string;
  imageShadowSize?: number;
  currentTime: number;
  start?: number;
  end?: number;
  draggable?: boolean;
  onPointerDown?: (event: React.PointerEvent<HTMLDivElement>) => void;
  onDoubleClick?: () => void;
  editOverlay?: React.ReactNode;
  onEditBoxChange?: (box: { centerX: number; centerY: number; width: number; height: number }) => void;
  onNaturalSizeChange?: (size: { width: number; height: number }) => void;
  isPlaying?: boolean;
}) {
  // Track container size and natural image size to compute contain-fit overlay rect
  const [naturalSize, setNaturalSize] = useState<{ w: number; h: number } | null>(intrinsicWidth && intrinsicHeight ? { w: intrinsicWidth, h: intrinsicHeight } : null);
  const onEditBoxChangeRef = useRef(onEditBoxChange);
  const onNaturalSizeChangeRef = useRef(onNaturalSizeChange);
  onEditBoxChangeRef.current = onEditBoxChange;
  onNaturalSizeChangeRef.current = onNaturalSizeChange;
  useEffect(() => {
    if (intrinsicWidth && intrinsicHeight) {
      setNaturalSize((prev) => prev?.w === intrinsicWidth && prev?.h === intrinsicHeight ? prev : { w: intrinsicWidth, h: intrinsicHeight });
      return;
    }
    setNaturalSize(null);
  }, [intrinsicHeight, intrinsicWidth, src]);

  const hasAnimation = animationStyle !== 'none' && animationDuration > 0;
  const appearanceTime = Math.max(0, start - (hasAnimation ? animationDuration : 0));
  const progress = animationStyle === 'none' || animationDuration <= 0
    ? 1
    : Math.max(0, Math.min(1, (currentTime - appearanceTime) / animationDuration));
  const disappearProgress = typeof end === 'number' && currentTime > end && hasAnimation
    ? Math.max(0, Math.min(1, 1 - ((currentTime - end) / animationDuration)))
    : 1;
  const motionState = getBubbleMotionState(progress * disappearProgress, animationStyle, 'left');
  const isVideo = /\.(mp4|webm|mov|mkv)(\?|$)/i.test(src || '');
  const videoRef = useRef<HTMLVideoElement | null>(null);

  useEffect(() => {
    const video = videoRef.current;
    if (!video || !isVideo) return;
    const targetTime = Math.max(0, currentTime - appearanceTime);
    if (video.readyState >= 1 && Math.abs((video.currentTime || 0) - targetTime) > 0.08) {
      try {
        video.currentTime = targetTime;
      } catch {
        // Ignore not-ready seek errors; loadedmetadata will retry once.
      }
    }
  }, [appearanceTime, currentTime, isVideo, src]);

  useEffect(() => {
    const video = videoRef.current;
    if (!video || !isVideo) return;
    if (isPlaying) {
      void video.play().catch(() => undefined);
    } else {
      video.pause();
    }
  }, [isPlaying, isVideo, src]);

  // Transform applied to the asset (and matched by the edit overlay so controls track the image).
  // transformOrigin is always 50% 50% so rotate/scale behaves like PS Free Transform (center-based).
  const assetTransform = `translate(${offsetX}px, ${offsetY}px) rotate(${rotation}deg) scale(${scale}) ${motionState.transform || ''}`.trim();
  const assetStyle: React.CSSProperties = {
    width: '100%',
    height: '100%',
    objectFit: 'fill',
    filter: `blur(${blur}px) brightness(${brightness})`,
    transform: assetTransform,
    transformOrigin: '50% 50%',
    opacity: opacity * motionState.opacity,
    boxShadow: [
      imageBorderWidth > 0 ? `inset 0 0 0 ${imageBorderWidth}px ${imageBorderColor}` : null,
      imageShadowSize > 0 ? `0 0 ${imageShadowSize}px ${imageShadowColor}` : null,
    ].filter(Boolean).join(', ') || undefined,
  };

  const effectiveNaturalSize = intrinsicWidth && intrinsicHeight
    ? { w: intrinsicWidth, h: intrinsicHeight }
    : naturalSize;
  const effectiveNaturalWidth = effectiveNaturalSize?.w;
  const effectiveNaturalHeight = effectiveNaturalSize?.h;

  let overlayRect: React.CSSProperties = { inset: 0 };
  if (effectiveNaturalSize && effectiveNaturalSize.w > 0 && effectiveNaturalSize.h > 0) {
    const left = (canvasWidth - effectiveNaturalSize.w) / 2;
    const top = (canvasHeight - effectiveNaturalSize.h) / 2;
    overlayRect = { left, top, width: effectiveNaturalSize.w, height: effectiveNaturalSize.h };
  }

  const overlayWidth = 'width' in overlayRect && typeof overlayRect.width === 'number' ? overlayRect.width : canvasWidth;
  const overlayHeight = 'height' in overlayRect && typeof overlayRect.height === 'number' ? overlayRect.height : canvasHeight;
  const overlayLeft = 'left' in overlayRect && typeof overlayRect.left === 'number' ? overlayRect.left : 0;
  const overlayTop = 'top' in overlayRect && typeof overlayRect.top === 'number' ? overlayRect.top : 0;

  useEffect(() => {
    const onEditBoxChange = onEditBoxChangeRef.current;
    if (!onEditBoxChange) return;
    if (!src) return;
    if (overlayWidth <= 1 || overlayHeight <= 1) return;
    onEditBoxChange({
      centerX: overlayLeft + overlayWidth / 2 + offsetX,
      centerY: overlayTop + overlayHeight / 2 + offsetY,
      width: overlayWidth * scale,
      height: overlayHeight * scale,
    });
  }, [offsetX, offsetY, overlayHeight, overlayLeft, overlayTop, overlayWidth, scale, src]);
  useEffect(() => {
    const onNaturalSizeChange = onNaturalSizeChangeRef.current;
    if (!onNaturalSizeChange || !effectiveNaturalSize) return;
    onNaturalSizeChange({ width: effectiveNaturalSize.w, height: effectiveNaturalSize.h });
  }, [effectiveNaturalHeight, effectiveNaturalWidth]);

  // The edit overlay shares the same transform so controls naturally stick to the image
  const overlayStyle: React.CSSProperties = {
    position: 'absolute',
    ...overlayRect,
    transform: assetTransform,
    transformOrigin: '50% 50%',
    pointerEvents: 'none',
  };
  const interactionStyle: React.CSSProperties = {
    position: 'absolute',
    ...overlayRect,
    transform: assetTransform,
    transformOrigin: '50% 50%',
    pointerEvents: onPointerDown || onDoubleClick ? 'auto' : 'none',
    cursor: draggable ? 'grab' : undefined,
    touchAction: draggable ? 'none' : undefined,
  };

  const media = isVideo
    ? <video
        ref={videoRef}
        src={src}
        muted
        playsInline
        className="w-full h-full"
        style={{ ...assetStyle, pointerEvents: 'none' }}
        onLoadedMetadata={(e) => {
          const video = e.currentTarget;
          setNaturalSize({ w: video.videoWidth, h: video.videoHeight });
          const targetTime = Math.max(0, currentTime - appearanceTime);
          try {
            video.currentTime = targetTime;
          } catch {
            // Ignore not-ready seek errors.
          }
          if (isPlaying) {
            void video.play().catch(() => undefined);
          }
        }}
      />
    : (
      <img
        src={src}
        alt={alt}
        draggable={false}
        referrerPolicy="no-referrer"
        className="w-full h-full select-none"
        style={{ ...assetStyle, pointerEvents: 'none' }}
        onLoad={(e) => {
          const img = e.currentTarget;
          setNaturalSize({ w: img.naturalWidth, h: img.naturalHeight });
        }}
      />
    );

  if (!src) {
    return null;
  }

  if (!effectiveNaturalSize || overlayWidth <= 1 || overlayHeight <= 1) {
    return (
      <div className="w-full h-full relative" style={{ pointerEvents: 'none' }}>
        <div style={{ position: 'absolute', inset: 0, opacity: 0, pointerEvents: 'none' }}>
          {media}
        </div>
      </div>
    );
  }

  return (
    <div className="w-full h-full relative" style={{ pointerEvents: 'none' }}>
      <div style={{ position: 'absolute', ...overlayRect }}>
        {media}
      </div>
      {(onPointerDown || onDoubleClick) && <div onPointerDown={onPointerDown} onDoubleClick={onDoubleClick} style={interactionStyle} />}
      {editOverlay && <div style={overlayStyle}>{editOverlay}</div>}
    </div>
  );
}

function PreviewTextAsset({
  slide,
  currentTime,
  onDoubleClick,
  onPointerDown,
  editOverlay,
  onEditBoxChange,
  canvasWidth,
  canvasHeight,
  blur = 0,
  brightness = 1,
}: {
  slide: BackgroundSlideItem;
  currentTime: number;
  onDoubleClick?: () => void;
  onPointerDown?: React.PointerEventHandler<HTMLDivElement>;
  editOverlay?: React.ReactNode;
  onEditBoxChange?: (box: { centerX: number; centerY: number; width: number; height: number }) => void;
  canvasWidth: number;
  canvasHeight: number;
  blur?: number;
  brightness?: number;
}) {
  const animationStyle = slide.animationStyle || 'fade';
  const animationDuration = slide.animationDuration ?? 0.24;
  const instantAppearanceEpsilon = animationStyle === 'none' || animationDuration <= 0 ? (1 / 120) : 0;
  const appearanceTime = Math.max(0, slide.start - (animationStyle === 'none' ? 0 : animationDuration) - instantAppearanceEpsilon);
  const progress = animationStyle === 'none' || animationDuration <= 0 ? 1 : Math.max(0, Math.min(1, (currentTime - appearanceTime) / animationDuration));
  const disappearProgress = typeof slide.end === 'number' && currentTime > slide.end && animationStyle !== 'none' && animationDuration > 0
    ? Math.max(0, Math.min(1, 1 - ((currentTime - slide.end) / animationDuration)))
    : 1;
  const motionState = getBubbleMotionState(progress * disappearProgress, animationStyle, 'left');
  const { textLines, fontSize, strokeWidth, estimatedWidth, estimatedHeight } = getTextAssetLayout(slide);
  const textGroupRef = useRef<SVGGElement | null>(null);
  const onEditBoxChangeRef = useRef(onEditBoxChange);
  onEditBoxChangeRef.current = onEditBoxChange;
  const [textBox, setTextBox] = useState<{ width: number; height: number } | null>(null);
  const textAlign = slide.textAlign || 'center';
  const alignTransformX = textAlign === 'left' ? '0%' : textAlign === 'right' ? '-100%' : '-50%';
  const transform = `translate(${alignTransformX}, -50%) translate(${slide.offsetX ?? 0}px, ${slide.offsetY ?? 0}px) rotate(${slide.rotation ?? 0}deg) scale(${slide.scale ?? 1}) ${motionState.transform || ''}`.trim();
  const baseStyle: React.CSSProperties = {
    position: 'absolute',
    left: '50%',
    top: '50%',
    transform,
    transformOrigin: '50% 50%',
    opacity: (slide.opacity ?? 1) * motionState.opacity,
  };

  useLayoutEffect(() => {
    const group = textGroupRef.current;
    if (!group) return;
    try {
      const bbox = group.getBBox();
      const padding = strokeWidth + 4;
      const nextBox = {
        width: Math.max(1, bbox.width + padding * 2),
        height: Math.max(1, bbox.height + padding * 2),
      };
      setTextBox((prev) => (
        prev && prev.width === nextBox.width && prev.height === nextBox.height
          ? prev
          : nextBox
      ));
    } catch {
      setTextBox((prev) => prev ?? { width: estimatedWidth, height: estimatedHeight });
    }
  }, [estimatedHeight, estimatedWidth, fontSize, slide.fontFamily, slide.fontWeight, slide.text, slide.textAlign, strokeWidth]);

  const measuredWidth = textBox?.width ?? estimatedWidth;
  const measuredHeight = textBox?.height ?? estimatedHeight;
  const { textAnchorX, getLineY } = getTextAssetSvgMetrics({ width: estimatedWidth, height: estimatedHeight, fontSize, lineCount: textLines.length, textAlign });

  useEffect(() => {
    const onEditBoxChange = onEditBoxChangeRef.current;
    if (!onEditBoxChange) return;
    const alignOffsetX = textAlign === 'left' ? measuredWidth / 2 : textAlign === 'right' ? -measuredWidth / 2 : 0;
    onEditBoxChange({
      centerX: canvasWidth / 2 + alignOffsetX + (slide.offsetX ?? 0),
      centerY: canvasHeight / 2 + (slide.offsetY ?? 0),
      width: measuredWidth * (slide.scale ?? 1),
      height: measuredHeight * (slide.scale ?? 1),
    });
  }, [canvasHeight, canvasWidth, measuredHeight, measuredWidth, slide.offsetX, slide.offsetY, slide.scale, textAlign]);

  return (
    <div className="absolute inset-0" style={{ pointerEvents: 'none' }}>
      <div
        onDoubleClick={onDoubleClick}
        onPointerDown={onPointerDown}
        style={{
          ...baseStyle,
          width: `${measuredWidth}px`,
          height: `${measuredHeight}px`,
          filter: `blur(${blur}px) brightness(${brightness})`,
          pointerEvents: onDoubleClick || onPointerDown ? 'auto' : 'none',
          cursor: onPointerDown ? 'grab' : undefined,
          touchAction: onPointerDown ? 'none' : undefined,
          position: 'absolute',
        }}
      >
        <svg
          width={estimatedWidth}
          height={estimatedHeight}
          overflow="visible"
          style={{
            display: 'block',
            position: 'absolute',
            left: textAlign === 'left' ? '0%' : textAlign === 'right' ? '100%' : '50%',
            top: '50%',
            transform: textAlign === 'left' ? 'translateY(-50%)' : textAlign === 'right' ? 'translate(-100%, -50%)' : 'translate(-50%, -50%)',
          }}
        >
          <g ref={textGroupRef}>
            {textLines.map((line, index) => (
              <text
                key={`${line}-${index}`}
                x={textAnchorX}
                y={getLineY(index)}
                textAnchor={textAlign === 'left' ? 'start' : textAlign === 'right' ? 'end' : 'middle'}
                dominantBaseline="hanging"
                fontFamily={withCjkFontFallback(slide.fontFamily || 'system-ui')}
                fontSize={fontSize}
                fontWeight={slide.fontWeight || '700'}
                fill={slide.textColor || '#FFFFFF'}
                stroke={slide.textStrokeWidth ? (slide.textStrokeColor || '#000000') : 'none'}
                strokeWidth={slide.textStrokeWidth ?? 0}
                paintOrder="stroke"
                filter={(slide.textShadowSize ?? 0) > 0 ? `drop-shadow(0 0 ${slide.textShadowSize ?? 0}px ${slide.textShadowColor || '#00000088'})` : undefined}
              >
                {line || ' '}
              </text>
            ))}
          </g>
        </svg>
      </div>
      {editOverlay ? <div style={{ ...baseStyle, pointerEvents: 'none' }}>{editOverlay}</div> : null}
    </div>
  );
}

function getPreviewSlideBounds(slide: BackgroundSlideItem, canvasWidth: number, canvasHeight: number) {
  if (slide.type === 'audio-viz') {
    return getAudioVizBounds(slide, canvasWidth, canvasHeight);
  }

  if (slide.type === 'text') {
    const fontSize = slide.fontSize ?? 96;
    const text = slide.text || '';
    const longestLine = text.split('\n').reduce((max, line) => Math.max(max, line.length), 1);
    const lineCount = Math.max(1, text.split('\n').length);
    const width = Math.max(120, longestLine * fontSize * 0.62 + (slide.textStrokeWidth ?? 0) * 4 + 16) * (slide.scale ?? 1);
    const height = Math.max(fontSize * 1.4, lineCount * fontSize * 1.15 + (slide.textStrokeWidth ?? 0) * 4 + 16) * (slide.scale ?? 1);
    return {
      left: canvasWidth / 2 + (slide.offsetX ?? 0) - width / 2,
      top: canvasHeight / 2 + (slide.offsetY ?? 0) - height / 2,
      width,
      height,
    };
  }

  if (slide.intrinsicWidth && slide.intrinsicHeight) {
    const scale = slide.scale ?? 1;
    const width = slide.intrinsicWidth * scale;
    const height = slide.intrinsicHeight * scale;
    return {
      left: canvasWidth / 2 + (slide.offsetX ?? 0) - width / 2,
      top: canvasHeight / 2 + (slide.offsetY ?? 0) - height / 2,
      width,
      height,
    };
  }

  const fit = slide.fit === 'contain' || slide.fit === 'fill' ? slide.fit : 'cover';
  const scale = slide.scale ?? 1;
  if (fit === 'contain') {
    const base = Math.min(canvasWidth, canvasHeight) * 0.72;
    const width = base * scale;
    const height = base * scale;
    return {
      left: canvasWidth / 2 + (slide.offsetX ?? 0) - width / 2,
      top: canvasHeight / 2 + (slide.offsetY ?? 0) - height / 2,
      width,
      height,
    };
  }

  return {
    left: canvasWidth / 2 + (slide.offsetX ?? 0) - (canvasWidth * scale) / 2,
    top: canvasHeight / 2 + (slide.offsetY ?? 0) - (canvasHeight * scale) / 2,
    width: canvasWidth * scale,
    height: canvasHeight * scale,
  };
}

type InsertAssetAlignMode = 'center-horizontal' | 'center-vertical' | 'align-left' | 'align-right' | 'align-top' | 'align-bottom';

async function fetchLatestRelease(): Promise<UpdateCheckResult> {
  const response = await fetch('https://api.github.com/repos/AlanWanco/PomChat/releases/latest', {
    headers: { Accept: 'application/vnd.github+json' }
  });
  if (!response.ok) {
    throw new Error(`HTTP ${response.status}`);
  }

  const release = await response.json() as { tag_name?: string; html_url?: string; published_at?: string };
  const latestVersion = (release.tag_name || __APP_VERSION__).replace(/^v/i, '');
  return {
    ok: true,
    latestVersion,
    currentVersion: __APP_VERSION__,
    htmlUrl: release.html_url,
    publishedAt: release.published_at,
    hasUpdate: compareSemanticVersions(latestVersion, __APP_VERSION__) > 0,
  };
}

function compareSemanticVersions(a: string, b: string) {
  const normalize = (value: string) => (value || '').trim().replace(/^v/i, '');
  const parse = (value: string) => {
    const normalized = normalize(value);
    const [core, prerelease = ''] = normalized.split('-', 2);
    const coreParts = core.split('.').map((part) => {
      const numeric = Number(part);
      return Number.isFinite(numeric) ? numeric : 0;
    });
    const prereleaseParts = prerelease
      ? prerelease.split('.').map((part) => {
          const numeric = Number(part);
          return Number.isFinite(numeric) ? numeric : part;
        })
      : [];
    return { coreParts, prereleaseParts };
  };
  const compareIdentifiers = (leftValue: string | number, rightValue: string | number) => {
    if (typeof leftValue === 'number' && typeof rightValue === 'number') {
      return leftValue === rightValue ? 0 : leftValue > rightValue ? 1 : -1;
    }
    if (typeof leftValue === 'number') return -1;
    if (typeof rightValue === 'number') return 1;
    if (leftValue === rightValue) return 0;
    return leftValue > rightValue ? 1 : -1;
  };

  const left = parse(a);
  const right = parse(b);
  const coreLength = Math.max(left.coreParts.length, right.coreParts.length);
  for (let index = 0; index < coreLength; index += 1) {
    const diff = compareIdentifiers(left.coreParts[index] ?? 0, right.coreParts[index] ?? 0);
    if (diff !== 0) {
      return diff;
    }
  }

  const leftHasPrerelease = left.prereleaseParts.length > 0;
  const rightHasPrerelease = right.prereleaseParts.length > 0;
  if (!leftHasPrerelease && !rightHasPrerelease) return 0;
  if (!leftHasPrerelease) return 1;
  if (!rightHasPrerelease) return -1;

  const prereleaseLength = Math.max(left.prereleaseParts.length, right.prereleaseParts.length);
  for (let index = 0; index < prereleaseLength; index += 1) {
    const leftPart = left.prereleaseParts[index];
    const rightPart = right.prereleaseParts[index];
    if (typeof leftPart === 'undefined') return -1;
    if (typeof rightPart === 'undefined') return 1;
    const diff = compareIdentifiers(leftPart, rightPart);
    if (diff !== 0) {
      return diff;
    }
  }

  return 0;
}

function areAllImportGroupOptionsEnabled(group: Record<string, boolean>) {
  return Object.values(group).every(Boolean);
}

function areAnyImportGroupOptionsEnabled(group: Record<string, boolean>) {
  return Object.values(group).some(Boolean);
}

const sidebarMotion = { duration: 180, easing: 'ease-out' };

function WorkspaceSidebar({ open, side, width, borderColor, shadowColor, children }: {
  open: boolean;
  side: 'left' | 'right';
  width: number;
  borderColor: string;
  shadowColor: string;
  children: React.ReactNode;
}) {
  const panel = useRef<HTMLDivElement>(null);
  const [mounted, setMounted] = useState(open);
  const previousOpen = useRef(open);

  useLayoutEffect(() => {
    const element = panel.current;
    if (!element || previousOpen.current === open) return;
    previousOpen.current = open;
    const animations = element.getAnimations();
    const currentX = animations.length ? new DOMMatrixReadOnly(getComputedStyle(element).transform).m41 : null;
    for (const animation of animations) {
      animation.onfinish = null;
      animation.cancel();
    }
    const resetOverlayStyles = () => {
      element.style.position = '';
      element.style.top = '';
      element.style.bottom = '';
      element.style.left = '';
      element.style.right = '';
      element.style.pointerEvents = '';
      element.style.willChange = '';
    };
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
      resetOverlayStyles();
      setMounted(open);
      return;
    }
    const hiddenX = side === 'left' ? -width : width;
    const startX = currentX ?? (mounted ? 0 : hiddenX);

    if (open) {
      resetOverlayStyles();
      setMounted(true);
    } else {
      const leftOffset = side === 'left' ? element.offsetLeft : 0;
      element.style.position = 'absolute';
      element.style.top = '0px';
      element.style.bottom = '0px';
      if (side === 'left') {
        element.style.left = `${leftOffset}px`;
        element.style.right = '';
      } else {
        element.style.right = '0px';
        element.style.left = '';
      }
      element.style.pointerEvents = 'none';
    }

    element.style.willChange = 'transform';
    const animation = element.animate(
      [
        { transform: `translateX(${startX}px)` },
        { transform: `translateX(${open ? 0 : hiddenX}px)` },
      ],
      { ...sidebarMotion, fill: open ? 'none' : 'forwards' },
    );
    animation.onfinish = () => {
      // Stay out of flex layout until React removes the closing panel.
      if (open) resetOverlayStyles();
      else setMounted(false);
    };
  }, [open, mounted, side, width]);

  if (!open && !mounted) return null;
  return (
    <div ref={panel} inert={!open} style={{
      width,
      boxShadow: `${side === 'left' ? 4 : -4}px 3px 12px -3px ${shadowColor}`,
      clipPath: 'inset(-24px -24px 0)',
    }}
      className={`relative z-20 h-full shrink-0 overflow-hidden ${side === 'left' ? 'first:z-21 rounded-r-xl pr-px' : 'rounded-l-xl pl-px'}`}>
      {children}
      <div aria-hidden="true" style={{ borderColor }}
        className={`pointer-events-none absolute top-0 z-20 border-t ${side === 'left' ? 'left-0 right-(--radius-xl)' : 'right-0 left-(--radius-xl)'}`} />
      <div aria-hidden="true" style={{ borderColor }}
        className={`pointer-events-none absolute inset-y-0 z-20 w-(--radius-xl) border-y ${side === 'left' ? 'right-0 rounded-r-xl border-r' : 'left-0 rounded-l-xl border-l'}`} />
    </div>
  );
}

function App() {
  const biliup = useBiliupActions();
  const getSpeakerNameSnapshot = (speakers: Record<string, any>) =>
    Object.fromEntries(Object.entries(speakers || {}).map(([key, speaker]) => [key, speaker?.name || '']));
  const getSystemPrefersDark = () => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') {
      return true;
    }
    return window.matchMedia('(prefers-color-scheme: dark)').matches;
  };

  const isDesktopMode = typeof window !== 'undefined' && Boolean(window.electron);
  const [projectPath, setProjectPath, projectPathRef] = useLiveState<string | null>(null);
  const [recentProject, setRecentProject] = useState<string | null>(() => isDesktopMode ? null : localStorage.getItem(STORAGE_KEY + '_recent_project'));

  // Load initial from localStorage if available
  const [config, setConfig, configRef] = useLiveState(() => {
    if (!isDesktopMode) {
      const saved = localStorage.getItem(STORAGE_KEY);
      if (saved) {
        try {
          const parsed = JSON.parse(saved);
          return sanitizeProjectConfig(parsed);
        } catch {
          return sanitizeProjectConfig(DEFAULT_PROJECT_CONFIG);
        }
      }
    }
    return sanitizeProjectConfig(DEFAULT_PROJECT_CONFIG);
  });

  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(0);
  const [isPlaying, setIsPlaying] = useState(false);
  const [loop, setLoop] = useState(false);
  const [playbackRate, setPlaybackRate] = useState(1.0);
  
  const [isDarkMode, setIsDarkMode, isDarkModeRef] = useLiveState(() => getSystemPrefersDark());
  const [themeColorState, setThemeColorState, themeColorStateRef] = useLiveState(() => config.ui?.themeColor ?? DEFAULT_UI_CONFIG.themeColor);
  const [secondaryThemeColorState, setSecondaryThemeColorState, secondaryThemeColorStateRef] = useLiveState(() => config.ui?.secondaryThemeColor ?? DEFAULT_UI_CONFIG.secondaryThemeColor);
  const [autoSaveProject, setAutoSaveProject, autoSaveProjectRef] = useLiveState(() => config.ui?.autoSaveProject ?? DEFAULT_UI_CONFIG.autoSaveProject);
  const [projectAssetsCacheEnabled, setProjectAssetsCacheEnabled, projectAssetsCacheEnabledRef] = useLiveState(() => config.ui?.projectAssetsCacheEnabled ?? DEFAULT_UI_CONFIG.projectAssetsCacheEnabled);
  const [proxyState, setProxyState, proxyStateRef] = useLiveState(() => config.ui?.proxy ?? DEFAULT_UI_CONFIG.proxy);
  const persistedAudioVolume = Number(config.ui?.audioVolume ?? DEFAULT_UI_CONFIG.audioVolume);
  const persistedWaveformZoomLevel = clampWaveformZoom(Number(config.ui?.waveformZoomLevel ?? DEFAULT_UI_CONFIG.waveformZoomLevel));
  const [uiFontScale, setUiFontScale, uiFontScaleRef] = useLiveState(() => Number(config.ui?.uiFontScale ?? DEFAULT_UI_CONFIG.uiFontScale));
  const [exportFilenameEditorMode, setExportFilenameEditorMode, exportFilenameEditorModeRef] = useLiveState<'simple' | 'advanced'>(() => config.ui?.exportFilenameEditorMode === 'advanced' ? 'advanced' : 'simple');
  const [audioVolume, setAudioVolume, audioVolumeRef] = useLiveState(() => persistedAudioVolume);
  const [waveformZoomLevel, setWaveformZoomLevel, waveformZoomLevelRef] = useLiveState(() => persistedWaveformZoomLevel);
  const [showSettings, setShowSettings] = useState(false);
  const [showGlobalSettings, setShowGlobalSettings] = useState(false);
  const [showSubtitlePanel, setShowSubtitlePanel] = useState(true);
  const [subtitlePanelCompactMode, setSubtitlePanelCompactMode, subtitlePanelCompactModeRef] = useLiveState(() => Boolean(config.ui?.subtitlePanelCompactMode));
  
  const [settingsPosition, setSettingsPosition, settingsPositionRef] = useLiveState<'left'|'right'>(() => config.ui?.settingsPosition ?? DEFAULT_UI_CONFIG.settingsPosition);

  // Panel Widths
  const [subtitleWidth, setSubtitleWidth] = useState(320);
  const [settingsWidth, setSettingsWidth] = useState(400);
  const [activeTab, setActiveTab] = useState<'subtitle' | 'global' | 'project' | 'speakers' | 'assets'>(
    !window.electron && window.innerWidth < 700 ? 'subtitle' : 'speakers'
  );
  const [isMobileBottomPanelCollapsed, setIsMobileBottomPanelCollapsed] = useState(false);
  const [isMobileBottomPanelExpanded, setIsMobileBottomPanelExpanded] = useState(false);
  const [mobileBottomPanelHeight, setMobileBottomPanelHeight] = useState(340);
  const [isMobileBottomResizeActive, setIsMobileBottomResizeActive] = useState(false);
  const [editingSub, setEditingSub] = useState<{ id: string, start: number, end: number, text: string } | null>(null);
  const [importAssData, setImportAssData] = useState<ImportAssData | null>(null);
  const [importAssDataIncremental, setImportAssDataIncremental] = useState(false);
  const [showExportModal, setShowExportModal] = useState(false);
  const [quickSavePath, setQuickSavePath] = useState('');
  const [exportOutputPath, setExportOutputPath, exportOutputPathRef] = useLiveState(() => readExportPreferences(config).outputPath);
  const [exportRange, setExportRange, exportRangeRef] = useLiveState({ start: 0, end: 0 });
  const [isExporting, setIsExporting, isExportingRef] = useLiveState(false);
  const [exportStatusMessage, setExportStatusMessage] = useState<string | null>(null);
  const [lastExportOutputPath, setLastExportOutputPath] = useState('');
  const [lastExportSucceeded, setLastExportSucceeded] = useState(false);
  const exportCancellationRequestedRef = useRef(false);
  const exportCancellationOperationRef = useRef<number | null>(null);
  const exportOperationIdRef = useRef(0);
  const exportLifecycleRef = useRef<ProjectResourceOperationToken | null>(null);
  const [activeInsertImageId, setActiveInsertImageId] = useState<string | null>(null);
  const [isInsertImageEditMode, setIsInsertImageEditMode] = useState(false);
  const [focusInsertImageSettingsKey, setFocusInsertImageSettingsKey] = useState(0);
  const insertImageDragRef = useRef<{ id: string; mode: 'move' | 'scale' | 'rotate'; startX: number; startY: number; initialOffsetX: number; initialOffsetY: number; initialScale: number; initialRotation: number; initialDistance?: number; initialAngle?: number } | null>(null);
  const [slideEditBoxes, setSlideEditBoxes] = useState<Record<string, { centerX: number; centerY: number; width: number; height: number }>>({});
  const [renderCacheInfo, setRenderCacheInfo] = useState<RenderCacheInfo | null>(null);
  const [projectResourceActionBusy, setProjectResourceActionBusy] = useState<'remote-copy' | 'local-copy' | 'refresh' | null>(null);
  const [projectResourceActionReport, setProjectResourceActionReport] = useState<{ title: string; items: string[] } | null>(null);
  const [bubbleSnapshotSubtitleIds, setBubbleSnapshotSubtitleIds] = useState<string[]>([]);
  const [bubbleSnapshotBackgroundMode, setBubbleSnapshotBackgroundMode, bubbleSnapshotBackgroundModeRef] = useLiveState<'project' | 'transparent' | 'solid' | 'custom-image'>(() => config.ui?.bubbleSnapshotBackgroundMode ?? DEFAULT_UI_CONFIG.bubbleSnapshotBackgroundMode);
  const [bubbleSnapshotBackgroundColor, setBubbleSnapshotBackgroundColor, bubbleSnapshotBackgroundColorRef] = useLiveState(() => String(config.ui?.bubbleSnapshotBackgroundColor ?? DEFAULT_UI_CONFIG.bubbleSnapshotBackgroundColor));
  const [bubbleSnapshotCustomBackgroundImage, setBubbleSnapshotCustomBackgroundImage, bubbleSnapshotCustomBackgroundImageRef] = useLiveState(() => String(config.ui?.bubbleSnapshotCustomBackgroundImage ?? DEFAULT_UI_CONFIG.bubbleSnapshotCustomBackgroundImage));
  const [bubbleSnapshotBackgroundImageSizing, setBubbleSnapshotBackgroundImageSizing, bubbleSnapshotBackgroundImageSizingRef] = useLiveState<'fit-width' | 'tile'>(() => config.ui?.bubbleSnapshotBackgroundImageSizing ?? DEFAULT_UI_CONFIG.bubbleSnapshotBackgroundImageSizing);
  const [bubbleSnapshotTileAlign, setBubbleSnapshotTileAlign, bubbleSnapshotTileAlignRef] = useLiveState<'left' | 'center' | 'right'>(() => config.ui?.bubbleSnapshotTileAlign ?? DEFAULT_UI_CONFIG.bubbleSnapshotTileAlign);
  const [bubbleSnapshotBackgroundBlur, setBubbleSnapshotBackgroundBlur, bubbleSnapshotBackgroundBlurRef] = useLiveState(() => Number(config.ui?.bubbleSnapshotBackgroundBlur ?? DEFAULT_UI_CONFIG.bubbleSnapshotBackgroundBlur));
  const [bubbleSnapshotBackgroundBrightness, setBubbleSnapshotBackgroundBrightness, bubbleSnapshotBackgroundBrightnessRef] = useLiveState(() => Number(config.ui?.bubbleSnapshotBackgroundBrightness ?? DEFAULT_UI_CONFIG.bubbleSnapshotBackgroundBrightness));
  const [bubbleSnapshotSidePadding, setBubbleSnapshotSidePadding, bubbleSnapshotSidePaddingRef] = useLiveState(() => Number(config.ui?.bubbleSnapshotSidePadding ?? DEFAULT_UI_CONFIG.bubbleSnapshotSidePadding));
  const [bubbleSnapshotBubbleWidthPercent, setBubbleSnapshotBubbleWidthPercent, bubbleSnapshotBubbleWidthPercentRef] = useLiveState(() => Number(config.ui?.bubbleSnapshotBubbleWidthPercent ?? DEFAULT_UI_CONFIG.bubbleSnapshotBubbleWidthPercent));
  const [bubbleSnapshotExportScale, setBubbleSnapshotExportScale, bubbleSnapshotExportScaleRef] = useLiveState(() => Number(config.ui?.bubbleSnapshotExportScale ?? DEFAULT_UI_CONFIG.bubbleSnapshotExportScale));
  const [exportQuality, setExportQuality, exportQualityRef] = useLiveState<'fast' | 'balance' | 'high'>(() => readExportPreferences(config).exportQuality);
  const [exportHardware, setExportHardware, exportHardwareRef] = useLiveState<'auto' | 'gpu' | 'cpu'>(() => readExportPreferences(config).exportHardware);
  const [exportParallelSegments, setExportParallelSegments, exportParallelSegmentsRef] = useLiveState(() => readExportPreferences(config).exportParallelSegments);
  const [exportFormat, setExportFormat, exportFormatRef] = useLiveState<'mp4' | 'mov-alpha' | 'webm-alpha'>(() => readExportPreferences(config).exportFormat);
  const [exportLogEnabled, setExportLogEnabled, exportLogEnabledRef] = useLiveState(() => readExportPreferences(config).exportLogEnabled);
  const [filenameTemplate, setFilenameTemplate, filenameTemplateRef] = useLiveState<'default' | 'timestamp' | 'unix' | 'custom'>(() => readExportPreferences(config).filenameTemplate);
  const [customFilename, setCustomFilename, customFilenameRef] = useLiveState(() => readExportPreferences(config).customFilename);
  const [persistedCustomFilename, setPersistedCustomFilename, persistedCustomFilenameRef] = useLiveState(() => readExportPreferences(config).customFilename);
  const [cachedRemoteAssets, setCachedRemoteAssets, cachedRemoteAssetsRef] = useLiveState<Record<string, string>>({});
  const [presets, setPresets, presetsRef] = useLiveState<Record<string, any>>(() => config.ui?.presets ?? DEFAULT_UI_CONFIG.presets);
  const [annotationPresets, setAnnotationPresets, annotationPresetsRef] = useLiveState<Record<string, any>>(() => config.ui?.annotationPresets ?? DEFAULT_UI_CONFIG.annotationPresets);
  const [fontPresets, setFontPresets, fontPresetsRef] = useLiveState<FontPresetMap>(() => config.ui?.fontPresets ?? DEFAULT_UI_CONFIG.fontPresets);
  const [webAudioObjectUrl, setWebAudioObjectUrl, webAudioObjectUrlRef] = useLiveState('');
  const [desktopAudioBlob, setDesktopAudioBlob] = useState<Blob | null>(null);
  const [readingAudio, setReadingAudio] = useState(false);
  const [loadingWaveform, setLoadingWaveform] = useState(false);
  const [desktopAudioLoadRevision, setDesktopAudioLoadRevision] = useState(0);
  const desktopAudioLoadRevisionRef = useRef(0);
  const probedAudioDurationRef = useRef<number | null>(null);
  const [desktopAudioObjectUrl, setDesktopAudioObjectUrl] = useLiveState('');
  const [webAssContent, setWebAssContent, webAssContentRef] = useLiveState<string | null>(null);
  const webPresetInputRef = useRef<HTMLInputElement>(null);
  const [isDragOver, setIsDragOver] = useState(false);
  const [seekTick, setSeekTick] = useState(0);
  const portraitAutoCollapseRef = useRef<{ subtitle: boolean; settings: boolean } | null>(null);
  const savedSpeakerNamesRef = useRef<Record<string, string>>(getSpeakerNameSnapshot(config.speakers));
  const exportRangeTouchedRef = useRef(false);
  const isApplyingConfigExportRangeRef = useRef(false);
  const lastPlaybackPersistAtRef = useRef(0);
  const lastUiFrameAtRef = useRef(0);
  const historyRef = useRef<HistoryController<HistorySnapshot> | null>(null);
  const projectFileWriteQueueRef = useRef<Promise<void>>(Promise.resolve());
  const configFileWriteQueueRef = useRef<Promise<void>>(Promise.resolve());
  const mediaUrlsRef = useRef(new MediaUrlRegistry());
  const retainedMediaHistoryVersionRef = useRef(-1);
  const projectLoadRequestRef = useRef(0);
  const projectResourceCheckRevisionRef = useRef(0);
  const renderCacheInfoRequestRef = useRef(0);
  const transactionRevisionRef = useRef(0);
  const renderTransactionRevision = transactionRevisionRef.current;
  const pointerInteractionRef = useRef(false);
  const [canUndo, setCanUndo] = useState(false);
  const [canRedo, setCanRedo] = useState(false);
  const canUndoRef = useRef(false);
  const canRedoRef = useRef(false);
  const [isProjectDirty, setIsProjectDirty] = useState(false);
  const [showAutoSavedTitle, setShowAutoSavedTitle] = useState(false);
  const [projectChangeTick, setProjectChangeTick] = useState(0);
  const [speakerReplaceDialog, setSpeakerReplaceDialog] = useState<SpeakerReplaceDialogState | null>(null);
  const [importProjectSettingsDialog, setImportProjectSettingsDialog] = useState<ImportProjectSettingsDialogState | null>(null);
  const canImportSettings = importProjectSettingsDialog && (
    importProjectSettingsDialog.selection.speakers
    || areAnyImportGroupOptionsEnabled(importProjectSettingsDialog.selection.layout)
    || areAnyImportGroupOptionsEnabled(importProjectSettingsDialog.selection.background)
    || importProjectSettingsDialog.templates.some((item) => item.selected && !item.missingImage)
  );
  const [projectResourceCheckDialog, setProjectResourceCheckDialog] = useState<ProjectResourceCheckDialogState | null>(null);
  const [unsavedProjectDialog, setUnsavedProjectDialog] = useState<UnsavedProjectDialogState | null>(null);
  const exportProgressActiveRef = useRef(false);
  const hasHydratedElectronConfigRef = useRef(!isDesktopMode);
  const uiHydrationPendingRef = useRef(false);
  const lastUiSyncSnapshotRef = useRef('');
  const audioVolumePersistTimeoutRef = useRef<number | null>(null);
  const customFilenamePersistTimeoutRef = useRef<number | null>(null);
  const autoSavedTitleTimeoutRef = useRef<number | null>(null);
  const pendingUnsavedProjectActionRef = useRef<(() => void | Promise<void>) | null>(null);
  const simpleModeCustomFilenameRef = useRef(readExportPreferences(config).simpleCustomFilename);
  const simpleTemplateRef = useRef(readExportPreferences(config).simpleFilenameTemplate);
  const isProjectDirtyRef = useRef(false);
  const pendingElectronAppCloseRef = useRef(false);
  const advancedModeCustomFilenameRef = useRef(readExportPreferences(config).advancedCustomFilename);
  const debouncedConfigCommitTimerRef = useRef<number | null>(null);

  const waveformZoomPersistTimeoutRef = useRef<number | null>(null);
  
  const audioRef = useRef<HTMLAudioElement>(null);
  const webAudioInputRef = useRef<HTMLInputElement>(null);
  const webSubtitleInputRef = useRef<HTMLInputElement>(null);
  const webProjectInputRef = useRef<HTMLInputElement>(null);
  const previewAreaRef = useRef<HTMLDivElement>(null);
  const previewFrameRef = useRef<HTMLDivElement>(null);
  const previewBackgroundVideoRef = useRef<HTMLVideoElement>(null);
  const subtitleFormat = (config.subtitleFormat || 'ass') as SubtitleFormat;
  const { subtitles, setSubtitles, subtitlesRef, restoreSubtitles, invalidateSubtitleLoads, loading: subtitlesLoading } = useAssSubtitle(config.assPath, config.speakers, webAssContent, config.content, subtitleFormat, projectPath);
  const latestSubtitleEnd = useMemo(() => subtitles.reduce((max, item) => Math.max(max, item.end || 0), 0), [subtitles]);
  const previewTimelineDuration = useMemo(
    () => Math.max(0, duration || 0, latestSubtitleEnd || 0, exportRange.end || 0),
    [duration, latestSubtitleEnd, exportRange.end]
  );
  const hasAudioSource = Boolean(webAudioObjectUrl || config.audioPath);
  const getExportPreferencesSnapshot = useCallback((): ExportPreferences => ({
    outputPath: exportOutputPathRef.current,
    filenameEditorMode: exportFilenameEditorModeRef.current,
    filenameTemplate: filenameTemplateRef.current,
    simpleFilenameTemplate: exportFilenameEditorModeRef.current === 'simple' ? filenameTemplateRef.current : simpleTemplateRef.current,
    customFilename: customFilenameRef.current,
    simpleCustomFilename: simpleModeCustomFilenameRef.current,
    advancedCustomFilename: advancedModeCustomFilenameRef.current,
    exportQuality: exportQualityRef.current,
    exportHardware: exportHardwareRef.current,
    exportParallelSegments: exportParallelSegmentsRef.current,
    exportFormat: exportFormatRef.current,
    exportLogEnabled: exportLogEnabledRef.current,
  }), []);
  const createHistorySnapshot = useCallback((): HistorySnapshot => ({
    config: {
      ...configRef.current,
      exportRange: exportRangeRef.current,
      exportRangeCustomized: exportRangeTouchedRef.current,
      exportQuality: exportQualityRef.current,
      exportHardware: exportHardwareRef.current,
      exportParallelSegments: exportParallelSegmentsRef.current,
      exportFormat: exportFormatRef.current,
      exportLogEnabled: exportLogEnabledRef.current,
      filenameTemplate: filenameTemplateRef.current,
      customFilename: customFilenameRef.current,
      ui: { ...configRef.current.ui,
        isDarkMode: isDarkModeRef.current,
        autoSaveProject: autoSaveProjectRef.current,
        projectAssetsCacheEnabled: projectAssetsCacheEnabledRef.current,
        settingsPosition: settingsPositionRef.current,
        uiFontScale: uiFontScaleRef.current,
        audioVolume: audioVolumeRef.current,
        waveformZoomLevel: waveformZoomLevelRef.current,
        exportFilenameEditorMode: exportFilenameEditorModeRef.current,
        exportPreferences: getExportPreferencesSnapshot(),
        subtitlePanelCompactMode: subtitlePanelCompactModeRef.current,
        presets: presetsRef.current,
        annotationPresets: annotationPresetsRef.current,
        fontPresets: fontPresetsRef.current,
        bubbleSnapshotBackgroundMode: bubbleSnapshotBackgroundModeRef.current,
        bubbleSnapshotBackgroundColor: bubbleSnapshotBackgroundColorRef.current,
        bubbleSnapshotCustomBackgroundImage: bubbleSnapshotCustomBackgroundImageRef.current,
        bubbleSnapshotBackgroundImageSizing: bubbleSnapshotBackgroundImageSizingRef.current,
        bubbleSnapshotTileAlign: bubbleSnapshotTileAlignRef.current,
        bubbleSnapshotBackgroundBlur: bubbleSnapshotBackgroundBlurRef.current,
        bubbleSnapshotBackgroundBrightness: bubbleSnapshotBackgroundBrightnessRef.current,
        bubbleSnapshotSidePadding: bubbleSnapshotSidePaddingRef.current,
        bubbleSnapshotBubbleWidthPercent: bubbleSnapshotBubbleWidthPercentRef.current,
        bubbleSnapshotExportScale: bubbleSnapshotExportScaleRef.current,
        themeColor: themeColorStateRef.current,
        secondaryThemeColor: secondaryThemeColorStateRef.current,
        proxy: proxyStateRef.current
      }
    },
    subtitles: subtitlesRef.current,
    webAssContent: webAssContentRef.current,
    webAudioObjectUrl: webAudioObjectUrlRef.current,
    exportRange: exportRangeRef.current, exportQuality: exportQualityRef.current, exportHardware: exportHardwareRef.current, exportParallelSegments: exportParallelSegmentsRef.current, exportFormat: exportFormatRef.current, exportLogEnabled: exportLogEnabledRef.current, filenameTemplate: filenameTemplateRef.current, customFilename: customFilenameRef.current,
    exportRangeTouched: exportRangeTouchedRef.current,
    persistedCustomFilename: persistedCustomFilenameRef.current,
    filenameDrafts: { simple: simpleModeCustomFilenameRef.current, advanced: advancedModeCustomFilenameRef.current },
  }), []);
  const getHistory = useCallback(() => {
    if (!historyRef.current) historyRef.current = new HistoryController(createHistorySnapshot(), HISTORY_LIMIT);
    return historyRef.current;
  }, [createHistorySnapshot]);
  const captureProjectLifecycle = useCallback((): ProjectLifecycleToken => ({
    epoch: getHistory().epoch,
    projectPath: projectPathRef.current,
  }), [getHistory, projectPathRef]);
  const isProjectLifecycleCurrent = useCallback((token: ProjectLifecycleToken) => (
    token.epoch === getHistory().epoch && token.projectPath === projectPathRef.current
  ), [getHistory, projectPathRef]);
  const enqueueProjectFileOperation = useCallback((operation: () => Promise<boolean> | boolean) => {
    const queued = projectFileWriteQueueRef.current.then(() => operation());
    projectFileWriteQueueRef.current = queued.then(() => undefined, () => undefined);
    return queued;
  }, []);
  const waitForProjectFileOperations = useCallback(async () => {
    while (true) {
      const pending = projectFileWriteQueueRef.current;
      await pending;
      if (pending === projectFileWriteQueueRef.current) {
        return;
      }
    }
  }, []);
  const enqueueConfigFileOperation = useCallback((operation: () => Promise<boolean> | boolean) => {
    const queued = configFileWriteQueueRef.current.then(() => operation());
    configFileWriteQueueRef.current = queued.then(() => undefined, () => undefined);
    return queued;
  }, []);
  const captureProjectResourceOperation = useCallback((): ProjectResourceOperationToken => ({
    ...captureProjectLifecycle(),
    revision: getHistory().revision,
    projectLoadRequestId: projectLoadRequestRef.current,
  }), [captureProjectLifecycle, getHistory, projectLoadRequestRef]);
  const isProjectResourceOperationCurrent = useCallback((token: ProjectResourceOperationToken) => (
    isProjectLifecycleCurrent(token)
    && token.revision === getHistory().revision
    && token.projectLoadRequestId === projectLoadRequestRef.current
  ), [getHistory, isProjectLifecycleCurrent, projectLoadRequestRef]);

  const syncHistoryAvailability = useCallback(() => {
    const history = getHistory();
    const nextCanUndo = history.canUndo;
    const nextCanRedo = history.canRedo;
    if (canUndoRef.current !== nextCanUndo) {
      canUndoRef.current = nextCanUndo;
      setCanUndo(nextCanUndo);
    }
    if (canRedoRef.current !== nextCanRedo) {
      canRedoRef.current = nextCanRedo;
      setCanRedo(nextCanRedo);
    }
  }, [getHistory]);
  const markProjectDirty = useCallback(() => {
    const history = getHistory();
    const nextSource = configRef.current;
    if (history.pending && JSON.stringify([history.current.config.assPath, history.current.config.content, history.current.webAssContent, history.current.config.subtitleFormat]) !==
        JSON.stringify([nextSource.assPath, nextSource.content, webAssContentRef.current, nextSource.subtitleFormat])) {
      const source = { assPath: nextSource.assPath, projectContent: nextSource.content,
        assContentOverride: webAssContentRef.current, subtitleFormat: nextSource.subtitleFormat || 'ass', projectPath: projectPathRef.current };
      const items = parseSubtitleSource(source, nextSource.speakers);
      if (items) restoreSubtitles(items, source);
    }
    const changed = history.pending
      ? history.preview(isNumberEditing() ? 'number-input' : 'discrete', createHistorySnapshot())
      : false;
    if (!insertImageDragRef.current && !isNumberEditing()) history.finish();
    syncHistoryAvailability();
    if (!changed) return;
    if (autoSavedTitleTimeoutRef.current !== null) window.clearTimeout(autoSavedTitleTimeoutRef.current);
    setShowAutoSavedTitle(false);
    isProjectDirtyRef.current = true;
    setIsProjectDirty(true);
    setProjectChangeTick((prev) => prev + 1);
  }, [createHistorySnapshot, getHistory, syncHistoryAvailability]);
  const clearProjectDirty = useCallback(() => {
    isProjectDirtyRef.current = false;
    setIsProjectDirty(false);
  }, []);
  const clearDesktopAudioSource = useCallback(() => {
    desktopAudioLoadRevisionRef.current += 1;
    setDesktopAudioLoadRevision(desktopAudioLoadRevisionRef.current);
    setDesktopAudioBlob(null);
    setDesktopAudioObjectUrl((previous) => {
      if (previous) {
        URL.revokeObjectURL(previous);
      }
      return '';
    });
  }, []);
  const cancelPendingTimers = useCallback(() => {
    transactionRevisionRef.current++;
    for (const timer of [debouncedConfigCommitTimerRef, customFilenamePersistTimeoutRef, audioVolumePersistTimeoutRef, waveformZoomPersistTimeoutRef, autoSavedTitleTimeoutRef]) {
      if (timer.current !== null) window.clearTimeout(timer.current);
      timer.current = null;
    }
  }, []);
  const flushPendingDebouncedConfigCommit = useCallback(() => {
    if (debouncedConfigCommitTimerRef.current !== null) window.clearTimeout(debouncedConfigCommitTimerRef.current);
    debouncedConfigCommitTimerRef.current = null;
    getHistory().finish();
    syncHistoryAvailability();
  }, [getHistory, syncHistoryAvailability]);
  const clearHistory = useCallback(() => {
    cancelPendingTimers();
    projectLoadRequestRef.current += 1;
    projectResourceCheckRevisionRef.current += 1;
    renderCacheInfoRequestRef.current += 1;
    const cancelledExportOperationId = exportOperationIdRef.current;
    exportOperationIdRef.current += 1;
    exportLifecycleRef.current = null;
    exportProgressActiveRef.current = false;
    if (isExportingRef.current && window.electron) {
      exportCancellationOperationRef.current = cancelledExportOperationId;
      exportCancellationRequestedRef.current = true;
      void window.electron.cancelExport()
        .catch((error) => {
          console.error('Failed to cancel export while resetting project:', error);
        })
        .finally(() => {
          if (exportCancellationOperationRef.current === cancelledExportOperationId) {
            exportCancellationOperationRef.current = null;
            exportCancellationRequestedRef.current = false;
          }
        });
    } else if (exportCancellationOperationRef.current === null) {
      exportCancellationRequestedRef.current = false;
    }
    invalidateSubtitleLoads();
    setWebAssContent(null);
    setWebAudioObjectUrl('');
    setCachedRemoteAssets({});
    savedSpeakerNamesRef.current = {};
    setIsPlaying(false);
    setLoop(false);
    setPlaybackRate(1.0);
    setCurrentTime(0);
    setDuration(0);
    if (audioRef.current) {
      audioRef.current.pause();
      audioRef.current.currentTime = 0;
      audioRef.current.removeAttribute('src');
      audioRef.current.load();
    }
    clearDesktopAudioSource();
    exportRangeTouchedRef.current = false;
    isApplyingConfigExportRangeRef.current = false;
    setExportRange({ start: 0, end: 0 });
    setQuickSavePath('');
    setExportStatusMessage(null);
    setLastExportOutputPath('');
    setLastExportSucceeded(false);
    setIsExporting(false);
    setShowAutoSavedTitle(false);
    setShowExportModal(false);
    setExportProgressSnapshot(null);
    setSpeakerReplaceDialog(null);
    setImportProjectSettingsDialog(null);
    setProjectResourceCheckDialog(null);
    setProjectResourceActionBusy(null);
    setProjectResourceActionReport(null);
    setUnsavedProjectDialog(null);
    pendingUnsavedProjectActionRef.current = null;
    setShowStyleManager(false);
    setStyleManagerPresetTarget(null);
    setBubbleSnapshotSubtitleIds([]);
    setActiveInsertImageId(null);
    setIsInsertImageEditMode(false);
    setSlideEditBoxes({});
    insertImageDragRef.current = null;
    pointerInteractionRef.current = false;
    setEditingSub(null);
    setImportAssData(null);
    setImportAssDataIncremental(false);
    setIsDragOver(false);
    setSeekTick(0);
    lastPlaybackPersistAtRef.current = 0;
    lastUiFrameAtRef.current = 0;
    setIsMobileBottomPanelExpanded(false);
    setIsMobileBottomResizeActive(false);
    portraitAutoCollapseRef.current = null;
    document.body.style.userSelect = '';
    document.body.style.cursor = '';
    getHistory().reset(createHistorySnapshot());
    canUndoRef.current = false;
    canRedoRef.current = false;
    setCanUndo(false);
    setCanRedo(false);
  }, [cancelPendingTimers, clearDesktopAudioSource, createHistorySnapshot, getHistory, invalidateSubtitleLoads, isExportingRef, setCachedRemoteAssets]);
  const pushHistorySnapshot = useCallback(() => {
    const history = getHistory();
    if (isNumberEditing() && history.pending) return;
    flushPendingDebouncedConfigCommit();
    if (history.sync(createHistorySnapshot())) syncHistoryAvailability();
    history.begin(isNumberEditing() ? 'number-input' : 'discrete');
  }, [createHistorySnapshot, flushPendingDebouncedConfigCommit, getHistory, syncHistoryAvailability]);
  const restoreHistorySnapshot = useCallback((snapshot: HistorySnapshot) => {
    cancelPendingTimers();
    if (snapshot.config.audioPath !== configRef.current.audioPath || snapshot.webAudioObjectUrl !== webAudioObjectUrlRef.current) {
      clearDesktopAudioSource();
    }
    setConfig(snapshot.config);
    setWebAssContent(snapshot.webAssContent);
    setWebAudioObjectUrl(snapshot.webAudioObjectUrl);
    restoreSubtitles(snapshot.subtitles, { assPath: snapshot.config.assPath, assContentOverride: snapshot.webAssContent, projectContent: snapshot.config.content, subtitleFormat: snapshot.config.subtitleFormat || 'ass', projectPath: projectPathRef.current });
    setIsDarkMode(snapshot.config.ui.isDarkMode);
    setAutoSaveProject(snapshot.config.ui.autoSaveProject);
    setProjectAssetsCacheEnabled(snapshot.config.ui.projectAssetsCacheEnabled);
    setSettingsPosition(snapshot.config.ui.settingsPosition);
    setUiFontScale(snapshot.config.ui.uiFontScale);
    setAudioVolume(snapshot.config.ui.audioVolume);
    setWaveformZoomLevel(clampWaveformZoom(Number(snapshot.config.ui.waveformZoomLevel ?? DEFAULT_UI_CONFIG.waveformZoomLevel)));
    setExportFilenameEditorMode(snapshot.config.ui.exportFilenameEditorMode);
    setExportOutputPath(readExportPreferences(snapshot.config).outputPath);
    setSubtitlePanelCompactMode(snapshot.config.ui.subtitlePanelCompactMode);
    setPresets(snapshot.config.ui.presets);
    setAnnotationPresets(snapshot.config.ui.annotationPresets);
    setFontPresets(snapshot.config.ui.fontPresets);
    setBubbleSnapshotBackgroundMode(snapshot.config.ui.bubbleSnapshotBackgroundMode);
    setBubbleSnapshotBackgroundColor(snapshot.config.ui.bubbleSnapshotBackgroundColor);
    setBubbleSnapshotCustomBackgroundImage(snapshot.config.ui.bubbleSnapshotCustomBackgroundImage);
    setBubbleSnapshotBackgroundImageSizing(snapshot.config.ui.bubbleSnapshotBackgroundImageSizing);
    setBubbleSnapshotTileAlign(snapshot.config.ui.bubbleSnapshotTileAlign);
    setBubbleSnapshotBackgroundBlur(snapshot.config.ui.bubbleSnapshotBackgroundBlur);
    setBubbleSnapshotBackgroundBrightness(snapshot.config.ui.bubbleSnapshotBackgroundBrightness);
    setBubbleSnapshotSidePadding(snapshot.config.ui.bubbleSnapshotSidePadding);
    setBubbleSnapshotBubbleWidthPercent(snapshot.config.ui.bubbleSnapshotBubbleWidthPercent);
    setBubbleSnapshotExportScale(snapshot.config.ui.bubbleSnapshotExportScale);
    setThemeColorState(snapshot.config.ui.themeColor);
    setSecondaryThemeColorState(snapshot.config.ui.secondaryThemeColor);
    setProxyState(snapshot.config.ui.proxy);
    setExportRange(snapshot.exportRange);
    setExportQuality(snapshot.exportQuality);
    setExportHardware(snapshot.exportHardware);
    setExportParallelSegments(snapshot.exportParallelSegments);
    setExportFormat(snapshot.exportFormat);
    setExportLogEnabled(snapshot.exportLogEnabled);
    setFilenameTemplate(snapshot.filenameTemplate);
    setCustomFilename(snapshot.customFilename);
    exportRangeTouchedRef.current = snapshot.exportRangeTouched;
    setPersistedCustomFilename(snapshot.persistedCustomFilename);
    simpleModeCustomFilenameRef.current = snapshot.filenameDrafts.simple;
    simpleTemplateRef.current = readExportPreferences(snapshot.config).simpleFilenameTemplate;
    advancedModeCustomFilenameRef.current = snapshot.filenameDrafts.advanced;
    insertImageDragRef.current = null;
    pointerInteractionRef.current = false;
    document.body.style.userSelect = '';
    document.body.style.cursor = '';
    setSlideEditBoxes({});
    setIsInsertImageEditMode(false);
    setEditingSub(null);
    isProjectDirtyRef.current = true;
    setIsProjectDirty(true);
    setProjectChangeTick((prev) => prev + 1);
  }, [cancelPendingTimers, clearDesktopAudioSource, restoreSubtitles]);
  const applyTrackedConfigChange = useCallback((nextConfig: any) => {
    pushHistorySnapshot();
    if (nextConfig.audioPath !== configRef.current.audioPath) {
      setWebAudioObjectUrl('');
      clearDesktopAudioSource();
    }
    setConfig(nextConfig);
    markProjectDirty();
  }, [clearDesktopAudioSource, markProjectDirty, pushHistorySnapshot]);
  const applyTrackedConfigUpdater = useCallback((updater: (prev: any) => any) => {
    applyTrackedConfigChange(updater(configRef.current));
  }, [applyTrackedConfigChange]);
  const handleConfigAndPresetsChange = useCallback((nextConfig: any, updates: { presets?: Record<string, any>; annotationPresets?: Record<string, any>; fontPresets?: FontPresetMap }) => {
    const nextConfigWithUi = {
      ...nextConfig,
      ui: {
        ...(nextConfig?.ui || configRef.current.ui || DEFAULT_UI_CONFIG),
        ...(updates.presets !== undefined ? { presets: updates.presets } : {}),
        ...(updates.annotationPresets !== undefined ? { annotationPresets: updates.annotationPresets } : {}),
        ...(updates.fontPresets !== undefined ? { fontPresets: updates.fontPresets } : {}),
      },
    };
    pushHistorySnapshot();
    setConfig(nextConfigWithUi);
    if (updates.presets !== undefined) setPresets(updates.presets);
    if (updates.annotationPresets !== undefined) setAnnotationPresets(updates.annotationPresets);
    if (updates.fontPresets !== undefined) setFontPresets(updates.fontPresets);
    markProjectDirty();
  }, [configRef, markProjectDirty, pushHistorySnapshot]);
  const previewHistoryChange = useCallback((key: string, edit: () => void) => {
    const history = getHistory();
    if (!history.pending) history.sync(createHistorySnapshot());
    history.begin(key);
    edit();
    if (history.preview(key, createHistorySnapshot())) {
      isProjectDirtyRef.current = true;
      setIsProjectDirty(true);
      setShowAutoSavedTitle(false);
      setProjectChangeTick((prev) => prev + 1);
    }
    syncHistoryAvailability();
    if (debouncedConfigCommitTimerRef.current !== null) window.clearTimeout(debouncedConfigCommitTimerRef.current);
    if (!pointerInteractionRef.current && !isNumberEditing()) {
      const revision = transactionRevisionRef.current;
      debouncedConfigCommitTimerRef.current = window.setTimeout(() => {
        if (revision === transactionRevisionRef.current) flushPendingDebouncedConfigCommit();
      }, 1000);
    }
  }, [createHistorySnapshot, flushPendingDebouncedConfigCommit, getHistory, syncHistoryAvailability]);
  const applyDebouncedConfigChange = useCallback((nextConfig: any, controlKey = 'config') => {
    previewHistoryChange(controlKey, () => {
      if (nextConfig.audioPath !== configRef.current.audioPath) {
        setWebAudioObjectUrl('');
        clearDesktopAudioSource();
      }
      setConfig(nextConfig);
    });
  }, [clearDesktopAudioSource, previewHistoryChange]);
  const settingsControlKeysRef = useRef(new WeakMap<HTMLElement, string>());
  const nextSettingsControlKeyRef = useRef(0);
  const handleSettingsConfigChange = useCallback((nextConfig: any) => {
    const control = document.activeElement;
    if (control instanceof HTMLElement && usesNativeTextUndo(control)) {
      let key = settingsControlKeysRef.current.get(control);
      if (!key) {
        key = `settings-text-${++nextSettingsControlKeyRef.current}`;
        settingsControlKeysRef.current.set(control, key);
      }
      applyDebouncedConfigChange(nextConfig, key);
    } else applyTrackedConfigChange(nextConfig);
  }, [applyDebouncedConfigChange, applyTrackedConfigChange]);
  const undoProjectChange = useCallback(() => {
    flushPendingDebouncedConfigCommit();
    const snapshot = getHistory().undo();
    if (snapshot) restoreHistorySnapshot(snapshot);
    syncHistoryAvailability();
  }, [flushPendingDebouncedConfigCommit, getHistory, restoreHistorySnapshot, syncHistoryAvailability]);
  const redoProjectChange = useCallback(() => {
    flushPendingDebouncedConfigCommit();
    const snapshot = getHistory().redo();
    if (snapshot) restoreHistorySnapshot(snapshot);
    syncHistoryAvailability();
  }, [flushPendingDebouncedConfigCommit, getHistory, restoreHistorySnapshot, syncHistoryAvailability]);
  useLayoutEffect(() => {
    // Source loads and existing compound actions settle into the same transaction.
    // Do not run this for currentTime-only renders: snapshot cloning is relatively expensive.
    const history = getHistory();
    if (history.pending && !debouncedConfigCommitTimerRef.current && !pointerInteractionRef.current && !isNumberEditing() && !insertImageDragRef.current) markProjectDirty();
    else if (!history.pending && history.sync(createHistorySnapshot())) syncHistoryAvailability();
    if (retainedMediaHistoryVersionRef.current !== history.version) {
      mediaUrlsRef.current.retain(history.snapshots);
      retainedMediaHistoryVersionRef.current = history.version;
    }
  }, [
    config,
    projectPath,
    subtitles,
    webAssContent,
    webAudioObjectUrl,
    exportRange,
    exportQuality,
    exportHardware,
    exportParallelSegments,
    exportFormat,
    exportLogEnabled,
    filenameTemplate,
    customFilename,
    persistedCustomFilename,
    isDarkMode,
    autoSaveProject,
    projectAssetsCacheEnabled,
    settingsPosition,
    uiFontScale,
    subtitlePanelCompactMode,
    themeColorState,
    secondaryThemeColorState,
    proxyState,
    presets,
    annotationPresets,
    fontPresets,
    bubbleSnapshotBackgroundMode,
    bubbleSnapshotBackgroundColor,
    bubbleSnapshotCustomBackgroundImage,
    bubbleSnapshotBackgroundImageSizing,
    bubbleSnapshotTileAlign,
    bubbleSnapshotBackgroundBlur,
    bubbleSnapshotBackgroundBrightness,
    bubbleSnapshotSidePadding,
    bubbleSnapshotBubbleWidthPercent,
    bubbleSnapshotExportScale,
    getHistory,
    createHistorySnapshot,
    markProjectDirty,
    syncHistoryAvailability,
  ]);
  useEffect(() => {
    const down = () => { pointerInteractionRef.current = true; };
    const end = () => { pointerInteractionRef.current = false; if (!isNumberEditing()) flushPendingDebouncedConfigCommit(); };
    const commitInput = () => { getHistory().preview('number-input', createHistorySnapshot()); flushPendingDebouncedConfigCommit(); };
    const blur = () => { if (!pointerInteractionRef.current && !isNumberEditing()) flushPendingDebouncedConfigCommit(); };
    window.addEventListener('pomchat:input-commit', commitInput);
    window.addEventListener('pointerdown', down, true);
    window.addEventListener('pointerup', end);
    window.addEventListener('pointercancel', end);
    window.addEventListener('blur', end);
    window.addEventListener('focusout', blur);
    return () => {
      window.removeEventListener('pomchat:input-commit', commitInput);
      window.removeEventListener('pointerdown', down, true);
      window.removeEventListener('pointerup', end);
      window.removeEventListener('pointercancel', end);
      window.removeEventListener('blur', end);
      window.removeEventListener('focusout', blur);
      cancelPendingTimers();
      mediaUrlsRef.current.dispose();
    };
  }, [cancelPendingTimers, flushPendingDebouncedConfigCommit, getHistory, createHistorySnapshot]);
  const activePlaybackSubtitle = useMemo(
    () => subtitles.find((sub) => currentTime >= sub.start && currentTime <= sub.end) ?? null,
    [subtitles, currentTime]
  );
  const nearestSubtitleIndex = useMemo(() => {
    if (subtitles.length === 0) return -1;
    const activeIndex = subtitles.findIndex((sub) => currentTime >= sub.start && currentTime <= sub.end);
    if (activeIndex >= 0) return activeIndex;

    let bestIndex = 0;
    let bestDistance = Number.POSITIVE_INFINITY;
    subtitles.forEach((sub, index) => {
      const distance = currentTime < sub.start
        ? sub.start - currentTime
        : currentTime > sub.end
          ? currentTime - sub.end
          : 0;
      if (distance < bestDistance) {
        bestDistance = distance;
        bestIndex = index;
  }
});

    return bestIndex;
  }, [subtitles, currentTime]);
  const nearbySubtitles = useMemo(() => {
    if (nearestSubtitleIndex < 0) return [];
    const start = Math.max(0, nearestSubtitleIndex - 2);
    const end = Math.min(subtitles.length, nearestSubtitleIndex + 3);
    return subtitles.slice(start, end);
  }, [subtitles, nearestSubtitleIndex]);
  const canvasWidth = config.dimensions?.width || 1920;
  const canvasHeight = config.dimensions?.height || 1080;
  
  const [windowWidth, setWindowWidth] = useState(window.innerWidth);
  useEffect(() => {
    const handleResize = () => setWindowWidth(window.innerWidth);
    window.addEventListener('resize', handleResize);
    return () => window.removeEventListener('resize', handleResize);
  }, []);
  
  const isPortraitCanvas = canvasHeight > canvasWidth;
  const shouldHideSidePanels = windowWidth < 700;
  const isMobileWebLayout = !window.electron && shouldHideSidePanels;
  const aspectRatio = `${canvasWidth} / ${canvasHeight}`;
  const aspectLabel = `${canvasWidth}:${canvasHeight}`;
  const [previewScale, setPreviewScale] = useState(1);
  const [previewFrameOverlayOffset, setPreviewFrameOverlayOffset] = useState({ left: 0, top: 0 });
  const previewVisualMetricsRef = useRef<{ centerX: number; centerY: number; scale: number } | null>(null);
  const prevSidebarToggleRef = useRef({ showSubtitlePanel, showSettings });

  const syncPreviewLayoutMetrics = useCallback(() => {
    const areaEl = previewAreaRef.current;
    if (!areaEl) return null;
    const styles = window.getComputedStyle(areaEl);
    const paddingLeft = parseFloat(styles.paddingLeft || '0');
    const paddingRight = parseFloat(styles.paddingRight || '0');
    const paddingTop = parseFloat(styles.paddingTop || '0');
    const paddingBottom = parseFloat(styles.paddingBottom || '0');
    const availableWidth = areaEl.clientWidth - paddingLeft - paddingRight;
    const availableHeight = areaEl.clientHeight - paddingTop - paddingBottom;
    if (availableWidth <= 0 || availableHeight <= 0) return null;

    const nextScale = Math.min(availableWidth / canvasWidth, availableHeight / canvasHeight);
    const safeScale = Number.isFinite(nextScale) && nextScale > 0 ? nextScale : 1;
    const nextLeft = paddingLeft + (availableWidth - canvasWidth * safeScale) / 2;
    const nextTop = paddingTop + (availableHeight - canvasHeight * safeScale) / 2;
    setPreviewScale((previous) => (Math.abs(previous - safeScale) < 1e-6 ? previous : safeScale));
    setPreviewFrameOverlayOffset((prev) => (
      Math.abs(prev.left - nextLeft) < 0.25 && Math.abs(prev.top - nextTop) < 0.25
        ? prev
        : { left: nextLeft, top: nextTop }
    ));

    const areaRect = areaEl.getBoundingClientRect();
    const centerX = areaRect.left + paddingLeft + availableWidth / 2;
    const centerY = areaRect.top + paddingTop + availableHeight / 2;
    return { centerX, centerY, scale: safeScale };
  }, [canvasWidth, canvasHeight]);

  useLayoutEffect(() => {
    const areaEl = previewAreaRef.current;
    if (!areaEl) return;

    const sync = () => {
      const metrics = syncPreviewLayoutMetrics();
      if (metrics) previewVisualMetricsRef.current = metrics;
    };

    sync();
    const observer = new ResizeObserver(sync);
    observer.observe(areaEl);
    return () => {
      observer.disconnect();
    };
  }, [syncPreviewLayoutMetrics, projectPath, config.projectId, shouldHideSidePanels, isMobileWebLayout, isMobileBottomPanelExpanded, isMobileBottomPanelCollapsed]);

  useLayoutEffect(() => {
    const prevToggle = prevSidebarToggleRef.current;
    const toggled = prevToggle.showSubtitlePanel !== showSubtitlePanel || prevToggle.showSettings !== showSettings;
    prevSidebarToggleRef.current = { showSubtitlePanel, showSettings };
    if (!toggled || shouldHideSidePanels) return;

    const frameEl = previewFrameRef.current;
    const prevMetrics = previewVisualMetricsRef.current;
    let startMetrics = prevMetrics;
    if (frameEl && prevMetrics && frameEl.getAnimations().length > 0) {
      // Flex has already moved the frame. Its transform still uses the previous center.
      const transform = new DOMMatrixReadOnly(getComputedStyle(frameEl).transform);
      startMetrics = {
        centerX: prevMetrics.centerX + transform.m41,
        centerY: prevMetrics.centerY + transform.m42,
        scale: transform.a,
      };
      frameEl.getAnimations().forEach((animation) => animation.cancel());
    }

    const nextMetrics = syncPreviewLayoutMetrics();
    if (!nextMetrics) return;
    previewVisualMetricsRef.current = nextMetrics;

    if (
      !frameEl ||
      !startMetrics ||
      isInsertImageEditMode ||
      window.matchMedia('(prefers-reduced-motion: reduce)').matches
    ) {
      return;
    }

    const dx = startMetrics.centerX - nextMetrics.centerX;
    const dy = startMetrics.centerY - nextMetrics.centerY;
    const scaleChanged = Math.abs(startMetrics.scale - nextMetrics.scale) > 0.001;
    if (Math.abs(dx) < 0.5 && Math.abs(dy) < 0.5 && !scaleChanged) return;

    // The opening panel reserves its full width before it slides into view.
    // Let the canvas travel through that space until both animations settle.
    const area = previewAreaRef.current!;
    area.style.overflow = 'visible clip';
    frameEl.style.willChange = 'transform';
    const animation = frameEl.animate(
      [
        { transform: `translate(${dx}px, ${dy}px) scale(${startMetrics.scale})` },
        { transform: `translate(0px, 0px) scale(${nextMetrics.scale})` },
      ],
      sidebarMotion,
    );
    const restoreClipping = () => {
      if (frameEl.getAnimations().some(other => other !== animation)) return;
      area.style.overflow = '';
      frameEl.style.willChange = '';
    };
    animation.onfinish = restoreClipping;
    animation.oncancel = restoreClipping;
  }, [showSubtitlePanel, showSettings, shouldHideSidePanels, isInsertImageEditMode, canvasWidth, syncPreviewLayoutMetrics]);

  const normalizeSubtitleSpeakerFields = (subtitle: any) => {
    const speaker = config.speakers?.[subtitle.speakerId];
    if (!speaker) {
      return subtitle;
    }

    return {
      ...subtitle,
      actor: speaker.name || subtitle.actor,
      style: speaker.name || subtitle.style || 'Default',
      visible: subtitle.visible !== false,
    };
  };


  const parseTimeToSeconds = (timeText: string) => {
    const normalized = timeText.replace(',', '.').trim();
    const parts = normalized.split(':').map((part) => part.trim());
    if (parts.length === 0 || parts.length > 3) return null;

    const numeric = parts.map((part) => Number(part));
    if (numeric.some((value) => !Number.isFinite(value) || value < 0)) return null;

    if (numeric.length === 1) {
      return numeric[0];
    }
    if (numeric.length === 2) {
      return numeric[0] * 60 + numeric[1];
    }
    return numeric[0] * 3600 + numeric[1] * 60 + numeric[2];
  };

  const parseSrtSubtitles = (content: string) => {
    const blocks = content.replace(/\r/g, '').split('\n\n').map((block) => block.trim()).filter(Boolean);
    const items: Array<{ start: number; end: number; text: string }> = [];

    blocks.forEach((block) => {
      const lines = block.split('\n').map((line) => line.trimEnd());
      const timingLine = lines.find((line) => line.includes('-->'));
      if (!timingLine) return;

      const [startRaw, endRaw] = timingLine.split('-->').map((value) => value.trim());
      const start = parseTimeToSeconds(startRaw);
      const end = parseTimeToSeconds(endRaw);
      if (start === null || end === null || end <= start) return;

      const textStartIndex = lines.indexOf(timingLine) + 1;
      const text = lines.slice(textStartIndex).join('\n').trim();
      if (!text) return;

      items.push({ start, end, text });
    });

    return items;
  };

  const parseLrcSubtitles = (content: string) => {
    const lines = content.replace(/\r/g, '').split('\n');
    const timedItems: Array<{ start: number; text: string }> = [];
    const timeTagRegex = /\[(\d{1,2}:\d{2}(?:\.\d{1,3})?)\]/g;

    lines.forEach((line) => {
      const tags = Array.from(line.matchAll(timeTagRegex));
      if (tags.length === 0) return;
      const text = line.replace(timeTagRegex, '').trim();
      if (!text) return;

      tags.forEach((match) => {
        const start = parseTimeToSeconds(match[1]);
        if (start !== null) {
          timedItems.push({ start, text });
        }
      });
    });

    timedItems.sort((a, b) => a.start - b.start);

    const minDuration = 1.5;
    return timedItems.map((item, index) => {
      const next = timedItems[index + 1];
      const end = next ? Math.max(item.start + 0.2, next.start - 0.05) : item.start + minDuration;
      return { start: item.start, end, text: item.text };
    });
  };

  const findSpeakerIdForAssMetadata = (speakers: Record<string, any>, actorName = '', styleName = '') => {
    const keys = Object.keys(speakers || {});
    const actor = actorName.trim();
    const style = styleName.trim();

    for (const key of keys) {
      const speaker = speakers[key] || {};
      const configuredActor = String(speaker.assActorName || '').trim();
      const configuredStyle = String(speaker.assStyleName || '').trim();
      if (actor && style && configuredActor === actor && configuredStyle === style) {
        return key;
      }
    }

    for (const key of keys) {
      const speaker = speakers[key] || {};
      const configuredActor = String(speaker.assActorName || '').trim();
      const configuredStyles = Array.isArray(speaker.assStyleNames) ? speaker.assStyleNames : [];
      if (style && configuredStyles.some((item: unknown) => String(item || '').trim() === style)
        && (!configuredActor || configuredActor === actor)) {
        return key;
      }
    }

    for (const key of keys) {
      const speaker = speakers[key] || {};
      const configuredActor = String(speaker.assActorName || '').trim();
      const configuredStyle = String(speaker.assStyleName || '').trim();
      if (style && configuredStyle === style && (!configuredActor || configuredActor === actor)) {
        return key;
      }
    }

    for (const key of keys) {
      const configuredActor = String(speakers[key]?.assActorName || '').trim();
      if (actor && configuredActor === actor) {
        return key;
      }
    }

    const combinedNames = actor && style ? [`${actor}（${style}）`, `${actor} (${style})`] : [];
    for (const candidate of combinedNames) {
      const match = keys.find((key) => String(speakers[key]?.name || '').trim() === candidate);
      if (match) return match;
    }

    const namedMatch = keys.find((key) => actor && String(speakers[key]?.name || '').trim() === actor);
    if (namedMatch) return namedMatch;
    const styledMatch = keys.find((key) => style && String(speakers[key]?.name || '').trim() === style);
    if (styledMatch) return styledMatch;

    return keys.find((key) => speakers[key]?.type !== 'annotation') || keys[0] || 'A';
  };

  const buildPlainSubtitleProjectContent = (
    rows: Array<{ start: number; end: number; text: string; actor?: string; style?: string }>,
    speakers: Record<string, any>
  ) => {
    const defaultSpeakerId = Object.keys(speakers || {}).find((key) => speakers[key]?.type !== 'annotation') || 'A';
    return rows.map((row) => ({
      type: 'text',
      start: Number(row.start.toFixed(2)),
      end: Number(row.end.toFixed(2)),
      speaker: row.actor || row.style
        ? findSpeakerIdForAssMetadata(speakers, row.actor, row.style)
        : defaultSpeakerId,
      text: row.text
    }));
  };

  const parseAssDialogueLines = (assContent: string) => {
    return assContent.split(/\r?\n/)
      .filter((line) => /^\s*Dialogue\s*:/i.test(line))
      .map((line) => {
        const payload = line.replace(/^\s*Dialogue\s*:\s*/i, '');
        const parts = payload.split(',');
        if (parts.length < 10) return null;
        const start = parseTimeToSeconds(parts[1]);
        const end = parseTimeToSeconds(parts[2]);
        const style = String(parts[3] || '').trim();
        const actor = String(parts[4] || '').trim();
        const text = parts.slice(9).join(',').replace(/\\N/g, '\n').trim();
        if (start === null || end === null || !text) return null;
        return { start, end, actor, style, text };
      })
      .filter((item): item is { start: number; end: number; actor: string; style: string; text: string } => item !== null);
  };

  const backupAssIfSpeakerNamesChanged = async (
    sourceConfig: any = configRef.current,
    sourceProjectPath: string | null = projectPathRef.current,
    previousNames: Record<string, string> = savedSpeakerNamesRef.current,
  ) => {
    const resolvedAssPath = resolveAssetPathAgainstProject(sourceConfig.assPath, sourceProjectPath) || sourceConfig.assPath;
    if (!window.electron || !resolvedAssPath) return;

    const currentNames = getSpeakerNameSnapshot(sourceConfig.speakers);
    const nameKeys = new Set([...Object.keys(currentNames), ...Object.keys(previousNames)]);
    const changed = [...nameKeys].some((key) => currentNames[key] !== previousNames[key]);
    if (!changed) return;

    try {
      await window.electron.backupAssFile(resolvedAssPath);
    } catch (error) {
      console.error('Failed to backup ASS before speaker rename sync:', error);
    }
  };

  const clearAssSourceWhenSubtitlesEmpty = () => {
    const currentConfig = configRef.current;
    const hasSerializedContent = Array.isArray(currentConfig.content) && currentConfig.content.length > 0;
    if (subtitlesRef.current.length !== 0 || currentConfig.subtitleFormat !== 'ass'
      || (!currentConfig.assPath && !webAssContentRef.current && !hasSerializedContent)) {
      return;
    }
    // Once the last ASS subtitle is removed, neither the source file nor a
    // stale serialized/temporary copy may repopulate the editor on reload.
    setWebAssContent(null);
    setConfig((prev: any) => {
      if (!prev.assPath && (!Array.isArray(prev.content) || prev.content.length === 0)) {
        return prev;
      }
      return { ...prev, assPath: '', content: [] };
    });
  };

  const handleUpdateSubtitle = async (id: string, updates: Partial<any>) => {
    pushHistorySnapshot();
    const nextSubtitles = subtitlesRef.current.map((subtitle: any) => {
      if (subtitle.id !== id) {
        return subtitle;
      }

      const merged = { ...subtitle, ...updates };
      return updates.speakerId ? normalizeSubtitleSpeakerFields(merged) : merged;
    }).sort((a: any, b: any) => a.start - b.start || a.end - b.end);

    setSubtitles(nextSubtitles);
    markProjectDirty();
  };

  const handleDeleteSubtitle = async (id: string) => {
    try {
      pushHistorySnapshot();
      const nextSubtitles = subtitlesRef.current.filter((sub: any) => sub.id !== id);
      setSubtitles(nextSubtitles);
      clearAssSourceWhenSubtitlesEmpty();
      if (editingSub?.id === id) {
        setEditingSub(null);
      }
      markProjectDirty();
      showToast(t('app.subtitleDeleted'));
    } catch (e) {
      console.error('Failed to delete subtitle:', e);
    }
  };

  const handleDuplicateSubtitle = async (id: string) => {
    try {
      const sourceSubtitle = subtitlesRef.current.find((sub: any) => sub.id === id);
      if (!sourceSubtitle) {
        return;
      }

      pushHistorySnapshot();
      const duplicatedSubtitle = {
        ...sourceSubtitle,
        id: `sub-copy-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
      };
      const nextSubtitles = [...subtitlesRef.current, duplicatedSubtitle].sort((a: any, b: any) => a.start - b.start || a.end - b.end);
      setSubtitles(nextSubtitles);
      markProjectDirty();
      showToast(t('app.subtitleDuplicated'));
    } catch (error) {
      console.error('Failed to duplicate subtitle:', error);
    }
  };

  const handleBulkDeleteSubtitles = async (ids: string[]) => {
    if (ids.length === 0) return;
    try {
      pushHistorySnapshot();
      const idSet = new Set(ids);
      const nextSubtitles = subtitlesRef.current.filter((sub: any) => !idSet.has(sub.id));
      setSubtitles(nextSubtitles);
      clearAssSourceWhenSubtitlesEmpty();
      if (editingSub?.id && idSet.has(editingSub.id)) {
        setEditingSub(null);
      }
      markProjectDirty();
      showToast(t('app.subtitleBatchDeleted', { count: ids.length }));
    } catch (e) {
      console.error('Failed to delete subtitlesRef.current:', e);
    }
  };

  const handleBulkUpdateSubtitleSpeaker = async (ids: string[], speakerId: string) => {
    if (ids.length === 0 || !speakerId) return;
    pushHistorySnapshot();
    const idSet = new Set(ids);
    const nextSubtitles = subtitlesRef.current.map((subtitle: any) => {
      if (!idSet.has(subtitle.id)) {
        return subtitle;
      }
      return normalizeSubtitleSpeakerFields({ ...subtitle, speakerId });
    }).sort((a: any, b: any) => a.start - b.start || a.end - b.end);
    setSubtitles(nextSubtitles);
    markProjectDirty();
    showToast(t('app.subtitleBatchSpeakerUpdated', { count: ids.length }));
  };

  const handleBulkUpdateSubtitleVisibility = async (ids: string[], visible: boolean) => {
    if (ids.length === 0) return;
    pushHistorySnapshot();
    const idSet = new Set(ids);
    const nextSubtitles = subtitlesRef.current.map((subtitle: any) => {
      if (!idSet.has(subtitle.id)) {
        return subtitle;
      }
      return { ...subtitle, visible };
    }).sort((a: any, b: any) => a.start - b.start || a.end - b.end);
    setSubtitles(nextSubtitles);
    markProjectDirty();
    showToast(visible ? t('app.subtitleBatchShown', { count: ids.length }) : t('app.subtitleBatchHidden', { count: ids.length }));
  };

  const handleAddSubtitle = async () => {
    pushHistorySnapshot();
    const speakerId = Object.keys(config.speakers || {}).find((key) => config.speakers[key]?.type !== 'annotation') || 'A';
    const start = Number(currentTime.toFixed(2));
    const end = Number(Math.max(start + 2, start + 0.5).toFixed(2));
    const newSubtitle = normalizeSubtitleSpeakerFields({
      id: `sub-new-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
      start,
      end,
      duration: Number((end - start).toFixed(2)),
      style: config.speakers?.[speakerId]?.name || 'Default',
      actor: config.speakers?.[speakerId]?.name || '',
      text: '',
      speakerId,
      visible: true,
      sourceLineIndex: -1
    });

    const nextSubtitles = [...subtitlesRef.current, newSubtitle].sort((a, b) => a.start - b.start || a.end - b.end);
    setSubtitles(nextSubtitles);
    const createdSubtitle = nextSubtitles.find((subtitle: any) => subtitle.start === newSubtitle.start && subtitle.end === newSubtitle.end && subtitle.text === newSubtitle.text && subtitle.speakerId === newSubtitle.speakerId);

    if (createdSubtitle) {
      setEditingSub({ id: createdSubtitle.id, start: createdSubtitle.start, end: createdSubtitle.end, text: createdSubtitle.text });
    }

    markProjectDirty();
    showToast(t('app.subtitleAdded'));
  };

  const handleSortSubtitles = async () => {
    pushHistorySnapshot();
    const nextSubtitles = [...subtitlesRef.current].sort((a, b) => a.start - b.start || a.end - b.end);
    setSubtitles(nextSubtitles);
    markProjectDirty();
    showToast(t('app.subtitleSorted'));
  };

  const handleImportPresets = async () => {
    const lifecycle = captureProjectLifecycle();
    const importRevision = getHistory().revision;
    if (!window.electron) {
      webPresetInputRef.current?.click();
      return;
    }

    try {
      const result = await window.electron.showOpenDialog({
        title: t('menu.importPresets'),
        filters: [{ name: t('dialog.filterPresetOrProject'), extensions: ['json', 'pomchat'] }],
        properties: ['openFile']
      });

      if (result.canceled || result.filePaths.length === 0 || !isProjectLifecycleCurrent(lifecycle) || getHistory().revision !== importRevision) return;

      const content = await window.electron.readFile(result.filePaths[0]);
      if (!isProjectLifecycleCurrent(lifecycle) || getHistory().revision !== importRevision) return;
      const parsed = JSON.parse(content);
      const existing = { ...presetsRef.current };
      const existingAnnotationPresets = { ...annotationPresetsRef.current };
      const { imported, importedAnnotations, speakerCount } = collectImportedPresets(
        parsed,
        existing,
        existingAnnotationPresets,
      );
      const presetCount = Object.keys(imported).length;
      const annotationPresetCount = Object.keys(importedAnnotations).length;
      if (presetCount === 0 && annotationPresetCount === 0) {
        return;
      }

      const confirmed = window.confirm(t('app.presetsImportConfirm', { presetCount: presetCount + annotationPresetCount, speakerCount }));
      if (!confirmed || !isProjectLifecycleCurrent(lifecycle) || getHistory().revision !== importRevision) {
        return;
      }

      pushHistorySnapshot();
      setPresets({ ...existing, ...imported });
      setAnnotationPresets({ ...existingAnnotationPresets, ...importedAnnotations });
      markProjectDirty();
      showToast(t('app.presetsImported'));
    } catch (error) {
      if (isProjectLifecycleCurrent(lifecycle) && getHistory().revision === importRevision) {
        console.error('Failed to import presets:', error);
      }
    }
  };

  const handleExportPresets = async () => {
    if (!window.electron) {
      try {
        const blob = new Blob([JSON.stringify({ speakers: presets, annotations: annotationPresets }, null, 2)], { type: 'application/json' });
        const url = URL.createObjectURL(blob);
        const anchor = document.createElement('a');
        anchor.href = url;
        anchor.download = t('dialog.defaultPresetFilename');
        document.body.appendChild(anchor);
        anchor.click();
        document.body.removeChild(anchor);
        URL.revokeObjectURL(url);
        showToast(t('app.presetsExported'));
      } catch (error) {
        console.error('Failed to export presets:', error);
      }
      return;
    }

    try {
      const result = await window.electron.showSaveDialog({
        title: t('menu.exportPresets'),
        defaultPath: t('dialog.defaultPresetFilename'),
        filters: [{ name: t('dialog.filterJson'), extensions: ['json'] }]
      });

      if (result.canceled || !result.filePath) return;
      const saved = await window.electron.writeFile(result.filePath, JSON.stringify({ speakers: presetsRef.current, annotations: annotationPresetsRef.current }, null, 2));
      if (!saved) {
        throw new Error('The preset file could not be written');
      }
      showToast(t('app.presetsExported'));
    } catch (error) {
      console.error('Failed to export presets:', error);
    }
  };

  const handleCopyPreviewToClipboard = async (e: React.MouseEvent<HTMLDivElement> | React.MouseEvent<HTMLButtonElement>) => {
    e.preventDefault();
    e.stopPropagation();
    if (!previewFrameRef.current) return;

    const frame = previewFrameRef.current;

    try {
      const innerContent = frame.innerHTML;
      const fullCss = Array.from(document.styleSheets).reduce((css, sheet) => {
        try {
          return css + '\n' + Array.from(sheet.cssRules).map((r) => r.cssText).join('\n');
        } catch {
          return css;
        }
      }, '');
      const fullHtml = `<!DOCTYPE html>
<html>
  <head>
    <meta charset="utf-8">
    <style>${fullCss}</style>
    <style>
      html, body { margin: 0; padding: 0; overflow: hidden; width: ${canvasWidth}px; height: ${canvasHeight}px; }
    </style>
  </head>
  <body>
    <div style="width:${canvasWidth}px;height:${canvasHeight}px;position:relative;overflow:hidden;">
      ${innerContent}
    </div>
  </body>
</html>`;
      if (window.electron) {
        const ok = await window.electron.capturePreviewToClipboard({
          html: fullHtml,
          width: canvasWidth,
          height: canvasHeight,
        });
        if (ok) {
          showToast(t('app.previewCopied'));
          return;
        }
      }
    } catch (error: any) {
      console.error('Failed to capture preview at export resolution:', error);
    }

    try {
      if (window.electron) {
        const rect = frame.getBoundingClientRect();
        await window.electron.captureRectToClipboard({
          x: Math.round(rect.left),
          y: Math.round(rect.top),
          width: Math.round(rect.width),
          height: Math.round(rect.height)
        });
        showToast(t('app.previewCopied'));
      }
    } catch (error: any) {
      console.error('Failed to capture preview fallback:', error);
    }
  };

  const [toastMessage, setToastMessage] = useState<string | null>(null);
  const [showAboutModal, setShowAboutModal] = useState(false);
  const [showStyleManager, setShowStyleManager] = useState(false);
  const [styleManagerPresetTarget, setStyleManagerPresetTarget] = useState<string | null>(null);
  const openStyleManagerAtPreset = useCallback((presetName: string) => {
    setStyleManagerPresetTarget(presetName);
    setShowStyleManager(true);
  }, []);
  const rememberRecentProject = useCallback((path: string | null | undefined) => {
    if (!path) return;
    setRecentProject(path);
    setConfig((prev: any) => {
      const prevUi = prev?.ui || DEFAULT_UI_CONFIG;
      const nextRecentProjects = [path, ...(prevUi.recentProjects || []).filter((item: string) => item !== path)].slice(0, 10);
      if (prevUi.recentProject === path && JSON.stringify(prevUi.recentProjects || []) === JSON.stringify(nextRecentProjects)) {
        return prev;
      }
      return {
        ...prev,
        ui: {
          ...prevUi,
          recentProject: path,
          recentProjects: nextRecentProjects,
        }
      };
    });
  }, []);
  const removeRecentProject = useCallback((path: string) => {
    if (!path) return;
    setConfig((prev: any) => {
      const prevUi = prev?.ui || DEFAULT_UI_CONFIG;
      const nextRecentProjects = (prevUi.recentProjects || []).filter((item: string) => item !== path);
      const nextRecentProject = prevUi.recentProject === path ? (nextRecentProjects[0] || null) : prevUi.recentProject;
      if (nextRecentProject === prevUi.recentProject && JSON.stringify(nextRecentProjects) === JSON.stringify(prevUi.recentProjects || [])) {
        return prev;
      }
      setRecentProject((current) => (current === path ? nextRecentProject : current));
      return {
        ...prev,
        ui: {
          ...prevUi,
          recentProject: nextRecentProject,
          recentProjects: nextRecentProjects,
        }
      };
    });
  }, []);
  const [isCheckingUpdates, setIsCheckingUpdates] = useState(false);
  const [updateResult, setUpdateResult] = useState<UpdateCheckResult | null>(null);
  const [hasUpdateAvailable, setHasUpdateAvailable] = useState(false);
  useEffect(() => {
    if (!window.electron) return;
    window.electron.checkForUpdates().then((result) => {
      if (result?.hasUpdate) {
        setHasUpdateAvailable(true);
      }
    }).catch(() => {});
  }, []);
  const language = (config.language || 'zh-CN') as Language;
  const t = useCallback((key: string, vars?: Record<string, string | number>) => translate(language, key, vars), [language]);
  const themeColor = themeColorState || (isDarkMode ? DARK_THEME_DEFAULT : LIGHT_THEME_DEFAULT);
  const secondaryPreset = secondaryThemeColorState || SECONDARY_THEME_DEFAULT;
  const secondaryThemeColor = getSecondaryThemeColor(secondaryPreset, isDarkMode);
  useEffect(() => {
    biliup.setAppearance({ language, isDarkMode, themeColor, secondaryThemeColor });
  }, [biliup.setAppearance, language, isDarkMode, themeColor, secondaryThemeColor]);
  const uiTheme = createThemeTokens(themeColor, isDarkMode);
  const secondaryTextColor = getSecondaryTextColor(secondaryThemeColor, isDarkMode);
  const appBackground = isDarkMode
    ? `linear-gradient(180deg, ${uiTheme.appBg} 0%, ${uiTheme.appBg} 74%, ${secondaryThemeColor}14 100%)`
    : `linear-gradient(180deg, ${uiTheme.appBg} 0%, ${uiTheme.appBg} 78%, ${secondaryThemeColor}12 100%)`;
  const toastTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [toastType, setToastType] = useState<ToastType>('info');
  useEffect(() => () => { if (toastTimer.current) clearTimeout(toastTimer.current); }, []);
  const showToast = useCallback((msg: string, type: ToastType = 'info') => {
    if (toastTimer.current) clearTimeout(toastTimer.current);
    setToastMessage(msg); setToastType(type);
    toastTimer.current = setTimeout(() => setToastMessage(null), 3000);
  }, []);

  const openExternalUrl = useCallback(async (url: string) => {
    if (window.electron) {
      await window.electron.openExternal(url);
      return;
    }
    window.open(url, '_blank', 'noopener,noreferrer');
  }, []);

  const handleOpenExportLogDirectory = useCallback(async () => {
    if (!window.electron) {
      return;
    }
    const ok = await window.electron.openExportLogDir();
    if (!ok) {
      showToast(t('app.openExportLogDirFailed'), 'error');
    }
  }, [showToast, t]);

  const handleCheckForUpdates = useCallback(async (automatic = false) => {
    if (isCheckingUpdates) return;
    setIsCheckingUpdates(true);
    setUpdateResult(null);
    try {
      const result = window.electron ? await window.electron.checkForUpdates() : await fetchLatestRelease();
      setUpdateResult(result);
      if (result.ok) setHasUpdateAvailable(!!result.hasUpdate);
      if (!automatic) {
        showToast(result.ok ? (result.hasUpdate ? `${t('about.updateAvailable')}: v${result.latestVersion}` : t('about.upToDate')) : t('about.updateCheckFailed'));
      }
    } catch (error) {
      setUpdateResult({ ok: false, error: error instanceof Error ? error.message : 'Unknown error' });
      if (!automatic) showToast(t('about.updateCheckFailed'), 'error');
    } finally {
      setIsCheckingUpdates(false);
    }
  }, [isCheckingUpdates, showToast, t]);

  const handleRequestRemoveSpeaker = useCallback((speakerKey: string) => {
    const speaker = config.speakers?.[speakerKey];
    if (!speaker || speaker.type === 'annotation') {
      return;
    }

    const nonAnnotationKeys = Object.keys(config.speakers || {}).filter((key) => config.speakers[key]?.type !== 'annotation');
    if (nonAnnotationKeys.length <= 1) {
      showToast(t('speakers.keepAtLeastOne'));
      return;
    }

    const replacementCandidates = nonAnnotationKeys.filter((key) => key !== speakerKey);
    const affectedCount = subtitles.filter((sub) => sub.speakerId === speakerKey).length;
    if (affectedCount === 0) {
      pushHistorySnapshot();
      setConfig((prev: any) => {
        const nextSpeakers = { ...(prev?.speakers || {}) };
        delete nextSpeakers[speakerKey];
        return {
          ...prev,
          speakers: nextSpeakers
        };
      });
      markProjectDirty();
      return;
    }

    setSpeakerReplaceDialog({
      speakerKey,
      replacementKey: replacementCandidates[0] || '',
      affectedCount
    });
  }, [config.speakers, markProjectDirty, pushHistorySnapshot, showToast, subtitles, t]);

  const confirmRemoveSpeakerWithReplacement = useCallback(() => {
    if (!speakerReplaceDialog) {
      return;
    }

    const { speakerKey, replacementKey } = speakerReplaceDialog;
    if (!replacementKey || config.speakers?.[replacementKey]?.type === 'annotation') {
      return;
    }

    pushHistorySnapshot();
    setSubtitles((prev) => prev.map((sub) => (sub.speakerId === speakerKey ? {
      ...sub,
      speakerId: replacementKey
    } : sub)));
    setConfig((prev: any) => {
      const nextSpeakers = { ...(prev?.speakers || {}) };
      delete nextSpeakers[speakerKey];
      return {
        ...prev,
        speakers: nextSpeakers
      };
    });
    markProjectDirty();
    setSpeakerReplaceDialog(null);
    showToast(t('speakers.bulkReassignDone'));
  }, [config.speakers, markProjectDirty, pushHistorySnapshot, showToast, speakerReplaceDialog, t]);

  const loadWebSavedProject = useCallback(() => {
    const saved = localStorage.getItem(STORAGE_KEY);
    if (!saved) {
      return false;
    }

    try {
      const parsed = JSON.parse(saved);
      const validatedConfig = validateProjectConfig(parsed);
      const requiresAudioReload = Boolean(validatedConfig.audioPath);
      const fallbackExportEnd = getProjectContentEnd(validatedConfig);
      const restoredConfig = requiresAudioReload
        ? {
            ...validatedConfig,
            audioPath: '',
            exportRange: { start: 0, end: fallbackExportEnd },
            exportRangeCustomized: false,
          }
        : validatedConfig;
      const normalizedRestoredConfig = restoredConfig.subtitleFormat
        ? restoredConfig
        : { ...restoredConfig, subtitleFormat: restoredConfig.assPath ? 'ass' : (restoredConfig.content?.length ? 'srt' : 'ass') };
      clearHistory();
      clearProjectDirty();
      setProjectPath('web-demo');
      setConfig((previous: any) => ({
        ...normalizedRestoredConfig,
        ui: previous?.ui || DEFAULT_UI_CONFIG,
      }));
      // A saved web project cannot reconstruct a local ASS path. Its serialized
      // content is authoritative, so never treat assPath as ASS source text.
      setWebAssContent(null);
      rememberRecentProject(parsed?.projectTitle || 'web-demo');
      savedSpeakerNamesRef.current = getSpeakerNameSnapshot(normalizedRestoredConfig.speakers);
      if (requiresAudioReload) {
        showToast(t('app.projectLoadedNeedAudio'), 'success');
      }
      return true;
    } catch (error) {
      console.error('Failed to restore web project from localStorage:', error);
      return false;
    }
  }, [clearHistory, clearProjectDirty, showToast]);

  useEffect(() => {
    if (window.electron) {
      return;
    }

    const saved = localStorage.getItem(STORAGE_KEY);
    if (!saved) {
      return;
    }

    try {
      const parsed = JSON.parse(saved);
      rememberRecentProject(parsed?.projectTitle || 'web-demo');
    } catch (error) {
      console.error('Failed to parse saved web project metadata:', error);
    }
  }, []);

  useEffect(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') {
      return;
    }

    const mediaQuery = window.matchMedia('(prefers-color-scheme: dark)');
    const applyScheme = (matches: boolean) => {
      setIsDarkMode(matches);
    };

    applyScheme(mediaQuery.matches);

    const handleChange = (event: MediaQueryListEvent) => {
      applyScheme(event.matches);
    };

    mediaQuery.addEventListener('change', handleChange);
    return () => mediaQuery.removeEventListener('change', handleChange);
  }, []);

  useEffect(() => {
    if (renderTransactionRevision !== transactionRevisionRef.current) return;
    const ui = config.ui || DEFAULT_UI_CONFIG;
    uiHydrationPendingRef.current = true;
    setIsDarkMode(Boolean(ui.isDarkMode));
    lastUiSyncSnapshotRef.current = JSON.stringify({
      isDarkMode: ui.isDarkMode,
      themeColor: ui.themeColor,
      secondaryThemeColor: ui.secondaryThemeColor,
      autoSaveProject: Boolean(ui.autoSaveProject),
      projectAssetsCacheEnabled: Boolean(ui.projectAssetsCacheEnabled),
      proxy: ui.proxy || '',
      settingsPosition: ui.settingsPosition,
      uiFontScale: Number(ui.uiFontScale ?? DEFAULT_UI_CONFIG.uiFontScale),
      waveformZoomLevel: clampWaveformZoom(Number(ui.waveformZoomLevel ?? DEFAULT_UI_CONFIG.waveformZoomLevel)),
      exportFilenameEditorMode: ui.exportFilenameEditorMode === 'advanced' ? 'advanced' : 'simple',
      subtitlePanelCompactMode: Boolean(ui.subtitlePanelCompactMode),
      recentProject: ui.recentProject,
      bubbleSnapshotBackgroundMode: ui.bubbleSnapshotBackgroundMode || DEFAULT_UI_CONFIG.bubbleSnapshotBackgroundMode,
      bubbleSnapshotBackgroundColor: String(ui.bubbleSnapshotBackgroundColor ?? DEFAULT_UI_CONFIG.bubbleSnapshotBackgroundColor),
      bubbleSnapshotCustomBackgroundImage: String(ui.bubbleSnapshotCustomBackgroundImage ?? DEFAULT_UI_CONFIG.bubbleSnapshotCustomBackgroundImage),
      bubbleSnapshotBackgroundImageSizing: ui.bubbleSnapshotBackgroundImageSizing === 'tile' ? 'tile' : DEFAULT_UI_CONFIG.bubbleSnapshotBackgroundImageSizing,
      bubbleSnapshotTileAlign: ui.bubbleSnapshotTileAlign === 'left' || ui.bubbleSnapshotTileAlign === 'right' ? ui.bubbleSnapshotTileAlign : 'center',
      bubbleSnapshotBackgroundBlur: Number(ui.bubbleSnapshotBackgroundBlur ?? DEFAULT_UI_CONFIG.bubbleSnapshotBackgroundBlur),
      bubbleSnapshotBackgroundBrightness: Number(ui.bubbleSnapshotBackgroundBrightness ?? DEFAULT_UI_CONFIG.bubbleSnapshotBackgroundBrightness),
      bubbleSnapshotSidePadding: Number(ui.bubbleSnapshotSidePadding ?? DEFAULT_UI_CONFIG.bubbleSnapshotSidePadding),
      bubbleSnapshotBubbleWidthPercent: Number(ui.bubbleSnapshotBubbleWidthPercent ?? DEFAULT_UI_CONFIG.bubbleSnapshotBubbleWidthPercent),
      bubbleSnapshotExportScale: Number(ui.bubbleSnapshotExportScale ?? DEFAULT_UI_CONFIG.bubbleSnapshotExportScale),
      presets: ui.presets ?? DEFAULT_UI_CONFIG.presets,
      annotationPresets: ui.annotationPresets ?? DEFAULT_UI_CONFIG.annotationPresets,
      fontPresets: ui.fontPresets ?? DEFAULT_UI_CONFIG.fontPresets,
    });
    setThemeColorState((prev: string) => (prev === ui.themeColor ? prev : ui.themeColor));
    setSecondaryThemeColorState((prev: string) => (prev === ui.secondaryThemeColor ? prev : ui.secondaryThemeColor));
    setAutoSaveProject((prev: boolean) => (prev === Boolean(ui.autoSaveProject) ? prev : Boolean(ui.autoSaveProject)));
    setProjectAssetsCacheEnabled((prev: boolean) => (prev === Boolean(ui.projectAssetsCacheEnabled) ? prev : Boolean(ui.projectAssetsCacheEnabled)));
    setProxyState((prev: string) => (prev === (ui.proxy || '') ? prev : (ui.proxy || '')));
    setSettingsPosition((prev: 'left' | 'right') => (prev === ui.settingsPosition ? prev : ui.settingsPosition));
    setUiFontScale((prev: number) => (prev === Number(ui.uiFontScale ?? DEFAULT_UI_CONFIG.uiFontScale) ? prev : Number(ui.uiFontScale ?? DEFAULT_UI_CONFIG.uiFontScale)));
    setWaveformZoomLevel((prev: number) => {
      const next = clampWaveformZoom(Number(ui.waveformZoomLevel ?? DEFAULT_UI_CONFIG.waveformZoomLevel));
      return prev === next ? prev : next;
    });
    setExportFilenameEditorMode((prev: 'simple' | 'advanced') => {
      const next = ui.exportFilenameEditorMode === 'advanced' ? 'advanced' : 'simple';
      return prev === next ? prev : next;
    });
    setSubtitlePanelCompactMode((prev: boolean) => (prev === Boolean(ui.subtitlePanelCompactMode) ? prev : Boolean(ui.subtitlePanelCompactMode)));
    setBubbleSnapshotBackgroundMode((prev: 'project' | 'transparent' | 'solid' | 'custom-image') => (prev === (ui.bubbleSnapshotBackgroundMode || DEFAULT_UI_CONFIG.bubbleSnapshotBackgroundMode) ? prev : (ui.bubbleSnapshotBackgroundMode || DEFAULT_UI_CONFIG.bubbleSnapshotBackgroundMode)));
    setBubbleSnapshotBackgroundColor((prev: string) => (prev === String(ui.bubbleSnapshotBackgroundColor ?? DEFAULT_UI_CONFIG.bubbleSnapshotBackgroundColor) ? prev : String(ui.bubbleSnapshotBackgroundColor ?? DEFAULT_UI_CONFIG.bubbleSnapshotBackgroundColor)));
    setBubbleSnapshotCustomBackgroundImage((prev: string) => (prev === String(ui.bubbleSnapshotCustomBackgroundImage ?? DEFAULT_UI_CONFIG.bubbleSnapshotCustomBackgroundImage) ? prev : String(ui.bubbleSnapshotCustomBackgroundImage ?? DEFAULT_UI_CONFIG.bubbleSnapshotCustomBackgroundImage)));
    setBubbleSnapshotBackgroundImageSizing((prev: 'fit-width' | 'tile') => (prev === (ui.bubbleSnapshotBackgroundImageSizing === 'tile' ? 'tile' : DEFAULT_UI_CONFIG.bubbleSnapshotBackgroundImageSizing) ? prev : (ui.bubbleSnapshotBackgroundImageSizing === 'tile' ? 'tile' : DEFAULT_UI_CONFIG.bubbleSnapshotBackgroundImageSizing)));
    setBubbleSnapshotTileAlign((prev: 'left' | 'center' | 'right') => {
      const next = ui.bubbleSnapshotTileAlign === 'left' || ui.bubbleSnapshotTileAlign === 'right' ? ui.bubbleSnapshotTileAlign : 'center';
      return prev === next ? prev : next;
    });
    setBubbleSnapshotBackgroundBlur((prev: number) => (prev === Number(ui.bubbleSnapshotBackgroundBlur ?? DEFAULT_UI_CONFIG.bubbleSnapshotBackgroundBlur) ? prev : Number(ui.bubbleSnapshotBackgroundBlur ?? DEFAULT_UI_CONFIG.bubbleSnapshotBackgroundBlur)));
    setBubbleSnapshotBackgroundBrightness((prev: number) => (prev === Number(ui.bubbleSnapshotBackgroundBrightness ?? DEFAULT_UI_CONFIG.bubbleSnapshotBackgroundBrightness) ? prev : Number(ui.bubbleSnapshotBackgroundBrightness ?? DEFAULT_UI_CONFIG.bubbleSnapshotBackgroundBrightness)));
    setBubbleSnapshotSidePadding((prev: number) => (prev === Number(ui.bubbleSnapshotSidePadding ?? DEFAULT_UI_CONFIG.bubbleSnapshotSidePadding) ? prev : Number(ui.bubbleSnapshotSidePadding ?? DEFAULT_UI_CONFIG.bubbleSnapshotSidePadding)));
    setBubbleSnapshotBubbleWidthPercent((prev: number) => (prev === Number(ui.bubbleSnapshotBubbleWidthPercent ?? DEFAULT_UI_CONFIG.bubbleSnapshotBubbleWidthPercent) ? prev : Number(ui.bubbleSnapshotBubbleWidthPercent ?? DEFAULT_UI_CONFIG.bubbleSnapshotBubbleWidthPercent)));
    setBubbleSnapshotExportScale((prev: number) => (prev === Number(ui.bubbleSnapshotExportScale ?? DEFAULT_UI_CONFIG.bubbleSnapshotExportScale) ? prev : Number(ui.bubbleSnapshotExportScale ?? DEFAULT_UI_CONFIG.bubbleSnapshotExportScale)));
    if (window.electron) {
      setRecentProject((prev: string | null) => (prev === ui.recentProject ? prev : ui.recentProject));
    }
    setPresets((prev: Record<string, any>) => {
      const next = ui.presets ?? DEFAULT_UI_CONFIG.presets;
      if (prev === next) return prev;
      if (JSON.stringify(prev) === JSON.stringify(next)) return prev;
      return next;
    });
    setAnnotationPresets((prev: Record<string, any>) => {
      const next = ui.annotationPresets ?? DEFAULT_UI_CONFIG.annotationPresets;
      if (prev === next) return prev;
      if (JSON.stringify(prev) === JSON.stringify(next)) return prev;
      return next;
    });
    setFontPresets((prev: FontPresetMap) => {
      const next = ui.fontPresets ?? DEFAULT_UI_CONFIG.fontPresets;
      if (prev === next) return prev;
      if (JSON.stringify(prev) === JSON.stringify(next)) return prev;
      return next;
    });
  }, [config.ui]);

  useEffect(() => {
    if (renderTransactionRevision !== transactionRevisionRef.current) return;
    if (!hasHydratedElectronConfigRef.current) {
      uiHydrationPendingRef.current = false;
      return;
    }
    if (uiHydrationPendingRef.current) {
      uiHydrationPendingRef.current = false;
      return;
    }

    const nextUiSnapshot = JSON.stringify({
      isDarkMode,
      themeColor: themeColorState || (isDarkMode ? DARK_THEME_DEFAULT : LIGHT_THEME_DEFAULT),
      secondaryThemeColor: secondaryThemeColorState || DEFAULT_UI_CONFIG.secondaryThemeColor,
      autoSaveProject,
      projectAssetsCacheEnabled,
      proxy: proxyState.trim(),
      settingsPosition,
      uiFontScale,
      waveformZoomLevel,
      exportFilenameEditorMode,
      subtitlePanelCompactMode,
      recentProject,
      bubbleSnapshotBackgroundMode,
      bubbleSnapshotBackgroundColor,
      bubbleSnapshotCustomBackgroundImage,
      bubbleSnapshotBackgroundImageSizing,
      bubbleSnapshotTileAlign,
      bubbleSnapshotBackgroundBlur,
      bubbleSnapshotBackgroundBrightness,
      bubbleSnapshotSidePadding,
      bubbleSnapshotBubbleWidthPercent,
      bubbleSnapshotExportScale,
      presets,
      annotationPresets,
      fontPresets,
    });

    if (lastUiSyncSnapshotRef.current === nextUiSnapshot) {
      return;
    }

    setConfig((prev: any) => {
      const prevUi = prev.ui || DEFAULT_UI_CONFIG;
      const nextPresets = presets;
      const nextAnnotationPresets = annotationPresets;
      const nextFontPresets = fontPresets;
      const samePresets = prevUi.presets === nextPresets || JSON.stringify(prevUi.presets || {}) === JSON.stringify(nextPresets || {});
      const sameAnnotationPresets = prevUi.annotationPresets === nextAnnotationPresets || JSON.stringify(prevUi.annotationPresets || {}) === JSON.stringify(nextAnnotationPresets || {});
      const sameFontPresets = prevUi.fontPresets === nextFontPresets || JSON.stringify(prevUi.fontPresets || {}) === JSON.stringify(nextFontPresets || {});
      if (
        prevUi.isDarkMode === isDarkMode &&
        prevUi.themeColor === (themeColorState || (isDarkMode ? DARK_THEME_DEFAULT : LIGHT_THEME_DEFAULT)) &&
        prevUi.secondaryThemeColor === (secondaryThemeColorState || DEFAULT_UI_CONFIG.secondaryThemeColor) &&
        prevUi.autoSaveProject === autoSaveProject &&
        Boolean(prevUi.projectAssetsCacheEnabled) === projectAssetsCacheEnabled &&
        prevUi.proxy === proxyState.trim() &&
        prevUi.settingsPosition === settingsPosition &&
        Number(prevUi.uiFontScale ?? DEFAULT_UI_CONFIG.uiFontScale) === uiFontScale &&
        String(prevUi.exportFilenameEditorMode ?? DEFAULT_UI_CONFIG.exportFilenameEditorMode) === exportFilenameEditorMode &&
        Boolean(prevUi.subtitlePanelCompactMode) === subtitlePanelCompactMode &&
        prevUi.recentProject === recentProject &&
        String(prevUi.bubbleSnapshotBackgroundMode ?? DEFAULT_UI_CONFIG.bubbleSnapshotBackgroundMode) === bubbleSnapshotBackgroundMode &&
        String(prevUi.bubbleSnapshotBackgroundColor ?? DEFAULT_UI_CONFIG.bubbleSnapshotBackgroundColor) === bubbleSnapshotBackgroundColor &&
        String(prevUi.bubbleSnapshotCustomBackgroundImage ?? DEFAULT_UI_CONFIG.bubbleSnapshotCustomBackgroundImage) === bubbleSnapshotCustomBackgroundImage &&
        String(prevUi.bubbleSnapshotBackgroundImageSizing ?? DEFAULT_UI_CONFIG.bubbleSnapshotBackgroundImageSizing) === bubbleSnapshotBackgroundImageSizing &&
        (prevUi.bubbleSnapshotTileAlign === 'left' || prevUi.bubbleSnapshotTileAlign === 'right' ? prevUi.bubbleSnapshotTileAlign : 'center') === bubbleSnapshotTileAlign &&
        Number(prevUi.bubbleSnapshotBackgroundBlur ?? DEFAULT_UI_CONFIG.bubbleSnapshotBackgroundBlur) === bubbleSnapshotBackgroundBlur &&
        Number(prevUi.bubbleSnapshotBackgroundBrightness ?? DEFAULT_UI_CONFIG.bubbleSnapshotBackgroundBrightness) === bubbleSnapshotBackgroundBrightness &&
        Number(prevUi.bubbleSnapshotSidePadding ?? DEFAULT_UI_CONFIG.bubbleSnapshotSidePadding) === bubbleSnapshotSidePadding &&
        Number(prevUi.bubbleSnapshotBubbleWidthPercent ?? DEFAULT_UI_CONFIG.bubbleSnapshotBubbleWidthPercent) === bubbleSnapshotBubbleWidthPercent &&
        Number(prevUi.bubbleSnapshotExportScale ?? DEFAULT_UI_CONFIG.bubbleSnapshotExportScale) === bubbleSnapshotExportScale &&
        samePresets &&
        sameAnnotationPresets &&
        sameFontPresets
      ) {
        return prev;
      }

      lastUiSyncSnapshotRef.current = nextUiSnapshot;

      return {
        ...prev,
        ui: {
          ...prevUi,
          isDarkMode,
          themeColor: themeColorState || (isDarkMode ? DARK_THEME_DEFAULT : LIGHT_THEME_DEFAULT),
          secondaryThemeColor: secondaryThemeColorState || DEFAULT_UI_CONFIG.secondaryThemeColor,
          autoSaveProject,
          projectAssetsCacheEnabled,
          proxy: proxyState.trim(),
          settingsPosition,
          uiFontScale,
          exportFilenameEditorMode,
          subtitlePanelCompactMode,
          recentProject,
          bubbleSnapshotBackgroundMode,
          bubbleSnapshotBackgroundColor,
          bubbleSnapshotCustomBackgroundImage,
          bubbleSnapshotBackgroundImageSizing,
          bubbleSnapshotTileAlign,
          bubbleSnapshotBackgroundBlur,
          bubbleSnapshotBackgroundBrightness,
          bubbleSnapshotSidePadding,
          bubbleSnapshotBubbleWidthPercent,
          bubbleSnapshotExportScale,
          presets: nextPresets,
          annotationPresets: nextAnnotationPresets,
          fontPresets: nextFontPresets,
        },
      };
    });
  }, [config.ui, autoSaveProject, projectAssetsCacheEnabled, isDarkMode, themeColorState, secondaryThemeColorState, proxyState, settingsPosition, uiFontScale, exportFilenameEditorMode, subtitlePanelCompactMode, recentProject, bubbleSnapshotBackgroundMode, bubbleSnapshotBackgroundColor, bubbleSnapshotCustomBackgroundImage, bubbleSnapshotBackgroundImageSizing, bubbleSnapshotTileAlign, bubbleSnapshotBackgroundBlur, bubbleSnapshotBackgroundBrightness, bubbleSnapshotSidePadding, bubbleSnapshotBubbleWidthPercent, bubbleSnapshotExportScale, presets, annotationPresets, fontPresets]);

  useEffect(() => {
    if (audioVolumePersistTimeoutRef.current !== null) {
      return;
    }

    setAudioVolume((prev) => (prev === persistedAudioVolume ? prev : persistedAudioVolume));
  }, [persistedAudioVolume]);

  useEffect(() => {
    if (audioVolume === persistedAudioVolume) {
      if (audioVolumePersistTimeoutRef.current !== null) {
        window.clearTimeout(audioVolumePersistTimeoutRef.current);
        audioVolumePersistTimeoutRef.current = null;
      }
      return;
    }

    if (audioVolumePersistTimeoutRef.current !== null) {
      window.clearTimeout(audioVolumePersistTimeoutRef.current);
    }

    const revision = transactionRevisionRef.current;
    const timerId = window.setTimeout(() => {
      if (audioVolumePersistTimeoutRef.current === timerId) {
        audioVolumePersistTimeoutRef.current = null;
      }
      if (revision !== transactionRevisionRef.current) return;
      setConfig((prev: any) => {
        const prevUi = prev.ui || DEFAULT_UI_CONFIG;
        if (Number(prevUi.audioVolume ?? DEFAULT_UI_CONFIG.audioVolume) === audioVolume) {
          return prev;
        }

        return {
          ...prev,
          ui: {
            ...prevUi,
            audioVolume,
          },
        };
      });
    }, 1000);
    audioVolumePersistTimeoutRef.current = timerId;

    return () => {
      if (audioVolumePersistTimeoutRef.current === timerId) {
        window.clearTimeout(audioVolumePersistTimeoutRef.current);
        audioVolumePersistTimeoutRef.current = null;
      }
    };
  }, [audioVolume, persistedAudioVolume]);

  useEffect(() => {
    if (waveformZoomPersistTimeoutRef.current !== null) {
      return;
    }

    setWaveformZoomLevel((prev) => (prev === persistedWaveformZoomLevel ? prev : persistedWaveformZoomLevel));
  }, [persistedWaveformZoomLevel]);

  useEffect(() => {
    if (waveformZoomLevel === persistedWaveformZoomLevel) {
      if (waveformZoomPersistTimeoutRef.current !== null) {
        window.clearTimeout(waveformZoomPersistTimeoutRef.current);
        waveformZoomPersistTimeoutRef.current = null;
      }
      return;
    }

    if (waveformZoomPersistTimeoutRef.current !== null) {
      window.clearTimeout(waveformZoomPersistTimeoutRef.current);
    }

    const revision = transactionRevisionRef.current;
    const timerId = window.setTimeout(() => {
      if (waveformZoomPersistTimeoutRef.current === timerId) {
        waveformZoomPersistTimeoutRef.current = null;
      }
      if (revision !== transactionRevisionRef.current) return;
      setConfig((prev: any) => {
        const prevUi = prev.ui || DEFAULT_UI_CONFIG;
        if (Number(prevUi.waveformZoomLevel ?? DEFAULT_UI_CONFIG.waveformZoomLevel) === waveformZoomLevel) {
          return prev;
        }

        return {
          ...prev,
          ui: {
            ...prevUi,
            waveformZoomLevel,
          },
        };
      });
    }, 1000);
    waveformZoomPersistTimeoutRef.current = timerId;

    return () => {
      if (waveformZoomPersistTimeoutRef.current === timerId) {
        window.clearTimeout(waveformZoomPersistTimeoutRef.current);
        waveformZoomPersistTimeoutRef.current = null;
      }
    };
  }, [waveformZoomLevel, persistedWaveformZoomLevel]);

  useEffect(() => {
    const root = document.documentElement;
    const previousFontSize = root.style.fontSize;
    root.style.fontSize = `${uiFontScale * 100}%`;
    return () => {
      root.style.fontSize = previousFontSize;
    };
  }, [uiFontScale]);

  // Shared accent for the global focus ring and themed stepper buttons.
  useEffect(() => {
    const root = document.documentElement;
    const scrollbarColors = getScrollbarColors(secondaryTextColor, isDarkMode);
    root.style.setProperty('--picker-bg', uiTheme.panelBgElevated);
    root.style.setProperty('--picker-border', uiTheme.border);
    root.style.setProperty('--picker-text', uiTheme.text);
    root.style.setProperty('--podchat-scrollbar-thumb', scrollbarColors.thumb);
    root.style.setProperty('--podchat-scrollbar-thumb-hover', scrollbarColors.hover);
    const previousAccent = root.style.getPropertyValue('--podchat-accent');
    const previousSpinColor = root.style.getPropertyValue('--pomchat-number-spin-color');
    root.style.setProperty('--podchat-accent', secondaryThemeColor);
    root.style.setProperty('--pomchat-number-spin-color', secondaryTextColor);
    return () => {
      root.style.removeProperty('--picker-bg');
      root.style.removeProperty('--picker-border');
      root.style.removeProperty('--picker-text');
      root.style.removeProperty('--podchat-scrollbar-thumb');
      root.style.removeProperty('--podchat-scrollbar-thumb-hover');
      if (previousAccent) root.style.setProperty('--podchat-accent', previousAccent);
      else root.style.removeProperty('--podchat-accent');
      if (previousSpinColor) root.style.setProperty('--pomchat-number-spin-color', previousSpinColor);
      else root.style.removeProperty('--pomchat-number-spin-color');
    };
  }, [secondaryThemeColor, secondaryTextColor, uiTheme]);

  useEffect(() => {
    if (!window.electron || !hasHydratedElectronConfigRef.current) return;
    window.electron.setProxy(proxyState.trim()).catch((err: any) => {
      console.error('Failed to apply proxy settings:', err);
    });
  }, [proxyState]);

  const handleThemeColorChangeTracked = useCallback((color: string) => {
    if (color === themeColorStateRef.current) return;
    runThemeColorTransition(() => {
      previewHistoryChange('themeColor', () => setThemeColorState(color));
    });
  }, [previewHistoryChange, themeColorStateRef]);

  const handleSecondaryThemeColorChangeTracked = useCallback((color: string) => {
    if (color === secondaryThemeColorStateRef.current) return;
    runThemeColorTransition(() => {
      previewHistoryChange('secondaryThemeColor', () => setSecondaryThemeColorState(color));
    });
  }, [previewHistoryChange, secondaryThemeColorStateRef]);

  const handleSwapThemeColorsTracked = useCallback(() => {
    const currentPrimary = themeColorStateRef.current || (isDarkModeRef.current ? DARK_THEME_DEFAULT : LIGHT_THEME_DEFAULT);
    const currentSecondary = secondaryThemeColorStateRef.current || SECONDARY_THEME_DEFAULT;
    if (currentPrimary === currentSecondary) return;
    runThemeColorTransition(() => {
      previewHistoryChange('themeColorSwap', () => {
        setThemeColorState(currentSecondary);
        setSecondaryThemeColorState(currentPrimary);
      });
    });
  }, [isDarkModeRef, previewHistoryChange, secondaryThemeColorStateRef, themeColorStateRef]);

  const handleProxyChangeTracked = useCallback((nextProxy: string) => {
    previewHistoryChange('proxy', () => setProxyState(nextProxy));
  }, [previewHistoryChange]);

  const handleAudioVolumeChangeTracked = useCallback((value: number) => {
    const nextVolume = Math.max(0, Math.min(1, Number(value.toFixed(2))));
    if (audioVolume === nextVolume) {
      return;
    }
    previewHistoryChange('audioVolume', () => setAudioVolume(nextVolume));
  }, [audioVolume, previewHistoryChange]);

  const handleWaveformZoomLevelChangeTracked = useCallback((value: number) => {
    const nextZoomLevel = Number(clampWaveformZoom(value).toFixed(4));
    if (waveformZoomLevel === nextZoomLevel) {
      return;
    }
    previewHistoryChange('waveformZoomLevel', () => setWaveformZoomLevel(nextZoomLevel));
  }, [previewHistoryChange, waveformZoomLevel]);

  const handleSubtitlePanelCompactModeChange = useCallback((enabled: boolean) => {
    if (subtitlePanelCompactMode === enabled) {
      return;
    }
    previewHistoryChange('subtitlePanelCompactMode', () => setSubtitlePanelCompactMode(enabled));
  }, [previewHistoryChange, subtitlePanelCompactMode]);

  const handleBubbleSnapshotBackgroundModeChange = useCallback((value: 'project' | 'transparent' | 'solid' | 'custom-image') => {
    previewHistoryChange('bubbleSnapshot', () => setBubbleSnapshotBackgroundMode(value));
  }, [previewHistoryChange]);

  const handleBubbleSnapshotBackgroundColorChange = useCallback((value: string) => {
    previewHistoryChange('bubbleSnapshot', () => setBubbleSnapshotBackgroundColor(value));
  }, [previewHistoryChange]);

  const handleBubbleSnapshotCustomBackgroundImageChange = useCallback((value: string) => {
    previewHistoryChange('bubbleSnapshot', () => setBubbleSnapshotCustomBackgroundImage(value));
  }, [previewHistoryChange]);

  const handleBubbleSnapshotBackgroundImageSizingChange = useCallback((value: 'fit-width' | 'tile') => {
    previewHistoryChange('bubbleSnapshot', () => setBubbleSnapshotBackgroundImageSizing(value));
  }, [previewHistoryChange]);

  const handleBubbleSnapshotTileAlignChange = useCallback((value: 'left' | 'center' | 'right') => {
    previewHistoryChange('bubbleSnapshot', () => setBubbleSnapshotTileAlign(value));
  }, [previewHistoryChange]);

  const handleBubbleSnapshotBackgroundBlurChange = useCallback((value: number) => {
    previewHistoryChange('bubbleSnapshot', () => setBubbleSnapshotBackgroundBlur(value));
  }, [previewHistoryChange]);

  const handleBubbleSnapshotBackgroundBrightnessChange = useCallback((value: number) => {
    previewHistoryChange('bubbleSnapshot', () => setBubbleSnapshotBackgroundBrightness(value));
  }, [previewHistoryChange]);

  const handleBubbleSnapshotSidePaddingChange = useCallback((value: number) => {
    previewHistoryChange('bubbleSnapshot', () => setBubbleSnapshotSidePadding(value));
  }, [previewHistoryChange]);

  const handleBubbleSnapshotBubbleWidthPercentChange = useCallback((value: number) => {
    previewHistoryChange('bubbleSnapshot', () => setBubbleSnapshotBubbleWidthPercent(value));
  }, [previewHistoryChange]);

  const handleBubbleSnapshotExportScaleChange = useCallback((value: number) => {
    previewHistoryChange('bubbleSnapshot', () => setBubbleSnapshotExportScale(value));
  }, [previewHistoryChange]);

  const handleProjectAssetsCacheEnabledChangeTracked = useCallback((enabled: boolean) => {
    pushHistorySnapshot();
    setProjectAssetsCacheEnabled(enabled);
    markProjectDirty();
  }, [markProjectDirty, pushHistorySnapshot]);

  const handleLanguageChangeTracked = useCallback((nextLanguage: Language) => {
    applyTrackedConfigUpdater((prev: any) => ({ ...prev, language: nextLanguage }));
  }, [applyTrackedConfigUpdater]);

  const handleThemeModeChangeTracked = useCallback((nextDarkMode: boolean) => {
    pushHistorySnapshot();
    setIsDarkMode(nextDarkMode);
    markProjectDirty();
  }, [markProjectDirty, pushHistorySnapshot]);

  const handlePositionChangeTracked = useCallback((nextPosition: 'left' | 'right') => {
    pushHistorySnapshot();
    setSettingsPosition(nextPosition);
    markProjectDirty();
  }, [markProjectDirty, pushHistorySnapshot]);

  const handlePresetsChangeTracked = useCallback((nextPresets: Record<string, any>) => {
    pushHistorySnapshot();
    setPresets(nextPresets);
    setConfig((prev: any) => ({
      ...prev,
      ui: { ...(prev.ui || DEFAULT_UI_CONFIG), presets: nextPresets },
    }));
    markProjectDirty();
  }, [markProjectDirty, pushHistorySnapshot]);

  const handleAnnotationPresetsChangeTracked = useCallback((nextPresets: Record<string, any>) => {
    pushHistorySnapshot();
    setAnnotationPresets(nextPresets);
    setConfig((prev: any) => ({
      ...prev,
      ui: { ...(prev.ui || DEFAULT_UI_CONFIG), annotationPresets: nextPresets },
    }));
    markProjectDirty();
  }, [markProjectDirty, pushHistorySnapshot]);

  const handleFontPresetsChangeTracked = useCallback((nextPresets: FontPresetMap) => {
    pushHistorySnapshot();
    setFontPresets(nextPresets);
    setConfig((prev: any) => ({
      ...prev,
      ui: { ...(prev.ui || DEFAULT_UI_CONFIG), fontPresets: nextPresets },
    }));
    markProjectDirty();
  }, [markProjectDirty, pushHistorySnapshot]);

  // Save config explicitly
  const handleSaveConfig = (options?: { silent?: boolean }) => {
    flushPendingDebouncedConfigCommit();
    const lifecycle = captureProjectLifecycle();
    const saveToken = getHistory().saveToken();
    const latestConfig = { ...createHistorySnapshot().config, ...getProjectConfig() };
    if (!window.electron) {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(latestConfig));
    } else if (isProjectLifecycleCurrent(lifecycle) && getHistory().isSaveCurrent(saveToken)) {
      void enqueueConfigFileOperation(async () => {
        if (!isProjectLifecycleCurrent(lifecycle) || !getHistory().isSaveCurrent(saveToken)) {
          return false;
        }
        const saved = await window.electron!.saveConfig(latestConfig);
        if (!saved) {
          throw new Error('The app config could not be written');
        }
        return true;
      }).catch((err: any) => {
        if (isProjectLifecycleCurrent(lifecycle) && getHistory().isSaveCurrent(saveToken)) {
          console.error('Failed to save config to file:', err);
        }
      });
    }
    if (!options?.silent) {
      showToast(t('app.configSaved'), 'success');
    }
  };

  useEffect(() => {
    if (!themeColorState) {
      setThemeColorState(isDarkMode ? DARK_THEME_DEFAULT : LIGHT_THEME_DEFAULT);
    }
  }, [isDarkMode, themeColorState]);

  // Load config from Electron config file on startup (only once)
  const [electronConfigReady, setElectronConfigReady] = useState(false);
  const [externalProjectPaths, setExternalProjectPaths] = useState<string[]>([]);
  const [openingExternalProject, setOpeningExternalProject] = useState(false);
  const [resolvingUnsavedProject, setResolvingUnsavedProject] = useState(false);
  const [projectSaveError, setProjectSaveError] = useState('');
  const externalProjectBusyRef = useRef(false);
  const hasLoadedElectronConfigRef = useRef(false);
  useEffect(() => {
    if (hasLoadedElectronConfigRef.current || !window.electron) return;
    
    hasLoadedElectronConfigRef.current = true;
    
    const loadElectronConfig = async () => {
      const lifecycle = captureProjectLifecycle();
      const initialSaveToken = getHistory().saveToken();
      try {
        const electronConfig = await window.electron.loadConfig();
        if (electronConfig
          && isProjectLifecycleCurrent(lifecycle)
          && getHistory().isSaveCurrent(initialSaveToken)) {
          const mergedConfig = sanitizeProjectConfig(electronConfig);
          setConfig(mergedConfig);
          savedSpeakerNamesRef.current = getSpeakerNameSnapshot(mergedConfig.speakers);
        }
      } catch (error) {
        console.error('Failed to load config from Electron:', error);
      } finally {
        hasHydratedElectronConfigRef.current = true;
        setElectronConfigReady(true);
      }
    };
    
    loadElectronConfig();
  }, [captureProjectLifecycle, getHistory, isProjectLifecycleCurrent]);

  useEffect(() => {
    if (!window.electron || !electronConfigReady) return;
    const bridge = window.electron;
    const unsubscribe = bridge.onProjectOpenRequested((filePath) => {
      if (typeof filePath !== 'string' || !/\.pomchat$/i.test(filePath)) return;
      setExternalProjectPaths((paths) => paths.includes(filePath) ? paths : [...paths, filePath]);
    });
    void bridge.setProjectOpenListenerReady(true).catch(console.error);
    return () => {
      unsubscribe();
      void bridge.setProjectOpenListenerReady(false).catch(console.error);
    };
  }, [electronConfigReady]);

  // Save config changes to Electron config file (debounced to prevent too frequent saves)
  useEffect(() => {
    // Only save if we have substantive changes (not just on every render)
    if (!window.electron || !hasHydratedElectronConfigRef.current) return;

    const lifecycle = captureProjectLifecycle();
    const saveToken = getHistory().saveToken();
    // Save to file in background without blocking
    const saveTimer = setTimeout(() => {
      if (!isProjectLifecycleCurrent(lifecycle) || !getHistory().isSaveCurrent(saveToken)) {
        return;
      }
      const configToSave = {
        ...createHistorySnapshot().config,
        content: [...subtitlesRef.current]
          .sort((a, b) => a.start - b.start || a.end - b.end)
          .map((subtitle) => ({
            start: subtitle.start,
            end: subtitle.end,
            speaker: subtitle.speakerId,
            type: 'text',
            text: subtitle.text,
            visible: subtitle.visible !== false,
            clearBubblesBefore: subtitle.clearBubblesBefore === true,
          })),
      };
      void enqueueConfigFileOperation(async () => {
        if (!isProjectLifecycleCurrent(lifecycle) || !getHistory().isSaveCurrent(saveToken)) {
          return false;
        }
        const saved = await window.electron!.saveConfig(configToSave);
        if (!saved) {
          throw new Error('The app config could not be written');
        }
        return true;
      }).catch((err: any) => {
        if (isProjectLifecycleCurrent(lifecycle) && getHistory().isSaveCurrent(saveToken)) {
          console.error('Failed to save config to file:', err);
        }
      });
    }, 500);

    return () => clearTimeout(saveTimer);
  }, [captureProjectLifecycle, config, createHistorySnapshot, enqueueConfigFileOperation, getHistory, isProjectLifecycleCurrent, projectChangeTick, subtitles]);

  useEffect(() => {
    if (window.electron) return;

    const lifecycle = captureProjectLifecycle();
    const revision = getHistory().revision;
    const saveTimer = setTimeout(() => {
      if (!isProjectLifecycleCurrent(lifecycle) || getHistory().revision !== revision) {
        return;
      }
      const webPersistedConfig = {
        ...createHistorySnapshot().config,
        content: [...subtitlesRef.current]
          .sort((a, b) => a.start - b.start || a.end - b.end)
          .map((s) => ({
            start: s.start,
            end: s.end,
            speaker: s.speakerId,
            type: 'text',
            text: s.text,
            visible: s.visible !== false,
            clearBubblesBefore: s.clearBubblesBefore === true,
          }))
      };
      localStorage.setItem(STORAGE_KEY, JSON.stringify(webPersistedConfig));
    }, 250);

    return () => clearTimeout(saveTimer);
  }, [captureProjectLifecycle, config, createHistorySnapshot, getHistory, isProjectLifecycleCurrent, subtitlesRef, subtitles]);

  useEffect(() => {
    const isNarrowOrPortrait = windowWidth < 700;
    
    if (isNarrowOrPortrait) {
      if (!portraitAutoCollapseRef.current) {
        portraitAutoCollapseRef.current = {
          subtitle: showSubtitlePanel,
          settings: showSettings
        };
      }
      setShowSubtitlePanel(false);
      setShowSettings(false);
    } else {
      if (portraitAutoCollapseRef.current) {
        const previousState = portraitAutoCollapseRef.current;
        portraitAutoCollapseRef.current = null;
        setShowSubtitlePanel(previousState.subtitle);
        setShowSettings(previousState.settings);
      }
    }
  }, [isPortraitCanvas, windowWidth]); // intentionally omitted showSettings and showSubtitlePanel to allow manual toggling

  // Update window title with project path
  useEffect(() => {
    if (projectPath) {
      return;
    }
    if (autoSavedTitleTimeoutRef.current !== null) {
      window.clearTimeout(autoSavedTitleTimeoutRef.current);
      autoSavedTitleTimeoutRef.current = null;
    }
    setShowAutoSavedTitle(false);
  }, [projectPath]);

  useEffect(() => {
    return () => {
      if (autoSavedTitleTimeoutRef.current !== null) {
        window.clearTimeout(autoSavedTitleTimeoutRef.current);
      }
    };
  }, []);

  useEffect(() => {
    const updatePrefix = hasUpdateAvailable ? `[${t('app.updateAvailablePrefix')}] ` : '';
    const suffix = showAutoSavedTitle
      ? ` [${t('app.autoSaved')}]`
      : (isProjectDirty ? ' *' : '');

    if (projectPath) {
      document.title = `${updatePrefix}${projectPath === 'web-demo' 
        ? t('app.webDemo')
        : `PomChat Studio - ${projectPath}`}${suffix}`;
    } else {
      document.title = `${updatePrefix}PomChat Studio${suffix}`;
    }
  }, [hasUpdateAvailable, isProjectDirty, projectPath, showAutoSavedTitle, t]);

  // Audio Sync
  useEffect(() => {
    const audio = audioRef.current;
    if (!audio) return;
    if (!hasAudioSource) {
      audio.pause();
      return;
    }
    if (isPlaying) {
      audio.play().catch((err) => {
        console.error('Audio playback failed:', err);
        setIsPlaying(false);
      });
    } else {
      audio.pause();
    }
  }, [isPlaying, hasAudioSource]);

  useEffect(() => {
    if (audioRef.current) audioRef.current.playbackRate = playbackRate;
  }, [playbackRate]);

  useEffect(() => {
    if (audioRef.current) audioRef.current.loop = loop;
  }, [loop]);

  useEffect(() => {
    setIsPlaying(false);
    setCurrentTime(0);
    setDuration(0);
    if (audioRef.current) {
      audioRef.current.load();
    }
  }, [webAudioObjectUrl, config.audioPath]);

  const persistPlaybackPosition = useCallback((time: number) => {
    const playbackKey = projectPath || config.assPath || config.audioPath;
    if (!playbackKey || !Number.isFinite(time)) {
      return;
    }

    setConfig((prev: any) => {
      const prevUi = prev.ui || DEFAULT_UI_CONFIG;
      const prevPositions = prevUi.playbackPositions || {};
      const previousTime = prevPositions[playbackKey];
      if (typeof previousTime === 'number' && Math.abs(previousTime - time) < 0.5) {
        return prev;
      }

      return {
        ...prev,
        ui: {
          ...prevUi,
          playbackPositions: {
            ...prevPositions,
            [playbackKey]: time
          }
        }
      };
    });
  }, [projectPath, config.assPath, config.audioPath]);

  const handleTimeUpdate = () => {
    if (!audioRef.current || !hasAudioSource) {
      return;
    }

    const time = audioRef.current.currentTime;
    if (!isPlaying) {
      setCurrentTime(time);
    }
  };

  useEffect(() => {
    if (!isPlaying || !audioRef.current || !hasAudioSource) {
      return;
    }

    let rafId = 0;
    const tick = () => {
      if (audioRef.current) {
        const now = performance.now();
        if (now - lastUiFrameAtRef.current >= 16) {
          lastUiFrameAtRef.current = now;
          setCurrentTime(audioRef.current.currentTime);
        }
      }
      rafId = window.requestAnimationFrame(tick);
    };

    rafId = window.requestAnimationFrame(tick);
    return () => {
      window.cancelAnimationFrame(rafId);
    };
  }, [isPlaying, hasAudioSource]);

  useEffect(() => {
    if (!isPlaying || hasAudioSource) {
      return;
    }

    let rafId = 0;
    let lastTickAt = performance.now();
    const tick = () => {
      const now = performance.now();
      const deltaSeconds = Math.max(0, (now - lastTickAt) / 1000);
      lastTickAt = now;

      setCurrentTime((prev) => {
        const next = prev + deltaSeconds * playbackRate;
        if (previewTimelineDuration <= 0) {
          return prev;
        }
        if (next >= previewTimelineDuration) {
          if (loop) {
            return 0;
          }
          setIsPlaying(false);
          return previewTimelineDuration;
        }
        return next;
      });

      rafId = window.requestAnimationFrame(tick);
    };

    rafId = window.requestAnimationFrame(tick);
    return () => {
      window.cancelAnimationFrame(rafId);
    };
  }, [isPlaying, hasAudioSource, playbackRate, previewTimelineDuration, loop]);

  useEffect(() => {
    const now = performance.now();
    if (isPlaying) {
      if (now - lastPlaybackPersistAtRef.current < 900) {
        return;
      }
      lastPlaybackPersistAtRef.current = now;
      persistPlaybackPosition(currentTime);
      return;
    }

    persistPlaybackPosition(currentTime);
  }, [currentTime, isPlaying, persistPlaybackPosition]);

  const handleLoadedMetadata = () => {
    if (audioRef.current) {
      if (!window.electron && (!Number.isFinite(audioRef.current.duration) || audioRef.current.duration <= 0)) {
        showToast(t('app.audioReloadRequired'));
      }
      const probedDuration = probedAudioDurationRef.current;
      const effectiveDuration = probedDuration && probedDuration > 0 ? probedDuration : audioRef.current.duration;
      setDuration(effectiveDuration);
      const playbackKey = projectPath || config.assPath || config.audioPath;
      if (playbackKey) {
        const saved = config.ui?.playbackPositions || {};
        const time = saved[playbackKey];
        if (typeof time === 'number' && time >= 0 && time <= effectiveDuration) {
          audioRef.current.currentTime = time;
          setCurrentTime(audioRef.current.currentTime);
        }
      }
    }
  };

  const handleSeek = useCallback((time: number) => {
    const audio = audioRef.current;
    if (audio) {
      audio.currentTime = time;
      const appliedTime = Number.isFinite(audio.currentTime) ? audio.currentTime : time;
      setCurrentTime(appliedTime);
    } else {
      setCurrentTime(time);
    }
    setSeekTick((prev) => prev + 1);
  }, []);

  // Keep preview chat anchored by virtualized render window.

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

  const getProjectFileStem = useCallback(() => {
    const currentProjectPath = projectPathRef.current;
    const currentProjectTitle = configRef.current.projectTitle;
    if (!currentProjectPath || currentProjectPath === 'web-demo') {
      return sanitizeExportFileStem(currentProjectTitle || t('app.untitled') || 'pomchat');
    }

    const normalizedPath = currentProjectPath.replace(/\\/g, '/');
    const filename = normalizedPath.split('/').pop() || '';
    const stem = filename.replace(/\.[^.]+$/, '');
    return sanitizeExportFileStem(stem || currentProjectTitle || t('app.untitled') || 'pomchat');
  }, [configRef, projectPathRef, t]);

  const generateFilename = (template: 'default' | 'timestamp' | 'unix' | 'custom', customName: string, format: 'mp4' | 'mov-alpha' | 'webm-alpha', editorMode: 'simple' | 'advanced'): string => {
    const extension = format === 'mov-alpha' ? 'mov' : format === 'webm-alpha' ? 'webm' : 'mp4';
    const projectName = getProjectFileStem();
    const now = new Date();
    const dateStr = now.getFullYear() + '-' + String(now.getMonth() + 1).padStart(2, '0') + '-' + String(now.getDate()).padStart(2, '0');
    const timeStr = String(now.getHours()).padStart(2, '0') + '-' + String(now.getMinutes()).padStart(2, '0') + '-' + String(now.getSeconds()).padStart(2, '0');
    const unixTime = Math.floor(now.getTime() / 1000);

    if (template === 'custom' && customName.trim()) {
      if (editorMode === 'simple') {
        return normalizeFilenameWithExtension(customName, extension);
      }

      const resolvedName = customName
        .replace(/\{\$ProjectName\}/g, projectName)
        .replace(/\{\$Unix\}/g, String(unixTime))
        .replace(/\{\$yyyy-mm-dd\}/g, dateStr)
        .replace(/\{\$HH-mm-ss\}/g, timeStr);
      return normalizeFilenameWithExtension(resolvedName, extension);
    }

    if (template === 'timestamp') {
      return `${projectName}_${dateStr}_${timeStr}.${extension}`;
    }
    if (template === 'unix') {
      return `${projectName}_${unixTime}.${extension}`;
    }
    return `${projectName}.${extension}`;
  };

  const normalizeExportDirectory = (rawPath: string) => {
    const trimmedPath = rawPath.trim();
    if (!trimmedPath) return '';

    const normalized = trimmedPath.replace(/\\/g, '/');
    const lastSlashIndex = normalized.lastIndexOf('/');
    const lastSegment = lastSlashIndex >= 0 ? normalized.slice(lastSlashIndex + 1) : normalized;
    const hasFileExtension = /\.[A-Za-z0-9]+$/.test(lastSegment);

    if (hasFileExtension) {
      const separatorIndex = Math.max(trimmedPath.lastIndexOf('/'), trimmedPath.lastIndexOf('\\'));
      return separatorIndex >= 0 ? trimmedPath.slice(0, separatorIndex) : '';
    }

    return trimmedPath.endsWith('/') || trimmedPath.endsWith('\\') ? trimmedPath.slice(0, -1) : trimmedPath;
  };

  const applyFilenameTemplateToPath = (rawPath: string, filename: string) => {
    const directory = normalizeExportDirectory(rawPath);
    if (!directory) return filename;
    const separator = directory.includes('\\') && !directory.includes('/') ? '\\' : '/';
    return `${directory}${separator}${filename}`;
  };

  const calculateCRF = (quality: 'fast' | 'balance' | 'high'): number => {
    // fast = high compression ratio (smaller file, slower encode)
    if (quality === 'fast') return 28;
    // high = minimal compression (larger file, faster encode)
    if (quality === 'high') return 14;
    return 20;
  };

  const calculateX264Preset = (quality: 'fast' | 'balance' | 'high'): 'ultrafast' | 'veryfast' | 'fast' => {
    if (quality === 'fast') return 'fast';
    if (quality === 'high') return 'ultrafast';
    return 'veryfast';
  };

  const getProjectConfig = useCallback(() => {
    const snapshot = createHistorySnapshot();
    const currentConfig = {
      ...snapshot.config,
      exportRange: snapshot.exportRange,
      exportRangeCustomized: snapshot.exportRangeTouched,
      exportQuality: snapshot.exportQuality,
      exportHardware: snapshot.exportHardware,
      exportParallelSegments: snapshot.exportParallelSegments,
      exportFormat: snapshot.exportFormat,
      exportLogEnabled: snapshot.exportLogEnabled,
      filenameTemplate: snapshot.filenameTemplate,
      customFilename: snapshot.customFilename,
    };
    const restConfig: any = Object.fromEntries(Object.entries(currentConfig).filter(([key]) => key !== 'ui'));
    return {
      ...restConfig,
      content: [...subtitlesRef.current].sort((a, b) => a.start - b.start || a.end - b.end).map(s => ({
        start: s.start,
        end: s.end,
        speaker: s.speakerId,
        type: 'text',
        text: s.text,
        visible: s.visible !== false,
        clearBubblesBefore: s.clearBubblesBefore === true,
      }))
    };
  }, [createHistorySnapshot]);

  const getExportConfig = (slideIntrinsicSizeOverrides?: Record<string, { width: number; height: number }>) => {
    const restConfig = getProjectConfig();
    const resolveExportAssetPath = (assetPath: string | undefined) => {
      const cachedPath = cachedRemoteAssetsRef.current[assetPath || ''] || assetPath;
      return resolvePath(cachedPath) || cachedPath || '';
    };
    const remapMarkdownImagePaths = (text: string) => replaceMarkdownImageLinkSrcs(
      text,
      (match) => resolveExportAssetPath((match.src || '').trim())
    );
    const remappedSpeakers = Object.fromEntries(
      Object.entries(restConfig.speakers || {}).map(([key, speaker]: [string, any]) => [
        key,
        {
          ...speaker,
          avatar: resolveExportAssetPath(speaker?.avatar)
        }
      ])
    );
    return {
      ...restConfig,
      exportRangeCustomized: exportRangeTouchedRef.current || configRef.current.exportRangeCustomized === true,
      audioPath: resolveExportAssetPath(restConfig.audioPath),
      content: Array.isArray(restConfig.content)
        ? restConfig.content.map((item: any) => item?.type === 'text' ? { ...item, text: remapMarkdownImagePaths(item.text || '') } : item)
        : restConfig.content,
      speakers: remappedSpeakers,
      fontPresets: Object.fromEntries(
        Object.entries(fontPresetsRef.current || {}).map(([key, preset]) => [
          key,
          {
            ...preset,
            filePath: resolveExportAssetPath(preset.filePath)
          }
        ])
      ),
      background: restConfig.background
        ? {
            ...restConfig.background,
            image: resolveExportAssetPath(restConfig.background.image),
            slides: Array.isArray(restConfig.background.slides)
              ? restConfig.background.slides.map((slide: BackgroundSlideItem) => ({
                  ...slide,
                  intrinsicWidth: slideIntrinsicSizeOverrides?.[slide.id]?.width ?? slide.intrinsicWidth,
                  intrinsicHeight: slideIntrinsicSizeOverrides?.[slide.id]?.height ?? slide.intrinsicHeight,
                  image: resolveExportAssetPath(slide.image)
                }))
              : []
          }
        : restConfig.background
    };
  };

  async function loadRenderableAssetNaturalSize(assetPath: string) {
    const resolved = resolvePath(assetPath) || assetPath;
    if (!resolved) {
      return null;
    }

    return await new Promise<{ width: number; height: number } | null>((resolve) => {
      if (/\.(mp4|webm|mov|mkv)(\?|$)/i.test(resolved)) {
        const video = document.createElement('video');
        video.preload = 'metadata';
        video.muted = true;
        video.playsInline = true;
        video.onloadedmetadata = () => resolve(
          Number.isFinite(video.videoWidth) && Number.isFinite(video.videoHeight) && video.videoWidth > 0 && video.videoHeight > 0
            ? { width: video.videoWidth, height: video.videoHeight }
            : null
        );
        video.onerror = () => resolve(null);
        video.src = resolved;
        return;
      }

      const image = new Image();
      image.referrerPolicy = 'no-referrer';
      image.onload = () => resolve(
        Number.isFinite(image.naturalWidth) && Number.isFinite(image.naturalHeight) && image.naturalWidth > 0 && image.naturalHeight > 0
          ? { width: image.naturalWidth, height: image.naturalHeight }
          : null
      );
      image.onerror = () => resolve(null);
      image.src = resolved;
    });
  }

  async function ensureBackgroundSlideIntrinsicSizes(lifecycle?: ProjectResourceOperationToken) {
    const slides = Array.isArray(configRef.current.background?.slides) ? configRef.current.background.slides : [];
    const targets = slides.filter((slide: BackgroundSlideItem) => (slide.type || 'image') === 'image' && slide.image && (!slide.intrinsicWidth || !slide.intrinsicHeight));
    if (targets.length === 0) {
      return {} as Record<string, { width: number; height: number }>;
    }

    const measured = await Promise.all(targets.map(async (slide: BackgroundSlideItem) => ({
      id: slide.id,
      size: await loadRenderableAssetNaturalSize(slide.image || ''),
    })));
    const updates = measured.filter((item) => item.size);
    if (updates.length === 0 || (lifecycle && !isProjectResourceOperationCurrent(lifecycle))) {
      return {} as Record<string, { width: number; height: number }>;
    }

    const sizeMap = Object.fromEntries(updates.map((item) => [item.id, { width: item.size!.width, height: item.size!.height }])) as Record<string, { width: number; height: number }>;

    if (lifecycle && !isProjectResourceOperationCurrent(lifecycle)) {
      return {} as Record<string, { width: number; height: number }>;
    }

    setConfig((prev: any) => {
      const prevSlides = Array.isArray(prev?.background?.slides) ? prev.background.slides : [];
      let changed = false;
      const nextSlides = prevSlides.map((slide: BackgroundSlideItem) => {
        const match = updates.find((item) => item.id === slide.id);
        if (!match?.size) {
          return slide;
        }
        if (slide.intrinsicWidth === match.size.width && slide.intrinsicHeight === match.size.height) {
          return slide;
        }
        changed = true;
        return { ...slide, intrinsicWidth: match.size.width, intrinsicHeight: match.size.height };
      });

      if (!changed) {
        return prev;
      }

      return {
        ...prev,
        background: {
          ...(prev?.background || DEFAULT_PROJECT_CONFIG.background),
          slides: nextSlides,
        },
      };
    });

    return sizeMap;
  }


  const getDefaultExportRange = useCallback(() => {
    const start = 0;
    const end = getProjectContentEnd({ ...configRef.current, content: subtitlesRef.current }, duration);
    return { start, end };
  }, [configRef, duration, subtitlesRef]);

  const isSameRange = (a: { start: number; end: number }, b: { start: number; end: number }) => a.start === b.start && a.end === b.end;

  const updateExportRange = useCallback((updates: { start?: number; end?: number }, markTouched = true) => {
    previewHistoryChange(`exportRange.${Object.keys(updates).sort().join('.')}`, () => {
      if (markTouched) {
        exportRangeTouchedRef.current = true;
      }

      setExportRange((prev) => {
        const rawStart = updates.start ?? prev.start;
        const rawEnd = updates.end ?? prev.end;
        const nextStart = Number(Math.max(0, updates.start === undefined ? prev.start : Math.min(rawStart, rawEnd)).toFixed(2));
        const nextEnd = Number(Math.max(nextStart, rawEnd).toFixed(2));
        return { start: nextStart, end: nextEnd };
      });
    });
  }, [previewHistoryChange]);

  useEffect(() => {
    if (!audioRef.current || duration <= 0) return;
    if (exportRangeTouchedRef.current || config.exportRangeCustomized) return;
    
    // A late probe can correct an overestimate as well as an underestimate.
    const defaults = getDefaultExportRange();
    const confirmed = probedAudioDurationRef.current === duration;
    setExportRange((prev) => {
      const end = confirmed ? defaults.end : Math.max(prev.end, defaults.end);
      return prev.end === end ? prev : { ...prev, end };
    });
  }, [duration, subtitles.length, config.exportRangeCustomized, getDefaultExportRange]);

  const handleExportQualityChange = useCallback((nextQuality: 'fast' | 'balance' | 'high') => {
    if (exportQuality === nextQuality) {
      return;
    }
    pushHistorySnapshot();
    setExportQuality(nextQuality);
    markProjectDirty();
  }, [exportQuality, markProjectDirty, pushHistorySnapshot]);

  const handleFilenameTemplateChange = useCallback((nextTemplate: 'default' | 'timestamp' | 'unix' | 'custom') => {
    if (filenameTemplate === nextTemplate) {
      return;
    }
    pushHistorySnapshot();
    setFilenameTemplate(nextTemplate);
    markProjectDirty();
  }, [filenameTemplate, markProjectDirty, pushHistorySnapshot]);

  const handleFilenameEditorModeChange = useCallback((nextMode: 'simple' | 'advanced') => {
    pushHistorySnapshot();
    if (exportFilenameEditorMode === 'simple') {
      simpleTemplateRef.current = filenameTemplate;
      if (filenameTemplate === 'custom') simpleModeCustomFilenameRef.current = customFilename;
    }
    if (exportFilenameEditorMode === 'advanced' && filenameTemplate === 'custom') {
      advancedModeCustomFilenameRef.current = customFilename;
    }

    setExportFilenameEditorMode(nextMode);
    setFilenameTemplate(nextMode === 'advanced' ? 'custom' : simpleTemplateRef.current);
    const draft = nextMode === 'advanced' ? advancedModeCustomFilenameRef.current : simpleModeCustomFilenameRef.current;
    setCustomFilename(draft);
    setPersistedCustomFilename(draft);
    markProjectDirty();
  }, [customFilename, exportFilenameEditorMode, filenameTemplate, markProjectDirty, pushHistorySnapshot]);

  const handleExportFormatChange = useCallback((nextFormat: 'mp4' | 'mov-alpha' | 'webm-alpha') => {
    if (exportFormat === nextFormat) {
      return;
    }
    pushHistorySnapshot();
    setExportFormat(nextFormat);
    markProjectDirty();
  }, [exportFormat, markProjectDirty, pushHistorySnapshot]);

  const handleExportLogEnabledChange = useCallback((nextEnabled: boolean) => {
    if (exportLogEnabled === nextEnabled) {
      return;
    }
    pushHistorySnapshot();
    setExportLogEnabled(nextEnabled);
    markProjectDirty();
  }, [exportLogEnabled, markProjectDirty, pushHistorySnapshot]);

  const handleExportParallelSegmentsChange = useCallback((nextEnabled: boolean) => {
    if (exportParallelSegments === nextEnabled) {
      return;
    }
    pushHistorySnapshot();
    setExportParallelSegments(nextEnabled);
    markProjectDirty();
  }, [exportParallelSegments, markProjectDirty, pushHistorySnapshot]);

  const handleExportHardwareChange = useCallback((value: typeof exportHardware) => {
    pushHistorySnapshot();
    setExportHardware(value);
    markProjectDirty();
  }, [markProjectDirty, pushHistorySnapshot]);

  const handleQuickSaveExport = useCallback(() => {
    setExportOutputPath(quickSavePath);
  }, [quickSavePath, setExportOutputPath]);

  const handleCloseExportModal = useCallback(() => {
    if (!isExporting) setShowExportModal(false);
  }, [isExporting]);

  const handleCustomFilenameChange = useCallback((nextFilename: string) => {
    previewHistoryChange('filename', () => {
      if (exportFilenameEditorModeRef.current === 'advanced') advancedModeCustomFilenameRef.current = nextFilename;
      else simpleModeCustomFilenameRef.current = nextFilename;
      setCustomFilename(nextFilename);
      setPersistedCustomFilename(nextFilename);
    });
  }, [previewHistoryChange]);

  const loadExportPaths = useCallback(async (lifecycle?: ProjectLifecycleToken, revision?: number) => {
    if (!window.electron) {
      return null;
    }

    const targetProjectPath = projectPathRef.current;
    const paths = await window.electron.getExportPaths({
      projectPath: targetProjectPath,
      projectTitle: getProjectFileStem()
    });
    if (lifecycle && (!isProjectLifecycleCurrent(lifecycle) || (revision !== undefined && getHistory().revision !== revision))) {
      return null;
    }

    setQuickSavePath(paths.quickSavePath);
    // Without a remembered location the export goes to the quick save directory.
    setExportOutputPath((prev) => prev || paths.quickSavePath || paths.suggestedPath);
    return paths;
  }, [getHistory, getProjectFileStem, isProjectLifecycleCurrent, projectPathRef]);

  useEffect(() => {
    exportRangeTouchedRef.current = false;
    setExportStatusMessage(null);
    setLastExportSucceeded(false);
  }, [projectPath, config.projectId]);

  useEffect(() => {
    const sourceRange = config.exportRange;
    exportRangeTouchedRef.current = Boolean(config.exportRangeCustomized);
    if (sourceRange && typeof sourceRange.start === 'number' && typeof sourceRange.end === 'number') {
      const nextRange = {
        start: Number(Math.max(0, sourceRange.start).toFixed(2)),
        end: Number(Math.max(sourceRange.start, sourceRange.end).toFixed(2))
      };
      isApplyingConfigExportRangeRef.current = true;
      setExportRange((prev) => isSameRange(prev, nextRange) ? prev : nextRange);
    }
  }, [projectPath, config.projectId, config.exportRange?.start, config.exportRange?.end, config.exportRangeCustomized]);

  useEffect(() => {
    const preferences = readExportPreferences(config);
    setExportOutputPath(preferences.outputPath);
    setExportQuality(preferences.exportQuality);
    setExportHardware(preferences.exportHardware);
    setExportParallelSegments(preferences.exportParallelSegments);
    setExportFormat(preferences.exportFormat);
    setExportLogEnabled(preferences.exportLogEnabled);
    setFilenameTemplate(preferences.filenameTemplate);
    setExportFilenameEditorMode(preferences.filenameEditorMode);
    setCustomFilename(preferences.customFilename);
    setPersistedCustomFilename(preferences.customFilename);
    simpleModeCustomFilenameRef.current = preferences.simpleCustomFilename;
    simpleTemplateRef.current = preferences.simpleFilenameTemplate;
    advancedModeCustomFilenameRef.current = preferences.advancedCustomFilename;
  }, [config.ui?.exportPreferences]);

  useEffect(() => {
    if (renderTransactionRevision !== transactionRevisionRef.current) return;
    if (!hasHydratedElectronConfigRef.current) {
      return;
    }

    // Earlier effects can synchronously update useLiveState refs before React
    // renders the next commit. Always serialize those live values here rather
    // than the stale values captured by this effect's render closure.
    const currentExportRange = exportRangeRef.current;
    const currentExportQuality = exportQualityRef.current;
    const currentExportHardware = exportHardwareRef.current;
    const currentExportParallelSegments = exportParallelSegmentsRef.current;
    const currentExportFormat = exportFormatRef.current;
    const currentExportLogEnabled = exportLogEnabledRef.current;
    const currentFilenameTemplate = filenameTemplateRef.current;
    const currentPersistedCustomFilename = persistedCustomFilenameRef.current;
    const currentPreferences = getExportPreferencesSnapshot();

    if (isApplyingConfigExportRangeRef.current) {
      const sourceRange = config.exportRange;
      const normalizedSourceRange = sourceRange && typeof sourceRange.start === 'number' && typeof sourceRange.end === 'number'
        ? {
            start: Number(Math.max(0, sourceRange.start).toFixed(2)),
            end: Number(Math.max(sourceRange.start, sourceRange.end).toFixed(2))
          }
        : null;
      const sameAsConfig = normalizedSourceRange
        ? isSameRange(currentExportRange, normalizedSourceRange) && Boolean(config.exportRangeCustomized) === exportRangeTouchedRef.current
        : false;
      if (sameAsConfig) {
        isApplyingConfigExportRangeRef.current = false;
      }
    }

    setConfig((prev: any) => {
      const sameExportRange =
        prev.exportRange?.start === currentExportRange.start &&
        prev.exportRange?.end === currentExportRange.end;
      const sameExportRangeCustomized = Boolean(prev.exportRangeCustomized) === exportRangeTouchedRef.current;
      const sameQuality = prev.exportQuality === currentExportQuality;
      const sameHardware = prev.exportHardware === currentExportHardware;
      const sameParallelSegments = Boolean(prev.exportParallelSegments) === currentExportParallelSegments;
      const sameFormat = prev.exportFormat === currentExportFormat;
      const sameLogEnabled = Boolean(prev.exportLogEnabled) === currentExportLogEnabled;
      const sameTemplate = prev.filenameTemplate === currentFilenameTemplate;
      const sameCustomFilename = prev.customFilename === currentPersistedCustomFilename;
      const samePreferences = JSON.stringify(prev.ui?.exportPreferences) === JSON.stringify(currentPreferences);

      if (sameExportRange && sameExportRangeCustomized && sameQuality && sameHardware && sameParallelSegments && sameFormat && sameLogEnabled && sameTemplate && sameCustomFilename && samePreferences) {
        return prev;
      }

      return {
        ...prev,
        exportRange: currentExportRange,
        exportRangeCustomized: exportRangeTouchedRef.current,
        exportQuality: currentExportQuality,
        exportHardware: currentExportHardware,
        exportParallelSegments: currentExportParallelSegments,
        exportFormat: currentExportFormat,
        exportLogEnabled: currentExportLogEnabled,
        filenameTemplate: currentFilenameTemplate,
        customFilename: currentPersistedCustomFilename,
        ui: {
          ...prev.ui,
          exportFilenameEditorMode: currentPreferences.filenameEditorMode,
          exportPreferences: currentPreferences,
        },
      };
    });
  }, [exportRange, exportQuality, exportHardware, exportParallelSegments, exportFormat, exportLogEnabled, filenameTemplate, persistedCustomFilename, exportFilenameEditorMode, exportOutputPath]);

  useEffect(() => {
    if (!window.electron) return;
    return window.electron.onExportProgress((payload) => {
      const lifecycle = exportLifecycleRef.current;
      if (!exportProgressActiveRef.current || !lifecycle || !isProjectResourceOperationCurrent(lifecycle)) return;
      const stageKeys: Record<string, string> = {
        'Rendering frames': 'export.stageRendering',
        'Frame-by-frame rendering': 'export.stageFrameByFrame',
        'Encoding video': 'export.stageEncoding',
        'Encoding video (FFmpeg)': 'export.stageEncodingFfmpeg',
        'Encoding MOV alpha (FFmpeg)': 'export.stageEncodingMovAlpha',
        'Encoding WebM alpha (FFmpeg)': 'export.stageEncodingWebmAlpha',
        'Muxing audio/video': 'export.stageMuxing',
      };
      const stageKey = stageKeys[payload.stage];
      setExportProgressSnapshot({
        ...payload,
        stage: stageKey ? t(stageKey) : payload.stage,
      });
    });
  }, [isProjectResourceOperationCurrent, t]);

  const handleOpenBubbleSnapshot = useCallback((ids: string[]) => {
    const validSpeakerIds = new Set(
      Object.entries(config.speakers || {})
        .filter(([, speaker]) => (speaker as { type?: string } | undefined)?.type !== 'annotation')
        .map(([speakerId]) => speakerId)
    );
    const limitedIds = subtitles
      .filter((subtitle) => ids.includes(subtitle.id) && validSpeakerIds.has(subtitle.speakerId))
      .map((subtitle) => subtitle.id)
      .slice(0, 100);
    if (limitedIds.length === 0) {
      showToast(t('subtitle.bubbleSnapshotEmpty'));
      return;
    }
    setBubbleSnapshotSubtitleIds(limitedIds);
  }, [config.speakers, showToast, subtitles, t]);

  const handleCloseBubbleSnapshot = useCallback(() => {
    setBubbleSnapshotSubtitleIds([]);
  }, []);

  const handleOpenExportModal = useCallback(async () => {
    if (!window.electron) {
      alert(t('export.clientOnly'));
      return;
    }

    const lifecycle = captureProjectLifecycle();
    const openRevision = getHistory().revision;
    const paths = await loadExportPaths(lifecycle, openRevision);
    if (!isProjectLifecycleCurrent(lifecycle) || getHistory().revision !== openRevision) {
      return;
    }
    const defaults = getDefaultExportRange();
    if (!exportRangeTouchedRef.current) {
      setExportRange((prev) => (isSameRange(prev, defaults) ? prev : defaults));
    }
    if (!exportOutputPathRef.current) {
      const fallbackPath = paths?.quickSavePath || paths?.suggestedPath;
      if (fallbackPath) setExportOutputPath(fallbackPath);
    }
    if (window.electron) {
      const cacheRequestId = ++renderCacheInfoRequestRef.current;
      try {
        const info = await window.electron.getRenderCacheInfo();
        if (cacheRequestId !== renderCacheInfoRequestRef.current || !isProjectLifecycleCurrent(lifecycle) || getHistory().revision !== openRevision) {
          return;
        }
        setRenderCacheInfo(info);
      } catch (error) {
        if (cacheRequestId === renderCacheInfoRequestRef.current && isProjectLifecycleCurrent(lifecycle) && getHistory().revision === openRevision) {
          console.error('Failed to load render cache info:', error);
        }
      }
    }
    if (!isProjectLifecycleCurrent(lifecycle) || getHistory().revision !== openRevision) {
      return;
    }
    setExportStatusMessage(t('export.statusIdle'));
    setShowExportModal(true);
  }, [captureProjectLifecycle, exportOutputPathRef, getDefaultExportRange, getHistory, isProjectLifecycleCurrent, loadExportPaths, t]);

  const handleClearRenderCache = useCallback(async (type: 'remote-assets' | 'remotion-temp') => {
    if (!window.electron || isExportingRef.current) {
      return;
    }
    const lifecycle = captureProjectLifecycle();
    const requestId = ++renderCacheInfoRequestRef.current;
    try {
      await window.electron.clearRenderCache(type);
      const info = await window.electron.getRenderCacheInfo();
      if (requestId !== renderCacheInfoRequestRef.current || !isProjectLifecycleCurrent(lifecycle)) {
        return;
      }
      setRenderCacheInfo(info);
      setExportStatusMessage(type === 'remote-assets' ? t('export.cacheClearedRemote') : t('export.cacheClearedTemp'));
    } catch (error) {
      if (requestId === renderCacheInfoRequestRef.current && isProjectLifecycleCurrent(lifecycle)) {
        console.error('Failed to clear render cache:', error);
        setExportStatusMessage(t('export.cacheClearFailed'));
      }
    }
  }, [captureProjectLifecycle, isExportingRef, isProjectLifecycleCurrent, t]);

  useEffect(() => {
    if (!window.electron) {
      return;
    }
    const lifecycle = captureProjectLifecycle();
    const requestId = ++renderCacheInfoRequestRef.current;
    let cancelled = false;
    window.electron.getRenderCacheInfo().then((info) => {
      if (!cancelled && requestId === renderCacheInfoRequestRef.current && isProjectLifecycleCurrent(lifecycle)) {
        setRenderCacheInfo(info);
      }
    }).catch((error) => {
      if (!cancelled && requestId === renderCacheInfoRequestRef.current && isProjectLifecycleCurrent(lifecycle)) {
        console.error('Failed to load render cache info:', error);
      }
    });
    return () => {
      cancelled = true;
    };
  }, [captureProjectLifecycle, isProjectLifecycleCurrent, projectPath]);

  const handleChooseExportPath = useCallback(async () => {
    if (!window.electron) return;
    const lifecycle = captureProjectLifecycle();
    const result = await window.electron.showOpenDialog({
      title: t('export.title'),
      defaultPath: exportOutputPathRef.current || quickSavePath,
      properties: ['openDirectory', 'createDirectory']
    });

    if (!result.canceled && result.filePaths?.[0] && isProjectLifecycleCurrent(lifecycle)) {
      setExportOutputPath(result.filePaths[0]);
    }
  }, [captureProjectLifecycle, exportOutputPathRef, isProjectLifecycleCurrent, quickSavePath, t]);

  const handleCancelExport = useCallback(async () => {
    if (!window.electron || !isExportingRef.current) return;
    exportCancellationRequestedRef.current = true;
    setExportStatusMessage(t('export.cancelling'));
    try {
      await window.electron.cancelExport();
    } catch (error) {
      console.error('Failed to cancel export:', error);
    }
  }, [isExportingRef, t]);

  const handleStartExport = useCallback(async () => {
    if (isExportingRef.current) {
      return;
    }
    if (exportCancellationOperationRef.current !== null) {
      setExportStatusMessage(t('export.cancelling'));
      return;
    }
    if (!window.electron) {
      alert(t('export.clientOnly'));
      return;
    }

    let trimmedPath = exportOutputPathRef.current.trim();
    if (!trimmedPath) {
      setExportStatusMessage(t('export.pathRequired'));
      return;
    }

    const currentExportFormat = exportFormatRef.current;
    const currentExportRange = exportRangeRef.current;
    const currentExportQuality = exportQualityRef.current;
    const currentExportHardware = exportHardwareRef.current;
    const currentExportParallelSegments = exportParallelSegmentsRef.current;
    const currentExportLogEnabled = exportLogEnabledRef.current;
    const filename = generateFilename(filenameTemplateRef.current, customFilenameRef.current, currentExportFormat, exportFilenameEditorModeRef.current);
    trimmedPath = applyFilenameTemplateToPath(trimmedPath, filename);

    if (currentExportRange.end <= currentExportRange.start) {
      setExportStatusMessage(t('export.invalidRange'));
      return;
    }

    const lifecycle = captureProjectLifecycle();
    const exportRevision = getHistory().revision;
    const operationId = ++exportOperationIdRef.current;
    const exportLifecycle = {
      ...lifecycle,
      revision: exportRevision,
      projectLoadRequestId: projectLoadRequestRef.current,
    };
    exportLifecycleRef.current = exportLifecycle;
    const isCurrentExport = () => operationId === exportOperationIdRef.current
      && exportLifecycleRef.current === exportLifecycle
      && isProjectResourceOperationCurrent(exportLifecycle);

    setExportProgressSnapshot({ progress: 0, elapsedMs: 0, estimatedRemainingMs: null, stage: t('export.preparing') });
    setIsExporting(true);
    exportCancellationRequestedRef.current = false;
    exportProgressActiveRef.current = true;
    setLastExportOutputPath(trimmedPath);
    setLastExportSucceeded(false);
    setExportStatusMessage(t('export.preparing'));

    try {
      let uploadPlan;
      try {
        uploadPlan = await biliup.prepare(currentExportFormat, getProjectFileStem());
      } catch (error) {
        if (!isCurrentExport()) {
          return;
        }
        const code = error instanceof Error ? error.message : 'upload';
        biliup.setError(code);
        setExportStatusMessage(t(`biliup.error.${code}`));
        biliup.open();
        return;
      }
      if (!isCurrentExport() || exportCancellationRequestedRef.current) {
        return;
      }
      const slideIntrinsicSizeOverrides = await ensureBackgroundSlideIntrinsicSizes(exportLifecycle);
      if (!isCurrentExport() || exportCancellationRequestedRef.current) {
        return;
      }
      const crf = calculateCRF(currentExportQuality);
      const preset = calculateX264Preset(currentExportQuality);
      if (!isCurrentExport() || exportCancellationRequestedRef.current) {
        return;
      }
      const res = await window.electron.exportVideo({
        ...getExportConfig(slideIntrinsicSizeOverrides),
        outputPath: trimmedPath,
        exportRange: currentExportRange,
        exportQuality: currentExportQuality,
        exportHardware: currentExportHardware,
        exportParallelSegments: currentExportParallelSegments,
        exportFormat: currentExportFormat,
        exportLogEnabled: currentExportLogEnabled,
        crf,
        x264Preset: preset
      });

      if (!isCurrentExport()) {
        return;
      }
      if (res.success) {
        setLastExportSucceeded(true);
        setExportStatusMessage(res.message || t('app.exportSuccess'));
        showToast(t(res.placeholder ? 'app.exportPlaceholder' : 'app.exportSuccess'));
        window.electron?.showNotification({ title: 'PomChat', body: t('app.exportSuccess') });
        if (uploadPlan && !res.placeholder) {
          // Upload failures are independent of a successfully rendered local video.
          void biliup.upload(uploadPlan, res.outputPath || trimmedPath).catch(() => {
            if (isProjectLifecycleCurrent(lifecycle)) {
              showToast(t('biliup.uploadStartFailed'), 'error');
            }
          });
        }
      } else {
        setLastExportSucceeded(false);
        if (res.cancelled || exportCancellationRequestedRef.current) {
          setExportStatusMessage(t('export.cancelled'));
        } else {
          const errorMsg = res.error || t('export.failed');
          setExportStatusMessage(errorMsg);
          showToast(errorMsg);
          window.electron?.showNotification({ title: 'PomChat', body: errorMsg });
        }
      }
    } catch (error: any) {
      if (!isCurrentExport()) {
        return;
      }
      setLastExportSucceeded(false);
      if (exportCancellationRequestedRef.current) {
        setExportStatusMessage(t('export.cancelled'));
      } else {
        const errorMsg = `${t('export.failed')}: ${error.message}`;
        setExportStatusMessage(errorMsg);
        showToast(errorMsg);
        window.electron?.showNotification({ title: 'PomChat', body: errorMsg });
      }
    } finally {
      if (operationId === exportOperationIdRef.current) {
        exportLifecycleRef.current = null;
        setIsExporting(false);
        exportCancellationRequestedRef.current = false;
        exportProgressActiveRef.current = false;
      }
    }
  }, [biliup, captureProjectLifecycle, ensureBackgroundSlideIntrinsicSizes, exportOutputPathRef, getExportConfig, generateFilename, getHistory, isExportingRef, isProjectLifecycleCurrent, isProjectResourceOperationCurrent, showToast, t, calculateCRF, calculateX264Preset, getProjectFileStem]);

  const handleRevealExport = useCallback(async () => {
    const targetPath = lastExportOutputPath || exportOutputPath.trim();
    if (!window.electron || !targetPath) return;
    await window.electron.showItemInFolder(targetPath);
  }, [exportOutputPath, lastExportOutputPath]);

  const exportAss = async () => {
    const lifecycle = captureProjectLifecycle();
    const exportRevision = getHistory().revision;
    const currentConfig = configRef.current;
    const assContent = buildAssContent({
      subtitles: subtitlesRef.current,
      speakers: currentConfig.speakers || {},
      dimensions: currentConfig.dimensions,
      title: currentConfig.projectTitle || t('app.untitled'),
    });
    const defaultFilename = `${sanitizeExportFileStem(currentConfig.projectTitle || t('app.untitled') || 'pomchat')}.ass`;

    if (!window.electron) {
      try {
        const blob = new Blob([assContent], { type: 'text/x-ass;charset=utf-8' });
        const url = URL.createObjectURL(blob);
        const downloadAnchorNode = document.createElement('a');
        downloadAnchorNode.href = url;
        downloadAnchorNode.download = defaultFilename;
        document.body.appendChild(downloadAnchorNode);
        downloadAnchorNode.click();
        downloadAnchorNode.remove();
        URL.revokeObjectURL(url);
        showToast(t('app.assExported'));
      } catch (error) {
        console.error('Failed to export ASS subtitle:', error);
        showToast(t('dialog.errorExportAssFailed'), 'error');
      }
      return;
    }

    try {
      const result = await window.electron.showSaveDialog({
        title: t('menu.exportAss'),
        defaultPath: currentConfig.assPath && /\\.ass$/i.test(currentConfig.assPath) ? currentConfig.assPath : defaultFilename,
        filters: [{ name: t('dialog.filterAss'), extensions: ['ass'] }],
      });

      if (result.canceled || !result.filePath || !isProjectLifecycleCurrent(lifecycle) || getHistory().revision !== exportRevision) return;
      const targetPath = /\\.ass$/i.test(result.filePath) ? result.filePath : `${result.filePath}.ass`;
      const saved = await window.electron.writeFile(targetPath, assContent);
      if (!saved) {
        throw new Error('The ASS file could not be written');
      }
      if (isProjectLifecycleCurrent(lifecycle) && getHistory().revision === exportRevision) {
        showToast(t('app.assExported'));
      }
    } catch (error: any) {
      if (isProjectLifecycleCurrent(lifecycle) && getHistory().revision === exportRevision) {
        console.error('Failed to export ASS subtitle:', error);
        showToast(`${t('dialog.errorExportAssFailed')}: ${error?.message || error}`);
      }
    }
  };

  const exportConfig = () => {
    const finalConfig = getProjectConfig();
    const dataStr = "data:text/json;charset=utf-8," + encodeURIComponent(JSON.stringify(finalConfig, null, 2));
    const downloadAnchorNode = document.createElement('a');
    downloadAnchorNode.setAttribute("href", dataStr);
    downloadAnchorNode.setAttribute("download", "pomchat_project.pomchat");
    document.body.appendChild(downloadAnchorNode);
    downloadAnchorNode.click();
    downloadAnchorNode.remove();
  };

  // Drag Resizing Logic
  const startResizing = (e: React.MouseEvent, type: 'subtitle' | 'settings') => {
    e.preventDefault();
    const startX = e.clientX;
    const startWidth = type === 'subtitle' ? subtitleWidth : settingsWidth;
    let rafId = 0;
    let pendingClientX = startX;

    const commitWidth = (clientX: number) => {
      const delta = clientX - startX;
      if (type === 'subtitle') {
        const newWidth = Math.max(200, Math.min(600, startWidth + delta));
        setSubtitleWidth((prev) => (prev === newWidth ? prev : newWidth));
      } else if (settingsPosition === 'left') {
        const newWidth = Math.max(250, Math.min(600, startWidth + delta));
        setSettingsWidth((prev) => (prev === newWidth ? prev : newWidth));
      } else {
        const newWidth = Math.max(250, Math.min(600, startWidth - delta));
        setSettingsWidth((prev) => (prev === newWidth ? prev : newWidth));
      }
    };

    const onMouseMove = (moveEvent: MouseEvent) => {
      pendingClientX = moveEvent.clientX;
      if (rafId) return;
      rafId = window.requestAnimationFrame(() => {
        rafId = 0;
        commitWidth(pendingClientX);
      });
    };

    const onMouseUp = () => {
      if (rafId) {
        window.cancelAnimationFrame(rafId);
        rafId = 0;
        commitWidth(pendingClientX);
      }
      document.removeEventListener('mousemove', onMouseMove);
      document.removeEventListener('mouseup', onMouseUp);
      document.body.style.cursor = 'default';
    };

    document.addEventListener('mousemove', onMouseMove);
    document.addEventListener('mouseup', onMouseUp);
    document.body.style.cursor = 'col-resize';
  };

  const startMobileBottomResizePointer = (e: React.PointerEvent<HTMLDivElement>) => {
    e.preventDefault();
    e.currentTarget.setPointerCapture?.(e.pointerId);
    setIsMobileBottomResizeActive(true);
    const startY = e.clientY;
    const startHeight = mobileBottomPanelHeight;
    let rafId = 0;
    let pendingClientY = startY;

    const commitHeight = (clientY: number) => {
      const delta = startY - clientY;
      const next = Math.max(220, Math.min(560, startHeight + delta));
      setMobileBottomPanelHeight((prev) => (prev === next ? prev : next));
    };

    const onPointerMove = (moveEvent: PointerEvent) => {
      moveEvent.preventDefault();
      pendingClientY = moveEvent.clientY;
      if (rafId) return;
      rafId = window.requestAnimationFrame(() => {
        rafId = 0;
        commitHeight(pendingClientY);
      });
    };

    const onPointerUp = () => {
      if (rafId) {
        window.cancelAnimationFrame(rafId);
        rafId = 0;
        commitHeight(pendingClientY);
      }
      window.removeEventListener('pointermove', onPointerMove);
      window.removeEventListener('pointerup', onPointerUp);
      window.removeEventListener('pointercancel', onPointerUp);
      document.body.style.touchAction = '';
      setIsMobileBottomResizeActive(false);
    };

    document.body.style.touchAction = 'none';
    window.addEventListener('pointermove', onPointerMove, { passive: false });
    window.addEventListener('pointerup', onPointerUp);
    window.addEventListener('pointercancel', onPointerUp);
  };

  const toFsServePath = (localPath: string) => {
    const normalized = localPath.replace(/\\/g, '/');

    if (/^[a-zA-Z]:\//.test(normalized)) {
      const [drive, ...segments] = normalized.split('/');
      return `file:///${drive}/${segments.map((segment) => encodeURIComponent(segment)).join('/')}`;
    }

    if (normalized.startsWith('//')) {
      const [host, ...segments] = normalized.replace(/^\/\//, '').split('/');
      return `file://${host}/${segments.map((segment) => encodeURIComponent(segment)).join('/')}`;
    }

    const segments = normalized.split('/');
    return `file://${segments.map((segment, index) => (index === 0 ? segment : `/${encodeURIComponent(segment)}`)).join('')}`;
  };

  const toFilePreviewPath = (localPath: string) => {
    const normalized = localPath.replace(/\\/g, '/');
    if (/^[a-zA-Z]:\//.test(normalized)) {
      const [drive, ...segments] = normalized.split('/');
      return `file:///${drive}/${segments.map((segment) => encodeURIComponent(segment)).join('/')}`;
    }
    if (normalized.startsWith('//')) {
      const [host, ...segments] = normalized.replace(/^\/\//, '').split('/');
      return `file://${host}/${segments.map((segment) => encodeURIComponent(segment)).join('/')}`;
    }
    const segments = normalized.split('/');
    return `file://${segments.map((segment, index) => (index === 0 ? segment : encodeURIComponent(segment))).join('/')}`;
  };

  const resolveLocalPreviewPath = (path: string | undefined): string | undefined => {
    if (!path) return path;
    const trimmed = path.trim();
    if (!trimmed) return undefined;
    const useFilePreviewPath = typeof window !== 'undefined' && Boolean(window.electron);
    if (/^(https?:)?\/\//i.test(trimmed) || trimmed.startsWith('data:') || trimmed.startsWith('blob:')) return trimmed;
    if (trimmed.startsWith('file://')) {
      try {
        const url = new URL(trimmed);
        const host = url.host ? `//${url.host}` : '';
        const pathname = decodeURIComponent(url.pathname);
        const normalizedPath = /^\/[a-zA-Z]:\//.test(pathname) ? pathname.slice(1) : pathname;
        return useFilePreviewPath ? toFilePreviewPath(`${host}${normalizedPath}`) : toFsServePath(`${host}${normalizedPath}`);
      } catch {
        const fallbackPath = trimmed.replace(/^file:\/\/?/, '/');
        return useFilePreviewPath ? toFilePreviewPath(fallbackPath) : toFsServePath(fallbackPath);
      }
    }
    if (/^www\./i.test(trimmed)) return `https://${trimmed}`;
    if (/^[a-zA-Z]:[\\/]/.test(trimmed)) return useFilePreviewPath ? toFilePreviewPath(trimmed) : toFsServePath(trimmed);
    if (trimmed.startsWith('\\\\')) return useFilePreviewPath ? toFilePreviewPath(trimmed) : toFsServePath(trimmed);
    if (trimmed.startsWith('/') && !trimmed.startsWith('/projects/') && !trimmed.startsWith('/assets/')) return useFilePreviewPath ? toFilePreviewPath(trimmed) : toFsServePath(trimmed);
    return trimmed.startsWith('/') ? trimmed : `/${trimmed}`;
  };

  function resolveAssetPathAgainstProject(value: string | undefined, baseProjectFilePath: string | null | undefined): string | undefined {
    if (!value) return undefined;
    const trimmed = value.trim();
    if (!trimmed) return undefined;
    if (/^(https?:)?\/\//i.test(trimmed) || trimmed.startsWith('data:') || trimmed.startsWith('blob:') || trimmed.startsWith('file://')) return trimmed;
    if (/^www\./i.test(trimmed)) return `https://${trimmed}`;
    if (/^[a-zA-Z]:[\\/]/.test(trimmed) || trimmed.startsWith('\\\\') || (trimmed.startsWith('/') && !trimmed.startsWith('/projects/') && !trimmed.startsWith('/assets/'))) return trimmed;
    if (!baseProjectFilePath || baseProjectFilePath === 'web-demo') return trimmed;

    try {
      const normalizedBasePath = baseProjectFilePath.replace(/\\/g, '/');
      const baseSegments = normalizedBasePath.split('/');
      baseSegments.pop();

      trimmed.replace(/\\/g, '/').split('/').forEach((segment) => {
        if (!segment || segment === '.') {
          return;
        }
        if (segment === '..') {
          if (baseSegments.length > 1 || !/^[a-zA-Z]:$/.test(baseSegments[0] || '')) {
            baseSegments.pop();
          }
          return;
        }
        baseSegments.push(segment);
      });

      const joined = baseSegments.join('/');
      if (/^[a-zA-Z]:\//.test(joined)) {
        return joined.replace(/\//g, '\\');
      }
      return joined;
    } catch {
      return trimmed;
    }
  }

  const looksLikeLocalFsPath = useCallback((value: string | undefined) => {
    const trimmed = String(value || '').trim();
    if (!trimmed) return false;
    if (/^(https?:)?\/\//i.test(trimmed) || trimmed.startsWith('data:') || trimmed.startsWith('blob:')) return false;
    return trimmed.startsWith('file://') || /^[a-zA-Z]:[\\/]/.test(trimmed) || trimmed.startsWith('\\\\') || trimmed.startsWith('/');
  }, []);

  const importProjectAssetPath = useCallback(async (sourcePath: string, baseProjectFilePath?: string | null, preferredName?: string) => {
    const currentProjectPath = projectPathRef.current;
    const targetProjectPath = baseProjectFilePath && baseProjectFilePath !== 'web-demo'
      ? baseProjectFilePath
      : (currentProjectPath && currentProjectPath !== 'web-demo' ? currentProjectPath : null);
    const trimmed = sourcePath.trim();
    if (!window.electron || !trimmed || !targetProjectPath) {
      return { storedPath: trimmed, absolutePath: trimmed };
    }
    if (/^(https?:)?\/\//i.test(trimmed) || trimmed.startsWith('data:') || trimmed.startsWith('blob:')) {
      return { storedPath: trimmed, absolutePath: trimmed };
    }
    return await window.electron.importProjectAsset({ projectFilePath: targetProjectPath, sourcePath: trimmed, preferredName });
  }, [projectPathRef]);

  const getCurrentConfigWithUi = useCallback(() => ({
    ...getProjectConfig(),
    ui: {
      ...(configRef.current.ui || DEFAULT_UI_CONFIG),
      isDarkMode: isDarkModeRef.current,
      themeColor: themeColorStateRef.current || (isDarkModeRef.current ? DARK_THEME_DEFAULT : LIGHT_THEME_DEFAULT),
      secondaryThemeColor: secondaryThemeColorStateRef.current || DEFAULT_UI_CONFIG.secondaryThemeColor,
      autoSaveProject: autoSaveProjectRef.current,
      projectAssetsCacheEnabled: projectAssetsCacheEnabledRef.current,
      proxy: proxyStateRef.current.trim(),
      settingsPosition: settingsPositionRef.current,
      uiFontScale: uiFontScaleRef.current,
      audioVolume: audioVolumeRef.current,
      waveformZoomLevel: waveformZoomLevelRef.current,
      exportFilenameEditorMode: exportFilenameEditorModeRef.current,
      subtitlePanelCompactMode: subtitlePanelCompactModeRef.current,
      recentProject,
      bubbleSnapshotBackgroundMode: bubbleSnapshotBackgroundModeRef.current,
      bubbleSnapshotBackgroundColor: bubbleSnapshotBackgroundColorRef.current,
      bubbleSnapshotCustomBackgroundImage: bubbleSnapshotCustomBackgroundImageRef.current,
      bubbleSnapshotBackgroundImageSizing: bubbleSnapshotBackgroundImageSizingRef.current,
      bubbleSnapshotTileAlign: bubbleSnapshotTileAlignRef.current,
      bubbleSnapshotBackgroundBlur: bubbleSnapshotBackgroundBlurRef.current,
      bubbleSnapshotBackgroundBrightness: bubbleSnapshotBackgroundBrightnessRef.current,
      bubbleSnapshotSidePadding: bubbleSnapshotSidePaddingRef.current,
      bubbleSnapshotBubbleWidthPercent: bubbleSnapshotBubbleWidthPercentRef.current,
      bubbleSnapshotExportScale: bubbleSnapshotExportScaleRef.current,
      presets: presetsRef.current,
      annotationPresets: annotationPresetsRef.current,
      fontPresets: fontPresetsRef.current,
    }
  }), [configRef, getProjectConfig, recentProject]);

  const getResolvedProjectAssetPath = useCallback((value: string | undefined, baseProjectFilePath?: string | null) => {
    const targetProjectPath = baseProjectFilePath && baseProjectFilePath !== 'web-demo'
      ? baseProjectFilePath
      : projectPathRef.current;
    return resolveAssetPathAgainstProject(value, targetProjectPath);
  }, [projectPathRef]);

  const isPathInsideDirectory = useCallback((targetPath: string | undefined, directoryPath: string | undefined) => {
    if (!targetPath || !directoryPath) return false;
    const normalizedTarget = targetPath.replace(/\\/g, '/');
    const normalizedDirectory = directoryPath.replace(/\\/g, '/').replace(/\/$/, '');
    return normalizedTarget === normalizedDirectory || normalizedTarget.startsWith(`${normalizedDirectory}/`);
  }, []);

  const collectProjectResources = useCallback((configToInspect: any): ProjectResourceEntry[] => {
    const resources: ProjectResourceEntry[] = [];
    const pushResource = (entry: ProjectResourceEntry | null) => {
      if (!entry || !entry.value?.trim()) return;
      resources.push(entry);
    };

    pushResource({ id: 'audioPath', label: t('project.audioPath'), value: configToInspect.audioPath || '', kind: /^https?:\/\//i.test(configToInspect.audioPath || '') ? 'url' : 'file' });
    pushResource({ id: 'assPath', label: t('project.assPath'), value: configToInspect.assPath || '', kind: /^https?:\/\//i.test(configToInspect.assPath || '') ? 'url' : 'file' });
    pushResource({ id: 'background.image', label: t('project.backgroundMedia'), value: configToInspect.background?.image || '', kind: /^https?:\/\//i.test(configToInspect.background?.image || '') ? 'url' : 'file' });

    Object.entries(configToInspect.speakers || {}).forEach(([speakerKey, speaker]: [string, any]) => {
      if (speaker?.lockPreset === true) return;
      pushResource({
        id: `speakers.${speakerKey}.avatar`,
        label: `${speaker?.name || speakerKey} / ${t('speakers.avatar')}`,
        value: speaker?.avatar || '',
        kind: /^https?:\/\//i.test(speaker?.avatar || '') ? 'url' : 'file'
      });
    });

    (configToInspect.background?.slides || []).forEach((slide: any, index: number) => {
      if (slide?.type !== 'image') return;
      pushResource({
        id: `background.slides.${index}.image`,
        label: `${slide?.name || `${t('project.assetTypeImage')}${index + 1}`} / ${t('project.insertImagePath')}`,
        value: slide?.image || '',
        kind: /^https?:\/\//i.test(slide?.image || '') ? 'url' : 'file'
      });
    });

    Object.entries(configToInspect.ui?.fontPresets || {}).forEach(([presetId, preset]: [string, any]) => {
      pushResource({
        id: `ui.fontPresets.${presetId}.filePath`,
        label: `${t('fontPresets.title')} / ${preset?.name || presetId}`,
        value: preset?.filePath || '',
        kind: /^https?:\/\//i.test(preset?.filePath || '') ? 'url' : 'file'
      });
    });

    (configToInspect.content || []).forEach((item: any, itemIndex: number) => {
      if (item?.type !== 'text' || typeof item?.text !== 'string') {
        return;
      }

      extractMarkdownImageLinks(item.text).forEach((match, imageIndex) => {
        const rawPath = (match.src || '').trim();
        pushResource({
          id: `content.${itemIndex}.markdownImage.${imageIndex}`,
          label: `${t('subtitle.title')} #${itemIndex + 1} / Markdown 图片`,
          value: rawPath,
          kind: /^https?:\/\//i.test(rawPath) ? 'url' : 'file'
        });
      });
    });

    return resources;
  }, [t]);

  const resourceActionAvailability = useMemo(() => {
    if (!projectPath) {
      return {
        copyRemoteAssetsCount: 0,
        copyLocalAssetsCount: 0,
        refreshRemoteAssetCacheCount: 0,
      };
    }
    const workingConfig = getCurrentConfigWithUi();
    const resources = collectProjectResources(workingConfig);
    const projectAssets = resources.filter(isProjectAssetResource);
    const remoteCacheDir = renderCacheInfo?.remoteAssets?.path || '';
    const presetAvatarDir = renderCacheInfo?.presetAvatars?.path || '';
    const projectAssetsDir = getResolvedProjectAssetPath('assets', projectPath) || '';
    const copyRemoteAssetsCount = projectAssets.filter((resource) => {
      if (!resource.value?.trim()) return false;
      if (resource.kind === 'url') return true;
      const resolvedPath = getResolvedProjectAssetPath(resource.value, projectPath);
      return isPathInsideDirectory(resolvedPath, remoteCacheDir);
    }).length;
    const copyLocalAssetsCount = projectAssets.filter((resource) => {
      if (resource.kind !== 'file' || !resource.value?.trim()) return false;
      const resolvedPath = getResolvedProjectAssetPath(resource.value, projectPath);
      if (!resolvedPath || !looksLikeLocalFsPath(resolvedPath)) return false;
      if (isPathInsideDirectory(resolvedPath, remoteCacheDir)) return false;
      if (isPathInsideDirectory(resolvedPath, presetAvatarDir)) return false;
      if (isPathInsideDirectory(resolvedPath, projectAssetsDir)) return false;
      return true;
    }).length;
    const refreshRemoteAssetCacheCount = resources.filter((resource) => resource.kind === 'url' && Boolean(resource.value?.trim())).length;
    return {
      copyRemoteAssetsCount,
      copyLocalAssetsCount,
      refreshRemoteAssetCacheCount,
    };
  }, [collectProjectResources, config, fontPresets, getCurrentConfigWithUi, getResolvedProjectAssetPath, isPathInsideDirectory, looksLikeLocalFsPath, projectPath, renderCacheInfo?.presetAvatars?.path, renderCacheInfo?.remoteAssets?.path, subtitles]);

  const updateConfigValueByPath = useCallback((target: any, dottedPath: string, nextValue: string) => {
    const markdownImageMatch = dottedPath.match(/^content\.(\d+)\.markdownImage\.(\d+)$/);
    if (markdownImageMatch) {
      const cloned = JSON.parse(JSON.stringify(target));
      const contentIndex = Number(markdownImageMatch[1]);
      const imageIndex = Number(markdownImageMatch[2]);
      const contentItem = cloned?.content?.[contentIndex];
      if (!contentItem || typeof contentItem.text !== 'string') {
        return cloned;
      }
      contentItem.text = replaceMarkdownImageLinkSrcAt(contentItem.text, imageIndex, nextValue);
      return cloned;
    }

    const segments = dottedPath.split('.');
    const cloned = JSON.parse(JSON.stringify(target));
    let cursor = cloned;
    for (let index = 0; index < segments.length - 1; index += 1) {
      const rawKey = segments[index];
      const key = /^\d+$/.test(rawKey) ? Number(rawKey) : rawKey;
      cursor = cursor[key as keyof typeof cursor];
      if (!cursor) {
        return cloned;
      }
    }
    const lastRawKey = segments[segments.length - 1];
    const lastKey = /^\d+$/.test(lastRawKey) ? Number(lastRawKey) : lastRawKey;
    cursor[lastKey as keyof typeof cursor] = nextValue;
    return cloned;
  }, []);

  const syncProjectResourceConfigState = useCallback((nextConfig: any, options?: { markDirty?: boolean; trackHistory?: boolean }) => {
    if (options?.trackHistory) {
      pushHistorySnapshot();
    }
    const currentUi = createHistorySnapshot().config.ui;
    const nextStateConfig = { ...nextConfig, ui: currentUi };
    setConfig(nextStateConfig);
    savedSpeakerNamesRef.current = getSpeakerNameSnapshot(nextStateConfig.speakers);
    if (nextStateConfig?.ui?.fontPresets) {
      setFontPresets(nextStateConfig.ui.fontPresets);
    }
    if (options?.markDirty) {
      markProjectDirty();
    }
  }, [createHistorySnapshot, markProjectDirty, pushHistorySnapshot]);

  const applyProjectResourceMigrationResult = useCallback(async (
    nextConfig: any,
    toastKey: string,
    lifecycle?: ProjectResourceOperationToken,
  ) => {
    const targetProjectPath = projectPathRef.current;
    if (lifecycle && !isProjectResourceOperationCurrent(lifecycle)) {
      return false;
    }

    const originalPortableContent = window.electron && targetProjectPath && targetProjectPath !== 'web-demo'
      ? JSON.stringify(Object.fromEntries(Object.entries(getProjectConfig()).filter(([key]) => key !== 'ui')), null, 2)
      : null;
    const portableConfig = Object.fromEntries(Object.entries(nextConfig).filter(([key]) => key !== 'ui'));
    const applied = await enqueueProjectFileOperation(async () => {
      if (lifecycle && !isProjectResourceOperationCurrent(lifecycle)) {
        return false;
      }

      const restoreStaleProjectFile = async () => {
        if (!window.electron || !targetProjectPath || targetProjectPath === 'web-demo') {
          return;
        }
        const restoreContent = isProjectLifecycleCurrent(lifecycle || { epoch: -1, projectPath: null })
          && projectPathRef.current === targetProjectPath
          ? JSON.stringify(getProjectConfig(), null, 2)
          : originalPortableContent;
        if (restoreContent === null) {
          return;
        }
        const restored = await window.electron.writeFile(targetProjectPath, restoreContent);
        if (!restored) {
          console.error('Failed to restore project file after stale resource migration: write was rejected');
        }
      };

      if (window.electron && targetProjectPath && targetProjectPath !== 'web-demo') {
        try {
          const written = await window.electron.writeFile(targetProjectPath, JSON.stringify(portableConfig, null, 2));
          if (!written) {
            throw new Error('The project file could not be written');
          }
        } catch (error) {
          // Repair possible truncation before another queued save can run.
          try {
            await restoreStaleProjectFile();
          } catch (restoreError) {
            console.error('Failed to restore project file after resource migration write failure:', restoreError);
          }
          throw error;
        }
        if (lifecycle && !isProjectResourceOperationCurrent(lifecycle)) {
          await restoreStaleProjectFile();
          return false;
        }
      }

      if (lifecycle && !isProjectResourceOperationCurrent(lifecycle)) {
        return false;
      }
      syncProjectResourceConfigState(nextConfig, { markDirty: true, trackHistory: true });
      projectResourceCheckRevisionRef.current += 1;
      setProjectResourceCheckDialog(null);
      clearProjectDirty();
      showToast(t(toastKey));
      return true;
    });
    return applied;
  }, [clearProjectDirty, enqueueProjectFileOperation, getProjectConfig, isProjectLifecycleCurrent, isProjectResourceOperationCurrent, projectPathRef, showToast, syncProjectResourceConfigState, t]);

  const handleCopyRemoteAssetsToProject = useCallback(async () => {
    if (projectResourceActionBusy) {
      return;
    }
    const lifecycle = captureProjectResourceOperation();
    const targetProjectPath = projectPathRef.current;
    if (!window.electron) {
      setProjectResourceActionReport({ title: t('global.resourceActionDesktopOnly'), items: [] });
      return;
    }
    if (!targetProjectPath || targetProjectPath === 'web-demo') {
      setProjectResourceActionReport({ title: t('global.resourceActionSaveProjectFirst'), items: [] });
      return;
    }
    setProjectResourceActionBusy('remote-copy');
    try {
      const workingConfig = getCurrentConfigWithUi();
      const resources = collectProjectResources(workingConfig).filter(isProjectAssetResource);
      const remoteCacheDir = renderCacheInfo?.remoteAssets?.path || (await window.electron.getRenderCacheInfo())?.remoteAssets?.path || '';
      if (!isProjectResourceOperationCurrent(lifecycle)) return;
      const importedBySource = new Map<string, { storedPath: string; absolutePath: string } | null>();
      let nextConfig = workingConfig;
      let changed = 0;
      const changedItems: string[] = [];

      for (const resource of resources) {
        const rawValue = resource.value?.trim();
        if (!rawValue) continue;

        if (resource.kind === 'url') {
          let imported = importedBySource.get(rawValue);
          if (typeof imported === 'undefined') {
            const cachedPath = await window.electron.cacheRemoteAsset(rawValue);
            if (!isProjectResourceOperationCurrent(lifecycle)) return;
            imported = cachedPath ? await importProjectAssetPath(cachedPath, targetProjectPath) : null;
            if (!isProjectResourceOperationCurrent(lifecycle)) return;
            importedBySource.set(rawValue, imported);
          }
          if (imported?.storedPath && imported.storedPath !== rawValue) {
            nextConfig = updateConfigValueByPath(nextConfig, resource.id, imported.storedPath);
            changed += 1;
            changedItems.push(`${resource.label} -> ${imported.storedPath}`);
          }
          continue;
        }

        const resolvedPath = getResolvedProjectAssetPath(rawValue, targetProjectPath);
        if (!resolvedPath || !isPathInsideDirectory(resolvedPath, remoteCacheDir)) {
          continue;
        }
        let imported = importedBySource.get(resolvedPath);
        if (typeof imported === 'undefined') {
          imported = await importProjectAssetPath(rawValue, targetProjectPath);
          if (!isProjectResourceOperationCurrent(lifecycle)) return;
          importedBySource.set(resolvedPath, imported);
        }
        if (imported?.storedPath && imported.storedPath !== rawValue) {
          nextConfig = updateConfigValueByPath(nextConfig, resource.id, imported.storedPath);
          changed += 1;
          changedItems.push(`${resource.label} -> ${imported.storedPath}`);
        }
      }

      if (!isProjectResourceOperationCurrent(lifecycle)) return;
      if (changed > 0) {
        const applied = await applyProjectResourceMigrationResult(nextConfig, 'global.copyRemoteAssetsDone', lifecycle);
        if (!applied || !isProjectLifecycleCurrent(lifecycle)) return;
        setProjectResourceActionReport({ title: t('global.resourceActionChanged', { count: changed }), items: changedItems });
      } else {
        showToast(t('global.copyRemoteAssetsNoop'));
        setProjectResourceActionReport({ title: t('global.resourceActionNoChanges'), items: [] });
      }
    } catch (error: any) {
      if (!isProjectResourceOperationCurrent(lifecycle)) return;
      showToast(`${t('global.resourceActionFailed')}: ${error?.message || error}`);
      setProjectResourceActionReport({ title: `${t('global.resourceActionFailed')}: ${error?.message || error}`, items: [] });
    } finally {
      if (isProjectLifecycleCurrent(lifecycle)) {
        setProjectResourceActionBusy(null);
      }
    }
  }, [applyProjectResourceMigrationResult, captureProjectResourceOperation, collectProjectResources, getCurrentConfigWithUi, getResolvedProjectAssetPath, importProjectAssetPath, isPathInsideDirectory, isProjectLifecycleCurrent, isProjectResourceOperationCurrent, projectPathRef, projectResourceActionBusy, renderCacheInfo?.remoteAssets?.path, showToast, t, updateConfigValueByPath]);

  const handleCopyLocalAssetsToProject = useCallback(async () => {
    if (projectResourceActionBusy) {
      return;
    }
    const lifecycle = captureProjectResourceOperation();
    const targetProjectPath = projectPathRef.current;
    if (!window.electron) {
      setProjectResourceActionReport({ title: t('global.resourceActionDesktopOnly'), items: [] });
      return;
    }
    if (!targetProjectPath || targetProjectPath === 'web-demo') {
      setProjectResourceActionReport({ title: t('global.resourceActionSaveProjectFirst'), items: [] });
      return;
    }
    setProjectResourceActionBusy('local-copy');
    try {
      const workingConfig = getCurrentConfigWithUi();
      const projectAssetsDir = getResolvedProjectAssetPath('assets', targetProjectPath) || '';
      const cacheInfo = renderCacheInfo?.presetAvatars?.path
        ? renderCacheInfo
        : await window.electron.getRenderCacheInfo();
      const remoteCacheDir = cacheInfo?.remoteAssets?.path || '';
      const presetAvatarDir = cacheInfo?.presetAvatars?.path || '';
      if (!isProjectResourceOperationCurrent(lifecycle)) return;
      let nextConfig = workingConfig;
      let unlockedCount = 0;
      const nextSpeakers = { ...(workingConfig.speakers || {}) };
      Object.entries(nextSpeakers).forEach(([spkId, spk]: [string, any]) => {
        if (spk?.lockPreset !== true || !spk?.avatar) return;
        const resolved = getResolvedProjectAssetPath(spk.avatar, targetProjectPath);
        if (!resolved || !looksLikeLocalFsPath(resolved)) return;
        if (isPathInsideDirectory(resolved, remoteCacheDir)) return;
        if (isPathInsideDirectory(resolved, projectAssetsDir)) return;
        // 已持久化到全局 avatar 目录的预设头像是可复用资源，不应被项目资产迁移拆掉锁定关系。
        const linkedPresetAvatar = spk.preset ? workingConfig.ui?.presets?.[spk.preset]?.avatar : '';
        const resolvedLinkedPresetAvatar = linkedPresetAvatar
          ? getResolvedProjectAssetPath(linkedPresetAvatar, targetProjectPath)
          : '';
        if (isPathInsideDirectory(resolved, presetAvatarDir) || isPathInsideDirectory(resolvedLinkedPresetAvatar, presetAvatarDir)) return;
        nextSpeakers[spkId] = { ...spk, lockPreset: false, preset: '' };
        unlockedCount += 1;
      });
      if (unlockedCount > 0) {
        nextConfig = { ...nextConfig, speakers: nextSpeakers };
      }
      const resources = collectProjectResources(nextConfig).filter(isProjectAssetResource);
      const importedBySource = new Map<string, { storedPath: string; absolutePath: string } | null>();
      let changed = 0;
      const changedItems: string[] = [];

      for (const resource of resources) {
        if (resource.kind !== 'file') continue;
        const rawValue = resource.value?.trim();
        const resolvedPath = getResolvedProjectAssetPath(rawValue, targetProjectPath);
        if (!rawValue || !resolvedPath) continue;
        if (!looksLikeLocalFsPath(resolvedPath)) continue;
        if (isPathInsideDirectory(resolvedPath, remoteCacheDir)) continue;
        if (isPathInsideDirectory(resolvedPath, presetAvatarDir)) continue;
        if (isPathInsideDirectory(resolvedPath, projectAssetsDir)) continue;
        let imported = importedBySource.get(resolvedPath);
        if (typeof imported === 'undefined') {
          imported = await importProjectAssetPath(rawValue, targetProjectPath);
          if (!isProjectResourceOperationCurrent(lifecycle)) return;
          importedBySource.set(resolvedPath, imported);
        }
        if (imported?.storedPath && imported.storedPath !== rawValue) {
          nextConfig = updateConfigValueByPath(nextConfig, resource.id, imported.storedPath);
          changed += 1;
          changedItems.push(`${resource.label} -> ${imported.storedPath}`);
        }
      }

      if (unlockedCount > 0) {
        changedItems.push(t('resource.unlockPresetCount', { count: unlockedCount }));
      }
      if (!isProjectResourceOperationCurrent(lifecycle)) return;
      if (changed > 0 || unlockedCount > 0) {
        const applied = await applyProjectResourceMigrationResult(nextConfig, 'global.copyLocalAssetsDone', lifecycle);
        if (!applied || !isProjectLifecycleCurrent(lifecycle)) return;
        setProjectResourceActionReport({
          title: changed > 0 ? t('global.resourceActionChanged', { count: changed }) : t('resource.unlockPresetCount', { count: unlockedCount }),
          items: changedItems,
        });
      } else {
        showToast(t('global.copyLocalAssetsNoop'));
        setProjectResourceActionReport({ title: t('global.resourceActionNoChanges'), items: [] });
      }
    } catch (error: any) {
      if (!isProjectResourceOperationCurrent(lifecycle)) return;
      showToast(`${t('global.resourceActionFailed')}: ${error?.message || error}`);
      setProjectResourceActionReport({ title: `${t('global.resourceActionFailed')}: ${error?.message || error}`, items: [] });
    } finally {
      if (isProjectLifecycleCurrent(lifecycle)) {
        setProjectResourceActionBusy(null);
      }
    }
  }, [applyProjectResourceMigrationResult, captureProjectResourceOperation, collectProjectResources, getCurrentConfigWithUi, getResolvedProjectAssetPath, importProjectAssetPath, isPathInsideDirectory, isProjectLifecycleCurrent, isProjectResourceOperationCurrent, looksLikeLocalFsPath, projectPathRef, projectResourceActionBusy, renderCacheInfo?.presetAvatars?.path, renderCacheInfo?.remoteAssets?.path, showToast, t, updateConfigValueByPath]);

  const handleRefreshRemoteAssetCache = useCallback(async () => {
    if (projectResourceActionBusy) {
      return;
    }
    const lifecycle = captureProjectResourceOperation();
    const targetProjectPath = projectPathRef.current;
    if (!window.electron) {
      setProjectResourceActionReport({ title: t('global.resourceActionDesktopOnly'), items: [] });
      return;
    }
    if (!targetProjectPath || targetProjectPath === 'web-demo') {
      setProjectResourceActionReport({ title: t('global.resourceActionSaveProjectFirst'), items: [] });
      return;
    }
    setProjectResourceActionBusy('refresh');
    try {
      const workingConfig = getCurrentConfigWithUi();
      const resources = collectProjectResources(workingConfig).filter((resource) => resource.kind === 'url');
      if (!isProjectResourceOperationCurrent(lifecycle)) return;
      let refreshed = 0;
      const refreshedItems: string[] = [];
      for (const resource of resources) {
        const rawValue = resource.value?.trim();
        if (!rawValue) continue;
        const cachedPath = await window.electron.cacheRemoteAsset(rawValue);
        if (!isProjectResourceOperationCurrent(lifecycle)) return;
        if (cachedPath) {
          const finalPath = projectAssetsCacheEnabled && targetProjectPath && isProjectAssetResource(resource)
            ? (await importProjectAssetPath(cachedPath, targetProjectPath))?.absolutePath || cachedPath
            : cachedPath;
          if (!isProjectResourceOperationCurrent(lifecycle)) return;
          setCachedRemoteAssets((prev) => (prev[rawValue] === finalPath ? prev : { ...prev, [rawValue]: finalPath || cachedPath }));
          refreshed += 1;
          refreshedItems.push(`${resource.label} -> ${rawValue}`);
        }
      }
      const info = await window.electron.getRenderCacheInfo();
      if (!isProjectResourceOperationCurrent(lifecycle)) return;
      setRenderCacheInfo(info);
      showToast(t(refreshed > 0 ? 'global.refreshRemoteAssetsDone' : 'global.refreshRemoteAssetsNoop'));
      setProjectResourceActionReport({ title: refreshed > 0 ? t('global.resourceActionChanged', { count: refreshed }) : t('global.resourceActionNoChanges'), items: refreshed > 0 ? refreshedItems : [] });
    } catch (error: any) {
      if (!isProjectResourceOperationCurrent(lifecycle)) return;
      showToast(`${t('global.resourceActionFailed')}: ${error?.message || error}`);
      setProjectResourceActionReport({ title: `${t('global.resourceActionFailed')}: ${error?.message || error}`, items: [] });
    } finally {
      if (isProjectLifecycleCurrent(lifecycle)) {
        setProjectResourceActionBusy(null);
      }
    }
  }, [captureProjectResourceOperation, collectProjectResources, getCurrentConfigWithUi, importProjectAssetPath, isProjectLifecycleCurrent, isProjectResourceOperationCurrent, projectAssetsCacheEnabled, projectPathRef, projectResourceActionBusy, showToast, t]);

  const getProjectResourceFileType = useCallback((resourceId: string, resourceValue: string): ProjectResourceFileType => {
    const lowerValue = (resourceValue || '').toLowerCase();
    if (resourceId === 'audioPath' || hasAudioExtension(lowerValue.split('?')[0])) {
      return 'audio';
    }
    if (resourceId === 'assPath' || /\.(ass|srt|lrc)(\?|$)/i.test(lowerValue)) {
      return 'subtitle';
    }
    if (resourceId.includes('.fontPresets.') || /\.(ttf|otf|woff|woff2)(\?|$)/i.test(lowerValue)) {
      return 'font';
    }
    if (resourceId === 'background.image') {
      return /\.(mp4|webm|mov|mkv)(\?|$)/i.test(lowerValue) ? 'video' : 'media';
    }
    if (resourceId.includes('.markdownImage.')) {
      return /\.(mp4|webm|mov|mkv)(\?|$)/i.test(lowerValue) ? 'video' : 'image';
    }
    if (resourceId.includes('.avatar') || resourceId.includes('.slides.')) {
      return /\.(mp4|webm|mov|mkv)(\?|$)/i.test(lowerValue) ? 'video' : 'image';
    }
    return 'media';
  }, []);

  const reconcileProjectFontPresets = useCallback((targetConfig: any, options?: { missingFontPresetIds?: Set<string>; skipFontPresetIds?: Set<string> }) => {
    const projectFontPresets: FontPresetMap = targetConfig?.ui?.fontPresets && typeof targetConfig.ui.fontPresets === 'object'
      ? targetConfig.ui.fontPresets
      : {};
    if (!Object.keys(projectFontPresets).length) {
      return { nextConfig: targetConfig, nextGlobalFontPresets: fontPresetsRef.current };
    }

    let nextConfig = targetConfig;
    const nextProjectFontPresets: FontPresetMap = {};
    const nextGlobalFontPresets: FontPresetMap = { ...(fontPresetsRef.current || {}) };

    Object.entries(projectFontPresets).forEach(([projectPresetId, preset]) => {
      if (!preset?.family) {
        return;
      }

      if (options?.skipFontPresetIds?.has(projectPresetId)) {
        nextProjectFontPresets[projectPresetId] = preset;
        return;
      }

      const replacementTargets = [formatFontFamilyValue(preset.family), preset.family];
      if (options?.missingFontPresetIds?.has(projectPresetId)) {
        nextConfig = replaceFontPresetFamilyReferences(nextConfig, replacementTargets, {
          speakerFontFamily: DEFAULT_BUBBLE_STYLE.fontFamily,
          nameFontFamily: DEFAULT_BUBBLE_STYLE.fontFamily,
          timestampFontFamily: DEFAULT_CHAT_LAYOUT.timestampFontFamily,
          slideFontFamily: 'system-ui',
        });
        return;
      }

      const matchedPresetId = findMatchingFontPresetId(nextGlobalFontPresets, preset);
      if (matchedPresetId) {
        const matchedPreset = nextGlobalFontPresets[matchedPresetId];
        const matchedTargets = matchedPreset?.family ? [formatFontFamilyValue(matchedPreset.family), matchedPreset.family] : [];
        nextConfig = replaceFontPresetFamilyReferences(nextConfig, replacementTargets, {
          speakerFontFamily: matchedTargets[0] || DEFAULT_BUBBLE_STYLE.fontFamily,
          nameFontFamily: matchedTargets[0] || DEFAULT_BUBBLE_STYLE.fontFamily,
          timestampFontFamily: matchedTargets[0] || DEFAULT_CHAT_LAYOUT.timestampFontFamily,
          slideFontFamily: matchedTargets[0] || 'system-ui',
        });
        nextProjectFontPresets[matchedPresetId] = matchedPreset;
        return;
      }

      let nextPresetId = projectPresetId;
      if (nextGlobalFontPresets[nextPresetId]) {
        nextPresetId = makeFontPresetId();
      }
      const nextFamily = nextPresetId === projectPresetId ? preset.family : createFontPresetFamilyName(nextPresetId);
      const importedPreset = {
        ...preset,
        id: nextPresetId,
        family: nextFamily,
      };

      if (nextFamily !== preset.family) {
        const nextFontValue = formatFontFamilyValue(nextFamily);
        nextConfig = replaceFontPresetFamilyReferences(nextConfig, replacementTargets, {
          speakerFontFamily: nextFontValue,
          nameFontFamily: nextFontValue,
          timestampFontFamily: nextFontValue,
          slideFontFamily: nextFontValue,
        });
      }

      nextGlobalFontPresets[nextPresetId] = importedPreset;
      nextProjectFontPresets[nextPresetId] = importedPreset;
    });

    return {
      nextConfig: {
        ...nextConfig,
        ui: {
          ...(nextConfig?.ui || {}),
          fontPresets: nextProjectFontPresets,
        },
      },
      nextGlobalFontPresets,
    };
  }, [fontPresetsRef]);

  const finalizeLoadedProject = useCallback((filePath: string, normalizedConfig: any) => {
    clearHistory();
    setProjectPath(filePath);
    rememberRecentProject(filePath);
    clearProjectDirty();
    if (!window.electron) {
      localStorage.setItem(STORAGE_KEY + '_recent_project', filePath);
    }
    setConfig((prev: any) => ({
      ...normalizedConfig,
      ui: {
        ...(prev?.ui || DEFAULT_UI_CONFIG),
        recentProject: filePath
      }
    }));
    // Project files carry serialized subtitle content; assPath is never ASS text.
    setWebAssContent(null);
    setIsMobileBottomPanelExpanded(false);
    savedSpeakerNamesRef.current = getSpeakerNameSnapshot(normalizedConfig.speakers);
    setShowSettings(true);
    showToast(t('app.projectLoaded'), 'success');
  }, [clearHistory, clearProjectDirty, rememberRecentProject, showToast, t]);

  const detectVideoMediaInfo = useCallback(async (src: string) => {
    return await new Promise<{ hasAudio: boolean; duration: number | null }>((resolve) => {
      const video = document.createElement('video');
      let done = false;
      const finish = (value: boolean) => {
        if (done) return;
        done = true;
        const duration = Number.isFinite(video.duration) && video.duration > 0 ? video.duration : null;
        video.src = '';
        resolve({ hasAudio: value, duration });
      };

      const timeout = window.setTimeout(() => finish(false), 2500);
      video.preload = 'metadata';
      video.muted = true;
      video.onloadedmetadata = () => {
        window.clearTimeout(timeout);
        const directTrack = Boolean((video as any).mozHasAudio)
          || ((video as any).audioTracks && (video as any).audioTracks.length > 0)
          || ((video as any).webkitAudioDecodedByteCount && (video as any).webkitAudioDecodedByteCount > 0);

        if (directTrack) {
          finish(true);
          return;
        }

        try {
          const stream = (video as any).captureStream?.();
          finish(Boolean(stream && stream.getAudioTracks().length > 0));
        } catch {
          finish(false);
        }
      };
      video.onerror = () => {
        window.clearTimeout(timeout);
        finish(false);
      };
      video.src = src;
    });
  }, []);

  const resolvePath = useCallback((path: string | undefined): string | undefined => {
    if (!path) return undefined;

    const trimmed = path.trim();
    if (!trimmed) return undefined;

    const cached = cachedRemoteAssetsRef.current[trimmed] ?? cachedRemoteAssets[trimmed];
    if (cached) {
      return resolveLocalPreviewPath(cached);
    }

    return resolveLocalPreviewPath(resolveAssetPathAgainstProject(trimmed, projectPathRef.current ?? projectPath));
  }, [cachedRemoteAssets, cachedRemoteAssetsRef, projectPath, projectPathRef]);

  useEffect(() => {
    if (!window.electron) {
      return;
    }

    const rawLocalAudioPath = (config.audioPath || '').trim();
    const trimmed = rawLocalAudioPath;
    probedAudioDurationRef.current = null;
    if (!trimmed || /^(https?:)?\/\//i.test(trimmed) || trimmed.startsWith('data:') || trimmed.startsWith('blob:')) {
      setDesktopAudioBlob(null);
      setDesktopAudioObjectUrl((prev) => {
        if (prev) {
          URL.revokeObjectURL(prev);
        }
        return '';
      });
      return;
    }

    let cancelled = false;
    let nextUrl = '';
    const loadRevision = desktopAudioLoadRevisionRef.current;
    const isStaleAudioLoad = () => cancelled || loadRevision !== desktopAudioLoadRevisionRef.current;
    const localFsPath = trimmed.startsWith('file://')
      ? (() => {
          try {
            const fileUrl = new URL(trimmed);
            const pathname = decodeURIComponent(fileUrl.pathname || '');
            return /^\/[a-zA-Z]:\//.test(pathname) ? pathname.slice(1) : pathname;
          } catch {
            return trimmed.replace(/^file:\/\/?/, '/');
          }
        })()
      : trimmed;

    setDesktopAudioBlob(null);
    setDesktopAudioObjectUrl('');
    setDuration(0);
    setReadingAudio(true);
    void window.electron.readAudioFile({
      filePath: localFsPath,
      projectFilePath: projectPath || null,
    }).then((file) => {
      if (isStaleAudioLoad()) {
        return;
      }
      const bytes = file?.bytes;
      if (!bytes || bytes.length === 0) {
        setDesktopAudioBlob(null);
        setDesktopAudioObjectUrl((prev) => {
          if (prev) {
            URL.revokeObjectURL(prev);
          }
          return '';
        });
        return;
      }
      const blob = new Blob([new Uint8Array(bytes)], { type: file?.mimeType || guessAudioMimeType(localFsPath) });
      setDesktopAudioBlob(blob);
      nextUrl = URL.createObjectURL(blob);
      setDesktopAudioObjectUrl((prev) => {
        if (prev) {
          URL.revokeObjectURL(prev);
        }
        return nextUrl;
      });
    }).catch((error) => {
      if (isStaleAudioLoad()) {
        return;
      }
      console.error('Failed to read desktop audio file:', error);
      setDesktopAudioBlob(null);
      setDesktopAudioObjectUrl((prev) => {
        if (prev) {
          URL.revokeObjectURL(prev);
        }
        return '';
      });
    }).finally(() => {
      if (!isStaleAudioLoad()) setReadingAudio(false);
    });

    // Container formats already have metadata. Avoid decoding every local
    // audio file just to measure raw ADTS streams.
    if (/\.(aac|adts)$/i.test(localFsPath)) {
      void window.electron.probeAudioDuration({
        audioPath: localFsPath,
        projectFilePath: projectPath || null,
      }).then((seconds) => {
        if (isStaleAudioLoad() || typeof seconds !== 'number' || !Number.isFinite(seconds) || seconds <= 0) {
          return;
        }
        probedAudioDurationRef.current = seconds;
        setDuration(seconds);
      }).catch((error) => {
        console.error('Failed to probe audio duration:', error);
      });
    }

    return () => {
      cancelled = true;
      setReadingAudio(false);
      if (nextUrl) {
        URL.revokeObjectURL(nextUrl);
      }
    };
  }, [config.audioPath, desktopAudioLoadRevision, projectPath]);

  useEffect(() => {
    if (!window.electron) {
      return;
    }

    const workingConfig = getCurrentConfigWithUi();
    const remoteResources = collectProjectResources(workingConfig).filter((resource) => resource.kind === 'url' && Boolean(resource.value?.trim()));
    if (!remoteResources.length) {
      return;
    }

    let cancelled = false;
    const lifecycle = captureProjectResourceOperation();
    const targetProjectPath = projectPathRef.current;

    const cacheAssets = async () => {
      const importedByUrl = new Map<string, { storedPath: string; absolutePath: string } | null>();
      let nextConfig = workingConfig;
      let migrated = false;

      for (const resource of remoteResources) {
        if (cancelled || !isProjectResourceOperationCurrent(lifecycle)) {
          return;
        }
        const url = resource.value.trim();
        const existingCachedPath = cachedRemoteAssetsRef.current[url];
        let finalPath = existingCachedPath || '';

        try {
          if (!finalPath) {
            const cachedPath = await window.electron.cacheRemoteAsset(url);
            if (cancelled || !isProjectResourceOperationCurrent(lifecycle)) {
              return;
            }
            finalPath = cachedPath || '';
          }

          if (projectAssetsCacheEnabled && targetProjectPath && targetProjectPath !== 'web-demo' && finalPath && isProjectAssetResource(resource)) {
            let imported = importedByUrl.get(url);
            if (typeof imported === 'undefined') {
              imported = await importProjectAssetPath(finalPath, targetProjectPath);
              if (cancelled || !isProjectResourceOperationCurrent(lifecycle)) {
                return;
              }
              importedByUrl.set(url, imported);
            }
            if (imported?.storedPath && imported.storedPath !== url) {
              finalPath = imported.absolutePath;
              nextConfig = updateConfigValueByPath(nextConfig, resource.id, imported.storedPath);
              migrated = true;
            }
          }

          if (!cancelled && finalPath && isProjectResourceOperationCurrent(lifecycle)) {
            setCachedRemoteAssets((prev) => (prev[url] === finalPath ? prev : { ...prev, [url]: finalPath }));
          }
        } catch (error) {
          if (!cancelled && isProjectResourceOperationCurrent(lifecycle)) {
            console.warn('Failed to cache remote asset:', url, error);
          }
        }
      }

      if (!cancelled && migrated && isProjectResourceOperationCurrent(lifecycle)) {
        syncProjectResourceConfigState(nextConfig, { markDirty: true, trackHistory: true });
      }
    };

    void cacheAssets();

    return () => {
      cancelled = true;
    };
  }, [captureProjectResourceOperation, cachedRemoteAssetsRef, collectProjectResources, config, fontPresets, getCurrentConfigWithUi, importProjectAssetPath, isProjectResourceOperationCurrent, projectAssetsCacheEnabled, projectPath, projectPathRef, subtitles, syncProjectResourceConfigState, updateConfigValueByPath]);

  const desktopLocalAudioSource = useMemo(() => {
    if (!window.electron) {
      return '';
    }
    const rawPath = (config.audioPath || '').trim();
    if (!rawPath) {
      return '';
    }
    if (/^(https?:)?\/\//i.test(rawPath) || rawPath.startsWith('data:') || rawPath.startsWith('blob:')) {
      return '';
    }
    return rawPath;
  }, [config.audioPath, projectPath]);

  const showAudioLoading = (readingAudio || loadingWaveform) && !(toastMessage && (toastType === 'error' || toastType === 'warning'));
  const resolvedAudioPath = webAudioObjectUrl
    || desktopAudioObjectUrl
    || (desktopLocalAudioSource ? '' : (resolvePath(config.audioPath) || ''));
  const previewFontFaceCss = useMemo(() => buildFontFaceCss(
    Object.fromEntries(
      Object.entries(fontPresets || {}).map(([key, preset]) => [
        key,
        {
          ...preset,
          filePath: resolvePath(preset.filePath) || preset.filePath,
        },
      ])
    )
  ), [fontPresets, cachedRemoteAssets, projectPath]);
  const backgroundSlides = Array.isArray(config.background?.slides) ? config.background.slides : [];
  const hasAudioViz = backgroundSlides.some((slide: BackgroundSlideItem) => slide.type === 'audio-viz');
  // Keep the same source key when selected templates become project slides.
  const importingAudioViz = importProjectSettingsDialog?.templates.some(({ selected, slide }) => selected && slide.type === 'audio-viz');
  const [audioVizGrid, setAudioVizGrid] = useState<AudioVizGrid | null>(null);
  const [audioVizStatus, setAudioVizStatus] = useState<'idle' | 'analyzing' | 'ready' | 'unavailable'>('idle');
  const audioVizCacheRef = useRef<{ source: string; grid: AudioVizGrid } | null>(null);
  const audioVizSourceKey = hasAudioViz || importingAudioViz
    ? (desktopLocalAudioSource ? `desktop:${projectPath || ''}:${config.audioPath}` : resolvedAudioPath ? `browser:${resolvedAudioPath}` : '')
    : '';

  // Analyze once per audio source. The editor and the export read the same grid,
  // so the bars do not drift between preview and rendered video.
  useEffect(() => {
    if (!audioVizSourceKey) {
      setAudioVizGrid(null);
      setAudioVizStatus('idle');
      return;
    }

    // Desktop cache checks file mtime/size in the main process; browser object URLs
    // are immutable, so their grid can be reused here after removing/readding a layer.
    const cached = desktopLocalAudioSource ? null : audioVizCacheRef.current;
    if (cached?.source === audioVizSourceKey) {
      setAudioVizGrid(cached.grid);
      setAudioVizStatus('ready');
      return;
    }

    let cancelled = false;
    const controller = new AbortController();
    setAudioVizGrid(null);
    setAudioVizStatus('analyzing');
    const acceptGrid = (grid: AudioVizGrid) => {
      if (cancelled) return;
      if (!desktopLocalAudioSource) audioVizCacheRef.current = { source: audioVizSourceKey, grid };
      setAudioVizGrid(grid);
      setAudioVizStatus('ready');
    };

    const analyze = async () => {
      try {
        const electronBridge = window.electron;
        if (electronBridge?.generateAudioVizGrid && desktopLocalAudioSource && config.audioPath) {
          const buffer = await electronBridge.generateAudioVizGrid({ audioPath: config.audioPath, projectFilePath: projectPath || null });
          if (cancelled) return;
          const grid = buffer ? decodeAudioVizGrid(buffer) : null;
          if (!grid) throw new Error('Audio analysis returned no usable data.');
          acceptGrid(grid);
          return;
        }

        const response = await fetch(resolvedAudioPath, { signal: controller.signal });
        if (!response.ok) throw new Error(`Audio request failed with status ${response.status}.`);
        const encoded = await response.arrayBuffer();
        // Analyse at the same rate as the desktop/export path so both produce the same grid.
        const context = new AudioContext({ sampleRate: AUDIO_VIZ_SAMPLE_RATE });
        try {
          const decoded = await context.decodeAudioData(encoded);
          if (cancelled) return;
          const grid = await buildAudioVizGridAsync(
            Array.from({ length: decoded.numberOfChannels }, (_, index) => decoded.getChannelData(index)),
            decoded.sampleRate,
            { signal: controller.signal },
          );
          acceptGrid(grid);
        } finally {
          void context.close().catch(() => {});
        }
      } catch (error) {
        if (cancelled || (error instanceof DOMException && error.name === 'AbortError')) return;
        console.warn('Audio visualization analysis failed:', error);
        setAudioVizGrid(null);
        setAudioVizStatus('unavailable');
      }
    };

    void analyze();
    return () => {
      cancelled = true;
      controller.abort();
    };
  }, [audioVizSourceKey, config.audioPath, desktopLocalAudioSource, projectPath, resolvedAudioPath]);

  const audioVizNotice = hasAudioViz && audioVizSourceKey && (
    audioVizStatus === 'analyzing' ? t('project.audioVizAnalyzing')
      : audioVizStatus === 'unavailable' ? t('app.audioVizFailed') : null
  );

  const activeInsertImageSlide = backgroundSlides.find((slide: BackgroundSlideItem) => slide.id === activeInsertImageId) || null;
  const enterInsertImageEditMode = useCallback((id: string) => {
    setActiveInsertImageId(id);
    setIsInsertImageEditMode(true);
  }, []);
  const focusInsertImageSettings = useCallback(() => {
    setFocusInsertImageSettingsKey((prev) => prev + 1);
  }, []);
  const openInsertImageEditorAtStart = useCallback((id: string, options?: { ensureSettingsVisible?: boolean; ensureProjectTab?: boolean }) => {
    const targetSlide = backgroundSlides.find((slide: BackgroundSlideItem) => slide.id === id);
    if (targetSlide) {
      handleSeek(targetSlide.start ?? 0);
    }
    if (options?.ensureSettingsVisible) {
      setShowSettings(true);
    }
    if (options?.ensureProjectTab) {
      setActiveTab('assets');
    }
    window.requestAnimationFrame(() => {
      enterInsertImageEditMode(id);
      focusInsertImageSettings();
    });
  }, [backgroundSlides, enterInsertImageEditMode, focusInsertImageSettings, handleSeek]);

  useEffect(() => {
    if (!isInsertImageEditMode || !activeInsertImageSlide) {
      return;
    }

    const editModeTimeEpsilon = 1 / Math.max(1, config.fps || 60);
    if (currentTime < (activeInsertImageSlide.start - editModeTimeEpsilon) || currentTime > (activeInsertImageSlide.end + editModeTimeEpsilon)) {
      setIsInsertImageEditMode(false);
    }
  }, [activeInsertImageSlide, config.fps, currentTime, isInsertImageEditMode]);

  const activeInsertImageBounds = useMemo(() => {
    if (!activeInsertImageSlide) {
      return null;
    }
    const editBox = slideEditBoxes[activeInsertImageSlide.id];
    if (editBox) {
      return {
        left: editBox.centerX - editBox.width / 2,
        top: editBox.centerY - editBox.height / 2,
        width: editBox.width,
        height: editBox.height,
      };
    }
    return getPreviewSlideBounds(activeInsertImageSlide, canvasWidth, canvasHeight);
  }, [activeInsertImageSlide, canvasWidth, canvasHeight, slideEditBoxes]);
  const alignInsertImageSlide = useCallback((mode: InsertAssetAlignMode) => {
    if (!activeInsertImageSlide || !activeInsertImageBounds) {
      return;
    }

    const boundsCenterX = activeInsertImageBounds.left + activeInsertImageBounds.width / 2;
    const boundsCenterY = activeInsertImageBounds.top + activeInsertImageBounds.height / 2;
    let nextOffsetX = activeInsertImageSlide.offsetX ?? 0;
    let nextOffsetY = activeInsertImageSlide.offsetY ?? 0;

    switch (mode) {
      case 'center-horizontal':
        nextOffsetX = Math.round((activeInsertImageSlide.offsetX ?? 0) + canvasWidth / 2 - boundsCenterX);
        break;
      case 'center-vertical':
        nextOffsetY = Math.round((activeInsertImageSlide.offsetY ?? 0) + canvasHeight / 2 - boundsCenterY);
        break;
      case 'align-left':
        nextOffsetX = Math.round((activeInsertImageSlide.offsetX ?? 0) - activeInsertImageBounds.left);
        break;
      case 'align-right':
        nextOffsetX = Math.round((activeInsertImageSlide.offsetX ?? 0) + (canvasWidth - (activeInsertImageBounds.left + activeInsertImageBounds.width)));
        break;
      case 'align-top':
        nextOffsetY = Math.round((activeInsertImageSlide.offsetY ?? 0) - activeInsertImageBounds.top);
        break;
      case 'align-bottom':
        nextOffsetY = Math.round((activeInsertImageSlide.offsetY ?? 0) + (canvasHeight - (activeInsertImageBounds.top + activeInsertImageBounds.height)));
        break;
    }

    if (nextOffsetX === (activeInsertImageSlide.offsetX ?? 0) && nextOffsetY === (activeInsertImageSlide.offsetY ?? 0)) {
      return;
    }

    applyTrackedConfigUpdater((prev: any) => ({
      ...prev,
      background: {
        ...(prev?.background || DEFAULT_PROJECT_CONFIG.background),
        slides: (prev?.background?.slides || []).map((slide: BackgroundSlideItem) => slide.id === activeInsertImageSlide.id
          ? { ...slide, offsetX: nextOffsetX, offsetY: nextOffsetY }
          : slide),
      },
    }));
    setSlideEditBoxes((prev) => {
      const current = prev[activeInsertImageSlide.id];
      if (!current) {
        return prev;
      }
      return {
        ...prev,
        [activeInsertImageSlide.id]: {
          ...current,
          centerX: boundsCenterX + (nextOffsetX - (activeInsertImageSlide.offsetX ?? 0)),
          centerY: boundsCenterY + (nextOffsetY - (activeInsertImageSlide.offsetY ?? 0)),
        },
      };
    });
  }, [activeInsertImageBounds, activeInsertImageSlide, applyTrackedConfigUpdater, canvasHeight, canvasWidth]);
  const beginInsertImageDrag = useCallback((drag: NonNullable<typeof insertImageDragRef.current>, cursor: string) => {
    pushHistorySnapshot();
    insertImageDragRef.current = drag;
    document.body.style.userSelect = 'none';
    document.body.style.cursor = cursor;
  }, [pushHistorySnapshot]);
  const updateSlideEditBox = useCallback((slideId: string, box: { centerX: number; centerY: number; width: number; height: number }) => {
    if (!Number.isFinite(box.width) || !Number.isFinite(box.height) || box.width <= 1 || box.height <= 1) {
      return;
    }
    setSlideEditBoxes((prev) => {
      const current = prev[slideId];
      if (current && current.centerX === box.centerX && current.centerY === box.centerY && current.width === box.width && current.height === box.height) {
        return prev;
      }
      return { ...prev, [slideId]: box };
    });
  }, []);
  const updateSlideIntrinsicSize = useCallback((slideId: string, width: number, height: number) => {
    if (!Number.isFinite(width) || !Number.isFinite(height) || width <= 0 || height <= 0) {
      return;
    }
    setConfig((prev: any) => {
      const slides = Array.isArray(prev?.background?.slides) ? prev.background.slides : [];
      let changed = false;
      const nextSlides = slides.map((slide: any) => {
        if (slide.id !== slideId) return slide;
        if (slide.intrinsicWidth === width && slide.intrinsicHeight === height) return slide;
        changed = true;
        return { ...slide, intrinsicWidth: width, intrinsicHeight: height };
      });
      if (!changed) return prev;
      return {
        ...prev,
        background: {
          ...(prev?.background || DEFAULT_PROJECT_CONFIG.background),
          slides: nextSlides,
        }
      };
    });
  }, [setConfig]);
  useEffect(() => {
    if (!activeInsertImageSlide?.id) return;
    setSlideEditBoxes((prev) => {
      const current = prev[activeInsertImageSlide.id];
      if (!current) {
        return prev;
      }
      if (current.width > 1 && current.height > 1) {
        return prev;
      }
      const next = { ...prev };
      delete next[activeInsertImageSlide.id];
      return next;
    });
  }, [activeInsertImageSlide?.id, activeInsertImageSlide?.image]);

  const getBackgroundObjectPosition = (position?: string) => {
    switch (position) {
      case 'top': return 'center top';
      case 'bottom': return 'center bottom';
      case 'left': return 'left center';
      case 'right': return 'right center';
      case 'top-left': return 'left top';
      case 'top-right': return 'right top';
      case 'bottom-left': return 'left bottom';
      case 'bottom-right': return 'right bottom';
      default: return 'center center';
    }
  };

  const getBackgroundObjectFit = (fit?: string) => {
    if (fit === 'contain' || fit === 'fill') {
      return fit;
    }
    return 'cover';
  };

  const validateProjectConfig = (parsed: any) => {
    if (!parsed || typeof parsed !== 'object') {
      throw new Error(t('dialog.invalidConfigNotObject'));
    }
    
    const requiredKeys = ['fps', 'dimensions', 'audioPath', 'assPath', 'speakers'];
    for (const key of requiredKeys) {
      if (parsed[key] === undefined) {
        throw new Error(t('dialog.invalidConfigMissingField', { key }));
      }
    }
    
    if (typeof parsed.dimensions !== 'object' || !parsed.dimensions.width || !parsed.dimensions.height) {
      throw new Error(t('dialog.invalidConfigBadDimensions'));
    }

    if (typeof parsed.speakers !== 'object') {
      throw new Error(t('dialog.invalidConfigBadSpeakers'));
    }

    // 默认值合并（兼容旧版本或缺失非必填字段的配置）
    return sanitizeProjectConfig(parsed);
  };

  const speakersEqual = (left: any, right: any) => JSON.stringify(left || {}) === JSON.stringify(right || {});

  const getSpeakerDiffLabels = (existingSpeaker: any, importedSpeaker: any) => {
    const labels: string[] = [];
    if ((existingSpeaker?.name || '') !== (importedSpeaker?.name || '')) {
      labels.push(t('importSettings.field.name'));
    }
    if ((existingSpeaker?.avatar || '') !== (importedSpeaker?.avatar || '')) {
      labels.push(t('importSettings.field.avatar'));
    }
    if ((existingSpeaker?.showAvatar !== false) !== (importedSpeaker?.showAvatar !== false)) {
      labels.push(t('importSettings.field.showAvatar'));
    }
    if ((existingSpeaker?.side || 'left') !== (importedSpeaker?.side || 'left')) {
      labels.push(t('importSettings.field.side'));
    }
    if (JSON.stringify(existingSpeaker?.style || {}) !== JSON.stringify(importedSpeaker?.style || {})) {
      labels.push(t('importSettings.field.style'));
    }
    return labels;
  };

  const getUniqueSpeakerKey = (existingSpeakers: Record<string, any>, baseKey: string) => {
    if (!existingSpeakers[baseKey]) {
      return baseKey;
    }
    let counter = 1;
    let nextKey = `${baseKey}_${counter}`;
    while (existingSpeakers[nextKey]) {
      counter += 1;
      nextKey = `${baseKey}_${counter}`;
    }
    return nextKey;
  };

  const getUniqueSpeakerName = (existingSpeakers: Record<string, any>, baseName: string) => {
    const trimmedBaseName = (baseName || 'Speaker').trim() || 'Speaker';
    const existingNames = new Set(Object.values(existingSpeakers || {}).map((speaker: any) => String(speaker?.name || '').trim()).filter(Boolean));
    if (!existingNames.has(trimmedBaseName)) {
      return trimmedBaseName;
    }
    let counter = 1;
    let nextName = `${trimmedBaseName}(${counter})`;
    while (existingNames.has(nextName)) {
      counter += 1;
      nextName = `${trimmedBaseName}(${counter})`;
    }
    return nextName;
  };

  const applyImportedProjectSettings = useCallback((payload: ImportProjectSettingsDialogState) => {
    if (!isProjectLifecycleCurrent(payload.lifecycle) || getHistory().revision !== payload.revision) {
      setImportProjectSettingsDialog(null);
      return;
    }
    const copies = payload.templates
      .filter((item) => item.selected && !item.missingImage)
      .map(({ slide }) => ({ slide, id: `slide-${crypto.randomUUID()}` }));
    const mergeSpeakers = (currentSpeakers: Record<string, { name?: string }>) => {
      if (!payload.selection.speakers) return currentSpeakers;
      const nextSpeakers = { ...currentSpeakers };
      const handledSpeakerKeys = new Set<string>();

      payload.conflicts.forEach((conflict) => {
        handledSpeakerKeys.add(conflict.sourceKey);
        if (conflict.action === 'skip') {
          return;
        }
        if (conflict.action === 'overwrite') {
          nextSpeakers[conflict.targetKey] = JSON.parse(JSON.stringify(conflict.sourceSpeaker));
          return;
        }

        const nextKey = getUniqueSpeakerKey(nextSpeakers, conflict.sourceKey || conflict.targetKey || 'S');
        nextSpeakers[nextKey] = {
          ...JSON.parse(JSON.stringify(conflict.sourceSpeaker)),
          name: getUniqueSpeakerName(nextSpeakers, conflict.sourceSpeaker?.name || conflict.sourceKey || nextKey),
        };
      });

      Object.entries(payload.importedConfig?.speakers || {}).forEach(([sourceKey, speaker]: [string, any]) => {
        if (handledSpeakerKeys.has(sourceKey)) {
          return;
        }
        const existingByKey = nextSpeakers[sourceKey];
        const sameNameKey = Object.keys(nextSpeakers).find((key) => key !== sourceKey && String(nextSpeakers[key]?.name || '').trim() === String(speaker?.name || '').trim());
        if ((existingByKey && speakersEqual(existingByKey, speaker)) || (sameNameKey && speakersEqual(nextSpeakers[sameNameKey], speaker))) {
          return;
        }

        const nextKey = getUniqueSpeakerKey(nextSpeakers, sourceKey);
        nextSpeakers[nextKey] = {
          ...JSON.parse(JSON.stringify(speaker)),
          name: nextKey === sourceKey ? (speaker?.name || sourceKey) : getUniqueSpeakerName(nextSpeakers, speaker?.name || sourceKey),
        };
      });
      return nextSpeakers;
    };

    pushHistorySnapshot();
    setConfig((prev: any) => {
      const slides: BackgroundSlideItem[] = prev.background?.slides || [];
      let nextSlides = slides;
      if (copies.length) {
        const appended = copies.map(({ slide, id }) => ({ ...slide, id }));
        for (const key of ['backgroundOrder', 'overlayOrder'] as const) {
          const last = slides.reduce((max, slide, index) => Math.max(max, slide[key] ?? index), -1);
          const ordered = [...appended].sort((a, b) => (a[key] ?? 0) - (b[key] ?? 0));
          ordered.forEach((slide, index) => { slide[key] = last + index + 1; });
        }
        nextSlides = slides.concat(appended);
      }
      return {
        ...prev,
        fps: payload.selection.layout.fps ? (payload.importedConfig?.fps ?? prev?.fps) : prev?.fps,
        dimensions: payload.selection.layout.dimensions ? (payload.importedConfig?.dimensions ?? prev?.dimensions) : prev?.dimensions,
        chatLayout: payload.selection.layout.chatLayout ? (payload.importedConfig?.chatLayout ?? prev?.chatLayout) : prev?.chatLayout,
        background: copies.length || areAnyImportGroupOptionsEnabled(payload.selection.background)
          ? {
              ...(prev?.background || {}),
              ...(payload.selection.background.fit ? {
                fit: payload.importedConfig.background.fit,
                position: payload.importedConfig.background.position,
              } : {}),
              ...(payload.selection.background.blur ? {
                blur: payload.importedConfig.background.blur,
              } : {}),
              ...(payload.selection.background.brightness ? {
                brightness: payload.importedConfig.background.brightness,
              } : {}),
              ...(payload.selection.background.image ? {
                image: payload.importedConfig.background.image,
              } : {}),
              slides: nextSlides,
            }
          : prev?.background,
        speakers: mergeSpeakers(prev.speakers),
      };
    });
    setImportProjectSettingsDialog(null);
    markProjectDirty();
    showToast(t('app.projectSettingsImported'));
  }, [getHistory, isProjectLifecycleCurrent, markProjectDirty, pushHistorySnapshot, showToast, t]);

  const cancelImportProjectSettings = useCallback(() => {
    setImportProjectSettingsDialog(null);
  }, []);

  const beginImportProjectSettings = useCallback(async (sourcePath: string, parsed: any) => {
    const lifecycle = captureProjectLifecycle();
    const importRevision = getHistory().revision;
    const targetProjectPath = projectPathRef.current;
    const validatedConfig = validateProjectConfig(parsed);
    const marked: BackgroundSlideItem[] = validatedConfig.background.slides.filter((slide: BackgroundSlideItem) => slide.isTemplate);
    const resources = marked.flatMap((slide, index) => {
      if (slide.type !== 'image') return [];
      const value = resolveAssetPathAgainstProject(slide.image, sourcePath);
      return value && looksLikeLocalFsPath(value) ? [{ id: String(index), value }] : [];
    });
    const inspection = resources.length && window.electron
      ? await window.electron.inspectProjectResources({ projectFilePath: sourcePath, resources })
      : [];
    const inspected = new Map(inspection.map((item) => [Number(item.id), item]));
    const templates = marked.map((slide, index) => {
      const result = inspected.get(index);
      const image = result?.resolvedValue || slide.image?.trim() || '';
      return {
        slide: slide.type === 'image' ? { ...slide, image } : slide,
        missingImage: slide.type === 'image' && (!image || result?.state === 'missing'),
        selected: false,
      };
    });
    const resolveImportedSettingPath = async (value: string | undefined) => {
      const trimmed = String(value || '').trim();
      if (!trimmed) {
        return trimmed;
      }
      if (/^(https?:)?\/\//i.test(trimmed) || trimmed.startsWith('data:') || trimmed.startsWith('blob:') || trimmed.startsWith('file://')) {
        return trimmed;
      }
      if (/^www\./i.test(trimmed) || /^[a-zA-Z]:[\\/]/.test(trimmed) || trimmed.startsWith('\\\\') || (trimmed.startsWith('/') && !trimmed.startsWith('/projects/') && !trimmed.startsWith('/assets/'))) {
        return trimmed;
      }
      if (!window.electron || !targetProjectPath || targetProjectPath === 'web-demo') {
        return resolveAssetPathAgainstProject(trimmed, sourcePath) || trimmed;
      }
      try {
        const inspection = await window.electron.inspectProjectResources({
          projectFilePath: targetProjectPath,
          resources: [{ id: 'import-check', value: trimmed }],
        });
        const result = inspection?.[0];
        if (result?.suggestedValue && result.suggestedValue !== trimmed) {
          return result.suggestedValue;
        }
        if (result?.state === 'ok' || result?.state === 'updated-relative') {
          return trimmed;
        }
      } catch {
        // Fall back to absolute source path resolution below.
      }
      return resolveAssetPathAgainstProject(trimmed, sourcePath) || trimmed;
    };

    const importedConfig = {
      fps: validatedConfig.fps,
      dimensions: JSON.parse(JSON.stringify(validatedConfig.dimensions)),
      chatLayout: JSON.parse(JSON.stringify(validatedConfig.chatLayout)),
      background: validatedConfig.background
        ? {
            fit: validatedConfig.background.fit,
            position: validatedConfig.background.position,
            blur: validatedConfig.background.blur,
            brightness: validatedConfig.background.brightness,
            image: await resolveImportedSettingPath(validatedConfig.background.image),
            duration: validatedConfig.background.duration,
          }
        : undefined,
      speakers: Object.fromEntries(
        await Promise.all(
          Object.entries(validatedConfig.speakers || {}).map(async ([speakerKey, speaker]: [string, any]) => [
            speakerKey,
            {
              ...JSON.parse(JSON.stringify(speaker)),
              avatar: await resolveImportedSettingPath(speaker?.avatar),
            },
          ])
        )
      ),
    };

    if (!isProjectLifecycleCurrent(lifecycle) || getHistory().revision !== importRevision) {
      return;
    }

    const currentConfig = configRef.current;
    const conflicts: SpeakerImportConflict[] = [];
    Object.entries(importedConfig.speakers || {}).forEach(([sourceKey, importedSpeaker]: [string, any]) => {
      const existingByKey = currentConfig.speakers?.[sourceKey];
      const sameNameKey = Object.keys(currentConfig.speakers || {}).find((key) => key !== sourceKey && String(currentConfig.speakers[key]?.name || '').trim() === String(importedSpeaker?.name || '').trim());
      const conflictTargetKey = existingByKey ? sourceKey : (sameNameKey || null);
      if (!conflictTargetKey) {
        return;
      }
      const existingSpeaker = currentConfig.speakers?.[conflictTargetKey];
      if (speakersEqual(existingSpeaker, importedSpeaker)) {
        return;
      }
      conflicts.push({
        sourceKey,
        targetKey: conflictTargetKey,
        sourceSpeaker: importedSpeaker,
        existingSpeaker,
        action: 'overwrite',
        changedFields: getSpeakerDiffLabels(existingSpeaker, importedSpeaker),
      });
    });

    const hasLayoutChange = JSON.stringify(currentConfig.chatLayout || {}) !== JSON.stringify(importedConfig.chatLayout || {})
      || JSON.stringify(currentConfig.dimensions || {}) !== JSON.stringify(importedConfig.dimensions || {})
      || (currentConfig.fps ?? null) !== (importedConfig.fps ?? null)
      || JSON.stringify({
        fit: currentConfig.background?.fit,
        position: currentConfig.background?.position,
        blur: currentConfig.background?.blur,
        brightness: currentConfig.background?.brightness,
        image: currentConfig.background?.image,
        duration: currentConfig.background?.duration,
      }) !== JSON.stringify(importedConfig.background || {});
    const hasSpeakerChange = conflicts.length > 0
      || Object.entries(importedConfig.speakers || {}).some(([sourceKey, importedSpeaker]: [string, any]) => {
        const existingSpeaker = currentConfig.speakers?.[sourceKey];
        const sameNameKey = Object.keys(currentConfig.speakers || {}).find((key) => String(currentConfig.speakers[key]?.name || '').trim() === String(importedSpeaker?.name || '').trim());
        return !existingSpeaker && !sameNameKey;
      });

    if (!isProjectLifecycleCurrent(lifecycle) || getHistory().revision !== importRevision) {
      return;
    }
    if (!hasLayoutChange && !hasSpeakerChange && !templates.length) {
      showToast(t('app.projectSettingsNoChanges'));
      return;
    }

    setImportProjectSettingsDialog({
      sourcePath,
      lifecycle,
      revision: importRevision,
      importedConfig,
      conflicts,
      templates,
      selection: {
        speakers: true,
        layout: {
          dimensions: true,
          fps: true,
          chatLayout: true,
        },
        background: {
          image: true,
          fit: true,
          blur: true,
          brightness: true,
        },
      },
    });
  }, [captureProjectLifecycle, configRef, getHistory, isProjectLifecycleCurrent, looksLikeLocalFsPath, projectPathRef, showToast, t, validateProjectConfig]);

  const handleNewProjectNow = async (initialOverrides?: any) => {
    const lifecycle = captureProjectLifecycle();
    const projectRevision = getHistory().revision;
    const safeOverrides = sanitizeProjectOverrides(initialOverrides);
    if (!window.electron) {
      setWebAssContent(null);
      if (webAudioObjectUrl) {
        setWebAudioObjectUrl('');
      }
    }
    if (!window.electron) {
      // Web mode fallback
      setProjectPath('web-demo');
      const cleanConfig = { ...createBlankProjectConfig(t('app.newProject'), language), ...safeOverrides };
      clearHistory();
      clearProjectDirty();
      setConfig((prev: any) => ({
        ...cleanConfig,
        ui: prev?.ui || DEFAULT_UI_CONFIG
      }));
      setShowSettings(true);
      return;
    }
    
    try {
      const result = await window.electron.showSaveDialog({
        title: t('dialog.newProjectTitle'),
        defaultPath: t('dialog.defaultProjectFilename'),
        filters: [{ name: t('dialog.filterProject'), extensions: ['pomchat', 'json'] }]
      });
      
      if (!result.canceled && result.filePath && isProjectLifecycleCurrent(lifecycle) && getHistory().revision === projectRevision) {
        const newConfig = { ...createBlankProjectConfig(t('app.newProject'), language), ...safeOverrides };
        const written = await enqueueProjectFileOperation(() => {
          if (!isProjectLifecycleCurrent(lifecycle) || getHistory().revision !== projectRevision) {
            return false;
          }
          return window.electron!.writeFile(result.filePath!, JSON.stringify(newConfig, null, 2));
        });
        if (!written) {
          if (isProjectLifecycleCurrent(lifecycle) && getHistory().revision === projectRevision) {
            throw new Error('The new project file could not be written');
          }
          return;
        }
        if (!isProjectLifecycleCurrent(lifecycle) || getHistory().revision !== projectRevision) return;
        clearHistory();
        clearProjectDirty();
        setProjectPath(result.filePath);
        rememberRecentProject(result.filePath);
        if (!window.electron) {
          localStorage.setItem(STORAGE_KEY + '_recent_project', result.filePath);
        }
        setConfig((prev: any) => ({
          ...newConfig,
          ui: {
            ...(prev?.ui || DEFAULT_UI_CONFIG),
            recentProject: result.filePath
          }
        }));
        savedSpeakerNamesRef.current = getSpeakerNameSnapshot(newConfig.speakers);
        setShowSettings(true);
        showToast(t('welcome.new'));
      }
    } catch (e: any) {
      if (isProjectLifecycleCurrent(lifecycle) && getHistory().revision === projectRevision) {
        alert(`${t('dialog.errorCreateProjectFailed')}: ${e.message}`);
      }
    }
  };

  const handleCloseProjectNow = () => {
    const currentConfig = createHistorySnapshot().config;
    const currentProjectPath = projectPathRef.current;
    const currentUi = currentConfig.ui || DEFAULT_UI_CONFIG;
    const preservedRecentProjects = currentProjectPath
      ? [currentProjectPath, ...(currentUi.recentProjects || []).filter((item: string) => item !== currentProjectPath)].slice(0, 10)
      : currentUi.recentProjects;
    const preservedUi = {
      ...currentUi,
      ...(currentProjectPath
        ? {
            recentProject: currentProjectPath,
            recentProjects: preservedRecentProjects,
          }
        : {}),
    };
    const blankConfig = createBlankProjectConfig(t('app.newProject'), language);
    clearHistory();
    clearProjectDirty();
    setProjectResourceCheckDialog(null);
    setProjectPath(null);
    setShowSettings(false);
    if (!window.electron) {
      setWebAssContent(null);
      if (webAudioObjectUrl) {
        setWebAudioObjectUrl('');
      }
    }
    setConfig({
      ...blankConfig,
      ...(currentConfig.language ? { language: currentConfig.language } : {}),
      ui: preservedUi,
    });
    setSubtitles([]);
    // 关闭项目也要立即落盘本机 UI 配置，避免关闭流程中的旧防抖快照覆盖预设和最近项目。
    handleSaveConfig({ silent: true });
    document.title = 'PomChat Studio';
  };

  async function saveProjectInternal(options?: { silent?: boolean; source?: 'manual' | 'autosave' | 'guard' }) {
    if (options?.source !== 'autosave') flushSync(() => { if (document.activeElement instanceof HTMLInputElement) document.activeElement.blur(); });
    flushPendingDebouncedConfigCommit();
    const saveToken = getHistory().saveToken();
    const finalConfig = getProjectConfig();
    const targetProjectPath = projectPathRef.current;
    const targetSpeakerNames = savedSpeakerNamesRef.current;

    if (!window.electron || !targetProjectPath || targetProjectPath === 'web-demo') {
      localStorage.setItem(STORAGE_KEY, JSON.stringify({ ...createHistorySnapshot().config, ...finalConfig }));
      rememberRecentProject(finalConfig.projectTitle || 'web-demo');
      if (getHistory().isSaveCurrent(saveToken) && projectPathRef.current === targetProjectPath) clearProjectDirty();
      if (options?.source === 'autosave' && targetProjectPath && getHistory().isSaveCurrent(saveToken) && projectPathRef.current === targetProjectPath) {
        setShowAutoSavedTitle(true);
        if (autoSavedTitleTimeoutRef.current !== null) {
          window.clearTimeout(autoSavedTitleTimeoutRef.current);
        }
        autoSavedTitleTimeoutRef.current = window.setTimeout(() => {
          autoSavedTitleTimeoutRef.current = null;
          setShowAutoSavedTitle(false);
        }, 2000);
      }
      if (!options?.silent) {
        showToast(t('app.projectSaved'), 'success');
      }
      return true;
    }

    try {
      const saved = await enqueueProjectFileOperation(async () => {
        if (!getHistory().isSaveCurrent(saveToken) || projectPathRef.current !== targetProjectPath) {
          return false;
        }
        await backupAssIfSpeakerNamesChanged(finalConfig, targetProjectPath, targetSpeakerNames);
        if (!getHistory().isSaveCurrent(saveToken) || projectPathRef.current !== targetProjectPath) {
          return false;
        }
        const written = await window.electron!.writeFile(targetProjectPath, JSON.stringify(finalConfig, null, 2));
        if (!written) {
          throw new Error('The project file could not be written');
        }
        if (!getHistory().isSaveCurrent(saveToken)) {
          if (getHistory().epoch === saveToken.epoch && projectPathRef.current === targetProjectPath) {
            const restored = await window.electron!.writeFile(targetProjectPath, JSON.stringify(getProjectConfig(), null, 2));
            if (!restored) {
              console.error('Failed to restore project file after a stale save: write was rejected');
            }
          }
          return false;
        }
        return true;
      });
      if (!saved) {
        return false;
      }
      const saveIsCurrent = getHistory().isSaveCurrent(saveToken) && projectPathRef.current === targetProjectPath;
      if (!saveIsCurrent) {
        return false;
      }
      savedSpeakerNamesRef.current = getSpeakerNameSnapshot(finalConfig.speakers);
      clearProjectDirty();
      if (options?.source === 'autosave' && saveIsCurrent) {
        setShowAutoSavedTitle(true);
        if (autoSavedTitleTimeoutRef.current !== null) {
          window.clearTimeout(autoSavedTitleTimeoutRef.current);
        }
        autoSavedTitleTimeoutRef.current = window.setTimeout(() => {
          autoSavedTitleTimeoutRef.current = null;
          setShowAutoSavedTitle(false);
        }, 2000);
      }
      if (!options?.silent) {
        showToast(t('app.projectSaved'), 'success');
      }
      return true;
    } catch (e: any) {
      if (getHistory().isSaveCurrent(saveToken) && projectPathRef.current === targetProjectPath) {
        alert(`${t('dialog.errorSaveFailed')}: ${e.message}`);
      }
      return false;
    }
  }

  const runWithUnsavedProjectGuard = useCallback(async (action: () => void | Promise<void>) => {
    flushPendingDebouncedConfigCommit();

    if (!isProjectDirtyRef.current) {
      await action();
      return;
    }

    if (autoSaveProjectRef.current) {
      const saved = await saveProjectInternal({ silent: true, source: 'guard' });
      if (!saved || isProjectDirtyRef.current) {
        return;
      }
      await action();
      return;
    }

    pendingUnsavedProjectActionRef.current = action;
    setUnsavedProjectDialog({
      title: t('app.unsavedProjectTitle'),
      description: t('app.unsavedProjectDescription'),
    });
  }, [autoSaveProjectRef, flushPendingDebouncedConfigCommit, t]);

  const handleNewProject = useCallback((initialOverrides?: any) => {
    runWithUnsavedProjectGuard(() => handleNewProjectNow(initialOverrides));
  }, [runWithUnsavedProjectGuard]);

  const handleCloseProject = useCallback(() => {
    runWithUnsavedProjectGuard(() => handleCloseProjectNow());
  }, [runWithUnsavedProjectGuard]);

  const handleSetAudio = async () => {
    const lifecycle = captureProjectLifecycle();
    if (!window.electron) {
      webAudioInputRef.current?.click();
      return;
    }
    try {
      const res = await window.electron.showOpenDialog({
        title: t('dialog.selectAudioTitle'),
        filters: [{ name: t('dialog.filterAudio'), extensions: [...AUDIO_IMPORT_EXTENSIONS] }],
        properties: ['openFile']
      });
      if (!res.canceled && res.filePaths.length > 0 && isProjectLifecycleCurrent(lifecycle)) {
        applyTrackedConfigUpdater((prev: any) => ({ ...prev, audioPath: res.filePaths[0] }));
        showToast(t('app.audioUpdated'));
      }
    } catch (e: any) {
      if (isProjectLifecycleCurrent(lifecycle)) {
        alert(`${t('dialog.errorSelectAudioFailed')}: ${e.message}`);
      }
    }
  };

  const handleSetSubtitle = async () => {
    const lifecycle = captureProjectLifecycle();
    const importRevision = getHistory().revision;
    if (!window.electron) {
      webSubtitleInputRef.current?.click();
      return;
    }
    try {
      const res = await window.electron.showOpenDialog({
        title: t('dialog.selectSubtitleTitle'),
        filters: [{ name: t('dialog.filterSubtitle'), extensions: ['ass', 'srt', 'lrc'] }],
        properties: ['openFile']
      });
      if (!res.canceled && res.filePaths.length > 0 && isProjectLifecycleCurrent(lifecycle) && getHistory().revision === importRevision) {
        const selectedPath = res.filePaths[0];
        const content = await window.electron.readFile(selectedPath);
        if (!isProjectLifecycleCurrent(lifecycle) || getHistory().revision !== importRevision) return;
        const lower = selectedPath.toLowerCase();
        if (lower.endsWith('.ass')) {
          setImportAssData({ path: selectedPath, content, lifecycle, revision: importRevision });
        } else {
          const rows = lower.endsWith('.srt') ? parseSrtSubtitles(content) : parseLrcSubtitles(content);
          const projectContent = buildPlainSubtitleProjectContent(rows, configRef.current.speakers);
          applyTrackedConfigUpdater((prev: any) => ({
            ...prev,
            assPath: '',
            subtitleFormat: lower.endsWith('.srt') ? 'srt' : 'lrc',
            content: projectContent
          }));
          setWebAssContent(null);
          showToast(t('app.subtitleImported'));
        }
      }
    } catch (e: any) {
      if (isProjectLifecycleCurrent(lifecycle)) {
        alert(`${t('dialog.errorSelectSubtitleFailed')}: ${e.message}`);
      }
    }
  };

  const handleIncrementalImportSubtitle = async () => {
    const lifecycle = captureProjectLifecycle();
    const importRevision = getHistory().revision;
    if (!window.electron) {
      alert('Incremental import is only available in the desktop app.');
      return;
    }
    try {
      const res = await window.electron.showOpenDialog({
        title: t('dialog.selectSubtitleTitle'),
        filters: [{ name: t('dialog.filterSubtitle'), extensions: ['ass', 'srt', 'lrc'] }],
        properties: ['openFile']
      });
      if (!res.canceled && res.filePaths.length > 0 && isProjectLifecycleCurrent(lifecycle) && getHistory().revision === importRevision) {
        const selectedPath = res.filePaths[0];
        const fileContent = await window.electron.readFile(selectedPath);
        if (!isProjectLifecycleCurrent(lifecycle) || getHistory().revision !== importRevision) return;
        const lower = selectedPath.toLowerCase();
        if (lower.endsWith('.ass')) {
          setImportAssData({ path: selectedPath, content: fileContent, lifecycle, revision: importRevision });
          setImportAssDataIncremental(true);
        } else {
          const rows = lower.endsWith('.srt') ? parseSrtSubtitles(fileContent) : parseLrcSubtitles(fileContent);
          const sortResult = await window.electron.showMessageBox({
            type: 'question',
            title: t('dialog.incrementalImportSortTitle'),
            message: t('dialog.incrementalImportSortDesc'),
            buttons: [t('common.yes'), t('common.no')],
            defaultId: 0,
          });
          if (!isProjectLifecycleCurrent(lifecycle) || getHistory().revision !== importRevision) return;

          const newContent = buildPlainSubtitleProjectContent(rows, configRef.current.speakers);
          const existingContent = getProjectConfig().content;
          const mergedContent = [...existingContent, ...newContent];
          const nextContent = sortResult.response === 0
            ? mergedContent.sort((a, b) => Number(a.start || 0) - Number(b.start || 0) || Number(a.end || 0) - Number(b.end || 0))
            : mergedContent;
          applyTrackedConfigUpdater((prev: any) => ({
            ...prev,
            assPath: '',
            subtitleFormat: lower.endsWith('.srt') ? 'srt' : 'lrc',
            content: nextContent
          }));
          setWebAssContent(null);
          showToast(t('app.subtitleIncrementalImported', { count: String(newContent.length) }));
        }
      }
    } catch (e: any) {
      if (isProjectLifecycleCurrent(lifecycle)) {
        alert(`${t('dialog.errorSelectSubtitleFailed')}: ${e.message}`);
      }
    }
  };

  const handleClearAudio = useCallback(() => {


    setIsPlaying(false);
    setCurrentTime(0);
    setDuration(0);
    if (audioRef.current) {
      audioRef.current.pause();
      audioRef.current.currentTime = 0;
      audioRef.current.removeAttribute('src');
      audioRef.current.load();
    }

    pushHistorySnapshot();
    setWebAudioObjectUrl('');
    clearDesktopAudioSource();
    setConfig((prev: any) => ({ ...prev, audioPath: '' }));
    markProjectDirty();

    showToast(t('app.audioCleared'));
  }, [clearDesktopAudioSource, markProjectDirty, pushHistorySnapshot, showToast, t]);

  const handleClearSubtitle = useCallback(() => {
    pushHistorySnapshot();
    setWebAssContent(null);
    setConfig((prev: any) => ({
      ...prev,
      assPath: '',
      content: []
    }));
    setSubtitles([]);
    markProjectDirty();
    showToast(t('app.subtitleCleared'));
  }, [markProjectDirty, pushHistorySnapshot, showToast, t]);

  const importFileByPath = useCallback(async (filePath: string) => {
    let lifecycle = captureProjectLifecycle();
    let importRevision = getHistory().revision;
    let hasCurrentProject = projectPathRef.current !== null;
    if (!window.electron || !filePath) return;

    const normalizedPath = filePath.toLowerCase();
    const isJson = normalizedPath.endsWith('.json') || normalizedPath.endsWith('.pomchat');
    const isAss = normalizedPath.endsWith('.ass');
    const isSrt = normalizedPath.endsWith('.srt');
    const isLrc = normalizedPath.endsWith('.lrc');
    const isVideo = /\.(mp4|webm|mov|mkv)$/i.test(normalizedPath);
    const isImage = /\.(png|jpg|jpeg|webp|gif)$/i.test(normalizedPath);
    const isAudio = hasAudioExtension(normalizedPath);

    if (isJson) {
      await runWithUnsavedProjectGuard(async () => {
        // The guard may defer this callback until the user saves or discards
        // the current project, so capture identity at execution time.
        const importLifecycle = captureProjectLifecycle();
        const importRevisionAtStart = getHistory().revision;
        if (!isProjectLifecycleCurrent(importLifecycle) || getHistory().revision !== importRevisionAtStart) return;
        const loadEpoch = getHistory().epoch;
        await loadProjectFromPath(filePath);
        if (getHistory().epoch !== loadEpoch && projectPathRef.current === filePath) {
          showToast(t('app.projectImported'));
        }
      });
      return;
    }

    if (!isProjectLifecycleCurrent(lifecycle)) return;
    projectResourceCheckRevisionRef.current += 1;
    setProjectResourceCheckDialog(null);

    if (!isAss && !isSrt && !isLrc && !isAudio && !isImage && !isVideo) {
      showToast(t('app.dropUnsupported'));
      return;
    }

    if (!hasCurrentProject) {
      // 位于欢迎页时，先询问新建项目，然后注入对应的路径
      const overrides: any = {};
      
      const result = await window.electron.showSaveDialog({
        title: t('dialog.newProjectTitle'),
        defaultPath: t('dialog.defaultProjectFilename'),
        filters: [{ name: t('dialog.filterProject'), extensions: ['pomchat', 'json'] }]
      });
      
      if (result.canceled || !result.filePath || !isProjectLifecycleCurrent(lifecycle) || getHistory().revision !== importRevision) return;

      if (isAudio || isVideo) overrides.audioPath = filePath;
      if (isImage) overrides.background = { ...(DEFAULT_PROJECT_CONFIG.background || {}), image: filePath };
      if (isAss) overrides.assPath = filePath;
      
      const newConfig = { ...createBlankProjectConfig(t('app.newProject'), language), ...overrides };
      const written = await enqueueProjectFileOperation(() => {
        if (!isProjectLifecycleCurrent(lifecycle) || getHistory().revision !== importRevision) {
          return false;
        }
        return window.electron!.writeFile(result.filePath!, JSON.stringify(newConfig, null, 2));
      });
      if (!written) return;
      if (!isProjectLifecycleCurrent(lifecycle) || getHistory().revision !== importRevision) return;
      clearHistory();
      setProjectPath(result.filePath);
      hasCurrentProject = true;
      lifecycle = captureProjectLifecycle();
      importRevision = getHistory().revision;
      rememberRecentProject(result.filePath);
      localStorage.setItem('pomchat_recent_project', result.filePath);
      setConfig((prev: any) => ({
        ...newConfig,
        ui: {
          ...(prev?.ui || DEFAULT_UI_CONFIG),
          recentProject: result.filePath
        }
      }));
      savedSpeakerNamesRef.current = Object.fromEntries(Object.entries(newConfig.speakers || {}).map(([key, speaker]: [string, any]) => [key, speaker?.name || '']));
      setShowSettings(true);
      showToast(t('welcome.new'));

      if (isAss || isSrt || isLrc) {
        const content = await window.electron.readFile(filePath);
        if (!isProjectLifecycleCurrent(lifecycle) || getHistory().revision !== importRevision) return;
        if (isAss) {
          setImportAssData({ path: filePath, content, lifecycle, revision: importRevision });
        } else {
          const rows = isSrt ? parseSrtSubtitles(content) : parseLrcSubtitles(content);
          const projectContent = buildPlainSubtitleProjectContent(rows, configRef.current.speakers);
          applyTrackedConfigUpdater((prev: any) => ({
            ...prev,
            subtitleFormat: isSrt ? 'srt' : 'lrc',
            assPath: '',
            content: projectContent,
          }));
          setWebAssContent(null);
          showToast(t('app.subtitleImported'));
        }
      }

      if (isImage) {
        applyTrackedConfigUpdater((prev: any) => ({
          ...prev,
          background: {
            ...(prev?.background || DEFAULT_PROJECT_CONFIG.background),
            image: filePath,
            duration: isVideo ? prev?.background?.duration : undefined,
          },
        }));
        showToast(t('app.imageImported'));
      }

      if (isVideo) {
        setConfig((prev: any) => ({ ...prev, audioPath: filePath }));
        showToast(t('app.startupVideoImportedAsAudio'));
      }
      return;
    }

    if (isAss) {
      const content = await window.electron.readFile(filePath);
      if (!isProjectLifecycleCurrent(lifecycle) || getHistory().revision !== importRevision) return;
      setImportAssData({ path: filePath, content, lifecycle, revision: importRevision });
      showToast(t('app.assImported'));
      return;
    }

    if (isSrt || isLrc) {
      const content = await window.electron.readFile(filePath);
      if (!isProjectLifecycleCurrent(lifecycle) || getHistory().revision !== importRevision) return;
      const rows = isSrt ? parseSrtSubtitles(content) : parseLrcSubtitles(content);
      const projectContent = buildPlainSubtitleProjectContent(rows, configRef.current.speakers);
      applyTrackedConfigUpdater((prev: any) => ({
        ...prev,
        subtitleFormat: isSrt ? 'srt' : 'lrc',
        assPath: '',
        content: projectContent
      }));
      setWebAssContent(null);
      markProjectDirty();
      showToast(t('app.subtitleImported'));
      return;
    }

    if (isAudio) {
      applyTrackedConfigUpdater((prev: any) => ({ ...prev, audioPath: filePath }));
      showToast(t('app.audioImported'));
      return;
    }

    if (isImage || isVideo) {
      applyTrackedConfigUpdater((prev: any) => ({
        ...prev,
        background: {
          ...(prev?.background || DEFAULT_PROJECT_CONFIG.background),
          image: filePath,
          duration: isVideo ? prev?.background?.duration : undefined
        }
      }));
      showToast(t('app.imageImported'));

      if (isVideo) {
        const mediaImportRevision = getHistory().revision;
        const mediaInfo = await detectVideoMediaInfo(toFsServePath(filePath));
        if (!isProjectLifecycleCurrent(lifecycle) || getHistory().revision !== mediaImportRevision) return;
        applyTrackedConfigUpdater((prev: any) => ({
          ...prev,
          background: {
            ...(prev?.background || DEFAULT_PROJECT_CONFIG.background),
            image: filePath,
            duration: mediaInfo.duration !== null && mediaInfo.duration !== undefined ? Number(mediaInfo.duration.toFixed(2)) : prev?.background?.duration
          }
        }));

        const shouldUseVideoAudio = window.confirm(t('app.videoAudioPrompt'));
        if (shouldUseVideoAudio && isProjectLifecycleCurrent(lifecycle)) {
          applyTrackedConfigUpdater((prev: any) => ({ ...prev, audioPath: filePath }));
          showToast(t('app.audioImported'));
        }
      }
      return;
    }
  }, [applyTrackedConfigUpdater, captureProjectLifecycle, clearHistory, config.speakers, detectVideoMediaInfo, getHistory, isProjectLifecycleCurrent, presets, projectPathRef, showToast, t]);


  const handleSelectImage = useCallback(async (): Promise<string | null> => {
    const lifecycle = captureProjectLifecycle();
    if (!window.electron) {
      alert(t('dialog.webImageInputOnly'));
      return null;
    }
    try {
      const res = await window.electron.showOpenDialog({
        title: t('dialog.selectImageTitle'),
        filters: [{ name: t('dialog.filterMedia'), extensions: ['png', 'jpg', 'jpeg', 'webp', 'gif', 'mp4', 'webm', 'mov', 'mkv'] }],
        properties: ['openFile']
      });
      if (!res.canceled && res.filePaths.length > 0 && isProjectLifecycleCurrent(lifecycle)) {
        const filePath = res.filePaths[0];
        
        if (/\.(mp4|webm|mov|mkv)$/i.test(filePath)) {
          const shouldUseVideoAudio = window.confirm(t('app.videoAudioPrompt'));
          if (shouldUseVideoAudio && isProjectLifecycleCurrent(lifecycle)) {
            applyTrackedConfigUpdater((prev: any) => ({ ...prev, audioPath: filePath }));
            showToast(t('app.audioImported'));
          }
        }
        
        if (!isProjectLifecycleCurrent(lifecycle)) {
          return null;
        }
        return filePath;
      }
    } catch (e: any) {
      if (isProjectLifecycleCurrent(lifecycle)) {
        alert(`${t('dialog.errorSelectImageFailed')}: ${e.message}`);
      }
    }
    return null;
  }, [applyTrackedConfigUpdater, captureProjectLifecycle, isProjectLifecycleCurrent, showToast, t]);

  const handleSaveStyleManager = useCallback((nextSpeakers: Record<string, any>, nextPresets?: Record<string, any>, nextAnnotations?: Record<string, any>, reassignments: Record<string, string> = {}) => {
    if (!Object.entries(nextSpeakers).some(([id, speaker]) => id !== 'ANNOTATION' && speaker.type !== 'annotation')) throw new Error(t('speakers.keepOne'));
    const nextSubtitles = subtitlesRef.current.map(sub => {
      const target = reassignments[sub.speakerId] || sub.speakerId;
      if (!nextSpeakers[target]) throw new Error(t('speakers.reassign'));
      return target === sub.speakerId ? sub : { ...sub, speakerId: target, actor: nextSpeakers[target].name || '', style: nextSpeakers[target].name || 'Default' };
    });
    pushHistorySnapshot();
    setConfig({ ...configRef.current, speakers: nextSpeakers, ui: { ...configRef.current.ui,
      ...(nextPresets !== undefined ? { presets: nextPresets } : {}),
      ...(nextAnnotations !== undefined ? { annotationPresets: nextAnnotations } : {}),
    } });
    if (nextPresets !== undefined) setPresets(nextPresets);
    if (nextAnnotations !== undefined) setAnnotationPresets(nextAnnotations);
    setSubtitles(nextSubtitles);
    markProjectDirty();
    showToast(t('speakers.presetSaved', { name: '' }), 'success');
  }, [pushHistorySnapshot, showToast, t, subtitlesRef, setSubtitles, markProjectDirty]);

  const handleCloseStyleManager = useCallback(() => {
    setShowStyleManager(false);
    setStyleManagerPresetTarget(null);
  }, []);

  const loadProjectFromPath = async (filePath: string) => {
    const lifecycle = captureProjectLifecycle();
    const loadRevision = getHistory().revision;
    const requestId = ++projectLoadRequestRef.current;
    const isCurrentLoad = () => requestId === projectLoadRequestRef.current
      && isProjectLifecycleCurrent(lifecycle)
      && getHistory().revision === loadRevision;
    try {
      projectResourceCheckRevisionRef.current += 1;
      setProjectResourceCheckDialog(null);
      await waitForProjectFileOperations();
      if (!isCurrentLoad()) return;
      const content = await window.electron.readFile(filePath);
      if (!isCurrentLoad()) return;
      const parsed = JSON.parse(content);
      const validatedConfig = validateProjectConfig(parsed);
      const normalizedConfig = validatedConfig.subtitleFormat
        ? validatedConfig
        : { ...validatedConfig, subtitleFormat: validatedConfig.assPath ? 'ass' : (validatedConfig.content?.length ? 'srt' : 'ass') };
      if (window.electron) {
        const resources = collectProjectResources(normalizedConfig);
        const inspection = await window.electron.inspectProjectResources({ projectFilePath: filePath, resources: resources.map(({ id, value }) => ({ id, value })) });
        if (!isCurrentLoad()) return;
        let checkedConfig = normalizedConfig;
        const updated: UpdatedProjectResource[] = [];
        const missing: MissingProjectResource[] = [];

        inspection.forEach((result) => {
          const resource = resources.find((entry) => entry.id === result.id);
          if (!resource) return;
          if (result.suggestedValue && result.suggestedValue !== resource.value) {
            checkedConfig = updateConfigValueByPath(checkedConfig, resource.id, result.suggestedValue);
            updated.push({ ...resource, nextValue: result.suggestedValue });
            return;
          }
          if (result.state === 'missing') {
            missing.push({ ...resource, replacement: '', resolvedValue: result.resolvedValue });
          }
        });

        const skippedFontPresetIds = new Set(
          missing
            .map((item) => item.id.match(/^ui\.fontPresets\.([^.]+)\.filePath$/)?.[1] || '')
            .filter(Boolean)
        );
        const reconciled = reconcileProjectFontPresets(checkedConfig, { skipFontPresetIds: skippedFontPresetIds });
        checkedConfig = reconciled.nextConfig;
        if (!isCurrentLoad()) return;

        if (updated.length > 0 || missing.length > 0) {
          projectResourceCheckRevisionRef.current += 1;
          setProjectResourceCheckDialog({
            filePath,
            originalContent: content,
            config: checkedConfig,
            updated,
            missing,
            loadToken: {
              ...lifecycle,
              revision: loadRevision,
              projectLoadRequestId: projectLoadRequestRef.current,
            },
          });
          showToast(t('projectResourceCheck.requiresAttention'));
          return;
        }

        setFontPresets((prev) => (JSON.stringify(prev || {}) === JSON.stringify(reconciled.nextGlobalFontPresets || {}) ? prev : reconciled.nextGlobalFontPresets));
        finalizeLoadedProject(filePath, checkedConfig);
        return;
      }

      finalizeLoadedProject(filePath, normalizedConfig);
    } catch (e: any) {
      if (!isCurrentLoad()) return;
      alert(`${t('dialog.errorLoadFailed')}: ${e.message}`);
      if (filePath === recentProject) {
        setRecentProject(null);
        if (!window.electron) {
          localStorage.removeItem(STORAGE_KEY + '_recent_project');
        }
      }
    }
  };

  useEffect(() => {
    if (!electronConfigReady || !externalProjectPaths.length || openingExternalProject
      || externalProjectBusyRef.current || resolvingUnsavedProject || unsavedProjectDialog || projectResourceCheckDialog) return;

    const filePath = externalProjectPaths[0];
    externalProjectBusyRef.current = true;
    setOpeningExternalProject(true);
    setExternalProjectPaths((paths) => paths.slice(1));
    void runWithUnsavedProjectGuard(() => loadProjectFromPath(filePath))
      .catch((error) => {
        console.error('Failed to open associated project:', error);
        showToast(t('dialog.errorLoadFailed'), 'error');
      })
      .finally(() => {
        externalProjectBusyRef.current = false;
        setOpeningExternalProject(false);
      });
  }, [electronConfigReady, externalProjectPaths, openingExternalProject, resolvingUnsavedProject, unsavedProjectDialog,
    projectResourceCheckDialog, runWithUnsavedProjectGuard, loadProjectFromPath, showToast, t]);

  const handleOpenProjectNow = async () => {
    const lifecycle = captureProjectLifecycle();
    const projectRevision = getHistory().revision;
    if (!window.electron) {
      webProjectInputRef.current?.click();
      return;
    }

    try {
      const result = await window.electron.showOpenDialog({
        title: t('dialog.openProjectTitle'),
        filters: [{ name: t('dialog.filterProject'), extensions: ['pomchat', 'json'] }],
        properties: ['openFile']
      });

      if (!result.canceled && result.filePaths.length > 0 && isProjectLifecycleCurrent(lifecycle) && getHistory().revision === projectRevision) {
        await loadProjectFromPath(result.filePaths[0]);
      }
    } catch (e: any) {
      if (isProjectLifecycleCurrent(lifecycle) && getHistory().revision === projectRevision) {
        alert(`${t('dialog.errorSelectFileFailed')}: ${e.message}`);
      }
    }
  };

  const handleOpenProject = useCallback(() => {
    runWithUnsavedProjectGuard(() => handleOpenProjectNow());
  }, [runWithUnsavedProjectGuard]);

  const handleOpenRecentProject = useCallback((path: string) => {
    runWithUnsavedProjectGuard(() => {
      if (window.electron) {
        if (path) {
          return loadProjectFromPath(path);
        }
        return;
      }
      loadWebSavedProject();
    });
  }, [loadProjectFromPath, loadWebSavedProject, runWithUnsavedProjectGuard]);

  const handleProjectResourceReplacementChange = useCallback((resourceId: string, replacement: string) => {
    projectResourceCheckRevisionRef.current += 1;
    setProjectResourceCheckDialog((prev) => prev ? {
      ...prev,
      missing: prev.missing.map((item) => item.id === resourceId ? { ...item, replacement } : item)
    } : prev);
  }, []);

  const cancelProjectResourceCheck = useCallback(() => {
    projectResourceCheckRevisionRef.current += 1;
    setProjectResourceCheckDialog(null);
  }, []);

  const handleApplyProjectResourceCheck = useCallback(async () => {
    const dialog = projectResourceCheckDialog;
    const loadToken = dialog?.loadToken;
    const checkRevision = projectResourceCheckRevisionRef.current;
    if (!dialog || !loadToken || !isProjectResourceOperationCurrent(loadToken)) {
      if (dialog && loadToken && isProjectLifecycleCurrent(loadToken)) {
        projectResourceCheckRevisionRef.current += 1;
        setProjectResourceCheckDialog(null);
      }
      return;
    }
    const isCurrentCheck = () => projectResourceCheckRevisionRef.current === checkRevision
      && isProjectResourceOperationCurrent(loadToken);
    let writeAttempted = false;
    let restoredInsideQueue = false;
    const writeRestoredProjectFile = async () => {
      if (!window.electron) {
        return true;
      }
      const restoreContent = isProjectLifecycleCurrent(loadToken) && projectPathRef.current === dialog.filePath
        ? JSON.stringify(getProjectConfig(), null, 2)
        : dialog.originalContent;
      const restored = await window.electron.writeFile(dialog.filePath, restoreContent);
      if (!restored) {
        console.error('Failed to restore project file after stale resource check: write was rejected');
      }
      return restored;
    };
    const restoreProjectFileAfterStaleWrite = async () => {
      if (!window.electron) {
        return;
      }
      try {
        await enqueueProjectFileOperation(writeRestoredProjectFile);
      } catch (error) {
        console.error('Failed to restore project file after stale resource check:', error);
      }
    };

    let nextConfig = dialog.config;
    const unresolvedFontPresetIds = new Set<string>();
    for (const item of dialog.missing) {
      const replacement = item.replacement.trim();
      if (!replacement) {
        const presetId = item.id.match(/^ui\.fontPresets\.([^.]+)\.filePath$/)?.[1] || '';
        if (presetId) {
          unresolvedFontPresetIds.add(presetId);
        }
        continue;
      }
      nextConfig = updateConfigValueByPath(nextConfig, item.id, replacement);
    }

    const reconciled = reconcileProjectFontPresets(nextConfig, { missingFontPresetIds: unresolvedFontPresetIds });
    nextConfig = reconciled.nextConfig;
    if (!isCurrentCheck()) {
      return;
    }

    const portableConfig = Object.fromEntries(Object.entries(nextConfig).filter(([key]) => key !== 'ui'));
    try {
      const applied = await enqueueProjectFileOperation(async () => {
        if (!isCurrentCheck()) {
          return false;
        }
        if (window.electron) {
          writeAttempted = true;
          try {
            const written = await window.electron.writeFile(dialog.filePath, JSON.stringify(portableConfig, null, 2));
            if (!written) {
              throw new Error('The project file could not be written');
            }
          } catch (error) {
            // writeFile is not guaranteed to be atomic. Repair a partial write
            // before releasing the queue, even when the operation itself failed.
            try {
              restoredInsideQueue = await writeRestoredProjectFile();
            } catch (restoreError) {
              console.error('Failed to restore project file after resource-check write failure:', restoreError);
            }
            throw error;
          }
        }
        if (!isCurrentCheck()) {
          if (writeAttempted) {
            restoredInsideQueue = await writeRestoredProjectFile();
          }
          return false;
        }
        setFontPresets((prev) => (JSON.stringify(prev || {}) === JSON.stringify(reconciled.nextGlobalFontPresets || {}) ? prev : reconciled.nextGlobalFontPresets));
        projectResourceCheckRevisionRef.current += 1;
        setProjectResourceCheckDialog(null);
        finalizeLoadedProject(dialog.filePath, nextConfig);
        return true;
      });
      if (!applied && !isCurrentCheck() && writeAttempted && !restoredInsideQueue) {
        await restoreProjectFileAfterStaleWrite();
      }
    } catch (error: any) {
      if (isCurrentCheck()) {
        alert(`${t('dialog.errorSaveFailed')}: ${error.message}`);
      }
      if (writeAttempted && !restoredInsideQueue) {
        await restoreProjectFileAfterStaleWrite();
      }
    }
  }, [enqueueProjectFileOperation, finalizeLoadedProject, getProjectConfig, isProjectLifecycleCurrent, isProjectResourceOperationCurrent, projectPathRef, projectResourceCheckDialog, reconcileProjectFontPresets, t, updateConfigValueByPath]);

  const handleBrowseProjectResourceReplacement = useCallback(async (resourceId: string) => {
    if (!window.electron) {
      return;
    }
    const lifecycle = captureProjectLifecycle();
    const checkRevision = projectResourceCheckRevisionRef.current;
    try {
      const targetResource = projectResourceCheckDialog?.missing.find((item) => item.id === resourceId);
      const fileType = getProjectResourceFileType(resourceId, targetResource?.value || '');
      const filters = fileType === 'audio'
        ? [{ name: t('dialog.filterAudio'), extensions: [...AUDIO_IMPORT_EXTENSIONS] }]
        : fileType === 'subtitle'
          ? [{ name: t('dialog.filterSubtitle'), extensions: ['ass', 'srt', 'lrc'] }]
          : fileType === 'font'
            ? [{ name: t('fontPresets.filterName'), extensions: ['ttf', 'otf', 'woff', 'woff2'] }]
          : fileType === 'image'
            ? [{ name: t('dialog.filterImage'), extensions: ['png', 'jpg', 'jpeg', 'webp', 'gif', 'svg'] }]
            : fileType === 'video'
              ? [{ name: t('dialog.filterVideo'), extensions: ['mp4', 'webm', 'mov', 'mkv'] }]
              : [{ name: t('dialog.filterMedia'), extensions: ['png', 'jpg', 'jpeg', 'webp', 'gif', 'svg', 'mp4', 'webm', 'mov', 'mkv'] }];
      const result = await window.electron.showOpenDialog({
        title: t('dialog.selectReplacementResourceTitle'),
        properties: ['openFile'],
        filters
      });
      if (result.canceled || !result.filePaths?.[0] || !isProjectLifecycleCurrent(lifecycle)
        || projectResourceCheckRevisionRef.current !== checkRevision) {
        return;
      }
      handleProjectResourceReplacementChange(resourceId, result.filePaths[0]);
    } catch (error: any) {
      if (isProjectLifecycleCurrent(lifecycle)) {
        alert(`${t('dialog.errorSelectFileFailed')}: ${error.message}`);
      }
    }
  }, [captureProjectLifecycle, getProjectResourceFileType, handleProjectResourceReplacementChange, isProjectLifecycleCurrent, projectResourceCheckDialog?.missing, t]);

  const handleImportProjectSettings = async () => {
    const lifecycle = captureProjectLifecycle();
    const targetProjectPath = projectPathRef.current;
    if (!window.electron || !targetProjectPath || targetProjectPath === 'web-demo') {
      return;
    }

    try {
      const result = await window.electron.showOpenDialog({
        title: t('dialog.importProjectSettingsTitle'),
        filters: [{ name: t('dialog.filterProject'), extensions: ['pomchat', 'json'] }],
        properties: ['openFile']
      });

      if (result.canceled || !result.filePaths?.[0] || !isProjectLifecycleCurrent(lifecycle)) {
        return;
      }

      const sourcePath = result.filePaths[0];
      const content = await window.electron.readFile(sourcePath);
      if (!isProjectLifecycleCurrent(lifecycle)) {
        return;
      }
      await beginImportProjectSettings(sourcePath, JSON.parse(content));
    } catch (e: any) {
      if (isProjectLifecycleCurrent(lifecycle)) {
        alert(`${t('dialog.errorImportSettingsFailed')}: ${e.message}`);
      }
    }
  };

  const handleWebAudioSelected = async (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    if (!file) return;

    const nextObjectUrl = mediaUrlsRef.current.add(URL.createObjectURL(file));

    if (!projectPath) {
      setProjectPath('web-demo');
      setShowSettings(true);
    }

    pushHistorySnapshot();
    setWebAudioObjectUrl(nextObjectUrl);
    setConfig((prev: any) => ({ ...prev, audioPath: nextObjectUrl }));
    markProjectDirty();
    showToast(t('app.audioImported'));
    event.target.value = '';
  };

  const handleWebSubtitleSelected = async (event: React.ChangeEvent<HTMLInputElement>) => {
    const lifecycle = captureProjectLifecycle();
    const importRevision = getHistory().revision;
    const file = event.target.files?.[0];
    if (!file) return;

    const content = await file.text();
    if (!isProjectLifecycleCurrent(lifecycle) || getHistory().revision !== importRevision) return;
    let pendingLifecycle = lifecycle;
    let pendingRevision = importRevision;
    if (!projectPath) {
      setProjectPath('web-demo');
      setShowSettings(true);
      pendingLifecycle = captureProjectLifecycle();
      pendingRevision = getHistory().revision;
    }

    const normalizedName = file.name.toLowerCase();
    if (normalizedName.endsWith('.ass')) {
      setImportAssData({ path: file.name, content, lifecycle: pendingLifecycle, revision: pendingRevision });
    } else if (normalizedName.endsWith('.srt') || normalizedName.endsWith('.lrc')) {
      const rows = normalizedName.endsWith('.srt') ? parseSrtSubtitles(content) : parseLrcSubtitles(content);
      const projectContent = buildPlainSubtitleProjectContent(rows, configRef.current.speakers);
      applyTrackedConfigUpdater((prev: any) => ({
        ...prev,
        subtitleFormat: normalizedName.endsWith('.srt') ? 'srt' : 'lrc',
        assPath: '',
        content: projectContent
      }));
      setWebAssContent(null);
      markProjectDirty();
      showToast(t('app.subtitleImported'));
    } else {
      showToast(t('app.dropUnsupported'));
    }
    event.target.value = '';
  };

  const handleWebPresetSelected = async (event: React.ChangeEvent<HTMLInputElement>) => {
    const lifecycle = captureProjectLifecycle();
    const importRevision = getHistory().revision;
    const file = event.target.files?.[0];
    if (!file) return;

    try {
      const content = await file.text();
      if (!isProjectLifecycleCurrent(lifecycle) || getHistory().revision !== importRevision) return;
      const parsed = JSON.parse(content);
      const existing = { ...presetsRef.current };
      const existingAnnotationPresets = { ...annotationPresetsRef.current };
      const { imported, importedAnnotations, speakerCount } = collectImportedPresets(
        parsed,
        existing,
        existingAnnotationPresets,
      );
      const presetCount = Object.keys(imported).length;
      const annotationPresetCount = Object.keys(importedAnnotations).length;
      if (presetCount === 0 && annotationPresetCount === 0) {
        showToast(t('app.dropUnsupported'));
        return;
      }

      const confirmed = window.confirm(t('app.presetsImportConfirm', { presetCount: presetCount + annotationPresetCount, speakerCount }));
      if (!confirmed || !isProjectLifecycleCurrent(lifecycle) || getHistory().revision !== importRevision) {
        return;
      }

      pushHistorySnapshot();
      setPresets({ ...existing, ...imported });
      setAnnotationPresets({ ...existingAnnotationPresets, ...importedAnnotations });
      markProjectDirty();
      showToast(t('app.presetsImported'));
    } catch (error) {
      if (isProjectLifecycleCurrent(lifecycle) && getHistory().revision === importRevision) {
        console.error('Failed to import presets:', error);
        showToast(t('app.dropUnsupported'));
      }
    } finally {
      event.target.value = '';
    }
  };

  const importWebFile = useCallback(async (file: File, currentProjectPath: string | null) => {
    const lifecycle = captureProjectLifecycle();
    const importRevision = getHistory().revision;
    const isCurrentImport = () => isProjectLifecycleCurrent(lifecycle) && getHistory().revision === importRevision;
    const normalizedName = file.name.toLowerCase();
    const isJson = normalizedName.endsWith('.json') || normalizedName.endsWith('.pomchat');
    const isAss = normalizedName.endsWith('.ass');
    const isSrt = normalizedName.endsWith('.srt');
    const isLrc = normalizedName.endsWith('.lrc');
    const isVideo = /\.(mp4|webm|mov|mkv)$/i.test(normalizedName);
    const isImage = /\.(png|jpg|jpeg|webp|gif)$/i.test(normalizedName);
    const isAudio = isVideo || hasAudioExtension(normalizedName);

    if (isJson) {
      let jsonImportLifecycle: ProjectLifecycleToken | null = null;
      let jsonImportRevision: number | null = null;
      try {
        await runWithUnsavedProjectGuard(async () => {
          // Capture identity after the unsaved-project guard. A deferred
          // action must apply to the project that the user actually kept.
          jsonImportLifecycle = captureProjectLifecycle();
          jsonImportRevision = getHistory().revision;
          const content = await file.text();
          if (!isProjectLifecycleCurrent(jsonImportLifecycle) || getHistory().revision !== jsonImportRevision) return;
          const parsed = JSON.parse(content);
          const validatedConfig = validateProjectConfig(parsed);
          const normalizedConfig = validatedConfig.subtitleFormat
            ? validatedConfig
            : { ...validatedConfig, subtitleFormat: validatedConfig.assPath ? 'ass' : (validatedConfig.content?.length ? 'srt' : 'ass') };
          setProjectPath('web-demo');
          rememberRecentProject(file.name);
          clearHistory();
          clearProjectDirty();
          setConfig((prev: any) => ({
            ...normalizedConfig,
            ui: {
              ...(prev?.ui || DEFAULT_UI_CONFIG),
              recentProject: file.name
            }
          }));
          setWebAssContent(null);
          setIsMobileBottomPanelExpanded(false);
          savedSpeakerNamesRef.current = getSpeakerNameSnapshot(normalizedConfig.speakers);
          setShowSettings(true);
          const requiresAudioReload = Boolean(normalizedConfig.audioPath);
          if (requiresAudioReload) {
            setConfig((prev: any) => ({ ...prev, audioPath: '' }));
          }
          showToast(requiresAudioReload ? t('app.projectLoadedNeedAudio') : t('app.projectLoaded'));
        });
      } catch (e: any) {
        if (jsonImportLifecycle
          && jsonImportRevision !== null
          && isProjectLifecycleCurrent(jsonImportLifecycle)
          && getHistory().revision === jsonImportRevision) {
          alert(`${t('dialog.errorLoadFailed')}: ${e.message}`);
        }
      }
      return;
    }

    if (isAss) {
      const content = await file.text();
      if (!isCurrentImport()) return;
      let pendingLifecycle = lifecycle;
      let pendingRevision = importRevision;
      if (!currentProjectPath) {
        setProjectPath('web-demo');
        setShowSettings(true);
        pendingLifecycle = captureProjectLifecycle();
        pendingRevision = getHistory().revision;
      }
      setImportAssData({ path: file.name, content, lifecycle: pendingLifecycle, revision: pendingRevision });
      return;
    }

    if (isSrt || isLrc) {
      const content = await file.text();
      if (!isCurrentImport()) return;
      if (!currentProjectPath) {
        setProjectPath('web-demo');
        setShowSettings(true);
      }
      const rows = isSrt ? parseSrtSubtitles(content) : parseLrcSubtitles(content);
      const projectContent = buildPlainSubtitleProjectContent(rows, configRef.current.speakers);
      pushHistorySnapshot();
      setConfig((prev: any) => ({
        ...prev,
        subtitleFormat: isSrt ? 'srt' : 'lrc',
        assPath: '',
        content: projectContent
      }));
      setWebAssContent(null);
      markProjectDirty();
      showToast(t('app.subtitleImported'));
      return;
    }

    if (isAudio) {
      const nextObjectUrl = mediaUrlsRef.current.add(URL.createObjectURL(file));
      if (!currentProjectPath) {
        setProjectPath('web-demo');
        setShowSettings(true);
      }
      pushHistorySnapshot();
      setWebAudioObjectUrl(nextObjectUrl);
      setConfig((prev: any) => ({ ...prev, audioPath: nextObjectUrl }));
      markProjectDirty();
      showToast(t('app.audioImported'));
      return;
    }

    if (isImage) {
      const mediaObjectUrl = mediaUrlsRef.current.add(URL.createObjectURL(file));
      if (!currentProjectPath) {
        setProjectPath('web-demo');
        setShowSettings(true);
      }
      applyTrackedConfigUpdater((prev: any) => ({
        ...prev,
        background: {
          ...(prev?.background || DEFAULT_PROJECT_CONFIG.background),
          image: mediaObjectUrl,
          duration: isVideo ? prev?.background?.duration : undefined
        }
      }));
      showToast(t('app.imageImported'));

      return;
    }

    if (isVideo) {
      const mediaObjectUrl = mediaUrlsRef.current.add(URL.createObjectURL(file));
      if (!currentProjectPath) {
        setProjectPath('web-demo');
        setShowSettings(true);
      }
      applyTrackedConfigUpdater((prev: any) => ({ ...prev, audioPath: mediaObjectUrl }));
      showToast(t('app.startupVideoImportedAsAudio'));
      return;
    }

    showToast(t('app.dropUnsupported'));
  }, [applyTrackedConfigUpdater, captureProjectLifecycle, clearHistory, config.speakers, detectVideoMediaInfo, enqueueProjectFileOperation, getHistory, isProjectLifecycleCurrent, runWithUnsavedProjectGuard, showToast, t, validateProjectConfig, webAudioObjectUrl]);

  const handleSaveProject = useCallback(async (options?: { silent?: boolean; source?: 'manual' | 'autosave' | 'guard' }) => {
    return await saveProjectInternal(options);
  }, [backupAssIfSpeakerNamesChanged, clearProjectDirty, config.speakers, enqueueProjectFileOperation, flushPendingDebouncedConfigCommit, getProjectConfig, projectPath, showToast, subtitles, t]);

  const handleConfirmUnsavedProject = useCallback(async () => {
    if (resolvingUnsavedProject) return;
    const pendingAction = pendingUnsavedProjectActionRef.current;
    setProjectSaveError('');
    setResolvingUnsavedProject(true);
    try {
      const saved = await handleSaveProject({ silent: true, source: 'guard' });
      if (!saved || isProjectDirtyRef.current) {
        setProjectSaveError(t('dialog.errorSaveFailed'));
        if (window.electron && pendingElectronAppCloseRef.current) {
          pendingElectronAppCloseRef.current = false;
          await window.electron.cancelAppClose();
        }
        return;
      }
      setUnsavedProjectDialog(null);
      pendingUnsavedProjectActionRef.current = null;
      if (pendingAction) await pendingAction();
    } catch (error) { setProjectSaveError(String(error)); }
    finally { setResolvingUnsavedProject(false); }
  }, [handleSaveProject, resolvingUnsavedProject, t]);

  const handleDiscardUnsavedProject = useCallback(async () => {
    const pendingAction = pendingUnsavedProjectActionRef.current;
    setUnsavedProjectDialog(null);
    setResolvingUnsavedProject(true);
    pendingUnsavedProjectActionRef.current = null;
    try {
      if (pendingAction) await pendingAction();
    } finally {
      setResolvingUnsavedProject(false);
    }
  }, []);

  const handleCancelUnsavedProject = useCallback(() => {
    setProjectSaveError('');
    setUnsavedProjectDialog(null);
    pendingUnsavedProjectActionRef.current = null;
    if (window.electron && pendingElectronAppCloseRef.current) {
      pendingElectronAppCloseRef.current = false;
      void window.electron.cancelAppClose();
    }
  }, []);

  const handleElectronAppCloseRequest = useCallback(async () => {
    if (!window.electron) {
      return;
    }

    if (biliup.getState().busy && !window.confirm(t('biliup.closeConfirm'))) {
      await window.electron.cancelAppClose();
      return;
    }
    pendingElectronAppCloseRef.current = true;

    await runWithUnsavedProjectGuard(async () => {
      try {
        // Closing can beat the 500 ms debounce. Save live preferences before the
        // main process is allowed to destroy the renderer, including "Discard".
        await biliup.flushPreferences();
        const latestConfig = {
          ...createHistorySnapshot().config,
          content: [...subtitlesRef.current]
            .sort((a, b) => a.start - b.start || a.end - b.end)
            .map((subtitle) => ({
              start: subtitle.start, end: subtitle.end, speaker: subtitle.speakerId,
              type: 'text', text: subtitle.text, visible: subtitle.visible !== false,
              clearBubblesBefore: subtitle.clearBubblesBefore === true,
            })),
        };
        const saved = await enqueueConfigFileOperation(() => window.electron.saveConfig(latestConfig));
        if (!saved) throw new Error('The app preferences could not be written');
        pendingElectronAppCloseRef.current = false;
        await window.electron.confirmAppClose();
      } catch (error) {
        pendingElectronAppCloseRef.current = false;
        await window.electron.cancelAppClose();
        showToast(t('dialog.errorSaveFailed'), 'error');
        console.error('Failed to save preferences before closing:', error);
      }
    });

    if (pendingElectronAppCloseRef.current && !pendingUnsavedProjectActionRef.current) {
      pendingElectronAppCloseRef.current = false;
      await window.electron.cancelAppClose();
    }
  }, [runWithUnsavedProjectGuard, biliup.getState, biliup.flushPreferences, createHistorySnapshot, enqueueConfigFileOperation, showToast, t]);

  useEffect(() => {
    if (!window.electron) {
      return;
    }

    void window.electron.setAppCloseListenerReady(true);
    const unsubscribe = window.electron.onAppCloseRequested(() => {
      void handleElectronAppCloseRequest();
    });
    return () => {
      void window.electron.setAppCloseListenerReady(false);
      unsubscribe();
    };
  }, [handleElectronAppCloseRequest]);

  const handleWebProjectSelected = async (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    if (!file) return;

    const load = async () => {
      const lifecycle = captureProjectLifecycle();
      const loadRevision = getHistory().revision;
      try {
        const content = await file.text();
        if (!isProjectLifecycleCurrent(lifecycle) || getHistory().revision !== loadRevision) return;
        const parsed = JSON.parse(content);
        const validatedConfig = validateProjectConfig(parsed);
        const requiresAudioReload = Boolean(validatedConfig.audioPath);
        const normalizedConfig = validatedConfig.subtitleFormat
          ? validatedConfig
          : { ...validatedConfig, subtitleFormat: validatedConfig.assPath ? 'ass' : (validatedConfig.content?.length ? 'srt' : 'ass') };
        setProjectPath('web-demo');
        rememberRecentProject(file.name);
        clearHistory();
        clearProjectDirty();
        setConfig((prev: any) => ({
          ...(requiresAudioReload ? { ...normalizedConfig, audioPath: '' } : normalizedConfig),
          ui: {
            ...(prev?.ui || DEFAULT_UI_CONFIG),
            recentProject: file.name
          }
        }));
        setWebAssContent(null);
        setIsMobileBottomPanelExpanded(false);
        savedSpeakerNamesRef.current = getSpeakerNameSnapshot(normalizedConfig.speakers);
        setShowSettings(true);
        showToast(requiresAudioReload ? t('app.projectLoadedNeedAudio') : t('app.projectLoaded'));
      } catch (e: any) {
        if (isProjectLifecycleCurrent(lifecycle) && getHistory().revision === loadRevision) {
          alert(`${t('dialog.errorLoadFailed')}: ${e.message}`);
        }
      }
    };

    try {
      await runWithUnsavedProjectGuard(load);
    } finally {
      event.target.value = '';
    }
  };

  useEffect(() => {
    if (!autoSaveProject || !isProjectDirty || !projectPath) {
      return;
    }

    const lifecycle = captureProjectLifecycle();
    const revision = getHistory().revision;
    const timer = window.setTimeout(() => {
      if (!isProjectDirtyRef.current
        || !isProjectLifecycleCurrent(lifecycle)
        || getHistory().revision !== revision) {
        return;
      }
      void handleSaveProject({ silent: true, source: 'autosave' });
    }, 2000);

    return () => window.clearTimeout(timer);
  }, [autoSaveProject, captureProjectLifecycle, getHistory, handleSaveProject, isProjectDirty, isProjectLifecycleCurrent, projectChangeTick, projectPath]);

  useEffect(() => {
    const handlePointerMove = (event: PointerEvent) => {
      const drag = insertImageDragRef.current;
      if (!drag) return;
      const safePreviewScale = previewScale > 0 ? previewScale : 1;
      const deltaX = (event.clientX - drag.startX) / safePreviewScale;
      const deltaY = (event.clientY - drag.startY) / safePreviewScale;
      const currentDistance = drag.mode === 'scale' && previewFrameRef.current && activeInsertImageBounds
        ? (() => {
            const frameRect = previewFrameRef.current!.getBoundingClientRect();
            const centerX = frameRect.left + (activeInsertImageBounds.left + activeInsertImageBounds.width / 2) * safePreviewScale;
            const centerY = frameRect.top + (activeInsertImageBounds.top + activeInsertImageBounds.height / 2) * safePreviewScale;
            return Math.sqrt((event.clientX - centerX) ** 2 + (event.clientY - centerY) ** 2) / safePreviewScale;
          })()
        : 0;
      const currentAngle = drag.mode === 'rotate' && previewFrameRef.current && activeInsertImageBounds
        ? (() => {
            const frameRect = previewFrameRef.current!.getBoundingClientRect();
            const centerX = frameRect.left + (activeInsertImageBounds.left + activeInsertImageBounds.width / 2) * safePreviewScale;
            const centerY = frameRect.top + (activeInsertImageBounds.top + activeInsertImageBounds.height / 2) * safePreviewScale;
            return Math.atan2(event.clientY - centerY, event.clientX - centerX) * 180 / Math.PI;
          })()
        : 0;
      setConfig((prev: any) => ({
        ...prev,
        background: {
          ...(prev?.background || DEFAULT_PROJECT_CONFIG.background),
          slides: (prev?.background?.slides || []).map((slide: BackgroundSlideItem) => slide.id === drag.id
            ? drag.mode === 'move'
              ? { ...slide, offsetX: Math.round(drag.initialOffsetX + deltaX), offsetY: Math.round(drag.initialOffsetY + deltaY) }
              : drag.mode === 'scale'
                ? { ...slide, scale: Math.max(0.1, Number((drag.initialScale * (Math.max(1, currentDistance) / Math.max(1, drag.initialDistance ?? 1))).toFixed(3))) }
                : { ...slide, rotation: Number((drag.initialRotation + (currentAngle - (drag.initialAngle ?? currentAngle))).toFixed(2)) }
            : slide)
        }
      }));
      markProjectDirty();
    };

    const handlePointerUp = () => {
      if (!insertImageDragRef.current) return;
      insertImageDragRef.current = null;
      document.body.style.userSelect = '';
      document.body.style.cursor = '';
      flushPendingDebouncedConfigCommit();
    };

    const handleKeyDown = (event: KeyboardEvent) => {
      if (hasOpenDialog()) return;
      if (event.key === 'Escape') {
        setIsInsertImageEditMode(false);
      }
    };

    window.addEventListener('pointermove', handlePointerMove);
    window.addEventListener('pointerup', handlePointerUp);
    window.addEventListener('pointercancel', handlePointerUp);
    window.addEventListener('keydown', handleKeyDown);
    return () => {
      window.removeEventListener('pointermove', handlePointerMove);
      window.removeEventListener('pointerup', handlePointerUp);
      window.removeEventListener('pointercancel', handlePointerUp);
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [activeInsertImageBounds, flushPendingDebouncedConfigCommit, markProjectDirty, previewScale]);

  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      const isSaveShortcut = (event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 's';
      if (hasOpenDialog() && !isSaveShortcut) return;
      if (event.defaultPrevented || event.isComposing || event.keyCode === 229 || !(event.metaKey || event.ctrlKey)) {
        return;
      }

      const key = event.key.toLowerCase();
      if (key === 'z' && !event.shiftKey) {
        if (usesNativeTextUndo(event.target)) {
          return;
        }
        event.preventDefault();
        undoProjectChange();
        return;
      }

      if (key === 'y' || (key === 'z' && event.shiftKey)) {
        if (usesNativeTextUndo(event.target)) {
          return;
        }
        event.preventDefault();
        redoProjectChange();
        return;
      }

      if (key === 's') {
        event.preventDefault();
        flushSync(() => { if (document.activeElement instanceof HTMLInputElement) document.activeElement.blur(); });
        void handleSaveProject();
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [handleSaveProject, redoProjectChange, undoProjectChange]);

  const textClass = isDarkMode ? "text-white" : "text-gray-900";
  const canvasBg = isDarkMode ? "bg-[#111]" : "bg-gray-200/50";
  const sidebarBorder = `color-mix(in srgb, ${uiTheme.text} ${isDarkMode ? 36 : 30}%, ${uiTheme.panelBgElevated})`;
  const workspaceShadow = isDarkMode ? rgba(secondaryThemeColor, 0.3) : 'rgb(0 0 0 / 14%)';
  const dividerClass = 'relative z-40 w-1 -mx-0.5 h-full cursor-col-resize shrink-0';
  const defaultExportRange = getDefaultExportRange();
  const previewRenderTime = useMemo(() => {
    const fps = Math.max(1, config.fps || 60);
    return Math.round(currentTime * fps) / fps;
  }, [currentTime, config.fps]);
  const previewSubtitles = useMemo(() => {
    const defaultAnimationStyle = config.chatLayout?.animationStyle || 'rise';
    return subtitles
      .filter((item) => item.visible !== false && config.speakers[item.speakerId])
      .sort((a, b) => a.start - b.start || a.end - b.end)
      .map((item) => {
        const speaker = config.speakers[item.speakerId];
        const animationStyle = speaker.type === 'annotation'
          ? (speaker.style?.animationStyle || defaultAnimationStyle)
          : defaultAnimationStyle;
        return {
          ...item,
          ...getBubbleAnimationWindow({
            start: item.start,
            end: item.end,
            animationStyle,
            animationDuration: config.chatLayout?.animationDuration ?? 0.2,
          }),
        };
      });
  }, [subtitles, config.speakers, config.chatLayout?.animationStyle, config.chatLayout?.animationDuration]);
  const visibleBackgroundSlides = backgroundSlides.filter((slide: BackgroundSlideItem) => {
    if (slide.visible === false) return false;
    const animationDuration = slide.animationDuration ?? 0.24;
    const hasAnimation = (slide.animationStyle || 'fade') !== 'none' && animationDuration > 0;
    const instantAppearanceEpsilon = hasAnimation ? 0 : (1 / Math.max(1, config.fps || 60));
    const appearanceTime = Math.max(0, slide.start - (hasAnimation ? animationDuration : 0) - instantAppearanceEpsilon);
    const disappearanceTime = slide.end + (hasAnimation ? animationDuration : 0);
    return previewRenderTime >= appearanceTime && previewRenderTime <= disappearanceTime;
  });
  const backgroundSlidesBelowChat = visibleBackgroundSlides
    .filter((slide: BackgroundSlideItem) => (slide.layer || 'background') === 'background')
    .sort((a: BackgroundSlideItem, b: BackgroundSlideItem) => (a.backgroundOrder ?? 0) - (b.backgroundOrder ?? 0));
  const backgroundSlidesAboveChat = visibleBackgroundSlides
    .filter((slide: BackgroundSlideItem) => slide.layer === 'overlay')
    .sort((a: BackgroundSlideItem, b: BackgroundSlideItem) => (a.overlayOrder ?? 0) - (b.overlayOrder ?? 0));
  const activeBubbleItems = useMemo(
    () => getActiveBubbleItems(previewSubtitles, previewRenderTime),
    [previewSubtitles, previewRenderTime]
  );
  const appearedMessages = useMemo(
    () => activeBubbleItems.filter((item) => config.speakers[item.speakerId]?.type !== 'annotation'),
    [activeBubbleItems, config.speakers]
  );
  const visibleAnnotations = useMemo(
    () => activeBubbleItems.filter((item) => config.speakers[item.speakerId]?.type === 'annotation' && previewRenderTime <= item.disappearanceTime),
    [activeBubbleItems, config.speakers, previewRenderTime]
  );
  const visibleMessageRows = useMemo(() => {
    const maxVisible = config.chatLayout?.maxVisibleBubbles ?? MESSAGE_FALLBACK_COUNT;
    return (config.chatLayout?.interruptionEnabled ?? true)
      ? computeInterruptedMessageRows(appearedMessages, config.speakers, maxVisible)
      : computeSimpleMessageRows(appearedMessages, config.speakers, maxVisible);
  }, [appearedMessages, config.speakers, config.chatLayout?.interruptionEnabled, config.chatLayout?.maxVisibleBubbles]);
  const flatVisibleMessages = useMemo(
    () => visibleMessageRows.flatMap((row) => [row.left, row.right].filter(Boolean)),
    [visibleMessageRows]
  );
  const bubbleSnapshotSubtitles = useMemo(() => {
    if (bubbleSnapshotSubtitleIds.length === 0) {
      return [];
    }
    const selectedSet = new Set(bubbleSnapshotSubtitleIds);
    return subtitles
      .filter((subtitle) => selectedSet.has(subtitle.id) && config.speakers?.[subtitle.speakerId]?.type !== 'annotation')
      .slice(0, 100);
  }, [bubbleSnapshotSubtitleIds, config.speakers, subtitles]);

  useEffect(() => {
    const bgVideo = previewBackgroundVideoRef.current;
    const backgroundImage = config.background?.image || '';
    if (!bgVideo || !/\.(mp4|webm|mov|mkv)(\?|$)/i.test(backgroundImage)) {
      return;
    }

    const backgroundDuration = Number(config.background?.duration);
    const targetTime = Number.isFinite(backgroundDuration) && backgroundDuration > 0
      ? ((previewRenderTime % backgroundDuration) + backgroundDuration) % backgroundDuration
      : Math.max(0, previewRenderTime);
    const drift = Math.abs((bgVideo.currentTime || 0) - targetTime);
    if (drift > 0.08) {
      try {
        bgVideo.currentTime = targetTime;
      } catch {
        // ignore not-ready seek errors
      }
    }
  }, [previewRenderTime, seekTick, isPlaying, config.background?.duration, config.background?.image]);

  useEffect(() => {
    const bgVideo = previewBackgroundVideoRef.current;
    const backgroundImage = config.background?.image || '';
    if (!bgVideo || !/\.(mp4|webm|mov|mkv)(\?|$)/i.test(backgroundImage)) {
      return;
    }

    if (isPlaying) {
      const playPromise = bgVideo.play();
      if (playPromise && typeof playPromise.catch === 'function') {
        playPromise.catch(() => {
          // ignore autoplay policy errors in preview
        });
      }
    } else {
      bgVideo.pause();
    }
  }, [isPlaying, config.background?.image]);

  const previewChatLayout = useMemo(() => {
    if (!isMobileWebLayout) {
      return config.chatLayout;
    }

    const baseBubbleScale = config.chatLayout?.bubbleScale ?? 1.5;
    const baseAvatarSize = config.chatLayout?.avatarSize ?? 80;
    const baseSpeakerNameSize = config.chatLayout?.speakerNameSize ?? 22;
    return {
      ...config.chatLayout,
      bubbleScale: Math.max(0.8, baseBubbleScale * 0.78),
      avatarSize: Math.max(42, Math.round(baseAvatarSize * 0.82)),
      speakerNameSize: Math.max(12, Math.round(baseSpeakerNameSize * 0.86))
    };
  }, [config.chatLayout, isMobileWebLayout]);
  const previewChatContentWidth = Math.max(1, canvasWidth - (previewChatLayout?.paddingLeft ?? previewChatLayout?.paddingX ?? 48) - (previewChatLayout?.paddingRight ?? previewChatLayout?.paddingX ?? 48));
  const previewTrackLayout = useMemo(() => {
    const enabled = Boolean(previewChatLayout?.independentTracksEnabled);
    const trackCount = Math.max(1, Math.round(previewChatLayout?.trackCount ?? 1));
    if (!enabled || trackCount <= 1) {
      return null;
    }

    const maxVisible = previewChatLayout?.maxVisibleBubbles ?? MESSAGE_FALLBACK_COUNT;
    const tracks = Array.from({ length: trackCount }, (_, index) => ({ index, items: [] as typeof appearedMessages }));

    for (let index = 0; index < trackCount; index += 1) {
      const trackMessages = appearedMessages.filter((item) => {
        const speaker = config.speakers[item.speakerId];
        const trackIndex = Math.max(0, Math.min(trackCount - 1, (speaker?.style?.trackIndex ?? 1) - 1));
        return trackIndex === index;
      });

      tracks[index].items = trackMessages.slice(-maxVisible);
    }

    return { trackCount, tracks };
  }, [appearedMessages, config.speakers, previewChatLayout]);
  const previewTopFadeStyle = useMemo(() => {
    if (!(previewChatLayout?.topFadeEnabled ?? false)) {
      return undefined;
    }

    const fadeHeight = Math.max(20, previewChatLayout?.topFadeHeight ?? 120);
    const gradient = `linear-gradient(to bottom, transparent 0px, black ${fadeHeight}px, black 100%)`;
    return {
      WebkitMaskImage: gradient,
      maskImage: gradient,
      WebkitMaskRepeat: 'no-repeat',
      maskRepeat: 'no-repeat',
      WebkitMaskSize: '100% 100%',
      maskSize: '100% 100%',
    } as React.CSSProperties;
  }, [previewChatLayout?.topFadeEnabled, previewChatLayout?.topFadeHeight]);
  const activeSubtitleId = useMemo(() => {
    for (let i = subtitles.length - 1; i >= 0; i--) {
      if (currentTime >= subtitles[i].start) {
        return subtitles[i].id;
      }
    }
    return undefined;
  }, [subtitles, currentTime]);

  const activePlayingSubtitleIdsKey = useMemo(() => {
    const ids: string[] = [];
    for (let i = 0; i < subtitles.length; i++) {
      const sub = subtitles[i];
      if (currentTime >= sub.start && currentTime <= sub.end) {
        ids.push(sub.id);
      }
    }
    return ids.join('\0');
  }, [subtitles, currentTime]);

  const activePlayingSubtitleIds = useMemo<ReadonlySet<string>>(
    () => new Set(activePlayingSubtitleIdsKey ? activePlayingSubtitleIdsKey.split('\0') : []),
    [activePlayingSubtitleIdsKey]
  );

  const latestPanelHandlersRef = useRef({
    previewRenderTime,
    handleUpdateSubtitle,
    handleDeleteSubtitle,
    handleDuplicateSubtitle,
    handleBulkDeleteSubtitles,
    handleBulkUpdateSubtitleSpeaker,
    handleBulkUpdateSubtitleVisibility,
    pushHistorySnapshot,
    markProjectDirty,
    previewHistoryChange,
    flushPendingDebouncedConfigCommit,
    applyTrackedConfigUpdater,
    editingSub,
  });
  useLayoutEffect(() => {
    latestPanelHandlersRef.current = {
      previewRenderTime,
      handleUpdateSubtitle,
      handleDeleteSubtitle,
      handleDuplicateSubtitle,
      handleBulkDeleteSubtitles,
      handleBulkUpdateSubtitleSpeaker,
      handleBulkUpdateSubtitleVisibility,
      pushHistorySnapshot,
      markProjectDirty,
      previewHistoryChange,
      flushPendingDebouncedConfigCommit,
      applyTrackedConfigUpdater,
      editingSub,
    };
  });

  const getPreviewCurrentTime = useCallback(() => latestPanelHandlersRef.current.previewRenderTime, []);
  const handleHistoryInteractionStart = useCallback(() => {
    pointerInteractionRef.current = true;
  }, []);
  const handleHistoryInteractionEnd = useCallback(() => {
    pointerInteractionRef.current = false;
    if (!isNumberEditing()) {
      latestPanelHandlersRef.current.flushPendingDebouncedConfigCommit();
    }
  }, []);
  const handleAutoSaveProjectChangeStable = useCallback((enabled: boolean) => {
    latestPanelHandlersRef.current.pushHistorySnapshot();
    setAutoSaveProject(enabled);
    latestPanelHandlersRef.current.markProjectDirty();
  }, [setAutoSaveProject]);
  const handleUiFontScaleChangeStable = useCallback((value: number) => {
    latestPanelHandlersRef.current.previewHistoryChange('uiFontScale', () => setUiFontScale(value));
  }, [setUiFontScale]);
  const handleToggleMobileBottomPanelStable = useCallback(() => {
    setIsMobileBottomPanelCollapsed((prev) => !prev);
  }, []);
  const handleEditInsertImagePanelStable = useCallback((id: string) => {
    openInsertImageEditorAtStart(id);
  }, [openInsertImageEditorAtStart]);
  const handleEditInsertImagePlayerStable = useCallback((id: string) => {
    openInsertImageEditorAtStart(id, { ensureSettingsVisible: true, ensureProjectTab: true });
  }, [openInsertImageEditorAtStart]);
  const handleUpdateSubtitleStable = useCallback((id: string, updates: Parameters<typeof handleUpdateSubtitle>[1]) => {
    return latestPanelHandlersRef.current.handleUpdateSubtitle(id, updates);
  }, []);
  const handleDeleteSubtitleStable = useCallback((id: string) => {
    return latestPanelHandlersRef.current.handleDeleteSubtitle(id);
  }, []);
  const handleDuplicateSubtitleStable = useCallback((id: string) => {
    return latestPanelHandlersRef.current.handleDuplicateSubtitle(id);
  }, []);
  const handleBulkDeleteSubtitlesStable = useCallback((ids: string[]) => {
    return latestPanelHandlersRef.current.handleBulkDeleteSubtitles(ids);
  }, []);
  const handleBulkUpdateSubtitleSpeakerStable = useCallback((ids: string[], speakerId: string) => {
    return latestPanelHandlersRef.current.handleBulkUpdateSubtitleSpeaker(ids, speakerId);
  }, []);
  const handleBulkUpdateSubtitleVisibilityStable = useCallback((ids: string[], visible: boolean) => {
    return latestPanelHandlersRef.current.handleBulkUpdateSubtitleVisibility(ids, visible);
  }, []);
  const handlePlayPausePlayer = useCallback(() => {
    setIsPlaying((prev) => !prev);
  }, []);
  const handleResetPlayer = useCallback(() => {
    handleSeek(0);
    setIsPlaying(false);
  }, [handleSeek]);
  const handleBackgroundSlidesChangePlayer = useCallback((slides: Array<{ id: string; start: number; end: number }>) => {
    latestPanelHandlersRef.current.applyTrackedConfigUpdater((prev) => ({
      ...prev,
      background: {
        ...(prev?.background || DEFAULT_PROJECT_CONFIG.background),
        slides: (prev?.background?.slides || []).map((slide: BackgroundSlideItem) => {
          const next = slides.find((item) => item.id === slide.id);
          return next ? { ...slide, start: next.start, end: next.end } : slide;
        })
      }
    }));
  }, []);
  const handleEditingSubChangePlayer = useCallback((start: number, end: number) => {
    const currentEditingSub = latestPanelHandlersRef.current.editingSub;
    if (currentEditingSub) {
      setEditingSub({ ...currentEditingSub, start, end });
      latestPanelHandlersRef.current.handleUpdateSubtitle(currentEditingSub.id, { start, end, duration: Number((end - start).toFixed(2)) });
    }
  }, []);

  const playerBackgroundSlides = useMemo(() => backgroundSlides.map((slide: BackgroundSlideItem, index: number) => ({
    id: slide.id,
    start: slide.start,
    end: slide.end,
    name: (slide.name || '').trim() || translate(
      DEFAULT_I18N_LANGUAGE,
      slide.type === 'text' ? 'defaults.textAssetName' : slide.type === 'audio-viz' ? 'defaults.audioVizAssetName' : 'defaults.imageAssetName',
      { index: index + 1 },
    ),
    type: slide.type || 'image',
    image: slide.image ? resolvePath(slide.image) : undefined,
    text: slide.text,
    layer: slide.layer || 'background',
    backgroundOrder: slide.backgroundOrder ?? index,
    overlayOrder: slide.overlayOrder ?? index,
  })), [backgroundSlides, resolvePath]);

  const renderPreviewStaticInlineImage = useCallback(({ src, alt, key, style }: { src: string; alt: string; key?: string; style: React.CSSProperties }) => (
    <PreviewInlineMedia key={key || src} src={resolvePath(src) || src} alt={alt} currentTime={0} isPlaying={false} style={style} />
  ), [resolvePath]);

  const previewStaticAvatarRenderers = useMemo(() => {
    const renderers: Record<string, (args: { src: string; alt: string; style: React.CSSProperties }) => React.ReactNode> = {};
    const bubbleScale = previewChatLayout?.bubbleScale ?? 1.5;
    const combinedScale = Math.max(0.1, 1) * bubbleScale;
    const speakersMap = (config.speakers || {}) as Record<string, { style?: { avatarBorderWidth?: number | string; avatarBorderColor?: string } }>;
    for (const [speakerId, speaker] of Object.entries(speakersMap)) {
      const borderWidth = speaker?.style?.avatarBorderWidth != null
        ? Math.round(parseFloat(String(speaker.style.avatarBorderWidth)) * combinedScale)
        : Math.max(2, Math.round(4 * combinedScale));
      const borderColor = speaker?.style?.avatarBorderColor || '#ffffff';
      renderers[speakerId] = ({ src, alt, style }) => (
        <PreviewAvatar
          src={resolvePath(src) || src}
          alt={alt}
          currentTime={0}
          isPlaying={false}
          style={{ ...style, pointerEvents: 'none', boxSizing: 'border-box', border: `${borderWidth}px solid ${borderColor}`, backgroundColor: borderColor }}
        />
      );
    }
    return renderers;
  }, [config.speakers, previewChatLayout?.bubbleScale, resolvePath]);

  const handleAppDragOver = (e: React.DragEvent<HTMLDivElement>) => {
    if (e.dataTransfer.types.includes('application/x-pomchat-insert-image-tab')) {
      return;
    }
    if (isInsertImageEditMode) {
      return;
    }
    e.preventDefault();
    e.stopPropagation();
    e.dataTransfer.dropEffect = 'copy';
    setIsDragOver(true);
  };
  const handleAppDragLeave = (e: React.DragEvent<HTMLDivElement>) => {
    if (e.dataTransfer.types.includes('application/x-pomchat-insert-image-tab')) {
      return;
    }
    if (isInsertImageEditMode) {
      return;
    }
    e.preventDefault();
    e.stopPropagation();
    if (e.currentTarget.contains(e.relatedTarget as Node)) return;
    setIsDragOver(false);
  };
  const handleAppDrop = (e: React.DragEvent<HTMLDivElement>) => {
    if (e.dataTransfer.types.includes('application/x-pomchat-insert-image-tab')) {
      return;
    }
    if (isInsertImageEditMode) {
      return;
    }
    e.preventDefault();
    e.stopPropagation();
    setIsDragOver(false);
    const droppedFiles = Array.from(e.dataTransfer.files || []);

    if (!window.electron) {
      const firstFile = droppedFiles[0];
      if (firstFile) {
        void importWebFile(firstFile, projectPath);
      } else {
        showToast(t('app.dropUnsupported'));
      }
      return;
    }

    const firstFile = droppedFiles[0];
    const firstPath = firstFile ? window.electron.getDroppedFilePath(firstFile) : '';

    if (firstPath) {
      // Delay opening native dialogs to let OS drag-and-drop state machine finish,
      // but keep the drop bound to the project that received it.
      const dropLifecycle = captureProjectLifecycle();
      const dropRevision = getHistory().revision;
      setTimeout(() => {
        if (isProjectLifecycleCurrent(dropLifecycle) && getHistory().revision === dropRevision) {
          void importFileByPath(firstPath);
        }
      }, 100);
      return;
    }

    showToast(t('app.dropUnsupported'));
  };

  const projectResourceCheckModal = projectResourceCheckDialog ? (
    <Dialog aria-label={t('projectResourceCheck.title')} onClose={cancelProjectResourceCheck} className="fixed inset-0 z-[120] flex items-center justify-center bg-black/50 backdrop-blur-sm p-4">
      <div className="w-full max-w-4xl rounded-xl border shadow-2xl p-4 space-y-4 max-h-[82vh] overflow-y-auto" style={{ backgroundColor: uiTheme.panelBg, borderColor: uiTheme.border, color: uiTheme.text }}>
        <div className="space-y-1">
          <div className="text-sm font-semibold">{t('projectResourceCheck.title')}</div>
          <p className="text-xs" style={{ color: uiTheme.textMuted }}>{t('projectResourceCheck.description')}</p>
          <div className="text-[0.6875rem] font-mono break-all" style={{ color: uiTheme.textMuted }}>{projectResourceCheckDialog.filePath}</div>
        </div>

        {projectResourceCheckDialog.updated.length > 0 && (
          <div className="space-y-2">
            <div className="text-xs font-medium" style={{ color: uiTheme.text }}>{t('projectResourceCheck.updatedRelative')}</div>
            <div className="rounded-lg border overflow-hidden" style={{ borderColor: uiTheme.border }}>
              {projectResourceCheckDialog.updated.map((item) => (
                <div key={item.id} className="grid grid-cols-[180px_1fr_1fr] gap-3 px-3 py-2 text-xs border-t first:border-t-0" style={{ borderColor: uiTheme.border }}>
                  <div style={{ color: uiTheme.text }}>{item.label}</div>
                  <div className="font-mono break-all" style={{ color: uiTheme.textMuted }}>{item.value}</div>
                  <div className="font-mono break-all" style={{ color: secondaryTextColor }}>{item.nextValue}</div>
                </div>
              ))}
            </div>
          </div>
        )}

        {projectResourceCheckDialog.missing.length > 0 ? (
          <div className="space-y-2">
            <div className="text-xs font-medium" style={{ color: uiTheme.text }}>{t('projectResourceCheck.missingResources')}</div>
            <div className="rounded-lg border overflow-hidden" style={{ borderColor: uiTheme.border }}>
              <div className="grid grid-cols-[180px_1fr_1fr_72px] gap-3 px-3 py-2 text-[0.6875rem] font-medium" style={{ backgroundColor: uiTheme.panelBgSubtle, color: uiTheme.textMuted }}>
                <div>{t('projectResourceCheck.columnResource')}</div>
                <div>{t('projectResourceCheck.columnCurrent')}</div>
                <div>{t('projectResourceCheck.columnReplacement')}</div>
                <div>{t('projectResourceCheck.columnBrowse')}</div>
              </div>
              {projectResourceCheckDialog.missing.map((item) => (
                <div key={item.id} className="grid grid-cols-[180px_1fr_1fr_72px] gap-3 px-3 py-2 text-xs border-t items-start" style={{ borderColor: uiTheme.border }}>
                  <div style={{ color: uiTheme.text }}>{item.label}</div>
                  <div className="font-mono break-all" style={{ color: '#ef4444' }}>{item.value}</div>
                  <input
                    type="text"
                    value={item.replacement}
                    onChange={(event) => handleProjectResourceReplacementChange(item.id, event.target.value)}
                    placeholder={item.kind === 'url' ? t('projectResourceCheck.urlPlaceholder') : t('projectResourceCheck.filePlaceholder')}
                    className="w-full rounded border px-2 py-1.5 text-xs focus:outline-none"
                    style={{ backgroundColor: uiTheme.inputBg, borderColor: uiTheme.border, color: uiTheme.text }}
                  />
                  <button
                    type="button"
                    onClick={() => void handleBrowseProjectResourceReplacement(item.id)}
                    className="px-2 py-1.5 rounded border text-xs"
                    style={{ borderColor: uiTheme.border, color: uiTheme.text, backgroundColor: uiTheme.panelBgSubtle }}
                  >
                    {t('projectResourceCheck.browse')}
                  </button>
                </div>
              ))}
            </div>
          </div>
        ) : (
          <div className="text-xs" style={{ color: uiTheme.textMuted }}>{t('projectResourceCheck.noMissingResources')}</div>
        )}

        <div className="flex justify-end gap-2">
          <button type="button" onClick={cancelProjectResourceCheck} className="px-3 py-1.5 rounded text-sm" style={{ backgroundColor: uiTheme.panelBgSubtle, color: uiTheme.textMuted }}>
            {t('common.cancel')}
          </button>
          <button type="button" onClick={handleApplyProjectResourceCheck} className="px-3 py-1.5 rounded text-sm text-white" style={{ backgroundColor: secondaryThemeColor }}>
            {t('projectResourceCheck.confirmSkipOrApply')}
          </button>
        </div>
      </div>
    </Dialog>
  ) : null;

  const unsavedProjectModal = unsavedProjectDialog ? (
    <Dialog aria-label={unsavedProjectDialog.title} onClose={resolvingUnsavedProject ? undefined : handleCancelUnsavedProject} className="fixed inset-0 z-[180] flex items-center justify-center bg-black/50 backdrop-blur-sm p-4">
      <div className="w-full max-w-md overflow-hidden rounded-[28px] border shadow-2xl" style={{ background: `linear-gradient(180deg, ${uiTheme.panelBgElevated} 0%, ${uiTheme.panelBg} 68%, ${secondaryThemeColor}14 100%)`, borderColor: uiTheme.border, color: uiTheme.text }}>
        <div className="border-b px-6 py-5" style={{ borderColor: uiTheme.border, backgroundColor: `${themeColor}10` }}>
          <div className="text-lg font-semibold">{unsavedProjectDialog.title}</div>
          <div className="mt-1 text-sm" style={{ color: uiTheme.textMuted }}>{unsavedProjectDialog.description}</div>
          {projectSaveError && <p role="alert" className="mt-2 text-sm text-red-500">{projectSaveError}</p>}
        </div>
        <div className="flex justify-end gap-2 px-6 py-4">
          <button type="button" disabled={resolvingUnsavedProject} onClick={handleCancelUnsavedProject} className="rounded-xl border px-4 py-2 text-sm" style={{ borderColor: uiTheme.border, backgroundColor: uiTheme.panelBgSubtle, color: uiTheme.textMuted }}>
            {t('common.cancel')}
          </button>
          <button type="button" disabled={resolvingUnsavedProject} onClick={handleDiscardUnsavedProject} className="rounded-xl border px-4 py-2 text-sm" style={{ borderColor: `${secondaryThemeColor}55`, backgroundColor: `${secondaryThemeColor}12`, color: secondaryTextColor }}>
            {t('app.unsavedProjectDiscard')}
          </button>
          <button type="button" disabled={resolvingUnsavedProject} onClick={() => { void handleConfirmUnsavedProject(); }} className="rounded-xl px-4 py-2 text-sm text-white" style={{ backgroundColor: secondaryThemeColor }}>
            {t('settings.save')}
          </button>
        </div>
      </div>
    </Dialog>
  ) : null;

  const toolbarButtonClass = `inline-flex items-center justify-center p-1.5 rounded transition-colors disabled:opacity-40 disabled:cursor-not-allowed ${isDarkMode ? 'enabled:hover:bg-gray-800 text-gray-400' : 'enabled:hover:bg-gray-100 text-gray-600'}`;
  const toolbarTooltip = {
    placement: 'bottom' as const,
    backgroundColor: isDarkMode ? 'rgba(17, 24, 39, 0.78)' : 'rgba(255, 255, 255, 0.78)',
    borderColor: `${secondaryThemeColor}33`,
    textColor: uiTheme.text,
  };
  const openAbout = () => {
    setShowAboutModal(true);
    void handleCheckForUpdates(true);
  };
  const aboutModal = (
    <AboutModal
      isOpen={showAboutModal}
      isDarkMode={isDarkMode}
      language={language}
      themeColor={themeColor}
      secondaryThemeColor={secondaryThemeColor}
      onClose={() => setShowAboutModal(false)}
      onOpenGithub={() => { void openExternalUrl('https://github.com/AlanWanco/PomChat'); }}
      onOpenWiki={() => { void openExternalUrl('https://github.com/AlanWanco/PomChat/wiki'); }}
      onOpenReleases={() => { void openExternalUrl('https://github.com/AlanWanco/PomChat/releases'); }}
      onCheckUpdates={() => { void handleCheckForUpdates(); }}
      isCheckingUpdates={isCheckingUpdates}
      updateResult={updateResult}
    />
  );
  const globalSettings = showGlobalSettings && (
    <Dialog aria-label={t('globalSettings.title')} onClose={() => setShowGlobalSettings(false)} className="fixed inset-0 z-[120] flex items-center justify-center px-4 py-6" style={{ backgroundColor: isDarkMode ? 'rgba(2, 6, 23, 0.72)' : 'rgba(15, 23, 42, 0.48)' }}>
      <SettingsDialogPanel
        className="h-[85dvh]" theme={uiTheme} themeColor={themeColor} secondaryThemeColor={secondaryThemeColor} isDarkMode={isDarkMode}
        badge={<><Settings size={12} /> PomChat Studio</>} title={t('globalSettings.title')}
        closeLabel={t('common.close')} onClose={() => setShowGlobalSettings(false)}
      >
        <div className="min-h-0 flex-1">
              <SettingsPanel
                config={config}
                onConfigChange={handleSettingsConfigChange}
                onConfigAndPresetsChange={handleConfigAndPresetsChange}
                onConfigPreviewChange={applyDebouncedConfigChange}
                audioVizStatus={audioVizStatus}
                audioDuration={duration}
                onHistoryInteractionStart={handleHistoryInteractionStart}
                onHistoryInteractionEnd={handleHistoryInteractionEnd}
                isDarkMode={isDarkMode}
                language={language}
                themeColor={themeColor}
                secondaryThemeColor={secondaryPreset}
                autoSaveProject={autoSaveProject}
                projectAssetsCacheEnabled={projectAssetsCacheEnabled}
                proxy={proxyState}
                onThemeColorChange={handleThemeColorChangeTracked}
                onSecondaryThemeColorChange={handleSecondaryThemeColorChangeTracked}
                onSwapThemeColors={handleSwapThemeColorsTracked}
                onAutoSaveProjectChange={handleAutoSaveProjectChangeStable}
                uiFontScale={uiFontScale}
                onUiFontScaleChange={handleUiFontScaleChangeStable}
                onProjectAssetsCacheEnabledChange={handleProjectAssetsCacheEnabledChangeTracked}
                onProxyChange={handleProxyChangeTracked}
                onLanguageChange={handleLanguageChangeTracked}
                onThemeChange={handleThemeModeChangeTracked}
                settingsPosition={settingsPosition}
                onPositionChange={handlePositionChangeTracked}
                showToast={showToast}
                presets={presets}
                onPresetsChange={handlePresetsChangeTracked}
                annotationPresets={annotationPresets}
                onAnnotationPresetsChange={handleAnnotationPresetsChangeTracked}
                fontPresets={fontPresets}
                onFontPresetsChange={handleFontPresetsChangeTracked}
                onRequestRemoveSpeaker={handleRequestRemoveSpeaker}
                globalOnly
                onOpenAbout={openAbout}
                activeTab="global"
                setActiveTab={setActiveTab}
                onSelectImage={handleSelectImage}
                onOpenPresetInStyleManager={openStyleManagerAtPreset}
                resolveAssetSrc={resolvePath}
                projectPath={projectPath}
                onCopyRemoteAssetsToProject={handleCopyRemoteAssetsToProject}
                onCopyLocalAssetsToProject={handleCopyLocalAssetsToProject}
                onRefreshRemoteAssetCache={handleRefreshRemoteAssetCache}
                resourceActionBusy={projectResourceActionBusy}
                projectResourceActionReport={projectResourceActionReport}
                copyRemoteAssetsCount={resourceActionAvailability.copyRemoteAssetsCount}
                copyLocalAssetsCount={resourceActionAvailability.copyLocalAssetsCount}
                refreshRemoteAssetCacheCount={resourceActionAvailability.refreshRemoteAssetCacheCount}
              />
        </div>
      </SettingsDialogPanel>
    </Dialog>
  );
  const appStyle = { background: appBackground };
  if (!projectPath) {
    return (
      <div className="relative w-full h-[100dvh]" style={{ ...appStyle, color: uiTheme.text }} onDragOver={handleAppDragOver} onDragLeave={handleAppDragLeave} onDrop={handleAppDrop}>
        {!window.electron && (
          <>
            <input
              ref={webProjectInputRef}
              type="file"
              accept=".pomchat,.json,application/json"
              className="hidden"
              onChange={handleWebProjectSelected}
            />
            <input
              ref={webAudioInputRef}
              type="file"
              accept={AUDIO_IMPORT_ACCEPT}
              className="hidden"
              onChange={handleWebAudioSelected}
            />
            <input
              ref={webSubtitleInputRef}
              type="file"
              accept=".ass,.srt,.lrc,text/plain"
              className="hidden"
              onChange={handleWebSubtitleSelected}
            />
            <input
              ref={webPresetInputRef}
              type="file"
              accept=".json,.pomchat,application/json"
              className="hidden"
              onChange={handleWebPresetSelected}
            />
          </>
        )}
        <WelcomeScreen 
          onNewProject={handleNewProject} 
          onOpenProject={handleOpenProject} 
          onOpenRecent={handleOpenRecentProject}
          onRemoveRecent={removeRecentProject}
          onOpenSettings={() => setShowGlobalSettings(true)}
          onOpenBiliup={() => biliup.open()}
          recentProject={recentProject}
          recentProjects={config.ui?.recentProjects ?? DEFAULT_UI_CONFIG.recentProjects}
          isDarkMode={isDarkMode} 
          language={language}
          themeColor={themeColor}
          secondaryThemeColor={secondaryThemeColor}
        />

        {globalSettings}
        {aboutModal}

        {isDragOver && (
          <div className="absolute inset-0 z-[140] backdrop-blur-sm border-2 border-dashed flex items-center justify-center pointer-events-none" style={{ backgroundColor: uiTheme.accentSoft, borderColor: uiTheme.accentBorder }}>
            <div className="px-6 py-4 rounded-2xl text-sm font-medium shadow-xl" style={{ color: themeColor, border: `1px solid ${uiTheme.accentBorder}`, backgroundColor: isDarkMode ? uiTheme.panelBgElevated : uiTheme.panelBg }}>
              {t('app.dropHint')}
            </div>
          </div>
        )}
        {toastMessage && <Toast isDarkMode={isDarkMode} themeColor={themeColor} message={toastMessage} type={toastType} />}
        {projectResourceCheckModal}
        {unsavedProjectDialog ? (
          <Dialog aria-label={unsavedProjectDialog.title} onClose={resolvingUnsavedProject ? undefined : handleCancelUnsavedProject} className="fixed inset-0 z-[180] flex items-center justify-center bg-black/50 backdrop-blur-sm p-4">
            <div className="w-full max-w-md overflow-hidden rounded-[28px] border shadow-2xl" style={{ background: `linear-gradient(180deg, ${uiTheme.panelBgElevated} 0%, ${uiTheme.panelBg} 68%, ${secondaryThemeColor}14 100%)`, borderColor: uiTheme.border, color: uiTheme.text }}>
              <div className="border-b px-6 py-5" style={{ borderColor: uiTheme.border, backgroundColor: `${themeColor}10` }}>
                <div className="text-lg font-semibold">{unsavedProjectDialog.title}</div>
                <div className="mt-1 text-sm" style={{ color: uiTheme.textMuted }}>{unsavedProjectDialog.description}</div>
          {projectSaveError && <p role="alert" className="mt-2 text-sm text-red-500">{projectSaveError}</p>}
              </div>
              <div className="flex justify-end gap-2 px-6 py-4">
                <button type="button" disabled={resolvingUnsavedProject} onClick={handleCancelUnsavedProject} className="rounded-xl border px-4 py-2 text-sm" style={{ borderColor: uiTheme.border, backgroundColor: uiTheme.panelBgSubtle, color: uiTheme.textMuted }}>
                  {t('common.cancel')}
                </button>
                <button type="button" disabled={resolvingUnsavedProject} onClick={handleDiscardUnsavedProject} className="rounded-xl border px-4 py-2 text-sm" style={{ borderColor: `${secondaryThemeColor}55`, backgroundColor: `${secondaryThemeColor}12`, color: secondaryTextColor }}>
                  {t('app.unsavedProjectDiscard')}
                </button>
                <button type="button" disabled={resolvingUnsavedProject} onClick={() => { void handleConfirmUnsavedProject(); }} className="rounded-xl px-4 py-2 text-sm text-white" style={{ backgroundColor: secondaryThemeColor }}>
                  {t('settings.save')}
                </button>
              </div>
            </div>
          </Dialog>
        ) : null}
      </div>
    );
  }

  return (
    <div
      className={`w-full h-[100dvh] flex flex-col font-sans ${textClass} overflow-hidden transition-colors duration-300 relative`}
      style={appStyle}
      onDragOver={handleAppDragOver}
      onDragLeave={handleAppDragLeave}
      onDrop={handleAppDrop}

    >
      {globalSettings}
      <MenuBar 
        onOpenGlobalSettings={() => setShowGlobalSettings(true)}
        shouldHideSidePanels={shouldHideSidePanels}
        isDarkMode={isDarkMode}
        projectPath={projectPath}
        assPath={config.assPath}
        projectName={config.projectTitle || t('app.untitled')}
        language={language}
        themeColor={themeColor}
        secondaryThemeColor={secondaryThemeColor}
        onNewProject={handleNewProject}
        onOpenProject={handleOpenProject}
        onImportProjectSettings={handleImportProjectSettings}
        onSaveProject={handleSaveProject}
        autoSaveProject={autoSaveProject}
        onSetAudio={handleSetAudio}
        onSetSubtitle={handleSetSubtitle}
        onIncrementalImportSubtitle={handleIncrementalImportSubtitle}
        onClearAudio={handleClearAudio}
        onClearSubtitle={handleClearSubtitle}
        onAddSubtitle={handleAddSubtitle}
        onImportPresets={handleImportPresets}
        onExportPresets={handleExportPresets}
        onSortSubtitles={handleSortSubtitles}
        onUndo={undoProjectChange}
        onRedo={redoProjectChange}
        canUndo={canUndo}
        canRedo={canRedo}
        onCloseProject={handleCloseProject}
        onExportVideo={() => {
          if (!window.electron) {
            showToast(t('welcome.webMode'));
            return;
          }
          void handleOpenExportModal();
        }}
        onExportAss={() => void exportAss()}
        onExportConfig={exportConfig}
        onOpenAbout={openAbout}
        onOpenStyleManager={() => setShowStyleManager(true)}
      />

      {!window.electron && (
        <>
          <input
            ref={webProjectInputRef}
            type="file"
            accept=".pomchat,.json,application/json"
            className="hidden"
            onChange={handleWebProjectSelected}
          />
          <input
            ref={webAudioInputRef}
            type="file"
                accept={AUDIO_IMPORT_ACCEPT}
            className="hidden"
            onChange={handleWebAudioSelected}
          />
          <input
            ref={webSubtitleInputRef}
            type="file"
            accept=".ass,.srt,.lrc,text/plain"
            className="hidden"
            onChange={handleWebSubtitleSelected}
          />
          <input
            ref={webPresetInputRef}
            type="file"
            accept=".json,.pomchat,application/json"
            className="hidden"
            onChange={handleWebPresetSelected}
          />
        </>
      )}

      <audio 
        ref={audioRef}
        className="hidden"
        src={resolvedAudioPath || undefined}
        onTimeUpdate={handleTimeUpdate}
        onLoadedMetadata={handleLoadedMetadata}
        onEnded={() => !loop && setIsPlaying(false)}
        preload="metadata"
      />

      {/* TOP SECTION: Panels + Workspace */}
      <div className={`flex-1 flex overflow-x-clip min-h-0 relative ${canvasBg}`}>
        <div aria-hidden="true" className="absolute inset-x-0 top-0 h-12 border-b" style={{ backgroundColor: uiTheme.toolbarBg, borderColor: uiTheme.border }} />
        
        {/* LEFT PANELS */}
        <div className="flex h-full shrink-0 relative min-h-0">
          {!shouldHideSidePanels && (
            <WorkspaceSidebar open={showSubtitlePanel} side="left" width={subtitleWidth} borderColor={sidebarBorder} shadowColor={workspaceShadow}>
              <SubtitlePanel 
                subtitles={subtitles}
                activeSubtitleId={activeSubtitleId}
                activePlayingSubtitleIds={activePlayingSubtitleIds}
                isDarkMode={isDarkMode}
                language={language}
                themeColor={themeColor}
                secondaryThemeColor={secondaryThemeColor}
                speakers={config.speakers}
                onSeek={handleSeek} 
                resolveAssetSrc={resolvePath}
                onUpdateSubtitle={handleUpdateSubtitleStable}
                onDuplicateSubtitle={handleDuplicateSubtitleStable}
                onDeleteSubtitle={handleDeleteSubtitleStable}
                onBulkDeleteSubtitles={handleBulkDeleteSubtitlesStable}
                onBulkUpdateSpeaker={handleBulkUpdateSubtitleSpeakerStable}
                onBulkUpdateVisibility={handleBulkUpdateSubtitleVisibilityStable}
                onCreateBubbleSnapshot={handleOpenBubbleSnapshot}
                editingSub={editingSub}
                setEditingSub={setEditingSub}
                compactMode={subtitlePanelCompactMode}
                onCompactModeChange={handleSubtitlePanelCompactModeChange}
                projectPath={projectPath}
                projectAssetsCacheEnabled={projectAssetsCacheEnabled}
                showToast={showToast}
              />
            </WorkspaceSidebar>
          )}
          {!shouldHideSidePanels && showSubtitlePanel && (
            <div 
              className={dividerClass}
              onMouseDown={(e) => startResizing(e, 'subtitle')}
            />
          )}
          
          {settingsPosition === 'left' && !shouldHideSidePanels && (
            <WorkspaceSidebar open={showSettings} side="left" width={settingsWidth} borderColor={sidebarBorder} shadowColor={workspaceShadow}>
              <SettingsPanel 
                config={config} 
                onConfigChange={handleSettingsConfigChange}
                onConfigAndPresetsChange={handleConfigAndPresetsChange}
                isDarkMode={isDarkMode}
                language={language}
                themeColor={themeColor}
                secondaryThemeColor={secondaryPreset}
                autoSaveProject={autoSaveProject}
                projectAssetsCacheEnabled={projectAssetsCacheEnabled}
                proxy={proxyState}
                onThemeColorChange={handleThemeColorChangeTracked}
                onSecondaryThemeColorChange={handleSecondaryThemeColorChangeTracked}
                onSwapThemeColors={handleSwapThemeColorsTracked}
                onAutoSaveProjectChange={handleAutoSaveProjectChangeStable}
                    uiFontScale={uiFontScale}
                    onUiFontScaleChange={handleUiFontScaleChangeStable}
                    onProjectAssetsCacheEnabledChange={handleProjectAssetsCacheEnabledChangeTracked}
                   onProxyChange={handleProxyChangeTracked}
                onLanguageChange={handleLanguageChangeTracked}
                onThemeChange={handleThemeModeChangeTracked}
                settingsPosition={settingsPosition}
                onPositionChange={handlePositionChangeTracked}
                showToast={showToast}
                presets={presets}
                   onPresetsChange={handlePresetsChangeTracked}
                   annotationPresets={annotationPresets}
                   onAnnotationPresetsChange={handleAnnotationPresetsChangeTracked}
                   fontPresets={fontPresets}
                   onFontPresetsChange={handleFontPresetsChangeTracked}
                   onRequestRemoveSpeaker={handleRequestRemoveSpeaker}
                   activeTab={activeTab}
                   setActiveTab={setActiveTab}
                   onSelectImage={handleSelectImage}
                onOpenPresetInStyleManager={openStyleManagerAtPreset}
                   onSeek={handleSeek}
                  getCurrentTime={getPreviewCurrentTime}
                  activeInsertImageId={activeInsertImageId}
                  focusInsertImageSettingsKey={focusInsertImageSettingsKey}
                  onActiveInsertImageChange={setActiveInsertImageId}
                    onEditInsertImage={handleEditInsertImagePanelStable}
                    onAlignInsertAsset={alignInsertImageSlide}
                    resolveAssetSrc={resolvePath}
                     projectPath={projectPath}
                     onCopyRemoteAssetsToProject={handleCopyRemoteAssetsToProject}
                     onCopyLocalAssetsToProject={handleCopyLocalAssetsToProject}
                     onRefreshRemoteAssetCache={handleRefreshRemoteAssetCache}
                     resourceActionBusy={projectResourceActionBusy}
                     projectResourceActionReport={projectResourceActionReport}
                     copyRemoteAssetsCount={resourceActionAvailability.copyRemoteAssetsCount}
                     copyLocalAssetsCount={resourceActionAvailability.copyLocalAssetsCount}
                     refreshRemoteAssetCacheCount={resourceActionAvailability.refreshRemoteAssetCacheCount}
                   />
            </WorkspaceSidebar>
          )}
          {settingsPosition === 'left' && showSettings && !shouldHideSidePanels && (
            <div 
              className={dividerClass}
              onMouseDown={(e) => startResizing(e, 'settings')}
            />
          )}
        </div>

        {/* Main Workspace */}
        <div className="flex-1 flex flex-col min-w-0 min-h-0 h-full relative">
          
          {/* Top Toolbar */}
          <div className="h-12 border-b flex items-center gap-2 px-4 justify-between shrink-0 z-30" style={{
            backgroundColor: uiTheme.toolbarBg,
            borderColor: uiTheme.border,
            boxShadow: `0 4px 14px -3px ${workspaceShadow}`,
          }}>
            <div className="flex shrink-0 items-center gap-2">
              {!isMobileWebLayout && (
                <Tooltip
                  {...toolbarTooltip}
                  content={showSubtitlePanel ? t('subtitle.collapseTip') : t('subtitle.expand')}
                  width="max-content"
                >
                  <button
                    onClick={() => {
                      setShowSubtitlePanel((prev) => {
                        const next = !prev;
                        if (shouldHideSidePanels && next) {
                          setShowSettings(false);
                        }
                        return next;
                      });
                    }}
                    className={toolbarButtonClass}
                    aria-expanded={showSubtitlePanel}
                    aria-label={t('project.toggleSubtitleList')}
                    title={t('project.toggleSubtitleList')}
                  >
                    {showSubtitlePanel ? <PanelLeftClose size={18} /> : <PanelLeftOpen size={18} />}
                  </button>
                </Tooltip>
              )}
              <Tooltip {...toolbarTooltip} content={t('menu.undo')} width="max-content">
                <button type="button" className={toolbarButtonClass} aria-label={t('menu.undo')} disabled={!canUndo} onClick={undoProjectChange}>
                  <Undo2 size={18} />
                </button>
              </Tooltip>
              <Tooltip {...toolbarTooltip} content={t('menu.redo')} width="max-content">
                <button type="button" className={toolbarButtonClass} aria-label={t('menu.redo')} disabled={!canRedo} onClick={redoProjectChange}>
                  <Redo2 size={18} />
                </button>
              </Tooltip>
            </div>
            <div className="flex min-w-0 items-center gap-4">
              <div role="status" className="truncate text-xs px-2 py-1 rounded border" title={audioVizStatus === 'unavailable' && audioVizNotice ? t('project.audioVizAnalysisUnavailable') : undefined} style={{ color: audioVizNotice ? uiTheme.text : uiTheme.textMuted, backgroundColor: uiTheme.panelBgSubtle, borderColor: `${secondaryThemeColor}44`, boxShadow: isMobileWebLayout ? undefined : `0 2px 10px ${secondaryThemeColor}14` }}>
                {audioVizNotice || `${canvasWidth}x${canvasHeight} (${aspectLabel}) @ ${config.fps}FPS`}
              </div>
              {!isMobileWebLayout && (
                <Tooltip {...toolbarTooltip} content={t('stylePanel.hint')} width="max-content">
                  <button
                    onClick={() => {
                      setShowSettings((prev) => {
                        const next = !prev;
                        if (shouldHideSidePanels && next) {
                          setShowSubtitlePanel(false);
                        }
                        return next;
                      });
                    }}
                    className={toolbarButtonClass}
                    aria-label={t('stylePanel.toggle')}
                    aria-expanded={showSettings}
                  >
                    {showSettings ? <PanelRightClose size={18} /> : <PanelRightOpen size={18} />}
                  </button>
                </Tooltip>
              )}
            </div>
          </div>

          {/* Canvas Area (Preview) */}
          {!isMobileWebLayout && shouldHideSidePanels && showSubtitlePanel && (
            <div className="absolute inset-x-0 top-12 bottom-0 z-40 flex">
              <div className="absolute inset-0 bg-black/25" onClick={() => setShowSubtitlePanel(false)} />
              <div
                className="relative h-full shrink-0 border-r overflow-hidden"
                style={{
                  width: `${Math.min(subtitleWidth, Math.max(300, windowWidth - 24))}px`,
                  borderColor: uiTheme.border,
                  backgroundColor: uiTheme.panelBg
                }}
              >
                <SubtitlePanel
                  subtitles={subtitles}
                  activeSubtitleId={activeSubtitleId}
                  activePlayingSubtitleIds={activePlayingSubtitleIds}
                  isDarkMode={isDarkMode}
                  language={language}
                  themeColor={themeColor}
                  secondaryThemeColor={secondaryThemeColor}
                  speakers={config.speakers}
                  onSeek={handleSeek}
                  resolveAssetSrc={resolvePath}
                  onUpdateSubtitle={handleUpdateSubtitleStable}
                  onDuplicateSubtitle={handleDuplicateSubtitleStable}
                  onDeleteSubtitle={handleDeleteSubtitleStable}
                  onBulkDeleteSubtitles={handleBulkDeleteSubtitlesStable}
                  onBulkUpdateSpeaker={handleBulkUpdateSubtitleSpeakerStable}
                  onBulkUpdateVisibility={handleBulkUpdateSubtitleVisibilityStable}
                  onCreateBubbleSnapshot={handleOpenBubbleSnapshot}
                  editingSub={editingSub}
                  setEditingSub={setEditingSub}
                  compactMode={subtitlePanelCompactMode}
                  onCompactModeChange={handleSubtitlePanelCompactModeChange}
                  projectPath={projectPath}
                  projectAssetsCacheEnabled={projectAssetsCacheEnabled}
                  showToast={showToast}
                />
              </div>
            </div>
          )}

          {!isMobileWebLayout && shouldHideSidePanels && showSettings && (
            <div className="absolute inset-x-0 top-12 bottom-0 z-40 flex justify-end">
              <div className="absolute inset-0 bg-black/25" onClick={() => setShowSettings(false)} />
              <div
                className="relative h-full shrink-0 overflow-hidden border-l"
                style={{
                  width: `${Math.min(settingsWidth, Math.max(320, windowWidth - 24))}px`,
                  borderColor: uiTheme.border,
                  backgroundColor: uiTheme.panelBg
                }}
              >
                <SettingsPanel
                  config={config}
                  onConfigChange={handleSettingsConfigChange}
                onConfigAndPresetsChange={handleConfigAndPresetsChange}
                  onConfigPreviewChange={applyDebouncedConfigChange}
                audioVizStatus={audioVizStatus}
                audioDuration={duration}
                onHistoryInteractionStart={handleHistoryInteractionStart}
                onHistoryInteractionEnd={handleHistoryInteractionEnd}
                  isDarkMode={isDarkMode}
                   language={language}
                   themeColor={themeColor}
                   secondaryThemeColor={secondaryPreset}
                   autoSaveProject={autoSaveProject}
                   projectAssetsCacheEnabled={projectAssetsCacheEnabled}
                   proxy={proxyState}
                   onThemeColorChange={handleThemeColorChangeTracked}
                   onSecondaryThemeColorChange={handleSecondaryThemeColorChangeTracked}
                   onSwapThemeColors={handleSwapThemeColorsTracked}
                    onAutoSaveProjectChange={handleAutoSaveProjectChangeStable}
                    uiFontScale={uiFontScale}
                    onUiFontScaleChange={handleUiFontScaleChangeStable}
                     onProjectAssetsCacheEnabledChange={handleProjectAssetsCacheEnabledChangeTracked}
                    onProxyChange={handleProxyChangeTracked}
                   onLanguageChange={handleLanguageChangeTracked}
                   onThemeChange={handleThemeModeChangeTracked}
                  settingsPosition={settingsPosition}
                  onPositionChange={handlePositionChangeTracked}
                  showToast={showToast}
                  presets={presets}
                   onPresetsChange={handlePresetsChangeTracked}
                   annotationPresets={annotationPresets}
                   onAnnotationPresetsChange={handleAnnotationPresetsChangeTracked}
                   fontPresets={fontPresets}
                   onFontPresetsChange={handleFontPresetsChangeTracked}
                   onRequestRemoveSpeaker={handleRequestRemoveSpeaker}
                   activeTab={activeTab}
                  setActiveTab={setActiveTab}
                   onSelectImage={handleSelectImage}
                onOpenPresetInStyleManager={openStyleManagerAtPreset}
                   resolveAssetSrc={resolvePath}
                   projectPath={projectPath}
                   onCopyRemoteAssetsToProject={handleCopyRemoteAssetsToProject}
                   onCopyLocalAssetsToProject={handleCopyLocalAssetsToProject}
                   onRefreshRemoteAssetCache={handleRefreshRemoteAssetCache}
                   resourceActionBusy={projectResourceActionBusy}
                   projectResourceActionReport={projectResourceActionReport}
                   copyRemoteAssetsCount={resourceActionAvailability.copyRemoteAssetsCount}
                   copyLocalAssetsCount={resourceActionAvailability.copyLocalAssetsCount}
                   refreshRemoteAssetCacheCount={resourceActionAvailability.refreshRemoteAssetCacheCount}
                 />
              </div>
            </div>
          )}

          <div ref={previewAreaRef} tabIndex={-1} className={`preview-area flex-1 min-w-0 min-h-0 relative z-35 ${isMobileWebLayout ? 'p-1' : 'p-8'} overflow-hidden`}>
            <PreviewControls area={previewAreaRef} language={language} color={secondaryThemeColor}
              duration={hasAudioSource && Number.isFinite(duration) ? duration : previewTimelineDuration} currentTime={currentTime} playing={isPlaying}
              onPlayPause={handlePlayPausePlayer} onSeek={handleSeek} onCopy={handleCopyPreviewToClipboard} onError={showToast} />
            <div className="preview-fit relative flex h-full w-full items-center justify-center">
              <div 
                ref={previewFrameRef}
                data-preview-canvas="true"
                onContextMenuCapture={handleCopyPreviewToClipboard}
                onContextMenu={handleCopyPreviewToClipboard}
                className="relative pointer-events-auto bg-transparent rounded-lg flex flex-col border shrink-0"
                style={{
                  width: `${canvasWidth}px`,
                  height: `${canvasHeight}px`,
                  aspectRatio,
                  borderColor: isDarkMode ? '#1f2937' : '#d1d5db',
                  isolation: 'isolate',
                  // Keep the editor shadow in screen pixels as the video scales to fit.
                  boxShadow: `0 ${2 / previewScale}px ${5 / previewScale}px rgb(0 0 0 / 20%), 0 ${6 / previewScale}px ${20 / previewScale}px ${workspaceShadow}`,
                  '--canvas-width': `${canvasWidth}px`,
                  '--canvas-height': `${canvasHeight}px`,
                  transform: `scale(var(--canvas-fit, ${previewScale}))`,
                  transformOrigin: 'center center',
                } as React.CSSProperties}
              >
              <div className="absolute inset-0 overflow-hidden rounded-lg" style={{ WebkitFontSmoothing: 'antialiased' }}>
              {previewFontFaceCss ? <style>{previewFontFaceCss}</style> : null}
              
              {/* Fallback color layer if no background image */}
              <div className="absolute inset-0 z-0" style={{ backgroundColor: '#1f2937', borderColor: isDarkMode ? 'rgba(255,255,255,0.08)' : 'rgba(15,23,42,0.12)' }} />

              {/* Background Image Wrapper */}
              {config.background?.image && (
                <div className="absolute inset-0 z-10 overflow-hidden">
                  {(() => {
                    const resolvedBackground = resolvePath(config.background.image) || '';
                    const isVideoBackground = /\.(mp4|webm|mov|mkv)(\?|$)/i.test(resolvedBackground);
                    const objectFit = getBackgroundObjectFit(config.background?.fit);
                    const objectPosition = getBackgroundObjectPosition(config.background?.position);
                    const sharedStyle: React.CSSProperties = {
                      width: '100%',
                      height: '100%',
                      objectFit,
                      objectPosition,
                      filter: `blur(${config.background.blur || 0}px) brightness(${config.background.brightness ?? 1.0})`,
                      transform: objectFit === 'cover' ? 'scale(1.05)' : undefined,
                      transformOrigin: objectPosition
                    };

                    return isVideoBackground ? (
                      <video
                        ref={previewBackgroundVideoRef}
                        src={resolvedBackground}
                        muted
                        loop
                        playsInline
                        className="w-full h-full"
                        style={sharedStyle}
                      />
                    ) : (
                      <img
                        src={resolvedBackground}
                        alt={t('image.background')}
                        referrerPolicy="no-referrer"
                        className="w-full h-full"
                        style={sharedStyle}
                      />
                    );
                  })()}
                </div>
              )}

              {backgroundSlidesBelowChat.map((slide: BackgroundSlideItem) => (
                <div
                  key={slide.id}
                  className="absolute inset-0"
                  style={{ zIndex: 12, overflow: activeInsertImageId === slide.id && isInsertImageEditMode ? 'visible' : 'hidden', pointerEvents: 'none' }}
                >
                  {slide.type === 'text' ? (
                    <PreviewTextAsset
                      slide={slide}
                      currentTime={previewRenderTime}
                      canvasWidth={canvasWidth}
                      canvasHeight={canvasHeight}
                      blur={slide.inheritBackgroundFilters === false ? 0 : (config.background.blur || 0)}
                      brightness={slide.inheritBackgroundFilters === false ? 1 : (config.background.brightness ?? 1)}
                      onEditBoxChange={(box) => updateSlideEditBox(slide.id, box)}
                      onDoubleClick={() => {
                        enterInsertImageEditMode(slide.id);
                        setShowSettings(true);
                        setActiveTab('assets');
                        focusInsertImageSettings();
                      }}
                      onPointerDown={undefined}
                    editOverlay={undefined}
                    />
                  ) : slide.type === 'audio-viz' ? (
                    <AudioVizAsset
                      slide={slide}
                      grid={audioVizGrid}
                      currentTime={previewRenderTime}
                      canvasWidth={canvasWidth}
                      canvasHeight={canvasHeight}
                      onEditBoxChange={(box) => updateSlideEditBox(slide.id, box)}
                      blur={slide.inheritBackgroundFilters === false ? 0 : (config.background.blur || 0)}
                      brightness={slide.inheritBackgroundFilters === false ? 1 : (config.background.brightness ?? 1)}
                      label={(slide.name || '').trim() || t('project.assetTypeAudioViz')}
                    />
                  ) : <PreviewBackgroundAsset
                    alt={t('image.assetPreview')}
                    src={resolvePath(slide.image)}
                    canvasWidth={canvasWidth}
                    canvasHeight={canvasHeight}
                    intrinsicWidth={slide.intrinsicWidth}
                    intrinsicHeight={slide.intrinsicHeight}
                    blur={slide.inheritBackgroundFilters === false ? 0 : (config.background.blur || 0)}
                    brightness={slide.inheritBackgroundFilters === false ? 1 : (config.background.brightness ?? 1)}
                    scale={slide.scale ?? 1}
                    offsetX={slide.offsetX ?? 0}
                    offsetY={slide.offsetY ?? 0}
                    rotation={slide.rotation ?? 0}
                    animationStyle={slide.animationStyle || 'fade'}
                    animationDuration={slide.animationDuration ?? 0.24}
                    opacity={slide.opacity ?? 1}
                    imageBorderColor={slide.imageBorderColor || '#FFFFFF'}
                    imageBorderWidth={slide.imageBorderWidth ?? 0}
                    imageShadowColor={slide.imageShadowColor || '#00000066'}
                    imageShadowSize={slide.imageShadowSize ?? 0}
                    currentTime={previewRenderTime}
                    start={slide.start}
                    end={slide.end}
                    isPlaying={isPlaying}
                    draggable={activeInsertImageId === slide.id && isInsertImageEditMode}
                    onEditBoxChange={(box) => updateSlideEditBox(slide.id, box)}
                    onNaturalSizeChange={(size) => updateSlideIntrinsicSize(slide.id, size.width, size.height)}
                    onDoubleClick={() => {
                      enterInsertImageEditMode(slide.id);
                      setShowSettings(true);
                      setActiveTab('assets');
                      focusInsertImageSettings();
                    }}
                    onPointerDown={undefined}
                    editOverlay={undefined}
                  />}
                </div>
              ))}

              {/* Chat Stream */}
              <div
                className="absolute inset-0 z-20 flex flex-col overflow-hidden"
                style={{
                  paddingTop: `${previewChatLayout?.paddingTop ?? 48}px`,
                  paddingLeft: `${previewChatLayout?.paddingLeft ?? previewChatLayout?.paddingX ?? 48}px`,
                  paddingRight: `${previewChatLayout?.paddingRight ?? previewChatLayout?.paddingX ?? 48}px`,
                  justifyContent: 'space-between'
                }}
              >
                <div
                  className="flex-1 min-h-0 overflow-hidden relative"
                  style={previewTopFadeStyle}
                >
                  <div
                    className="absolute left-0 right-0 flex flex-col"
                    style={{
                      bottom: `${previewChatLayout?.paddingBottom ?? 80}px`
                    }}
                  >
                    {subtitlesLoading ? (
                      <div className="text-center opacity-50 my-auto">{t('app.loadSubtitle')}</div>
                    ) : previewTrackLayout ? (
                      <div style={{ display: 'flex', width: '100%', alignItems: 'flex-end' }}>
                        {previewTrackLayout.tracks.map((track) => {
                          const trackWidth = previewChatContentWidth / previewTrackLayout.trackCount;
                          return (
                            <div key={`track-${track.index}`} style={{ width: `${100 / previewTrackLayout.trackCount}%`, minWidth: 0, position: 'relative' }}>
                              <div style={{ display: 'flex', flexDirection: 'column', width: '100%' }}>
                                {track.items.map((item, itemIndex) => {
                                  const speaker = config.speakers[item.speakerId];
                                  if (!speaker) return null;
                                  const prevSpeakerId = itemIndex > 0 ? track.items[itemIndex - 1]?.speakerId : undefined;
                                  const nextSpeakerId = itemIndex < track.items.length - 1 ? track.items[itemIndex + 1]?.speakerId : undefined;
                                  const trackPaddingLeft = speaker.style?.trackPaddingLeft ?? 5;
                                  const trackPaddingRight = speaker.style?.trackPaddingRight ?? 5;
                                  const bubbleWidth = Math.max(80, trackWidth - trackPaddingLeft - trackPaddingRight);
                                  const animationStyle = previewChatLayout?.animationStyle || 'rise';
                                  const animationDuration = previewChatLayout?.animationDuration ?? 0.2;
                                  const isBubbleAnimating = animationStyle !== 'none' && animationDuration > 0 && previewRenderTime < item.start + 0.001;
                                  const resolvedAvatar = speaker.avatar ? (resolvePath(speaker.avatar) || speaker.avatar) : '';
                                  const hasVideoAvatar = Boolean(resolvedAvatar && PREVIEW_VIDEO_SRC_RE.test(resolvedAvatar));
                                  const hasVideoInline = PREVIEW_VIDEO_SRC_RE.test(item.text);
                                  const bubbleTime = (isBubbleAnimating || hasVideoAvatar || hasVideoInline) ? previewRenderTime : item.start;
                                  return (
                                    <div key={item.id} style={{ display: 'flex', justifyContent: speaker.side === 'right' ? 'flex-end' : 'flex-start', paddingLeft: `${trackPaddingLeft}px`, paddingRight: `${trackPaddingRight}px` }}>
                                      <ChatMessageBubble
                                        item={{ key: item.id, start: item.start, end: item.end, text: item.text, speakerId: item.speakerId }}
                                        speaker={speaker}
                                        currentTime={bubbleTime}
                                        canvasWidth={trackWidth}
                                        layoutScale={1}
                                        chatLayout={previewChatLayout}
                                        fallbackAvatarBorderColor={isDarkMode ? '#1f2937' : '#ffffff'}
                                        prevSpeakerId={prevSpeakerId}
                                        nextSpeakerId={nextSpeakerId}
                                        isLatestVisible={itemIndex === track.items.length - 1}
                                        bubbleMaxWidthOverridePx={bubbleWidth}
                                        renderInlineImage={hasVideoInline
                                          ? ({ src, alt, key, style }) => <PreviewInlineMedia key={key || `${item.id}-${src}`} src={resolvePath(src) || src} alt={alt} currentTime={previewRenderTime} isPlaying={isPlaying} style={style} />
                                          : renderPreviewStaticInlineImage}
                                        renderAvatar={hasVideoAvatar
                                          ? ({ src, alt, style }) => {
                                              const bubbleScale = previewChatLayout?.bubbleScale ?? 1.5;
                                              const combinedScale = Math.max(0.1, 1) * bubbleScale;
                                              const borderWidth = speaker.style?.avatarBorderWidth != null ? Math.round(parseFloat(String(speaker.style.avatarBorderWidth)) * combinedScale) : Math.max(2, Math.round(4 * combinedScale));
                                              const borderColor = speaker.style?.avatarBorderColor || '#ffffff';
                                              return <PreviewAvatar src={resolvePath(src) || src} alt={alt} currentTime={previewRenderTime} isPlaying={isPlaying} style={{ ...style, pointerEvents: 'none', boxSizing: 'border-box', border: `${borderWidth}px solid ${borderColor}`, backgroundColor: borderColor }} />;
                                            }
                                          : previewStaticAvatarRenderers[item.speakerId]}
                                        renderBubble={renderPreviewBubble}
                                      />
                                    </div>
                                  );
                                })}
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    ) : (
                      visibleMessageRows.map((row, rowIndex) => {
                        const isLatestRow = rowIndex === visibleMessageRows.length - 1;

                        const renderRowBubble = (side: 'left' | 'right') => {
                          const item = row[side];
                          if (!item) return null;
                          const speaker = config.speakers[item.speakerId];
                          if (!speaker || speaker.type === 'annotation') return null;
                          const flatIndex = flatVisibleMessages.findIndex((candidate) => candidate?.id === item.id);
                          const prevSpeakerId = flatIndex > 0 ? flatVisibleMessages[flatIndex - 1]?.speakerId : undefined;
                          const nextSpeakerId = flatIndex < flatVisibleMessages.length - 1 ? flatVisibleMessages[flatIndex + 1]?.speakerId : undefined;

                          const animationStyle = previewChatLayout?.animationStyle || 'rise';
                          const animationDuration = previewChatLayout?.animationDuration ?? 0.2;
                          const isBubbleAnimating = animationStyle !== 'none' && animationDuration > 0 && previewRenderTime < item.start + 0.001;
                          const resolvedAvatar = speaker.avatar ? (resolvePath(speaker.avatar) || speaker.avatar) : '';
                          const hasVideoAvatar = Boolean(resolvedAvatar && PREVIEW_VIDEO_SRC_RE.test(resolvedAvatar));
                          const hasVideoInline = PREVIEW_VIDEO_SRC_RE.test(item.text);
                          const bubbleTime = (isBubbleAnimating || hasVideoAvatar || hasVideoInline) ? previewRenderTime : item.start;

                          return (
                            <div
                              key={item.id}
                              style={{
                                  flex: '0 1 auto',
                                  minWidth: 0,
                                  display: 'flex',
                                  justifyContent: side === 'left' ? 'flex-start' : 'flex-end',
                                  marginLeft: side === 'right' ? 'auto' : undefined,
                              }}
                            >
                              <ChatMessageBubble
                                item={{ key: item.id, start: item.start, end: item.end, text: item.text, speakerId: item.speakerId }}
                                speaker={speaker}
                                currentTime={bubbleTime}
                                canvasWidth={canvasWidth}
                                layoutScale={1}
                                chatLayout={previewChatLayout}
                                fallbackAvatarBorderColor={isDarkMode ? '#1f2937' : '#ffffff'}
                                prevSpeakerId={prevSpeakerId}
                                nextSpeakerId={nextSpeakerId}
                                isLatestVisible={isLatestRow}
                                renderInlineImage={hasVideoInline
                                  ? ({ src, alt, key, style }) => (
                                      <PreviewInlineMedia
                                        key={key || `${item.id}-${src}`}
                                        src={resolvePath(src) || src}
                                        alt={alt}
                                        currentTime={previewRenderTime}
                                        isPlaying={isPlaying}
                                        style={style}
                                      />
                                    )
                                  : renderPreviewStaticInlineImage}
                                renderAvatar={hasVideoAvatar
                                  ? ({ src, alt, style }) => {
                                      const bubbleScale = previewChatLayout?.bubbleScale ?? 1.5;
                                      const combinedScale = Math.max(0.1, 1) * bubbleScale;
                                      const borderWidth = speaker.style?.avatarBorderWidth != null ? Math.round(parseFloat(String(speaker.style.avatarBorderWidth)) * combinedScale) : Math.max(2, Math.round(4 * combinedScale));
                                      const borderColor = speaker.style?.avatarBorderColor || '#ffffff';
                                      return (
                                        <PreviewAvatar
                                          src={resolvePath(src) || src}
                                          alt={alt}
                                          currentTime={previewRenderTime}
                                          isPlaying={isPlaying}
                                          style={{
                                            ...style,
                                            pointerEvents: 'none',
                                            boxSizing: 'border-box',
                                            border: `${borderWidth}px solid ${borderColor}`,
                                            backgroundColor: borderColor
                                          }}
                                        />
                                      );
                                    }
                                  : previewStaticAvatarRenderers[item.speakerId]}
                                renderBubble={renderPreviewBubble}
                              />
                            </div>
                          );
                        };

                        return (
                          <div key={`message-row-${rowIndex}`} style={{ display: 'flex', alignItems: 'flex-end', width: '100%' }}>
                            {renderRowBubble('left')}
                            {renderRowBubble('right')}
                          </div>
                        );
                      })
                    )}
                  </div>
                </div>
              </div>

              {backgroundSlidesAboveChat.map((slide: BackgroundSlideItem) => (
                <div
                  key={slide.id}
                  className="absolute inset-0"
                  style={{ zIndex: 35 + (slide.overlayOrder ?? 0), overflow: activeInsertImageId === slide.id && isInsertImageEditMode ? 'visible' : 'hidden', pointerEvents: 'none' }}
                >
                  {slide.type === 'text' ? (
                    <PreviewTextAsset
                      slide={slide}
                      currentTime={previewRenderTime}
                      canvasWidth={canvasWidth}
                      canvasHeight={canvasHeight}
                      blur={0}
                      brightness={1}
                      onEditBoxChange={(box) => updateSlideEditBox(slide.id, box)}
                    onDoubleClick={() => {
                      enterInsertImageEditMode(slide.id);
                      setShowSettings(true);
                      setActiveTab('assets');
                      focusInsertImageSettings();
                    }}
                    onPointerDown={undefined}
                      editOverlay={undefined}
                    />
                  ) : slide.type === 'audio-viz' ? (
                    <AudioVizAsset
                      slide={slide}
                      grid={audioVizGrid}
                      currentTime={previewRenderTime}
                      canvasWidth={canvasWidth}
                      canvasHeight={canvasHeight}
                      onEditBoxChange={(box) => updateSlideEditBox(slide.id, box)}
                      blur={0}
                      brightness={1}
                      label={(slide.name || '').trim() || t('project.assetTypeAudioViz')}
                    />
                  ) : <PreviewBackgroundAsset
                    alt={t('image.assetPreview')}
                    src={resolvePath(slide.image)}
                    canvasWidth={canvasWidth}
                    canvasHeight={canvasHeight}
                    intrinsicWidth={slide.intrinsicWidth}
                    intrinsicHeight={slide.intrinsicHeight}
                    blur={0}
                    brightness={1}
                    scale={slide.scale ?? 1}
                    offsetX={slide.offsetX ?? 0}
                    offsetY={slide.offsetY ?? 0}
                    rotation={slide.rotation ?? 0}
                    animationStyle={slide.animationStyle || 'fade'}
                    animationDuration={slide.animationDuration ?? 0.24}
                    opacity={slide.opacity ?? 1}
                    imageBorderColor={slide.imageBorderColor || '#FFFFFF'}
                    imageBorderWidth={slide.imageBorderWidth ?? 0}
                    imageShadowColor={slide.imageShadowColor || '#00000066'}
                    imageShadowSize={slide.imageShadowSize ?? 0}
                    currentTime={previewRenderTime}
                    start={slide.start}
                    end={slide.end}
                    isPlaying={isPlaying}
                    draggable={false}
                    onEditBoxChange={(box) => updateSlideEditBox(slide.id, box)}
                    onNaturalSizeChange={(size) => updateSlideIntrinsicSize(slide.id, size.width, size.height)}
                    onDoubleClick={() => {
                      enterInsertImageEditMode(slide.id);
                      setShowSettings(true);
                      setActiveTab('assets');
                      focusInsertImageSettings();
                    }}
                    onPointerDown={undefined}
                    editOverlay={undefined}
                  />}
                </div>
              ))}

              {visibleAnnotations.length > 0 && (
                <div className="absolute inset-x-0 top-0 bottom-0 z-30 pointer-events-none flex flex-col justify-between" style={{ paddingTop: 24, paddingBottom: 24, paddingLeft: (config.speakers?.ANNOTATION?.style?.annotationFollowGlobalPadding !== false) ? (previewChatLayout?.paddingLeft ?? previewChatLayout?.paddingX ?? 48) : 0, paddingRight: (config.speakers?.ANNOTATION?.style?.annotationFollowGlobalPadding !== false) ? (previewChatLayout?.paddingRight ?? previewChatLayout?.paddingX ?? 48) : 0 }}>
                  <div className="flex flex-col items-stretch gap-3 w-full">
                    {visibleAnnotations.filter((item) => config.speakers[item.speakerId]?.style?.annotationPosition === 'top').map((item) => {
                      const speaker = config.speakers[item.speakerId];
                      const annotationAnimationStyle = speaker?.style?.animationStyle || previewChatLayout?.animationStyle || 'rise';
                      const annotationAnimationDuration = previewChatLayout?.animationDuration ?? 0.2;
                      const isAnnotationAnimating = annotationAnimationStyle !== 'none' && annotationAnimationDuration > 0 && (previewRenderTime < item.start + 0.001 || previewRenderTime > item.end);
                      const hasVideoInline = PREVIEW_VIDEO_SRC_RE.test(item.text);
                      const annotationTime = (isAnnotationAnimating || hasVideoInline) ? previewRenderTime : item.start;
                      return (
                        <div key={item.id} className="w-full flex flex-col">
                          <ChatAnnotationBubble
                            item={{ key: item.id, start: item.start, end: item.end, text: item.text, speakerId: item.speakerId }}
                            speaker={speaker}
                            currentTime={annotationTime}
                            layoutScale={1}
                            chatLayout={previewChatLayout}
                            renderInlineImage={hasVideoInline
                              ? ({ src, alt, key, style }) => <PreviewInlineMedia key={key || `${item.id}-${src}`} src={resolvePath(src) || src} alt={alt} currentTime={previewRenderTime} isPlaying={isPlaying} style={style} />
                              : renderPreviewStaticInlineImage}
                          />
                        </div>
                      );
                    })}
                  </div>
                  <div className="flex flex-col items-stretch gap-3 w-full">
                    {visibleAnnotations.filter((item) => (config.speakers[item.speakerId]?.style?.annotationPosition || 'bottom') === 'bottom').map((item) => {
                      const speaker = config.speakers[item.speakerId];
                      const annotationAnimationStyle = speaker?.style?.animationStyle || previewChatLayout?.animationStyle || 'rise';
                      const annotationAnimationDuration = previewChatLayout?.animationDuration ?? 0.2;
                      const isAnnotationAnimating = annotationAnimationStyle !== 'none' && annotationAnimationDuration > 0 && (previewRenderTime < item.start + 0.001 || previewRenderTime > item.end);
                      const hasVideoInline = PREVIEW_VIDEO_SRC_RE.test(item.text);
                      const annotationTime = (isAnnotationAnimating || hasVideoInline) ? previewRenderTime : item.start;
                      return (
                        <div key={item.id} className="w-full flex flex-col">
                          <ChatAnnotationBubble
                            item={{ key: item.id, start: item.start, end: item.end, text: item.text, speakerId: item.speakerId }}
                            speaker={speaker}
                            currentTime={annotationTime}
                            layoutScale={1}
                            chatLayout={previewChatLayout}
                            renderInlineImage={hasVideoInline
                              ? ({ src, alt, key, style }) => <PreviewInlineMedia key={key || `${item.id}-${src}`} src={resolvePath(src) || src} alt={alt} currentTime={previewRenderTime} isPlaying={isPlaying} style={style} />
                              : renderPreviewStaticInlineImage}
                          />
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}
              </div>
              </div>
            </div>
            <div className="preview-edit-overlay absolute inset-0 z-40 pointer-events-none">
              {[...backgroundSlidesBelowChat, ...backgroundSlidesAboveChat].map((slide: BackgroundSlideItem) => {
                const box = slideEditBoxes[slide.id];
                if (!box) return null;
                return (
                  <div
                    key={`global-hit-${slide.id}`}
                    data-slide-hit-id={slide.id}
                    className="absolute pointer-events-auto"
                    style={{
                      left: `${previewFrameOverlayOffset.left + (box.centerX - box.width / 2) * previewScale}px`,
                      top: `${previewFrameOverlayOffset.top + (box.centerY - box.height / 2) * previewScale}px`,
                      width: `${box.width * previewScale}px`,
                      height: `${box.height * previewScale}px`,
                      transform: `rotate(${slide.rotation ?? 0}deg)`,
                      transformOrigin: '50% 50%',
                      cursor: activeInsertImageId === slide.id && isInsertImageEditMode ? 'grab' : 'pointer',
                      touchAction: 'none',
                      backgroundColor: 'transparent',
                    }}
                    onDoubleClick={(event) => {
                      event.preventDefault();
                      event.stopPropagation();
                      enterInsertImageEditMode(slide.id);
                    }}
                    onPointerDown={activeInsertImageId === slide.id && isInsertImageEditMode ? (event) => {
                      event.preventDefault();
                      event.stopPropagation();
                      beginInsertImageDrag({
                        id: slide.id,
                        mode: 'move',
                        startX: event.clientX,
                        startY: event.clientY,
                        initialOffsetX: slide.offsetX ?? 0,
                        initialOffsetY: slide.offsetY ?? 0,
                        initialScale: slide.scale ?? 1,
                        initialRotation: slide.rotation ?? 0,
                      }, 'grabbing');
                    } : undefined}
                  />
                );
              })}
              {activeInsertImageSlide && activeInsertImageBounds && isInsertImageEditMode && (
                <div
                  className="absolute"
                  style={{
                    left: `${previewFrameOverlayOffset.left + activeInsertImageBounds.left * previewScale}px`,
                    top: `${previewFrameOverlayOffset.top + activeInsertImageBounds.top * previewScale}px`,
                    width: `${activeInsertImageBounds.width * previewScale}px`,
                    height: `${activeInsertImageBounds.height * previewScale}px`,
                    transform: `rotate(${activeInsertImageSlide.rotation ?? 0}deg)`,
                    transformOrigin: '50% 50%',
                  }}
                >
                  <div className="absolute inset-0 border-dashed rounded pointer-events-none" style={{ borderWidth: `${Math.max(1, 2 * previewScale)}px`, borderColor: `${secondaryThemeColor}99`, boxShadow: `0 0 0 ${Math.max(1, previewScale)}px ${themeColor}44 inset` }} />
                  <div className="absolute left-1/2 -translate-x-1/2 pointer-events-none" style={{ top: `${-56 * previewScale}px`, width: `${Math.max(1, 2 * previewScale)}px`, height: `${56 * previewScale}px`, backgroundColor: `${secondaryThemeColor}88` }} />
                  <button
                    type="button"
                    className="absolute left-1/2 rounded-full border pointer-events-auto"
                    style={{ top: `${-56 * previewScale}px`, width: `${40 * previewScale}px`, height: `${40 * previewScale}px`, transform: 'translate(-50%, -50%)', backgroundColor: isDarkMode ? '#111827' : '#ffffff', borderColor: secondaryThemeColor, boxShadow: `0 0 0 ${Math.max(1, 4 * previewScale)}px ${secondaryThemeColor}33`, cursor: 'grab', touchAction: 'none' }}
                    title={t('project.rotate')}
                    onPointerDown={(event) => {
                      event.preventDefault();
                      event.stopPropagation();
                      const frameRect = previewFrameRef.current?.getBoundingClientRect();
                      const centerX = (frameRect?.left ?? 0) + (activeInsertImageBounds.left + activeInsertImageBounds.width / 2) * (previewScale > 0 ? previewScale : 1);
                      const centerY = (frameRect?.top ?? 0) + (activeInsertImageBounds.top + activeInsertImageBounds.height / 2) * (previewScale > 0 ? previewScale : 1);
                      const initialAngle = Math.atan2(event.clientY - centerY, event.clientX - centerX) * 180 / Math.PI;
                      beginInsertImageDrag({
                        id: activeInsertImageSlide.id,
                        mode: 'rotate',
                        startX: event.clientX,
                        startY: event.clientY,
                        initialOffsetX: activeInsertImageSlide.offsetX ?? 0,
                        initialOffsetY: activeInsertImageSlide.offsetY ?? 0,
                        initialScale: activeInsertImageSlide.scale ?? 1,
                        initialRotation: activeInsertImageSlide.rotation ?? 0,
                        initialAngle,
                      }, 'grabbing');
                    }}
                  />
                  {([
                    { left: '0%', top: '0%', cursor: 'nwse-resize' },
                    { left: '100%', top: '0%', cursor: 'nesw-resize' },
                    { left: '0%', top: '100%', cursor: 'nesw-resize' },
                    { left: '100%', top: '100%', cursor: 'nwse-resize' },
                  ]).map((handle, index) => (
                    <button
                      key={index}
                      type="button"
                      className="absolute rounded-sm border pointer-events-auto"
                      style={{ left: handle.left, top: handle.top, width: `${32 * previewScale}px`, height: `${32 * previewScale}px`, backgroundColor: isDarkMode ? '#111827' : '#ffffff', borderColor: secondaryThemeColor, boxShadow: `0 0 0 ${Math.max(1, 4 * previewScale)}px ${secondaryThemeColor}33`, transform: 'translate(-50%, -50%)', cursor: handle.cursor, touchAction: 'none' }}
                      onPointerDown={(event) => {
                        event.preventDefault();
                        event.stopPropagation();
                        const frameRect = previewFrameRef.current?.getBoundingClientRect();
                        const boundsCenterX = activeInsertImageBounds.left + activeInsertImageBounds.width / 2;
                        const boundsCenterY = activeInsertImageBounds.top + activeInsertImageBounds.height / 2;
                        const localCenterX = frameRect ? frameRect.left + boundsCenterX * (previewScale > 0 ? previewScale : 1) : event.clientX;
                        const localCenterY = frameRect ? frameRect.top + boundsCenterY * (previewScale > 0 ? previewScale : 1) : event.clientY;
                        const initialDistance = Math.sqrt((event.clientX - localCenterX) ** 2 + (event.clientY - localCenterY) ** 2) / (previewScale > 0 ? previewScale : 1);
                        beginInsertImageDrag({
                          id: activeInsertImageSlide.id,
                          mode: 'scale',
                          startX: event.clientX,
                          startY: event.clientY,
                          initialOffsetX: activeInsertImageSlide.offsetX ?? 0,
                          initialOffsetY: activeInsertImageSlide.offsetY ?? 0,
                          initialScale: activeInsertImageSlide.scale ?? 1,
                          initialRotation: activeInsertImageSlide.rotation ?? 0,
                          initialDistance,
                        }, handle.cursor);
                      }}
                    />
                  ))}
                  <button
                    type="button"
                    className="absolute rounded-full border pointer-events-auto inline-flex items-center justify-center font-bold"
                    style={{ top: `${-28 * previewScale}px`, right: `${-92 * previewScale}px`, width: `${56 * previewScale}px`, height: `${56 * previewScale}px`, fontSize: `${2.375 * previewScale}rem`, lineHeight: 1, backgroundColor: isDarkMode ? 'rgba(17,24,39,0.92)' : 'rgba(255,255,255,0.96)', borderColor: `${secondaryThemeColor}66`, boxShadow: `0 0 0 ${Math.max(1, 4 * previewScale)}px ${secondaryThemeColor}2e`, color: uiTheme.text, cursor: 'pointer', padding: 0, display: 'inline-flex', alignItems: 'center', justifyContent: 'center' }}
                    onClick={() => setIsInsertImageEditMode(false)}
                    title={t('project.exitEdit')}
                  >
                    <X size={28 * previewScale} strokeWidth={2.6} />
                  </button>
                </div>
              )}
            </div>
          </div>
        </div>

        {/* RIGHT PANELS */}
         {settingsPosition === 'right' && !shouldHideSidePanels && (
           <div className="flex h-full shrink-0 relative min-h-0">
            {showSettings && <div className={dividerClass} onMouseDown={(e) => startResizing(e, 'settings')} />}
            <WorkspaceSidebar open={showSettings} side="right" width={settingsWidth} borderColor={sidebarBorder} shadowColor={workspaceShadow}>
              <SettingsPanel 
                  config={config}
                  onConfigChange={handleSettingsConfigChange}
                onConfigAndPresetsChange={handleConfigAndPresetsChange}
                  onConfigPreviewChange={applyDebouncedConfigChange}
                audioVizStatus={audioVizStatus}
                audioDuration={duration}
                onHistoryInteractionStart={handleHistoryInteractionStart}
                onHistoryInteractionEnd={handleHistoryInteractionEnd}
                isDarkMode={isDarkMode}
                language={language}
                themeColor={themeColor}
                secondaryThemeColor={secondaryPreset}
                autoSaveProject={autoSaveProject}
                projectAssetsCacheEnabled={projectAssetsCacheEnabled}
                proxy={proxyState}
                onThemeColorChange={handleThemeColorChangeTracked}
                onSecondaryThemeColorChange={handleSecondaryThemeColorChangeTracked}
                onSwapThemeColors={handleSwapThemeColorsTracked}
                onAutoSaveProjectChange={handleAutoSaveProjectChangeStable}
                uiFontScale={uiFontScale}
                onUiFontScaleChange={handleUiFontScaleChangeStable}
                onProjectAssetsCacheEnabledChange={handleProjectAssetsCacheEnabledChangeTracked}
                onProxyChange={handleProxyChangeTracked}
                onLanguageChange={handleLanguageChangeTracked}
                onThemeChange={handleThemeModeChangeTracked}
                settingsPosition={settingsPosition}
                onPositionChange={handlePositionChangeTracked}
                showToast={showToast}
                presets={presets}
                onPresetsChange={handlePresetsChangeTracked}
                annotationPresets={annotationPresets}
                onAnnotationPresetsChange={handleAnnotationPresetsChangeTracked}
                fontPresets={fontPresets}
                onFontPresetsChange={handleFontPresetsChangeTracked}
                onRequestRemoveSpeaker={handleRequestRemoveSpeaker}
                activeTab={activeTab}
                setActiveTab={setActiveTab}
                onSelectImage={handleSelectImage}
                onOpenPresetInStyleManager={openStyleManagerAtPreset}
                onSeek={handleSeek}
                getCurrentTime={getPreviewCurrentTime}
                activeInsertImageId={activeInsertImageId}
                focusInsertImageSettingsKey={focusInsertImageSettingsKey}
                onActiveInsertImageChange={setActiveInsertImageId}
                onEditInsertImage={handleEditInsertImagePanelStable}
                onAlignInsertAsset={alignInsertImageSlide}
                resolveAssetSrc={resolvePath}
                projectPath={projectPath}
                onCopyRemoteAssetsToProject={handleCopyRemoteAssetsToProject}
                onCopyLocalAssetsToProject={handleCopyLocalAssetsToProject}
                onRefreshRemoteAssetCache={handleRefreshRemoteAssetCache}
                resourceActionBusy={projectResourceActionBusy}
                projectResourceActionReport={projectResourceActionReport}
                copyRemoteAssetsCount={resourceActionAvailability.copyRemoteAssetsCount}
                copyLocalAssetsCount={resourceActionAvailability.copyLocalAssetsCount}
                refreshRemoteAssetCacheCount={resourceActionAvailability.refreshRemoteAssetCacheCount}
              />
            </WorkspaceSidebar>
          </div>
        )}
      </div>

      <PlayerControls 
        key={resolvedAudioPath || 'no-audio'}
        audioPath={resolvedAudioPath}
        audioBlob={desktopAudioBlob}
        onWaveformLoadingChange={setLoadingWaveform}
        waveformSourcePath={desktopLocalAudioSource ? config.audioPath : undefined}
        waveformProjectPath={desktopLocalAudioSource ? projectPath || null : null}
        audioRef={audioRef}
        duration={duration}
        isPlaying={isPlaying}
        loop={loop}
        playbackRate={playbackRate}
        onPlayPause={handlePlayPausePlayer}
        onReset={handleResetPlayer}
        onSeek={handleSeek}
        onLoopChange={setLoop}
        onRateChange={setPlaybackRate}
        isDarkMode={isDarkMode}
        language={language}
        themeColor={themeColor}
        secondaryThemeColor={secondaryThemeColor}
        audioVolume={audioVolume}
        onAudioVolumeChange={handleAudioVolumeChangeTracked}
        waveformZoomLevel={waveformZoomLevel}
        onWaveformZoomLevelChange={handleWaveformZoomLevelChangeTracked}
        exportRangeStart={exportRange.start}
        exportRangeEnd={exportRange.end}
        defaultExportStart={defaultExportRange.start}
        defaultExportEnd={defaultExportRange.end}
        onExportRangeChange={updateExportRange}
        editingSub={editingSub}
        rangeSubtitle={editingSub ?? activePlaybackSubtitle}
        nearbySubtitles={nearbySubtitles}
        backgroundSlides={playerBackgroundSlides}
        onBackgroundSlidesChange={handleBackgroundSlidesChangePlayer}
        onEditingSubChange={handleEditingSubChangePlayer}
        onEditInsertImage={handleEditInsertImagePlayerStable}
        compactMobile={isMobileWebLayout}
      />

      {isMobileWebLayout && (
        <div className="border-t overflow-hidden" style={{ height: isMobileBottomPanelCollapsed ? '44px' : (isMobileBottomPanelExpanded ? '68vh' : `${mobileBottomPanelHeight}px`), minHeight: isMobileBottomPanelCollapsed ? '44px' : '220px', maxHeight: isMobileBottomPanelExpanded ? '78vh' : '560px', borderColor: uiTheme.border, backgroundColor: uiTheme.panelBg }}>
          {!isMobileBottomPanelCollapsed && (
            <div
              className="h-4 cursor-row-resize border-b flex items-center justify-center touch-none select-none"
              onPointerDown={startMobileBottomResizePointer}
              style={{ borderColor: isMobileBottomResizeActive ? `${secondaryThemeColor}66` : uiTheme.border, backgroundColor: isMobileBottomResizeActive ? `${secondaryThemeColor}18` : uiTheme.panelBgElevated }}
              title={t('app.dragHint')}
            >
              <div className="h-1.5 w-14 rounded-full transition-colors" style={{ backgroundColor: isMobileBottomResizeActive ? secondaryThemeColor : `${secondaryThemeColor}66` }} />
              <button
                type="button"
                className="absolute right-2 h-6 w-14 text-[0.625rem] rounded border"
                onClick={(e) => {
                  e.stopPropagation();
                  setIsMobileBottomPanelExpanded((prev) => !prev);
                }}
                style={{ borderColor: uiTheme.border, color: secondaryTextColor, backgroundColor: `${secondaryThemeColor}12` }}
              >
                {isMobileBottomPanelExpanded ? t('common.collapse') : t('common.expand')}
              </button>
            </div>
          )}
          <SettingsPanel
                config={config}
                onConfigChange={handleSettingsConfigChange}
                onConfigAndPresetsChange={handleConfigAndPresetsChange}
                onConfigPreviewChange={applyDebouncedConfigChange}
                audioVizStatus={audioVizStatus}
                audioDuration={duration}
                onHistoryInteractionStart={handleHistoryInteractionStart}
                onHistoryInteractionEnd={handleHistoryInteractionEnd}
            isDarkMode={isDarkMode}
            language={language}
            themeColor={themeColor}
            secondaryThemeColor={secondaryPreset}
            autoSaveProject={autoSaveProject}
            projectAssetsCacheEnabled={projectAssetsCacheEnabled}
            proxy={proxyState}
            onThemeColorChange={handleThemeColorChangeTracked}
            onSecondaryThemeColorChange={handleSecondaryThemeColorChangeTracked}
            onSwapThemeColors={handleSwapThemeColorsTracked}
            onAutoSaveProjectChange={handleAutoSaveProjectChangeStable}
            uiFontScale={uiFontScale}
            onUiFontScaleChange={handleUiFontScaleChangeStable}
            onProjectAssetsCacheEnabledChange={handleProjectAssetsCacheEnabledChangeTracked}
            onProxyChange={handleProxyChangeTracked}
            onLanguageChange={handleLanguageChangeTracked}
            onThemeChange={handleThemeModeChangeTracked}
            settingsPosition={settingsPosition}
            onPositionChange={handlePositionChangeTracked}
            showToast={showToast}
            presets={presets}
            onPresetsChange={handlePresetsChangeTracked}
            annotationPresets={annotationPresets}
            onAnnotationPresetsChange={handleAnnotationPresetsChangeTracked}
            fontPresets={fontPresets}
            onFontPresetsChange={handleFontPresetsChangeTracked}
            onRequestRemoveSpeaker={handleRequestRemoveSpeaker}
            activeTab={activeTab}
            setActiveTab={setActiveTab}
            onSelectImage={handleSelectImage}
                onOpenPresetInStyleManager={openStyleManagerAtPreset}
            showSubtitleTab
            panelCollapsed={isMobileBottomPanelCollapsed}
            onTogglePanelCollapsed={handleToggleMobileBottomPanelStable}
            resolveAssetSrc={resolvePath}
            projectPath={projectPath}
            onCopyRemoteAssetsToProject={handleCopyRemoteAssetsToProject}
            onCopyLocalAssetsToProject={handleCopyLocalAssetsToProject}
            onRefreshRemoteAssetCache={handleRefreshRemoteAssetCache}
            resourceActionBusy={projectResourceActionBusy}
            projectResourceActionReport={projectResourceActionReport}
            copyRemoteAssetsCount={resourceActionAvailability.copyRemoteAssetsCount}
            copyLocalAssetsCount={resourceActionAvailability.copyLocalAssetsCount}
            refreshRemoteAssetCacheCount={resourceActionAvailability.refreshRemoteAssetCacheCount}
            subtitleContent={(
              <div className="h-full min-h-0 flex flex-col">
                <div className="flex-1 min-h-0">
                  <SubtitlePanel
                    subtitles={subtitles}
                    activeSubtitleId={activeSubtitleId}
                    activePlayingSubtitleIds={activePlayingSubtitleIds}
                    isDarkMode={isDarkMode}
                    language={language}
                    themeColor={themeColor}
                    secondaryThemeColor={secondaryThemeColor}
                    speakers={config.speakers}
                    onSeek={handleSeek}
                    resolveAssetSrc={resolvePath}
                    onUpdateSubtitle={handleUpdateSubtitleStable}
                    onDuplicateSubtitle={handleDuplicateSubtitleStable}
                    onDeleteSubtitle={handleDeleteSubtitleStable}
                    onBulkDeleteSubtitles={handleBulkDeleteSubtitlesStable}
                    onBulkUpdateSpeaker={handleBulkUpdateSubtitleSpeakerStable}
                    onBulkUpdateVisibility={handleBulkUpdateSubtitleVisibilityStable}
                    onCreateBubbleSnapshot={handleOpenBubbleSnapshot}
                    editingSub={editingSub}
                    setEditingSub={setEditingSub}
                    compactMode={subtitlePanelCompactMode}
                    onCompactModeChange={handleSubtitlePanelCompactModeChange}
                    projectPath={projectPath}
                    projectAssetsCacheEnabled={projectAssetsCacheEnabled}
                    showToast={showToast}
                  />
                </div>
              </div>
            )}
          />
        </div>
      )}

      <BubbleSnapshotModal
        open={bubbleSnapshotSubtitles.length > 0}
        subtitles={bubbleSnapshotSubtitles}
        speakers={config.speakers}
        chatLayout={config.chatLayout || DEFAULT_PROJECT_CONFIG.chatLayout}
        background={config.background || DEFAULT_PROJECT_CONFIG.background}
        canvasWidth={canvasWidth}
        language={language}
        isDarkMode={isDarkMode}
        themeColor={themeColor}
        secondaryThemeColor={secondaryThemeColor}
        resolveAssetSrc={resolvePath}
        backgroundMode={bubbleSnapshotBackgroundMode}
        onBackgroundModeChange={handleBubbleSnapshotBackgroundModeChange}
        backgroundColor={bubbleSnapshotBackgroundColor}
        onBackgroundColorChange={handleBubbleSnapshotBackgroundColorChange}
        customBackgroundImage={bubbleSnapshotCustomBackgroundImage}
        onCustomBackgroundImageChange={handleBubbleSnapshotCustomBackgroundImageChange}
        backgroundImageSizing={bubbleSnapshotBackgroundImageSizing}
        onBackgroundImageSizingChange={handleBubbleSnapshotBackgroundImageSizingChange}
        tileAlign={bubbleSnapshotTileAlign}
        onTileAlignChange={handleBubbleSnapshotTileAlignChange}
        backgroundBlur={bubbleSnapshotBackgroundBlur}
        onBackgroundBlurChange={handleBubbleSnapshotBackgroundBlurChange}
        backgroundBrightness={bubbleSnapshotBackgroundBrightness}
        onBackgroundBrightnessChange={handleBubbleSnapshotBackgroundBrightnessChange}
        sidePadding={bubbleSnapshotSidePadding}
        onSidePaddingChange={handleBubbleSnapshotSidePaddingChange}
        bubbleMaxWidthPercent={bubbleSnapshotBubbleWidthPercent}
        onBubbleMaxWidthPercentChange={handleBubbleSnapshotBubbleWidthPercentChange}
        exportScale={bubbleSnapshotExportScale}
        onExportScaleChange={handleBubbleSnapshotExportScaleChange}
        onClose={handleCloseBubbleSnapshot}
        showToast={showToast}
      />

      {showExportModal && <ExportModal
         isOpen={showExportModal}
         isDarkMode={isDarkMode}
         language={language}
         themeColor={themeColor}
         secondaryThemeColor={secondaryThemeColor}
         outputPath={exportOutputPath}
         quickSaveDir={quickSavePath}
         rangeStart={exportRange.start}
         rangeEnd={exportRange.end}
         defaultRangeStart={defaultExportRange.start}
         audioEndTime={duration}
         subtitleEndTime={latestSubtitleEnd}
         isExporting={isExporting}
         exportSucceeded={lastExportSucceeded}
         statusMessage={exportStatusMessage}
         renderCacheInfo={renderCacheInfo}
         onCopyRemoteAssetsToProject={handleCopyRemoteAssetsToProject}
         exportQuality={exportQuality}
         exportHardware={exportHardware}
         exportParallelSegments={exportParallelSegments}
         exportFormat={exportFormat}
         exportLogEnabled={exportLogEnabled}
         projectTitle={getProjectFileStem()}
         filenameTemplate={filenameTemplate}
         filenameEditorMode={exportFilenameEditorMode}
         customFilename={customFilename}
          onClose={handleCloseExportModal}
         onCancelExport={handleCancelExport}
         onOutputPathChange={setExportOutputPath}
         onChoosePath={handleChooseExportPath}
         onQuickSave={handleQuickSaveExport}
         onRangeChange={updateExportRange}
         onQualityChange={handleExportQualityChange}
         onHardwareChange={handleExportHardwareChange}
         onExportParallelSegmentsChange={handleExportParallelSegmentsChange}
         onExportFormatChange={handleExportFormatChange}
         onExportLogEnabledChange={handleExportLogEnabledChange}
         onOpenExportLogDirectory={handleOpenExportLogDirectory}
         onFilenameTemplateChange={handleFilenameTemplateChange}
         onFilenameEditorModeChange={handleFilenameEditorModeChange}
         onCustomFilenameChange={handleCustomFilenameChange}
         onStartExport={handleStartExport}
         onRevealOutput={handleRevealExport}
         onClearRenderCache={handleClearRenderCache}
        />}

      {aboutModal}

      {showStyleManager && <StyleManagerModal
        isOpen={showStyleManager}
        isDarkMode={isDarkMode}
        language={language}
        themeColor={themeColorState || (isDarkMode ? DARK_THEME_DEFAULT : LIGHT_THEME_DEFAULT)}
        secondaryThemeColor={secondaryThemeColor}
        speakers={config.speakers || {}}
        subtitleSpeakerIds={subtitles.map(sub => sub.speakerId)}
        fontPresets={fontPresets}
        speakerPresets={presets}
        annotationPresets={annotationPresets}
        projectPath={projectPath}
        projectIdentity={`${projectPath || ''}\u0000${config.projectId || ''}`}
        projectAssetsCacheEnabled={projectAssetsCacheEnabled}
        initialPresetName={styleManagerPresetTarget}
        onSelectImage={handleSelectImage}
        onSpeakerPresetsChange={handlePresetsChangeTracked}
        onAnnotationPresetsChange={handleAnnotationPresetsChangeTracked}
        onSave={handleSaveStyleManager}
        onClose={handleCloseStyleManager}
      />}

      {showAudioLoading ? (
        <Toast placement="bottom" isDarkMode={isDarkMode} themeColor={themeColor} message={t('app.audioLoading')} />
      ) : toastMessage && <Toast isDarkMode={isDarkMode} themeColor={themeColor} message={toastMessage} type={toastType} />}
      {projectResourceCheckModal}
      {unsavedProjectModal}

      {importProjectSettingsDialog && (
        <Dialog aria-label={t('importSettings.title')} onClose={() => setImportProjectSettingsDialog(null)} className="fixed inset-0 z-[120] flex items-center justify-center bg-black/50 backdrop-blur-sm">
          <div className="w-full max-w-2xl rounded-xl border shadow-2xl p-4 space-y-4 max-h-[80vh] overflow-y-auto" style={{ backgroundColor: uiTheme.panelBg, borderColor: uiTheme.border, color: uiTheme.text }}>
             <div className="space-y-1">
               <div className="text-sm font-semibold">{t('importSettings.title')}</div>
               <p className="text-xs" style={{ color: uiTheme.textMuted }}>{t('importSettings.description')}</p>
              <p className="text-xs" style={{ color: secondaryTextColor }}>{t('importSettings.layoutSummary')}</p>
              <div className="text-[0.6875rem] font-mono break-all" style={{ color: uiTheme.textMuted }}>{importProjectSettingsDialog.sourcePath}</div>
            </div>

            <div className="space-y-2 rounded-lg border p-3" style={{ borderColor: uiTheme.border, backgroundColor: uiTheme.panelBgSubtle }}>
              <div className="text-xs font-medium" style={{ color: uiTheme.text }}>{t('importSettings.selectSections')}</div>
              <div className="grid gap-3 md:grid-cols-2 text-xs">
                <div className="rounded-xl border px-3 py-3 space-y-3" style={{ borderColor: uiTheme.border, backgroundColor: uiTheme.panelBg }}>
                  <label className="flex items-start gap-3 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={areAllImportGroupOptionsEnabled(importProjectSettingsDialog.selection.layout)}
                      onChange={(event) => setImportProjectSettingsDialog((prev) => prev ? {
                        ...prev,
                        selection: {
                          ...prev.selection,
                          layout: {
                            dimensions: event.target.checked,
                            fps: event.target.checked,
                            chatLayout: event.target.checked,
                          },
                        },
                      } : prev)}
                      className="mt-0.5 h-4 w-4 rounded border"
                      style={{ accentColor: secondaryThemeColor }}
                    />
                    <div>
                      <div className="text-xs font-medium" style={{ color: uiTheme.text }}>{t('importSettings.sectionLayout')}</div>
                      <div className="text-[0.6875rem] mt-1" style={{ color: uiTheme.textMuted }}>{t('importSettings.sectionLayoutDetail')}</div>
                    </div>
                  </label>
                  <div className="space-y-2 pl-7">
                    {([
                      ['dimensions', t('importSettings.itemDimensions')],
                      ['fps', t('importSettings.itemFps')],
                      ['chatLayout', t('importSettings.itemChatLayout')],
                    ] as const).map(([key, label]) => (
                      <label key={key} className="flex items-center gap-2 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={importProjectSettingsDialog.selection.layout[key]}
                          onChange={(event) => setImportProjectSettingsDialog((prev) => prev ? {
                            ...prev,
                            selection: {
                              ...prev.selection,
                              layout: {
                                ...prev.selection.layout,
                                [key]: event.target.checked,
                              },
                            },
                          } : prev)}
                          className="h-4 w-4 rounded border"
                          style={{ accentColor: secondaryThemeColor }}
                        />
                        <span>{label}</span>
                      </label>
                    ))}
                  </div>
                </div>

                <div className="rounded-xl border px-3 py-3 space-y-3" style={{ borderColor: uiTheme.border, backgroundColor: uiTheme.panelBg }}>
                  <label className="flex items-start gap-3 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={areAllImportGroupOptionsEnabled(importProjectSettingsDialog.selection.background)}
                      onChange={(event) => setImportProjectSettingsDialog((prev) => prev ? {
                        ...prev,
                        selection: {
                          ...prev.selection,
                          background: {
                            image: event.target.checked,
                            fit: event.target.checked,
                            blur: event.target.checked,
                            brightness: event.target.checked,
                          },
                        },
                      } : prev)}
                      className="mt-0.5 h-4 w-4 rounded border"
                      style={{ accentColor: secondaryThemeColor }}
                    />
                    <div>
                      <div className="text-xs font-medium" style={{ color: uiTheme.text }}>{t('importSettings.sectionBackground')}</div>
                      <div className="text-[0.6875rem] mt-1" style={{ color: uiTheme.textMuted }}>{t('importSettings.sectionBackgroundDetail')}</div>
                    </div>
                  </label>
                  <div className="space-y-2 pl-7">
                    {([
                      ['image', t('importSettings.itemBackgroundMedia')],
                      ['fit', t('importSettings.itemBackgroundFit')],
                      ['blur', t('importSettings.itemBackgroundBlur')],
                      ['brightness', t('importSettings.itemBackgroundBrightness')],
                    ] as const).map(([key, label]) => (
                      <label key={key} className="flex items-center gap-2 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={importProjectSettingsDialog.selection.background[key]}
                          onChange={(event) => setImportProjectSettingsDialog((prev) => prev ? {
                            ...prev,
                            selection: {
                              ...prev.selection,
                              background: {
                                ...prev.selection.background,
                                [key]: event.target.checked,
                              },
                            },
                          } : prev)}
                          className="h-4 w-4 rounded border"
                          style={{ accentColor: secondaryThemeColor }}
                        />
                        <span>{label}</span>
                      </label>
                    ))}
                  </div>
                </div>
              </div>
              <label className="flex items-center gap-2 cursor-pointer text-xs font-medium py-1">
                <input
                  type="checkbox"
                  checked={importProjectSettingsDialog.selection.speakers}
                  onChange={({ target: { checked } }) => setImportProjectSettingsDialog((prev) => prev ? {
                    ...prev, selection: { ...prev.selection, speakers: checked },
                  } : prev)}
                  className="h-4 w-4 rounded border"
                  style={{ accentColor: secondaryThemeColor }}
                />
                {t('importSettings.speakers')}
              </label>
              {importProjectSettingsDialog.templates.length > 0 && (
                <div className="rounded-xl border p-3 space-y-2 text-xs" style={{ borderColor: uiTheme.border, backgroundColor: uiTheme.panelBg }}>
                  <div className="font-medium">{t('importSettings.templates')}</div>
                  {importProjectSettingsDialog.templates.map(({ slide, selected, missingImage }, index) => (
                    <label key={index} className={`flex items-center gap-2 py-1 ${missingImage ? 'cursor-not-allowed' : 'cursor-pointer'}`}>
                      <input
                        type="checkbox"
                        disabled={missingImage}
                        checked={selected}
                        onChange={({ target: { checked } }) => setImportProjectSettingsDialog((prev) => prev ? {
                          ...prev,
                          templates: prev.templates.map((item, i) => i === index ? { ...item, selected: checked } : item),
                        } : prev)}
                        className="h-4 w-4 shrink-0 rounded border"
                        style={{ accentColor: secondaryThemeColor }}
                      />
                      <span className="break-all">{slide.name || (slide.type === 'text' ? slide.text : slide.image) || slide.id}</span>
                      {missingImage && <span className="shrink-0" style={{ color: uiTheme.textMuted }}>{t('importSettings.missingImage')}</span>}
                    </label>
                  ))}
                </div>
              )}
            </div>

            {importProjectSettingsDialog.selection.speakers && (importProjectSettingsDialog.conflicts.length > 0 ? (
              <div className="space-y-3">
                <div className="text-xs font-medium" style={{ color: uiTheme.text }}>{t('importSettings.speakerConflicts')}</div>
                {importProjectSettingsDialog.conflicts.map((conflict, index) => (
                  <div key={`${conflict.sourceKey}-${conflict.targetKey}-${index}`} className="rounded-lg border p-3 space-y-2" style={{ borderColor: uiTheme.border, backgroundColor: uiTheme.panelBgSubtle }}>
                    <div className="flex items-center justify-between gap-3">
                      <div>
                        <div className="text-sm font-medium">{conflict.sourceSpeaker?.name || conflict.sourceKey}</div>
                        <div className="text-[0.6875rem]" style={{ color: uiTheme.textMuted }}>
                          {(conflict.existingSpeaker?.name || conflict.targetKey)} {'<-'} {(conflict.sourceSpeaker?.name || conflict.sourceKey)}
                        </div>
                      </div>
                    </div>
                    <div className="text-[0.6875rem]" style={{ color: uiTheme.textMuted }}>
                      {t('importSettings.changedFields', { fields: conflict.changedFields.join(' / ') || t('importSettings.field.style') })}
                    </div>
                    <div className="flex gap-2 flex-wrap">
                      <button
                        type="button"
                        onClick={() => setImportProjectSettingsDialog((prev) => prev ? {
                          ...prev,
                          conflicts: prev.conflicts.map((item, itemIndex) => itemIndex === index ? { ...item, action: 'overwrite' } : item),
                        } : prev)}
                        className="px-3 py-1.5 rounded text-xs border"
                        style={conflict.action === 'overwrite'
                          ? { backgroundColor: secondaryThemeColor, borderColor: secondaryThemeColor, color: '#fff' }
                          : { backgroundColor: uiTheme.panelBg, borderColor: uiTheme.border, color: uiTheme.text }}
                      >
                        {t('common.overwrite')}
                      </button>
                      <button
                        type="button"
                        onClick={() => setImportProjectSettingsDialog((prev) => prev ? {
                          ...prev,
                          conflicts: prev.conflicts.map((item, itemIndex) => itemIndex === index ? { ...item, action: 'duplicate' } : item),
                        } : prev)}
                        className="px-3 py-1.5 rounded text-xs border"
                        style={conflict.action === 'duplicate'
                          ? { backgroundColor: themeColor, borderColor: themeColor, color: '#fff' }
                          : { backgroundColor: uiTheme.panelBg, borderColor: uiTheme.border, color: uiTheme.text }}
                      >
                        {t('common.duplicate')}
                      </button>
                      <button
                        type="button"
                        onClick={() => setImportProjectSettingsDialog((prev) => prev ? {
                          ...prev,
                          conflicts: prev.conflicts.map((item, itemIndex) => itemIndex === index ? { ...item, action: 'skip' } : item),
                        } : prev)}
                        className="px-3 py-1.5 rounded text-xs border"
                        style={conflict.action === 'skip'
                          ? { backgroundColor: uiTheme.panelBgElevated, borderColor: uiTheme.border, color: secondaryTextColor }
                          : { backgroundColor: uiTheme.panelBg, borderColor: uiTheme.border, color: uiTheme.text }}
                      >
                        {t('common.skipSpeaker')}
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            ) : (
              <div className="text-xs" style={{ color: uiTheme.textMuted }}>{t('importSettings.noSpeakerConflicts')}</div>
            ))}

            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={cancelImportProjectSettings}
                className="px-3 py-1.5 rounded text-sm"
                style={{ backgroundColor: uiTheme.panelBgSubtle, color: uiTheme.textMuted }}
              >
                {t('common.cancel')}
              </button>
              <button
                type="button"
                onClick={() => applyImportedProjectSettings(importProjectSettingsDialog)}
                disabled={!canImportSettings}
                className="px-3 py-1.5 rounded text-sm text-white disabled:opacity-50 disabled:cursor-not-allowed"
                style={{ backgroundColor: secondaryThemeColor }}
              >
                {t('common.import')}
              </button>
            </div>
          </div>
        </Dialog>
      )}

      {speakerReplaceDialog && (
        <Dialog aria-label={t('action.replaceSpeaker')} onClose={() => setSpeakerReplaceDialog(null)} className="fixed inset-0 z-[120] flex items-center justify-center bg-black/50 backdrop-blur-sm">
          <div className="w-full max-w-md rounded-xl border shadow-2xl p-4 space-y-4" style={{ backgroundColor: uiTheme.panelBg, borderColor: uiTheme.border, color: uiTheme.text }}>
            <div className="text-sm font-semibold">{t('speakers.bulkReassignTitle')}</div>
            <p className="text-xs" style={{ color: uiTheme.textMuted }}>
              {t('speakers.bulkReassignConfirm', {
                speaker: config.speakers?.[speakerReplaceDialog.speakerKey]?.name || speakerReplaceDialog.speakerKey,
                count: speakerReplaceDialog.affectedCount
              })}
            </p>
            <select
              value={speakerReplaceDialog.replacementKey}
              onChange={(e) => setSpeakerReplaceDialog((prev) => (prev ? { ...prev, replacementKey: e.target.value } : prev))}
              className="w-full border rounded px-2 py-2 text-sm focus:outline-none"
              style={{ backgroundColor: uiTheme.inputBg, borderColor: uiTheme.border, color: uiTheme.text }}
            >
              {Object.keys(config.speakers || {})
                .filter((key) => key !== speakerReplaceDialog.speakerKey && config.speakers[key]?.type !== 'annotation')
                .map((key) => (
                  <option key={key} value={key}>{config.speakers[key]?.name || key}</option>
                ))}
            </select>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setSpeakerReplaceDialog(null)}
                className="px-3 py-1.5 rounded text-sm"
                style={{ backgroundColor: uiTheme.panelBgSubtle, color: uiTheme.textMuted }}
              >
                {t('common.cancel')}
              </button>
              <button
                type="button"
                onClick={confirmRemoveSpeakerWithReplacement}
                className="px-3 py-1.5 rounded text-sm text-white"
                style={{ backgroundColor: secondaryThemeColor }}
              >
                {t('common.confirm')}
              </button>
            </div>
          </div>
        </Dialog>
      )}

      {importAssData && (
        <AssImportModal 
          assPath={importAssData.path}
          assContent={importAssData.content}
          existingPresets={presets}
          existingAnnotationPresets={annotationPresets}
          isDarkMode={isDarkMode}
          language={language}
          themeColor={themeColor}
          secondaryThemeColor={secondaryThemeColor}
          onCancel={() => { setImportAssData(null); setImportAssDataIncremental(false); }}
          onConfirm={async (path, newSpeakers, importedPresets, importedAnnotationPresets) => {
            const pendingImport = importAssData;
            if (!pendingImport || !isProjectLifecycleCurrent(pendingImport.lifecycle) || getHistory().revision !== pendingImport.revision) {
              setImportAssData(null);
              setImportAssDataIncremental(false);
              return;
            }
            const sanitizedContent = sanitizeImportedAssContent(pendingImport.content);
            const isIncremental = importAssDataIncremental;
            const existingContent = isIncremental ? getProjectConfig().content : [];
            setImportAssDataIncremental(false);

            pushHistorySnapshot();
            setConfig((prev: any) => {
              const existingSpeakers = { ...(prev?.speakers || {}) };
              const nextSpeakers = { ...existingSpeakers };
              const importedEntries = Object.entries(newSpeakers || {}) as Array<[string, any]>;

              const findMatchingExistingSpeakerId = (incomingSpeaker: any) => {
                const incomingActor = String(incomingSpeaker?.assActorName || '').trim();
                const incomingStyle = String(incomingSpeaker?.assStyleName || '').trim();
                const incomingName = String(incomingSpeaker?.name || '').trim();

                return Object.entries(nextSpeakers).find(([, existingSpeaker]: [string, any]) => {
                  const existingActor = String(existingSpeaker?.assActorName || '').trim();
                  const existingStyle = String(existingSpeaker?.assStyleName || '').trim();
                  const existingName = String(existingSpeaker?.name || '').trim();

                  if (incomingStyle && existingStyle && incomingStyle === existingStyle) {
                    if (!incomingActor || !existingActor || incomingActor === existingActor) {
                      return true;
                    }
                  }

                  if (incomingActor && existingActor && incomingActor === existingActor) {
                    if (!incomingStyle || !existingStyle || incomingStyle === existingStyle) {
                      return true;
                    }
                  }

                  return incomingName && existingName && incomingName === existingName;
                })?.[0] || null;
              };

              const allocateSpeakerId = (preferredId: string) => {
                if (!nextSpeakers[preferredId]) {
                  return preferredId;
                }
                if (/^[A-Z]$/.test(preferredId)) {
                  for (let charCode = 65; charCode <= 90; charCode += 1) {
                    const candidate = String.fromCharCode(charCode);
                    if (!nextSpeakers[candidate]) {
                      return candidate;
                    }
                  }
                }
                let counter = 2;
                let candidate = `${preferredId}_${counter}`;
                while (nextSpeakers[candidate]) {
                  counter += 1;
                  candidate = `${preferredId}_${counter}`;
                }
                return candidate;
              };

              importedEntries.forEach(([speakerId, speaker]) => {
                if (!speaker) {
                  return;
                }
                if (speakerId === 'ANNOTATION') {
                  nextSpeakers.ANNOTATION = {
                    ...(nextSpeakers.ANNOTATION || DEFAULT_PROJECT_CONFIG.speakers.ANNOTATION),
                    ...speaker,
                    preset: speaker?.preset ?? nextSpeakers.ANNOTATION?.preset ?? prev?.speakers?.ANNOTATION?.preset,
                  };
                  return;
                }

                const matchedExistingSpeakerId = findMatchingExistingSpeakerId(speaker);
                if (matchedExistingSpeakerId) {
                  nextSpeakers[matchedExistingSpeakerId] = {
                    ...nextSpeakers[matchedExistingSpeakerId],
                    ...speaker,
                    preset: speaker?.preset ?? nextSpeakers[matchedExistingSpeakerId]?.preset,
                  };
                  return;
                }

                const allocatedSpeakerId = allocateSpeakerId(speakerId);
                nextSpeakers[allocatedSpeakerId] = {
                  ...speaker,
                  preset: speaker?.preset ?? prev?.speakers?.[allocatedSpeakerId]?.preset
                };
              });

              if (!nextSpeakers.ANNOTATION) {
                nextSpeakers.ANNOTATION = prev?.speakers?.ANNOTATION || { ...DEFAULT_PROJECT_CONFIG.speakers.ANNOTATION, name: t('defaults.annotationSpeaker') };
              }

              const mergedContent = isIncremental
                ? [...existingContent, ...buildPlainSubtitleProjectContent(parseAssDialogueLines(sanitizedContent), nextSpeakers)]
                : [];

              return {
                ...prev,
                subtitleFormat: 'ass',
                assPath: isIncremental ? '' : path,
                content: mergedContent,
                speakers: nextSpeakers
              };
            });
            if (importedPresets && Object.keys(importedPresets).length > 0) {
              setPresets((prev: Record<string, any>) => ({
                ...prev,
                ...importedPresets
              }));
            }
            if (importedAnnotationPresets && Object.keys(importedAnnotationPresets).length > 0) {
              setAnnotationPresets((prev: Record<string, any>) => ({
                ...prev,
                ...importedAnnotationPresets
              }));
            }
            setWebAssContent(sanitizedContent);
            markProjectDirty();
            setImportAssData(null);
            showToast(t('app.subtitleImported'));
          }}
        />
      )}

      {isDragOver && (
          <div className="absolute inset-0 z-[140] backdrop-blur-sm border-2 border-dashed flex items-center justify-center pointer-events-none" style={{ backgroundColor: uiTheme.accentSoft, borderColor: uiTheme.accentBorder }}>
            <div className="px-6 py-4 rounded-2xl text-sm font-medium shadow-xl" style={{ color: themeColor, border: `1px solid ${uiTheme.accentBorder}`, backgroundColor: isDarkMode ? uiTheme.panelBgElevated : uiTheme.panelBg }}>
              {t('app.dropHint')}
            </div>
          </div>
      )}

    </div>
  );
}

export default App;
