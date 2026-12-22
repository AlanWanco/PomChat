import { parseTimeInput as parseFlexibleTime, correctTimeEndpoint } from '../utils/timeInput';
import { clampWaveformZoom } from '../utils/waveformZoom';
import { Play, Pause, SquareSquare, RotateCcw, Volume1, Repeat, Settings2, Clock3, SkipBack, SkipForward, ArrowRight, ArrowLeft, ArrowDown, ChevronDown } from 'lucide-react';
import { memo, useState, useRef, useEffect, useLayoutEffect, useMemo, useCallback } from 'react';
import WaveSurfer from 'wavesurfer.js';
import RegionsPlugin from 'wavesurfer.js/dist/plugins/regions.esm.js';
import { ZoomIn, ZoomOut } from 'lucide-react';
import { translate, type Language } from '../i18n';
import { createThemeTokens, getSecondaryTextColor, rgba } from '../theme';

interface PlayerControlsProps {
  audioPath: string;
  audioBlob?: Blob | null;
  waveformSourcePath?: string;
  waveformProjectPath?: string | null;
  onWaveformLoadingChange?: (loading: boolean) => void;
  audioRef: React.RefObject<HTMLAudioElement | null>;
  duration: number;
  isPlaying: boolean;
  loop: boolean;
  playbackRate: number;
  onPlayPause: () => void;
  onReset: () => void;
  onSeek: (time: number) => void;
  onLoopChange: (loop: boolean) => void;
  onRateChange: (rate: number) => void;
  isDarkMode: boolean;
  language: Language;
  themeColor: string;
  secondaryThemeColor: string;
  audioVolume: number;
  onAudioVolumeChange: (volume: number) => void;
  waveformZoomLevel?: number;
  onWaveformZoomLevelChange?: (zoomLevel: number) => void;
  exportRangeStart: number;
  exportRangeEnd: number;
  defaultExportStart: number;
  defaultExportEnd: number;
  onExportRangeChange: (range: { start?: number; end?: number }) => void;
  editingSub?: { id: string, start: number, end: number, text: string } | null;
  rangeSubtitle?: { id: string, start: number, end: number, text: string } | null;
  nearbySubtitles?: Array<{ id: string; start: number; end: number; text: string; speakerId?: string }>;
  backgroundSlides?: Array<{ id: string; start: number; end: number; name?: string; type?: 'image' | 'text' | 'audio-viz'; image?: string; text?: string; layer?: 'background' | 'overlay'; backgroundOrder?: number; overlayOrder?: number }>;
  onBackgroundSlidesChange?: (slides: Array<{ id: string; start: number; end: number }>) => void;
  onEditingSubChange?: (start: number, end: number) => void;
  onEditInsertImage?: (id: string) => void;
  compactMobile?: boolean;
}

interface WaveformRegion {
  start: number;
  end: number;
  element?: HTMLElement | null;
  on: (event: 'update' | 'update-end', callback: () => void) => void;
  un: (event: 'update' | 'update-end', callback: () => void) => void;
}

interface WaveformRegionsPlugin {
  clearRegions: () => void;
  addRegion: (options: {
    start: number;
    end: number;
    color: string;
    drag: boolean;
    resize: boolean;
  }) => WaveformRegion;
}

const EMPTY_WAVEFORM_OVERLAY_METRICS = { scrollLeft: 0, wrapperWidth: 0, viewportWidth: 0 };

type DragPreviewRangeState = {
  start: number;
  end: number;
  baseStart: number;
  baseEnd: number;
};

const applyWaveformShadowStyles = (container: HTMLDivElement | null, accent: string, createMissing: boolean) => {
  const host = container?.firstElementChild;
  if (!host?.shadowRoot) return;
  let scrollbarStyle = host.shadowRoot.querySelector('#ws-custom-scrollbar') as HTMLStyleElement | null;
  if (!scrollbarStyle) {
    if (!createMissing) return;
    scrollbarStyle = document.createElement('style');
    scrollbarStyle.id = 'ws-custom-scrollbar';
    host.shadowRoot.appendChild(scrollbarStyle);
  }
  scrollbarStyle.textContent = `
    .scroll { overflow-x: auto !important; }
    .scroll::after { content: ''; display: block; width: var(--timeline-width, 0px); }
    ::-webkit-scrollbar { height: 6px; }
    ::-webkit-scrollbar-track { background: transparent; }
    ::-webkit-scrollbar-thumb { background: var(--podchat-scrollbar-thumb, ${rgba(accent, 0.45)}); border-radius: 10px; }
    ::-webkit-scrollbar-thumb:hover { background: var(--podchat-scrollbar-thumb-hover, ${rgba(accent, 0.65)}); }
  `;

  let regionStyle = host.shadowRoot.querySelector('#ws-region-style') as HTMLStyleElement | null;
  if (!regionStyle) {
    if (!createMissing) return;
    regionStyle = document.createElement('style');
    regionStyle.id = 'ws-region-style';
    host.shadowRoot.appendChild(regionStyle);
  }
  regionStyle.textContent = `
    .region[data-pomchat-nearby="1"] {
      border: 1px solid transparent !important;
      background:
       linear-gradient(
         to right,
         ${rgba(accent, 0.62)} 0,
         ${rgba(accent, 0.62)} 1px,
         transparent 1px,
         transparent calc(100% - 1px),
         ${rgba(accent, 0.62)} calc(100% - 1px),
         ${rgba(accent, 0.62)} 100%
       ),
       ${rgba(accent, 0.16)} !important;
      box-shadow: none !important;
     }
     .region {
      border: 1px solid transparent !important;
      background:
        linear-gradient(
         to right,
         ${rgba(accent, 0.95)} 0,
         ${rgba(accent, 0.95)} 2px,
         transparent 2px,
         transparent calc(100% - 2px),
         ${rgba(accent, 0.95)} calc(100% - 2px),
         ${rgba(accent, 0.95)} 100%
       ),
       linear-gradient(90deg, ${accent}55, ${accent}2f) !important;
      box-shadow: none !important;
     }
     .region::before,
     .region::after {
       content: '';
       position: absolute;
       top: 50%;
      transform: translateY(-50%);
     width: 7px;
     height: 20px;
      border-radius: 999px;
     background: ${accent};
     border: 1px solid rgba(255,255,255,0.9);
     box-shadow: 0 2px 8px rgba(0,0,0,0.24);
       z-index: 5;
       pointer-events: none;
     }
    .region::before { left: -4px; }
    .region::after { right: -4px; }
     .region .region-handle,
     .region .handle,
     .region [part~="region-handle"],
     .region [part~="region-handle-left"],
     .region [part~="region-handle-right"] {
      width: 7px !important;
      height: 20px !important;
      top: 50% !important;
     transform: translateY(-50%) !important;
     margin-top: 0 !important;
     border-radius: 999px !important;
     background: ${accent} !important;
     border: 1px solid rgba(255,255,255,0.9) !important;
     box-shadow: 0 2px 8px rgba(0,0,0,0.24) !important;
     opacity: 1 !important;
   }
     .region[data-pomchat-nearby="1"]::before,
     .region[data-pomchat-nearby="1"]::after,
     .region[data-pomchat-nearby="1"] .region-handle,
     .region[data-pomchat-nearby="1"] .handle,
     .region[data-pomchat-nearby="1"] [part~="region-handle"],
     .region[data-pomchat-nearby="1"] [part~="region-handle-left"],
     .region[data-pomchat-nearby="1"] [part~="region-handle-right"] {
      display: none !important;
      }
      .region[data-pomchat-background-slide="1"] {
        border: 1px solid transparent !important;
        background: ${rgba(accent, 0.18)} !important;
        box-shadow: inset 0 0 0 1px ${rgba(accent, 0.42)} !important;
      }
      .region[data-pomchat-background-slide="1"]::before,
      .region[data-pomchat-background-slide="1"]::after,
      .region[data-pomchat-background-slide="1"] .region-handle,
      .region[data-pomchat-background-slide="1"] .handle,
      .region[data-pomchat-background-slide="1"] [part~="region-handle"],
      .region[data-pomchat-background-slide="1"] [part~="region-handle-left"],
      .region[data-pomchat-background-slide="1"] [part~="region-handle-right"] {
        display: none !important;
      }
    `;
};

const formatTime = (seconds: number) => {
  if (isNaN(seconds) || !isFinite(seconds)) return '00:00.00';
  const ticks = Math.round(seconds * 100);
  const m = Math.floor(ticks / 6000);
  const s = Math.floor(ticks / 100) % 60;
  const cs = ticks % 100;
  return `${m.toString().padStart(2, '0')}:${s.toString().padStart(2, '0')}.${cs.toString().padStart(2, '0')}`;
};

