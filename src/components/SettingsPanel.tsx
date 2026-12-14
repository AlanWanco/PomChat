import type { ToastType } from './ui/Toast';
import { handleAvatarError } from '../utils/avatarFallback';
import { NumberInput } from './ui/NumberInput';
import { parseTimeInput } from '../utils/timeInput';
/* eslint-disable @typescript-eslint/no-explicit-any */
import { memo, useState, useEffect, useLayoutEffect, useMemo, useRef, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { Settings, Image as ImageIcon, Users, Save, Moon, Sun, Trash2, Plus, X, Check, ArrowLeftRight, LayoutTemplate, Type, Box, Layout, FolderOpen, Clock3, Pencil, Copy, Eye, EyeOff, SkipForward, User, AudioLines } from 'lucide-react';
import { translate, type Language } from '../i18n';
import { createThemeTokens } from '../theme';
import { Tooltip } from './ui/Tooltip';
import { FONT_FILE_EXTENSIONS, createFontPresetFamilyName, formatFontFamilyValue, isSupportedFontFile, replaceFontPresetFamilyReferences, type FontPresetMap } from '../fontPresets';

import { BiliupDirectorySettings } from './BiliupModal';
import { handleUndoablePathPaste } from '../utils/undoablePathPaste';
import type { BackgroundSlideItem } from '../remotion/types';
import {
  AUDIO_VIZ_DEFAULT_ALIGNMENT,
  AUDIO_VIZ_DEFAULT_COLOR,
  AUDIO_VIZ_DEFAULT_COLORS,
  AUDIO_VIZ_DEFAULT_MODE,
  AUDIO_VIZ_MAX_COLORS,
  AUDIO_VIZ_MIN_COLORS,
  getAudioVizBaseSize,
} from '../remotion/audioVizLayout';
import { AUDIO_VIZ_BAR_LIMITS, AUDIO_VIZ_GAIN_LIMITS, AUDIO_VIZ_SMOOTHING_LIMITS } from '../remotion/audioVizGrid';

const EMPTY_BACKGROUND_SLIDES: BackgroundSlideItem[] = [];

type AudioVizStatus = 'idle' | 'analyzing' | 'ready' | 'unavailable';

/** Shared by the add button and the property panel so new assets stay consistent. */
const createAudioVizSlideDefaults = (canvasWidth: number) => {
  const size = getAudioVizBaseSize({}, canvasWidth);
  return {
    audioVizMode: AUDIO_VIZ_DEFAULT_MODE,
    audioVizColorMode: 'solid' as const,
    audioVizColor: AUDIO_VIZ_DEFAULT_COLOR,
    audioVizColors: [...AUDIO_VIZ_DEFAULT_COLORS],
    audioVizCornerStyle: 'rounded' as const,
    audioVizAlignment: AUDIO_VIZ_DEFAULT_ALIGNMENT,
    audioVizBars: 48,
    audioVizGain: 5,
    audioVizSmoothing: 0.04,
    audioVizWidth: size.width,
    audioVizHeight: size.height,
    // Bars are a graphic element: the project background blur would smear them.
    inheritBackgroundFilters: false,
  };
};

const FONT_OPTIONS = [
  { label: 'System UI', value: 'system-ui' },
  { label: 'Segoe UI', value: '"Segoe UI", sans-serif' },
  { label: 'PingFang SC', value: '"PingFang SC", "Microsoft YaHei", sans-serif' },
  { label: 'Microsoft YaHei', value: '"Microsoft YaHei", sans-serif' },
  { label: 'Noto Sans SC', value: '"Noto Sans SC", "PingFang SC", sans-serif' },
  { label: 'Helvetica Neue', value: '"Helvetica Neue", Helvetica, Arial, sans-serif' },
  { label: 'Arial', value: 'Arial, sans-serif' },
  { label: 'Georgia', value: 'Georgia, serif' },
  { label: 'Times New Roman', value: '"Times New Roman", Times, "Microsoft YaHei", "PingFang SC", "Noto Sans SC", sans-serif' },
  { label: 'JetBrains Mono', value: '"JetBrains Mono", "SFMono-Regular", Menlo, monospace' },
  { label: 'Monospace UI', value: 'ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace' }
];

interface SettingsPanelProps {
  config: any;
  onConfigChange: (newConfig: any) => void;
  onHistoryInteractionStart?: () => void;
  onHistoryInteractionEnd?: () => void;
  onConfigAndPresetsChange?: (newConfig: any, updates: { presets?: Record<string, any>; annotationPresets?: Record<string, any>; fontPresets?: FontPresetMap }) => void;
  onConfigPreviewChange?: (newConfig: any, controlKey?: string) => void;
  isDarkMode: boolean;
  language: Language;
  themeColor: string;
  secondaryThemeColor: string;
  autoSaveProject: boolean;
  uiFontScale: number;
  proxy: string;
  onThemeColorChange: (color: string) => void;
  onSecondaryThemeColorChange: (color: string) => void;
  onAutoSaveProjectChange: (enabled: boolean) => void;
  onUiFontScaleChange: (scale: number) => void;
  onProjectAssetsCacheEnabledChange: (enabled: boolean) => void;
  onProxyChange: (proxy: string) => void;
  onLanguageChange: (language: Language) => void;
  onThemeChange: (isDark: boolean) => void;
  settingsPosition: 'left' | 'right';
  onPositionChange?: (pos: 'left' | 'right') => void;
  onClose: () => void;
  onSave: () => void;
  showToast: (msg: string, type?: ToastType) => void;
  presets: Record<string, any>;
  onPresetsChange: (presets: Record<string, any>) => void;
  annotationPresets: Record<string, any>;
  onAnnotationPresetsChange: (presets: Record<string, any>) => void;
  fontPresets: FontPresetMap;
  onFontPresetsChange: (presets: FontPresetMap) => void;
  activeTab: 'subtitle' | 'global' | 'project' | 'speakers' | 'assets';
  setActiveTab: (tab: 'subtitle' | 'global' | 'project' | 'speakers' | 'assets') => void;
  onSelectImage?: () => Promise<string | null>;
  onRequestRemoveSpeaker?: (speakerKey: string) => void;
  onOpenPresetInStyleManager?: (presetName: string) => void;
  globalOnly?: boolean;
  showSubtitleTab?: boolean;
  subtitleContent?: ReactNode;
  compactHeader?: boolean;
  hideHeaderTitle?: boolean;
  hideHeaderSave?: boolean;
  hideHeader?: boolean;
  panelCollapsed?: boolean;
  onTogglePanelCollapsed?: () => void;
  onSeek?: (time: number) => void;
  currentTime?: number;
  getCurrentTime?: () => number;
  activeInsertImageId?: string | null;
  focusInsertImageSettingsKey?: number;
  onActiveInsertImageChange?: (id: string | null) => void;
  audioVizStatus?: AudioVizStatus;
  audioDuration?: number;
  onEditInsertImage?: (id: string) => void;
  onAlignInsertAsset?: (mode: 'center-horizontal' | 'center-vertical' | 'align-left' | 'align-right' | 'align-top' | 'align-bottom') => void;
  resolveAssetSrc?: (src?: string) => string | undefined;
  projectPath?: string | null;
  projectAssetsCacheEnabled: boolean;
  onCopyRemoteAssetsToProject?: () => void | Promise<void>;
  onCopyLocalAssetsToProject?: () => void | Promise<void>;
  onRefreshRemoteAssetCache?: () => void | Promise<void>;
  resourceActionBusy?: 'remote-copy' | 'local-copy' | 'refresh' | null;
  projectResourceActionReport?: { title: string; items: string[] } | null;
  copyRemoteAssetsCount?: number;
  copyLocalAssetsCount?: number;
  refreshRemoteAssetCacheCount?: number;
}


export const SettingsPanel = memo(function SettingsPanel({ 
  config, onConfigChange, onConfigPreviewChange, onHistoryInteractionStart, onHistoryInteractionEnd, onConfigAndPresetsChange,
  isDarkMode, language, themeColor, secondaryThemeColor, autoSaveProject, uiFontScale, proxy, onThemeColorChange, onSecondaryThemeColorChange, onAutoSaveProjectChange, onUiFontScaleChange, onProxyChange, onLanguageChange, onThemeChange, 
  onProjectAssetsCacheEnabledChange,
  onClose, onSave, showToast, presets, onPresetsChange, activeTab, setActiveTab,
  annotationPresets, onAnnotationPresetsChange,
  fontPresets, onFontPresetsChange,
  onSelectImage, onRequestRemoveSpeaker, onOpenPresetInStyleManager, globalOnly = false, showSubtitleTab = false, subtitleContent = null,
  compactHeader = false, hideHeaderTitle = false, hideHeaderSave = false,
  hideHeader = false,
  panelCollapsed = false, onTogglePanelCollapsed,
  onSeek,
  currentTime = 0,
  getCurrentTime,
  activeInsertImageId,
  focusInsertImageSettingsKey = 0,
  onActiveInsertImageChange,
  audioVizStatus = 'idle',
  audioDuration = 0,
  onEditInsertImage,
  onAlignInsertAsset,
  resolveAssetSrc,
  projectPath = null,
  projectAssetsCacheEnabled,
  onCopyRemoteAssetsToProject,
  onCopyLocalAssetsToProject,
  onRefreshRemoteAssetCache,
  resourceActionBusy = null,
  projectResourceActionReport = null,
  copyRemoteAssetsCount = 0,
  copyLocalAssetsCount = 0,
  refreshRemoteAssetCacheCount = 0,
}: SettingsPanelProps) {
  const readCurrentTime = () => (getCurrentTime ? getCurrentTime() : currentTime);
  const t = (key: string, vars?: Record<string, string | number>) => translate(language, key, vars);
  const uiTheme = createThemeTokens(themeColor, isDarkMode);
  const projectIdentity = `${projectPath || ''}\u0000${config?.projectId || ''}`;
  const projectIdentityRef = useRef(projectIdentity);
  const currentConfigRef = useRef(config);
  useLayoutEffect(() => {
    projectIdentityRef.current = projectIdentity;
    currentConfigRef.current = config;
  }, [config, projectIdentity]);
  const toFsPreviewPath = (localPath: string) => {
    const normalized = localPath.replace(/\\/g, '/');

    if (/^[a-zA-Z]:\//.test(normalized)) {
      const [drive, ...segments] = normalized.split('/');
      return `/@fs/${drive}/${segments.map((segment) => encodeURIComponent(segment)).join('/')}`;
    }

    if (normalized.startsWith('//')) {
      const [host, ...segments] = normalized.replace(/^\/\//, '').split('/');
      return `/@fs//${host}/${segments.map((segment) => encodeURIComponent(segment)).join('/')}`;
    }

    const segments = normalized.split('/');
    return `/@fs${segments.map((segment, index) => (index === 0 ? segment : `/${encodeURIComponent(segment)}`)).join('')}`;
  };

  const toFilePreviewPath = (localPath: string) => {
    const normalized = localPath.replace(/\\/g, '/');
    if (/^[a-zA-Z]:\//.test(normalized)) {
      const [drive, ...segments] = normalized.split('/');
      return `file:///${drive}/${segments.map((s) => encodeURIComponent(s)).join('/')}`;
    }
    if (normalized.startsWith('//')) {
      const [host, ...segments] = normalized.replace(/^\/\//, '').split('/');
      return `file://${host}/${segments.map((s) => encodeURIComponent(s)).join('/')}`;
    }
    const segments = normalized.split('/');
    return `file://${segments.map((s, i) => (i === 0 ? s : encodeURIComponent(s))).join('/')}`;
  };

  const resolveLocalPreviewPath = (path: string | undefined) => {
    if (!path) return path;
    const useFilePreviewPath = typeof window !== 'undefined' && Boolean((window as any).electron);
    const resolveAbs = (p: string) => useFilePreviewPath ? toFilePreviewPath(p) : toFsPreviewPath(p);
    if (/^(https?:)?\/\//i.test(path) || path.startsWith('data:') || path.startsWith('blob:')) return path;
    if (path.startsWith('file://')) {
      try {
        const url = new URL(path);
        const host = url.host ? `//${url.host}` : '';
        const pathname = decodeURIComponent(url.pathname);
        const normalizedPath = /^\/[a-zA-Z]:\//.test(pathname) ? pathname.slice(1) : pathname;
        return resolveAbs(`${host}${normalizedPath}`);
      } catch {
        return resolveAbs(path.replace(/^file:\/\/?/, '/'));
      }
    }
    if (/^www\./i.test(path)) return `https://${path}`;
    if (/^[a-zA-Z]:[\\/]/.test(path) || path.startsWith('\\\\')) return resolveAbs(path);
    if (path.startsWith('/') && !path.startsWith('/projects/') && !path.startsWith('/assets/')) return resolveAbs(path);
    if (path.startsWith('/')) return path;
    if (!projectPath || projectPath === 'web-demo') return `/${path}`;
    try {
      const normalizedBasePath = projectPath.replace(/\\/g, '/');
      const baseSegments = normalizedBasePath.split('/');
      baseSegments.pop();
      path.replace(/\\/g, '/').split('/').forEach((segment) => {
        if (!segment || segment === '.') return;
        if (segment === '..') {
          if (baseSegments.length > 1 || !/^[a-zA-Z]:$/.test(baseSegments[0] || '')) baseSegments.pop();
          return;
        }
        baseSegments.push(segment);
      });
      return resolveAbs(baseSegments.join('/'));
    } catch { return `/${path}`; }
  };
  const loadAssetNaturalSize = (path: string) => new Promise<{ width: number; height: number } | null>((resolve) => {
    const previewSrc = resolveAssetSrc ? (resolveAssetSrc(path) || path) : (resolveLocalPreviewPath(path) || path);
    if (/\.(mp4|webm|mov|mkv)(\?|$)/i.test(path)) {
      const video = document.createElement('video');
      video.preload = 'metadata';
      video.onloadedmetadata = () => {
        resolve({ width: video.videoWidth, height: video.videoHeight });
      };
      video.onerror = () => resolve(null);
      video.src = previewSrc;
      return;
    }

    const image = new Image();
    image.onload = () => resolve({ width: image.naturalWidth, height: image.naturalHeight });
    image.onerror = () => resolve(null);
    image.src = previewSrc;
  });
  const [presetPromptKey, setPresetPromptKey] = useState<string | null>(null);
  const [presetPromptMode, setPresetPromptMode] = useState<'save' | 'rename'>('save');
  const [presetNameInput, setPresetNameInput] = useState("");
  const [activeFontPresetId, setActiveFontPresetId] = useState<string>('');
  const [fontPresetNameDraft, setFontPresetNameDraft] = useState('');
  const [activeSpeakerTab, setActiveSpeakerTab] = useState<string | null>(null);
  const [speakerSubTab, setSpeakerSubTab] = useState<'speakers' | 'annotation'>('speakers');
  const [activeBackgroundSlideTab, setActiveBackgroundSlideTab] = useState<string | null>(activeInsertImageId || null);
  const [hoveredLayerPreview, setHoveredLayerPreview] = useState<{ type: 'image' | 'text'; image?: string; text?: string; textColor?: string; fontFamily?: string; fontSize?: number; fontWeight?: string; x: number; y: number } | null>(null);
  const [draggingBackgroundSlideId, setDraggingBackgroundSlideId] = useState<string | null>(null);
  const [measuredSettingsSection, setMeasuredSettingsSection] = useState<string>('');
  const [hoveredSettingsSection, setHoveredSettingsSection] = useState<string>('');
  const [lastResourceActionReport, setLastResourceActionReport] = useState(projectResourceActionReport);
  const [localResourceActionReport, setLocalResourceActionReport] = useState(projectResourceActionReport);
  const backgroundSectionHeaderRef = useRef<HTMLDivElement | null>(null);
  const backgroundSlideTabsRef = useRef<HTMLDivElement | null>(null);
  const scrollContainerRef = useRef<HTMLDivElement | null>(null);
  const settingsSectionRefs = useRef<Record<string, HTMLDivElement | null>>({});
  const [pendingScrollSlideId, setPendingScrollSlideId] = useState<string | null>(null);

  const scrollSlideTabIntoView = (slideId: string) => {
    const tabsContainer = backgroundSlideTabsRef.current;
    if (!tabsContainer) {
      return;
    }

    const target = tabsContainer.querySelector<HTMLElement>(`[data-slide-tab-id="${slideId}"]`);
    if (!target) {
      return;
    }

    const targetCenter = target.offsetLeft + target.offsetWidth / 2;
    const desiredScrollLeft = Math.max(0, targetCenter - tabsContainer.clientWidth / 2);
    tabsContainer.scrollTo({ left: desiredScrollLeft, behavior: 'smooth' });
  };
  // Freeze the display order only for the duration of a drag.
  const [dragTabOrderIds, setDragTabOrderIds] = useState<string[]>([]);
  const speakerKeys = Object.keys(config.speakers).filter((key) => config.speakers[key]?.type !== 'annotation');
  const currentSpeakerTab = activeSpeakerTab && speakerKeys.includes(activeSpeakerTab) ? activeSpeakerTab : (speakerKeys[0] || null);
  const backgroundSlides: BackgroundSlideItem[] = Array.isArray(config.background?.slides)
    ? config.background.slides as BackgroundSlideItem[]
    : EMPTY_BACKGROUND_SLIDES;
  const projectJumpSections = [
    { id: 'project-layout', label: t('project.layout') },
    { id: 'project-avatar', label: t('project.avatarSettings') },
    { id: 'project-timestamp', label: t('project.timestampStyle') },
    { id: 'project-animation', label: t('project.animationStyle') },
    { id: 'project-background', label: t('project.background') },
  ];
  const speakerJumpSections = [
    { id: 'speaker-basic', label: t('speakers.title') },
    { id: 'speaker-pose', label: '气泡位置' },
    { id: 'speaker-typography', label: t('speakers.typography') },
    { id: 'speaker-name', label: t('speakers.name') },
    { id: 'speaker-colors', label: t('speakers.colors') },
    { id: 'speaker-border', label: t('speakers.border') },
    { id: 'speaker-layout', label: t('speakers.layout') },
  ];
  const visibleSettingsSections = activeTab === 'project'
    ? projectJumpSections
    : activeTab === 'speakers' && speakerSubTab === 'speakers' && currentSpeakerTab
      ? speakerJumpSections
      : [];
  const visibleSettingsSectionIds = visibleSettingsSections.map((section) => section.id).join('|');
  const activeSettingsSection = visibleSettingsSections.some((section) => section.id === measuredSettingsSection)
    ? measuredSettingsSection
    : '';
  const floatingNavTop = hideHeader ? 64 : compactHeader ? 108 : 120;

  // A new completed report replaces the local pending message. A null report
  // retains the last displayed result, as before; ordinary renders never reset it.
  if (lastResourceActionReport !== projectResourceActionReport) {
    setLastResourceActionReport(projectResourceActionReport);
    if (projectResourceActionReport) setLocalResourceActionReport(projectResourceActionReport);
  }

  const runResourceAction = (runner: (() => void | Promise<void>) | undefined, pendingLabel: string) => {
    setLocalResourceActionReport({ title: pendingLabel, items: [] });
    if (!runner) {
      setLocalResourceActionReport({ title: t('global.resourceActionUnavailable'), items: [] });
      return;
    }
    void runner();
  };
  const renderResourceActionLabel = (label: string, count: number) => (
    <span className="flex items-center justify-between gap-3">
      <span>{label}</span>
      <span
        className="inline-flex min-w-[1.75rem] items-center justify-center rounded-full px-2 py-0.5 text-[0.6875rem] font-medium tabular-nums"
        style={{
          backgroundColor: count > 0 ? `${secondaryThemeColor}22` : uiTheme.panelBgSubtle,
          border: `1px solid ${count > 0 ? `${secondaryThemeColor}44` : uiTheme.border}`,
          color: count > 0 ? secondaryThemeColor : uiTheme.textMuted,
          boxShadow: count > 0 ? `0 4px 14px ${secondaryThemeColor}1f` : 'none',
        }}
      >
        {count}
      </span>
    </span>
  );

  const registerSettingsSection = (id: string) => (node: HTMLDivElement | null) => {
    settingsSectionRefs.current[id] = node;
  };

  const scrollToSettingsSection = (id: string) => {
    const target = settingsSectionRefs.current[id];
    if (!target) return;
    setMeasuredSettingsSection(id);
    target.scrollIntoView({ behavior: 'smooth', block: 'start' });
  };

  useEffect(() => {
    const sectionIds = visibleSettingsSectionIds ? visibleSettingsSectionIds.split('|') : [];
    if (sectionIds.length === 0) return;

    const updateActiveSection = () => {
      const container = scrollContainerRef.current;
      if (!container) return;

      const containerTop = container.getBoundingClientRect().top;
      let nextActive = sectionIds[0] || '';

      for (const sectionId of sectionIds) {
        const node = settingsSectionRefs.current[sectionId];
        if (!node) continue;
        const offsetTop = node.getBoundingClientRect().top - containerTop;
        if (offsetTop <= 120) {
          nextActive = sectionId;
        } else {
          break;
        }
      }

      setMeasuredSettingsSection((prev) => (prev === nextActive ? prev : nextActive));
    };

    updateActiveSection();
    const container = scrollContainerRef.current;
    container?.addEventListener('scroll', updateActiveSection, { passive: true });
    window.addEventListener('resize', updateActiveSection);
    return () => {
      container?.removeEventListener('scroll', updateActiveSection);
      window.removeEventListener('resize', updateActiveSection);
    };
  }, [currentSpeakerTab, visibleSettingsSectionIds]);

  const layerOrderedTabIds = useMemo(() => [
    ...backgroundSlides
      .filter((slide) => slide.layer === 'overlay')
      .sort((a, b) => (b.overlayOrder ?? 0) - (a.overlayOrder ?? 0)),
    ...backgroundSlides
      .filter((slide) => (slide.layer || 'background') === 'background')
      .sort((a, b) => (b.backgroundOrder ?? 0) - (a.backgroundOrder ?? 0)),
  ].map((slide) => slide.id), [backgroundSlides]);
  const tabOrderIds = draggingBackgroundSlideId ? dragTabOrderIds : layerOrderedTabIds;
  const tabOrderedSlides = useMemo(() => tabOrderIds.length > 0
    ? tabOrderIds.map((id) => backgroundSlides.find((slide) => slide.id === id))
      .filter((slide): slide is BackgroundSlideItem => Boolean(slide))
    : backgroundSlides, [backgroundSlides, tabOrderIds]);

  // Only a changed, non-empty parent selection overrides a locally selected tab.
  // Clearing the preview selection must keep the last settings tab open.
  const [lastActiveInsertImageId, setLastActiveInsertImageId] = useState(activeInsertImageId);
  if (lastActiveInsertImageId !== activeInsertImageId) {
    setLastActiveInsertImageId(activeInsertImageId);
    if (activeInsertImageId) setActiveBackgroundSlideTab(activeInsertImageId);
  }

  const currentBackgroundSlide = activeBackgroundSlideTab
    ? backgroundSlides.find((slide: any) => slide.id === activeBackgroundSlideTab) || null
    : (tabOrderedSlides[0] || null);

  useEffect(() => {
    if (activeTab !== 'assets' || panelCollapsed || !pendingScrollSlideId || !backgroundSlideTabsRef.current) {
      return;
    }

    const frame = window.requestAnimationFrame(() => {
      backgroundSectionHeaderRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
      scrollSlideTabIntoView(pendingScrollSlideId);
      setPendingScrollSlideId(null);
    });

    return () => window.cancelAnimationFrame(frame);
  }, [activeTab, panelCollapsed, pendingScrollSlideId, tabOrderedSlides]);

  useEffect(() => {
    if (!focusInsertImageSettingsKey || activeTab !== 'assets' || !activeInsertImageId || !backgroundSectionHeaderRef.current) {
      return;
    }

    backgroundSectionHeaderRef.current.scrollIntoView({ behavior: 'smooth', block: 'start' });
    // The selection has already been reconciled for this commit. Scroll after
    // layout without copying the parent's focus request into local state.
    const frame = window.requestAnimationFrame(() => {
      backgroundSectionHeaderRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
      scrollSlideTabIntoView(activeInsertImageId);
    });
    return () => window.cancelAnimationFrame(frame);
  }, [activeInsertImageId, activeTab, focusInsertImageSettingsKey]);

  useEffect(() => {
    if (globalOnly && activeTab !== 'global') {
      setActiveTab('global');
    }
  }, [globalOnly, activeTab, setActiveTab]);

  useEffect(() => {
    if (!showSubtitleTab && activeTab === 'subtitle') {
      setActiveTab('global');
    }
  }, [showSubtitleTab, activeTab, setActiveTab]);

  const updateConfig = (key: string, value: any) => {
    onConfigChange({ ...config, [key]: value });
  };

  const updateBackground = (key: string, value: any) => {
    onConfigChange({
      ...config,
      background: { ...config.background, [key]: value }
    });
  };

  const previewBackground = (key: string, value: any) => {
    (onConfigPreviewChange || onConfigChange)({
      ...config,
      background: { ...config.background, [key]: value }
    }, `background.${key}`);
  };

  const updateBackgroundSlides = (slides: any[]) => {
    onConfigChange({
      ...config,
      background: { ...config.background, slides }
    });
  };

  const updateBackgroundSlide = (slideId: string, updater: (slide: any, index: number) => any) => {
    const nextSlides = backgroundSlides.map((slide: any, index: number) => slide.id === slideId ? updater(slide, index) : slide);
    updateBackgroundSlides(nextSlides);
  };

  const addBackgroundSlide = (type: 'image' | 'text' | 'audio-viz' = 'image') => {
    const nextIndex = backgroundSlides.length + 1;
    const defaultStart = Math.max(0, Number(readCurrentTime().toFixed(2)));
    const defaultEnd = Number((defaultStart + 30).toFixed(2));
    const maxBackgroundOrder = Math.max(-1, ...backgroundSlides.filter((item: any) => item.layer === 'background').map((item: any) => item.backgroundOrder ?? 0));
    const maxOverlayOrder = Math.max(-1, ...backgroundSlides.filter((item: any) => item.layer !== 'background').map((item: any) => item.overlayOrder ?? 0));
    const isAudioViz = type === 'audio-viz';
    // A visualization normally covers the whole episode and sits behind the chat.
    const fallbackAudioEnd = audioDuration > 0 ? Number(audioDuration.toFixed(2)) : defaultEnd;
    const slide = {
      id: `slide-${Date.now()}`,
      type,
      name: type === 'text'
        ? `${t('project.assetTypeText')}${nextIndex}`
        : type === 'audio-viz'
        ? `${t('project.assetTypeAudioViz')}${nextIndex}`
        : `${t('project.assetTypeImage')}${nextIndex}`,
      image: '',
      text: t('project.textContent'),
      start: isAudioViz ? 0 : defaultStart,
      end: isAudioViz ? fallbackAudioEnd : defaultEnd,
      scale: 1,
      offsetX: 0,
      offsetY: 0,
      rotation: 0,
      backgroundOrder: isAudioViz ? 0 : maxBackgroundOrder + 1,
      overlayOrder: maxOverlayOrder + 1,
      layer: isAudioViz ? 'background' : 'overlay',
      inheritBackgroundFilters: true,
      animationStyle: 'none',
      animationDuration: 0,
      opacity: 1,
      imageBorderColor: '#FFFFFF',
      imageBorderWidth: 0,
      imageShadowColor: '#00000066',
      imageShadowSize: 0,
      textColor: '#FFFFFF',
      textStrokeColor: '#000000',
      textStrokeWidth: 0,
      textShadowColor: '#00000088',
      textShadowSize: 0,
      fontFamily: 'system-ui',
      fontSize: 96,
      fontWeight: '700',
      textAlign: 'center',
      ...(isAudioViz ? createAudioVizSlideDefaults(config.dimensions?.width ?? 1920) : {}),
    };
    updateBackgroundSlides([...backgroundSlides, slide]);
    setActiveBackgroundSlideTab(slide.id);
    setPendingScrollSlideId(slide.id);
    onActiveInsertImageChange?.(slide.id);
    if (type === 'image' || isAudioViz) {
      onSeek?.(slide.start);
      onEditInsertImage?.(slide.id);
    }
  };

  const removeBackgroundSlide = (slideId: string) => {
    const nextSlides = backgroundSlides.filter((slide: any) => slide.id !== slideId);
    const nextOrderedIds = tabOrderIds.filter((id) => id !== slideId);
    const fallbackId = nextOrderedIds[nextOrderedIds.length - 1] || nextSlides[nextSlides.length - 1]?.id || null;
    updateBackgroundSlides(nextSlides);
    setActiveBackgroundSlideTab(fallbackId);
    onActiveInsertImageChange?.(fallbackId);
  };

  const duplicateBackgroundSlide = (slideId: string) => {
    const sourceSlide = backgroundSlides.find((slide: any) => slide.id === slideId);
    if (!sourceSlide) return;

    const typeLabel = sourceSlide.type === 'text' ? t('project.assetTypeText') : t('project.assetTypeImage');
    const namePattern = new RegExp(`^${typeLabel.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(\\d+)$`);
    const sameTypeCount = backgroundSlides.filter((slide: any) => slide.type === sourceSlide.type).length;
    const maxIndex = backgroundSlides.reduce((currentMax: number, slide: any) => {
      if (slide.type !== sourceSlide.type) return currentMax;
      const match = String(slide.name || '').trim().match(namePattern);
      if (!match) return currentMax;
      const nextValue = Number(match[1]);
      return Number.isFinite(nextValue) ? Math.max(currentMax, nextValue) : currentMax;
    }, sameTypeCount);

    const isOverlayLayer = (sourceSlide.layer || 'background') !== 'background';
    const maxBackgroundOrder = Math.max(-1, ...backgroundSlides.filter((item: any) => item.layer === 'background').map((item: any) => item.backgroundOrder ?? 0));
    const maxOverlayOrder = Math.max(-1, ...backgroundSlides.filter((item: any) => item.layer !== 'background').map((item: any) => item.overlayOrder ?? 0));
    const duplicatedSlide = {
      ...sourceSlide,
      id: `slide-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
      name: `${typeLabel}${maxIndex + 1}`,
      backgroundOrder: isOverlayLayer ? sourceSlide.backgroundOrder : maxBackgroundOrder + 1,
      overlayOrder: isOverlayLayer ? maxOverlayOrder + 1 : sourceSlide.overlayOrder,
    };

    updateBackgroundSlides([...backgroundSlides, duplicatedSlide]);
    setActiveBackgroundSlideTab(duplicatedSlide.id);
    setPendingScrollSlideId(duplicatedSlide.id);
    onActiveInsertImageChange?.(duplicatedSlide.id);
  };

  const activateImageSlideEditing = (slideId: string) => {
    const currentSlides = Array.isArray(currentConfigRef.current.background?.slides)
      ? currentConfigRef.current.background.slides as BackgroundSlideItem[]
      : [];
    const targetSlide = currentSlides.find((slide) => slide.id === slideId);
    if (!targetSlide || targetSlide.type === 'text') {
      return;
    }
    onSeek?.(targetSlide.start ?? 0);
    window.requestAnimationFrame(() => {
      onEditInsertImage?.(slideId);
    });
  };

  const handleBackgroundSlideImagePaste = async (
    path: string,
    expectedProjectIdentity: string,
    slideId: string,
    target: HTMLInputElement,
  ) => {
    const naturalSize = await loadAssetNaturalSize(path);
    if (
      projectIdentityRef.current !== expectedProjectIdentity
      || target.value !== path
      || target.dataset.pasteOwner !== slideId
    ) return;

    const currentConfig = currentConfigRef.current;
    const currentSlides: BackgroundSlideItem[] = Array.isArray(currentConfig.background?.slides)
      ? currentConfig.background.slides
      : [];
    const slideExists = currentSlides.some((slide) => slide.id === slideId);
    if (!slideExists) return;

    onConfigChange({
      ...currentConfig,
      background: {
        ...currentConfig.background,
        slides: currentSlides.map((slide) => slide.id === slideId
          ? { ...slide, image: path, intrinsicWidth: naturalSize?.width, intrinsicHeight: naturalSize?.height }
          : slide),
      },
    });
    activateImageSlideEditing(slideId);
  };

  const setBackgroundSlideExplicitOrder = (slideId: string, nextOrder: number) => {
    const sourceSlide = backgroundSlides.find((slide: any) => slide.id === slideId);
    if (!sourceSlide) return;
    const layerKey = (sourceSlide.layer || 'background') === 'overlay' ? 'overlayOrder' : 'backgroundOrder';
    const sameLayerSlides = backgroundSlides
      .filter((slide: any) => (slide.layer || 'background') === (sourceSlide.layer || 'background'))
      .sort((a: any, b: any) => ((a[layerKey] ?? 0) - (b[layerKey] ?? 0)));
    const clampedIndex = Math.max(0, Math.min(sameLayerSlides.length - 1, sameLayerSlides.length - nextOrder));
    const reorderedLayerSlides = sameLayerSlides.filter((slide: any) => slide.id !== slideId);
    const movingSlide = sameLayerSlides.find((slide: any) => slide.id === slideId);
    if (!movingSlide) return;
    reorderedLayerSlides.splice(clampedIndex, 0, movingSlide);
    const nextSlides = backgroundSlides.map((item: any) => {
      const replacementIndex = reorderedLayerSlides.findIndex((candidate: any) => candidate.id === item.id);
      if (replacementIndex === -1) return item;
      return {
        ...item,
        backgroundOrder: item.layer === 'background' ? (reorderedLayerSlides.length - 1 - replacementIndex) : item.backgroundOrder,
        overlayOrder: item.layer !== 'background' ? (reorderedLayerSlides.length - 1 - replacementIndex) : item.overlayOrder,
      };
    });
    updateBackgroundSlides(nextSlides);
    setActiveBackgroundSlideTab(slideId);
    onActiveInsertImageChange?.(slideId);
  };

  const reorderBackgroundSlideTabs = (fromId: string, toId: string) => {
    if (!fromId || !toId || fromId === toId) return;
    const fromSlide = backgroundSlides.find((s: any) => s.id === fromId);
    const toSlide = backgroundSlides.find((s: any) => s.id === toId);
    if (!fromSlide || !toSlide) return;
    const fromLayer = fromSlide.layer || 'background';
    const toLayer = toSlide.layer || 'background';
    if (fromLayer !== toLayer) return;
    const orderKey = fromLayer === 'overlay' ? 'overlayOrder' : 'backgroundOrder';
    const sameLayerSlides = backgroundSlides.filter((s: any) => (s.layer || 'background') === fromLayer).sort((a: any, b: any) => (b[orderKey] ?? 0) - (a[orderKey] ?? 0));
    const fromIndex = sameLayerSlides.findIndex((s: any) => s.id === fromId);
    const toIndex = sameLayerSlides.findIndex((s: any) => s.id === toId);
    if (fromIndex < 0 || toIndex < 0) return;
    const reordered = [...sameLayerSlides];
    const [moved] = reordered.splice(fromIndex, 1);
    reordered.splice(toIndex, 0, moved);
    const updates: Record<string, number> = {};
    const maxIndex = reordered.length - 1;
    reordered.forEach((s: any, i: number) => { const nextOrder = maxIndex - i; if ((s[orderKey] ?? 0) !== nextOrder) updates[s.id] = nextOrder; });
    if (Object.keys(updates).length === 0) return;
    onConfigChange({ ...config, background: { ...config.background, slides: backgroundSlides.map((slide: any) => updates[slide.id] !== undefined ? { ...slide, [orderKey]: updates[slide.id] } : slide) } });
  };

  const updateChatLayout = (key: string, value: any) => {
    onConfigChange({
      ...config,
      chatLayout: { ...config.chatLayout, [key]: value }
    });
  };

  const previewChatLayout = (key: string, value: any) => {
    (onConfigPreviewChange || onConfigChange)({
      ...config,
      chatLayout: { ...config.chatLayout, [key]: value }
    }, `chatLayout.${key}`);
  };

  const updateSpeakerStyle = (speakerKey: string, styleKey: string, value: any) => {
    const newSpeakers = { ...config.speakers };
    newSpeakers[speakerKey] = { ...newSpeakers[speakerKey] };
    newSpeakers[speakerKey].style = { ...(newSpeakers[speakerKey].style || {}) };
    newSpeakers[speakerKey].style[styleKey] = value;
    if (newSpeakers[speakerKey].preset && newSpeakers[speakerKey].lockPreset !== true) {
      newSpeakers[speakerKey].preset = "";
    }
    updateConfig('speakers', newSpeakers);
  };

  const previewSpeakerStyle = (speakerKey: string, styleKey: string, value: any) => {
    const newSpeakers = { ...config.speakers };
    newSpeakers[speakerKey] = { ...newSpeakers[speakerKey] };
    newSpeakers[speakerKey].style = { ...(newSpeakers[speakerKey].style || {}) };
    newSpeakers[speakerKey].style[styleKey] = value;
    if (newSpeakers[speakerKey].preset && newSpeakers[speakerKey].lockPreset !== true) {
      newSpeakers[speakerKey].preset = "";
    }
    (onConfigPreviewChange || onConfigChange)({ ...config, speakers: newSpeakers }, `speaker.${speakerKey}.${styleKey}`);
  };

  const updateSpeaker = (speakerKey: string, updater: (speaker: any) => any, options?: { preservePreset?: boolean }) => {
    const newSpeakers = { ...config.speakers };
    const currentSpeaker = newSpeakers[speakerKey];
    if (!currentSpeaker) return;

    const nextSpeaker = updater({
      ...currentSpeaker,
      style: { ...(currentSpeaker.style || {}) }
    });
    const preservePreset = options?.preservePreset === true || currentSpeaker.lockPreset === true;
    if (!preservePreset && currentSpeaker.preset) {
      nextSpeaker.preset = "";
    }
    newSpeakers[speakerKey] = nextSpeaker;

    updateConfig('speakers', newSpeakers);
  };

  const handleAddSpeaker = () => {
    const keys = Object.keys(config.speakers);
    const nextId = String.fromCharCode(65 + keys.length);
    let newId = nextId;
    let counter = 1;
    while(config.speakers[newId]) {
      newId = `${nextId}${counter}`;
      counter++;
    }
    const newSpeakers = { 
      ...config.speakers, 
      [newId]: { 
        name: t('defaults.speakerName', { id: newId }),
        avatar: `https://api.dicebear.com/7.x/adventurer/svg?seed=${newId}`, 
        side: "left", 
        style: { bgColor: "#6b7280", textColor: "#ffffff", nameColor: "#ffffff", nameStrokeWidth: 0, nameStrokeColor: "#000000", borderRadius: 28, opacity: 0.9, borderWidth: 0, avatarBorderColor: "#ffffff", avatarBorderWidth: 4, borderColor: "#ffffff", borderOpacity: 1.0, margin: 14, paddingX: 20, paddingY: 12, shadowSize: 1, fontFamily: 'system-ui', fontSize: 30, fontWeight: 'normal', trackIndex: 1, trackPaddingLeft: 5, trackPaddingRight: 5 }
      } 
    };
    updateConfig('speakers', newSpeakers);
  };

  const handleRemoveSpeaker = (key: string) => {
    if (speakerKeys.length <= 1) return;
    if (onRequestRemoveSpeaker) {
      onRequestRemoveSpeaker(key);
      return;
    }
    const newSpeakers = { ...config.speakers };
    delete newSpeakers[key];
    updateConfig('speakers', newSpeakers);
  };

  const normalizePresetPayload = (preset: any) => {
    if (preset && typeof preset === 'object' && 'style' in preset) {
      return preset;
    }

    return {
      style: preset || {},
      avatar: '',
      side: 'left'
    };
  };

  const buildPresetPayload = (speaker: any) => ({
    style: JSON.parse(JSON.stringify(speaker.style || {})),
    avatar: speaker.avatar || '',
    side: speaker.side || 'left'
  });

  const applyPresetPayload = (speaker: any, presetData: any) => ({
    ...speaker,
    avatar: Object.prototype.hasOwnProperty.call(presetData, 'avatar') ? (presetData.avatar || '') : speaker.avatar,
    side: Object.prototype.hasOwnProperty.call(presetData, 'side') ? (presetData.side || 'left') : (speaker.side || 'left'),
    style: { ...(speaker.style || {}), ...(presetData?.style || {}) },
  });

  const isRelativePathLike = (value?: string) => {
    const trimmed = (value || '').trim();
    if (!trimmed) return false;
    if (/^https?:\/\//i.test(trimmed) || /^www\./i.test(trimmed)) return false;
    if (trimmed.startsWith('data:') || trimmed.startsWith('blob:') || trimmed.startsWith('file://') || trimmed.startsWith('/@fs/')) return false;
    if (trimmed.startsWith('\\\\') || /^[a-zA-Z]:[\\/]/.test(trimmed) || trimmed.startsWith('/')) return false;
    return true;
  };

  const warnRelativePresetAvatar = (preset: any) => {
    if (isRelativePathLike(preset?.avatar)) {
      showToast(t('preset.avatarRelativeWarning') || '该预设头像为相对路径，可能在其他项目失效；可在预设管理器中「持久化预设头像到 avatar 文件夹」');
    }
  };

  const fontPresetEntries = Object.entries(fontPresets || {});
  const currentFontPreset = activeFontPresetId ? fontPresets?.[activeFontPresetId] : null;
  const [fontDraftSource, setFontDraftSource] = useState({ id: currentFontPreset?.id, name: currentFontPreset?.name });
  // Track only the preset identity and saved name: replacing its file or weight,
  // or receiving an equivalent presets object, must not discard an in-progress name.
  if (fontDraftSource.id !== currentFontPreset?.id || fontDraftSource.name !== currentFontPreset?.name) {
    setFontDraftSource({ id: currentFontPreset?.id, name: currentFontPreset?.name });
    setFontPresetNameDraft(currentFontPreset?.name || '');
  }
  const makeFontPresetId = () => `font-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
  const getFontPresetNameFromPath = (filePath: string) => {
    const basename = filePath.replace(/\\/g, '/').split('/').pop() || 'Custom Font';
    return basename.replace(/\.[^.]+$/, '') || 'Custom Font';
  };
  const chooseFontFile = async () => {
    if (!window.electron) {
      showToast(t('fontPresets.desktopOnly'));
      return null;
    }

    const result = await window.electron.showOpenDialog({
      title: t('fontPresets.selectFontFile'),
      filters: [{ name: t('fontPresets.filterName'), extensions: FONT_FILE_EXTENSIONS }],
      properties: ['openFile'],
    });

    if (result.canceled || !result.filePaths?.[0]) {
      return null;
    }

    const filePath = result.filePaths[0];
    if (!isSupportedFontFile(filePath)) {
      showToast(t('fontPresets.unsupportedFile'));
      return null;
    }

    return filePath;
  };
  const handleAddFontPreset = async () => {
    const expectedProjectIdentity = projectIdentityRef.current;
    const filePath = await chooseFontFile();
    if (!filePath || projectIdentityRef.current !== expectedProjectIdentity) return;

    const id = makeFontPresetId();
    const name = getFontPresetNameFromPath(filePath);
    const nextPreset = {
      id,
      name,
      family: createFontPresetFamilyName(id),
      filePath,
      weight: 'normal',
      style: 'normal' as const,
    };

    onFontPresetsChange({ ...(fontPresets || {}), [id]: nextPreset });
    setActiveFontPresetId(id);
    showToast(t('fontPresets.added', { name }));
  };
  const handleUpdateFontPresetFile = async (id: string) => {
    const expectedProjectIdentity = projectIdentityRef.current;
    const preset = fontPresets?.[id];
    if (!preset) return;

    const filePath = await chooseFontFile();
    if (!filePath || projectIdentityRef.current !== expectedProjectIdentity) return;

    onFontPresetsChange({
      ...(fontPresets || {}),
      [id]: {
        ...preset,
        filePath,
      },
    });
    showToast(t('fontPresets.updated', { name: preset.name }), 'success');
  };
  const handleRenameFontPreset = (id: string, name: string) => {
    const preset = fontPresets?.[id];
    if (!preset) return;
    onFontPresetsChange({
      ...(fontPresets || {}),
      [id]: {
        ...preset,
        name,
        family: preset.family || createFontPresetFamilyName(id),
      },
    });
  };
  const commitFontPresetNameDraft = (id: string) => {
    const preset = fontPresets?.[id];
    if (!preset) return;

    const nextName = fontPresetNameDraft.trim() || preset.name;
    if (nextName === preset.name) {
      setFontPresetNameDraft(preset.name);
      return;
    }

    handleRenameFontPreset(id, nextName);
  };
  const handleFontPresetFieldChange = (id: string, field: 'weight' | 'style', value: string) => {
    const preset = fontPresets?.[id];
    if (!preset) return;
    const nextValue = field === 'style' ? (value === 'italic' ? 'italic' : 'normal') : value;
    onFontPresetsChange({
      ...(fontPresets || {}),
      [id]: {
        ...preset,
        [field]: nextValue,
      },
    });
  };
  const handleDeleteFontPreset = (id: string) => {
    const preset = fontPresets?.[id];
    const next = { ...(fontPresets || {}) };
    delete next[id];
    setActiveFontPresetId((prev) => (prev === id ? '' : prev));
    const nextConfig = preset?.family
      ? replaceFontPresetFamilyReferences({ ...config }, [formatFontFamilyValue(preset.family), preset.family])
      : config;
    if (onConfigAndPresetsChange) onConfigAndPresetsChange(nextConfig, { fontPresets: next });
    else { onFontPresetsChange(next); onConfigChange(nextConfig); }
  };

  const saveNamedPreset = (name: string, speaker: any, scope: 'speaker' | 'annotation', oldName?: string) => {
    if (!name) return false;
    const collection = { ...(scope === 'annotation' ? annotationPresets : presets) };
    const inScope = (id: string, entry: any) => (scope === 'annotation') === (id === 'ANNOTATION' || entry.type === 'annotation');
    const affected = Object.entries(config.speakers || {}).filter(([id, entry]: [string, any]) => inScope(id, entry) && entry.preset === name);
    if (Object.hasOwn(collection, name) && name !== oldName && !window.confirm(t('preset.overwrite', {
      name, speakers: affected.map(([id, entry]: [string, any]) => entry.name || id).join(', ') || '—',
    }))) return false;
    const payload = oldName ? collection[oldName] || buildPresetPayload(speaker) : buildPresetPayload(speaker);
    if (oldName && oldName !== name) delete collection[oldName];
    collection[name] = payload;
    const speakers = Object.fromEntries(Object.entries(config.speakers || {}).map(([id, entry]: [string, any]) => [id,
      !inScope(id, entry) ? entry : oldName && entry.preset === oldName ? { ...entry, preset: name }
        : entry.preset === name && entry.lockPreset ? applyPresetPayload(entry, normalizePresetPayload(payload)) : entry,
    ]));
    const nextConfig = { ...config, speakers };
    if (onConfigAndPresetsChange) onConfigAndPresetsChange(nextConfig, scope === 'annotation' ? { annotationPresets: collection } : { presets: collection });
    else { if (scope === 'annotation') onAnnotationPresetsChange(collection); else onPresetsChange(collection); onConfigChange(nextConfig); }
    showToast(t('speakers.presetSaved', { name }), 'success');
    return true;
  };

  const handleRemovePreset = (presetName: string, scope: 'speaker' | 'annotation' = 'speaker') => {
    if (!presetName) return;
    const existing = scope === 'annotation' ? { ...annotationPresets } : { ...presets };
    delete existing[presetName];
    const newSpeakers = { ...config.speakers };
    let changed = false;
    Object.keys(newSpeakers).forEach(k => {
      const isAnnotation = newSpeakers[k]?.type === 'annotation' || k === 'ANNOTATION';
      if ((scope === 'annotation') === isAnnotation && newSpeakers[k].preset === presetName) {
        newSpeakers[k] = { ...newSpeakers[k], preset: "", lockPreset: false };
        changed = true;
      }
    });
    const nextConfig = changed ? { ...config, speakers: newSpeakers } : config;
    if (onConfigAndPresetsChange) {
      onConfigAndPresetsChange(nextConfig, scope === 'annotation' ? { annotationPresets: existing } : { presets: existing });
    } else {
      if (scope === 'annotation') onAnnotationPresetsChange(existing);
      else onPresetsChange(existing);
      onConfigChange(nextConfig);
    }
    
    showToast(`Preset "${presetName}" removed`);
  };

  const bgClass = 'text-gray-700';
  const headerClass = '';
  const inputClass = 'text-sm focus:outline-none';
  const themedRangeStyle = { accentColor: themeColor } as React.CSSProperties;
  const inputSurfaceStyle = { backgroundColor: uiTheme.inputBg, borderColor: uiTheme.border, color: uiTheme.text } as React.CSSProperties;
  const matchesAcceptedExtension = (path: string, extensions: string[]) => {
    const normalizedPath = path.trim().replace(/^['"]|['"]$/g, '');
    return extensions.some((extension) => normalizedPath.toLowerCase().endsWith(`.${extension.toLowerCase()}`));
  };
  const extractClipboardFilePath = (event: React.ClipboardEvent<HTMLInputElement>, extensions: string[]) => {
    const clipboardItems = Array.from(event.clipboardData?.items || []);
    const fileItem = clipboardItems.find((item) => item.kind === 'file');
    if (fileItem) {
      const file = fileItem.getAsFile();
      const filePath = file && window.electron ? window.electron.getDroppedFilePath(file) : '';
      if (filePath && matchesAcceptedExtension(filePath, extensions)) {
        return filePath;
      }
    }

    const text = event.clipboardData?.getData('text/plain')?.trim() || '';
    if (text && matchesAcceptedExtension(text, extensions)) {
      return text.replace(/^['"]|['"]$/g, '');
    }

    return '';
  };
  const saveClipboardImageToCache = async (file: File, expectedProjectIdentity: string) => {
    const electron = window.electron;
    if (!electron || projectIdentityRef.current !== expectedProjectIdentity) return '';

    const directPath = electron.getDroppedFilePath(file) || '';
    if (directPath) {
      if (projectAssetsCacheEnabled && projectPath && projectPath !== 'web-demo') {
        const imported = await electron.importProjectAsset({ projectFilePath: projectPath, sourcePath: directPath, preferredName: file.name });
        return projectIdentityRef.current === expectedProjectIdentity ? (imported?.storedPath || directPath) : '';
      }
      return directPath;
    }

    const arrayBuffer = await file.arrayBuffer();
    if (projectIdentityRef.current !== expectedProjectIdentity) return '';
    if (projectAssetsCacheEnabled && projectPath && projectPath !== 'web-demo') {
      const imported = await electron.saveClipboardImageToProjectAssets({
        projectFilePath: projectPath,
        bytes: Array.from(new Uint8Array(arrayBuffer)),
        contentType: file.type,
        preferredName: file.name,
      });
      return projectIdentityRef.current === expectedProjectIdentity ? (imported?.storedPath || '') : '';
    }
    const cachedPath = await electron.saveClipboardImageToCache({
      bytes: Array.from(new Uint8Array(arrayBuffer)),
      contentType: file.type,
      preferredName: file.name,
    });
    return projectIdentityRef.current === expectedProjectIdentity ? (cachedPath || '') : '';
  };
  const createImageAwarePathPasteHandler = (extensions: string[], targetOwner: string, backgroundSlideId?: string) => (event: React.ClipboardEvent<HTMLInputElement>) => {
    handleUndoablePathPaste(event, {
      identityRef: projectIdentityRef,
      extractPath: (clipboardEvent) => extractClipboardFilePath(clipboardEvent, extensions),
      extractImageFile: (clipboardEvent) => {
        const item = Array.from(clipboardEvent.clipboardData?.items || []).find((clipboardItem) => clipboardItem.kind === 'file' && clipboardItem.type.startsWith('image/'));
        return item?.getAsFile() || null;
      },
      canSaveImage: () => Boolean(window.electron),
      targetOwner,
      saveImage: saveClipboardImageToCache,
      afterInsert: backgroundSlideId
        ? (path, identity, target) => handleBackgroundSlideImagePaste(path, identity, backgroundSlideId, target as HTMLInputElement)
        : undefined,
    });
  };
  const THEME_COLOR_OPTIONS = [
    ['#545454', t('themeColor.pianoBlack')],
    ['#ed7e96', t('themeColor.lightPink')],
    ['#e7d600', t('themeColor.pastelYellow')],
    ['#01b7ee', t('themeColor.lightBlue')],
    ['#485ec6', t('themeColor.royalBlue')],
    ['#ff5800', t('themeColor.superOrange')],
    ['#a764a1', t('themeColor.sumirePurple')],
    ['#d71c30', t('themeColor.scarletRed')],
    ['#83c36e', t('themeColor.lightGreen')],
    ['#9ca4b8', t('themeColor.paperWhite')],
    ['#36b583', t('themeColor.jadeGreen')],
    ['#aaa898', t('themeColor.platinumSilver')],
    ['#f8c9c4', t('themeColor.pinkGold')]
  ] as const;

  const toColorPickerValue = (value: string) => {
    const trimmed = value.trim();
    if (/^#([0-9A-Fa-f]{8})$/.test(trimmed)) {
      return trimmed.slice(0, 7).toUpperCase();
    }
    if (/^#([0-9A-Fa-f]{6})$/.test(trimmed)) {
      return trimmed.toUpperCase();
    }
    if (/^#([0-9A-Fa-f]{3})$/.test(trimmed)) {
      const hex = trimmed.slice(1).toUpperCase();
      return `#${hex[0]}${hex[0]}${hex[1]}${hex[1]}${hex[2]}${hex[2]}`;
    }
    return '#FFFFFF';
  };

  /** Shared on/off control: the same look as the follow-global-padding toggle. */
  const renderToggleButton = (
    label: string,
    value: boolean,
    onToggle: (next: boolean) => void,
    testId: string,
    options?: { disabled?: boolean },
  ) => (
    <div className="space-y-1 min-w-0">
      <span className="text-xs opacity-70 block truncate" title={label}>{label}</span>
      <button
        type="button"
        disabled={options?.disabled}
        aria-pressed={value}
        data-testid={testId}
        onClick={() => onToggle(!value)}
        className="w-full flex items-center justify-center rounded-md border px-2 py-1.5 text-xs transition-colors disabled:opacity-50"
        style={{
          backgroundColor: value ? `${secondaryThemeColor}14` : uiTheme.panelBgSubtle,
          borderColor: value ? `${secondaryThemeColor}55` : uiTheme.border,
          color: uiTheme.text,
        }}
      >
        {value ? t('common.enabled') : t('common.disabled')}
      </button>
    </div>
  );

  const renderColorInput = (value: string, onChange: (value: string) => void) => (
    <div className="flex items-center gap-2 rounded px-2 py-1.5" style={{ backgroundColor: uiTheme.panelBgSubtle }}>
      <input
        type="color"
        value={toColorPickerValue(value)}
        onChange={(e) => {
          const nextHex = e.target.value.toUpperCase();
          if (/^#([0-9A-Fa-f]{8})$/.test(value)) {
            onChange(`${nextHex}${value.slice(7).toUpperCase()}`);
            return;
          }
          onChange(nextHex);
        }}
        className="w-8 h-8 rounded cursor-pointer border-0 p-0 bg-transparent shrink-0 [&::-webkit-color-swatch-wrapper]:p-0 [&::-webkit-color-swatch]:border-none [&::-webkit-color-swatch]:rounded-md shadow-sm"
      />
      <input
        type="text"
        value={value.toUpperCase()}
        onChange={(e) => onChange(e.target.value)}
        onBlur={(e) => {
          const next = e.target.value.trim();
          if (/^#([0-9A-Fa-f]{3}|[0-9A-Fa-f]{6}|[0-9A-Fa-f]{8})$/.test(next)) {
            onChange(next.toUpperCase());
          }
        }}
        placeholder="#RRGGBB / #RRGGBBAA"
        className={`w-full rounded border px-2 py-1 text-[0.6875rem] font-mono focus:outline-none ${inputClass}`}
      />
    </div>
  );

  const renderFontFamilyFields = (value: string | undefined, onChange: (value: string) => void) => {
    const fontPresetOptions = fontPresetEntries.map(([id, preset]) => ({
      label: `${t('fontPresets.optionPrefix')} ${preset.name}`,
      value: formatFontFamilyValue(preset.family),
      id,
    }));
    const combinedFontOptions = [...fontPresetOptions, ...FONT_OPTIONS];
    return (
    <div className="space-y-1.5">
      <select
        value={combinedFontOptions.some((font) => font.value === (value || '')) ? value : ''}
        onChange={(e) => {
          if (e.target.value) {
            onChange(e.target.value);
          }
        }}
        className={`w-full border rounded px-2 py-1.5 text-xs focus:outline-none ${inputClass}`}
        style={inputSurfaceStyle}
      >
        <option value="">{t('speakers.fontPreset')}</option>
        {fontPresetOptions.length > 0 && (
          <optgroup label={t('fontPresets.title')}>
            {fontPresetOptions.map((font) => (
              <option key={font.id} value={font.value}>{font.label}</option>
            ))}
          </optgroup>
        )}
        <optgroup label={t('fontPresets.systemFonts')}>
          {FONT_OPTIONS.map((font) => (
            <option key={font.value} value={font.value}>{font.label}</option>
          ))}
        </optgroup>
      </select>
      <input
        type="text"
        placeholder={t('speakers.fontPlaceholder')}
        value={value || ''}
        onChange={(e) => onChange(e.target.value)}
        title={t('speakers.fontTitle')}
        className={`w-full border rounded px-2 py-1.5 text-xs focus:outline-none ${inputClass}`}
        style={inputSurfaceStyle}
      />
      <div
        className="text-[0.625rem] opacity-55 leading-relaxed"
        title={t('speakers.fontHelpTitle')}
      >
        {t('speakers.fontHelp')}
      </div>
    </div>
  );
  };

  const renderNumberInput = (
    value: number,
    onValueChange: (value: number) => void,
    options?: { time?: boolean; integer?: boolean; min?: number; max?: number; step?: number; className?: string; style?: React.CSSProperties }
  ) => {
    return <NumberInput language={language} value={value} onValueChange={onValueChange}
      min={options?.min} max={options?.max} step={options?.step} integer={options?.integer}
      parseValue={options?.time ? parseTimeInput : undefined}
      className={options?.className || `w-full border rounded px-2 py-1.5 pr-8 text-xs ${inputClass}`}
      style={options?.style || inputSurfaceStyle} />;
  };

  return (
    <div onPointerDownCapture={onHistoryInteractionStart} onPointerUpCapture={onHistoryInteractionEnd} onPointerCancelCapture={onHistoryInteractionEnd} onBlurCapture={onHistoryInteractionEnd} className={`relative h-full flex flex-col overflow-hidden ${bgClass} [&_.text-xs]:text-sm`} style={{ backgroundColor: uiTheme.panelBg, color: uiTheme.textMuted, borderColor: uiTheme.border }}>
      {!hideHeader && (
      <div className={`${compactHeader ? 'p-2.5' : 'p-4'} border-b flex items-center justify-between shrink-0 ${headerClass}`} style={{ backgroundColor: uiTheme.panelBgElevated, borderColor: uiTheme.border, color: uiTheme.text }}>
        <h2 className={`${hideHeaderTitle ? 'opacity-0 pointer-events-none select-none' : ''} font-bold flex items-center gap-2 text-sm`}>
          <Settings size={16} /> {t('settings.title')}
        </h2>
        <div className="flex items-center gap-2">
          {!hideHeaderSave && (
            <button onClick={onSave} className="flex items-center gap-1.5 px-3 py-1.5 rounded-md transition-colors text-sm font-medium" style={{ color: '#fff', backgroundColor: secondaryThemeColor, boxShadow: '0 4px 10px rgba(0,0,0,0.12)' }} title={t('settings.save')}>
            <Save size={15} />
            {t('settings.save')}
            </button>
          )}
          <button aria-label={t('common.close')} onClick={onClose} className="p-1.5 rounded-md transition-colors" style={{ color: uiTheme.textMuted }} title={t('settings.close')}>
            <X size={16} />
          </button>
        </div>
      </div>
      )}

       <div className="flex border-b shrink-0" style={{ backgroundColor: uiTheme.panelBgSubtle, borderColor: uiTheme.border }}>
         <button
           className={`flex-1 py-2 font-medium transition-colors text-sm ${activeTab === 'global' ? 'border-b-2' : ''}`}
           style={activeTab === 'global' ? { borderColor: secondaryThemeColor, color: uiTheme.text } : { color: uiTheme.textSoft }}
           onClick={() => setActiveTab('global')}
         >
           {t('tab.global')}
         </button>
         {!globalOnly && (
           <>
         {showSubtitleTab && (
           <button
             className={`flex-1 py-2 font-medium transition-colors text-sm ${activeTab === 'subtitle' ? 'border-b-2' : ''}`}
             style={activeTab === 'subtitle' ? { borderColor: secondaryThemeColor, color: uiTheme.text } : { color: uiTheme.textSoft }}
             onClick={() => setActiveTab('subtitle')}
           >
             {t('tab.subtitle')}
           </button>
         )}
          <button
            className={`flex-1 py-2 font-medium transition-colors text-sm ${activeTab === 'project' ? 'border-b-2' : ''}`}
            style={activeTab === 'project' ? { borderColor: secondaryThemeColor, color: uiTheme.text } : { color: uiTheme.textSoft }}
            onClick={() => setActiveTab('project')}
         >
           {t('tab.project')}
         </button>
         {(['speakers', 'annotation'] as const).map(tab => {
           const isSelected = activeTab === 'speakers' && speakerSubTab === tab;
           return <button key={tab} type="button"
             aria-pressed={isSelected}
             className={`flex-1 py-2 font-medium transition-colors text-sm ${isSelected ? 'border-b-2' : ''}`}
             style={isSelected ? { borderColor: secondaryThemeColor, color: uiTheme.text } : { color: uiTheme.textSoft }}
             onClick={() => { setActiveTab('speakers'); setSpeakerSubTab(tab); }}>{t(`tab.${tab}`)}</button>;
         })}
           <button 
            className={`flex-1 py-2 font-medium transition-colors text-sm ${activeTab === 'assets' ? 'border-b-2' : ''}`}
            style={activeTab === 'assets' ? { borderColor: secondaryThemeColor, color: uiTheme.text } : { color: uiTheme.textSoft }}
            onClick={() => setActiveTab('assets')}
           >
             {t('tab.assets')}
           </button>
            </>
          )}
          {onTogglePanelCollapsed && (
            <Tooltip
              content={panelCollapsed ? t('subtitle.expand') : t('subtitle.collapseTip')}
              placement="bottom"
              width={180}
              backgroundColor={isDarkMode ? 'rgba(17, 24, 39, 0.78)' : 'rgba(255, 255, 255, 0.78)'}
              borderColor={`${secondaryThemeColor}33`}
              textColor={uiTheme.text}
            >
              <button
                className="px-3 py-2 text-xs font-medium border-l"
                style={{ borderColor: uiTheme.border, color: panelCollapsed ? secondaryThemeColor : uiTheme.textSoft, backgroundColor: panelCollapsed ? `${secondaryThemeColor}12` : 'transparent' }}
                onClick={onTogglePanelCollapsed}
                title={panelCollapsed ? t('subtitle.expand') : t('subtitle.collapse')}
              >
                {panelCollapsed ? t('subtitle.expand') : t('subtitle.collapse')}
              </button>
            </Tooltip>
          )}
         </div>

      {!panelCollapsed && visibleSettingsSections.length > 0 && (
        <div className="pointer-events-none absolute -left-[2px] z-30" style={{ top: `${floatingNavTop}px` }}>
          <div className="group pointer-events-auto flex items-start">
            <div
              className="flex min-h-8 w-5 shrink-0 flex-col items-center justify-center gap-1 transition-transform duration-[700ms] ease-[cubic-bezier(0.16,1,0.3,1)] group-hover:scale-[1.2]"
              style={{ transformOrigin: 'top center' }}
              title={t('settings.sectionNavigation')}
            >
              {visibleSettingsSections.map((section) => (
                <span
                  key={section.id}
                  className="h-1 w-1 rounded-full transition-transform duration-[300ms] ease-[cubic-bezier(0.16,1,0.3,1)]"
                  style={{ backgroundColor: activeSettingsSection === section.id ? secondaryThemeColor : (isDarkMode ? 'rgba(148, 163, 184, 0.42)' : 'rgba(100, 116, 139, 0.38)'), boxShadow: `0 0 0 1px ${isDarkMode ? '#111827' : '#ffffff'}`, transform: activeSettingsSection === section.id || hoveredSettingsSection === section.id ? 'scale(1.35)' : 'scale(1)' }}
                />
              ))}
            </div>
            <div
              className="ml-[3px] max-w-0 overflow-hidden rounded-lg border opacity-0 shadow-sm translate-x-[-4px] transition-[max-width,opacity,transform] duration-[420ms] ease-[cubic-bezier(0.16,1,0.3,1)] group-hover:max-w-[220px] group-hover:translate-x-0 group-hover:opacity-100 group-focus-within:max-w-[220px] group-focus-within:translate-x-0 group-focus-within:opacity-100"
              style={{ backgroundColor: `${uiTheme.panelBgElevated}f6`, borderColor: uiTheme.border, boxShadow: `0 8px 24px ${uiTheme.shadow}, 0 0 0 1px ${secondaryThemeColor}14, 0 0 42px ${secondaryThemeColor}2e`, transformOrigin: 'left top' }}
            >
              <div className="flex min-w-[160px] flex-col p-1.5">
                {visibleSettingsSections.map((section) => {
                  const isActive = activeSettingsSection === section.id;
                  return (
                    <button
                      key={section.id}
                      type="button"
                      onClick={() => scrollToSettingsSection(section.id)}
                      className="rounded-md px-3 py-2 text-left text-xs transition-colors"
                      style={isActive ? { backgroundColor: `${secondaryThemeColor}18`, color: secondaryThemeColor } : { color: uiTheme.text }}
                      onMouseEnter={(event) => {
                        setHoveredSettingsSection(section.id);
                        if (isActive) return;
                        event.currentTarget.style.backgroundColor = isDarkMode ? 'rgba(148, 163, 184, 0.10)' : 'rgba(100, 116, 139, 0.08)';
                      }}
                      onMouseLeave={(event) => {
                        setHoveredSettingsSection('');
                        if (isActive) return;
                        event.currentTarget.style.backgroundColor = 'transparent';
                      }}
                    >
                      {section.label}
                    </button>
                  );
                })}
              </div>
            </div>
          </div>
        </div>
      )}

      {!panelCollapsed && (
      <div ref={scrollContainerRef} className={`flex-1 overflow-y-auto custom-scrollbar ${activeTab === 'speakers' ? 'px-4 pb-4 pt-0' : activeTab === 'subtitle' ? 'p-0' : 'p-4'}`}>
        {showSubtitleTab && activeTab === 'subtitle' && (
          <div className="h-full min-h-0">{subtitleContent}</div>
        )}

        {activeTab === 'global' && (
          <div className="space-y-6">
            <div className="space-y-2">
              <label className="block text-xs font-medium uppercase tracking-wider opacity-70">{t('global.language')}</label>
              <select
                value={language}
                onChange={(e) => onLanguageChange(e.target.value as Language)}
                className={`w-full border rounded-md px-3 py-2 text-sm focus:outline-none ${inputClass}`}
                style={inputSurfaceStyle}
              >
                <option value="zh-CN">{t('language.zh-CN')}</option>
                <option value="en">{t('language.en')}</option>
              </select>
            </div>
            <div className="space-y-2">
              <label className="block text-xs font-medium uppercase tracking-wider opacity-70">{t('global.theme')}</label>
              <div className="flex rounded-lg p-1" style={{ backgroundColor: uiTheme.panelBgSubtle }}>
                <button 
                  onClick={() => onThemeChange(false)}
                  className="flex-1 flex items-center justify-center gap-2 py-1.5 rounded-md text-sm transition-colors"
                  style={!isDarkMode ? { color: themeColor, backgroundColor: uiTheme.panelBg, boxShadow: `0 4px 10px ${uiTheme.shadow}` } : { color: uiTheme.textSoft }}
                >
                  <Sun size={14} /> {t('theme.light')}
                </button>
                <button 
                  onClick={() => onThemeChange(true)}
                  className="flex-1 flex items-center justify-center gap-2 py-1.5 rounded-md text-sm transition-colors"
                  style={isDarkMode ? { backgroundColor: uiTheme.panelBg, color: uiTheme.text, boxShadow: `0 4px 10px ${uiTheme.shadow}` } : { color: uiTheme.textSoft }}
                >
                  <Moon size={14} /> {t('theme.dark')}
                </button>
              </div>
            </div>

            <div className="space-y-2">
              <label className="block text-xs font-medium uppercase tracking-wider opacity-70">{t('global.themeColor')}</label>
              <select
                value={themeColor}
                onChange={(e) => onThemeColorChange(e.target.value)}
                className={`w-full border rounded-md px-3 py-2 text-sm focus:outline-none ${inputClass}`}
                style={inputSurfaceStyle}
              >
                {THEME_COLOR_OPTIONS.map(([color, label]) => (
                  <option key={color} value={color}>{label}</option>
                ))}
              </select>
              <div className="flex items-center gap-2 text-xs opacity-70">
                <span className="w-4 h-4 rounded-full border border-black/10" style={{ backgroundColor: themeColor }} />
                <span className="font-mono">{themeColor.toUpperCase()}</span>
              </div>
            </div>

            <div className="space-y-2">
              <label className="block text-xs font-medium uppercase tracking-wider opacity-70">{t('global.secondaryThemeColor')}</label>
              <select
                value={secondaryThemeColor}
                onChange={(e) => onSecondaryThemeColorChange(e.target.value)}
                className={`w-full border rounded-md px-3 py-2 text-sm focus:outline-none ${inputClass}`}
                style={inputSurfaceStyle}
              >
                {THEME_COLOR_OPTIONS.map(([color, label]) => (
                  <option key={color} value={color}>{label}</option>
                ))}
              </select>
              <div className="flex items-center gap-2 text-xs opacity-70">
                <span className="w-4 h-4 rounded-full border border-black/10" style={{ backgroundColor: secondaryThemeColor }} />
                <span className="font-mono">{secondaryThemeColor.toUpperCase()}</span>
              </div>
              <div className="flex justify-end">
                <button
                  type="button"
                  onClick={() => {
                    const nextPrimary = secondaryThemeColor;
                    const nextSecondary = themeColor;
                    onThemeColorChange(nextPrimary);
                    onSecondaryThemeColorChange(nextSecondary);
                  }}
                  className="px-3 py-1.5 rounded-md text-xs font-medium transition-colors"
                  style={{ backgroundColor: uiTheme.panelBgSubtle, color: uiTheme.text, border: `1px solid ${uiTheme.border}` }}
                >
                  {t('global.swapThemeColors')}
                </button>
              </div>
            </div>

            <div className="space-y-2">
              <label className="block text-xs font-medium uppercase tracking-wider opacity-70">{t('global.uiFontScale')}</label>
              <select
                value={uiFontScale}
                onChange={(e) => onUiFontScaleChange(Number(e.target.value))}
                className={`w-full border rounded-md px-3 py-2 text-sm focus:outline-none ${inputClass}`}
                style={inputSurfaceStyle}
              >
                {[0.8, 0.9, 1, 1.1, 1.2, 1.3, 1.4].map((scale) => (
                  <option key={scale} value={scale}>{Math.round(scale * 100)}%</option>
                ))}
              </select>
              <div className="flex items-center justify-between text-xs opacity-70">
                <span>{t('global.uiFontScaleHint')}</span>
                <span className="font-mono">{Math.round(uiFontScale * 100)}%</span>
              </div>
            </div>

            <div className="space-y-2">
              <label className="block text-xs font-medium uppercase tracking-wider opacity-70">{t('global.autoSaveProject')}</label>
              <button
                type="button"
                onClick={() => onAutoSaveProjectChange(!autoSaveProject)}
                className="w-full flex items-center justify-between rounded-md border px-3 py-2 text-sm transition-colors"
                style={{
                  backgroundColor: autoSaveProject ? `${secondaryThemeColor}14` : uiTheme.panelBgSubtle,
                  borderColor: autoSaveProject ? `${secondaryThemeColor}55` : uiTheme.border,
                  color: uiTheme.text,
                }}
              >
                <span>{autoSaveProject ? t('common.enabled') : t('common.disabled')}</span>
                <span className="text-xs opacity-70">{t('global.autoSaveProjectHint')}</span>
              </button>
            </div>

            <div className="rounded-xl border p-3 space-y-3" style={{ borderColor: uiTheme.border, backgroundColor: uiTheme.cardBg }}>
              <div className="flex items-start justify-between gap-3">
                <div className="space-y-1">
                  <div className="flex items-center gap-2">
                    <label className="block text-xs font-medium uppercase tracking-wider opacity-70">{t('global.projectAssetsCache')}</label>
                    <Tooltip
                      content={t('global.projectAssetsCacheHint')}
                      placement="top"
                      width={260}
                      backgroundColor={isDarkMode ? 'rgba(17, 24, 39, 0.92)' : 'rgba(255, 255, 255, 0.96)'}
                      borderColor={`${secondaryThemeColor}33`}
                      textColor={uiTheme.text}
                    >
                      <span className="inline-flex h-4 w-4 items-center justify-center rounded-full border text-[0.625rem]" style={{ borderColor: uiTheme.border, color: uiTheme.textMuted }}>?</span>
                    </Tooltip>
                  </div>
                  <p className="text-[0.6875rem] opacity-60 leading-relaxed">{t('global.projectAssetsCacheSubtle')}</p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => onProjectAssetsCacheEnabledChange(!projectAssetsCacheEnabled)}
                className="w-full flex items-center justify-between rounded-md border px-3 py-2 text-sm transition-colors"
                style={{
                  backgroundColor: projectAssetsCacheEnabled ? `${secondaryThemeColor}14` : uiTheme.panelBgSubtle,
                  borderColor: projectAssetsCacheEnabled ? `${secondaryThemeColor}55` : uiTheme.border,
                  color: uiTheme.text,
                }}
              >
                <span>{projectAssetsCacheEnabled ? t('common.enabled') : t('common.disabled')}</span>
                <span className="text-xs opacity-70">{t('global.projectAssetsCacheToggle')}</span>
              </button>
              <div className="grid grid-cols-1 gap-2">
                <button
                  type="button"
                  disabled={resourceActionBusy !== null}
                  onMouseDown={(event) => event.stopPropagation()}
                  onClick={(event) => {
                    event.stopPropagation();
                    runResourceAction(onCopyRemoteAssetsToProject, t('global.resourceActionChecking'));
                  }}
                  className="w-full rounded-md border px-3 py-2 text-sm transition-all disabled:opacity-50 disabled:cursor-not-allowed"
                  style={{
                    borderColor: `${secondaryThemeColor}44`,
                    backgroundColor: `${secondaryThemeColor}14`,
                    color: uiTheme.text,
                    cursor: resourceActionBusy === null ? 'pointer' : 'not-allowed',
                    boxShadow: `0 8px 24px ${secondaryThemeColor}14`,
                  }}
                  title={t('global.resourceActionManualCheck')}
                >
                  {resourceActionBusy === 'remote-copy'
                    ? t('global.resourceActionRunning')
                    : renderResourceActionLabel(t('global.copyRemoteAssetsToProject'), copyRemoteAssetsCount)}
                </button>
                <button
                  type="button"
                  disabled={resourceActionBusy !== null}
                  onMouseDown={(event) => event.stopPropagation()}
                  onClick={(event) => {
                    event.stopPropagation();
                    runResourceAction(onCopyLocalAssetsToProject, t('global.resourceActionChecking'));
                  }}
                  className="w-full rounded-md border px-3 py-2 text-sm transition-all disabled:opacity-50 disabled:cursor-not-allowed"
                  style={{
                    borderColor: `${secondaryThemeColor}44`,
                    backgroundColor: `${secondaryThemeColor}14`,
                    color: uiTheme.text,
                    cursor: resourceActionBusy === null ? 'pointer' : 'not-allowed',
                    boxShadow: `0 8px 24px ${secondaryThemeColor}14`,
                  }}
                  title={t('global.resourceActionManualCheck')}
                >
                  {resourceActionBusy === 'local-copy'
                    ? t('global.resourceActionRunning')
                    : renderResourceActionLabel(t('global.copyLocalAssetsToProject'), copyLocalAssetsCount)}
                </button>
                <button
                  type="button"
                  disabled={resourceActionBusy !== null}
                  onMouseDown={(event) => event.stopPropagation()}
                  onClick={(event) => {
                    event.stopPropagation();
                    runResourceAction(onRefreshRemoteAssetCache, t('global.resourceActionChecking'));
                  }}
                  className="w-full rounded-md border px-3 py-2 text-sm transition-all disabled:opacity-50 disabled:cursor-not-allowed"
                  style={{
                    borderColor: `${secondaryThemeColor}44`,
                    backgroundColor: `${secondaryThemeColor}14`,
                    color: uiTheme.text,
                    cursor: resourceActionBusy === null ? 'pointer' : 'not-allowed',
                    boxShadow: `0 8px 24px ${secondaryThemeColor}14`,
                  }}
                  title={t('global.resourceActionManualCheck')}
                >
                  {resourceActionBusy === 'refresh'
                    ? t('global.resourceActionRunning')
                    : renderResourceActionLabel(t('global.refreshRemoteAssetCache'), refreshRemoteAssetCacheCount)}
                </button>
              </div>
              {localResourceActionReport ? (
                <div className="space-y-2 rounded-lg border px-3 py-2 text-[0.6875rem]" style={{ borderColor: uiTheme.border, backgroundColor: uiTheme.panelBgSubtle }}>
                  <p className="opacity-75">{localResourceActionReport.title}</p>
                  {localResourceActionReport.items.length > 0 ? (
                    <div className="max-h-40 overflow-auto space-y-1">
                      {localResourceActionReport.items.map((item, index) => (
                        <div key={`${item}-${index}`} className="break-all opacity-70">{item}</div>
                      ))}
                    </div>
                  ) : null}
                </div>
              ) : null}
            </div>

            <div className="rounded-xl border p-3 space-y-3" style={{ borderColor: uiTheme.border, backgroundColor: uiTheme.cardBg }}>
              <div className="flex items-center justify-between gap-3">
                <div>
                  <label className="block text-xs font-medium uppercase tracking-wider opacity-70">{t('fontPresets.title')}</label>
                  <p className="mt-1 text-[0.6875rem] opacity-60 leading-relaxed">{t('fontPresets.help')}</p>
                </div>
                <button
                  type="button"
                  onClick={() => void handleAddFontPreset()}
                  className="shrink-0 rounded-md px-3 py-1.5 text-xs font-medium text-white"
                  style={{ backgroundColor: secondaryThemeColor }}
                >
                  {t('fontPresets.add')}
                </button>
              </div>

              {fontPresetEntries.length > 0 ? (
                <div className="space-y-2">
                  <select
                    value={currentFontPreset?.id || ''}
                    onChange={(event) => setActiveFontPresetId(event.target.value)}
                    className={`w-full border rounded px-2 py-1.5 text-xs focus:outline-none ${inputClass}`}
                    style={inputSurfaceStyle}
                  >
                    <option value="">{t('fontPresets.choose')}</option>
                    {fontPresetEntries.map(([id, preset]) => (
                      <option key={id} value={id}>{preset.name}</option>
                    ))}
                  </select>

                  {currentFontPreset ? (
                    <div className="rounded-lg border p-3 space-y-3" style={{ borderColor: uiTheme.border, backgroundColor: uiTheme.panelBgSubtle }}>
                      <div className="space-y-1">
                        <span className="text-[0.625rem] uppercase tracking-wider opacity-70">{t('fontPresets.name')}</span>
                        <input
                          type="text"
                          value={fontPresetNameDraft}
                          onChange={(event) => setFontPresetNameDraft(event.target.value)}
                          onBlur={() => commitFontPresetNameDraft(currentFontPreset.id)}
                          onKeyDown={(event) => {
                            if ((event.nativeEvent as KeyboardEvent).isComposing) return;
                            if (event.key === 'Enter') {
                              event.preventDefault();
                              event.currentTarget.blur();
                            } else if (event.key === 'Escape') {
                              event.preventDefault();
                              setFontPresetNameDraft(currentFontPreset.name);
                              event.currentTarget.blur();
                            }
                          }}
                          className={`w-full border rounded px-2 py-1.5 text-xs focus:outline-none ${inputClass}`}
                          style={inputSurfaceStyle}
                        />
                      </div>

                      <div className="space-y-1">
                        <span className="text-[0.625rem] uppercase tracking-wider opacity-70">{t('fontPresets.family')}</span>
                        <input
                          type="text"
                          value={formatFontFamilyValue(currentFontPreset.family)}
                          readOnly
                          className={`w-full border rounded px-2 py-1.5 text-xs focus:outline-none font-mono ${inputClass}`}
                          style={inputSurfaceStyle}
                        />
                      </div>

                      <div className="space-y-1">
                        <span className="text-[0.625rem] uppercase tracking-wider opacity-70">{t('fontPresets.file')}</span>
                        <div className="flex gap-2">
                          <input
                            type="text"
                            value={currentFontPreset.filePath}
                            readOnly
                            className={`min-w-0 flex-1 border rounded px-2 py-1.5 text-xs focus:outline-none font-mono ${inputClass}`}
                            style={inputSurfaceStyle}
                          />
                          <button
                            type="button"
                            onClick={() => void handleUpdateFontPresetFile(currentFontPreset.id)}
                            className="shrink-0 rounded border px-2 py-1.5"
                            title={t('fontPresets.updateFile')}
                            aria-label={t('fontPresets.updateFile')}
                            style={{ borderColor: `${secondaryThemeColor}66`, color: secondaryThemeColor, backgroundColor: uiTheme.panelBg }}
                          >
                            <FolderOpen size={14} />
                          </button>
                        </div>
                      </div>

                      <div className="grid grid-cols-2 gap-3">
                        <div className="space-y-1">
                          <span className="text-[0.625rem] uppercase tracking-wider opacity-70">{t('speakers.fontWeight')}</span>
                          <select
                            value={currentFontPreset.weight || 'normal'}
                            onChange={(event) => handleFontPresetFieldChange(currentFontPreset.id, 'weight', event.target.value)}
                            className={`w-full border rounded px-2 py-1.5 text-xs focus:outline-none ${inputClass}`}
                            style={inputSurfaceStyle}
                          >
                            <option value="normal">{t('fontWeight.normal')}</option>
                            <option value="bold">{t('fontWeight.bold')}</option>
                            <option value="100">100</option>
                            <option value="300">300</option>
                            <option value="500">500</option>
                            <option value="700">700</option>
                            <option value="900">900</option>
                          </select>
                        </div>
                        <div className="space-y-1">
                          <span className="text-[0.625rem] uppercase tracking-wider opacity-70">{t('fontPresets.style')}</span>
                          <select
                            value={currentFontPreset.style || 'normal'}
                            onChange={(event) => handleFontPresetFieldChange(currentFontPreset.id, 'style', event.target.value)}
                            className={`w-full border rounded px-2 py-1.5 text-xs focus:outline-none ${inputClass}`}
                            style={inputSurfaceStyle}
                          >
                            <option value="normal">normal</option>
                            <option value="italic">italic</option>
                          </select>
                        </div>
                      </div>

                      <div className="flex justify-between gap-2">
                        <button
                          type="button"
                          onClick={() => navigator.clipboard?.writeText(formatFontFamilyValue(currentFontPreset.family))}
                          className="rounded border px-2 py-1.5 text-xs"
                          style={{ borderColor: uiTheme.border, color: uiTheme.text, backgroundColor: uiTheme.panelBg }}
                        >
                          {t('fontPresets.copyFamily')}
                        </button>
                        <button
                          type="button"
                          onClick={() => handleDeleteFontPreset(currentFontPreset.id)}
                          className="rounded border px-2 py-1.5 text-xs"
                          style={{ borderColor: '#ef444455', color: '#ef4444', backgroundColor: uiTheme.panelBg }}
                        >
                          {t('fontPresets.delete')}
                        </button>
                      </div>
                    </div>
                  ) : null}
                </div>
              ) : (
                <div className="rounded-lg border px-3 py-2 text-xs opacity-70" style={{ borderColor: uiTheme.border, backgroundColor: uiTheme.panelBgSubtle }}>
                  {t('fontPresets.empty')}
                </div>
              )}
            </div>

            <BiliupDirectorySettings language={language} isDarkMode={isDarkMode} themeColor={themeColor} secondaryThemeColor={secondaryThemeColor} />
            {window.electron && (
              <div className="space-y-2">
                <label className="block text-xs font-medium uppercase tracking-wider opacity-70">{t('global.proxy')}</label>
                <input
                  type="text"
                  value={proxy}
                  onChange={(e) => onProxyChange(e.target.value)}
                  placeholder={t('global.proxyPlaceholder')}
                  className={`w-full border rounded-md px-3 py-2 text-sm focus:outline-none ${inputClass}`}
                  style={inputSurfaceStyle}
                />
                <div className="text-xs opacity-60">{t('global.proxyHelp')}</div>
              </div>
            )}
          </div>
        )}

        {activeTab === 'project' && (
          <div className="space-y-4">
            <div ref={registerSettingsSection('project-layout')} className="p-4 rounded-xl border space-y-4 shadow-sm" style={{ backgroundColor: uiTheme.cardBg, borderColor: uiTheme.border, boxShadow: `0 6px 18px ${uiTheme.shadow}` }}>
              <label className="flex items-center gap-2 text-sm font-medium border-b pb-1" style={{ borderColor: uiTheme.border, color: uiTheme.text }}>
                <LayoutTemplate size={14} /> {t('project.layout')}
              </label>

              <div className="grid grid-cols-2 gap-3">
                <div className="space-y-1.5 col-span-2">
                  <span className="text-xs opacity-70 inline-flex items-center gap-1">
                    {t('project.fps')}
                    <Tooltip content={t('project.fpsTip')} placement="bottom" width={224} className="inline-flex" backgroundColor={isDarkMode ? 'rgba(17, 24, 39, 0.78)' : 'rgba(255, 255, 255, 0.78)'} borderColor={`${secondaryThemeColor}33`} textColor={uiTheme.text}>
                      <span className="inline-flex h-4 w-4 cursor-help items-center justify-center rounded-full border text-[0.625rem] font-semibold" style={{ borderColor: `${secondaryThemeColor}66`, color: secondaryThemeColor, backgroundColor: `${secondaryThemeColor}14` }}>?</span>
                    </Tooltip>
                  </span>
                  {renderNumberInput(config.fps ?? 60, (value) => updateConfig('fps', value), { min: 1, max: 240, className: `w-full border rounded-md px-3 py-2 text-sm focus:outline-none ${inputClass}`, style: inputSurfaceStyle })}
                </div>
                <div className="space-y-1.5">
                  <span className="text-xs opacity-70">{t('project.width')}</span>
                  {renderNumberInput(config.dimensions?.width ?? 1920, (value) => updateConfig('dimensions', { ...config.dimensions, width: value }), { min: 1, max: 16384, integer: true, className: `w-full border rounded-md px-3 py-2 text-sm focus:outline-none ${inputClass}`, style: inputSurfaceStyle })}
                </div>
                <div className="space-y-1.5">
                  <span className="text-xs opacity-70">{t('project.height')}</span>
                  {renderNumberInput(config.dimensions?.height ?? 1080, (value) => updateConfig('dimensions', { ...config.dimensions, height: value }), { min: 1, max: 16384, integer: true, className: `w-full border rounded-md px-3 py-2 text-sm focus:outline-none ${inputClass}`, style: inputSurfaceStyle })}
                </div>
              </div>

              <hr style={{ borderColor: uiTheme.border }} />

              <div className="space-y-2">
                <span className="text-xs font-semibold flex items-center gap-1 opacity-80"><Layout size={12} /> {t('speakers.layout')}</span>
                <div className="grid grid-cols-2 gap-3">
                  <div className="space-y-1.5 col-span-2">
                    <span className="text-xs opacity-70">{t('project.topLimit')}</span>
                    {renderNumberInput(config.chatLayout?.paddingTop ?? 48, (value) => updateChatLayout('paddingTop', value), { className: `w-full border rounded-md px-3 py-2 text-sm focus:outline-none ${inputClass}`, style: inputSurfaceStyle })}
                    <p className="text-[0.6875rem] opacity-60 leading-relaxed">
                      {t('project.topLimit.help')}
                    </p>
                  </div>
                  <div className="space-y-1.5 col-span-2">
                    <div className="grid grid-cols-2 gap-3">
                      <div className="space-y-1.5">
                        <span className="text-xs opacity-70">{t('project.topFade')}</span>
                        <button
                          type="button"
                          onClick={() => updateChatLayout('topFadeEnabled', !(config.chatLayout?.topFadeEnabled ?? false))}
                          className="w-full text-xs px-2 py-2 rounded transition-colors"
                          style={{
                            backgroundColor: (config.chatLayout?.topFadeEnabled ?? false) ? `${themeColor}22` : uiTheme.panelBgSubtle,
                            color: uiTheme.text,
                            border: `1px solid ${(config.chatLayout?.topFadeEnabled ?? false) ? `${themeColor}55` : uiTheme.border}`
                          }}
                        >
                          {(config.chatLayout?.topFadeEnabled ?? false) ? 'ON' : 'OFF'}
                        </button>
                      </div>
                      <div className="space-y-1.5">
                        <span className="text-xs opacity-70">{t('project.topFadeHeight')}</span>
                        {renderNumberInput(config.chatLayout?.topFadeHeight ?? 120, (value) => updateChatLayout('topFadeHeight', Math.max(20, value)), { className: `w-full border rounded-md px-3 py-2 text-sm focus:outline-none ${inputClass}`, style: inputSurfaceStyle })}
                      </div>
                    </div>
                    <div className="pt-1">
                      <p className="text-[0.6875rem] opacity-60 leading-relaxed">
                        {t('project.topFade.help')}
                      </p>
                    </div>
                  </div>
                  <div className="space-y-1.5">
                    <span className="text-xs opacity-70">{t('project.bottomPosition')}</span>
                    {renderNumberInput(config.chatLayout?.paddingBottom ?? 40, (value) => updateChatLayout('paddingBottom', value), { className: `w-full border rounded-md px-3 py-2 text-sm focus:outline-none ${inputClass}`, style: inputSurfaceStyle })}
                  </div>
                  <div className="space-y-1.5">
                    <span className="text-xs opacity-70">{t('project.bubbleLineHeight')}</span>
                    {renderNumberInput(config.chatLayout?.bubbleLineHeight ?? 1.35, (value) => updateChatLayout('bubbleLineHeight', Math.min(2.5, Math.max(0.8, value))), { min: 0.8, max: 2.5, step: 0.05, className: `w-full border rounded-md px-3 py-2 text-sm focus:outline-none ${inputClass}`, style: inputSurfaceStyle })}
                    <p className="text-[0.6875rem] opacity-60 leading-relaxed">
                      {t('project.bubbleLineHeight.title')}
                    </p>
                  </div>
                  <div className="space-y-1.5">
                    <span className="text-xs opacity-70">{t('project.paddingLeft')}</span>
                    {renderNumberInput(config.chatLayout?.paddingLeft ?? config.chatLayout?.paddingX ?? 48, (value) => updateChatLayout('paddingLeft', value), { className: `w-full border rounded-md px-3 py-2 text-sm focus:outline-none ${inputClass}`, style: inputSurfaceStyle })}
                  </div>
                  <div className="space-y-1.5">
                    <span className="text-xs opacity-70">{t('project.paddingRight')}</span>
                    {renderNumberInput(config.chatLayout?.paddingRight ?? config.chatLayout?.paddingX ?? 48, (value) => updateChatLayout('paddingRight', value), { className: `w-full border rounded-md px-3 py-2 text-sm focus:outline-none ${inputClass}`, style: inputSurfaceStyle })}
                  </div>
                </div>
                <div className="flex justify-end">
                  <button
                    type="button"
                    onClick={() => {
                      const left = config.chatLayout?.paddingLeft ?? config.chatLayout?.paddingX ?? 48;
                      const right = config.chatLayout?.paddingRight ?? config.chatLayout?.paddingX ?? 48;
                      const centered = Math.round((left + right) / 2);
                      onConfigChange({
                        ...config,
                        chatLayout: {
                          ...config.chatLayout,
                          paddingLeft: centered,
                          paddingRight: centered
                        }
                      });
                    }}
                    className="px-3 py-1.5 text-xs rounded-md border transition-colors"
                    style={{ borderColor: uiTheme.border, backgroundColor: uiTheme.panelBgSubtle, color: uiTheme.textMuted }}
                  >
                    {t('project.centerPadding')}
                  </button>
                </div>
                <div className="space-y-1.5">
                  <div className="flex justify-between items-center">
                    <span className="text-xs opacity-70">{t('project.bubbleScale')}</span>
                    <span className="text-xs font-mono px-1.5 py-0.5 rounded" style={{ color: themeColor, backgroundColor: `${themeColor}18` }}>{(config.chatLayout?.bubbleScale ?? 1.5).toFixed(2)}x</span>
                  </div>
                  <input
                    type="range"
                    min="0.5"
                    max="5"
                    step="0.05"
                    value={config.chatLayout?.bubbleScale ?? 1.5}
                    onChange={(e) => previewChatLayout('bubbleScale', parseFloat(e.target.value))}
                    className="w-full"
                    style={themedRangeStyle}
                    title={t('project.bubbleScale.title')}
                  />
                </div>
                <div className="space-y-1.5">
                  <div className="flex justify-between items-center">
                    <span className="text-xs opacity-70">{t('project.bubbleMaxWidth')}</span>
                    <span className="text-xs font-mono px-1.5 py-0.5 rounded" style={{ color: themeColor, backgroundColor: `${themeColor}18` }}>{Math.round(config.chatLayout?.bubbleMaxWidthPercent ?? 70)}%</span>
                  </div>
                  <input
                    type="range"
                    min="15"
                    max="95"
                    step="1"
                    value={config.chatLayout?.bubbleMaxWidthPercent ?? 70}
                    onChange={(e) => previewChatLayout('bubbleMaxWidthPercent', parseInt(e.target.value, 10))}
                    className="w-full"
                    style={themedRangeStyle}
                    title={t('project.bubbleMaxWidth.title')}
                    disabled={config.chatLayout?.independentTracksEnabled ?? false}
                  />
                  {(config.chatLayout?.independentTracksEnabled ?? false) ? <div className="text-[0.6875rem] opacity-60">{t('project.trackBubbleWidthHint')}</div> : null}
                </div>
                <div className="space-y-1.5">
                  <div className="flex justify-between items-center">
                    <span className="text-xs opacity-70">{t('project.maxVisibleBubbles')}</span>
                    <span className="text-xs font-mono px-1.5 py-0.5 rounded" style={{ color: themeColor, backgroundColor: `${themeColor}18` }}>{config.chatLayout?.maxVisibleBubbles ?? 3}</span>
                  </div>
                  <input
                    type="range"
                    min="1"
                    max="32"
                    step="1"
                    value={config.chatLayout?.maxVisibleBubbles ?? 15}
                    onChange={(e) => previewChatLayout('maxVisibleBubbles', parseInt(e.target.value, 10))}
                    className="w-full"
                    style={themedRangeStyle}
                  />
                </div>
                <div className="space-y-1.5">
                  <span className="text-xs opacity-70">{t('project.compactSpacing')}</span>
                  {renderNumberInput(config.chatLayout?.compactSpacing ?? 14, (value) => updateChatLayout('compactSpacing', value), { className: `w-full border rounded-md px-3 py-2 text-sm focus:outline-none ${inputClass}`, style: inputSurfaceStyle })}
                </div>
              </div>

              <hr style={{ borderColor: uiTheme.border }} />

              <div ref={registerSettingsSection('project-avatar')} className="space-y-2">
                <span className="text-xs font-semibold flex items-center gap-1 opacity-80"><Users size={12} /> {t('project.avatarSettings')}</span>
                <div className="grid grid-cols-2 gap-3">
                  <div className="space-y-1.5">
                    <span className="text-xs opacity-70">{t('project.avatarSize')}</span>
                    {renderNumberInput(config.chatLayout?.avatarSize ?? 80, (value) => updateChatLayout('avatarSize', value), { className: `w-full border rounded-md px-3 py-2 text-sm focus:outline-none ${inputClass}`, style: inputSurfaceStyle })}
                  </div>
                  <div className="space-y-1.5">
                    <span className="text-xs opacity-70">{t('project.speakerNameSize')}</span>
                    {renderNumberInput(config.chatLayout?.speakerNameSize ?? 22, (value) => updateChatLayout('speakerNameSize', value), { className: `w-full border rounded-md px-3 py-2 text-sm focus:outline-none ${inputClass}`, style: inputSurfaceStyle })}
                  </div>
                  <div className="space-y-1.5">
                    <label className="block text-xs opacity-70">{t('project.showSpeakerName')}</label>
                    <button
                      type="button"
                      onClick={() => updateChatLayout('showSpeakerName', !(config.chatLayout?.showSpeakerName ?? config.chatLayout?.showMeta ?? true))}
                      className="w-full flex items-center justify-between rounded-md border px-3 py-2 text-sm transition-colors"
                      style={{
                        backgroundColor: (config.chatLayout?.showSpeakerName ?? config.chatLayout?.showMeta ?? true) ? `${secondaryThemeColor}14` : uiTheme.panelBgSubtle,
                        borderColor: (config.chatLayout?.showSpeakerName ?? config.chatLayout?.showMeta ?? true) ? `${secondaryThemeColor}55` : uiTheme.border,
                        color: uiTheme.text,
                      }}
                    >
                      <span>{(config.chatLayout?.showSpeakerName ?? config.chatLayout?.showMeta ?? true) ? t('common.enabled') : t('common.disabled')}</span>
                    </button>
                  </div>
                  <div className="space-y-1.5">
                    <label className="block text-xs opacity-70">{t('project.showAvatar')}</label>
                    <button
                      type="button"
                      onClick={() => updateChatLayout('showAvatar', !(config.chatLayout?.showAvatar ?? true))}
                      className="w-full flex items-center justify-between rounded-md border px-3 py-2 text-sm transition-colors"
                      style={{
                        backgroundColor: (config.chatLayout?.showAvatar ?? true) ? `${secondaryThemeColor}14` : uiTheme.panelBgSubtle,
                        borderColor: (config.chatLayout?.showAvatar ?? true) ? `${secondaryThemeColor}55` : uiTheme.border,
                        color: uiTheme.text,
                      }}
                    >
                      <span>{(config.chatLayout?.showAvatar ?? true) ? t('common.enabled') : t('common.disabled')}</span>
                    </button>
                  </div>
                  <div className="space-y-1.5">
                    <label className="block text-xs opacity-70">{t('project.showTimestamp')}</label>
                    <button
                      type="button"
                      onClick={() => updateChatLayout('showTimestamp', !(config.chatLayout?.showTimestamp ?? config.chatLayout?.showMeta ?? true))}
                      className="w-full flex items-center justify-between rounded-md border px-3 py-2 text-sm transition-colors"
                      style={{
                        backgroundColor: (config.chatLayout?.showTimestamp ?? config.chatLayout?.showMeta ?? true) ? `${secondaryThemeColor}14` : uiTheme.panelBgSubtle,
                        borderColor: (config.chatLayout?.showTimestamp ?? config.chatLayout?.showMeta ?? true) ? `${secondaryThemeColor}55` : uiTheme.border,
                        color: uiTheme.text,
                      }}
                    >
                      <span>{(config.chatLayout?.showTimestamp ?? config.chatLayout?.showMeta ?? true) ? t('common.enabled') : t('common.disabled')}</span>
                    </button>
                  </div>
                  <div className="space-y-1.5">
                    <label className="block text-xs opacity-70">{t('project.compactMode')}</label>
                    <button
                      type="button"
                      onClick={() => updateChatLayout('compactMode', !(config.chatLayout?.compactMode ?? false))}
                      className="w-full flex items-center justify-between rounded-md border px-3 py-2 text-sm transition-colors"
                      style={{
                        backgroundColor: (config.chatLayout?.compactMode ?? false) ? `${secondaryThemeColor}14` : uiTheme.panelBgSubtle,
                        borderColor: (config.chatLayout?.compactMode ?? false) ? `${secondaryThemeColor}55` : uiTheme.border,
                        color: uiTheme.text,
                      }}
                    >
                      <span>{(config.chatLayout?.compactMode ?? false) ? t('common.enabled') : t('common.disabled')}</span>
                    </button>
                  </div>
                  <div className="space-y-1.5">
                    <label className="block text-xs opacity-70">{t('project.independentTracks')}</label>
                    <button
                      type="button"
                      onClick={() => updateChatLayout('independentTracksEnabled', !(config.chatLayout?.independentTracksEnabled ?? false))}
                      className="w-full flex items-center justify-between rounded-md border px-3 py-2 text-sm transition-colors"
                      style={{
                        backgroundColor: (config.chatLayout?.independentTracksEnabled ?? false) ? `${secondaryThemeColor}14` : uiTheme.panelBgSubtle,
                        borderColor: (config.chatLayout?.independentTracksEnabled ?? false) ? `${secondaryThemeColor}55` : uiTheme.border,
                        color: uiTheme.text,
                      }}
                    >
                      <span>{(config.chatLayout?.independentTracksEnabled ?? false) ? t('common.enabled') : t('common.disabled')}</span>
                    </button>
                  </div>
                  {(config.chatLayout?.independentTracksEnabled ?? false) ? (
                    <>
                      <div className="space-y-1.5">
                        <span className="text-xs opacity-70">{t('project.trackCount')}</span>
                        {renderNumberInput(config.chatLayout?.trackCount ?? 1, (value) => updateChatLayout('trackCount', Math.max(1, Math.round(value))), { integer: true, min: 1, step: 1, className: `w-full border rounded-md px-3 py-2 text-sm focus:outline-none ${inputClass}`, style: inputSurfaceStyle })}
                      </div>
                      <div className="col-span-2 text-[0.6875rem] opacity-60 leading-relaxed">
                        {t('project.trackModeHelp')}
                      </div>
                    </>
                  ) : null}
                </div>
              </div>

              <hr style={{ borderColor: uiTheme.border }} />

              <div ref={registerSettingsSection('project-timestamp')} className="space-y-2">
                <span className="text-xs font-semibold flex items-center gap-1 opacity-80"><Type size={12} /> {t('project.timestampStyle')}</span>
                <div className="grid grid-cols-2 gap-3">
                  <div className="space-y-1.5">
                    <span className="text-xs opacity-70">{t('project.timestampSize')}</span>
                    {renderNumberInput(config.chatLayout?.timestampSize ?? 16, (value) => updateChatLayout('timestampSize', value), { className: `w-full border rounded-md px-3 py-2 text-sm focus:outline-none ${inputClass}`, style: inputSurfaceStyle })}
                  </div>
                  <div className="space-y-1.5">
                    <span className="text-xs opacity-70">{t('project.timestampColor')}</span>
                    {renderColorInput(config.chatLayout?.timestampColor || '#FFFFFFA6', (value) => updateChatLayout('timestampColor', value))}
                  </div>
                </div>
                <div className="space-y-1.5">
                  <span className="text-xs opacity-70">{t('project.timestampFont')}</span>
                  {renderFontFamilyFields(config.chatLayout?.timestampFontFamily, (value) => updateChatLayout('timestampFontFamily', value))}
                </div>
              </div>

              <hr style={{ borderColor: uiTheme.border }} />

                <div ref={registerSettingsSection('project-animation')} className="space-y-2">
                  <div className="grid grid-cols-2 gap-3">
                  <div className="space-y-1.5">
                    <span className="text-xs font-semibold opacity-80 inline-flex items-center gap-1">
                      {t('project.animationStyle')}
                      <Tooltip content={t('project.animationStyleTip')} placement="bottom" width={224} className="inline-flex" backgroundColor={isDarkMode ? 'rgba(17, 24, 39, 0.78)' : 'rgba(255, 255, 255, 0.78)'} borderColor={`${secondaryThemeColor}33`} textColor={uiTheme.text}>
                        <span className="inline-flex h-4 w-4 cursor-help items-center justify-center rounded-full border text-[0.625rem] font-semibold" style={{ borderColor: `${secondaryThemeColor}66`, color: secondaryThemeColor, backgroundColor: `${secondaryThemeColor}14` }}>?</span>
                      </Tooltip>
                    </span>
                    <select
                      value={config.chatLayout?.animationStyle || 'rise'}
                      onChange={(e) => updateChatLayout('animationStyle', e.target.value)}
                      className={`w-full border rounded-md px-3 py-2 text-sm focus:outline-none ${inputClass}`}
                      style={inputSurfaceStyle}
                    >
                      <option value="none">{t('anim.none')}</option>
                      <option value="fade">{t('anim.fade')}</option>
                      <option value="rise">{t('anim.rise')}</option>
                      <option value="pop">{t('anim.pop')}</option>
                      <option value="slide">{t('anim.slide')}</option>
                      <option value="blur">{t('anim.blur')}</option>
                    </select>
                  </div>
                  <div className="space-y-1.5">
                    <div className="flex justify-between items-center">
                      <span className="text-xs font-semibold opacity-80">{t('project.animationSpeed')}</span>
                      <span className="text-xs font-mono px-1.5 py-0.5 rounded" style={{ color: themeColor, backgroundColor: `${themeColor}18` }}>{(config.chatLayout?.animationDuration ?? 0.2).toFixed(2)}s</span>
                    </div>
                    <input
                      type="range"
                      min="0.01"
                      max="0.5"
                      step="0.01"
                      value={config.chatLayout?.animationDuration ?? 0.2}
                      onChange={(e) => previewChatLayout('animationDuration', Number(parseFloat(e.target.value).toFixed(2)))}
                      className="w-full"
                      style={themedRangeStyle}
                    />
                  </div>
                  </div>
                  <div className="space-y-1.5 pt-1">
                    <label className="block text-xs opacity-70">{t('project.interruptionEffect')}</label>
                    <button
                      type="button"
                      onClick={() => updateChatLayout('interruptionEnabled', !(config.chatLayout?.interruptionEnabled ?? true))}
                      className="w-full flex items-center justify-between rounded-md border px-3 py-2 text-sm transition-colors"
                      style={{
                        backgroundColor: (config.chatLayout?.interruptionEnabled ?? true) ? `${secondaryThemeColor}14` : uiTheme.panelBgSubtle,
                        borderColor: (config.chatLayout?.interruptionEnabled ?? true) ? `${secondaryThemeColor}55` : uiTheme.border,
                        color: uiTheme.text,
                      }}
                    >
                      <span>{(config.chatLayout?.interruptionEnabled ?? true) ? t('common.enabled') : t('common.disabled')}</span>
                    </button>
                    <p className="text-[0.6875rem] opacity-60 leading-relaxed">{t('project.interruptionEffectHelp')}</p>
                  </div>
                </div>
             </div>

            <div ref={registerSettingsSection('project-background')} className="p-4 rounded-xl border space-y-4 shadow-sm" style={{ backgroundColor: uiTheme.cardBg, borderColor: uiTheme.border, boxShadow: `0 6px 18px ${uiTheme.shadow}` }}>
              <label className="flex items-center gap-2 text-sm font-medium border-b pb-1" style={{ borderColor: uiTheme.border, color: uiTheme.text }}>
                <ImageIcon size={14} /> {t('project.background')}
              </label>
              <div className="space-y-1.5">
                <span className="text-xs opacity-70">{t('project.backgroundPath')}</span>
                <div className="flex gap-2">
                  <input
                    type="text"
                    value={config.background?.image || ''}
                    data-paste-owner="global-background"
                    onChange={(e) => updateBackground('image', e.target.value)}
                    onPaste={createImageAwarePathPasteHandler(['png', 'jpg', 'jpeg', 'webp', 'gif', 'mp4', 'webm', 'mov', 'mkv'], 'global-background')}
                    title={t('project.quickPasteFilePathTip')}
                    className={`flex-1 w-full border rounded-md px-3 py-2 text-xs focus:outline-none ${inputClass}`}
                    style={inputSurfaceStyle}
                  />
                  {onSelectImage && (
                    <button
                      onClick={async () => {
                        const expectedProjectIdentity = projectIdentityRef.current;
                        const path = await onSelectImage();
                        if (path && projectIdentityRef.current === expectedProjectIdentity) updateBackground('image', path);
                      }}
                      className="px-3 border rounded-md flex items-center justify-center transition-colors"
                      style={{ borderColor: uiTheme.border, backgroundColor: uiTheme.panelBgSubtle }}
                      title={t('project.selectLocalImage')}
                    >
                      <FolderOpen size={16} style={{ color: uiTheme.textMuted }} />
                    </button>
                  )}
                </div>
              </div>
              <div className="space-y-1.5">
                <span className="text-xs opacity-70">{t('project.assPath')}</span>
                <input
                  type="text"
                  value={config.assPath || ''}
                  readOnly
                  className={`w-full border rounded-md px-3 py-2 text-xs focus:outline-none ${inputClass}`}
                  style={{ ...inputSurfaceStyle, backgroundColor: uiTheme.panelBgSubtle, color: uiTheme.textMuted, cursor: 'default' }}
                />
              </div>
              <div className="space-y-1.5">
                <span className="text-xs opacity-70">{t('project.audioPath')}</span>
                <input
                  type="text"
                  value={config.audioPath || ''}
                  readOnly
                  className={`w-full border rounded-md px-3 py-2 text-xs focus:outline-none ${inputClass}`}
                  style={{ ...inputSurfaceStyle, backgroundColor: uiTheme.panelBgSubtle, color: uiTheme.textMuted, cursor: 'default' }}
                />
                <div className="text-[0.6875rem]" style={{ color: uiTheme.textMuted }}>{t('project.resourcePathReadonlyHint')}</div>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div className="space-y-1.5">
                  <span className="text-xs opacity-70">{t('project.backgroundFit')}</span>
                  <select
                    value={config.background?.fit || 'cover'}
                    onChange={(e) => updateBackground('fit', e.target.value)}
                    className={`w-full border rounded-md px-3 py-2 text-xs focus:outline-none ${inputClass}`}
                    style={inputSurfaceStyle}
                  >
                    <option value="cover">{t('project.fitCover')}</option>
                    <option value="contain">{t('project.fitContain')}</option>
                    <option value="fill">{t('project.fitFill')}</option>
                  </select>
                </div>
                <div className="space-y-1.5">
                  <span className="text-xs opacity-70">{t('project.backgroundPosition')}</span>
                  <select
                    value={config.background?.position || 'center'}
                    onChange={(e) => updateBackground('position', e.target.value)}
                    className={`w-full border rounded-md px-3 py-2 text-xs focus:outline-none ${inputClass}`}
                    style={inputSurfaceStyle}
                  >
                    <option value="center">{t('project.posCenter')}</option>
                    <option value="top">{t('project.posTop')}</option>
                    <option value="bottom">{t('project.posBottom')}</option>
                    <option value="left">{t('project.posLeft')}</option>
                    <option value="right">{t('project.posRight')}</option>
                    <option value="top-left">{t('project.posTopLeft')}</option>
                    <option value="top-right">{t('project.posTopRight')}</option>
                    <option value="bottom-left">{t('project.posBottomLeft')}</option>
                    <option value="bottom-right">{t('project.posBottomRight')}</option>
                  </select>
                </div>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div className="space-y-1.5">
                  <div className="flex justify-between items-center">
                    <span className="text-xs opacity-70 inline-flex items-center gap-1">
                      {t('project.blur')}
                      <Tooltip content={t('project.blurTip')} placement="right-top" width={240} className="inline-flex" backgroundColor={isDarkMode ? 'rgba(17, 24, 39, 0.78)' : 'rgba(255, 255, 255, 0.78)'} borderColor={`${secondaryThemeColor}33`} textColor={uiTheme.text}>
                        <span className="inline-flex h-4 w-4 cursor-help items-center justify-center rounded-full border text-[0.625rem] font-semibold" style={{ borderColor: `${secondaryThemeColor}66`, color: secondaryThemeColor, backgroundColor: `${secondaryThemeColor}14` }}>?</span>
                      </Tooltip>
                    </span>
                    <span className="text-xs font-mono px-1.5 py-0.5 rounded" style={{ color: themeColor, backgroundColor: `${themeColor}18` }}>{config.background?.blur || 0}px</span>
                  </div>
                  <input
                    type="range"
                    min="0"
                    max="50"
                    value={config.background?.blur || 0}
                    onChange={(e) => previewBackground('blur', parseInt(e.target.value))}
                    className="w-full"
                    style={themedRangeStyle}
                  />
                </div>
                <div className="space-y-1.5">
                  <div className="flex justify-between items-center">
                    <span className="text-xs opacity-70">{t('project.brightness')}</span>
                    <span className="text-xs font-mono px-1.5 py-0.5 rounded" style={{ color: themeColor, backgroundColor: `${themeColor}18` }}>{Math.round((config.background?.brightness ?? 1) * 100)}%</span>
                  </div>
                  <input
                    type="range"
                    min="0.1"
                    max="2.0"
                    step="0.05"
                    value={config.background?.brightness ?? 1.0}
                    onChange={(e) => previewBackground('brightness', parseFloat(e.target.value))}
                    className="w-full"
                    style={themedRangeStyle}
                  />
                </div>
              </div>
            </div>
          </div>
        )}

        {activeTab === 'assets' && (
          <div className="space-y-4">
               <div className="rounded-xl border p-3 space-y-3 shadow-sm" style={{ borderColor: uiTheme.border, backgroundColor: uiTheme.cardBg, boxShadow: `0 6px 18px ${uiTheme.shadow}` }}>
                <div ref={backgroundSectionHeaderRef} className="flex items-center justify-between">
                  <label className="flex items-center gap-2 text-sm font-medium" style={{ color: uiTheme.text }}>
                    <LayoutTemplate size={14} /> {t('project.insertImages')}
                  </label>
                </div>

                <div className="grid grid-cols-3 gap-2">
                   <button type="button" onClick={() => addBackgroundSlide('image')} data-testid="add-image-asset" title={t('project.addImageAsset')} className="flex min-w-0 items-center justify-center gap-1.5 overflow-hidden whitespace-nowrap px-2 py-2 rounded-lg border text-xs font-medium transition-all duration-300" style={{ borderColor: uiTheme.border, backgroundColor: uiTheme.panelBgSubtle, color: secondaryThemeColor, boxShadow: `0 0 12px ${themeColor}44` }} onMouseEnter={(e) => { e.currentTarget.style.backgroundColor = `${secondaryThemeColor}14`; e.currentTarget.style.boxShadow = `0 0 20px ${themeColor}66, 0 0 40px ${themeColor}22`; }} onMouseLeave={(e) => { e.currentTarget.style.backgroundColor = uiTheme.panelBgSubtle; e.currentTarget.style.boxShadow = `0 0 12px ${themeColor}44`; }}>
                    <ImageIcon size={16} className="shrink-0" /> <span className="truncate">{t('project.addImageAsset')}</span>
                  </button>
                  <button type="button" onClick={() => addBackgroundSlide('text')} data-testid="add-text-asset" title={t('project.addTextAsset')} className="flex min-w-0 items-center justify-center gap-1.5 overflow-hidden whitespace-nowrap px-2 py-2 rounded-lg border text-xs font-medium transition-all duration-300" style={{ borderColor: uiTheme.border, backgroundColor: uiTheme.panelBgSubtle, color: themeColor, boxShadow: `0 0 12px ${secondaryThemeColor}44` }} onMouseEnter={(e) => { e.currentTarget.style.backgroundColor = `${themeColor}14`; e.currentTarget.style.boxShadow = `0 0 20px ${secondaryThemeColor}66, 0 0 40px ${secondaryThemeColor}22`; }} onMouseLeave={(e) => { e.currentTarget.style.backgroundColor = uiTheme.panelBgSubtle; e.currentTarget.style.boxShadow = `0 0 12px ${secondaryThemeColor}44`; }}>
                    <Type size={16} className="shrink-0" /> <span className="truncate">{t('project.addTextAsset')}</span>
                  </button>
                  <button type="button" onClick={() => addBackgroundSlide('audio-viz')} data-testid="add-audio-viz" title={t('project.addAudioVizAsset')} className="flex min-w-0 items-center justify-center gap-1.5 overflow-hidden whitespace-nowrap px-2 py-2 rounded-lg border text-xs font-medium transition-all duration-300" style={{ borderColor: uiTheme.border, backgroundColor: uiTheme.panelBgSubtle, color: secondaryThemeColor, boxShadow: `0 0 12px ${themeColor}44` }} onMouseEnter={(e) => { e.currentTarget.style.backgroundColor = `${secondaryThemeColor}14`; e.currentTarget.style.boxShadow = `0 0 20px ${themeColor}66, 0 0 40px ${themeColor}22`; }} onMouseLeave={(e) => { e.currentTarget.style.backgroundColor = uiTheme.panelBgSubtle; e.currentTarget.style.boxShadow = `0 0 12px ${themeColor}44`; }}>
                    <AudioLines size={16} className="shrink-0" /> <span className="truncate">{t('project.addAudioVizAsset')}</span>
                  </button>
                </div>

                {backgroundSlides.length > 0 ? (
                  <>
                    <div ref={backgroundSlideTabsRef} className="flex flex-col gap-1 max-h-[260px] overflow-y-auto custom-scrollbar">                      {tabOrderedSlides.map((slide: any, index: number) => {
                        const fallbackLabel = slide.type === 'text'
                          ? `${t('project.assetTypeText')}${index + 1}`
                          : slide.type === 'audio-viz'
                          ? `${t('project.assetTypeAudioViz')}${index + 1}`
                          : `${t('project.assetTypeImage')}${index + 1}`;
                        const label = (slide.name || '').trim() || fallbackLabel;
                        const isActive = (currentBackgroundSlide?.id || activeBackgroundSlideTab) === slide.id;
                        const previewSrc = slide.type === 'image' && slide.image ? (resolveAssetSrc ? resolveAssetSrc(slide.image) : slide.image) : null;
                        return (
                          <div
                            key={slide.id}
                            data-slide-tab-id={slide.id}
                            draggable
                            onMouseLeave={() => setHoveredLayerPreview(null)}
                            onDragStart={(event) => {
                              event.dataTransfer.effectAllowed = 'move';
                              event.dataTransfer.setData('application/x-pomchat-insert-image-tab', slide.id);
                              setDragTabOrderIds(tabOrderIds);
                              setDraggingBackgroundSlideId(slide.id);
                            }}
                            onDragOver={(event) => event.preventDefault()}
                            onDrop={() => {
                              if (draggingBackgroundSlideId) {
                                reorderBackgroundSlideTabs(draggingBackgroundSlideId, slide.id);
                                setDraggingBackgroundSlideId(null);
                              }
                            }}
                            onDragEnd={() => setDraggingBackgroundSlideId(null)}
                            onClick={() => {
                              setActiveBackgroundSlideTab(slide.id);
                              onActiveInsertImageChange?.(slide.id);
                            }}
                            onDoubleClick={() => {
                              setActiveBackgroundSlideTab(slide.id);
                              onActiveInsertImageChange?.(slide.id);
                              if (typeof slide.start === 'number' && onSeek) {
                                onSeek(slide.start);
                              }
                            }}
                            className="flex items-center gap-2 px-2 py-2 rounded-lg text-xs transition-colors border cursor-pointer"
                            style={isActive ? { backgroundColor: `${themeColor}14`, borderColor: themeColor } : { backgroundColor: uiTheme.panelBg, borderColor: uiTheme.border }}
                          >
                            <span className="shrink-0 w-6 text-center text-[0.625rem] font-mono font-bold" style={{ color: slide.layer === 'overlay' ? secondaryThemeColor : themeColor }}>
                              {((slide.layer === 'overlay' ? (slide.overlayOrder ?? 0) : (slide.backgroundOrder ?? 0)) + 1)}
                            </span>
                            <div className="shrink-0 w-8 h-8 rounded border flex items-center justify-center overflow-hidden" style={{ borderColor: uiTheme.border, backgroundColor: uiTheme.panelBgSubtle }}>
                              {slide.type === 'image' && previewSrc ? (
                                <img src={previewSrc} alt="" className="w-full h-full object-cover" referrerPolicy="no-referrer" onError={(e) => { e.currentTarget.style.display = 'none'; }} />
                              ) : slide.type === 'audio-viz' ? (
                                <AudioLines size={14} style={{ color: slide.audioVizColorMode === 'gradient' ? secondaryThemeColor : (slide.audioVizColor || secondaryThemeColor) }} />
                              ) : slide.type === 'text' ? (
                                <div className="px-1 text-[0.5rem] leading-tight text-center line-clamp-2" style={{ color: slide.textColor || uiTheme.textMuted }}>
                                  {(slide.text || '').slice(0, 6)}
                                </div>
                              ) : (
                                <ImageIcon size={12} style={{ color: uiTheme.textMuted }} />
                              )}
                            </div>
                            <span className="shrink-0 inline-flex items-center justify-center text-[0.625rem] cursor-pointer" style={{ color: slide.type === 'text' ? secondaryThemeColor : themeColor }} onMouseEnter={(e) => setHoveredLayerPreview(slide.type === 'image' && slide.image ? { type: 'image', x: e.clientX, y: e.clientY, image: previewSrc ?? undefined } : slide.type === 'text' ? { type: 'text', x: e.clientX, y: e.clientY, text: slide.text, textColor: slide.textColor, fontFamily: slide.fontFamily, fontSize: slide.fontSize, fontWeight: slide.fontWeight } : null)}>
                              {slide.type === 'text' ? <Type size={10} /> : <ImageIcon size={10} />}
                            </span>
                            <span className="flex-1 truncate" style={{ color: isActive ? uiTheme.text : uiTheme.textMuted }}>{label}</span>
                            <button type="button" onClick={(e) => { e.stopPropagation(); updateBackgroundSlide(slide.id, (s) => ({ ...s, visible: s.visible === false })); }} className="shrink-0 p-1 rounded hover:opacity-80" style={{ color: slide.visible === false ? uiTheme.textMuted : secondaryThemeColor }} title={slide.visible === false ? t('project.showAsset') : t('project.hideAsset')}>{slide.visible === false ? <EyeOff size={12} /> : <Eye size={12} />}</button>
                            <button type="button" onClick={(e) => { e.stopPropagation(); duplicateBackgroundSlide(slide.id); }} className="shrink-0 p-1 rounded hover:opacity-80" style={{ color: secondaryThemeColor }} title={t('project.duplicateAsset')}><Copy size={12} /></button>
                            <button type="button" onClick={(e) => { e.stopPropagation(); removeBackgroundSlide(slide.id); }} className="shrink-0 p-1 rounded hover:opacity-80" style={{ color: '#ef4444' }}><Trash2 size={12} /></button>
                          </div>
                        );
                      })}
                    </div>

                    {hoveredLayerPreview && typeof document !== 'undefined' ? createPortal(
                      <div className="fixed z-[9999] rounded-lg border shadow-xl pointer-events-none animate-[slideRight_200ms_ease-out]" style={{ left: Math.min(hoveredLayerPreview.x + 12, window.innerWidth - 260), top: Math.min(hoveredLayerPreview.y - 20, window.innerHeight - 200), borderColor: uiTheme.border, backgroundColor: uiTheme.panelBgElevated, boxShadow: `0 8px 28px ${secondaryThemeColor}22, 0 0 0 1px ${secondaryThemeColor}18`, animation: 'slideRight 200ms ease-out' }}>
                        {hoveredLayerPreview.type === 'image' && hoveredLayerPreview.image ? (
                          <img src={resolveAssetSrc ? resolveAssetSrc(hoveredLayerPreview.image) : hoveredLayerPreview.image} alt="" className="max-w-[240px] max-h-[160px] object-contain rounded" referrerPolicy="no-referrer" />
                        ) : hoveredLayerPreview.type === 'text' ? (
                          <div className="p-3 text-sm leading-relaxed whitespace-pre-wrap max-w-[240px] max-h-[160px] overflow-y-auto" style={{ color: hoveredLayerPreview.textColor || uiTheme.text, fontFamily: hoveredLayerPreview.fontFamily || 'system-ui', fontSize: `${Math.min(18, (hoveredLayerPreview.fontSize ?? 96) / 6)}px`, fontWeight: hoveredLayerPreview.fontWeight || '700' }}>{hoveredLayerPreview.text}</div>
                        ) : null}
                      </div>,
                      document.body
                    ) : null}

                    {currentBackgroundSlide ? (
                      <div className="space-y-3">
                        <div className="flex items-center gap-2 min-w-0">
                          <div className="shrink-0 w-10 h-10 rounded-md border flex items-center justify-center overflow-hidden" style={{ borderColor: uiTheme.border, backgroundColor: uiTheme.panelBg }}>
                            {currentBackgroundSlide.type === 'audio-viz' ? (
                              <AudioLines size={18} style={{ color: secondaryThemeColor }} />
                            ) : currentBackgroundSlide.type === 'text' ? (
                              <div className="px-1 text-[0.625rem] leading-tight font-semibold text-center" style={{ color: currentBackgroundSlide.textColor || uiTheme.text }}>
                                {(currentBackgroundSlide.text || 'T').slice(0, 2)}
                              </div>
                            ) : currentBackgroundSlide.image ? (
                              <img src={resolveAssetSrc ? resolveAssetSrc(currentBackgroundSlide.image) : currentBackgroundSlide.image} alt={t('image.assetPreview')} className="w-full h-full object-cover" />
                            ) : (
                              <div className="text-[0.625rem] opacity-50">IMG</div>
                            )}
                          </div>
                          <input
                            type="text"
                            value={currentBackgroundSlide.name || ''}
                            onChange={(e) => updateBackgroundSlide(currentBackgroundSlide.id, (slide) => ({ ...slide, name: e.target.value }))}
                            placeholder={t('project.insertImageNamePlaceholder')}
                            className={`min-w-0 flex-1 border rounded-md px-3 py-2 text-xs focus:outline-none ${inputClass}`}
                            style={inputSurfaceStyle}
                          />
                          <button
                            type="button"
                            onClick={() => updateBackgroundSlide(currentBackgroundSlide.id, (slide) => ({ ...slide, visible: slide.visible === false }))}
                            className="shrink-0 p-2 rounded border"
                            style={{ borderColor: uiTheme.border, color: currentBackgroundSlide.visible === false ? uiTheme.textMuted : themeColor }}
                            title={currentBackgroundSlide.visible === false ? t('project.showAsset') : t('project.hideAsset')}
                          >
                            {currentBackgroundSlide.visible === false ? <EyeOff size={14} /> : <Eye size={14} />}
                          </button>
                          <button type="button" onClick={() => duplicateBackgroundSlide(currentBackgroundSlide.id)} className="shrink-0 p-2 rounded border" style={{ borderColor: uiTheme.border, color: secondaryThemeColor }} title={t('project.duplicateAsset')}>
                            <Copy size={14} />
                          </button>
                          <button type="button" onClick={() => removeBackgroundSlide(currentBackgroundSlide.id)} className="shrink-0 p-2 rounded border" style={{ borderColor: uiTheme.border, color: '#ef4444' }}>
                            <Trash2 size={14} />
                          </button>
                        </div>

                        {(currentBackgroundSlide.type || 'image') === 'image' ? (
                          <div className="space-y-1.5">
                            <div className="flex gap-2">
                              <input
                                type="text"
                                value={currentBackgroundSlide.image || ''}
                                data-paste-owner={currentBackgroundSlide.id}
                                onChange={(e) => updateBackgroundSlide(currentBackgroundSlide.id, (slide) => ({ ...slide, image: e.target.value }))}
                                onPaste={createImageAwarePathPasteHandler(
                                  ['png', 'jpg', 'jpeg', 'webp', 'gif', 'mp4', 'webm', 'mov', 'mkv'],
                                  currentBackgroundSlide.id,
                                  currentBackgroundSlide.id,
                                )}
                                title={t('project.quickPasteFilePathTip')}
                                className={`flex-1 w-full border rounded-md px-3 py-2 text-xs focus:outline-none ${inputClass}`}
                                style={inputSurfaceStyle}
                                placeholder={t('project.insertImagePath')}
                              />
                              {onSelectImage && (
                                <button
                                  type="button"
                                  onClick={async () => {
                                    const expectedProjectIdentity = projectIdentityRef.current;
                                    const path = await onSelectImage();
                                    if (path && projectIdentityRef.current === expectedProjectIdentity) {
                                      const naturalSize = await loadAssetNaturalSize(path);
                                      if (projectIdentityRef.current !== expectedProjectIdentity) return;
                                      updateBackgroundSlide(currentBackgroundSlide.id, (slide) => ({
                                        ...slide,
                                        image: path,
                                        intrinsicWidth: naturalSize?.width,
                                        intrinsicHeight: naturalSize?.height,
                                      }));
                                      activateImageSlideEditing(currentBackgroundSlide.id);
                                    }
                                  }}
                                  className="px-3 border rounded-md flex items-center justify-center transition-colors"
                                  style={{ borderColor: uiTheme.border, backgroundColor: uiTheme.panelBg }}
                                  title={t('project.selectLocalImage')}
                                >
                                  <FolderOpen size={16} style={{ color: uiTheme.textMuted }} />
                                </button>
                              )}
                            </div>
                            <div className="text-[0.6875rem]" style={{ color: uiTheme.textMuted }}>
                              {t('project.quickPasteFilePathTip')}
                            </div>
                          </div>
                        ) : currentBackgroundSlide.type === 'text' ? (
                          <div className="space-y-1.5">
                            <span className="text-xs opacity-70">{t('project.textContent')}</span>
                            <textarea
                              value={currentBackgroundSlide.text || ''}
                              onChange={(e) => updateBackgroundSlide(currentBackgroundSlide.id, (slide) => ({ ...slide, text: e.target.value }))}
                              className={`w-full border rounded-md px-3 py-2 text-sm focus:outline-none ${inputClass}`}
                              style={{ ...inputSurfaceStyle, minHeight: '88px', resize: 'vertical' }}
                            />
                          </div>
                        ) : null}

                        <div className="space-y-1.5">
                          <div className="flex gap-2">
                            <button type="button" onClick={() => {
                              onSeek?.(currentBackgroundSlide.start ?? 0);
                              onEditInsertImage?.(currentBackgroundSlide.id);
                            }} className="flex-1 h-8 rounded-md border px-2.5 text-[0.6875rem] transition-colors inline-flex items-center justify-center gap-1.5 font-medium leading-none" style={{ borderColor: `${secondaryThemeColor}66`, backgroundColor: `${secondaryThemeColor}16`, color: uiTheme.text, boxShadow: `0 6px 16px ${secondaryThemeColor}18` }}>
                              <Pencil size={14} style={{ color: secondaryThemeColor }} />
                              {currentBackgroundSlide.type === 'text'
                                ? t('project.editTextAsset')
                                : currentBackgroundSlide.type === 'audio-viz'
                                ? t('project.editAudioVizAsset')
                                : t('project.editImageAsset')}
                            </button>
                            <button type="button" onClick={() => {
                              const duration = (currentBackgroundSlide.end ?? 0) - (currentBackgroundSlide.start ?? 0);
                              updateBackgroundSlide(currentBackgroundSlide.id, (slide) => ({
                                ...slide,
                                start: Number(readCurrentTime().toFixed(2)),
                                end: Number((Number(readCurrentTime().toFixed(2)) + Math.max(0.01, duration)).toFixed(2)),
                              }));
                            }} className="shrink-0 h-8 rounded-md border px-2 text-xs transition-colors inline-flex items-center justify-center" title={t('project.shiftToCurrentTime')} style={{ borderColor: uiTheme.border, backgroundColor: uiTheme.panelBg, color: uiTheme.text }}>
                              <SkipForward size={14} style={{ color: secondaryThemeColor, transform: 'scaleX(-1)' }} />
                            </button>
                          </div>
                        </div>

                        <div className="grid grid-cols-2 gap-3">
                          <div className="space-y-1.5">
                            <span className="text-xs opacity-70">{t('project.slideStartSeconds')}</span>
                            <div className="flex gap-2">
                              <div className="flex-1">
                                {renderNumberInput(currentBackgroundSlide.start ?? 0, (value) => updateBackgroundSlide(currentBackgroundSlide.id, (slide) => ({ ...slide, start: Math.max(0, value) })), { time: true, min: 0, max: currentBackgroundSlide.end ?? 3, step: 0.01, className: `w-full border rounded-md px-3 py-2 text-sm focus:outline-none ${inputClass}`, style: inputSurfaceStyle })}
                              </div>
                              <button type="button" onClick={() => onSeek?.(currentBackgroundSlide.start ?? 0)} className="px-2 border rounded-md text-xs shrink-0" style={{ borderColor: uiTheme.border, backgroundColor: uiTheme.panelBg }} title={t('project.jumpToTime')}>
                                <Clock3 size={12} />
                              </button>
                              <button type="button" onClick={() => updateBackgroundSlide(currentBackgroundSlide.id, (slide) => ({ ...slide, start: Number(readCurrentTime().toFixed(2)) }))} className="px-2 border rounded-md text-xs shrink-0" style={{ borderColor: uiTheme.border, backgroundColor: uiTheme.panelBg }} title={t('project.useCurrentTime')}>
                                <SkipForward size={12} style={{ color: secondaryThemeColor, transform: 'scaleX(-1)' }} />
                              </button>
                            </div>
                          </div>
                          <div className="space-y-1.5">
                            <span className="text-xs opacity-70">{t('project.slideEndSeconds')}</span>
                            <div className="flex gap-2">
                              <div className="flex-1">
                                {renderNumberInput(currentBackgroundSlide.end ?? 3, (value) => updateBackgroundSlide(currentBackgroundSlide.id, (slide) => ({ ...slide, end: Math.max(slide.start ?? 0, value) })), { time: true, min: currentBackgroundSlide.start ?? 0, step: 0.01, className: `w-full border rounded-md px-3 py-2 text-sm focus:outline-none ${inputClass}`, style: inputSurfaceStyle })}
                              </div>
                              <button type="button" onClick={() => onSeek?.(currentBackgroundSlide.end ?? 0)} className="px-2 border rounded-md text-xs shrink-0" style={{ borderColor: uiTheme.border, backgroundColor: uiTheme.panelBg }} title={t('project.jumpToTime')}>
                                <Clock3 size={12} />
                              </button>
                              <button type="button" onClick={() => updateBackgroundSlide(currentBackgroundSlide.id, (slide) => ({ ...slide, end: Math.max(slide.start ?? 0, Number(readCurrentTime().toFixed(2))) }))} className="px-2 border rounded-md text-xs shrink-0" style={{ borderColor: uiTheme.border, backgroundColor: uiTheme.panelBg }} title={t('project.useCurrentTime')}>
                                <SkipForward size={12} style={{ color: secondaryThemeColor }} />
                              </button>
                            </div>
                          </div>
                        </div>

                        <div className="grid grid-cols-2 gap-3">
                          <div className="space-y-1.5">
                            <span className="text-xs opacity-70">{t('project.slideScale')}</span>
                            {renderNumberInput(currentBackgroundSlide.scale ?? 1, (value) => updateBackgroundSlide(currentBackgroundSlide.id, (slide) => ({ ...slide, scale: Math.max(0.1, value) })), { min: 0.1, step: 0.05, className: `w-full border rounded-md px-3 py-2 text-sm focus:outline-none ${inputClass}`, style: inputSurfaceStyle })}
                          </div>
                          <div className="space-y-1.5">
                            <div className="flex justify-between items-center gap-2">
                              <span className="text-xs opacity-70">{t('project.slideRotation')}</span>
                              <span className="text-xs font-mono px-1.5 py-0.5 rounded shrink-0" style={{ color: themeColor, backgroundColor: `${themeColor}18` }}>{Math.round(currentBackgroundSlide.rotation ?? 0)}°</span>
                            </div>
                            <input
                              type="range"
                              min="-180"
                              max="180"
                              step="1"
                              value={currentBackgroundSlide.rotation ?? 0}
                              aria-label={t('project.slideRotation')}
                              data-testid="asset-rotation"
                              onChange={(event) => updateBackgroundSlide(currentBackgroundSlide.id, (slide) => ({ ...slide, rotation: Number(event.target.value) }))}
                              className="w-full"
                              style={themedRangeStyle}
                            />
                          </div>
                        </div>

                        <div className="grid grid-cols-2 gap-3">
                          <div className="space-y-1.5">
                            <span className="text-xs opacity-70">{t('project.slideOffsetX')}</span>
                            {renderNumberInput(currentBackgroundSlide.offsetX ?? 0, (value) => updateBackgroundSlide(currentBackgroundSlide.id, (slide) => ({ ...slide, offsetX: value })), { step: 2, className: `w-full border rounded-md px-3 py-2 text-sm focus:outline-none ${inputClass}`, style: inputSurfaceStyle })}
                          </div>
                          <div className="space-y-1.5">
                            <span className="text-xs opacity-70">{t('project.slideOffsetY')}</span>
                            {renderNumberInput(currentBackgroundSlide.offsetY ?? 0, (value) => updateBackgroundSlide(currentBackgroundSlide.id, (slide) => ({ ...slide, offsetY: value })), { step: 2, className: `w-full border rounded-md px-3 py-2 text-sm focus:outline-none ${inputClass}`, style: inputSurfaceStyle })}
                          </div>
                        </div>

                        <div className="space-y-2">
                          <span className="text-xs opacity-70">{t('project.assetAlign')}</span>
                          <div className="grid grid-cols-3 gap-2">
                            {([
                              ['center-horizontal', t('project.alignHorizontalCenter')],
                              ['center-vertical', t('project.alignVerticalCenter')],
                              ['align-left', t('project.alignLeftEdge')],
                              ['align-right', t('project.alignRightEdge')],
                              ['align-top', t('project.alignTopEdge')],
                              ['align-bottom', t('project.alignBottomEdge')],
                            ] as const).map(([mode, label]) => (
                              <button
                                key={mode}
                                type="button"
                                onClick={() => onAlignInsertAsset?.(mode)}
                                className="rounded-md border px-2 py-2 text-[0.6875rem] transition-colors"
                                style={{ borderColor: uiTheme.border, backgroundColor: uiTheme.panelBg, color: uiTheme.text }}
                              >
                                {label}
                              </button>
                            ))}
                          </div>
                        </div>

                        <div className="grid grid-cols-2 gap-3">
                          <div className="space-y-1.5">
                            <span className="text-xs opacity-70 inline-flex items-center gap-1 h-4">
                              {t('project.insertImageLayer')}
                              <Tooltip content={t('project.insertImageLayerTip')} placement="bottom" width={240} className="inline-flex" backgroundColor={isDarkMode ? 'rgba(17, 24, 39, 0.78)' : 'rgba(255, 255, 255, 0.78)'} borderColor={`${secondaryThemeColor}33`} textColor={uiTheme.text}>
                                <span className="inline-flex h-4 w-4 cursor-help items-center justify-center rounded-full border text-[0.625rem] font-semibold" style={{ borderColor: `${secondaryThemeColor}66`, color: secondaryThemeColor, backgroundColor: `${secondaryThemeColor}14` }}>?</span>
                              </Tooltip>
                            </span>
                            <select value={currentBackgroundSlide.layer || 'background'} data-testid="asset-layer" onChange={(e) => updateBackgroundSlide(currentBackgroundSlide.id, (slide) => {
                              const nextLayer = e.target.value as 'background' | 'overlay';
                              if (nextLayer === slide.layer) {
                                return { ...slide, layer: nextLayer };
                              }
                              const maxBackgroundOrder = Math.max(-1, ...backgroundSlides.filter((item: any) => item.id !== slide.id && item.layer === 'background').map((item: any) => item.backgroundOrder ?? 0));
                              const maxOverlayOrder = Math.max(-1, ...backgroundSlides.filter((item: any) => item.id !== slide.id && item.layer !== 'background').map((item: any) => item.overlayOrder ?? 0));
                              return {
                                ...slide,
                                layer: nextLayer,
                                backgroundOrder: nextLayer === 'background' ? maxBackgroundOrder + 1 : (slide.backgroundOrder ?? maxBackgroundOrder + 1),
                                overlayOrder: nextLayer === 'overlay' ? maxOverlayOrder + 1 : (slide.overlayOrder ?? maxOverlayOrder + 1),
                              };
                            })} className={`w-full border rounded-md px-3 py-2 text-xs focus:outline-none ${inputClass}`} style={inputSurfaceStyle}>
                              <option value="background">{t('project.insertImageLayerBackground')}</option>
                              <option value="overlay">{t('project.insertImageLayerOverlay')}</option>
                            </select>
                          </div>
                          <div className="space-y-1.5" data-testid="asset-layer-order">
                            <span className="text-xs opacity-70 inline-flex items-center gap-1 h-4">{t('project.insertImageOrder')}</span>
                            {renderNumberInput(
                              (currentBackgroundSlide.layer || 'background') === 'overlay'
                                ? ((currentBackgroundSlide.overlayOrder ?? 0) + 1)
                                : ((currentBackgroundSlide.backgroundOrder ?? 0) + 1),
                              (value) => setBackgroundSlideExplicitOrder(currentBackgroundSlide.id, Math.round(value)),
                              { integer: true, min: 1, step: 1, className: `w-full border rounded-md px-3 py-2 text-sm focus:outline-none ${inputClass}`, style: inputSurfaceStyle }
                            )}
                          </div>
                        </div>

                        {(currentBackgroundSlide.type || 'image') === 'image' ? (
                          <div className="space-y-2">
                            <div className="rounded-lg border p-2.5 space-y-2" style={{ borderColor: uiTheme.border, backgroundColor: uiTheme.panelBgSubtle }}>
                            <div className="grid grid-cols-2 gap-3">
                              <div className="space-y-1.5">
                                <span className="text-xs opacity-70">{t('project.imageBorderColor')}</span>
                                {renderColorInput(currentBackgroundSlide.imageBorderColor || '#FFFFFF', (value) => updateBackgroundSlide(currentBackgroundSlide.id, (slide) => ({ ...slide, imageBorderColor: value })))}
                              </div>
                              <div className="space-y-1.5">
                                <div className="flex justify-between items-center gap-2">
                                  <span className="text-xs opacity-70">{t('project.imageBorderWidth')}</span>
                                  <span className="text-xs font-mono px-1.5 py-0.5 rounded shrink-0" style={{ color: themeColor, backgroundColor: `${themeColor}18` }}>{Math.round((currentBackgroundSlide.imageBorderWidth ?? 0) * 10) / 10}px</span>
                                </div>
                                <input
                                  type="range"
                                  min="0"
                                  max="40"
                                  step="0.5"
                                  value={currentBackgroundSlide.imageBorderWidth ?? 0}
                                  aria-label={t('project.imageBorderWidth')}
                                  data-testid="asset-image-border-width"
                                  onChange={(event) => updateBackgroundSlide(currentBackgroundSlide.id, (slide) => ({ ...slide, imageBorderWidth: Math.max(0, Number(event.target.value)) }))}
                                  className="w-full"
                                  style={themedRangeStyle}
                                />
                              </div>
                            </div>
                            </div>
                            <div className="rounded-lg border p-2.5 space-y-2" style={{ borderColor: uiTheme.border, backgroundColor: uiTheme.panelBgSubtle }}>
                            <div className="grid grid-cols-2 gap-3">
                              <div className="space-y-1.5">
                                <span className="text-xs opacity-70">{t('project.imageShadowColor')}</span>
                                {renderColorInput(currentBackgroundSlide.imageShadowColor || '#00000066', (value) => updateBackgroundSlide(currentBackgroundSlide.id, (slide) => ({ ...slide, imageShadowColor: value })))}
                              </div>
                              <div className="space-y-1.5">
                                <div className="flex justify-between items-center gap-2">
                                  <span className="text-xs opacity-70">{t('project.imageShadowSize')}</span>
                                  <span className="text-xs font-mono px-1.5 py-0.5 rounded shrink-0" style={{ color: themeColor, backgroundColor: `${themeColor}18` }}>{Math.round(currentBackgroundSlide.imageShadowSize ?? 0)}px</span>
                                </div>
                                <input
                                  type="range"
                                  min="0"
                                  max="80"
                                  step="1"
                                  value={currentBackgroundSlide.imageShadowSize ?? 0}
                                  aria-label={t('project.imageShadowSize')}
                                  data-testid="asset-image-shadow-size"
                                  onChange={(event) => updateBackgroundSlide(currentBackgroundSlide.id, (slide) => ({ ...slide, imageShadowSize: Math.max(0, Number(event.target.value)) }))}
                                  className="w-full"
                                  style={themedRangeStyle}
                                />
                              </div>
                            </div>
                            </div>
                          </div>
                        ) : null}

                        {currentBackgroundSlide.type === 'audio-viz' ? (() => {
                          const colors = Array.isArray(currentBackgroundSlide.audioVizColors) && currentBackgroundSlide.audioVizColors.length >= AUDIO_VIZ_MIN_COLORS
                            ? currentBackgroundSlide.audioVizColors
                            : AUDIO_VIZ_DEFAULT_COLORS;
                          const colorMode = currentBackgroundSlide.audioVizColorMode === 'gradient' ? 'gradient' : 'solid';
                          const setViz = (updater: (slide: BackgroundSlideItem) => BackgroundSlideItem) => updateBackgroundSlide(currentBackgroundSlide.id, updater);
                          const fieldClass = `w-full border rounded-md px-3 py-2 text-sm focus:outline-none ${inputClass}`;
                          return <>
                            <div className="rounded-lg border p-2.5 space-y-2" style={{ borderColor: uiTheme.border, backgroundColor: uiTheme.panelBgSubtle }}>
                              <div className="grid grid-cols-2 gap-3">
                                <label className="space-y-1.5">
                                  <span className="text-xs opacity-70">{t('project.audioVizMode')}</span>
                                  <select value={currentBackgroundSlide.audioVizMode === 'energy' ? 'energy' : AUDIO_VIZ_DEFAULT_MODE} data-testid="audio-viz-mode" className={fieldClass} style={inputSurfaceStyle} onChange={(e) => setViz((slide) => ({ ...slide, audioVizMode: e.target.value as 'energy' | 'spectrum' }))}>
                                    <option value="spectrum">{t('project.audioVizModeSpectrum')}</option>
                                    <option value="energy">{t('project.audioVizModeEnergy')}</option>
                                  </select>
                                </label>
                                <label className="space-y-1.5">
                                  <span className="text-xs opacity-70">{t('project.audioVizAlign')}</span>
                                  <select value={currentBackgroundSlide.audioVizAlignment === 'center' ? 'center' : AUDIO_VIZ_DEFAULT_ALIGNMENT} data-testid="audio-viz-align" className={fieldClass} style={inputSurfaceStyle} onChange={(e) => setViz((slide) => ({ ...slide, audioVizAlignment: e.target.value as 'center' | 'bottom' }))}>
                                    <option value="bottom">{t('project.audioVizBottom')}</option>
                                    <option value="center">{t('project.audioVizCenter')}</option>
                                  </select>
                                </label>
                              </div>
                              <div className="grid grid-cols-2 gap-3">
                                <label className="space-y-1.5">
                                  <span className="text-xs opacity-70">{t('project.audioVizCorners')}</span>
                                  <select value={currentBackgroundSlide.audioVizCornerStyle === 'square' ? 'square' : 'rounded'} data-testid="audio-viz-corners" className={fieldClass} style={inputSurfaceStyle} onChange={(e) => setViz((slide) => ({ ...slide, audioVizCornerStyle: e.target.value as 'rounded' | 'square' }))}>
                                    <option value="rounded">{t('project.audioVizRounded')}</option>
                                    <option value="square">{t('project.audioVizSquare')}</option>
                                  </select>
                                </label>
                                <label className="space-y-1.5">
                                  <span className="text-xs opacity-70">{t('project.audioVizColorMode')}</span>
                                  <select value={colorMode} data-testid="audio-viz-color-mode" className={fieldClass} style={inputSurfaceStyle} onChange={(e) => setViz((slide) => ({ ...slide, audioVizColorMode: e.target.value as 'solid' | 'gradient' }))}>
                                    <option value="solid">{t('project.audioVizSolid')}</option>
                                    <option value="gradient">{t('project.audioVizGradient')}</option>
                                  </select>
                                </label>
                              </div>
                            </div>

                            <div className="rounded-lg border p-2.5 space-y-2" style={{ borderColor: uiTheme.border, backgroundColor: uiTheme.panelBgSubtle }}>
                              {colorMode === 'solid' ? (
                                <div className="space-y-1.5">
                                  <span className="text-xs opacity-70">{t('project.audioVizColor')}</span>
                                  <div data-testid="audio-viz-color">{renderColorInput(currentBackgroundSlide.audioVizColor || AUDIO_VIZ_DEFAULT_COLOR, (value) => setViz((slide) => ({ ...slide, audioVizColor: value })))}</div>
                                </div>
                              ) : <>
                                <div className="h-4 rounded border" style={{ borderColor: uiTheme.border, background: `linear-gradient(90deg, ${colors.join(', ')})` }} />
                                {colors.map((color: string, index: number) => (
                                  <div className="flex items-center gap-2" key={`${index}-${color}`}>
                                    <span className="flex-1 text-xs opacity-70">{t('project.audioVizGradientColor', { index: index + 1 })}</span>
                                    <input
                                      type="color"
                                      value={toColorPickerValue(color)}
                                      data-testid={`audio-viz-gradient-color-${index}`}
                                      className="w-8 h-8 rounded cursor-pointer border-0 p-0 bg-transparent shrink-0 [&::-webkit-color-swatch-wrapper]:p-0 [&::-webkit-color-swatch]:border-none [&::-webkit-color-swatch]:rounded-md shadow-sm"
                                      onChange={(e) => {
                                        const next = e.target.value.toUpperCase();
                                        setViz((slide) => ({
                                          ...slide,
                                          audioVizColors: (Array.isArray(slide.audioVizColors) ? slide.audioVizColors : colors).map((existing: string, colorIndex: number) => (colorIndex === index ? next : existing)),
                                        }));
                                      }}
                                    />
                                    <button
                                      type="button"
                                      data-testid={`audio-viz-remove-color-${index}`}
                                      disabled={colors.length <= AUDIO_VIZ_MIN_COLORS}
                                      title={t('project.audioVizRemoveColor', { index: index + 1 })}
                                      aria-label={t('project.audioVizRemoveColor', { index: index + 1 })}
                                      className="shrink-0 p-1.5 rounded border disabled:opacity-40"
                                      style={{ borderColor: uiTheme.border, color: '#ef4444' }}
                                      onClick={() => setViz((slide) => ({
                                        ...slide,
                                        audioVizColors: (Array.isArray(slide.audioVizColors) ? slide.audioVizColors : colors).filter((_existing: string, colorIndex: number) => colorIndex !== index),
                                      }))}
                                    >
                                      <X size={12} />
                                    </button>
                                  </div>
                                ))}
                                <div className="flex items-center gap-2">
                                  <button
                                    type="button"
                                    data-testid="audio-viz-add-color"
                                    disabled={colors.length >= AUDIO_VIZ_MAX_COLORS}
                                    className="flex-1 flex items-center justify-center gap-1.5 rounded-md border py-1.5 text-xs disabled:opacity-40"
                                    style={{ borderColor: uiTheme.border, color: secondaryThemeColor }}
                                    onClick={() => setViz((slide) => ({
                                      ...slide,
                                      audioVizColors: [...(Array.isArray(slide.audioVizColors) ? slide.audioVizColors : colors), '#FFFFFF'].slice(0, AUDIO_VIZ_MAX_COLORS),
                                    }))}
                                  >
                                    <Plus size={12} /> {t('project.audioVizAddColor')}
                                  </button>
                                  <button
                                    type="button"
                                    data-testid="audio-viz-reverse-colors"
                                    className="flex-1 flex items-center justify-center gap-1.5 rounded-md border py-1.5 text-xs"
                                    style={{ borderColor: uiTheme.border, color: themeColor }}
                                    onClick={() => setViz((slide) => ({
                                      ...slide,
                                      audioVizColors: [...(Array.isArray(slide.audioVizColors) ? slide.audioVizColors : colors)].reverse(),
                                    }))}
                                  >
                                    <ArrowLeftRight size={12} /> {t('project.audioVizReverseColors')}
                                  </button>
                                </div>
                                <p className="text-[0.625rem] opacity-55 leading-relaxed">{t('project.audioVizGradientHint')}</p>
                              </>}
                            </div>

                            <div className="grid grid-cols-2 gap-3">
                              <div className="space-y-1.5" data-testid="audio-viz-bars">
                                <span className="text-xs opacity-70">{t('project.audioVizBars')}</span>
                                {renderNumberInput(currentBackgroundSlide.audioVizBars ?? 48, (value) => setViz((slide) => ({ ...slide, audioVizBars: Math.round(value) })), { integer: true, min: AUDIO_VIZ_BAR_LIMITS.min, max: AUDIO_VIZ_BAR_LIMITS.max, step: AUDIO_VIZ_BAR_LIMITS.step, className: fieldClass, style: inputSurfaceStyle })}
                              </div>
                              <div className="space-y-1.5" data-testid="audio-viz-gain">
                                <span className="text-xs opacity-70">{t('project.audioVizGain')}</span>
                                {renderNumberInput(currentBackgroundSlide.audioVizGain ?? 5, (value) => setViz((slide) => ({ ...slide, audioVizGain: value })), { min: AUDIO_VIZ_GAIN_LIMITS.min, max: AUDIO_VIZ_GAIN_LIMITS.max, step: AUDIO_VIZ_GAIN_LIMITS.step, className: fieldClass, style: inputSurfaceStyle })}
                              </div>
                            </div>

                            <div className="grid grid-cols-2 gap-3">
                              <div className="space-y-1.5" data-testid="audio-viz-smoothing">
                                <span className="text-xs opacity-70">{t('project.audioVizSmoothing')} (ms)</span>
                                {renderNumberInput(Math.round((currentBackgroundSlide.audioVizSmoothing ?? 0.04) * 1000), (value) => setViz((slide) => ({ ...slide, audioVizSmoothing: value / 1000 })), { integer: true, min: AUDIO_VIZ_SMOOTHING_LIMITS.min * 1000, max: AUDIO_VIZ_SMOOTHING_LIMITS.max * 1000, step: AUDIO_VIZ_SMOOTHING_LIMITS.step * 1000, className: fieldClass, style: inputSurfaceStyle })}
                              </div>
                              <div className="space-y-1.5" data-testid="audio-viz-width">
                                <span className="text-xs opacity-70">{t('project.audioVizWidth')}</span>
                                {renderNumberInput(currentBackgroundSlide.audioVizWidth ?? getAudioVizBaseSize(currentBackgroundSlide, config.dimensions?.width ?? 1920).width, (value) => setViz((slide) => ({ ...slide, audioVizWidth: Math.max(24, Math.round(value)) })), { integer: true, min: 24, step: 10, className: fieldClass, style: inputSurfaceStyle })}
                              </div>
                            </div>

                            <div className="grid grid-cols-2 gap-3">
                              <div className="space-y-1.5" data-testid="audio-viz-height">
                                <span className="text-xs opacity-70">{t('project.audioVizHeight')}</span>
                                {renderNumberInput(currentBackgroundSlide.audioVizHeight ?? getAudioVizBaseSize(currentBackgroundSlide, config.dimensions?.width ?? 1920).height, (value) => setViz((slide) => ({ ...slide, audioVizHeight: Math.max(16, Math.round(value)) })), { integer: true, min: 16, step: 8, className: fieldClass, style: inputSurfaceStyle })}
                              </div>
                              <div className="space-y-1.5" />
                            </div>

                            <p className="text-[0.625rem] opacity-55 leading-relaxed">{t('project.audioVizHint')}</p>
                            {audioVizStatus === 'analyzing' ? (
                              <p className="text-[0.625rem] leading-relaxed" style={{ color: secondaryThemeColor }}>{t('project.audioVizAnalyzing')}</p>
                            ) : audioVizStatus === 'unavailable' ? (
                              <p className="text-[0.625rem] leading-relaxed" style={{ color: '#ef4444' }}>{t('project.audioVizAnalysisUnavailable')}{!window.electron ? ` ${t('project.audioVizDesktopOnly')}` : ''}</p>
                            ) : null}
                          </>;
                        })() : null}

                        {currentBackgroundSlide.type === 'text' ? (
                          <>
                            <div className="rounded-lg border p-2.5 space-y-2" style={{ borderColor: uiTheme.border, backgroundColor: uiTheme.panelBgSubtle }}>
                            <div className="space-y-1.5">
                              <span className="text-xs opacity-70">{t('project.fontFamily')}</span>
                              {renderFontFamilyFields(currentBackgroundSlide.fontFamily || 'system-ui', (value) => updateBackgroundSlide(currentBackgroundSlide.id, (slide) => ({ ...slide, fontFamily: value })))}
                            </div>
                            </div>
                            <div className="rounded-lg border p-2.5 space-y-2" style={{ borderColor: uiTheme.border, backgroundColor: uiTheme.panelBgSubtle }}>
                            <div className="grid grid-cols-2 gap-3">
                              <div className="space-y-1.5">
                                <span className="text-xs opacity-70">{t('project.textColor')}</span>
                                {renderColorInput(currentBackgroundSlide.textColor || '#FFFFFF', (value) => updateBackgroundSlide(currentBackgroundSlide.id, (slide) => ({ ...slide, textColor: value })))}
                              </div>
                              <div className="space-y-1.5">
                                <span className="text-xs opacity-70">{t('project.textAlign')}</span>
                                <select value={currentBackgroundSlide.textAlign || 'center'} onChange={(e) => updateBackgroundSlide(currentBackgroundSlide.id, (slide) => ({ ...slide, textAlign: e.target.value }))} className={`w-full border rounded-md px-3 py-2 text-xs focus:outline-none ${inputClass}`} style={inputSurfaceStyle}>
                                  <option value="left">{t('project.textAlignLeft')}</option>
                                  <option value="center">{t('project.textAlignCenter')}</option>
                                  <option value="right">{t('project.textAlignRight')}</option>
                                </select>
                              </div>
                            </div>
                            </div>
                            <div className="rounded-lg border p-2.5 space-y-2" style={{ borderColor: uiTheme.border, backgroundColor: uiTheme.panelBgSubtle }}>
                            <div className="grid grid-cols-2 gap-3">
                              <div className="space-y-1.5">
                                <span className="text-xs opacity-70">{t('project.fontWeight')}</span>
                                <select value={currentBackgroundSlide.fontWeight || '700'} onChange={(e) => updateBackgroundSlide(currentBackgroundSlide.id, (slide) => ({ ...slide, fontWeight: e.target.value }))} className={`w-full border rounded-md px-3 py-2 text-xs focus:outline-none ${inputClass}`} style={inputSurfaceStyle}>
                                  <option value="normal">normal</option>
                                  <option value="bold">bold</option>
                                  <option value="100">100</option>
                                  <option value="300">300</option>
                                  <option value="500">500</option>
                                  <option value="700">700</option>
                                  <option value="900">900</option>
                                </select>
                              </div>
                              <div className="space-y-1.5">
                                <span className="text-xs opacity-70">{t('project.fontSize')}</span>
                                {renderNumberInput(currentBackgroundSlide.fontSize ?? 96, (value) => updateBackgroundSlide(currentBackgroundSlide.id, (slide) => ({ ...slide, fontSize: Math.max(8, value) })), { min: 8, step: 1, className: `w-full border rounded-md px-3 py-2 text-sm focus:outline-none ${inputClass}`, style: inputSurfaceStyle })}
                              </div>
                            </div>
                            </div>
                            <div className="rounded-lg border p-2.5 space-y-2" style={{ borderColor: uiTheme.border, backgroundColor: uiTheme.panelBgSubtle }}>
                            <div className="grid grid-cols-2 gap-3">
                              <div className="space-y-1.5">
                                <span className="text-xs opacity-70">{t('project.textStrokeColor')}</span>
                                {renderColorInput(currentBackgroundSlide.textStrokeColor || '#000000', (value) => updateBackgroundSlide(currentBackgroundSlide.id, (slide) => ({ ...slide, textStrokeColor: value })))}
                              </div>
                              <div className="space-y-1.5">
                                <span className="text-xs opacity-70">{t('project.textStrokeWidth')}</span>
                                {renderNumberInput(currentBackgroundSlide.textStrokeWidth ?? 0, (value) => updateBackgroundSlide(currentBackgroundSlide.id, (slide) => ({ ...slide, textStrokeWidth: Math.max(0, value) })), { min: 0, step: 0.5, className: `w-full border rounded-md px-3 py-2 text-sm focus:outline-none ${inputClass}`, style: inputSurfaceStyle })}
                              </div>
                            </div>
                            </div>
                            <div className="rounded-lg border p-2.5 space-y-2" style={{ borderColor: uiTheme.border, backgroundColor: uiTheme.panelBgSubtle }}>
                            <div className="grid grid-cols-2 gap-3">
                              <div className="space-y-1.5">
                                <span className="text-xs opacity-70">{t('project.textShadowColor')}</span>
                                {renderColorInput(currentBackgroundSlide.textShadowColor || '#00000088', (value) => updateBackgroundSlide(currentBackgroundSlide.id, (slide) => ({ ...slide, textShadowColor: value })))}
                              </div>
                              <div className="space-y-1.5">
                                <span className="text-xs opacity-70">{t('project.textShadowSize')}</span>
                                {renderNumberInput(currentBackgroundSlide.textShadowSize ?? 0, (value) => updateBackgroundSlide(currentBackgroundSlide.id, (slide) => ({ ...slide, textShadowSize: Math.max(0, value) })), { min: 0, step: 1, className: `w-full border rounded-md px-3 py-2 text-sm focus:outline-none ${inputClass}`, style: inputSurfaceStyle })}
                              </div>
                            </div>
                            </div>
                          </>
                        ) : null}

                        <div className="grid grid-cols-2 gap-3">
                          <div className="space-y-1.5">
                            <span className="text-xs opacity-70">{t('project.animationStyle')}</span>
                            <select value={currentBackgroundSlide.animationStyle || 'blur'} onChange={(e) => updateBackgroundSlide(currentBackgroundSlide.id, (slide) => ({ ...slide, animationStyle: e.target.value }))} className={`w-full border rounded-md px-3 py-2 text-xs focus:outline-none ${inputClass}`} style={inputSurfaceStyle}>
                              <option value="none">{t('anim.none')}</option>
                              <option value="fade">{t('anim.fade')}</option>
                              <option value="rise">{t('anim.rise')}</option>
                              <option value="pop">{t('anim.pop')}</option>
                              <option value="slide">{t('anim.slide')}</option>
                              <option value="blur">{t('anim.blur')}</option>
                            </select>
                          </div>
                          <div className="space-y-1.5">
                            <div className="flex justify-between items-center gap-2">
                              <span className="text-xs opacity-70">{t('project.assetAnimationDuration')}</span>
                              <span className="text-xs font-mono px-1.5 py-0.5 rounded shrink-0" style={{ color: themeColor, backgroundColor: `${themeColor}18` }}>{Number((currentBackgroundSlide.animationDuration ?? 0.01).toFixed(2))}s</span>
                            </div>
                            <input
                              type="range"
                              min="0"
                              max="2"
                              step="0.01"
                              value={currentBackgroundSlide.animationDuration ?? 0.01}
                              aria-label={t('project.assetAnimationDuration')}
                              data-testid="asset-animation-duration"
                              onChange={(event) => updateBackgroundSlide(currentBackgroundSlide.id, (slide) => ({ ...slide, animationDuration: Math.max(0, Number(event.target.value)) }))}
                              className="w-full"
                              style={themedRangeStyle}
                            />
                          </div>
                        </div>
                        <div className="grid grid-cols-2 gap-3">
                          <div className="space-y-1.5">
                            <div className="flex justify-between items-center gap-2">
                              <span className="text-xs opacity-70">{t('project.assetOpacity')}</span>
                              <span className="text-xs font-mono px-1.5 py-0.5 rounded shrink-0" style={{ color: themeColor, backgroundColor: `${themeColor}18` }}>{Math.round((currentBackgroundSlide.opacity ?? 1) * 100)}%</span>
                            </div>
                            <input
                              type="range"
                              min="0"
                              max="1"
                              step="0.05"
                              value={currentBackgroundSlide.opacity ?? 1}
                              aria-label={t('project.assetOpacity')}
                              data-testid="asset-opacity"
                              onChange={(event) => updateBackgroundSlide(currentBackgroundSlide.id, (slide) => ({ ...slide, opacity: Math.max(0, Math.min(1, Number(event.target.value))) }))}
                              className="w-full"
                              style={themedRangeStyle}
                            />
                          </div>
                          <div className="space-y-1.5">
                            <label className="block text-xs opacity-70">{t('project.insertImageInheritFilters')}</label>
                            <button
                              type="button"
                              onClick={() => updateBackgroundSlide(currentBackgroundSlide.id, (slide) => ({ ...slide, inheritBackgroundFilters: !(slide.inheritBackgroundFilters ?? true) }))}
                              disabled={(currentBackgroundSlide.layer || 'background') === 'overlay'}
                              className="w-full flex items-center justify-between rounded-md border px-3 py-2 text-sm transition-colors disabled:opacity-50"
                              style={{
                                backgroundColor: (currentBackgroundSlide.inheritBackgroundFilters ?? true) ? `${secondaryThemeColor}14` : uiTheme.panelBg,
                                borderColor: (currentBackgroundSlide.inheritBackgroundFilters ?? true) ? `${secondaryThemeColor}55` : uiTheme.border,
                                color: uiTheme.text,
                              }}
                            >
                              <span>{(currentBackgroundSlide.inheritBackgroundFilters ?? true) ? t('common.enabled') : t('common.disabled')}</span>
                            </button>
                          </div>
                        </div>
                      </div>
                    ) : null}
                  </>
                ) : (
                  <div className="text-xs opacity-60">{t('project.insertImagesEmpty')}</div>
                )}
              </div>
            </div>
          )}

        {activeTab === 'speakers' && speakerSubTab === 'speakers' && (
          <div className="space-y-4">
            {/* Speakers */}
            <div className="space-y-2">
              <div className="sticky top-0 z-20 pb-2 pt-2 px-0.5 space-y-2 border-b" style={{ backgroundColor: uiTheme.panelBg, borderColor: uiTheme.border, boxShadow: `0 8px 20px ${uiTheme.shadow}` }}>
              <div className="flex items-center justify-between border-b pb-1" style={{ borderColor: uiTheme.border }}>
                <label className="flex items-center gap-2 text-sm font-medium">
                  <Users size={14} /> {t('speakers.title')}
                </label>
                <button 
                  onClick={handleAddSpeaker}
                  className="text-xs flex items-center gap-1"
                  style={{ color: themeColor }}
                >
                  <Plus size={12} /> {t('speakers.add')}
                </button>
              </div>
              
              <div className="space-y-3">
                {/* Tabs */}
                <div className="flex overflow-x-auto custom-scrollbar pb-2 gap-2 border-b" style={{ borderColor: uiTheme.border }}>
                  {Object.keys(config.speakers).filter((key) => config.speakers[key]?.type !== 'annotation').map((key) => (
                    <button
                      key={key}
                      onClick={() => setActiveSpeakerTab(key)}
                      className={`px-3 py-1.5 rounded-lg text-xs font-medium whitespace-nowrap transition-colors border ${
                        currentSpeakerTab === key 
                          ? 'text-white'
                          : ''
                      }`}
                      style={currentSpeakerTab === key ? { backgroundColor: themeColor, borderColor: themeColor } : { backgroundColor: uiTheme.panelBg, borderColor: uiTheme.border, color: uiTheme.textMuted }}
                    >
                      {config.speakers[key].name || key}
                    </button>
                  ))}
                </div>
              </div>
              </div>

              <div className="space-y-3">

                {currentSpeakerTab && config.speakers[currentSpeakerTab] && (() => {
                  const key = currentSpeakerTab;
                  const speaker = config.speakers[key];
                  const speakerLocked = speaker.lockPreset === true;
                  return (
                    <div key={key} className="p-4 rounded-xl border space-y-4 shadow-sm" style={{ backgroundColor: uiTheme.cardBg, borderColor: uiTheme.border, boxShadow: `0 6px 18px ${uiTheme.shadow}` }}>
                      
                      {/* Header & Base Settings */}
                    <div ref={registerSettingsSection('speaker-basic')} className="flex flex-col gap-3">
                      <div className="flex justify-between items-center">
                        <span className="font-bold px-2 py-0.5 rounded text-xs" style={{ backgroundColor: uiTheme.panelBgSubtle, color: uiTheme.text }}>{key} ({t('speakers.role')})</span>
                        <div className="flex items-center gap-2">
                          <input 
                            type="text" 
                            value={speaker.name}
                            className={`bg-transparent border-b focus:outline-none w-20 text-right text-sm ${isDarkMode ? 'border-gray-600' : 'border-gray-300'}`}
                            style={{ borderColor: `${themeColor}66` }}
                            onChange={(e) => {
                              updateSpeaker(key, (currentSpeaker) => ({
                                ...currentSpeaker,
                                name: e.target.value
                              }));
                            }}
                          />
                          <button 
                            onClick={() => handleRemoveSpeaker(key)}
                            disabled={speakerKeys.length <= 1}
                            className={`p-1 rounded ${speakerKeys.length <= 1 ? 'opacity-30 cursor-not-allowed' : 'text-red-500 hover:bg-red-500/10'}`}
                            title={t('speakers.delete')}
                          >
                            <Trash2 size={14} />
                          </button>
                        </div>
                      </div>
                      
                      <div className="flex gap-2 items-center">
                        <img 
                          src={resolveLocalPreviewPath(speaker.avatar)} 
                          alt={t('image.avatar')}
                          referrerPolicy="no-referrer"
                          className="w-8 h-8 rounded-full shadow-sm object-cover shrink-0"
                          style={{ backgroundColor: uiTheme.panelBgSubtle, border: `${speaker.style?.avatarBorderWidth ?? 4}px solid ${speaker.style?.avatarBorderColor || '#fff'}` }}
                          onError={handleAvatarError}
                        />
                        <div className="flex-1 space-y-1">
                          <span className="text-[0.625rem] uppercase tracking-wider opacity-70 block">{t('speakers.avatar')}</span>
                          <div className="flex gap-2">
                            <input 
                              type="text" 
                              disabled={speakerLocked}
                              value={speaker.avatar}
                              data-paste-owner={key}
                              onChange={(e) => {
                                updateSpeaker(key, (currentSpeaker) => ({
                                  ...currentSpeaker,
                                  avatar: e.target.value
                                }), { preservePreset: true });
                              }}
                              onPaste={createImageAwarePathPasteHandler(['png', 'jpg', 'jpeg', 'webp', 'gif', 'mp4', 'webm', 'mov', 'mkv'], key)}
                              title={t('project.quickPasteFilePathTip')}
                              className={`flex-1 w-full border rounded px-2 py-1 text-xs focus:outline-none ${inputClass}`}
                              style={{ ...inputSurfaceStyle, opacity: speakerLocked ? 0.5 : 1 }}
                            />
                            {onSelectImage && (
                              <button 
                                disabled={speakerLocked}
                                onClick={async () => {
                                  const expectedProjectIdentity = projectIdentityRef.current;
                                  const path = await onSelectImage();
                                  if (path && projectIdentityRef.current === expectedProjectIdentity) {
                                    updateSpeaker(key, (currentSpeaker) => ({
                                      ...currentSpeaker,
                                      avatar: path
                                    }), { preservePreset: true });
                                  }
                                }}
                                className="px-2 border rounded flex items-center justify-center transition-colors"
                                style={{ borderColor: uiTheme.border, backgroundColor: uiTheme.panelBgSubtle, opacity: speakerLocked ? 0.5 : 1 }}
                                title={t('project.selectLocalImage')}
                              >
                                <FolderOpen size={14} style={{ color: uiTheme.textMuted }} />
                              </button>
                            )}
                          </div>
                        </div>
                      </div>

                      {renderToggleButton(
                        t('project.showAvatar'),
                        speaker.showAvatar !== false,
                        (next) => updateSpeaker(key, (currentSpeaker) => ({ ...currentSpeaker, showAvatar: next }), { preservePreset: true }),
                        'speaker-show-avatar',
                      )}

                      <div className="flex justify-between items-center pt-1 gap-2">
                        <div className="flex-1 flex items-center gap-1">
                          <select 
                            value={speaker.preset || ""}
                            onChange={(e) => {
                              const val = e.target.value;
                              if (val) warnRelativePresetAvatar(normalizePresetPayload(presets[val]));
                              updateSpeaker(key, (currentSpeaker) => {
                                if (!val) return { ...currentSpeaker, preset: '', lockPreset: false };
                                const presetData = normalizePresetPayload(presets[val]);
                                if (!presetData) return currentSpeaker;
                                return { ...applyPresetPayload(currentSpeaker, presetData), preset: val };
                              }, { preservePreset: true });
                            }}
                            className={`flex-1 border rounded px-1 py-1 text-xs focus:outline-none w-full ${inputClass}`}
                            style={inputSurfaceStyle}
                          >
                              <option value="">{speaker.preset ? t('speakers.custom') : t('speakers.applyPreset')}</option>
                            {Object.keys(presets).map(p => (
                              <option key={p} value={p}>{p}</option>
                            ))}
                          </select>
                          <Tooltip content={t('speakers.lockPresetHint') || '锁定预设：开启后除说话人名称与预设外，其他样式选项不可修改'} placement="top" width={240} backgroundColor={isDarkMode ? 'rgba(17, 24, 39, 0.78)' : 'rgba(255, 255, 255, 0.78)'} borderColor={`${secondaryThemeColor}33`} textColor={uiTheme.text}>
                            <label className="flex items-center gap-1.5 shrink-0 cursor-pointer select-none" style={{ opacity: speaker.preset ? 1 : 0.45 }}>
                              <input
                                type="checkbox"
                                disabled={!speaker.preset}
                                checked={speaker.lockPreset === true}
                                onChange={() => updateSpeaker(key, (currentSpeaker) => {
                                  const nextLocked = currentSpeaker.lockPreset !== true;
                                  if (!nextLocked || !currentSpeaker.preset) {
                                    return { ...currentSpeaker, lockPreset: nextLocked };
                                  }
                                  const presetData = normalizePresetPayload(presets[currentSpeaker.preset]);
                                  if (!presetData) {
                                    return { ...currentSpeaker, lockPreset: nextLocked };
                                  }
                                  return {
                                    ...applyPresetPayload(currentSpeaker, presetData),
                                    lockPreset: true,
                                  };
                                }, { preservePreset: true })}
                                className="w-3.5 h-3.5"
                                style={{ accentColor: secondaryThemeColor }}
                              />
                              <span className="text-[0.625rem] whitespace-nowrap">{t('speakers.lockPreset') || '锁定预设'}</span>
                            </label>
                          </Tooltip>
                          {speaker.preset && presets[speaker.preset] && (
                            <button
                              onClick={() => {
                                if (window.confirm(t('speakers.deletePresetConfirm', { name: speaker.preset }))) {
                                  handleRemovePreset(speaker.preset);
                                }
                              }}
                              className={`p-1 rounded text-red-500 hover:bg-red-500/10 transition-colors shrink-0`}
                              title={t('speakers.deletePreset')}
                            >
                              <Trash2 size={14} />
                            </button>
                          )}
                        </div>
                      </div>
                      <div className="mt-1">
                        <button
                          type="button"
                          onClick={() => onOpenPresetInStyleManager?.(speaker.preset)}
                          disabled={!speaker.preset}
                          className="w-full text-xs px-2 py-1.5 rounded border transition-all duration-300"
                          style={{ borderColor: `${secondaryThemeColor}55`, color: speaker.preset ? secondaryThemeColor : uiTheme.textMuted, backgroundColor: `${secondaryThemeColor}12`, opacity: speaker.preset ? 1 : 0.45, cursor: speaker.preset ? 'pointer' : 'default' }}
                          title={t('speakers.jumpToPreset')}
                        >
                          {t('speakers.jumpToPreset')}
                        </button>
                      </div>
                      {presetPromptKey === key && (
                        <div className="mt-2 p-2 rounded border flex gap-2 items-center" style={{ backgroundColor: uiTheme.panelBgSubtle, borderColor: uiTheme.border }}>
                          <input 
                            type="text" 
                            value={presetNameInput}
                            onKeyDown={event => { if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); setPresetPromptKey(null); } }}
                            onChange={(e) => setPresetNameInput(e.target.value)}
                            placeholder={t('speakers.presetName')}
                            className="flex-1 text-xs px-2 py-1 rounded focus:outline-none"
                            style={{ backgroundColor: uiTheme.inputBg, color: uiTheme.text }}
                            autoFocus
                          />
                          <button 
                            onClick={() => {
                              if (!saveNamedPreset(presetNameInput.trim(), speaker, 'speaker', presetPromptMode === 'rename' ? speaker.preset : undefined)) return;
                              setPresetPromptKey(null);
                              setPresetPromptMode('save');
                            }}
                            className="h-7 w-7 rounded text-white inline-flex items-center justify-center"
                            style={{ backgroundColor: secondaryThemeColor }}
                            title={t('common.confirm')}
                          >
                            <Check size={14} />
                          </button>
                          <button 
                            onClick={() => {
                              setPresetPromptKey(null);
                              setPresetPromptMode('save');
                            }}
                            className="h-7 w-7 rounded inline-flex items-center justify-center"
                            style={{ backgroundColor: uiTheme.panelBgSubtle, color: uiTheme.text }}
                            title={t('common.cancel')}
                          >
                            <X size={14} />
                          </button>
                        </div>
                      )}
                      {(config.chatLayout?.independentTracksEnabled ?? false) ? (
                        <div style={{ pointerEvents: speakerLocked ? 'none' : undefined, opacity: speakerLocked ? 0.5 : 1 }}>
                          <div className="grid grid-cols-3 gap-3 pt-2">
                            <div className="space-y-1">
                              <span className="text-[0.625rem] uppercase tracking-wider opacity-70">{t('speakers.trackIndex')}</span>
                              {renderNumberInput(speaker.style?.trackIndex ?? 1, (value) => updateSpeakerStyle(key, 'trackIndex', Math.max(1, Math.round(value))), { integer: true, min: 1, max: Math.max(1, config.chatLayout?.trackCount ?? 1), step: 1, className: `w-full border rounded px-2 py-1.5 text-xs focus:outline-none ${inputClass}`, style: inputSurfaceStyle })}
                            </div>
                            <div className="space-y-1">
                              <span className="text-[0.625rem] uppercase tracking-wider opacity-70">{t('speakers.trackPaddingLeft')}</span>
                              {renderNumberInput(speaker.style?.trackPaddingLeft ?? 5, (value) => updateSpeakerStyle(key, 'trackPaddingLeft', Math.max(0, value)), { min: 0, step: 1, className: `w-full border rounded px-2 py-1.5 text-xs focus:outline-none ${inputClass}`, style: inputSurfaceStyle })}
                            </div>
                            <div className="space-y-1">
                              <span className="text-[0.625rem] uppercase tracking-wider opacity-70">{t('speakers.trackPaddingRight')}</span>
                              {renderNumberInput(speaker.style?.trackPaddingRight ?? 5, (value) => updateSpeakerStyle(key, 'trackPaddingRight', Math.max(0, value)), { min: 0, step: 1, className: `w-full border rounded px-2 py-1.5 text-xs focus:outline-none ${inputClass}`, style: inputSurfaceStyle })}
                            </div>
                          </div>
                        </div>
                      ) : null}
                    </div>

                    <div className="space-y-4" style={{ pointerEvents: speakerLocked ? 'none' : undefined, opacity: speakerLocked ? 0.5 : 1 }}>
                    <hr style={{ borderColor: uiTheme.border }} />

                    {/* Font Settings */}
                    <div ref={registerSettingsSection('speaker-typography')} className="space-y-2">
                      <span className="text-xs font-semibold flex items-center gap-1 opacity-80"><Type size={12} /> {t('speakers.typography')}</span>
                      <div className="grid grid-cols-2 gap-2">
                        <div className="space-y-1 col-span-2">
                          <span className="text-[0.625rem] uppercase tracking-wider opacity-70">{t('speakers.font')}</span>
                          {renderFontFamilyFields(speaker.style?.fontFamily, (value) => updateSpeakerStyle(key, 'fontFamily', value))}
                        </div>
                        <div className="space-y-1">
                          <span className="text-[0.625rem] uppercase tracking-wider opacity-70">{t('speakers.fontSize')}</span>
                          {renderNumberInput(speaker.style?.fontSize ?? 30, (value) => updateSpeakerStyle(key, 'fontSize', value), { className: `w-full border rounded px-2 py-1.5 text-xs focus:outline-none ${inputClass}`, style: inputSurfaceStyle })}
                        </div>
                        <div className="space-y-1">
                          <span className="text-[0.625rem] uppercase tracking-wider opacity-70">{t('speakers.fontWeight')}</span>
                          <select 
                            value={speaker.style?.fontWeight || 'normal'}
                            onChange={(e) => updateSpeakerStyle(key, 'fontWeight', e.target.value)}
                            className={`w-full border rounded px-2 py-1.5 text-xs focus:outline-none ${inputClass}`}
                            style={inputSurfaceStyle}
                          >
                            <option value="normal">{t('fontWeight.normal')}</option>
                            <option value="bold">{t('fontWeight.bold')}</option>
                            <option value="bolder">{t('fontWeight.bolder')}</option>
                            <option value="lighter">{t('fontWeight.lighter')}</option>
                            <option value="100">100</option>
                            <option value="300">300</option>
                            <option value="500">500</option>
                            <option value="700">700</option>
                            <option value="900">900</option>
                          </select>
                        </div>
                      </div>
                    </div>

                    <hr style={{ borderColor: uiTheme.border }} />

                    {/* Position */}
                    <div ref={registerSettingsSection('speaker-pose')} className="space-y-2">
                      <span className="text-xs font-semibold flex items-center gap-1 opacity-80"><ArrowLeftRight size={12} /> {t('speakers.side')}</span>
                      <div className="space-y-1">
                        <span className="text-[0.625rem] uppercase tracking-wider opacity-70">{t('speakers.side')}</span>
                        <select 
                          value={speaker.side}
                          onChange={(e) => {
                            updateSpeaker(key, (currentSpeaker) => ({
                              ...currentSpeaker,
                              side: e.target.value
                            }));
                          }}
                          className={`w-full border rounded px-2 py-1.5 text-xs focus:outline-none ${inputClass}`}
                          style={inputSurfaceStyle}
                        >
                          <option value="left">{t('speakers.side.left')}</option>
                          <option value="right">{t('speakers.side.right')}</option>
                        </select>
                      </div>
                    </div>

                    <hr style={{ borderColor: uiTheme.border }} />

                    {/* Name */}
                    <div ref={registerSettingsSection('speaker-name')} className="space-y-2">
                      <span className="text-xs font-semibold flex items-center gap-1 opacity-80"><User size={12} /> {t('speakers.name')}</span>
                      <div className="space-y-1">
                        <span className="text-[0.625rem] uppercase tracking-wider opacity-70">{t('speakers.nameFont')}</span>
                        {renderFontFamilyFields(speaker.style?.nameFontFamily, (value) => updateSpeakerStyle(key, 'nameFontFamily', value))}
                      </div>
                      <div className="grid grid-cols-2 gap-3">
                        <div className="space-y-1">
                          <span className="text-[0.625rem] uppercase tracking-wider font-mono">{t('speakers.nameColor')}</span>
                          {renderColorInput(speaker.style?.nameColor || '#FFFFFF', (value) => updateSpeakerStyle(key, 'nameColor', value))}
                        </div>
                        <div className="space-y-1">
                          <span className="text-[0.625rem] uppercase tracking-wider opacity-70">{t('speakers.nameFontWeight')}</span>
                          <select
                            value={speaker.style?.nameFontWeight || '700'}
                            onChange={(e) => updateSpeakerStyle(key, 'nameFontWeight', e.target.value)}
                            className={`w-full border rounded px-2 py-1.5 text-xs focus:outline-none ${inputClass}`}
                            style={inputSurfaceStyle}
                          >
                            <option value="normal">{t('fontWeight.normal')}</option>
                            <option value="bold">{t('fontWeight.bold')}</option>
                            <option value="bolder">{t('fontWeight.bolder')}</option>
                            <option value="lighter">{t('fontWeight.lighter')}</option>
                            <option value="100">100</option>
                            <option value="300">300</option>
                            <option value="500">500</option>
                            <option value="700">700</option>
                            <option value="900">900</option>
                          </select>
                        </div>
                      </div>
                      <div className="grid grid-cols-2 gap-3">
                        <div className="space-y-1">
                          <span className="text-[0.625rem] uppercase tracking-wider font-mono">{t('speakers.nameStrokeColor')}</span>
                          {renderColorInput(speaker.style?.nameStrokeColor || '#000000', (value) => updateSpeakerStyle(key, 'nameStrokeColor', value))}
                        </div>
                        <div className="space-y-1">
                          <span className="text-[0.625rem] uppercase tracking-wider opacity-70">{t('speakers.nameStrokeWidth')}</span>
                          {renderNumberInput(speaker.style?.nameStrokeWidth ?? 0, (value) => updateSpeakerStyle(key, 'nameStrokeWidth', value), { min: 0, max: 12, className: `w-full border rounded px-2 py-1.5 text-xs focus:outline-none ${inputClass}`, style: inputSurfaceStyle })}
                        </div>
                      </div>
                    </div>

                    <hr style={{ borderColor: uiTheme.border }} />

                    {/* Colors & Background */}
                    <div ref={registerSettingsSection('speaker-colors')} className="space-y-2">
                      <span className="text-xs font-semibold flex items-center gap-1 opacity-80"><div className="w-3 h-3 rounded-full flex items-center justify-center border shadow-sm" style={{ backgroundColor: themeColor }}></div> {t('speakers.colors')}</span>
                      <div className="grid grid-cols-2 gap-3">
                        <div className="space-y-1">
                          <span className="text-[0.625rem] uppercase tracking-wider font-mono">{t('style.backgroundColor')}</span>
                          {renderColorInput(speaker.style?.bgColor || '#3B82F6', (value) => updateSpeakerStyle(key, 'bgColor', value))}
                        </div>
                        <div className="space-y-1">
                          <span className="text-[0.625rem] uppercase tracking-wider font-mono">{t('style.textColor')}</span>
                          {renderColorInput(speaker.style?.textColor || '#FFFFFF', (value) => updateSpeakerStyle(key, 'textColor', value))}
                        </div>
                      </div>

                      <div className="space-y-1 pt-1">
                        <button
                          type="button"
                          className="text-xs px-2 py-1 rounded transition-colors shrink-0"
                          style={{ backgroundColor: uiTheme.panelBgSubtle, color: uiTheme.text }}
                          onClick={() => {
                            const currentBg = speaker.style?.bgColor || '#3B82F6';
                            const currentText = speaker.style?.textColor || '#FFFFFF';
                            updateSpeaker(key, (currentSpeaker) => ({
                              ...currentSpeaker,
                              style: {
                                ...(currentSpeaker.style || {}),
                                bgColor: currentText,
                                textColor: currentBg
                              }
                            }));
                          }}
                        >
                          {t('speakers.swapBgText')}
                        </button>
                      </div>

                      <div className="space-y-1 pt-1">
                        <span className="text-[0.625rem] uppercase tracking-wider opacity-70">{t('speakers.opacity')}</span>
                        <div className="flex items-center gap-2">
                          <input
                            type="range" min="0" max="1" step="0.05"
                            value={speaker.style?.opacity ?? 0.9}
                            onChange={(e) => previewSpeakerStyle(key, 'opacity', parseFloat(e.target.value))}
                            className="w-full" style={themedRangeStyle}
                          />
                          <span className="text-[0.625rem] w-6 text-right font-mono">{speaker.style?.opacity ?? 0.9}</span>
                        </div>
                      </div>

                      <div className="grid grid-cols-2 gap-2 pt-1">
                        {renderToggleButton(t('speakers.bubbleShadow'), speaker.style?.bubbleShadow !== false, (next) => updateSpeakerStyle(key, 'bubbleShadow', next), 'speaker-bubble-shadow')}
                        {renderToggleButton(t('speakers.textShadow'), speaker.style?.textShadow !== false, (next) => updateSpeakerStyle(key, 'textShadow', next), 'speaker-text-shadow')}
                      </div>

                    </div>

                    <hr style={{ borderColor: uiTheme.border }} />

                    {/* Borders */}
                    <div ref={registerSettingsSection('speaker-border')} className="space-y-2">
                      <span className="text-xs font-semibold flex items-center gap-1 opacity-80"><Box size={12} /> {t('speakers.border')}</span>

                      <div className="grid grid-cols-2 gap-x-3 gap-y-2">
                        <div className="space-y-1">
                          <span className="text-[0.625rem] uppercase tracking-wider font-mono">{t('speakers.avatarBorderColor')}</span>
                          {renderColorInput(speaker.style?.avatarBorderColor || '#FFFFFF', (value) => updateSpeakerStyle(key, 'avatarBorderColor', value))}
                        </div>
                        <div className="space-y-1">
                          <span className="text-[0.625rem] uppercase tracking-wider opacity-70">{t('speakers.avatarBorderWidth') || '头像描边粗细'}</span>
                          {renderNumberInput(speaker.style?.avatarBorderWidth ?? 4, (value) => updateSpeakerStyle(key, 'avatarBorderWidth', value), { min: 0, max: 10, className: `w-full border rounded px-2 py-1.5 text-xs focus:outline-none ${inputClass}`, style: inputSurfaceStyle })}
                        </div>
                      </div>

                      <div className="grid grid-cols-2 gap-x-3 gap-y-2">
                        <div className="space-y-1">
                          <span className="text-[0.625rem] uppercase tracking-wider font-mono">{t('speakers.borderColor')}</span>
                          {renderColorInput(speaker.style?.borderColor || '#FFFFFF', (value) => updateSpeakerStyle(key, 'borderColor', value))}
                        </div>
                        <div className="space-y-1">
                          <span className="text-[0.625rem] uppercase tracking-wider opacity-70">{t('speakers.borderWidth')}</span>
                          {renderNumberInput(speaker.style?.borderWidth ?? 0, (value) => updateSpeakerStyle(key, 'borderWidth', value), { min: 0, max: 10, className: `w-full border rounded px-2 py-1.5 text-xs focus:outline-none ${inputClass}`, style: inputSurfaceStyle })}
                        </div>
                      </div>

                      <div className="grid grid-cols-2 gap-x-3 gap-y-2">
                        <div className="space-y-1">
                          <span className="text-[0.625rem] uppercase tracking-wider opacity-70">{t('speakers.borderRadius')}</span>
                          {renderNumberInput(speaker.style?.borderRadius ?? 28, (value) => updateSpeakerStyle(key, 'borderRadius', value), { min: 0, max: 64, className: `w-full border rounded px-2 py-1.5 text-xs focus:outline-none ${inputClass}`, style: inputSurfaceStyle })}
                        </div>
                        <div className="space-y-1">
                          <span className="text-[0.625rem] uppercase tracking-wider opacity-70">{t('speakers.borderOpacity')}</span>
                          <div className="flex items-center gap-2">
                            <input
                              type="range" min="0" max="1" step="0.05"
                              value={speaker.style?.borderOpacity ?? 1.0}
                              aria-label={t('speakers.borderOpacity')}
                              onChange={(e) => previewSpeakerStyle(key, 'borderOpacity', parseFloat(e.target.value))}
                              className="w-full" style={themedRangeStyle}
                            />
                            <span className="text-[0.625rem] w-6 text-right font-mono">{speaker.style?.borderOpacity ?? 1.0}</span>
                          </div>
                        </div>
                      </div>
                    </div>

                    <hr style={{ borderColor: uiTheme.border }} />

                    {/* Layout */}
                     <div ref={registerSettingsSection('speaker-layout')} className="space-y-2">
                       <span className="text-xs font-semibold flex items-center gap-1 opacity-80"><Layout size={12} /> {t('speakers.layout')}</span>
                       
                       <div className="grid grid-cols-2 gap-2">
                        <div className="space-y-1">
                          <span className="text-[0.625rem] uppercase tracking-wider opacity-70">{t('speakers.paddingX')}</span>
                          {renderNumberInput(speaker.style?.paddingX ?? 20, (value) => updateSpeakerStyle(key, 'paddingX', value), { className: `w-full border rounded px-2 py-1 text-xs focus:outline-none ${inputClass}`, style: inputSurfaceStyle })}
                        </div>
                        <div className="space-y-1">
                          <span className="text-[0.625rem] uppercase tracking-wider opacity-70">{t('speakers.paddingY')}</span>
                          {renderNumberInput(speaker.style?.paddingY ?? 12, (value) => updateSpeakerStyle(key, 'paddingY', value), { className: `w-full border rounded px-2 py-1 text-xs focus:outline-none ${inputClass}`, style: inputSurfaceStyle })}
                        </div>
                        <div className="space-y-1">
                          <span className="text-[0.625rem] uppercase tracking-wider opacity-70">{t('speakers.shadow')}</span>
                          {renderNumberInput(speaker.style?.shadowSize ?? 1, (value) => updateSpeakerStyle(key, 'shadowSize', value), { min: 0, max: 64, className: `w-full border rounded px-2 py-1 text-xs focus:outline-none ${inputClass}`, style: inputSurfaceStyle })}
                         </div>
                       </div>
                     </div>
                    </div>

                  </div>
                  );
                })()}
              </div>
            </div>

          </div>
        )}

        {activeTab === 'speakers' && speakerSubTab === 'annotation' && config.speakers?.ANNOTATION && (
          <div className="space-y-4 pt-4">
            {(() => {
              const annotation = config.speakers.ANNOTATION;
              return (
                <div className="p-4 rounded-xl border space-y-4 shadow-sm" style={{ backgroundColor: uiTheme.cardBg, borderColor: uiTheme.border, boxShadow: `0 6px 18px ${uiTheme.shadow}` }}>
                  <div className="space-y-2">
                    <label className="flex items-center gap-2 text-sm font-medium border-b pb-1" style={{ borderColor: uiTheme.border, color: uiTheme.text }}>
                      <Box size={14} /> {t('annotation.title')}
                    </label>
                    <div className="flex justify-between items-center pt-1 gap-2">
                      <div className="flex-1 flex items-center gap-1">
                        <select
                          value={annotation.preset || ""}
                          onChange={(e) => {
                            const val = e.target.value;
                            if (val) warnRelativePresetAvatar(normalizePresetPayload(annotationPresets[val]));
                            updateSpeaker('ANNOTATION', (currentSpeaker) => {
                              const nextSpeaker = { ...currentSpeaker, style: { ...(currentSpeaker.style || {}) } };
                              if (val) {
                                const presetData = normalizePresetPayload(annotationPresets[val]);
                                if (presetData?.style) {
                                  nextSpeaker.style = { ...nextSpeaker.style, ...presetData.style };
                                }
                                if (presetData?.side) {
                                  nextSpeaker.side = presetData.side;
                                }
                              }
                              nextSpeaker.preset = val;
                              return nextSpeaker;
                            }, { preservePreset: true });
                          }}
                          className={`flex-1 border rounded px-1 py-1 text-xs focus:outline-none w-full ${inputClass}`}
                          style={inputSurfaceStyle}
                        >
                          <option value="">{annotation.preset ? t('speakers.custom') : t('speakers.applyPreset')}</option>
                          {Object.keys(annotationPresets).map((p) => (
                            <option key={p} value={p}>{p}</option>
                          ))}
                        </select>
                        {annotation.preset && annotationPresets[annotation.preset] && (
                          <button
                            onClick={() => {
                              if (window.confirm(t('speakers.deletePresetConfirm', { name: annotation.preset }))) {
                                handleRemovePreset(annotation.preset, 'annotation');
                              }
                            }}
                            className="p-1 rounded text-red-500 hover:bg-red-500/10 transition-colors shrink-0"
                            title={t('speakers.deletePreset')}
                          >
                            <Trash2 size={14} />
                          </button>
                        )}
                      </div>
                    </div>
                    <div className="mt-1 flex gap-1.5 justify-end">
                      <button
                        onClick={() => {
                          if (annotation.preset) {
                            saveNamedPreset(annotation.preset, annotation, 'annotation');
                            return;
                          }

                          setPresetPromptKey('ANNOTATION');
                          setPresetPromptMode('save');
                          setPresetNameInput('annotation preset');
                        }}
                        className="text-xs px-2 py-1 rounded transition-colors"
                        style={{ backgroundColor: uiTheme.panelBgSubtle, color: uiTheme.text }}
                      >
                        {annotation.preset ? t('speakers.updatePreset') : t('speakers.savePreset')}
                      </button>
                      {annotation.preset && (
                        <button
                          onClick={() => {
                            setPresetPromptKey('ANNOTATION');
                            setPresetPromptMode('save');
                            setPresetNameInput(`${annotation.preset} copy`);
                          }}
                          className="text-xs px-2 py-1 rounded transition-colors"
                          style={{ backgroundColor: uiTheme.panelBgSubtle, color: uiTheme.text }}
                        >
                          {t('speakers.saveAsPreset')}
                        </button>
                      )}
                      {annotation.preset && (
                        <button
                          onClick={() => {
                            setPresetPromptKey('ANNOTATION');
                            setPresetPromptMode('rename');
                            setPresetNameInput(annotation.preset || '');
                          }}
                          className="text-xs px-2 py-1 rounded transition-colors"
                          style={{ backgroundColor: uiTheme.panelBgSubtle, color: uiTheme.text }}
                        >
                          {t('speakers.renamePreset')}
                        </button>
                      )}
                    </div>
                    {presetPromptKey === 'ANNOTATION' && (
                      <div className="mt-2 p-2 rounded border flex gap-2 items-center" style={{ backgroundColor: uiTheme.panelBgSubtle, borderColor: uiTheme.border }}>
                        <input
                          type="text"
                          value={presetNameInput}
                            onKeyDown={event => { if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); setPresetPromptKey(null); } }}
                          onChange={(e) => setPresetNameInput(e.target.value)}
                          placeholder={t('speakers.presetName')}
                          className="flex-1 text-xs px-2 py-1 rounded focus:outline-none"
                          style={{ backgroundColor: uiTheme.inputBg, color: uiTheme.text }}
                          autoFocus
                        />
                        <button
                          onClick={() => {
                            if (!saveNamedPreset(presetNameInput.trim(), annotation, 'annotation', presetPromptMode === 'rename' ? annotation.preset : undefined)) return;
                              setPresetPromptKey(null);
                            setPresetPromptMode('save');
                          }}
                          className="h-7 w-7 rounded text-white inline-flex items-center justify-center"
                          style={{ backgroundColor: secondaryThemeColor }}
                          title={t('common.confirm')}
                        >
                          <Check size={14} />
                        </button>
                        <button
                          onClick={() => {
                            setPresetPromptKey(null);
                            setPresetPromptMode('save');
                          }}
                          className="h-7 w-7 rounded inline-flex items-center justify-center"
                          style={{ backgroundColor: uiTheme.panelBgSubtle, color: uiTheme.text }}
                          title={t('common.cancel')}
                        >
                          <X size={14} />
                        </button>
                        </div>
                      )}
                    <hr style={{ borderColor: uiTheme.border }} />

                    {/* Position */}
                    <div className="space-y-2">
                      <span className="text-xs font-semibold flex items-center gap-1 opacity-80"><ArrowLeftRight size={12} /> {t('style.position')}</span>
                      <div className="grid grid-cols-2 gap-3">
                      <div className="space-y-1">
                        <span className="text-[0.625rem] uppercase tracking-wider opacity-70">{t('annotation.position')}</span>
                        <select
                          value={annotation.style?.annotationPosition || 'bottom'}
                          onChange={(e) => updateSpeakerStyle('ANNOTATION', 'annotationPosition', e.target.value)}
                          className={`w-full border rounded px-2 py-1.5 text-xs focus:outline-none ${inputClass}`}
                          style={inputSurfaceStyle}
                        >
                          <option value="top">{t('annotation.position.top')}</option>
                          <option value="bottom">{t('annotation.position.bottom')}</option>
                        </select>
                      </div>
                      <div className="space-y-1">
                        <span className="text-[0.625rem] uppercase tracking-wider opacity-70">{t('annotation.align')}</span>
                        <select
                          value={annotation.style?.annotationAlign || 'center'}
                          onChange={(e) => updateSpeakerStyle('ANNOTATION', 'annotationAlign', e.target.value)}
                          className={`w-full border rounded px-2 py-1.5 text-xs focus:outline-none ${inputClass}`}
                          style={inputSurfaceStyle}
                        >
                          <option value="left">{t('annotation.align.left')}</option>
                          <option value="center">{t('annotation.align.center')}</option>
                          <option value="right">{t('annotation.align.right')}</option>
                        </select>
                      </div>
                      <div className="space-y-1">
                        <span className="text-[0.625rem] uppercase tracking-wider opacity-70">{t('annotation.textAlign')}</span>
                        <select
                          value={annotation.style?.annotationTextAlign || 'center'}
                          onChange={(e) => updateSpeakerStyle('ANNOTATION', 'annotationTextAlign', e.target.value)}
                          className={`w-full border rounded px-2 py-1.5 text-xs focus:outline-none ${inputClass}`}
                          style={inputSurfaceStyle}
                        >
                          <option value="left">{t('annotation.textAlign.left')}</option>
                          <option value="center">{t('annotation.textAlign.center')}</option>
                          <option value="right">{t('annotation.textAlign.right')}</option>
                        </select>
                      </div>
                      <div className="space-y-1">
                        <span className="text-[0.625rem] uppercase tracking-wider opacity-70">{t('annotation.followGlobalPadding')}</span>
                        <button
                          type="button"
                          onClick={() => updateSpeakerStyle('ANNOTATION', 'annotationFollowGlobalPadding', !(annotation.style?.annotationFollowGlobalPadding !== false))}
                          className="w-full flex items-center rounded-md border px-2 py-1.5 text-xs transition-colors"
                          style={{
                            backgroundColor: (annotation.style?.annotationFollowGlobalPadding !== false) ? `${secondaryThemeColor}14` : uiTheme.panelBgSubtle,
                            borderColor: (annotation.style?.annotationFollowGlobalPadding !== false) ? `${secondaryThemeColor}55` : uiTheme.border,
                          }}
                        >
                          {(annotation.style?.annotationFollowGlobalPadding !== false) ? t('common.enabled') : t('common.disabled')}
                        </button>
                      </div>
                    </div>
                    </div>

                    <hr style={{ borderColor: uiTheme.border }} />

                    {/* Typography */}
                    <div className="space-y-2">
                      <span className="text-xs font-semibold flex items-center gap-1 opacity-80"><Type size={12} /> {t('speakers.typography')}</span>
                      <div className="space-y-1">
                        <span className="text-[0.625rem] uppercase tracking-wider opacity-70">{t('speakers.font')}</span>
                        {renderFontFamilyFields(annotation.style?.fontFamily, (value) => updateSpeakerStyle('ANNOTATION', 'fontFamily', value))}
                      </div>
                      <div className="grid grid-cols-2 gap-3">
                      <div className="space-y-1">
                        <span className="text-[0.625rem] uppercase tracking-wider opacity-70">{t('speakers.fontSize')}</span>
                        {renderNumberInput(annotation.style?.fontSize ?? 24, (value) => updateSpeakerStyle('ANNOTATION', 'fontSize', value), { className: `w-full border rounded px-2 py-1.5 text-xs focus:outline-none ${inputClass}`, style: inputSurfaceStyle })}
                      </div>
                      <div className="space-y-1">
                        <span className="text-[0.625rem] uppercase tracking-wider opacity-70">{t('speakers.fontWeight')}</span>
                        <select
                          value={annotation.style?.fontWeight || 'normal'}
                          onChange={(e) => updateSpeakerStyle('ANNOTATION', 'fontWeight', e.target.value)}
                          className={`w-full border rounded px-2 py-1.5 text-xs focus:outline-none ${inputClass}`}
                          style={inputSurfaceStyle}
                        >
                          <option value="normal">{t('fontWeight.normal')}</option>
                          <option value="bold">{t('fontWeight.bold')}</option>
                          <option value="bolder">{t('fontWeight.bolder')}</option>
                          <option value="lighter">{t('fontWeight.lighter')}</option>
                          <option value="100">100</option>
                          <option value="300">300</option>
                          <option value="500">500</option>
                          <option value="700">700</option>
                          <option value="900">900</option>
                        </select>
                      </div>
                    </div>
                    </div>

                    <hr style={{ borderColor: uiTheme.border }} />

                    {/* Animation */}
                    <div className="space-y-2">
                      <span className="text-xs font-semibold flex items-center gap-1 opacity-80">{t('project.animationStyle')}</span>
                      <div className="grid grid-cols-2 gap-3">
                      <div className="space-y-1">
                        <span className="text-[0.625rem] uppercase tracking-wider opacity-70">{t('project.animationStyle')}</span>
                        <select
                          value={annotation.style?.animationStyle || 'rise'}
                          onChange={(e) => updateSpeakerStyle('ANNOTATION', 'animationStyle', e.target.value)}
                          className={`w-full border rounded px-2 py-1.5 text-xs focus:outline-none ${inputClass}`}
                          style={inputSurfaceStyle}
                        >
                          <option value="none">{t('anim.none')}</option>
                          <option value="fade">{t('anim.fade')}</option>
                          <option value="rise">{t('anim.rise')}</option>
                          <option value="pop">{t('anim.pop')}</option>
                          <option value="slide">{t('anim.slide')}</option>
                          <option value="blur">{t('anim.blur')}</option>
                        </select>
                      </div>
                      <div className="space-y-1">
                        <span className="text-[0.625rem] uppercase tracking-wider opacity-70">{t('speakers.shadow')}</span>
                        {renderNumberInput(annotation.style?.shadowSize ?? 1, (value) => updateSpeakerStyle('ANNOTATION', 'shadowSize', value), { className: `w-full border rounded px-2 py-1.5 text-xs focus:outline-none ${inputClass}`, style: inputSurfaceStyle })}
                      </div>
                    </div>
                    </div>

                    <hr style={{ borderColor: uiTheme.border }} />

                    {/* Bubble Style */}
                    <div className="space-y-2">
                      <span className="text-xs font-semibold flex items-center gap-1 opacity-80"><Box size={12} /> {t('style.bubbleStyle')}</span>
                      <div className="grid grid-cols-2 gap-3">
                      <div className="space-y-1">
                        <span className="text-[0.625rem] uppercase tracking-wider font-mono">{t('style.backgroundColor')}</span>
                        {renderColorInput(annotation.style?.bgColor || '#111827', (value) => updateSpeakerStyle('ANNOTATION', 'bgColor', value))}
                      </div>
                      <div className="space-y-1">
                        <span className="text-[0.625rem] uppercase tracking-wider font-mono">{t('style.textColor')}</span>
                        {renderColorInput(annotation.style?.textColor || '#FFFFFF', (value) => updateSpeakerStyle('ANNOTATION', 'textColor', value))}
                      </div>
                      </div>
                      <div className="grid grid-cols-2 gap-3">
                      <div className="space-y-1">
                        <span className="text-[0.625rem] uppercase tracking-wider opacity-70">{t('speakers.paddingX')}</span>
                        {renderNumberInput(annotation.style?.paddingX ?? 24, (value) => updateSpeakerStyle('ANNOTATION', 'paddingX', value), { className: `w-full border rounded px-2 py-1.5 text-xs focus:outline-none ${inputClass}`, style: inputSurfaceStyle })}
                      </div>
                      <div className="space-y-1">
                        <span className="text-[0.625rem] uppercase tracking-wider opacity-70">{t('speakers.paddingY')}</span>
                        {renderNumberInput(annotation.style?.paddingY ?? 12, (value) => updateSpeakerStyle('ANNOTATION', 'paddingY', value), { className: `w-full border rounded px-2 py-1.5 text-xs focus:outline-none ${inputClass}`, style: inputSurfaceStyle })}
                      </div>
                    </div>
                      <div className="grid grid-cols-2 gap-3">
                      <div className="space-y-1">
                        <span className="text-[0.625rem] uppercase tracking-wider opacity-70">{t('annotation.marginX')}</span>
                        {renderNumberInput(annotation.style?.annotationMarginX ?? 0, (value) => updateSpeakerStyle('ANNOTATION', 'annotationMarginX', Math.max(0, value)), { className: `w-full border rounded px-2 py-1.5 text-xs focus:outline-none ${inputClass}`, style: inputSurfaceStyle })}
                      </div>
                      <div className="space-y-1">
                        <span className="text-[0.625rem] uppercase tracking-wider opacity-70">{t('speakers.margin')}</span>
                        {renderNumberInput(annotation.style?.margin ?? 12, (value) => updateSpeakerStyle('ANNOTATION', 'margin', value), { className: `w-full border rounded px-2 py-1.5 text-xs focus:outline-none ${inputClass}`, style: inputSurfaceStyle })}
                      </div>
                    </div>
                      <div className="grid grid-cols-2 gap-3">
                      <div className="space-y-1">
                        <span className="text-[0.625rem] uppercase tracking-wider opacity-70">{t('annotation.roundness')}</span>
                        {renderNumberInput(annotation.style?.annotationBorderRadius ?? 28, (value) => updateSpeakerStyle('ANNOTATION', 'annotationBorderRadius', value), { className: `w-full border rounded px-2 py-1.5 text-xs focus:outline-none ${inputClass}`, style: inputSurfaceStyle })}
                      </div>
                      <div className="space-y-1">
                        <span className="text-[0.625rem] uppercase tracking-wider opacity-70">{t('speakers.opacity')}</span>
                        {renderNumberInput(annotation.style?.opacity ?? 0.9, (value) => updateSpeakerStyle('ANNOTATION', 'opacity', value), { min: 0, max: 1, step: 0.05, className: `w-full border rounded px-2 py-1.5 text-xs focus:outline-none ${inputClass}`, style: inputSurfaceStyle })}
                      </div>
                    </div>
                      <div className="grid grid-cols-2 gap-3">
                        {renderToggleButton(t('speakers.bubbleShadow'), annotation.style?.bubbleShadow !== false, (next) => updateSpeakerStyle('ANNOTATION', 'bubbleShadow', next), 'annotation-bubble-shadow')}
                        {renderToggleButton(t('speakers.textShadow'), annotation.style?.textShadow !== false, (next) => updateSpeakerStyle('ANNOTATION', 'textShadow', next), 'annotation-text-shadow')}
                      </div>
                      <div className="space-y-1">
                        <span className="text-[0.625rem] uppercase tracking-wider opacity-70">{t('annotation.maxWidth')}</span>
                        {renderNumberInput(annotation.style?.maxWidth ?? 720, (value) => updateSpeakerStyle('ANNOTATION', 'maxWidth', value), { className: `w-full border rounded px-2 py-1.5 text-xs focus:outline-none ${inputClass}`, style: inputSurfaceStyle })}
                      </div>
                    </div>
                  </div>
                </div>
              );
            })()}
          </div>
        )}
      </div>
      )}
    </div>
  );
});