export const PlayerControls = memo(function PlayerControls({ 
  audioPath,
  audioBlob = null,
  waveformSourcePath,
  waveformProjectPath,
  onWaveformLoadingChange,
  audioRef,
  duration, 
  isPlaying, 
  loop,
  playbackRate,
  onPlayPause, 
  onReset, 
  onSeek,
  onLoopChange,
  onRateChange,
  isDarkMode,
  language,
  themeColor,
  secondaryThemeColor,
  audioVolume,
  onAudioVolumeChange,
  waveformZoomLevel = 50,
  onWaveformZoomLevelChange,
  exportRangeStart,
  exportRangeEnd,
  defaultExportStart,
  defaultExportEnd,
  onExportRangeChange,
  editingSub,
  rangeSubtitle,
  nearbySubtitles = [],
  backgroundSlides = [],
  onBackgroundSlidesChange,
  onEditingSubChange,
  onEditInsertImage,
  compactMobile = false
}: PlayerControlsProps) {
  const t = (key: string) => translate(language, key);
  const uiTheme = createThemeTokens(themeColor, isDarkMode);
  const secondaryTextColor = getSecondaryTextColor(secondaryThemeColor, isDarkMode);
  const waveformHeight = compactMobile ? 24 : 48;
  const exportBarHeight = compactMobile ? 5 : 6;
  const handleTarget = compactMobile ? 36 : 28;
  const waveformBaseColor = rgba(secondaryThemeColor, isDarkMode ? 0.72 : 0.56);
  const waveformProgressColor = secondaryThemeColor;
  const exportBarBaseColor = rgba(themeColor, isDarkMode ? 0.42 : 0.58);
  const exportBarFillColor = secondaryThemeColor;
  const [showSpeedMenu, setShowSpeedMenu] = useState(false);
  const [regionTooltip, setRegionTooltip] = useState<{ start: number; end: number } | null>(null);
  const [timeInputMode, setTimeInputMode] = useState(false);
  const [timeMessage, setTimeMessage] = useState('');
  const [timeInputValue, setTimeInputValue] = useState('');
  const [exportStartInputMode, setExportStartInputMode] = useState(false);
  const [exportStartInputValue, setExportStartInputValue] = useState('');
  const [exportEndInputMode, setExportEndInputMode] = useState(false);
  const [exportEndInputValue, setExportEndInputValue] = useState('');
  const speedMenuRef = useRef<HTMLDivElement>(null);
  const onEditingSubChangeRef = useRef(onEditingSubChange);
  
  const waveformRef = useRef<HTMLDivElement>(null);
  const onSeekRef = useRef(onSeek);
  const onWaveformZoomLevelChangeRef = useRef(onWaveformZoomLevelChange);
  const waveformAppearanceRef = useRef({
    waveColor: waveformBaseColor,
    progressColor: waveformProgressColor,
    height: waveformHeight,
    secondaryThemeColor,
  });
  const hoverRafRef = useRef(0);
  const pendingHoverRef = useRef<{ x: number; time: number } | null>(null);
  const [isTimelineDragging, setIsTimelineDragging] = useState(false);
  const wavesurfer = useRef<WaveSurfer | null>(null);
  const wsRegions = useRef<WaveformRegionsPlugin | null>(null);
  const hasUserAdjustedZoomRef = useRef(false);
  const exportRangeDragRef = useRef<{ mode: 'start' | 'end' | 'move'; initialStart: number; initialEnd: number; anchorTime: number } | null>(null);
  
  const [localZoomLevel, setLocalZoomLevel] = useState(waveformZoomLevel);
  const zoomLevel = onWaveformZoomLevelChange ? waveformZoomLevel : localZoomLevel;
  const [minZoom, setMinZoom] = useState(10);
  const [isWaveformReady, setIsWaveformReady] = useState(false);
  const [displayCurrentTime, setDisplayCurrentTime] = useState(0);
  const [waveformOverlayMetricsState, setWaveformOverlayMetrics] = useState(EMPTY_WAVEFORM_OVERLAY_METRICS);
  const [dragPreviewRangeState, setDragPreviewRangeState] = useState<DragPreviewRangeState | null>(null);
  const dragPreviewRange = dragPreviewRangeState
    && dragPreviewRangeState.baseStart === exportRangeStart
    && dragPreviewRangeState.baseEnd === exportRangeEnd
    ? dragPreviewRangeState
    : null;
  const waveformOverlayMetrics = audioPath && !isWaveformReady
    ? EMPTY_WAVEFORM_OVERLAY_METRICS
    : waveformOverlayMetricsState;
  const backgroundSlideDragRef = useRef<{ id: string; edge: 'start' | 'end' | 'move'; initialStart: number; initialEnd: number; anchorTime: number } | null>(null);
  const [dragTip, setDragTip] = useState<{ x: number; y: number; text: string } | null>(null);
  const [waveformHoverPreview, setWaveformHoverPreview] = useState<{ x: number; time: number } | null>(null);
  const [insertImageHoverLabel, setInsertImageHoverLabel] = useState<{ x: number; y: number; label: string; type?: 'image' | 'text' | 'audio-viz'; image?: string; text?: string } | null>(null);
  const [isBackgroundSlideTrackCollapsed, setIsBackgroundSlideTrackCollapsed] = useState(true);

  const zoomRangeRef = useRef<HTMLInputElement>(null);

  const textClass = isDarkMode ? "text-gray-400" : "text-gray-600";
  const showWaveformContainer = audioPath ? isWaveformReady : true;
  const liveCurrentTime = displayCurrentTime;
  const displayedExportRangeStart = dragPreviewRange?.start ?? exportRangeStart;
  const displayedExportRangeEnd = dragPreviewRange?.end ?? exportRangeEnd;
  const formattedExportRangeStart = formatTime(displayedExportRangeStart);
  const formattedExportRangeEnd = formatTime(displayedExportRangeEnd);
  const [decodedDuration, setDecodedDuration] = useState(0);
  const waveformDuration = audioPath && isWaveformReady ? decodedDuration : 0;
  // Keep the committed range as the scale while its end handle is moving.
  const timelineDuration = Math.max(
    waveformDuration || (audioPath && Number.isFinite(duration) ? duration : 0),
    defaultExportEnd || 0,
    exportRangeEnd || 0,
    backgroundSlides.reduce((end, slide) => Math.max(end, slide.end || 0), 0),
  );
  const overlayTrackWidth = waveformOverlayMetrics.wrapperWidth || waveformOverlayMetrics.viewportWidth || 0;
  const hasScrollableWaveform = waveformOverlayMetrics.wrapperWidth > waveformOverlayMetrics.viewportWidth + 1;
  const waveformViewportWidth = waveformOverlayMetrics.viewportWidth || waveformOverlayMetrics.wrapperWidth || 0;
  const clampedLiveCurrentTime = Math.max(0, Math.min(liveCurrentTime, timelineDuration || 0));
  const waveformContentX = timelineDuration > 0 && overlayTrackWidth > 0
    ? (clampedLiveCurrentTime / timelineDuration) * overlayTrackWidth
    : 0;
  const visiblePlayheadX = hasScrollableWaveform
    ? waveformContentX - waveformOverlayMetrics.scrollLeft
    : waveformContentX;
  const canCenterPlayheadWhilePlaying = isPlaying
    && hasScrollableWaveform
    && waveformContentX >= waveformViewportWidth / 2
    && waveformContentX <= Math.max(waveformViewportWidth / 2, overlayTrackWidth - waveformViewportWidth / 2);
  const fixedPlayheadX = canCenterPlayheadWhilePlaying
    ? waveformViewportWidth / 2
    : visiblePlayheadX;
  const clampedExportStart = timelineDuration > 0 ? Math.max(0, Math.min(displayedExportRangeStart, timelineDuration)) : 0;
  const clampedExportEnd = timelineDuration > 0 ? Math.max(clampedExportStart, Math.min(displayedExportRangeEnd, timelineDuration)) : 0;
  const rangeLeft = timelineDuration > 0 ? clampedExportStart / timelineDuration * overlayTrackWidth - waveformOverlayMetrics.scrollLeft : 0;
  const rangeRight = timelineDuration > 0 ? clampedExportEnd / timelineDuration * overlayTrackWidth - waveformOverlayMetrics.scrollLeft : 0;
  // Split the hit areas even when both endpoints occupy the same pixel.
  const handleSplit = Math.max(handleTarget, Math.min(waveformViewportWidth - handleTarget, (rangeLeft + rangeRight) / 2));
  const { backgroundSlidesBelow, backgroundSlidesAbove } = useMemo(() => ({
    backgroundSlidesBelow: backgroundSlides.filter((slide) => slide.layer !== 'overlay').sort((a, b) => (b.backgroundOrder ?? 0) - (a.backgroundOrder ?? 0)),
    backgroundSlidesAbove: backgroundSlides.filter((slide) => slide.layer === 'overlay').sort((a, b) => (b.overlayOrder ?? 0) - (a.overlayOrder ?? 0)),
  }), [backgroundSlides]);
  const backgroundSlideBarHeight = 3;
  const backgroundSlideTrackGap = 11;
  const backgroundSlideTrackPaddingTop = 10;
  const backgroundSlideTrackPaddingBottom = 4;
  const backgroundSlideTrackInnerHeight = backgroundSlides.length > 0 ? 12 + backgroundSlides.length * (backgroundSlideBarHeight + backgroundSlideTrackGap) : 0;
  const backgroundSlideTrackContentHeight = Math.min(128, backgroundSlideTrackInnerHeight);
  const backgroundSlideTrackHeight = backgroundSlides.length > 0 ? (isBackgroundSlideTrackCollapsed ? 8 : backgroundSlideTrackContentHeight + backgroundSlideTrackPaddingTop + backgroundSlideTrackPaddingBottom) : 0;
  const backgroundSlideGapToExportBar = backgroundSlides.length > 0 ? 7 : 1;
  const backgroundSlideGuideLines = useMemo(() => (
    isBackgroundSlideTrackCollapsed
      ? []
      : [
          ...backgroundSlidesAbove.map((_, index) => ({
            key: `overlay-${index}`,
            top: backgroundSlideTrackPaddingTop + index * (backgroundSlideBarHeight + backgroundSlideTrackGap) + Math.floor(backgroundSlideBarHeight / 2) + 1,
          })),
          ...backgroundSlidesBelow.map((_, index) => ({
            key: `background-${index}`,
            top: backgroundSlideTrackPaddingTop
              + backgroundSlidesAbove.length * (backgroundSlideBarHeight + backgroundSlideTrackGap)
              + backgroundSlideTrackGap
              + index * (backgroundSlideBarHeight + backgroundSlideTrackGap)
              + Math.floor(backgroundSlideBarHeight / 2)
              + 1,
          })),
        ]
  ), [isBackgroundSlideTrackCollapsed, backgroundSlidesAbove, backgroundSlidesBelow]);
  const backgroundSlideBars = useMemo(() => (
    timelineDuration > 0
      ? [
          ...backgroundSlidesAbove.map((slide, index) => ({
            ...slide,
            group: 'overlay' as const,
            trackIndex: index,
            left: `${Math.max(0, Math.min(100, (slide.start / timelineDuration) * 100))}%`,
            width: `${Math.max(0, Math.min(100, ((Math.max(slide.end, slide.start) - slide.start) / timelineDuration) * 100))}%`,
          })),
          ...backgroundSlidesBelow.map((slide, index) => ({
            ...slide,
            group: 'background' as const,
            trackIndex: index,
            left: `${Math.max(0, Math.min(100, (slide.start / timelineDuration) * 100))}%`,
            width: `${Math.max(0, Math.min(100, ((Math.max(slide.end, slide.start) - slide.start) / timelineDuration) * 100))}%`,
          })),
        ]
      : []
  ), [backgroundSlidesAbove, backgroundSlidesBelow, timelineDuration]);
  const hasStartRangeSubtitle = Boolean(rangeSubtitle && rangeSubtitle.start >= 0);
  const hasEndRangeSubtitle = Boolean(rangeSubtitle && rangeSubtitle.end >= 0);
  const rangeTooltipStyle = {
    backgroundColor: isDarkMode ? 'rgba(17, 24, 39, 0.95)' : 'rgba(255, 255, 255, 0.96)',
    color: uiTheme.text,
    border: `1px solid ${rgba(secondaryThemeColor, 0.3)}`
  };

  useEffect(() => {
    hasUserAdjustedZoomRef.current = false;
  }, [audioPath]);

  const applyZoomLevel = useCallback((nextZoomLevel: number) => {
    const onChange = onWaveformZoomLevelChangeRef.current;
    if (onChange) {
      onChange(nextZoomLevel);
      return;
    }
    setLocalZoomLevel((previous) => previous === nextZoomLevel ? previous : nextZoomLevel);
  }, []);

  const setWaveformZoom = useCallback((nextZoomLevel: number) => {
    const clamped = clampWaveformZoom(nextZoomLevel, minZoom);
    hasUserAdjustedZoomRef.current = true;
    wavesurfer.current?.zoom(clamped);
    applyZoomLevel(clamped);
  }, [applyZoomLevel, minZoom]);

  useEffect(() => {
    onSeekRef.current = onSeek;
  }, [onSeek]);

  useEffect(() => {
    onWaveformZoomLevelChangeRef.current = onWaveformZoomLevelChange;
  }, [onWaveformZoomLevelChange]);

  useEffect(() => {
    onEditingSubChangeRef.current = onEditingSubChange;
  }, [onEditingSubChange]);

  useLayoutEffect(() => {
    waveformAppearanceRef.current = {
      waveColor: waveformBaseColor,
      progressColor: waveformProgressColor,
      height: waveformHeight,
      secondaryThemeColor,
    };
  }, [waveformBaseColor, waveformProgressColor, waveformHeight, secondaryThemeColor]);

  useEffect(() => {
    const audio = audioRef.current;
    if (!audio) {
      return;
    }

    let rafId = 0;
    const syncFromAudio = () => {
      const next = audio.currentTime;
      if (!Number.isFinite(next)) return;
      setDisplayCurrentTime((prev) => (prev === next ? prev : next));
    };

    const handleSeeked = () => syncFromAudio();
    const handleLoadedMeta = () => syncFromAudio();
    const handlePausedTime = () => {
      if (!isPlaying) {
        syncFromAudio();
      }
    };

    audio.addEventListener('seeked', handleSeeked);
    audio.addEventListener('loadedmetadata', handleLoadedMeta);
    audio.addEventListener('timeupdate', handlePausedTime);

    if (isPlaying) {
      const tick = () => {
        syncFromAudio();
        rafId = window.requestAnimationFrame(tick);
      };
      rafId = window.requestAnimationFrame(tick);
    } else {
      syncFromAudio();
    }

    return () => {
      window.cancelAnimationFrame(rafId);
      audio.removeEventListener('seeked', handleSeeked);
      audio.removeEventListener('loadedmetadata', handleLoadedMeta);
      audio.removeEventListener('timeupdate', handlePausedTime);
    };
  }, [audioRef, audioPath, isPlaying]);

  const commitTimeJump = () => {
    const next = parseFlexibleTime(timeInputValue);
    const corrected = next === null ? displayCurrentTime : Math.max(0, Math.min(duration, next));
    setTimeMessage(next === null ? t('input.timeInvalid') : corrected !== next ? t('input.corrected') : '');
    onSeek(corrected);
    setTimeInputMode(false);
  };

  const commitExportRangeInput = (field: 'start' | 'end') => {
    const rawValue = field === 'start' ? exportStartInputValue : exportEndInputValue;
    const next = parseFlexibleTime(rawValue);
    setTimeMessage(next === null ? t('input.timeInvalid') : next !== correctTimeEndpoint(next, field, exportRangeStart, exportRangeEnd) ? t('input.timeRange') : '');
    if (next !== null) {
      const corrected = correctTimeEndpoint(next, field, exportRangeStart, exportRangeEnd);
      onExportRangeChange(field === 'start' ? { start: corrected } : { end: corrected });
    }

    if (field === 'start') {
      setExportStartInputMode(false);
      return;
    }

    setExportEndInputMode(false);
  };

  const getWaveformOverlayElements = useCallback(() => {
    const host = waveformRef.current?.firstElementChild as HTMLElement | null;
    const shadowRoot = host?.shadowRoot;
    if (!shadowRoot) {
      return { scrollElement: null, wrapperElement: null };
    }

    const scrollElement = shadowRoot.querySelector('.scroll, [part="scroll"]') as HTMLElement | null;
    const wrapperElement = shadowRoot.querySelector('.wrapper, [part="wrapper"]') as HTMLElement | null;
    return { scrollElement, wrapperElement };
  }, []);

  // Initialize WaveSurfer
  useEffect(() => {
    if (!audioPath) {
      wsRegions.current = null;
      wavesurfer.current = null;
      return;
    }
    const waveformContainer = waveformRef.current;
    if (!waveformContainer) return;

    const readyResetTimer = window.setTimeout(() => setIsWaveformReady(false), 0);
    waveformContainer.innerHTML = '';

    const initialAppearance = waveformAppearanceRef.current;
    wavesurfer.current = WaveSurfer.create({
      container: waveformContainer,
      waveColor: initialAppearance.waveColor,
      progressColor: initialAppearance.progressColor,
      cursorColor: 'transparent',
      cursorWidth: 0,
      barWidth: 2,
      barGap: 1,
      barRadius: 2,
      height: initialAppearance.height,
      normalize: true,
      minPxPerSec: 50,
      fillParent: false,
    });

    const syncShadowStyles = () => {
      applyWaveformShadowStyles(waveformContainer, waveformAppearanceRef.current.secondaryThemeColor, true);
    };

    wavesurfer.current.on('ready', () => {
      window.clearTimeout(readyResetTimer);
      setIsWaveformReady(true);
      syncShadowStyles();
    });
    const styleTimer1 = window.setTimeout(syncShadowStyles, 100);
    const styleTimer2 = window.setTimeout(syncShadowStyles, 500);

    wavesurfer.current.on('decode', (seconds) => {
      setDecodedDuration(seconds);
    });

    wsRegions.current = wavesurfer.current.registerPlugin(RegionsPlugin.create());

    const waveformInstance = wavesurfer.current;
    // A media error before loadedmetadata can leave WaveSurfer's load promise pending.
    // Decode failures still go through the fallback chain below.
    const media = waveformInstance.getMediaElement();
    const finishLoading = () => {
      if (wavesurfer.current === waveformInstance) onWaveformLoadingChange?.(false);
    };
    media.addEventListener('error', finishLoading, { once: true });
    onWaveformLoadingChange?.(true);
    const loadPeaks = async () => {
      if (!window.electron?.generateAudioWaveformSamples || !waveformSourcePath) return false;
      const decoded = await window.electron.generateAudioWaveformSamples({
        audioPath: waveformSourcePath,
        projectFilePath: waveformProjectPath,
      });
      if (wavesurfer.current !== waveformInstance) return true;
      if (!decoded?.samples.length || !Number.isFinite(decoded.durationSeconds) || decoded.durationSeconds <= 0) {
        return false;
      }
      // WaveSurfer prefers media.duration over supplied peaks. Only the app's
      // separate audio element should play the file when using decoded peaks.
      media.removeAttribute('src');
      media.load();
      await waveformInstance.load('', [decoded.samples], decoded.durationSeconds);
      return true;
    };

    const loadWaveform = async () => {
      const rawAac = /\.(aac|adts)$/i.test(waveformSourcePath || '');
      if (rawAac && await loadPeaks().catch(() => false)) return;
      if (wavesurfer.current !== waveformInstance) return;
      try {
        if (audioBlob) await waveformInstance.loadBlob(audioBlob);
        else await waveformInstance.load(audioPath);
        return;
      } catch (error) {
        if (wavesurfer.current !== waveformInstance || (error instanceof DOMException && error.name === 'AbortError')) return;
        const fallbackSrc = audioRef.current?.currentSrc || audioRef.current?.src;
        if (fallbackSrc && fallbackSrc !== audioPath) {
          try {
            await waveformInstance.load(fallbackSrc);
            return;
          } catch {
            if (wavesurfer.current !== waveformInstance) return;
          }
        }
        if (!rawAac && await loadPeaks()) return;
        throw error;
      }
    };
    void loadWaveform().catch((error) => console.error('WaveSurfer load failed:', error)).finally(finishLoading);

    wavesurfer.current.on('interaction', (newTime) => {
      onSeekRef.current(newTime);
    });

    return () => {
      media.removeEventListener('error', finishLoading);
      onWaveformLoadingChange?.(false);
      window.clearTimeout(readyResetTimer);
      window.clearTimeout(styleTimer1);
      window.clearTimeout(styleTimer2);
      setIsWaveformReady(false);
      wavesurfer.current?.destroy();
      wavesurfer.current = null;
      wsRegions.current = null;
      waveformContainer.innerHTML = '';
    };
  }, [audioBlob, audioPath, waveformSourcePath, waveformProjectPath, audioRef, applyZoomLevel, onWaveformLoadingChange]);

  // Repaint WaveSurfer colors and shadow styles in place on theme changes without re-decoding audio.
  useLayoutEffect(() => {
    const ws = wavesurfer.current;
    if (ws) {
      ws.setOptions({
        waveColor: waveformBaseColor,
        progressColor: waveformProgressColor,
        height: waveformHeight,
      });
    }
    applyWaveformShadowStyles(waveformRef.current, secondaryThemeColor, false);
  }, [waveformBaseColor, waveformProgressColor, waveformHeight, secondaryThemeColor, isDarkMode]);

  // Leave the WaveSurfer wrapper (including subtitle regions) at audio scale.
  // A zero-height spacer extends its scrollable area through the project tail.
  useEffect(() => {
    const wave = wavesurfer.current;
    const { scrollElement } = getWaveformOverlayElements();
    if (!wave || !scrollElement || !waveformDuration || !timelineDuration) return;
    const fitTimeline = () => {
      const minimum = scrollElement.clientWidth / timelineDuration;
      if (!minimum) return;
      setMinZoom(minimum);
      const current = wave.options.minPxPerSec || 0;
      const scale = hasUserAdjustedZoomRef.current ? Math.max(current, minimum) : minimum;
      if (current !== scale) wave.zoom(scale);
      applyZoomLevel(scale);
    };
    fitTimeline();
    const observer = new ResizeObserver(fitTimeline);
    observer.observe(scrollElement);
    return () => observer.disconnect();
  }, [applyZoomLevel, getWaveformOverlayElements, waveformDuration, timelineDuration]);

  useEffect(() => {
    const updateOverlayMetrics = () => {
      const { scrollElement } = getWaveformOverlayElements();
      const nextMetrics = {
        scrollLeft: scrollElement?.scrollLeft ?? 0,
        wrapperWidth: scrollElement?.scrollWidth ?? waveformRef.current?.clientWidth ?? 0,
        viewportWidth: scrollElement?.clientWidth ?? waveformRef.current?.clientWidth ?? 0,
      };
      setWaveformOverlayMetrics((previous) => (
        previous.scrollLeft === nextMetrics.scrollLeft
        && previous.wrapperWidth === nextMetrics.wrapperWidth
        && previous.viewportWidth === nextMetrics.viewportWidth
          ? previous
          : nextMetrics
      ));
    };

    if (!isWaveformReady && !audioPath) {
      updateOverlayMetrics();
      return;
    }

    if (!isWaveformReady) {
      return;
    }

    const { scrollElement, wrapperElement } = getWaveformOverlayElements();
    const resizeObserver = typeof ResizeObserver !== 'undefined'
      ? new ResizeObserver(() => updateOverlayMetrics())
      : null;

    scrollElement?.addEventListener('scroll', updateOverlayMetrics, { passive: true });
    resizeObserver?.observe(waveformRef.current!);
    if (scrollElement) {
      resizeObserver?.observe(scrollElement);
    }
    if (wrapperElement) {
      resizeObserver?.observe(wrapperElement);
    }
    updateOverlayMetrics();
    const syncTimer = window.setTimeout(updateOverlayMetrics, 80);

    return () => {
      window.clearTimeout(syncTimer);
      scrollElement?.removeEventListener('scroll', updateOverlayMetrics);
      resizeObserver?.disconnect();
    };
  }, [audioPath, getWaveformOverlayElements, isWaveformReady, timelineDuration, zoomLevel]);

  // Sync zoomLevel to slider DOM when it changes externally (auto-fit, waveform load, etc.)
  useEffect(() => {
    if (zoomRangeRef.current && Number(zoomRangeRef.current.value) !== zoomLevel) {
      zoomRangeRef.current.value = String(zoomLevel);
    }
  }, [zoomLevel]);

  // Handle Waveform Zoom via scroll — pure RAF, no direct WaveSurfer manipulation
  useEffect(() => {
    const container = waveformRef.current;
    if (!container) return;

    let rafId: number | null = null;

    const handleWheel = (e: WheelEvent) => {
      if (!isWaveformReady) return;
      e.preventDefault();
      e.stopPropagation();

      if (rafId !== null) {
        window.cancelAnimationFrame(rafId);
      }

      rafId = window.requestAnimationFrame(() => {
        rafId = null;
        if (!wavesurfer.current || !isWaveformReady) return;

        const zoomFactor = e.deltaY < 0 ? 1.2 : 0.8;
        setWaveformZoom(zoomLevel * zoomFactor);
      });
    };

    container.addEventListener('wheel', handleWheel, { passive: false });
    return () => {
      if (rafId !== null) {
        window.cancelAnimationFrame(rafId);
      }
      container.removeEventListener('wheel', handleWheel);
    };
  }, [isWaveformReady, setWaveformZoom, zoomLevel]);

  // Update WaveSurfer playback rate
  useEffect(() => {
    if (wavesurfer.current) {
      wavesurfer.current.setPlaybackRate(playbackRate);
    }
  }, [playbackRate]);

  useEffect(() => {
    if (!wavesurfer.current || !isWaveformReady) {
      return;
    }

    const nextTime = Number.isFinite(liveCurrentTime) ? liveCurrentTime : 0;
    const durationSeconds = wavesurfer.current.getDuration() || 0;
    if (durationSeconds <= 0) {
      return;
    }

    const clampedTime = Math.max(0, Math.min(nextTime, durationSeconds));
    const currentWaveTime = wavesurfer.current.getCurrentTime();
    if (Math.abs(currentWaveTime - clampedTime) < 1 / 120) {
      return;
    }

    wavesurfer.current.setTime(clampedTime);
  }, [isWaveformReady, liveCurrentTime]);

  useEffect(() => {
    if (!isWaveformReady || !audioPath || !isPlaying) {
      return;
    }

    const { scrollElement, wrapperElement } = getWaveformOverlayElements();
    if (!scrollElement || !wrapperElement) {
      return;
    }

    const contentWidth = scrollElement.scrollWidth;
    const viewportWidth = scrollElement.clientWidth;
    const durationSeconds = timelineDuration;
    if (contentWidth <= viewportWidth + 1 || durationSeconds <= 0) {
      return;
    }

    const clampedTime = Math.max(0, Math.min(liveCurrentTime, durationSeconds));
    const contentX = (clampedTime / durationSeconds) * contentWidth;
    const targetScrollLeft = Math.max(0, Math.min(contentWidth - viewportWidth, contentX - viewportWidth / 2));

    if (Math.abs(scrollElement.scrollLeft - targetScrollLeft) < 1) {
      return;
    }

    scrollElement.scrollLeft = targetScrollLeft;
  }, [audioPath, getWaveformOverlayElements, isPlaying, isWaveformReady, liveCurrentTime, timelineDuration]);

  // Volume Sync
  useEffect(() => {
    if (audioRef?.current) {
      audioRef.current.volume = audioVolume;
    }
  }, [audioVolume, audioRef]);

  // Handle Editing Subtitle Regions
  useEffect(() => {
    if (!wsRegions.current || !wavesurfer.current) return;
    wsRegions.current.clearRegions();

    const sourceRegion = editingSub ?? rangeSubtitle;
    nearbySubtitles.forEach((sub) => {
      const isPrimary = Boolean(sourceRegion && sub.start === sourceRegion.start && sub.end === sourceRegion.end);
      if (isPrimary) return;

      const region = wsRegions.current?.addRegion({
        start: sub.start,
        end: sub.end,
        color: `${secondaryThemeColor}14`,
        drag: false,
        resize: false,
      });

      if (region?.element?.dataset) {
        region.element.dataset.pomchatNearby = '1';
      }
    });

      if (sourceRegion) {
        const region = wsRegions.current.addRegion({
        start: sourceRegion.start,
        end: sourceRegion.end,
        color: `${secondaryThemeColor}33`,
        drag: Boolean(editingSub),
        resize: Boolean(editingSub),
      });

      const tooltipTimer = window.setTimeout(() => {
        setRegionTooltip({ start: sourceRegion.start, end: sourceRegion.end });
      }, 0);

      if (region.element?.dataset) {
        region.element.dataset.pomchatNearby = '0';
      }

      if (!editingSub) {
        return () => {
          window.clearTimeout(tooltipTimer);
          setRegionTooltip(null);
        };
      }

      const handleUpdate = () => {
        if (onEditingSubChangeRef.current) {
          onEditingSubChangeRef.current(region.start, region.end);
        }
      };

      const handleRegionUpdating = () => {
        setRegionTooltip({ start: region.start, end: region.end });
      };

      const handleRegionDone = () => {
        setRegionTooltip({ start: region.start, end: region.end });
        handleUpdate();
      };

      region.on('update', handleRegionUpdating);
      region.on('update-end', handleRegionDone);
      return () => {
        window.clearTimeout(tooltipTimer);
        setRegionTooltip(null);
        region.un('update', handleRegionUpdating);
        region.un('update-end', handleRegionDone);
      };
    }

    const tooltipResetTimer = window.setTimeout(() => setRegionTooltip(null), 0);
    return () => {
      window.clearTimeout(tooltipResetTimer);
    };
  }, [editingSub, nearbySubtitles, rangeSubtitle, secondaryThemeColor, isDarkMode]);

  useEffect(() => {
    if (!isTimelineDragging) return;
    let dragRafId = 0;
    let pendingEvent: { clientX: number; clientY: number } | null = null;
    let latestExportRange: { start: number; end: number } | null = null;

    const applyPointerMove = (clientX: number, clientY: number) => {
      const pointerTimelineDuration = timelineDuration;

      const asset = backgroundSlideDragRef.current;
      const dragTarget = asset ?? exportRangeDragRef.current;
      if (!dragTarget || !waveformOverlayMetrics.wrapperWidth) return;
      const mode = 'edge' in dragTarget ? dragTarget.edge : dragTarget.mode;
      const { scrollElement } = getWaveformOverlayElements();
      const viewportRect = waveformRef.current?.getBoundingClientRect();
      if (!viewportRect || pointerTimelineDuration <= 0) {
        return;
      }

      const scrollLeft = scrollElement?.scrollLeft ?? waveformOverlayMetrics.scrollLeft;
      const relativeX = clientX - viewportRect.left + scrollLeft;
      const pointerTime = relativeX / waveformOverlayMetrics.wrapperWidth * pointerTimelineDuration;
      const delta = pointerTime - dragTarget.anchorTime;
      const { initialStart, initialEnd } = dragTarget;
      const span = initialEnd - initialStart;
      const start = mode === 'end' ? initialStart : Math.max(0, Math.min(
        mode === 'move' ? pointerTimelineDuration - span : initialEnd,
        Number((initialStart + delta).toFixed(2)),
      ));
      const end = mode === 'start' ? initialEnd : mode === 'move' ? start + span
        : Math.max(initialStart, Math.min(pointerTimelineDuration, Number((initialEnd + delta).toFixed(2))));
      const text = mode === 'move' ? formatTime(start) + ' – ' + formatTime(end) : formatTime(mode === 'start' ? start : end);
      setDragTip({ x: clientX, y: clientY, text });
      if (asset) {
        onBackgroundSlidesChange?.(backgroundSlides.map(slide => slide.id === asset.id ? { ...slide, start, end } : slide));
      } else {
        latestExportRange = { start, end };
        setDragPreviewRangeState({ start, end, baseStart: exportRangeStart, baseEnd: exportRangeEnd });
      }
    };

    const handlePointerMove = (event: PointerEvent) => {
      pendingEvent = { clientX: event.clientX, clientY: event.clientY };
      if (dragRafId) return;
      dragRafId = window.requestAnimationFrame(() => {
        dragRafId = 0;
        if (pendingEvent) {
          const { clientX, clientY } = pendingEvent;
          pendingEvent = null;
          applyPointerMove(clientX, clientY);
        }
      });
    };

    const handlePointerUp = () => {
      if (dragRafId) {
        window.cancelAnimationFrame(dragRafId);
        dragRafId = 0;
        if (pendingEvent) {
          applyPointerMove(pendingEvent.clientX, pendingEvent.clientY);
          pendingEvent = null;
        }
      }
      setDragTip(null);
      setIsTimelineDragging(false);
      if (backgroundSlideDragRef.current) {
        backgroundSlideDragRef.current = null;
        document.body.style.userSelect = '';
        document.body.style.cursor = '';
        return;
      }

      const finalRange = latestExportRange ?? dragPreviewRange;
      if (exportRangeDragRef.current && finalRange) {
        onExportRangeChange(finalRange);
      }
      exportRangeDragRef.current = null;
      setDragPreviewRangeState(null);
      document.body.style.userSelect = '';
      document.body.style.cursor = '';
    };

    window.addEventListener('pointermove', handlePointerMove);
    window.addEventListener('pointerup', handlePointerUp);
    window.addEventListener('pointercancel', handlePointerUp);

    return () => {
      if (dragRafId) window.cancelAnimationFrame(dragRafId);
      window.removeEventListener('pointermove', handlePointerMove);
      window.removeEventListener('pointerup', handlePointerUp);
      window.removeEventListener('pointercancel', handlePointerUp);
    };
  }, [isTimelineDragging, backgroundSlides, timelineDuration, dragPreviewRange, exportRangeEnd, exportRangeStart, getWaveformOverlayElements, onBackgroundSlidesChange, onExportRangeChange, waveformOverlayMetrics]);

  // Removed manual Sync effect since WaveSurfer syncs via the media element automatically.
  // UI time display is read directly from the audio element.

  const rates = [0.5, 1.0, 1.25, 1.5, 2.0, 3.0];

  useEffect(() => {
    const handleClickOutside = (event: MouseEvent) => {
      if (speedMenuRef.current && !speedMenuRef.current.contains(event.target as Node)) {
        setShowSpeedMenu(false);
      }
    };
    document.addEventListener("mousedown", handleClickOutside);
    return () => document.removeEventListener("mousedown", handleClickOutside);
  }, []);

  const handlePlaceholderWaveformSeek = useCallback((event: React.MouseEvent<HTMLDivElement>) => {
    if (timelineDuration <= 0) {
      return;
    }

    const rect = event.currentTarget.getBoundingClientRect();
    const relativeX = event.clientX - rect.left;
    const ratio = Math.max(0, Math.min(1, relativeX / rect.width));
    onSeek(ratio * timelineDuration);
  }, [onSeek, timelineDuration]);
  useEffect(() => () => {
    if (hoverRafRef.current) window.cancelAnimationFrame(hoverRafRef.current);
  }, []);

  const scheduleWaveformHover = useCallback((next: { x: number; time: number } | null) => {
    pendingHoverRef.current = next;
    if (hoverRafRef.current) return;
    hoverRafRef.current = window.requestAnimationFrame(() => {
      hoverRafRef.current = 0;
      const latest = pendingHoverRef.current;
      setWaveformHoverPreview((prev) => (
        prev && latest && Math.abs(prev.x - latest.x) < 0.5 && Math.abs(prev.time - latest.time) < 0.005
          ? prev
          : latest
      ));
    });
  }, []);

  const handlePlaceholderWaveformHover = useCallback((event: React.MouseEvent<HTMLDivElement>) => {
    if (timelineDuration <= 0) {
      scheduleWaveformHover(null);
      return;
    }

    const rect = event.currentTarget.getBoundingClientRect();
    const relativeX = Math.max(0, Math.min(rect.width, event.clientX - rect.left));
    const ratio = rect.width > 0 ? relativeX / rect.width : 0;
    scheduleWaveformHover({ x: relativeX, time: ratio * timelineDuration });
  }, [scheduleWaveformHover, timelineDuration]);
  const getPointerTime = useCallback((clientX: number) => {
    const viewportRect = waveformRef.current?.getBoundingClientRect();
    const pointerTimelineDuration = timelineDuration;
    if (!viewportRect || pointerTimelineDuration <= 0) {
      return 0;
    }
    const { scrollElement } = getWaveformOverlayElements();
    const scrollLeft = scrollElement?.scrollLeft ?? waveformOverlayMetrics.scrollLeft;
    const relativeX = clientX - viewportRect.left + scrollLeft;
    const contentWidth = waveformOverlayMetrics.wrapperWidth || viewportRect.width;
    return relativeX / contentWidth * pointerTimelineDuration;
  }, [timelineDuration, getWaveformOverlayElements, waveformOverlayMetrics.scrollLeft, waveformOverlayMetrics.wrapperWidth]);
  const handleRealWaveformHover = useCallback((event: React.MouseEvent<HTMLDivElement>) => {
    if (timelineDuration <= 0) {
      scheduleWaveformHover(null);
      return;
    }

    const rect = event.currentTarget.getBoundingClientRect();
    const relativeX = Math.max(0, Math.min(rect.width, event.clientX - rect.left));
    const contentWidth = waveformOverlayMetrics.wrapperWidth || rect.width;
    const scrollRatio = rect.width > 0 ? relativeX / rect.width : 0;
    const scrollLeft = waveformOverlayMetrics.scrollLeft;
    const absoluteX = Math.max(0, Math.min(contentWidth, scrollLeft + scrollRatio * rect.width));
    const time = contentWidth > 0 ? (absoluteX / contentWidth) * timelineDuration : 0;
    scheduleWaveformHover({ x: relativeX, time });
  }, [scheduleWaveformHover, waveformOverlayMetrics.scrollLeft, waveformOverlayMetrics.wrapperWidth, timelineDuration]);
  const clearWaveformHover = useCallback(() => {
    if (hoverRafRef.current) {
      window.cancelAnimationFrame(hoverRafRef.current);
      hoverRafRef.current = 0;
    }
    pendingHoverRef.current = null;
    setWaveformHoverPreview(null);
  }, []);

  return (
    <div className={`relative border-t flex flex-col shrink-0 transition-colors duration-300 [&_.text-xs]:text-sm ${compactMobile ? 'px-2.5 py-1.5' : 'rounded-t-xl px-6 py-2'}`} style={{
      backgroundColor: uiTheme.toolbarBg,
      borderColor: uiTheme.border,
      boxShadow: `0 -2px 8px -2px ${isDarkMode ? rgba(secondaryThemeColor, 0.16) : 'rgb(0 0 0 / 9%)'}`,
    }}>
      
      {timeMessage && <p role="status" className="text-xs text-amber-600">{timeMessage}</p>}
      {/* Waveform Track */}
      <div
        className="relative z-40 w-full overflow-visible"
        style={{
          height: showWaveformContainer ? undefined : 0,
          marginBottom: showWaveformContainer ? '0.5rem' : 0
        }}
      >
      {showWaveformContainer && editingSub && regionTooltip && (
            <div
              className="absolute bottom-full left-1/2 -translate-x-1/2 mb-6 px-2 py-1 rounded-md text-[0.625rem] font-mono z-[70] pointer-events-none whitespace-nowrap text-center"
              style={{
                backgroundColor: isDarkMode ? `${themeColor}F2` : uiTheme.panelBgElevated,
                color: isDarkMode ? '#ffffff' : uiTheme.text,
                border: `1px solid ${secondaryThemeColor}`,
                boxShadow: isDarkMode ? `0 8px 22px ${secondaryThemeColor}22` : `0 8px 20px ${secondaryThemeColor}1A`
              }}
            >
              <div className="text-[0.5625rem] opacity-70 leading-tight">{t('player.regionEditHint')}</div>
              <div>{formatTime(regionTooltip.start)} - {formatTime(regionTooltip.end)}</div>
            </div>
          )}
          {dragTip && (
            <div role="tooltip" className="fixed pointer-events-none z-[9999] rounded-md px-2 py-1 text-xs font-mono whitespace-nowrap shadow-lg"
              style={{ backgroundColor: uiTheme.panelBgElevated, color: uiTheme.text, border: '1px solid ' + secondaryThemeColor,
                left: dragTip.x > window.innerWidth - 210 ? dragTip.x - 12 : Math.max(4, dragTip.x + 12),
                transform: dragTip.x > window.innerWidth - 210 ? 'translateX(-100%)' : undefined,
                top: dragTip.y < 40 ? dragTip.y + 12 : dragTip.y - 36 }}>
              {dragTip.text}
            </div>
          )}
          {showWaveformContainer && !dragTip && waveformHoverPreview && timelineDuration > 0 && (
            <div
              className="fixed z-[9999] px-2 py-1 rounded-md text-[0.625rem] font-mono pointer-events-none whitespace-nowrap -translate-x-1/2"
              ref={(el) => {
                if (el && waveformRef.current) {
                  const rect = waveformRef.current.getBoundingClientRect();
                  el.style.left = `${rect.left + waveformHoverPreview.x}px`;
                  el.style.top = `${rect.top - 28}px`;
                }
              }}
              style={{
                backgroundColor: isDarkMode ? `${themeColor}F2` : uiTheme.panelBgElevated,
                color: isDarkMode ? '#ffffff' : uiTheme.text,
                border: `1px solid ${secondaryThemeColor}`,
                boxShadow: isDarkMode ? `0 8px 22px ${secondaryThemeColor}22` : `0 8px 20px ${secondaryThemeColor}1A`
              }}
            >
              {formatTime(waveformHoverPreview.time)}
            </div>
          )}
          {showWaveformContainer && !dragTip && insertImageHoverLabel && (
            <div
                className="fixed px-2 py-1 rounded-md text-[0.625rem] z-[9999] pointer-events-none whitespace-nowrap"
                style={{
                  left: `${insertImageHoverLabel.x}px`,
                  top: `${insertImageHoverLabel.y}px`,
                  backgroundColor: uiTheme.panelBgSubtle,
                  color: uiTheme.text,
                  border: `1px solid ${secondaryThemeColor}`,
                  boxShadow: isDarkMode ? `0 8px 22px ${secondaryThemeColor}22` : `0 8px 20px ${secondaryThemeColor}1A`,
                  transform: insertImageHoverLabel.type === 'text'
                    ? 'translate(-50%, calc(-100% - 4px))'
                    : 'translate(-50%, calc(-100% - 8px))'
                }}
              >
                {insertImageHoverLabel.type === 'image' && insertImageHoverLabel.image ? (
                  <img src={insertImageHoverLabel.image} alt={insertImageHoverLabel.label} className="block w-20 h-12 object-cover rounded mb-1" />
                ) : null}
                {insertImageHoverLabel.type === 'text' && insertImageHoverLabel.text ? (
                  <div className="max-w-32 text-[0.625rem] leading-4 whitespace-pre-wrap line-clamp-2 mb-1">{insertImageHoverLabel.text}</div>
                ) : null}
                {insertImageHoverLabel.label}
            </div>
          )}
          {showWaveformContainer && overlayTrackWidth > 0 && (
            <div className="relative w-full overflow-visible mb-0.5 motion-safe:transition-[margin-top] motion-safe:duration-200 ease-out" style={{ height: handleTarget, marginTop: backgroundSlides.length > 0 ? backgroundSlideTrackHeight + backgroundSlideGapToExportBar : undefined }}>
              {backgroundSlideBars.length > 0 && (
                <div
                  className="absolute left-0 right-0 rounded-lg overflow-hidden motion-safe:transition-[height,top] motion-safe:duration-200 ease-out"
                  style={{
                    top: `${-(backgroundSlideTrackHeight + backgroundSlideGapToExportBar)}px`,
                    height: `${backgroundSlideTrackHeight}px`,
                    background: `linear-gradient(180deg, ${rgba(themeColor, isDarkMode ? 0.09 : 0.05)} 0%, ${rgba(themeColor, isDarkMode ? 0.05 : 0.025)} 100%)`,
                    border: `1px solid ${rgba(themeColor, isDarkMode ? 0.18 : 0.12)}`,
                    boxShadow: `inset 0 0 0 1px ${rgba(themeColor, isDarkMode ? 0.04 : 0.02)}`,
                  }}
                >
                  <div
                    className="relative"
                    style={{
                      height: '100%',
                      overflow: !isBackgroundSlideTrackCollapsed && backgroundSlideTrackInnerHeight > backgroundSlideTrackContentHeight ? 'hidden auto' : 'clip',
                      overscrollBehavior: 'contain',
                    }}
                  >
                    <div
                      className="relative"
                      style={{ height: `${backgroundSlideTrackInnerHeight + backgroundSlideTrackPaddingTop + backgroundSlideTrackPaddingBottom}px` }}
                    >
                      <div
                        className="absolute left-0 top-0"
                        style={{
                          width: `${overlayTrackWidth}px`,
                          height: `${backgroundSlideTrackInnerHeight + backgroundSlideTrackPaddingTop + backgroundSlideTrackPaddingBottom}px`,
                          transform: `translate(${-waveformOverlayMetrics.scrollLeft}px, 0)`,
                        }}
                      >
                      {backgroundSlideGuideLines.map((line) => (
                        <div
                          key={line.key}
                          className="absolute left-0 right-0 pointer-events-none"
                          style={{
                            top: `${line.top}px`,
                            height: '1px',
                            backgroundColor: rgba(themeColor, isDarkMode ? 0.18 : 0.12),
                          }}
                        />
                      ))}
                      {!isBackgroundSlideTrackCollapsed && backgroundSlidesBelow.length > 0 && backgroundSlidesAbove.length > 0 ? (
                        <div
                          className="absolute left-2 right-2"
                          style={{
                            top: `${backgroundSlideTrackPaddingTop + backgroundSlidesAbove.length * (backgroundSlideBarHeight + backgroundSlideTrackGap) + 1}px`,
                            height: '1px',
                            backgroundColor: rgba(themeColor, isDarkMode ? 0.55 : 0.38),
                          }}
                        />
                      ) : null}
                      {backgroundSlideBars.map((slide) => (
                        (() => {
                          const collapsedTop = 2;
                          const expandedTop = backgroundSlideTrackPaddingTop + (slide.group === 'overlay'
                            ? slide.trackIndex * (backgroundSlideBarHeight + backgroundSlideTrackGap)
                            : (backgroundSlidesAbove.length * (backgroundSlideBarHeight + backgroundSlideTrackGap)) + backgroundSlideTrackGap + slide.trackIndex * (backgroundSlideBarHeight + backgroundSlideTrackGap));

                          return <div
                            key={slide.id}
                            className="absolute group touch-none motion-safe:transition-[top,opacity] motion-safe:duration-200 ease-out"
                            style={{
                              left: slide.left,
                              width: slide.width,
                              top: `${isBackgroundSlideTrackCollapsed ? collapsedTop : expandedTop}px`,
                              height: `${backgroundSlideBarHeight}px`,
                              opacity: isBackgroundSlideTrackCollapsed ? 0.42 : 1,
                              zIndex: isBackgroundSlideTrackCollapsed ? 20 : undefined,
                              pointerEvents: isBackgroundSlideTrackCollapsed ? 'none' : 'auto',
                              cursor: isBackgroundSlideTrackCollapsed ? 'default' : 'grab',
                            }}
                            onPointerDown={(event) => {
                              if (isBackgroundSlideTrackCollapsed) return;
                              event.preventDefault();
                              event.stopPropagation();
                              event.currentTarget.setPointerCapture(event.pointerId);
                              backgroundSlideDragRef.current = { id: slide.id, edge: 'move', initialStart: slide.start, initialEnd: slide.end, anchorTime: getPointerTime(event.clientX) };
                              setIsTimelineDragging(true);
                              document.body.style.userSelect = 'none';
                              document.body.style.cursor = 'grabbing';
                            }}
                            onDoubleClick={(event) => {
                              event.preventDefault();
                              event.stopPropagation();
                              onSeek(slide.start);
                              if (onEditInsertImage) {
                                onEditInsertImage(slide.id);
                              }
                            }}
                            onMouseEnter={(event) => {
                              if (!isBackgroundSlideTrackCollapsed && slide.name) {
                                const rect = event.currentTarget.getBoundingClientRect();
                                const x = rect.left + rect.width / 2;
                                const y = rect.top;
                                setInsertImageHoverLabel({ x, y, label: `${slide.type === 'text' ? t('project.assetTypeText') : slide.type === 'audio-viz' ? t('project.assetTypeAudioViz') : t('project.assetTypeImage')} ${slide.name}`, type: slide.type, image: slide.image, text: slide.text });
                              }
                            }}
                            onMouseLeave={() => {
                              if (!isBackgroundSlideTrackCollapsed) {
                                setInsertImageHoverLabel(null);
                              }
                            }}
                          >
                          <div
                            className="absolute inset-0 rounded-sm"
                            style={{
                              backgroundColor: slide.group === 'background' ? themeColor : secondaryThemeColor,
                              boxShadow: `0 0 0 1px ${rgba(slide.group === 'background' ? themeColor : secondaryThemeColor, isDarkMode ? 0.18 : 0.12)}`,
                              backgroundImage: slide.type === 'text'
                                ? `linear-gradient(135deg, transparent 25%, ${rgba('#ffffff', 0.18)} 25%, ${rgba('#ffffff', 0.18)} 50%, transparent 50%, transparent 75%, ${rgba('#ffffff', 0.18)} 75%, ${rgba('#ffffff', 0.18)} 100%)`
                                : slide.type === 'audio-viz'
                                ? `repeating-linear-gradient(90deg, ${rgba('#ffffff', 0.42)} 0px, ${rgba('#ffffff', 0.42)} 2px, transparent 2px, transparent 5px)`
                                : undefined,
                              backgroundSize: slide.type === 'text' ? '8px 8px' : undefined,
                            }}
                          />
                          {!isBackgroundSlideTrackCollapsed && (['start', 'end'] as const).map(edge => {
                            const start = edge === 'start';
                            const width = Number.parseFloat(slide.width) * overlayTrackWidth / 100;
                            const offset = Number.parseFloat(slide.left) * overlayTrackWidth / 100 - waveformOverlayMetrics.scrollLeft;
                            const point = start ? 0 : width;
                            const edgeX = offset + point;
                            if (edgeX < -0.5 || edgeX > waveformViewportWidth + 0.5) return null;
                            // Keep the flags outside the span. Only the hit areas share a moving midpoint.
                            const flagWidth = 8;
                            const lastSlot = waveformViewportWidth - flagWidth;
                            const split = Math.max(flagWidth, Math.min(lastSlot, offset + width / 2));
                            const flagX = start ? Math.max(0, Math.min(lastSlot, edgeX) - flagWidth)
                              : Math.min(lastSlot, Math.max(flagWidth, edgeX));
                            const hitWidth = Math.min(16, start ? split : waveformViewportWidth - split);
                            const hitX = start ? Math.max(0, Math.min(flagX - 4, split - hitWidth))
                              : Math.min(waveformViewportWidth - hitWidth, Math.max(flagX - 4, split));
                            const left = hitX - offset;
                            const flagLeft = flagX - hitX;
                            return <button key={edge} type="button"
                              aria-label={slide.name + ' ' + t(start ? 'export.start' : 'export.end')}
                              className="absolute top-1/2 -translate-y-1/2 flex items-center justify-center cursor-ew-resize touch-none"
                              style={{ left, width: hitWidth, height: 14, color: slide.group === 'background' ? uiTheme.text : secondaryTextColor }}
                              onPointerDown={event => {
                                event.preventDefault();
                                event.stopPropagation();
                                event.currentTarget.setPointerCapture(event.pointerId);
                                backgroundSlideDragRef.current = { id: slide.id, edge, initialStart: slide.start, initialEnd: slide.end, anchorTime: getPointerTime(event.clientX) };
                                setIsTimelineDragging(true);
                                document.body.style.userSelect = 'none';
                                document.body.style.cursor = 'ew-resize';
                              }}>
                              <span className="absolute h-2.5 w-px bg-current" style={{ left: point - left - (start ? 0 : 1) }} />
                              <svg aria-hidden="true" className="absolute" style={{ left: flagLeft }} width={flagWidth} height="10" viewBox="0 0 8 10">
                                <path transform={start ? undefined : 'translate(8 0) scale(-1 1)'} d="M1 1H4L7 5L4 9H1Z" fill={uiTheme.panelBgElevated} stroke="currentColor" strokeWidth="1.5" strokeLinejoin="round" />
                              </svg>
                            </button>;
                          })}
                          </div>;
                        })()
                      ))}
                      </div>
                    </div>
                  </div>
                </div>
              )}
              {/* Collapse/expand button — positioned at top of the track, outside the track container so it moves with track height */}
              {backgroundSlideBars.length > 0 && (
                <button
                  type="button"
                  aria-expanded={!isBackgroundSlideTrackCollapsed}
                  onClick={() => {
                    setInsertImageHoverLabel(null);
                    setIsBackgroundSlideTrackCollapsed((prev) => !prev);
                  }}
                  className="absolute right-1.5 h-5 w-5 rounded-full border inline-flex items-center justify-center z-10 motion-safe:transition-[top] motion-safe:duration-200 ease-out"
                  style={{
                    top: `${-(backgroundSlideTrackHeight + backgroundSlideGapToExportBar) - 8}px`,
                    borderColor: rgba(secondaryThemeColor, 0.3),
                    backgroundColor: isDarkMode ? 'rgba(17,24,39,0.7)' : 'rgba(255,255,255,0.72)',
                    color: secondaryTextColor,
                    transform: 'translateY(-50%)',
                  }}
                  title={isBackgroundSlideTrackCollapsed ? t('project.expandTimelineEditor') : t('project.collapseTimelineEditor')}
                >
                  <ChevronDown size={12} className="motion-safe:transition-transform motion-safe:duration-200 ease-out"
                    style={{ transform: `rotate(${isBackgroundSlideTrackCollapsed ? 180 : 0}deg)` }} />
                </button>
              )}
              <div className="absolute inset-0 overflow-hidden">
                <div className="absolute inset-x-0 top-1/2 -translate-y-1/2 rounded-full"
                  style={{ height: exportBarHeight, backgroundColor: exportBarBaseColor }} />
                <div
                  className="absolute inset-y-0 flex items-center cursor-grab touch-none"
                  onPointerDown={(event) => {
                    event.preventDefault();
                    event.stopPropagation();
                    exportRangeDragRef.current = { mode: 'move', initialStart: exportRangeStart, initialEnd: exportRangeEnd, anchorTime: getPointerTime(event.clientX) };
                    setIsTimelineDragging(true);
                    document.body.style.userSelect = 'none';
                    document.body.style.cursor = 'grabbing';
                  }}
                  style={{
                    left: rangeLeft,
                    width: rangeRight - rangeLeft,
                  }}
                >
                  <div className="w-full" style={{ height: exportBarHeight, backgroundColor: exportBarFillColor }} />
                </div>
                {(['start', 'end'] as const).map(mode => {
                  const start = mode === 'start';
                  const edge = start ? rangeLeft : rangeRight;
                  if (edge < -0.5 || edge > waveformViewportWidth + 0.5) return null;
                  const left = start
                    ? Math.max(0, Math.min(edge - handleTarget / 2, handleSplit - handleTarget))
                    : Math.min(waveformViewportWidth - handleTarget, Math.max(edge - handleTarget / 2, handleSplit));
                  // Anchor the flag to the range edge even when the larger hit area is clamped to the viewport.
                  const flagWidth = 10;
                  const flagLeft = Math.max(0, Math.min(handleTarget - flagWidth, edge - left - (start ? 0 : flagWidth)));
                  const label = t(start ? 'export.rangeStart' : 'export.rangeEnd');
                  return (
                    <button key={mode} type="button" aria-label={label} title={label}
                      className="group absolute inset-y-0 flex items-center justify-center touch-none cursor-ew-resize focus-visible:outline-offset-[-2px]"
                      style={{ left, width: handleTarget, color: exportBarFillColor }}
                      onPointerDown={event => {
                        event.preventDefault();
                        event.currentTarget.setPointerCapture(event.pointerId);
                        exportRangeDragRef.current = { mode, initialStart: exportRangeStart, initialEnd: exportRangeEnd, anchorTime: getPointerTime(event.clientX) };
                        setIsTimelineDragging(true);
                        document.body.style.userSelect = 'none';
                        document.body.style.cursor = 'ew-resize';
                      }}
                    >
                      <span className="absolute h-3 w-px bg-current" style={{ left: edge - left - (start ? 0 : 1) }} />
                      <svg aria-hidden="true" width={flagWidth} height="12" viewBox="0 0 18 22"
                        className="absolute"
                        style={{ left: flagLeft, transform: start ? undefined : 'scaleX(-1)' }}>
                        <path d="M3 1H10L17 11L10 21H3Q1 21 1 19V3Q1 1 3 1Z" fill={uiTheme.panelBgElevated} stroke="currentColor" strokeWidth="2" strokeLinejoin="round" />
                        <path d="M6 7L10 11L6 15" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
                      </svg>
                    </button>
                  );
                })}
              </div>
            </div>
          )}
          <div className="relative w-full overflow-hidden">
            {audioPath ? (
              <div
                className="w-full cursor-pointer"
                ref={waveformRef}
                title={t('player.waveformTitle')}
                style={{
                  visibility: isWaveformReady ? 'visible' : 'hidden',
                  '--timeline-width': `${Math.round(timelineDuration * zoomLevel)}px`,
                } as React.CSSProperties}
                onMouseMove={handleRealWaveformHover}
                onMouseLeave={clearWaveformHover}
              />
            ) : (
              <div
                className="w-full rounded-md border"
                ref={waveformRef}
                onClick={handlePlaceholderWaveformSeek}
                onMouseMove={handlePlaceholderWaveformHover}
                onMouseLeave={clearWaveformHover}
                style={{
                  height: `${waveformHeight}px`,
                  borderColor: rgba(secondaryThemeColor, 0.2),
                  background: `linear-gradient(180deg, ${rgba(themeColor, isDarkMode ? 0.06 : 0.035)} 0%, ${rgba(themeColor, isDarkMode ? 0.03 : 0.015)} 100%)`,
                  position: 'relative',
                  cursor: timelineDuration > 0 ? 'pointer' : 'default',
                  overflow: 'hidden',
                }}
                title={timelineDuration > 0 ? t('player.waveformTitle') : undefined}
              >
                <div
                  style={{
                    position: 'absolute',
                    left: 0,
                    right: 0,
                    top: '50%',
                    transform: 'translateY(-50%)',
                    height: '1px',
                    backgroundColor: rgba(secondaryThemeColor, isDarkMode ? 0.65 : 0.5),
                    borderRadius: 9999,
                  }}
                />
                {waveformHoverPreview && timelineDuration > 0 && (
                  <div
                    style={{
                      position: 'absolute',
                      top: 0,
                      bottom: 0,
                      left: `${waveformHoverPreview.x}px`,
                      width: '1px',
                      transform: 'translateX(-50%)',
                      backgroundColor: isDarkMode ? 'rgba(255,255,255,0.92)' : rgba(uiTheme.text, 0.75),
                      boxShadow: isDarkMode ? '0 0 0 1px rgba(255,255,255,0.12)' : '0 0 0 1px rgba(17,24,39,0.08)',
                      pointerEvents: 'none',
                    }}
                  />
                )}
              </div>
            )}
            {showWaveformContainer && timelineDuration > 0 && waveformViewportWidth > 0 && (
              <div
                className="pointer-events-none absolute top-0 bottom-0 z-20"
                style={{
                  left: `${fixedPlayheadX}px`,
                  width: '1px',
                  transform: 'translateX(-50%)',
                  backgroundColor: isDarkMode ? 'rgba(255,255,255,0.96)' : uiTheme.text,
                  boxShadow: isDarkMode
                    ? '0 0 0 1px rgba(255,255,255,0.12), 0 0 14px rgba(255,255,255,0.18)'
                    : '0 0 0 1px rgba(17,24,39,0.18), 0 0 6px rgba(17,24,39,0.15)',
                }}
              />
            )}
          </div>
          {!audioPath && showWaveformContainer && (
            <div className="mt-1 text-[0.6875rem]" style={{ color: uiTheme.textMuted }}>
              {t('player.noAudioWaveform')}
            </div>
          )}
      </div>

      {/* Controls Row */}
      <div className={`relative z-40 flex items-center gap-2 pb-2 min-w-0 ${compactMobile ? 'justify-between' : 'justify-between'}`}>
        {!compactMobile && (
        <div className="flex items-center gap-2.5 flex-1 min-w-0">
          {timeInputMode ? (
            <input
              type="text"
              value={timeInputValue}
              onChange={(e) => setTimeInputValue(e.target.value)}
              onBlur={commitTimeJump}
              onKeyDown={(e) => {
                if (e.key === 'Enter') commitTimeJump();
                if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); setTimeInputMode(false); }
              }}
              className={`${compactMobile ? 'w-[96px] text-sm' : 'w-[112px] text-base'} font-mono font-medium tracking-wider px-2 py-1 text-center rounded-full focus:outline-none ${isDarkMode ? 'text-white' : 'text-gray-900'}`}
              style={{ backgroundColor: `${secondaryThemeColor}14`, border: `1px solid ${secondaryThemeColor}33` }}
              autoFocus
            />
          ) : (
            <button
              type="button"
              onDoubleClick={() => {
                setTimeInputValue(formatTime(liveCurrentTime));
                setTimeInputMode(true);
              }}
              className={`${compactMobile ? 'w-[96px] text-sm' : 'w-[112px] text-base'} font-mono font-medium tracking-wider inline-flex px-2 py-1 justify-center rounded-full transition-all duration-200 ${isDarkMode ? 'text-white' : 'text-gray-900'}`}
              style={{ 
                backgroundColor: `${secondaryThemeColor}20`, 
                border: `1.5px solid ${secondaryThemeColor}55`,
                boxShadow: `0 0 0 0 transparent`
              }}
              title={t('player.jumpHint')}
              onMouseEnter={(e) => {
                e.currentTarget.style.backgroundColor = `${secondaryThemeColor}28`;
                e.currentTarget.style.boxShadow = `0 4px 12px ${secondaryThemeColor}22`;
              }}
              onMouseLeave={(e) => {
                e.currentTarget.style.backgroundColor = `${secondaryThemeColor}20`;
                e.currentTarget.style.boxShadow = '0 0 0 0 transparent';
              }}
            >
              {formatTime(liveCurrentTime)}
            </button>
          )}
          <span className={`${compactMobile ? 'text-sm' : 'text-xs'} font-mono ${textClass}`}>/ {formatTime(duration)}</span>
        </div>
        )}

        {!compactMobile && (
        <div className={`relative flex items-center gap-3 shrink-0 ${compactMobile ? 'order-1 basis-full overflow-x-auto pb-1 justify-start' : 'justify-center'}`}>
          <div className="flex items-center gap-1.5 rounded-full px-2 py-1.5" style={{ backgroundColor: `${secondaryThemeColor}10`, border: `1px solid ${secondaryThemeColor}22`, boxShadow: `0 4px 14px ${secondaryThemeColor}10` }}>
            <button
              type="button"
              onClick={() => onExportRangeChange({ start: defaultExportStart })}
              className="rounded-full p-1.5 transition-all duration-200 hover:scale-105 hover:shadow-md hover:text-white relative group"
              style={{ backgroundColor: `${secondaryThemeColor}14`, color: secondaryTextColor, boxShadow: `0 0 0 0 transparent` }}
              onMouseEnter={(e) => {
                e.currentTarget.style.backgroundColor = secondaryThemeColor;
                e.currentTarget.style.color = '#ffffff';
                e.currentTarget.style.boxShadow = `0 8px 18px ${secondaryThemeColor}33`;
              }}
              onMouseLeave={(e) => {
                e.currentTarget.style.backgroundColor = `${secondaryThemeColor}14`;
                e.currentTarget.style.color = secondaryTextColor;
                e.currentTarget.style.boxShadow = '0 0 0 0 transparent';
              }}
              title={t('export.useEarliest')}
            >
              <SkipBack size={14} />
              <div className="absolute bottom-full left-1/2 -translate-x-1/2 mb-2 hidden group-hover:block z-50 px-2 py-1 text-[0.6875rem] font-medium rounded-md whitespace-nowrap" style={rangeTooltipStyle}>
                {t('export.useEarliest')}
              </div>
            </button>
            <button
              type="button"
              disabled={!hasStartRangeSubtitle}
              onClick={() => {
                if (rangeSubtitle) {
                  onExportRangeChange({ start: rangeSubtitle.start });
                  onSeek(rangeSubtitle.start);
                }
              }}
              className="rounded-full p-1.5 transition-all duration-200 relative group disabled:cursor-not-allowed disabled:hover:scale-100"
              style={hasStartRangeSubtitle
                ? { backgroundColor: `${secondaryThemeColor}22`, color: secondaryTextColor, boxShadow: `0 2px 8px ${secondaryThemeColor}18` }
                : { backgroundColor: isDarkMode ? 'rgba(107, 114, 128, 0.2)' : 'rgba(156, 163, 175, 0.18)', color: isDarkMode ? '#9ca3af' : '#6b7280', boxShadow: 'none' }}
              onMouseEnter={(e) => {
                if (!hasStartRangeSubtitle) return;
                e.currentTarget.style.backgroundColor = secondaryThemeColor;
                e.currentTarget.style.color = '#ffffff';
                e.currentTarget.style.boxShadow = `0 6px 16px ${secondaryThemeColor}38`;
                e.currentTarget.style.transform = 'scale(1.1)';
              }}
              onMouseLeave={(e) => {
                if (!hasStartRangeSubtitle) return;
                e.currentTarget.style.backgroundColor = `${secondaryThemeColor}22`;
                e.currentTarget.style.color = secondaryTextColor;
                e.currentTarget.style.boxShadow = `0 2px 8px ${secondaryThemeColor}18`;
                e.currentTarget.style.transform = 'scale(1)';
              }}
              title={t('export.useSubtitleStart')}
            >
              <ArrowLeft size={14} />
              {hasStartRangeSubtitle && (
                <div className="absolute bottom-full left-1/2 -translate-x-1/2 mb-2 hidden group-hover:block z-50 px-2 py-1 text-[0.6875rem] font-medium rounded-md whitespace-nowrap" style={rangeTooltipStyle}>
                  {t('export.useSubtitleStart')}
                </div>
              )}
            </button>
            <button
               type="button"
               onClick={() => onExportRangeChange({ start: liveCurrentTime })}
                className="rounded-full p-1.5 transition-all duration-200 hover:scale-105 relative group"
                style={{ backgroundColor: `${secondaryThemeColor}14`, color: secondaryTextColor, boxShadow: `0 0 0 0 transparent` }}
                onMouseEnter={(e) => {
                  e.currentTarget.style.backgroundColor = secondaryThemeColor;
                 e.currentTarget.style.color = '#ffffff';
                 e.currentTarget.style.boxShadow = `0 8px 18px ${secondaryThemeColor}33`;
               }}
               onMouseLeave={(e) => {
                 e.currentTarget.style.backgroundColor = `${secondaryThemeColor}14`;
                 e.currentTarget.style.color = secondaryTextColor;
                 e.currentTarget.style.boxShadow = '0 0 0 0 transparent';
               }}
                title={t('export.setCurrent')}
              >
                <Clock3 size={14} />
                <div className="absolute bottom-full left-1/2 -translate-x-1/2 mb-2 hidden group-hover:block z-50 px-2 py-1 text-[0.6875rem] font-medium rounded-md whitespace-nowrap" style={rangeTooltipStyle}>
                  {t('export.setCurrent')}
                </div>
              </button>
             {exportStartInputMode ? (
              <input
                type="text"
                value={exportStartInputValue}
                onChange={(e) => setExportStartInputValue(e.target.value)}
                onBlur={() => commitExportRangeInput('start')}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') commitExportRangeInput('start');
                  if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); setExportStartInputMode(false); }
                }}
                className={`w-[82px] bg-transparent text-[0.6875rem] font-mono tabular-nums text-center outline-none ${isDarkMode ? 'text-white' : 'text-gray-900'}`}
                autoFocus
              />
            ) : (
              <>
                <button
                  type="button"
                  onClick={() => onSeek(exportRangeStart)}
                  className="rounded-full p-1.5 transition-all duration-200 hover:scale-105 relative group"
                  style={{ backgroundColor: `${secondaryThemeColor}14`, color: secondaryTextColor, boxShadow: `0 0 0 0 transparent` }}
                  onMouseEnter={(e) => {
                    e.currentTarget.style.backgroundColor = secondaryThemeColor;
                    e.currentTarget.style.color = '#ffffff';
                    e.currentTarget.style.boxShadow = `0 8px 18px ${secondaryThemeColor}33`;
                  }}
                  onMouseLeave={(e) => {
                    e.currentTarget.style.backgroundColor = `${secondaryThemeColor}14`;
                    e.currentTarget.style.color = secondaryTextColor;
                    e.currentTarget.style.boxShadow = '0 0 0 0 transparent';
                  }}
                  title={t('player.seekExportStart')}
                >
                  <ArrowDown size={14} />
                  <div className="absolute bottom-full left-1/2 -translate-x-1/2 mb-2 hidden group-hover:block z-50 px-2 py-1 text-[0.6875rem] font-medium rounded-md whitespace-nowrap" style={rangeTooltipStyle}>
                    {t('player.seekExportStart')}
                  </div>
                </button>
                <button
                   type="button"
                   onClick={() => {
                     setExportStartInputValue(formattedExportRangeStart);
                     setExportStartInputMode(true);
                   }}
                   className="inline-flex w-[82px] justify-center px-1 text-[0.6875rem] font-mono tabular-nums transition-opacity hover:opacity-80"
                   style={{ color: secondaryTextColor }}
                   title={t('export.start')}
                 >
                   {formattedExportRangeStart}
                 </button>
              </>
             )}
          </div>
          <button 
            onClick={onReset}
            className={`p-1.5 rounded-full shrink-0 transition-colors ${isDarkMode ? 'text-gray-400 hover:text-white hover:bg-gray-800' : 'text-gray-500 hover:text-gray-900 hover:bg-gray-100'}`}
            onMouseEnter={(e) => {
              e.currentTarget.style.backgroundColor = `${secondaryThemeColor}22`;
              e.currentTarget.style.color = '#ffffff';
              e.currentTarget.style.boxShadow = `0 8px 18px ${secondaryThemeColor}22`;
            }}
            onMouseLeave={(e) => {
              e.currentTarget.style.backgroundColor = 'transparent';
              e.currentTarget.style.color = '';
              e.currentTarget.style.boxShadow = 'none';
            }}
            title={t('player.restart')}
          >
            <RotateCcw size={16} />
          </button>
          <button 
            onClick={onPlayPause}
            className={`w-10 h-10 min-w-10 min-h-10 aspect-square shrink-0 flex items-center justify-center rounded-full transition-transform hover:scale-105 text-white shadow-lg`}
            style={{ backgroundColor: themeColor, boxShadow: `0 8px 18px ${themeColor}30` }}
            onMouseEnter={(e) => {
              e.currentTarget.style.backgroundColor = secondaryThemeColor;
              e.currentTarget.style.boxShadow = `0 8px 18px ${secondaryThemeColor}30`;
            }}
            onMouseLeave={(e) => {
              e.currentTarget.style.backgroundColor = themeColor;
              e.currentTarget.style.boxShadow = `0 8px 18px ${themeColor}30`;
            }}
          >
            {isPlaying ? <Pause size={20} fill="currentColor" /> : <Play size={20} fill="currentColor" className="ml-0.5" />}
          </button>
          <button 
            className={`p-1.5 rounded-full shrink-0 transition-colors ${isDarkMode ? 'text-gray-400 hover:text-white hover:bg-gray-800' : 'text-gray-500 hover:text-gray-900 hover:bg-gray-100'}`}
            onMouseEnter={(e) => {
              e.currentTarget.style.backgroundColor = `${secondaryThemeColor}22`;
              e.currentTarget.style.color = '#ffffff';
              e.currentTarget.style.boxShadow = `0 8px 18px ${secondaryThemeColor}22`;
            }}
            onMouseLeave={(e) => {
              e.currentTarget.style.backgroundColor = 'transparent';
              e.currentTarget.style.color = '';
              e.currentTarget.style.boxShadow = 'none';
            }}
            title={t('player.stop')}
            onClick={() => {
              if (isPlaying) onPlayPause();
              onReset();
            }}
          >
            <SquareSquare size={16} />
          </button>
          <div className="flex items-center gap-1.5 rounded-full px-2 py-1.5" style={{ backgroundColor: `${secondaryThemeColor}10`, border: `1px solid ${secondaryThemeColor}22`, boxShadow: `0 4px 14px ${secondaryThemeColor}10` }}>
            {exportEndInputMode ? (
              <input
                type="text"
                value={exportEndInputValue}
                onChange={(e) => setExportEndInputValue(e.target.value)}
                onBlur={() => commitExportRangeInput('end')}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') commitExportRangeInput('end');
                  if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); setExportEndInputMode(false); }
                }}
                className={`w-[82px] bg-transparent text-[0.6875rem] font-mono tabular-nums text-center outline-none ${isDarkMode ? 'text-white' : 'text-gray-900'}`}
                autoFocus
              />
            ) : (
              <>
                <button
                   type="button"
                   onClick={() => {
                     setExportEndInputValue(formattedExportRangeEnd);
                     setExportEndInputMode(true);
                   }}
                   className="inline-flex w-[82px] justify-center px-1 text-[0.6875rem] font-mono tabular-nums transition-opacity hover:opacity-80"
                   style={{ color: secondaryTextColor }}
                   title={t('export.end')}
                 >
                   {formattedExportRangeEnd}
                 </button>
                <button
                  type="button"
                  onClick={() => onSeek(exportRangeEnd)}
                  className="rounded-full p-1.5 transition-all duration-200 hover:scale-105 relative group"
                  style={{ backgroundColor: `${secondaryThemeColor}14`, color: secondaryTextColor, boxShadow: `0 0 0 0 transparent` }}
                  onMouseEnter={(e) => {
                    e.currentTarget.style.backgroundColor = secondaryThemeColor;
                    e.currentTarget.style.color = '#ffffff';
                    e.currentTarget.style.boxShadow = `0 8px 18px ${secondaryThemeColor}33`;
                  }}
                  onMouseLeave={(e) => {
                    e.currentTarget.style.backgroundColor = `${secondaryThemeColor}14`;
                    e.currentTarget.style.color = secondaryTextColor;
                    e.currentTarget.style.boxShadow = '0 0 0 0 transparent';
                  }}
                  title={t('player.seekExportEnd')}
                >
                  <ArrowDown size={14} />
                  <div className="absolute bottom-full left-1/2 -translate-x-1/2 mb-2 hidden group-hover:block z-50 px-2 py-1 text-[0.6875rem] font-medium rounded-md whitespace-nowrap" style={rangeTooltipStyle}>
                    {t('player.seekExportEnd')}
                  </div>
                </button>
              </>
             )}
            <button
              type="button"
              onClick={() => onExportRangeChange({ end: liveCurrentTime })}
              className="rounded-full p-1.5 transition-all duration-200 hover:scale-105 relative group"
              style={{ backgroundColor: `${secondaryThemeColor}14`, color: secondaryTextColor, boxShadow: `0 0 0 0 transparent` }}
              onMouseEnter={(e) => {
                e.currentTarget.style.backgroundColor = secondaryThemeColor;
                 e.currentTarget.style.color = '#ffffff';
                 e.currentTarget.style.boxShadow = `0 8px 18px ${secondaryThemeColor}33`;
               }}
               onMouseLeave={(e) => {
                 e.currentTarget.style.backgroundColor = `${secondaryThemeColor}14`;
                 e.currentTarget.style.color = secondaryTextColor;
                 e.currentTarget.style.boxShadow = '0 0 0 0 transparent';
               }}
              title={t('export.setCurrent')}
            >
              <Clock3 size={14} />
              <div className="absolute bottom-full left-1/2 -translate-x-1/2 mb-2 hidden group-hover:block z-50 px-2 py-1 text-[0.6875rem] font-medium rounded-md whitespace-nowrap" style={rangeTooltipStyle}>
                {t('export.setCurrent')}
              </div>
            </button>
            <button
              type="button"
              disabled={!hasEndRangeSubtitle}
              onClick={() => {
                if (rangeSubtitle) {
                  onExportRangeChange({ end: rangeSubtitle.end });
                  onSeek(rangeSubtitle.end);
                }
              }}
              className="rounded-full p-1.5 transition-all duration-200 relative group disabled:cursor-not-allowed disabled:hover:scale-100"
              style={hasEndRangeSubtitle
                ? { backgroundColor: `${secondaryThemeColor}22`, color: secondaryTextColor, boxShadow: `0 2px 8px ${secondaryThemeColor}18` }
                : { backgroundColor: isDarkMode ? 'rgba(107, 114, 128, 0.2)' : 'rgba(156, 163, 175, 0.18)', color: isDarkMode ? '#9ca3af' : '#6b7280', boxShadow: 'none' }}
              onMouseEnter={(e) => {
                if (!hasEndRangeSubtitle) return;
                e.currentTarget.style.backgroundColor = secondaryThemeColor;
                e.currentTarget.style.color = '#ffffff';
                e.currentTarget.style.boxShadow = `0 6px 16px ${secondaryThemeColor}38`;
                e.currentTarget.style.transform = 'scale(1.1)';
              }}
              onMouseLeave={(e) => {
                if (!hasEndRangeSubtitle) return;
                e.currentTarget.style.backgroundColor = `${secondaryThemeColor}22`;
                e.currentTarget.style.color = secondaryTextColor;
                e.currentTarget.style.boxShadow = `0 2px 8px ${secondaryThemeColor}18`;
                e.currentTarget.style.transform = 'scale(1)';
              }}
              title={t('export.useSubtitleEnd')}
            >
              <ArrowRight size={14} />
              {hasEndRangeSubtitle && (
                <div className="absolute bottom-full left-1/2 -translate-x-1/2 mb-2 hidden group-hover:block z-50 px-2 py-1 text-[0.6875rem] font-medium rounded-md whitespace-nowrap" style={rangeTooltipStyle}>
                  {t('export.useSubtitleEnd')}
                </div>
              )}
            </button>
            <button
              type="button"
              onClick={() => onExportRangeChange({ end: defaultExportEnd })}
              className="rounded-full p-1.5 transition-all duration-200 hover:scale-105 hover:text-white relative group"
              style={{ backgroundColor: `${secondaryThemeColor}14`, color: secondaryTextColor, boxShadow: `0 0 0 0 transparent` }}
              onMouseEnter={(e) => {
                e.currentTarget.style.backgroundColor = secondaryThemeColor;
                 e.currentTarget.style.color = '#ffffff';
                 e.currentTarget.style.boxShadow = `0 8px 18px ${secondaryThemeColor}33`;
               }}
               onMouseLeave={(e) => {
                 e.currentTarget.style.backgroundColor = `${secondaryThemeColor}14`;
                 e.currentTarget.style.color = secondaryTextColor;
                 e.currentTarget.style.boxShadow = '0 0 0 0 transparent';
              }}
              title={t('export.useLatest')}
            >
              <SkipForward size={14} />
              <div className="absolute bottom-full left-1/2 -translate-x-1/2 mb-2 hidden group-hover:block z-50 px-2 py-1 text-[0.6875rem] font-medium rounded-md whitespace-nowrap" style={rangeTooltipStyle}>
                {t('export.useLatest')}
              </div>
            </button>
           </div>
        </div>
        )}

        {compactMobile && (
          <div className="order-1 flex flex-col items-start gap-1 min-w-0">
            <div className="flex items-center gap-1">
              <button
                onClick={onReset}
                className={`p-1 rounded-full shrink-0 transition-colors ${isDarkMode ? 'text-gray-300 hover:text-white hover:bg-gray-800' : 'text-gray-500 hover:text-gray-900 hover:bg-gray-100'}`}
                title={t('player.restart')}
              >
                <RotateCcw size={14} />
              </button>
              <button
                onClick={onPlayPause}
                className="w-8 h-8 min-w-8 min-h-8 aspect-square shrink-0 flex items-center justify-center rounded-full text-white"
                style={{ backgroundColor: themeColor, boxShadow: `0 6px 12px ${themeColor}33` }}
                title={isPlaying ? t('player.pause') : t('player.play')}
                onMouseEnter={(e) => {
                  e.currentTarget.style.backgroundColor = secondaryThemeColor;
                  e.currentTarget.style.boxShadow = `0 6px 12px ${secondaryThemeColor}33`;
                }}
                onMouseLeave={(e) => {
                  e.currentTarget.style.backgroundColor = themeColor;
                  e.currentTarget.style.boxShadow = `0 6px 12px ${themeColor}33`;
                }}
              >
                {isPlaying ? <Pause size={16} fill="currentColor" /> : <Play size={16} fill="currentColor" className="ml-0.5" />}
              </button>
              <button
                className={`p-1 rounded-full shrink-0 transition-colors ${isDarkMode ? 'text-gray-300 hover:text-white hover:bg-gray-800' : 'text-gray-500 hover:text-gray-900 hover:bg-gray-100'}`}
                title={t('player.stop')}
                onClick={() => {
                  if (isPlaying) onPlayPause();
                  onReset();
                }}
              >
                <SquareSquare size={14} />
              </button>
            </div>
            <div className="flex items-center gap-1 min-w-0">
              <span className="text-[0.625rem] font-mono" style={{ color: uiTheme.text }}>{formatTime(liveCurrentTime)}</span>
              <span className="text-[0.5rem] font-mono" style={{ color: uiTheme.textMuted }}>/ {formatTime(duration)}</span>
            </div>
          </div>
        )}

        <div className={`flex items-center min-w-0 ${textClass} ${compactMobile ? 'order-2 ml-auto justify-end gap-1 flex-nowrap overflow-x-auto overflow-y-hidden whitespace-nowrap pb-0.5 [&>*]:shrink-0' : 'gap-3 flex-1 justify-end'}`}>
          <button 
            onClick={() => onLoopChange(!loop)}
            className={`p-1 rounded transition-colors ${loop ? '' : (isDarkMode ? 'hover:text-white hover:bg-gray-800' : 'hover:text-gray-900 hover:bg-gray-100')}`}
            style={loop ? { color: secondaryTextColor, backgroundColor: `${secondaryThemeColor}18` } : undefined}
            title={t('player.loop')}
          >
            <Repeat size={14} />
          </button>

          {compactMobile ? (
            <div className="flex items-center gap-1 p-1 rounded-md shrink-0" style={{ backgroundColor: `${secondaryThemeColor}12`, border: `1px solid ${secondaryThemeColor}22` }}>
              <Settings2 size={11} />
              <select
                value={playbackRate}
                onChange={(e) => onRateChange(Number(e.target.value))}
                className="text-[0.625rem] bg-transparent outline-none"
                style={{ color: uiTheme.text }}
              >
                {rates.map((rate) => (
                  <option key={rate} value={rate}>{rate.toFixed(1)}x</option>
                ))}
              </select>
            </div>
          ) : (
            <div className="relative flex items-center" ref={speedMenuRef}>
              <button
                onClick={() => setShowSpeedMenu(!showSpeedMenu)}
                className={`flex items-center gap-1 p-1 text-[0.6875rem] font-mono font-bold rounded transition-colors ${isDarkMode ? 'hover:text-white hover:bg-gray-800' : 'hover:text-gray-900 hover:bg-gray-100'} ${showSpeedMenu ? (isDarkMode ? 'bg-gray-800 text-white' : 'bg-gray-100 text-gray-900') : ''}`}
              >
                <Settings2 size={12} />
                {playbackRate.toFixed(1)}x
              </button>
              {showSpeedMenu && (
                <div className="absolute bottom-full right-0 mb-2 flex flex-col border rounded shadow-xl overflow-hidden z-50" style={{ backgroundColor: uiTheme.panelBgElevated, borderColor: uiTheme.border }}>
                  {rates.map(r => (
                    <button
                      key={r}
                      onClick={() => {
                        onRateChange(r);
                        setShowSpeedMenu(false);
                      }}
                      className={`px-4 py-2 text-xs font-mono text-left transition-colors ${playbackRate === r ? '' : (isDarkMode ? 'text-gray-300 hover:bg-gray-700' : 'text-gray-600 hover:bg-gray-100')}`}
                      style={playbackRate === r ? { color: themeColor, backgroundColor: `${secondaryThemeColor}18` } : undefined}
                    >
                      {r.toFixed(1)}x
                    </button>
                  ))}
                </div>
              )}
            </div>
          )}

          {!compactMobile && (
          <div className="flex items-center gap-1.5 p-1 rounded-full" style={{ backgroundColor: `${secondaryThemeColor}12`, border: `1px solid ${secondaryThemeColor}22`, boxShadow: `0 2px 10px ${secondaryThemeColor}14` }}>
            <ZoomOut size={14} className="opacity-50 cursor-pointer hover:opacity-100" onClick={() => setWaveformZoom(zoomLevel * 0.8)} />
            <input
              ref={zoomRangeRef}
              type="range" min={minZoom} max="1000" step="any"
              defaultValue={zoomLevel}
              onChange={e => setWaveformZoom(Number(e.target.value))}
              className="w-16 h-1" style={{ accentColor: secondaryThemeColor }}
            />
            <ZoomIn size={14} className="opacity-50 cursor-pointer hover:opacity-100" onClick={() => setWaveformZoom(zoomLevel * 1.2)} />
          </div>
          )}

          {compactMobile && (
            <div className="flex items-center gap-1 p-1 rounded-md shrink-0" style={{ backgroundColor: `${secondaryThemeColor}12`, border: `1px solid ${secondaryThemeColor}22` }}>
              <ZoomOut size={11} className="opacity-60 cursor-pointer hover:opacity-100 shrink-0" onClick={() => setWaveformZoom(zoomLevel * 0.8)} />
              <div className="text-[0.5625rem] font-mono leading-none min-w-[28px] text-center" style={{ color: uiTheme.textMuted }}>
                {Math.round((zoomLevel / 50) * 10) / 10}x
              </div>
              <ZoomIn size={11} className="opacity-60 cursor-pointer hover:opacity-100 shrink-0" onClick={() => setWaveformZoom(zoomLevel * 1.2)} />
            </div>
          )}

          <div className={`${compactMobile ? 'flex items-center gap-1 p-1 rounded-md shrink-0' : 'flex items-center gap-2'}`} style={compactMobile ? { backgroundColor: `${secondaryThemeColor}12`, border: `1px solid ${secondaryThemeColor}22` } : undefined}>
            <Volume1 size={compactMobile ? 12 : 16} />
            {compactMobile ? (
              <>
                <button
                  type="button"
                  className="text-[0.5625rem] leading-none shrink-0"
                  onClick={() => onAudioVolumeChange(Math.max(0, Number((audioVolume - 0.1).toFixed(2))))}
                  style={{ color: secondaryTextColor }}
                >
                  -
                </button>
                <div className="text-[0.5625rem] font-mono leading-none min-w-[26px] text-center" style={{ color: uiTheme.textMuted }}>
                  {Math.round(audioVolume * 100)}%
                </div>
                <button
                  type="button"
                  className="text-[0.5625rem] leading-none shrink-0"
                  onClick={() => onAudioVolumeChange(Math.min(1, Number((audioVolume + 0.1).toFixed(2))))}
                  style={{ color: secondaryTextColor }}
                >
                  +
                </button>
              </>
            ) : (
              <input
                type="range"
                min="0" max="1" step="0.01"
                value={audioVolume}
                onChange={e => onAudioVolumeChange(parseFloat(e.target.value))}
                className="w-16 h-1"
                style={{ accentColor: secondaryThemeColor }}
              />
            )}
          </div>
        </div>
      </div>

    </div>
  );
});
