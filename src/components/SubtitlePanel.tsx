import type { ToastType } from './ui/Toast';
import { Dialog } from './ui/Dialog';
import { hasOpenDialog } from '../utils/dialogStack';
import { TimeInput } from './ui/TimeInput';
import { parseTimeInput } from '../utils/timeInput';
import { FileText, Clock, MousePointer2, Check, Trash2, Search, ChevronUp, ChevronDown, X, List, CheckSquare, Square, Eye, EyeOff, Eraser, LocateFixed, Copy, ClipboardCopy, Pencil, UserRoundCheck, UserRoundPen, Images, Timer } from 'lucide-react';
import { memo, useState, useEffect, useLayoutEffect, useMemo, useRef, useCallback } from 'react';
import { createPortal } from 'react-dom';
import type { SubtitleItem } from '../hooks/useAssSubtitle';
import { translate, type Language } from '../i18n';
import { createThemeTokens, getSecondaryTextColor, rgba } from '../theme';
import { withCjkFontFallback } from '../fontPresets';
import type { SharedChatSpeaker } from './chat/SharedChatBubbles';
import { Tooltip } from './ui/Tooltip';
import { SpeakerPicker } from './SpeakerPicker';
import { captureTextInsertion, insertTextUndoably } from '../utils/undoableTextInput';

interface SubtitlePanelProps {
  subtitles: SubtitleItem[];
  speakers: Record<string, SharedChatSpeaker>;
  currentTime?: number;
  activeSubtitleId?: string;
  activePlayingSubtitleIds?: ReadonlySet<string>;
  isDarkMode: boolean;
  language: Language;
  themeColor: string;
  secondaryThemeColor: string;
  onSeek: (time: number) => void;
  onUpdateSubtitle: (id: string, updates: Partial<SubtitleItem>) => void;
  onDuplicateSubtitle: (id: string) => void | Promise<void>;
  onDeleteSubtitle: (id: string) => void | Promise<void>;
  onBulkDeleteSubtitles: (ids: string[]) => void | Promise<void>;
  onBulkUpdateSpeaker: (ids: string[], speakerId: string) => void | Promise<void>;
  onBulkUpdateVisibility: (ids: string[], visible: boolean) => void | Promise<void>;
  onCreateBubbleSnapshot?: (ids: string[]) => void | Promise<void>;
  editingSub?: { id: string, start: number, end: number, text: string } | null;
  setEditingSub?: (sub: { id: string, start: number, end: number, text: string } | null) => void;
  compactMode: boolean;
  onCompactModeChange: (next: boolean) => void;
  projectPath?: string | null;
  projectAssetsCacheEnabled?: boolean;
  showToast?: (message: string, type?: ToastType) => void;
}

type RgbColor = { r: number; g: number; b: number };

const parseColorToRgba = (value: string): (RgbColor & { a: number }) | null => {
  const trimmed = value.trim();
  if (/^#[0-9a-f]{3}$/i.test(trimmed)) {
    const r = Number.parseInt(trimmed[1] + trimmed[1], 16);
    const g = Number.parseInt(trimmed[2] + trimmed[2], 16);
    const b = Number.parseInt(trimmed[3] + trimmed[3], 16);
    return { r, g, b, a: 1 };
  }
  if (/^#[0-9a-f]{6}$/i.test(trimmed)) {
    const r = Number.parseInt(trimmed.slice(1, 3), 16);
    const g = Number.parseInt(trimmed.slice(3, 5), 16);
    const b = Number.parseInt(trimmed.slice(5, 7), 16);
    return { r, g, b, a: 1 };
  }
  if (/^#[0-9a-f]{8}$/i.test(trimmed)) {
    const r = Number.parseInt(trimmed.slice(1, 3), 16);
    const g = Number.parseInt(trimmed.slice(3, 5), 16);
    const b = Number.parseInt(trimmed.slice(5, 7), 16);
    const a = Number.parseInt(trimmed.slice(7, 9), 16) / 255;
    return { r, g, b, a };
  }
  const match = trimmed.match(/^rgba?\(\s*([\d.]+)\s*,\s*([\d.]+)\s*,\s*([\d.]+)(?:\s*,\s*([\d.]+))?\s*\)$/i);
  if (match) {
    return {
      r: Math.min(255, Math.max(0, Number(match[1]))),
      g: Math.min(255, Math.max(0, Number(match[2]))),
      b: Math.min(255, Math.max(0, Number(match[3]))),
      a: match[4] !== undefined ? Math.min(1, Math.max(0, Number(match[4]))) : 1,
    };
  }
  return null;
};

const getRelativeLuminance = ({ r, g, b }: RgbColor) => {
  const toLinear = (c: number) => {
    const s = c / 255;
    return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * toLinear(r) + 0.7152 * toLinear(g) + 0.0722 * toLinear(b);
};

const getContrastRatio = (a: RgbColor, b: RgbColor) => {
  const l1 = getRelativeLuminance(a);
  const l2 = getRelativeLuminance(b);
  return (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05);
};

const blendRgb = (fg: RgbColor, alpha: number, bg: RgbColor): RgbColor => ({
  r: Math.round(fg.r * alpha + bg.r * (1 - alpha)),
  g: Math.round(fg.g * alpha + bg.g * (1 - alpha)),
  b: Math.round(fg.b * alpha + bg.b * (1 - alpha)),
});

const colorWithOpacity = (value: string, opacity: number) => {
  const clamped = Math.min(1, Math.max(0, opacity));
  if (/^#[0-9a-f]{3,6}$/i.test(value)) {
    return rgba(value, clamped);
  }
  const parsed = parseColorToRgba(value);
  if (parsed) {
    return `rgba(${parsed.r}, ${parsed.g}, ${parsed.b}, ${Number((parsed.a * clamped).toFixed(3))})`;
  }
  return value;
};

const getSpeakerIndicatorStyle = (speaker: SharedChatSpeaker | undefined, isDarkMode: boolean) => {
  const style = speaker?.style || {};
  const rawBgColor = style.bgColor || (speaker?.type === 'annotation' ? '#111827' : '#2563eb');
  const rawTextColor = style.textColor || '#ffffff';
  const borderColor = style.borderColor || '#ffffff';
  const borderOpacity = speaker?.type === 'annotation' ? 0.38 : 0.48;
  const shadowSize = Math.max(0, Number(style.shadowSize ?? 1));

  const surfaceRgb: RgbColor = isDarkMode ? { r: 22, g: 27, b: 34 } : { r: 248, g: 250, b: 252 };
  const bgParsed = parseColorToRgba(rawBgColor);
  const textParsed = parseColorToRgba(rawTextColor);

  let resolvedBg = colorWithOpacity(rawBgColor, 0.45);
  if (bgParsed && textParsed) {
    const effectiveBgAlpha = Math.max(0.45, Math.min(0.95, bgParsed.a));
    const candidates = [0.45, 0.64, 0.8, 0.92, effectiveBgAlpha];
    let chosenAlpha: number | null = null;
    for (const alpha of candidates) {
      const perceived = blendRgb(bgParsed, alpha, surfaceRgb);
      if (getContrastRatio(textParsed, perceived) >= 4.5) {
        chosenAlpha = alpha;
        break;
      }
    }
    if (chosenAlpha !== null) {
      resolvedBg = `rgba(${bgParsed.r}, ${bgParsed.g}, ${bgParsed.b}, ${Number(chosenAlpha.toFixed(2))})`;
    } else {
      // Dark text on translucent/dark surface or light text on translucent/light surface:
      // mix a contrasting neutral backing while keeping the speaker's hue recognizable.
      const textLum = getRelativeLuminance(textParsed);
      const backingRgb: RgbColor = textLum < 0.45
        ? { r: 241, g: 245, b: 249 }
        : { r: 15, g: 23, b: 42 };
      const tintWeight = Math.min(0.45, Math.max(0.18, bgParsed.a * 0.45));
      const adapted = blendRgb(bgParsed, tintWeight, backingRgb);
      resolvedBg = `rgba(${adapted.r}, ${adapted.g}, ${adapted.b}, ${isDarkMode ? 0.9 : 0.88})`;
    }
  }

  return {
    backgroundColor: resolvedBg,
    color: rawTextColor,
    border: `1px solid ${colorWithOpacity(borderColor, borderOpacity)}`,
    borderRadius: `${Math.max(3, Number(style.borderRadius ?? 28))}px`,
    boxShadow: style.bubbleShadow === false || shadowSize <= 0
      ? 'none'
      : `0 ${Math.round(shadowSize * 0.35)}px ${shadowSize}px rgba(15, 23, 42, 0.24)`,
    fontFamily: withCjkFontFallback(style.fontFamily || 'system-ui'),
    fontWeight: style.fontWeight || 'normal',
  };
};

export const SubtitlePanel = memo(function SubtitlePanel({ subtitles, speakers, currentTime, activeSubtitleId, activePlayingSubtitleIds, isDarkMode, language, themeColor, secondaryThemeColor, onSeek, onUpdateSubtitle, onDuplicateSubtitle, onDeleteSubtitle, onBulkDeleteSubtitles, onBulkUpdateSpeaker, onBulkUpdateVisibility, onCreateBubbleSnapshot, editingSub, setEditingSub, compactMode, onCompactModeChange, projectPath = null, projectAssetsCacheEnabled = false, showToast }: SubtitlePanelProps) {
  const t = (key: string, vars?: Record<string, string | number>) => translate(language, key, vars);
  const uiTheme = createThemeTokens(themeColor, isDarkMode);
  const secondaryTextColor = getSecondaryTextColor(secondaryThemeColor, isDarkMode);
  const playbackColor = `color-mix(in srgb, ${secondaryThemeColor} 65%, ${uiTheme.text})`;
  const playbackMarker = `inset 3px 0 0 ${playbackColor}`;
  const [inlineEditingId, setInlineEditingId] = useState<string | null>(null);
  const [focusedSubtitleId, setFocusedSubtitleId] = useState<string | null>(null);
  const [editForm, setEditForm] = useState<{ start: string; end: string; text: string; speakerId: string; visible: boolean; clearBubblesBefore: boolean }>({ start: '', end: '', text: '', speakerId: '', visible: true, clearBubblesBefore: false });
  const [searchQuery, setSearchQuery] = useState('');
  const [searchIndex, setSearchIndex] = useState(0);
  const [searchOpen, setSearchOpen] = useState(false);
  const [multiSelectMode, setMultiSelectMode] = useState(false);
  const [selectionExiting, setSelectionExiting] = useState(false);
  const selectionBarRef = useRef<HTMLDivElement>(null);
  const showSelectionControls = multiSelectMode || selectionExiting;
  const [selectedSubtitleIds, setSelectedSubtitleIds] = useState<string[]>([]);
  const [lastSelectedSubtitleId, setLastSelectedSubtitleId] = useState<string | null>(null);
  const [autoFollow, setAutoFollow] = useState(true);
  const scrollContainerRef = useRef<HTMLDivElement>(null);
  const compactListRef = useRef<HTMLDivElement>(null);
  const projectPathRef = useRef(projectPath);
  useLayoutEffect(() => {
    projectPathRef.current = projectPath;
  }, [projectPath]);
  const [compactVisibleStart, setCompactVisibleStart] = useState(0);
  const compactScrollRafRef = useRef(0);
  const [compactViewportHeight, setCompactViewportHeight] = useState(0);
  const COMPACT_ROW_HEIGHT = 34;
  const searchMatches = useMemo(() => {
    const normalized = searchQuery.trim().toLowerCase();
    if (!normalized) return subtitles;
    return subtitles.filter((sub) => sub.text.toLowerCase().includes(normalized));
  }, [subtitles, searchQuery]);
  const currentSearchMatchId = searchQuery.trim() && searchMatches.length > 0 ? searchMatches[searchIndex % searchMatches.length]?.id : undefined;
  const allSpeakerOptions = useMemo(() => Object.entries(speakers), [speakers]);
  const bulkSpeakerOptions = useMemo(() => allSpeakerOptions, [allSpeakerOptions]);
  const subtitleSpeakerOptions = useMemo(() => {
    const presentSpeakerIds = new Set(subtitles.map((sub) => sub.speakerId));
    return allSpeakerOptions.filter(([speakerId]) => presentSpeakerIds.has(speakerId));
  }, [allSpeakerOptions, subtitles]);
  const bulkSpeakerIds = useMemo(() => bulkSpeakerOptions.map(([speakerId]) => speakerId), [bulkSpeakerOptions]);
  const subtitleSpeakerIds = useMemo(() => subtitleSpeakerOptions.map(([speakerId]) => speakerId), [subtitleSpeakerOptions]);
  const [selectionSpeakerId, setSelectionSpeakerId] = useState('');
  const [bulkSpeakerId, setBulkSpeakerId] = useState('');
  const [showSelectionSpeakerPicker, setShowSelectionSpeakerPicker] = useState(false);
  const [showBulkSpeakerPicker, setShowBulkSpeakerPicker] = useState(false);
  const [bulkSpeakerModalIds, setBulkSpeakerModalIds] = useState<string[] | null>(null);
  const [pendingBulkAction, setPendingBulkAction] = useState<
    | null
    | { type: 'delete'; ids: string[] }
    | { type: 'speaker'; speakerId: string; ids: string[] }
    | { type: 'visibility'; visible: boolean; ids: string[] }
  >(null);
  const [contextMenu, setContextMenu] = useState<{
    subtitle: SubtitleItem;
    x: number;
    y: number;
    selectedIds: string[];
    openedAt: number;
    closing?: boolean;
  } | null>(null);
  const [editModalSubtitleId, setEditModalSubtitleId] = useState<string | null>(null);
  const [speakerModalSubtitleId, setSpeakerModalSubtitleId] = useState<string | null>(null);
  const [modalEditForm, setModalEditForm] = useState<{ start: string; end: string; text: string; visible: boolean; clearBubblesBefore: boolean }>({ start: '', end: '', text: '', visible: true, clearBubblesBefore: false });
  const [modalSpeakerId, setModalSpeakerId] = useState('');
  const editTextareaRef = useRef<HTMLTextAreaElement | null>(null);
  const modalEditTextareaRef = useRef<HTMLTextAreaElement | null>(null);
  const subtitleIndexMap = useMemo(
    () => new Map(subtitles.map((subtitle, index) => [subtitle.id, index + 1])),
    [subtitles]
  );
  const validSelectedSubtitleIds = useMemo(() => {
    return selectedSubtitleIds.filter((id) => subtitleIndexMap.has(id));
  }, [selectedSubtitleIds, subtitleIndexMap]);
  const selectedSubtitleIdSet = useMemo(() => new Set(validSelectedSubtitleIds), [validSelectedSubtitleIds]);
  const pendingSelectedSubtitleIds = useMemo(
    () => pendingBulkAction?.ids.filter((id) => subtitles.some((sub) => sub.id === id)) ?? [],
    [pendingBulkAction, subtitles]
  );
  const pendingSelectedSubtitles = useMemo(
    () => subtitles.filter((sub) => pendingSelectedSubtitleIds.includes(sub.id)),
    [pendingSelectedSubtitleIds, subtitles]
  );
  const pendingSpeakerName = pendingBulkAction?.type === 'speaker'
    ? (speakers[pendingBulkAction.speakerId]?.name || pendingBulkAction.speakerId)
    : '';
  const editModalSubtitle = useMemo(() => subtitles.find((sub) => sub.id === editModalSubtitleId) ?? null, [editModalSubtitleId, subtitles]);
  const speakerModalSubtitle = useMemo(() => subtitles.find((sub) => sub.id === speakerModalSubtitleId) ?? null, [speakerModalSubtitleId, subtitles]);
  const handleSelectAll = useCallback(() => {
    setSelectedSubtitleIds(subtitles.map((sub) => sub.id));
    setLastSelectedSubtitleId(subtitles[subtitles.length - 1]?.id ?? null);
  }, [subtitles]);
  const effectiveBulkSpeakerId = bulkSpeakerId && bulkSpeakerIds.includes(bulkSpeakerId)
    ? bulkSpeakerId
    : (bulkSpeakerIds[0] ?? '');
  const effectiveSelectionSpeakerId = selectionSpeakerId && subtitleSpeakerIds.includes(selectionSpeakerId)
    ? selectionSpeakerId
    : (subtitleSpeakerIds[0] ?? '');
  const resetMultiSelectState = useCallback(() => {
    setSelectedSubtitleIds([]);
    setLastSelectedSubtitleId(null);
    setPendingBulkAction(null);
    setBulkSpeakerModalIds(null);
    setShowSelectionSpeakerPicker(false);
    setShowBulkSpeakerPicker(false);
  }, []);
  useLayoutEffect(() => {
    if (!selectionExiting) return;
    const transitions = selectionBarRef.current?.getAnimations() ?? [];
    if (multiSelectMode || !transitions.length) {
      setSelectionExiting(false);
      return;
    }
    let active = true;
    void Promise.allSettled(transitions.map(animation => animation.finished)).then(() => {
      if (active) setSelectionExiting(false);
    });
    return () => { active = false; };
  }, [multiSelectMode, selectionExiting]);

  // Animate only the mounted checks at mode entry, not rows added by virtual scrolling.
  useLayoutEffect(() => {
    if (!multiSelectMode || window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    const checks = scrollContainerRef.current?.querySelectorAll<HTMLElement>('.subtitle-selection-check');
    checks?.forEach(check => {
      if (check.checkVisibility?.({ contentVisibilityAuto: true }) === false) return;
      check.animate([{ opacity: 0, marginInlineStart: 'calc(-14px - 0.5rem)' }, { opacity: 1, marginInlineStart: '0px' }], {
        duration: 400, easing: 'cubic-bezier(0.22, 1, 0.36, 1)',
      });
    });
  }, [multiSelectMode]);

  const toggleMultiSelectMode = () => {
    if (multiSelectMode) {
      setSelectionExiting(!window.matchMedia('(prefers-reduced-motion: reduce)').matches);
      resetMultiSelectState();
    }
    setMultiSelectMode(!multiSelectMode);
  };
  const allSelected = subtitles.length > 0 && validSelectedSubtitleIds.length === subtitles.length;

  useEffect(() => {
    if (!multiSelectMode) return;
    const handleMultiSelectShortcut = (event: KeyboardEvent) => {
      if (hasOpenDialog()) return;
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'a') {
        const target = event.target as HTMLElement | null;
        const tagName = target?.tagName;
        if (tagName === 'INPUT' || tagName === 'TEXTAREA' || tagName === 'SELECT' || target?.isContentEditable) {
          return;
        }
        event.preventDefault();
        handleSelectAll();
      }
    };
    window.addEventListener('keydown', handleMultiSelectShortcut);
    return () => window.removeEventListener('keydown', handleMultiSelectShortcut);
  }, [handleSelectAll, multiSelectMode]);

  const closeContextMenu = useCallback(() => {
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
      setContextMenu(null);
      return;
    }
    setContextMenu(menu => menu && !menu.closing ? { ...menu, closing: true } : menu);
  }, []);

  useEffect(() => {
    if (!contextMenu || contextMenu.closing) return;
    const handleEscape = (event: KeyboardEvent) => {
      if (event.key === 'Escape') closeContextMenu();
    };
    window.addEventListener('click', closeContextMenu);
    window.addEventListener('contextmenu', closeContextMenu);
    window.addEventListener('keydown', handleEscape);
    return () => {
      window.removeEventListener('click', closeContextMenu);
      window.removeEventListener('contextmenu', closeContextMenu);
      window.removeEventListener('keydown', handleEscape);
    };
  }, [contextMenu, closeContextMenu]);

  const scrollToSubtitle = useCallback((subtitleId: string) => {
    const subtitleIndex = subtitles.findIndex((sub) => sub.id === subtitleId);
    if (compactMode) {
      const container = compactListRef.current;
      if (container && subtitleIndex >= 0) {
        const targetScrollTop = subtitleIndex * COMPACT_ROW_HEIGHT - (container.clientHeight / 2) + (COMPACT_ROW_HEIGHT / 2);
        container.scrollTo({ top: Math.max(0, targetScrollTop), behavior: 'smooth' });
      }
      return;
    }

    const el = document.getElementById(`sub-${subtitleId}`);
    const container = scrollContainerRef.current;
    if (el && container) {
      const containerRect = container.getBoundingClientRect();
      const elRect = el.getBoundingClientRect();
      const relativeTop = elRect.top - containerRect.top;
      const targetScrollTop = container.scrollTop + relativeTop - (containerRect.height / 2) + (elRect.height / 2);
      container.scrollTo({ top: targetScrollTop, behavior: 'smooth' });
    }
  }, [compactMode, subtitles]);
  
  // Find current or most recently active subtitle (prefer precomputed prop to avoid 60fps re-renders)
  const activeSubId = useMemo(() => {
    if (activeSubtitleId !== undefined || currentTime === undefined) {
      return activeSubtitleId;
    }
    for (let i = subtitles.length - 1; i >= 0; i--) {
      if (currentTime >= subtitles[i].start) {
        return subtitles[i].id;
      }
    }
    return undefined;
  }, [activeSubtitleId, currentTime, subtitles]);

  const prevCompactModeRef = useRef(compactMode);
  useEffect(() => {
    const compactModeChanged = prevCompactModeRef.current !== compactMode;
    prevCompactModeRef.current = compactMode;
    if (!autoFollow || !activeSubId || inlineEditingId) {
      return;
    }
    if (compactModeChanged) {
      const rafId = window.requestAnimationFrame(() => {
        scrollToSubtitle(activeSubId);
      });
      return () => window.cancelAnimationFrame(rafId);
    }
    scrollToSubtitle(activeSubId);
  }, [autoFollow, compactMode, activeSubId, inlineEditingId, scrollToSubtitle]);

  const pauseAutoFollowOnUserScroll = useCallback(() => {
    setAutoFollow((prev) => (prev ? false : prev));
  }, []);

  useEffect(() => {
    if (!compactMode || !compactListRef.current) {
      return;
    }

    const el = compactListRef.current;
    const updateHeight = () => {
      const nextHeight = el.clientHeight;
      setCompactViewportHeight((previous) => previous === nextHeight ? previous : nextHeight);
    };

    updateHeight();
    if (typeof ResizeObserver === 'undefined') {
      return;
    }

    const observer = new ResizeObserver(updateHeight);
    observer.observe(el);
    return () => observer.disconnect();
  }, [compactMode]);

  useEffect(() => () => {
    if (compactScrollRafRef.current) window.cancelAnimationFrame(compactScrollRafRef.current);
  }, []);

  const handleCompactScroll = useCallback((event: React.UIEvent<HTMLDivElement>) => {
    const target = event.currentTarget;
    if (compactScrollRafRef.current) return;
    compactScrollRafRef.current = window.requestAnimationFrame(() => {
      compactScrollRafRef.current = 0;
      const nextStart = Math.max(0, Math.floor(target.scrollTop / COMPACT_ROW_HEIGHT) - 8);
      setCompactVisibleStart((prev) => (prev === nextStart ? prev : nextStart));
    });
  }, []);

  const compactVisibleCount = Math.ceil((compactViewportHeight || 360) / COMPACT_ROW_HEIGHT) + 16;
  const compactVisibleEnd = Math.min(subtitles.length, compactVisibleStart + compactVisibleCount);
  const compactVisibleRows = subtitles.slice(compactVisibleStart, compactVisibleEnd);
  const compactTotalHeight = subtitles.length * COMPACT_ROW_HEIGHT;

  const jumpToSearchMatch = (direction: 1 | -1) => {
    if (searchMatches.length === 0) return;
    const nextIndex = direction === 1
      ? (searchIndex + 1) % searchMatches.length
      : (searchIndex - 1 + searchMatches.length) % searchMatches.length;
    setSearchIndex(nextIndex);
    const match = searchMatches[nextIndex];
    if (match) {
      scrollToSubtitle(match.id);
      onSeek(match.start);
    }
  };

  const hoverClass = isDarkMode ? "hover:bg-gray-800" : "hover:bg-gray-100";

  const selectionDrag = useRef<{ start: number; end: number; initial: ReadonlySet<string>; moved: boolean } | null>(null);
  const suppressDragClick = useRef(false);
  const beginSelectionDrag = (event: React.PointerEvent<HTMLDivElement>) => {
    selectionDrag.current = null;
    suppressDragClick.current = false;
    if (event.pointerType !== 'mouse' || event.button !== 0 || event.shiftKey) return;
    const target = event.target as Element;
    if (target.closest('button:not([data-selection-toggle]), input, textarea, select, [contenteditable=true]')) return;
    const row = target.closest<HTMLElement>('[data-subtitle-index]');
    if (!row) return;
    const start = Number(row.dataset.subtitleIndex);
    selectionDrag.current = { start, end: start, initial: selectedSubtitleIdSet, moved: false };
  };

  const extendSelectionDrag = (event: React.PointerEvent<HTMLDivElement>) => {
    const drag = selectionDrag.current;
    if (!drag || event.buttons !== 1) return;
    const row = (event.target as Element).closest<HTMLElement>('[data-subtitle-index]');
    if (!row) return;
    const end = Number(row.dataset.subtitleIndex);
    if (end === drag.end) return;
    drag.end = end;
    drag.moved = true;
    const next = new Set(drag.initial);
    const remove = drag.initial.has(subtitles[drag.start].id);
    for (let i = Math.min(drag.start, end); i <= Math.max(drag.start, end); i++) {
      if (remove) next.delete(subtitles[i].id);
      else next.add(subtitles[i].id);
    }
    setSelectedSubtitleIds(Array.from(next));
    setLastSelectedSubtitleId(subtitles[end].id);
  };

  const finishSelectionDrag = () => {
    // Expanding the toolbar mid-drag would move the rows under the pointer.
    if (selectionDrag.current?.moved) {
      suppressDragClick.current = true;
      setMultiSelectMode(true);
    }
    selectionDrag.current = null;
  };

  const toggleSelectedSubtitle = (subtitleId: string, extendRange = false) => {
    setSelectedSubtitleIds((prev) => {
      if (extendRange && lastSelectedSubtitleId) {
        const currentIndex = subtitles.findIndex((sub) => sub.id === subtitleId);
        const anchorIndex = subtitles.findIndex((sub) => sub.id === lastSelectedSubtitleId);
        if (currentIndex >= 0 && anchorIndex >= 0) {
          const start = Math.min(currentIndex, anchorIndex);
          const end = Math.max(currentIndex, anchorIndex);
          const rangeIds = subtitles.slice(start, end + 1).map((sub) => sub.id);
          return Array.from(new Set([...prev, ...rangeIds]));
        }
      }

      return prev.includes(subtitleId) ? prev.filter((id) => id !== subtitleId) : [...prev, subtitleId];
    });
    setLastSelectedSubtitleId(subtitleId);
  };

  const handleSelectSpeaker = () => {
    if (!effectiveSelectionSpeakerId) return;
    const matchingIds = subtitles.filter((sub) => sub.speakerId === effectiveSelectionSpeakerId).map((sub) => sub.id);
    setSelectedSubtitleIds(matchingIds);
    setLastSelectedSubtitleId(matchingIds[matchingIds.length - 1] ?? null);
    setShowSelectionSpeakerPicker(false);
  };

  const handleClearSelection = () => {
    setSelectedSubtitleIds([]);
    setLastSelectedSubtitleId(null);
  };

  const handleApplyBulkSpeaker = () => {
    if (validSelectedSubtitleIds.length === 0 || !effectiveBulkSpeakerId) return;
    void onBulkUpdateSpeaker(validSelectedSubtitleIds, effectiveBulkSpeakerId); resetMultiSelectState();
    setShowBulkSpeakerPicker(false);
  };

  const handleCreateBubbleSnapshot = (ids = validSelectedSubtitleIds) => {
    if (ids.length === 0) return;
    if (ids.length > 100) {
      showToast?.(t('subtitle.bubbleSnapshotLimit', { count: 100 }), 'warning');
      return;
    }
    void onCreateBubbleSnapshot?.(ids);
  };

  const confirmBulkAction = () => {
    if (!pendingBulkAction || pendingSelectedSubtitleIds.length === 0) return;
    if (pendingBulkAction.type === 'delete') {
      void onBulkDeleteSubtitles(pendingSelectedSubtitleIds);
    } else if (pendingBulkAction.type === 'speaker') {
      void onBulkUpdateSpeaker(pendingSelectedSubtitleIds, pendingBulkAction.speakerId);
    } else {
      void onBulkUpdateVisibility(pendingSelectedSubtitleIds, pendingBulkAction.visible);
    }
    resetMultiSelectState();
  };

  const cancelBulkAction = () => {
    setPendingBulkAction(null);
  };

  const formatTime = (seconds: number) => {
    if (!Number.isFinite(seconds) || seconds < 0) return '00:00.00';
    const m = Math.floor(seconds / 60);
    const s = Math.floor(seconds % 60);
    const cs = Math.floor((seconds % 1) * 100);
    return `${m.toString().padStart(2, '0')}:${s.toString().padStart(2, '0')}.${cs.toString().padStart(2, '0')}`;
  };

  const focusSubtitle = (sub: SubtitleItem) => {
    setFocusedSubtitleId(sub.id);
    setLastSelectedSubtitleId(sub.id);
    onSeek(sub.start);
  };

  const changeSubtitleSpeaker = (sub: SubtitleItem, speakerId: string) => {
    if (!speakerId || speakerId === sub.speakerId) {
      return;
    }
    setFocusedSubtitleId(sub.id);
    onUpdateSubtitle(sub.id, { speakerId });
  };

  const startInlineEdit = (sub: SubtitleItem, e: React.MouseEvent) => {
    e.stopPropagation();
    setFocusedSubtitleId(sub.id);
    setInlineEditingId(sub.id);
    setEditForm({ start: sub.start.toFixed(2), end: sub.end.toFixed(2), text: sub.text, speakerId: sub.speakerId, visible: sub.visible !== false, clearBubblesBefore: sub.clearBubblesBefore === true });
  };

  const toggleSubtitleVisibility = (sub: SubtitleItem, event: React.MouseEvent) => {
    event.preventDefault();
    event.stopPropagation();
    onUpdateSubtitle(sub.id, { visible: sub.visible === false });
  };

  const toggleClearBubblesBefore = (sub: SubtitleItem, event?: React.MouseEvent) => {
    event?.preventDefault();
    event?.stopPropagation();
    onUpdateSubtitle(sub.id, { clearBubblesBefore: sub.clearBubblesBefore !== true });
  };

  const handleSubtitleListClick = (sub: SubtitleItem, event: React.MouseEvent, isInlineEditing = false) => {
    if (isInlineEditing) return;
    const hasSelectionModifier = event.shiftKey || event.ctrlKey || event.metaKey;
    if (multiSelectMode || hasSelectionModifier) {
      if (!multiSelectMode) {
        setMultiSelectMode(true);
      }
      toggleSelectedSubtitle(sub.id, event.shiftKey);
      return;
    }
    focusSubtitle(sub);
  };

  const openSubtitleContextMenu = (sub: SubtitleItem, event: React.MouseEvent) => {
    event.preventDefault();
    event.stopPropagation();
    const selectedIds = selectedSubtitleIdSet.has(sub.id) ? validSelectedSubtitleIds : [];
    setContextMenu({ subtitle: sub, x: event.clientX, y: event.clientY, selectedIds, openedAt: event.timeStamp });
  };

  const openBulkSpeakerModal = (ids = validSelectedSubtitleIds) => {
    if (ids.length === 0 || bulkSpeakerOptions.length === 0) return;
    setShowBulkSpeakerPicker(false);
    setBulkSpeakerModalIds(ids);
  };

  const openEditModal = (sub: SubtitleItem) => {
    setFocusedSubtitleId(sub.id);
    setEditModalSubtitleId(sub.id);
    setModalEditForm({
      start: sub.start.toFixed(2),
      end: sub.end.toFixed(2),
      text: sub.text,
      visible: sub.visible !== false,
      clearBubblesBefore: sub.clearBubblesBefore === true,
    });
    if (setEditingSub) setEditingSub({ id: sub.id, start: sub.start, end: sub.end, text: sub.text });
  };

  const openSpeakerModal = (sub: SubtitleItem) => {
    setFocusedSubtitleId(sub.id);
    setSpeakerModalSubtitleId(sub.id);
    setModalSpeakerId(sub.speakerId);
  };

  const openDurationModal = (sub: SubtitleItem) => {
    if (setEditingSub) setEditingSub({ id: sub.id, start: sub.start, end: sub.end, text: sub.text });
  };

  const handleCopySubtitleText = async (sub: SubtitleItem) => {
    try {
      const text = sub.text || '';
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(text);
      } else {
        const textarea = document.createElement('textarea');
        textarea.value = text;
        textarea.style.position = 'fixed';
        textarea.style.opacity = '0';
        document.body.appendChild(textarea);
        textarea.select();
        const ok = document.execCommand('copy');
        textarea.remove();
        if (!ok) {
          throw new Error('execCommand copy failed');
        }
      }
      showToast?.(t('subtitle.contextCopyTextSuccess'), 'success');
    } catch (error) {
      console.error('Failed to copy subtitle text:', error);
      showToast?.(t('subtitle.contextCopyTextFailed'), 'error');
    }
  };

  const saveModalEdit = () => {
    if (!editModalSubtitle) return;
    const newStart = parseTimeInput(modalEditForm.start);
    const newEnd = parseTimeInput(modalEditForm.end);
    if (newStart === null || newEnd === null || newStart < 0 || newEnd < newStart) {
      return;
    }
    onUpdateSubtitle(editModalSubtitle.id, {
      start: newStart,
      end: newEnd,
      duration: Number((newEnd - newStart).toFixed(2)),
      text: modalEditForm.text,
      visible: modalEditForm.visible,
      clearBubblesBefore: modalEditForm.clearBubblesBefore,
    });
    setEditModalSubtitleId(null);
    if (setEditingSub) setEditingSub(null);
  };

  const saveSpeakerModal = () => {
    if (!speakerModalSubtitle || !modalSpeakerId) return;
    onUpdateSubtitle(speakerModalSubtitle.id, { speakerId: modalSpeakerId });
    setSpeakerModalSubtitleId(null);
  };

  const toggleRegionEdit = (sub: SubtitleItem, e: React.MouseEvent) => {
    e.preventDefault();
    e.stopPropagation();
    if (editingSub?.id === sub.id) {
      if (setEditingSub) setEditingSub(null); // toggle off
    } else {
      if (setEditingSub) setEditingSub({ id: sub.id, start: sub.start, end: sub.end, text: sub.text });
    }
  };

  // const cancelInlineEdit = (e: React.MouseEvent) => {
  //   e.preventDefault();
  //   e.stopPropagation();
  //   setInlineEditingId(null);
  // };

  // const saveInlineEdit = (e: React.MouseEvent, id: string) => {
  //   e.preventDefault();
  //   e.stopPropagation();
  //   
  //   if (inlineEditValue.trim()) {
  //     onUpdateSubtitle(id, { text: inlineEditValue });
  //   }
  //   setInlineEditingId(null);
  // };

  const saveInlineEdit = (id: string, e?: React.MouseEvent) => {
    if (e) {
      e.preventDefault();
      e.stopPropagation();
    }
    const newStart = parseTimeInput(editForm.start);
    const newEnd = parseTimeInput(editForm.end);
    
    if (newStart === null || newEnd === null || newStart < 0 || newEnd < newStart) {
      return;
    }

    onUpdateSubtitle(id, {
      start: newStart,
      end: newEnd,
      duration: Number((newEnd - newStart).toFixed(2)),
      text: editForm.text,
      speakerId: editForm.speakerId,
      visible: editForm.visible,
      clearBubblesBefore: editForm.clearBubblesBefore,
    });
    
    setInlineEditingId(null);
    if (setEditingSub) setEditingSub(null);
  };

  const handleEditorPaste = (event: React.ClipboardEvent<HTMLTextAreaElement>) => {
    const imageItem = Array.from(event.clipboardData?.items || []).find((item) => item.kind === 'file' && item.type.startsWith('image/'));
    const file = imageItem?.getAsFile();
    if (!file) return;

    const insertion = captureTextInsertion(event.currentTarget);
    const expectedProjectPath = projectPath;
    const expectedEditorOwner = event.currentTarget.dataset.pasteOwner;
    const useProjectAssets = projectAssetsCacheEnabled && Boolean(expectedProjectPath) && expectedProjectPath !== 'web-demo';
    const electron = window.electron;
    event.preventDefault();
    event.stopPropagation();

    void (async () => {
      try {
        let imagePath = '';
        if (electron) {
          imagePath = electron.getDroppedFilePath(file) || '';
          if (imagePath && useProjectAssets) {
            const imported = await electron.importProjectAsset({ projectFilePath: expectedProjectPath!, sourcePath: imagePath, preferredName: file.name });
            imagePath = imported?.storedPath || imagePath;
          }
        }

        if (!imagePath) {
          if (electron) {
            const arrayBuffer = await file.arrayBuffer();
            if (projectPathRef.current !== expectedProjectPath) return;
            if (useProjectAssets) {
              imagePath = await electron.saveClipboardImageToProjectAssets({
                projectFilePath: expectedProjectPath!,
                bytes: Array.from(new Uint8Array(arrayBuffer)),
                contentType: file.type,
                preferredName: file.name,
              }).then((result) => result?.storedPath || '');
            } else {
              imagePath = await electron.saveClipboardImageToCache({
                bytes: Array.from(new Uint8Array(arrayBuffer)),
                contentType: file.type,
                preferredName: file.name,
              }) || '';
            }
          } else {
            imagePath = URL.createObjectURL(file);
          }
        }

        if (!imagePath) return;
        if (
          projectPathRef.current !== expectedProjectPath
          || insertion.target.dataset.pasteOwner !== expectedEditorOwner
        ) {
          if (imagePath.startsWith('blob:')) URL.revokeObjectURL(imagePath);
          return;
        }
        const inserted = insertTextUndoably(insertion, `![img](${imagePath})`, { abortIfFocusChanged: true });
        if (!inserted && imagePath.startsWith('blob:')) URL.revokeObjectURL(imagePath);
      } catch (error) {
        console.error('Failed to paste clipboard image:', error);
      }
    })();
  };

  // Global shortcuts for Region Edit
  useEffect(() => {
    const handleGlobalKeyDown = (e: KeyboardEvent) => {
      if (hasOpenDialog()) return;
      const isEditableTarget = () => {
        const tag = (e.target as HTMLElement)?.tagName;
        return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || (e.target as HTMLElement)?.isContentEditable;
      };
      if (e.key === 'Enter' && !e.ctrlKey && !e.metaKey && editingSub && !inlineEditingId && !isEditableTarget()) {
        e.preventDefault();
        if (setEditingSub) setEditingSub(null);
      }
      if (e.key === 'Escape' && editingSub && !inlineEditingId) {
        e.preventDefault();
        if (setEditingSub) setEditingSub(null);
      }
    };
    window.addEventListener('keydown', handleGlobalKeyDown);
    return () => window.removeEventListener('keydown', handleGlobalKeyDown);
  }, [editingSub, inlineEditingId, setEditingSub]);

  const contextMenuItems = contextMenu
    ? contextMenu.selectedIds.length > 0
      ? [
          {
            key: 'bulk-delete',
            icon: Trash2,
            label: t('subtitle.contextBulkDelete', { count: contextMenu.selectedIds.length }),
            action: () => setPendingBulkAction({ type: 'delete', ids: contextMenu.selectedIds }),
          },
          {
            key: 'bulk-show',
            icon: Eye,
            label: t('subtitle.contextBulkShow', { count: contextMenu.selectedIds.length }),
            action: () => void onBulkUpdateVisibility(contextMenu.selectedIds, true),
          },
          {
            key: 'bulk-hide',
            icon: EyeOff,
            label: t('subtitle.contextBulkHide', { count: contextMenu.selectedIds.length }),
            action: () => void onBulkUpdateVisibility(contextMenu.selectedIds, false),
          },
          {
            key: 'bulk-speaker',
            icon: UserRoundPen,
            label: t('subtitle.contextBulkChangeSpeaker', { count: contextMenu.selectedIds.length }),
            action: () => openBulkSpeakerModal(contextMenu.selectedIds),
          },
          {
            key: 'bulk-snapshot',
            icon: Images,
            label: t('subtitle.contextBulkSnapshot', { count: contextMenu.selectedIds.length }),
            action: () => handleCreateBubbleSnapshot(contextMenu.selectedIds),
          },
        ]
      : [
          { key: 'duplicate', icon: Copy, label: t('subtitle.contextDuplicate'), action: () => void onDuplicateSubtitle(contextMenu.subtitle.id) },
          { key: 'delete', icon: Trash2, label: t('subtitle.contextDelete'), action: () => void onDeleteSubtitle(contextMenu.subtitle.id) },
          { key: 'edit', icon: Pencil, label: t('subtitle.contextEdit'), action: () => openEditModal(contextMenu.subtitle) },
          { key: 'copy-text', icon: ClipboardCopy, label: t('subtitle.contextCopyText'), action: () => { void handleCopySubtitleText(contextMenu.subtitle); } },
          { key: 'speaker', icon: UserRoundPen, label: t('subtitle.contextChangeSpeaker'), action: () => openSpeakerModal(contextMenu.subtitle) },
          { key: 'clear-bubbles', icon: Eraser, label: contextMenu.subtitle.clearBubblesBefore ? t('subtitle.clearBubblesBeforeActive') : t('subtitle.clearBubblesBefore'), action: () => toggleClearBubblesBefore(contextMenu.subtitle) },
          { key: 'duration', icon: Timer, label: t('subtitle.contextAdjustDuration'), action: () => openDurationModal(contextMenu.subtitle) },
        ]
    : [];

  const toolTipProps = {
    backgroundColor: isDarkMode ? 'rgba(17, 24, 39, 0.95)' : 'rgba(255, 255, 255, 0.96)',
    borderColor: `${secondaryThemeColor}33`,
    textColor: uiTheme.text,
    width: 'max-content' as const,
  };
  const searchLabel = t('subtitle.search');
  const modeLabel = t(compactMode ? 'subtitle.detailedMode' : 'subtitle.compactMode');
  const selectLabel = t(multiSelectMode ? 'subtitle.multiSelectClose' : 'subtitle.multiSelectOpen');
  const followLabel = t(autoFollow ? 'subtitle.autoFollowOn' : 'subtitle.autoFollowOff');
  const selectAllLabel = t(allSelected ? 'common.selectNone' : 'common.selectAll');
  const selectionCount = t('subtitle.multiSelectCount', { count: validSelectedSubtitleIds.length });
  const pickerOpen = showSelectionSpeakerPicker || showBulkSpeakerPicker;
  const selectionInset = multiSelectMode ? 'pt-(--selection-height) scroll-pt-(--selection-height)' : '';
  const capsuleStyle = {
    backgroundColor: uiTheme.panelBgElevated,
    borderColor: rgba(secondaryThemeColor, 0.42),
    color: uiTheme.text,
    boxShadow: `0 3px 12px -2px ${isDarkMode ? rgba(secondaryThemeColor, 0.35) : 'rgba(15, 23, 42, 0.2)'}`,
  };

  return (
    <div className={`h-full flex flex-col overflow-hidden relative ${pickerOpen ? '[--selection-height:6.5rem]' : '[--selection-height:4rem]'}`} style={{ backgroundColor: uiTheme.panelBg, borderColor: uiTheme.border, color: uiTheme.textMuted }}>
      <div className="h-12 px-4 border-b flex items-center justify-between shrink-0" style={{ backgroundColor: uiTheme.panelBgElevated, borderColor: uiTheme.border, color: uiTheme.text }}>
        <h2 className="font-bold flex items-center gap-2 text-sm">
          <FileText size={16} />
          <span className="inline-flex items-center gap-1">
            {t('subtitle.title')}
            <Tooltip content={t('subtitle.titleTip')} placement="bottom" width={288} backgroundColor={isDarkMode ? 'rgba(17, 24, 39, 0.95)' : 'rgba(255, 255, 255, 0.96)'} borderColor={`${secondaryThemeColor}33`} textColor={uiTheme.text}>
              <span className="inline-flex h-4 w-4 cursor-help items-center justify-center rounded-full border text-[0.625rem] font-semibold" style={{ borderColor: `${secondaryThemeColor}66`, color: secondaryTextColor, backgroundColor: `${secondaryThemeColor}14` }}>?</span>
            </Tooltip>
          </span>
        </h2>
        <div className="text-xs opacity-60">{t('subtitle.count', { count: subtitles.length })}</div>
      </div>
      {showSelectionControls && (
        <div ref={selectionBarRef} inert={!multiSelectMode} className={`subtitle-selection-bar @container pointer-events-none absolute inset-x-2 z-10 flex h-(--selection-height) flex-col items-center justify-center gap-1 ${compactMode ? 'top-14 mt-px' : 'top-12'}`} lang={language}>
          <div role="group" aria-label={selectionCount} className="subtitle-selection" style={capsuleStyle}>
            <Tooltip {...toolTipProps} content={selectLabel}>
              <button type="button" aria-label={selectLabel} onClick={toggleMultiSelectMode}>
                <X size={15} />
              </button>
            </Tooltip>
            <Tooltip {...toolTipProps} content={selectAllLabel}>
              <button type="button" aria-label={selectAllLabel} onClick={allSelected ? handleClearSelection : handleSelectAll}>
                {allSelected ? <Square size={14} /> : <CheckSquare size={14} />}
                <span className="hidden @min-[23rem]:inline">{selectAllLabel}</span>
              </button>
            </Tooltip>
            <span role="status" className="min-w-0 truncate px-1 tabular-nums" style={{ color: playbackColor }}>
              <span className="hidden @min-[14rem]:inline">{selectionCount}</span>
              <span className="@min-[14rem]:hidden" aria-label={selectionCount}>{validSelectedSubtitleIds.length}</span>
            </span>
            <Tooltip {...toolTipProps} content={t('subtitle.selectSpeaker')}>
              <button type="button" aria-label={t('subtitle.selectSpeaker')} aria-expanded={showSelectionSpeakerPicker}
                disabled={subtitleSpeakerOptions.length === 0}
                onClick={() => {
                  setShowSelectionSpeakerPicker((prev) => !prev);
                  setShowBulkSpeakerPicker(false);
                }}>
                <UserRoundCheck size={14} />
                <span className="speaker-action-label">{t('subtitle.selectSpeaker')}</span>
              </button>
            </Tooltip>
            <Tooltip {...toolTipProps} content={t('subtitle.bulkChangeSpeaker')}>
              <button type="button" aria-label={t('subtitle.bulkChangeSpeaker')} aria-expanded={showBulkSpeakerPicker}
                disabled={validSelectedSubtitleIds.length === 0 || bulkSpeakerOptions.length === 0}
                onClick={() => {
                  setShowBulkSpeakerPicker((prev) => !prev);
                  setShowSelectionSpeakerPicker(false);
                }}>
                <UserRoundPen size={14} />
                <span className="speaker-action-label">{t('subtitle.bulkChangeSpeaker')}</span>
              </button>
            </Tooltip>
          </div>
          {pickerOpen && (
            <div className="subtitle-selection w-full max-w-80" style={capsuleStyle}>
              <SpeakerPicker
                options={showBulkSpeakerPicker ? bulkSpeakerOptions : subtitleSpeakerOptions}
                value={showBulkSpeakerPicker ? effectiveBulkSpeakerId : effectiveSelectionSpeakerId}
                onChange={showBulkSpeakerPicker ? setBulkSpeakerId : setSelectionSpeakerId}
                accentColor={secondaryThemeColor}
                theme={uiTheme}
                ariaLabel={t(showBulkSpeakerPicker ? 'subtitle.bulkChangeSpeaker' : 'subtitle.selectSpeaker')}
                buttonClassName="h-7 flex-1 rounded-full px-2"
              />
              <button type="button"
                disabled={showBulkSpeakerPicker ? !validSelectedSubtitleIds.length || !effectiveBulkSpeakerId : !effectiveSelectionSpeakerId}
                onClick={showBulkSpeakerPicker ? handleApplyBulkSpeaker : handleSelectSpeaker}
                aria-label={showBulkSpeakerPicker ? t('subtitle.contextBulkChangeSpeaker', { count: validSelectedSubtitleIds.length }) : t('common.confirm')}
                style={{ color: playbackColor }}>
                <Check size={14} />
                {t('common.confirm')}
              </button>
            </div>
          )}
        </div>
      )}

      <div ref={scrollContainerRef} onWheel={pauseAutoFollowOnUserScroll} onTouchMove={pauseAutoFollowOnUserScroll}
        onPointerDown={beginSelectionDrag} onPointerMove={extendSelectionDrag}
        onPointerUp={finishSelectionDrag}
        onPointerLeave={finishSelectionDrag}
        onPointerCancel={finishSelectionDrag}
        onClickCapture={event => {
          if (suppressDragClick.current && event.detail > 0) event.stopPropagation();
          suppressDragClick.current = false;
        }}
        className={`subtitle-selection-inset flex-1 overflow-y-auto px-2 pb-2 custom-scrollbar space-y-2 select-none ${compactMode || !multiSelectMode ? 'pt-2' : selectionInset}`}>
        {compactMode ? (
          <div
            ref={compactListRef}
            className={`subtitle-selection-inset h-full overflow-auto custom-scrollbar rounded-md border ${selectionInset}`}
            style={{ borderColor: `${secondaryThemeColor}33`, backgroundColor: uiTheme.cardBg }}
            onWheel={pauseAutoFollowOnUserScroll}
            onTouchMove={pauseAutoFollowOnUserScroll}
            onScroll={handleCompactScroll}
          >
            {subtitles.length === 0 ? (
              <div className="p-8 text-center text-xs opacity-50">{t('subtitle.empty')}</div>
            ) : (
               <div className="min-w-full w-max" style={{ height: `${compactTotalHeight}px`, position: 'relative' }}>
                 <div className="min-w-full w-max" style={{ transform: `translateY(${compactVisibleStart * COMPACT_ROW_HEIGHT}px)` }}>
                  {compactVisibleRows.map((sub) => {
                     const isActive = activePlayingSubtitleIds ? activePlayingSubtitleIds.has(sub.id) : (currentTime !== undefined && currentTime >= sub.start && currentTime <= sub.end);
                    const isFocused = focusedSubtitleId === sub.id || (focusedSubtitleId === null && activeSubId === sub.id);
                    const isSelected = selectedSubtitleIdSet.has(sub.id);
                    const isSearchMatched = currentSearchMatchId === sub.id;
                    const subtitleIndex = subtitleIndexMap.get(sub.id) ?? 0;
                    const speaker = speakers[sub.speakerId];
                    return (
                      <div
                        key={`compact-${sub.id}`}
                        data-subtitle-index={subtitleIndex - 1}
                        role="button"
                        tabIndex={0}
                        onClick={(event) => handleSubtitleListClick(sub, event)}
                        onContextMenu={(event) => openSubtitleContextMenu(sub, event)}
                        onKeyDown={(event) => {
                          if (event.key !== 'Enter' && event.key !== ' ') {
                            return;
                          }
                          event.preventDefault();
                          if (multiSelectMode) {
                            toggleSelectedSubtitle(sub.id, event.shiftKey);
                            return;
                          }
                          focusSubtitle(sub);
                        }}
                        className="min-w-full w-max text-left px-2 py-1 text-xs border-b transition-colors flex items-center gap-2 cursor-pointer whitespace-nowrap"
                        style={{
                          height: `${COMPACT_ROW_HEIGHT}px`,
                          borderRadius: !isActive && (isSelected || isFocused || isSearchMatched) ? '0.5rem' : undefined,
                          backgroundColor: isSelected
                            ? `${secondaryThemeColor}${isDarkMode ? '2C' : '1C'}`
                            : isFocused
                              ? `${secondaryThemeColor}${isDarkMode ? '42' : '24'}`
                              : isActive
                                ? `${secondaryThemeColor}${isDarkMode ? '20' : '12'}`
                                : isSearchMatched
                                  ? `${secondaryThemeColor}${isDarkMode ? '16' : '0E'}`
                                  : 'transparent',
                          borderColor: isActive ? 'transparent' : `${secondaryThemeColor}22`,
                          boxShadow: isActive ? playbackMarker : undefined,
                          color: uiTheme.text
                        }}
                      >
                        {showSelectionControls ? (
                          <span inert={!multiSelectMode} className="subtitle-selection-check shrink-0" style={{ color: selectedSubtitleIdSet.has(sub.id) ? secondaryTextColor : uiTheme.textMuted }}>
                            {selectedSubtitleIdSet.has(sub.id) ? <CheckSquare size={14} /> : <Square size={14} />}
                          </span>
                        ) : null}
                        <button
                          type="button"
                          onClick={(event) => toggleSubtitleVisibility(sub, event)}
                          className="shrink-0"
                          title={sub.visible === false ? t('subtitle.showOne') : t('subtitle.hideOne')}
                          style={{ color: sub.visible === false ? uiTheme.textMuted : secondaryTextColor }}
                        >
                          {sub.visible === false ? <EyeOff size={14} /> : <Eye size={14} />}
                        </button>
                        <button
                          type="button"
                          onClick={(event) => toggleClearBubblesBefore(sub, event)}
                          className="shrink-0"
                          aria-pressed={sub.clearBubblesBefore === true}
                          aria-label={sub.clearBubblesBefore ? t('subtitle.clearBubblesBeforeActive') : t('subtitle.clearBubblesBefore')}
                          title={sub.clearBubblesBefore ? t('subtitle.clearBubblesBeforeActive') : t('subtitle.clearBubblesBefore')}
                          style={{ color: sub.clearBubblesBefore ? secondaryTextColor : uiTheme.textMuted }}
                        >
                          <Eraser size={14} />
                        </button>
                        <span className="shrink-0 font-mono text-[0.625rem] opacity-65">
                          {subtitleIndex}
                        </span>
                        <span className="font-mono opacity-70 shrink-0">{formatTime(sub.start)}</span>
                        <SpeakerPicker
                          options={allSpeakerOptions}
                          value={sub.speakerId}
                          onChange={(speakerId) => changeSubtitleSpeaker(sub, speakerId)}
                          accentColor={secondaryThemeColor}
                          theme={uiTheme}
                          ariaLabel={t('subtitle.changeSpeaker')}
                          buttonClassName="max-w-[8rem] px-1 rounded text-[0.625rem] shrink-0 focus:outline-none cursor-pointer"
                          buttonStyle={getSpeakerIndicatorStyle(speaker, isDarkMode)}
                        />
                        <Tooltip
                          content={sub.text}
                          delayMs={2000}
                          preserveWhitespace
                          onlyWhenTruncated
                          maxHeight="60vh"
                          width={320}
                          backgroundColor={isDarkMode ? 'rgba(17, 24, 39, 0.94)' : 'rgba(255, 255, 255, 0.96)'}
                          borderColor={`${secondaryThemeColor}55`}
                          textColor={uiTheme.text}
                          className="shrink-0"
                        >
                          <span className="whitespace-nowrap opacity-90">{sub.text.replace(/\r?\n/g, ' ')}</span>
                        </Tooltip>
                      </div>
                    );
                  })}
                </div>
              </div>
            )}
          </div>
        ) : subtitles.length === 0 ? (
          <div className="p-8 text-center text-xs opacity-50">{t('subtitle.empty')}</div>
        ) : (
          subtitles.map((sub) => {
            const isActive = activePlayingSubtitleIds ? activePlayingSubtitleIds.has(sub.id) : (currentTime !== undefined && currentTime >= sub.start && currentTime <= sub.end);
            const isFocused = focusedSubtitleId === sub.id || (focusedSubtitleId === null && activeSubId === sub.id);
            const isSelected = selectedSubtitleIdSet.has(sub.id);
            const isInlineEditing = inlineEditingId === sub.id;
            const isRegionEditing = editingSub?.id === sub.id;
            const subtitleIndex = subtitleIndexMap.get(sub.id) ?? 0;
            const speaker = speakers[sub.speakerId];

            return (
              <div 
                key={sub.id}
                id={`sub-${sub.id}`}
                data-subtitle-index={isInlineEditing ? undefined : subtitleIndex - 1}
                onContextMenu={(e) => openSubtitleContextMenu(sub, e)}
                onClick={(e) => handleSubtitleListClick(sub, e, isInlineEditing)}
                onDoubleClick={(e) => {
                  if (!isInlineEditing && !multiSelectMode) startInlineEdit(sub, e);
                }}
                className={`p-3 rounded-lg border text-xs transition-[background-color,border-color,box-shadow,opacity] duration-200 relative group
                  ${isInlineEditing ? (isDarkMode ? 'bg-gray-800' : 'bg-gray-50') : 
                   isRegionEditing ? (isDarkMode ? 'bg-gray-800 border-green-500 shadow-[0_0_10px_rgba(34,197,94,0.2)]' : 'bg-green-50 border-green-400 shadow-sm') :
                    (isActive ? `cursor-pointer` : `${hoverClass} cursor-pointer`)}
                `}
                style={{
                  contain: 'layout style',
                  contentVisibility: isInlineEditing ? undefined : 'auto',
                  containIntrinsicSize: isInlineEditing ? undefined : 'auto 76px',
                  ...(isInlineEditing
                    ? { borderColor: `${themeColor}88`, backgroundColor: `${themeColor}${isDarkMode ? '18' : '10'}` }
                    : isSelected
                      ? { borderColor: uiTheme.border, backgroundColor: `${secondaryThemeColor}${isDarkMode ? '2A' : '18'}`, opacity: sub.visible === false ? 0.72 : 1 }
                      : isFocused
                        ? { borderColor: uiTheme.border, backgroundColor: `${secondaryThemeColor}${isDarkMode ? '38' : '20'}`, opacity: sub.visible === false ? 0.72 : 1 }
                        : currentSearchMatchId === sub.id
                          ? { borderColor: `${secondaryThemeColor}88`, backgroundColor: `${secondaryThemeColor}${isDarkMode ? '18' : '10'}`, boxShadow: `0 6px 18px ${secondaryThemeColor}18`, opacity: sub.visible === false ? 0.62 : 1 }
                          : isActive
                            ? { backgroundColor: `${themeColor}${isDarkMode ? '22' : '14'}`, opacity: sub.visible === false ? 0.62 : 1 }
                            : { backgroundColor: uiTheme.cardBg, borderColor: uiTheme.border, opacity: sub.visible === false ? 0.62 : 1 }),
                  ...(isActive && { borderColor: 'transparent', boxShadow: playbackMarker })
                }}
              >
                {!isInlineEditing && (
                  <>
                    <div className="flex justify-between items-center mb-2 opacity-70 relative gap-2">
                      <div className="flex items-center gap-2 min-w-0">
                        {showSelectionControls ? (
                          <button
                            inert={!multiSelectMode}
                            data-selection-toggle
                            type="button"
                            onClick={(e) => {
                              e.preventDefault();
                              e.stopPropagation();
                              toggleSelectedSubtitle(sub.id, e.shiftKey);
                            }}
                            className="subtitle-selection-check shrink-0"
                            title={t('subtitle.multiSelectToggle')}
                            style={{ color: selectedSubtitleIdSet.has(sub.id) ? secondaryTextColor : uiTheme.textMuted }}
                          >
                            {selectedSubtitleIdSet.has(sub.id) ? <CheckSquare size={14} /> : <Square size={14} />}
                          </button>
                        ) : null}
                        <div className="flex items-center gap-1 font-mono text-[0.625rem] shrink-0">
                        <Clock size={10} />
                        <span>{formatTime(sub.start)} - {formatTime(sub.end)}</span>
                        </div>
                        <span className="px-1.5 py-0.5 rounded text-[0.625rem] shrink-0" style={{ backgroundColor: `${secondaryThemeColor}14`, color: secondaryTextColor }}>
                          {sub.duration}s
                        </span>
                      </div>
                      
                      <div className="flex items-center gap-2">
                        {multiSelectMode ? null : (
                        <button 
                          onClick={(e) => toggleRegionEdit(sub, e)}
                          onDoubleClick={(e) => { e.preventDefault(); e.stopPropagation(); }}
                          className={`z-20 px-1.5 py-0.5 rounded text-[0.5625rem] flex items-center gap-1 transition-all cursor-pointer border
                            ${isRegionEditing 
                              ? `opacity-100 text-white shadow-md`
                              : `opacity-0 group-hover:opacity-100 shadow-sm`
                             }
                           `}
                          style={isRegionEditing ? { backgroundColor: secondaryThemeColor, borderColor: `${secondaryThemeColor}55`, boxShadow: `0 4px 12px ${secondaryThemeColor}24` } : { backgroundColor: `${secondaryThemeColor}12`, color: secondaryTextColor, borderColor: `${secondaryThemeColor}33` }}
                          title={isRegionEditing ? t('subtitle.adjustDoneTitle') : t('subtitle.adjustTitle')}
                        >
                          {isRegionEditing ? <Check size={10} /> : <MousePointer2 size={10} />}
                          {isRegionEditing ? t('subtitle.adjustDone') : t('subtitle.adjust')}
                        </button>
                        )}

                        {!multiSelectMode && isRegionEditing ? (
                          <button
                            onClick={(e) => {
                              e.preventDefault();
                              e.stopPropagation();
                              if (setEditingSub) setEditingSub(null);
                            }}
                            onDoubleClick={(e) => { e.preventDefault(); e.stopPropagation(); }}
                          className="z-20 px-1.5 py-0.5 rounded text-[0.5625rem] flex items-center gap-1 transition-all cursor-pointer opacity-100 border"
                            style={{ backgroundColor: `${secondaryThemeColor}12`, color: secondaryTextColor, borderColor: `${secondaryThemeColor}33` }}
                            title={t('subtitle.cancel')}
                          >
                            <X size={10} />
                            {t('subtitle.cancel')}
                          </button>
                        ) : !multiSelectMode ? (
                          <button
                            onClick={(e) => {
                              e.preventDefault();
                              e.stopPropagation();
                              onDeleteSubtitle(sub.id);
                            }}
                            onDoubleClick={(e) => { e.preventDefault(); e.stopPropagation(); }}
                            className="z-20 p-1 rounded text-[0.5625rem] flex items-center justify-center transition-all cursor-pointer opacity-0 group-hover:opacity-100 border"
                            style={{ backgroundColor: isDarkMode ? 'rgba(239, 68, 68, 0.14)' : 'rgba(239, 68, 68, 0.10)', color: '#ef4444', borderColor: isDarkMode ? 'rgba(239, 68, 68, 0.35)' : 'rgba(239, 68, 68, 0.25)' }}
                            title={t('subtitle.deleteOne')}
                          >
                            <Trash2 size={10} />
                          </button>
                        ) : null}
                      </div>
                    </div>
                    
                    <div className="flex gap-2">
                      <button
                        type="button"
                        onClick={(event) => toggleSubtitleVisibility(sub, event)}
                        className="shrink-0 self-start mt-0.5"
                        title={sub.visible === false ? t('subtitle.showOne') : t('subtitle.hideOne')}
                        style={{ color: sub.visible === false ? uiTheme.textMuted : secondaryThemeColor }}
                      >
                        {sub.visible === false ? <EyeOff size={12} /> : <Eye size={12} />}
                      </button>
                      <button
                        type="button"
                        onClick={(event) => toggleClearBubblesBefore(sub, event)}
                        className="shrink-0 self-start mt-0.5"
                        aria-pressed={sub.clearBubblesBefore === true}
                        aria-label={sub.clearBubblesBefore ? t('subtitle.clearBubblesBeforeActive') : t('subtitle.clearBubblesBefore')}
                        title={sub.clearBubblesBefore ? t('subtitle.clearBubblesBeforeActive') : t('subtitle.clearBubblesBefore')}
                        style={{ color: sub.clearBubblesBefore ? secondaryThemeColor : uiTheme.textMuted }}
                      >
                        <Eraser size={12} />
                      </button>
                      <span
                        className="self-start shrink-0 font-mono text-[0.625rem] leading-5 opacity-65"
                        title={t('subtitle.count', { count: subtitleIndex })}
                      >
                        {subtitleIndex}
                      </span>
                      <SpeakerPicker
                        options={allSpeakerOptions}
                        value={sub.speakerId}
                        onChange={(speakerId) => changeSubtitleSpeaker(sub, speakerId)}
                        accentColor={secondaryThemeColor}
                        theme={uiTheme}
                        ariaLabel={t('subtitle.changeSpeaker')}
                        buttonClassName="px-1.5 py-0.5 rounded text-[0.625rem] self-start shrink-0 font-bold focus:outline-none cursor-pointer max-w-[12rem]"
                        buttonStyle={getSpeakerIndicatorStyle(speaker, isDarkMode)}
                      />
                      <Tooltip
                        content={sub.text}
                        delayMs={2000}
                        preserveWhitespace
                        onlyWhenTruncated
                        maxHeight="60vh"
                        width={320}
                        backgroundColor={isDarkMode ? 'rgba(17, 24, 39, 0.94)' : 'rgba(255, 255, 255, 0.96)'}
                        borderColor={`${secondaryThemeColor}55`}
                        textColor={uiTheme.text}
                        className="min-w-0"
                      >
                        <span className="leading-relaxed line-clamp-3 whitespace-pre-wrap">{sub.text}</span>
                      </Tooltip>
                    </div>
                  </>
                )}
                
                {isInlineEditing && (
                  <div className="flex flex-col gap-2" onClick={(e) => e.stopPropagation()} onContextMenu={(e) => e.stopPropagation()}>
                    <div className="flex items-center gap-2">
                      <div className="flex items-center gap-1 font-mono text-[0.625rem]">
                        <Clock size={10} />
                        <TimeInput language={language} field="start" start={parseTimeInput(editForm.start) ?? 0} end={parseTimeInput(editForm.end) ?? Infinity}
                          value={editForm.start}
                          onValueChange={(value) => setEditForm(prev => ({ ...prev, start: value }))}
                          className={`w-16 px-1 py-0.5 rounded border text-xs focus:outline-none ${isDarkMode ? 'text-white' : 'text-gray-900'}`}
                          style={{ backgroundColor: uiTheme.inputBg, borderColor: `${themeColor}55`, color: uiTheme.text }}
                        />
                        <span>-</span>
                        <TimeInput language={language} field="end" start={parseTimeInput(editForm.start) ?? 0} end={parseTimeInput(editForm.end) ?? Infinity}
                          value={editForm.end}
                          onValueChange={(value) => setEditForm(prev => ({ ...prev, end: value }))}
                          className={`w-16 px-1 py-0.5 rounded border text-xs focus:outline-none ${isDarkMode ? 'text-white' : 'text-gray-900'}`}
                          style={{ backgroundColor: uiTheme.inputBg, borderColor: `${themeColor}55`, color: uiTheme.text }}
                        />
                      </div>
                      <SpeakerPicker
                        options={allSpeakerOptions}
                        value={editForm.speakerId}
                        onChange={(speakerId) => setEditForm({ ...editForm, speakerId })}
                        accentColor={themeColor}
                        theme={uiTheme}
                        ariaLabel={t('subtitle.changeSpeaker')}
                        buttonClassName="px-2 py-1 rounded text-xs focus:outline-none"
                      />
                    </div>
                    
                    <textarea
                      ref={editTextareaRef}
                      data-paste-owner={`inline:${inlineEditingId ?? ''}`}
                      value={editForm.text}
                      onChange={(e) => setEditForm({...editForm, text: e.target.value})}
                      onPaste={handleEditorPaste}
                      onContextMenu={(e) => e.stopPropagation()}
                      className="w-full p-2 rounded border text-xs min-h-[60px] resize-y focus:outline-none"
                      style={{ backgroundColor: uiTheme.inputBg, borderColor: `${themeColor}55`, color: uiTheme.text }}
                      autoFocus
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) {
                          saveInlineEdit(sub.id, e as unknown as React.MouseEvent);
                        } else if (e.key === 'Escape') {
                          setInlineEditingId(null);
                        }
                      }}
                    />
                    <div className="mt-1 text-[0.625rem] leading-4" style={{ color: uiTheme.textMuted }}>
                      {t('subtitle.markdownHint')}
                    </div>
                    <label className="flex items-start gap-2 text-[0.6875rem]" style={{ color: uiTheme.textMuted }}>
                      <input
                        type="checkbox"
                        checked={editForm.clearBubblesBefore}
                        onChange={(e) => setEditForm((prev) => ({ ...prev, clearBubblesBefore: e.target.checked }))}
                        style={{ accentColor: secondaryThemeColor }}
                      />
                      <span>
                        <span className="block">{t('subtitle.clearBubblesBefore')}</span>
                        <span className="block text-[0.625rem] opacity-75">{t('subtitle.clearBubblesBeforeHint')}</span>
                      </span>
                    </label>
                    
                    <div className="flex justify-end gap-2 mt-1">
                      <button
                        onClick={(e) => {
                          e.preventDefault();
                          e.stopPropagation();
                          setInlineEditingId(null);
                        }}
                        className="px-3 py-1 rounded text-[0.625rem] transition-colors"
                        style={{ backgroundColor: rgba(themeColor, isDarkMode ? 0.16 : 0.08), color: uiTheme.textMuted, border: `1px solid ${rgba(themeColor, isDarkMode ? 0.28 : 0.18)}` }}
                      >
                        {t('subtitle.cancel')}
                      </button>
                      <button
                        onClick={(e) => saveInlineEdit(sub.id, e)}
                        className="px-3 py-1 rounded text-[0.625rem] text-white transition-colors"
                        style={{ backgroundColor: secondaryThemeColor }}
                      >
                        {t('subtitle.save')}
                      </button>
                    </div>
                  </div>
                )}
              </div>
            );
          })
        )}
      </div>
      <div className="subtitle-search-slot" inert={!searchOpen}>
        <div className="min-h-0">
          <div className="subtitle-search mx-3 mb-2 flex items-center gap-1 rounded-full border py-1 pl-3 pr-2 shadow-md" style={{ backgroundColor: uiTheme.panelBgElevated, borderColor: `${secondaryThemeColor}44` }}>
            <input
              value={searchQuery}
              onChange={(e) => {
                setSearchQuery(e.target.value);
                setSearchIndex(0);
              }}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault();
                  jumpToSearchMatch(e.shiftKey ? -1 : 1);
                }
              }}
              placeholder={t('subtitle.searchPlaceholder')}
              aria-label={searchLabel}
              className="min-w-0 flex-1 bg-transparent py-1 text-xs focus:outline-none"
              style={{ color: uiTheme.text }}
            />
            <button
              type="button"
              disabled={searchMatches.length === 0}
              onClick={() => jumpToSearchMatch(-1)}
              className="p-1 rounded border disabled:opacity-40"
              style={{ borderColor: `${secondaryThemeColor}33`, color: secondaryTextColor, backgroundColor: `${secondaryThemeColor}12` }}
              title={t('subtitle.searchPrev')}
            >
              <ChevronUp size={14} />
            </button>
            <button
              type="button"
              disabled={searchMatches.length === 0}
              onClick={() => jumpToSearchMatch(1)}
              className="p-1 rounded border disabled:opacity-40"
              style={{ borderColor: `${secondaryThemeColor}33`, color: secondaryTextColor, backgroundColor: `${secondaryThemeColor}12` }}
              title={t('subtitle.searchNext')}
            >
              <ChevronDown size={14} />
            </button>
            <div className="text-[0.625rem] font-mono min-w-[3rem] text-right" style={{ color: secondaryTextColor }}>
              {searchMatches.length > 0 ? t('subtitle.searchCount', { current: searchIndex + 1, total: searchMatches.length }) : '0/0'}
            </div>
          </div>
        </div>
      </div>
      <div role="group" aria-label={t('subtitle.title')} className="subtitle-tools relative flex shrink-0 items-center gap-1 border-t px-3 py-1.5 overflow-x-auto custom-scrollbar" style={{ backgroundColor: uiTheme.panelBgElevated, borderColor: uiTheme.border }}>
        <Tooltip {...toolTipProps} content={searchLabel}>
          <button type="button" onClick={() => setSearchOpen((v) => !v)} aria-label={searchLabel} aria-pressed={searchOpen}>
            <Search size={14} style={{ color: searchOpen ? themeColor : secondaryTextColor }} />
          </button>
        </Tooltip>
        <Tooltip {...toolTipProps} content={modeLabel}>
          <button type="button" onClick={() => onCompactModeChange(!compactMode)} aria-label={modeLabel} aria-pressed={compactMode}>
            <List size={14} style={{ color: compactMode ? themeColor : secondaryTextColor }} />
          </button>
        </Tooltip>
        <Tooltip {...toolTipProps} content={selectLabel}>
          <button
            type="button"
            onClick={toggleMultiSelectMode}
            aria-label={selectLabel}
            aria-pressed={multiSelectMode}
          >
            <CheckSquare size={14} style={{ color: multiSelectMode ? themeColor : secondaryTextColor }} />
          </button>
        </Tooltip>
        <Tooltip {...toolTipProps} content={t('subtitle.bubbleSnapshot')}>
          <button
            type="button"
            aria-label={t('subtitle.bubbleSnapshot')}
            disabled={multiSelectMode && validSelectedSubtitleIds.length === 0}
            className="disabled:opacity-40"
            onClick={() => {
              if (multiSelectMode) {
                handleCreateBubbleSnapshot();
              } else {
                setMultiSelectMode(true);
                showToast?.(t('subtitle.bubbleSnapshotHint'), 'info');
              }
            }}
          >
            <Images size={14} style={{ color: secondaryTextColor }} />
          </button>
        </Tooltip>
        <Tooltip {...toolTipProps} content={followLabel}>
          <button
            type="button"
            onClick={() => {
              setAutoFollow(!autoFollow);
              if (!autoFollow && activeSubId) scrollToSubtitle(activeSubId);
            }}
            aria-label={followLabel}
            aria-pressed={autoFollow}
          >
            <LocateFixed size={14} style={{ color: autoFollow ? secondaryTextColor : themeColor, opacity: autoFollow ? 1 : 0.75 }} />
          </button>
        </Tooltip>
      </div>
      {pendingBulkAction && (
        <Dialog aria-label={t('common.close')} onClose={cancelBulkAction} className="absolute inset-0 z-30 flex items-center justify-center p-4" style={{ backgroundColor: isDarkMode ? 'rgba(3, 7, 18, 0.55)' : 'rgba(15, 23, 42, 0.16)' }}>
          <div
            className="w-full max-w-md rounded-xl border shadow-2xl overflow-hidden"
            style={{ backgroundColor: uiTheme.panelBgElevated, borderColor: `${secondaryThemeColor}33`, color: uiTheme.text }}
          >
            <div className="px-4 py-3 border-b" style={{ borderColor: uiTheme.border }}>
	              <div className="text-sm font-semibold">
	                {pendingBulkAction.type === 'delete'
	                  ? t('subtitle.bulkDeleteConfirmTitle', { count: pendingSelectedSubtitleIds.length })
	                  : pendingBulkAction.type === 'speaker'
	                    ? t('subtitle.bulkSpeakerConfirmTitle', { count: pendingSelectedSubtitleIds.length, speaker: pendingSpeakerName })
	                    : (pendingBulkAction.visible ? t('subtitle.bulkShowConfirmTitle', { count: pendingSelectedSubtitleIds.length }) : t('subtitle.bulkHideConfirmTitle', { count: pendingSelectedSubtitleIds.length }))}
	              </div>
              <div className="mt-1 text-xs" style={{ color: uiTheme.textMuted }}>
                {pendingBulkAction.type === 'delete' ? t('subtitle.bulkDeleteConfirmDesc') : pendingBulkAction.type === 'speaker' ? t('subtitle.bulkSpeakerConfirmDesc') : t('subtitle.bulkVisibilityConfirmDesc')}
              </div>
            </div>
            <div className="max-h-56 overflow-y-auto custom-scrollbar p-3 space-y-2" style={{ backgroundColor: uiTheme.panelBgSubtle }}>
              {pendingSelectedSubtitles.map((sub) => (
                <div key={`bulk-preview-${sub.id}`} className="rounded-lg border px-3 py-2 text-xs" style={{ borderColor: uiTheme.border, backgroundColor: uiTheme.cardBg }}>
                  <div className="flex items-center gap-2 mb-1" style={{ color: uiTheme.textMuted }}>
                    <span className="font-mono">{formatTime(sub.start)} - {formatTime(sub.end)}</span>
                    <span className="px-1.5 py-0.5 rounded" style={{ backgroundColor: `${secondaryThemeColor}14`, color: secondaryTextColor }}>
                      {speakers[sub.speakerId]?.name || sub.actor || sub.style}
                    </span>
                    {pendingBulkAction.type === 'speaker' ? (
                      <span className="px-1.5 py-0.5 rounded" style={{ backgroundColor: `${themeColor}14`, color: themeColor }}>
                        {pendingSpeakerName}
                      </span>
                    ) : pendingBulkAction.type === 'visibility' ? (
                      <span className="px-1.5 py-0.5 rounded" style={{ backgroundColor: `${themeColor}14`, color: themeColor }}>
                        {pendingBulkAction.visible ? t('common.enabled') : t('common.disabled')}
                      </span>
                    ) : null}
                  </div>
                  <div className="line-clamp-2 whitespace-pre-wrap">{sub.text}</div>
                </div>
              ))}
            </div>
            <div className="px-4 py-3 border-t flex justify-end gap-2" style={{ borderColor: uiTheme.border }}>
              <button
                type="button"
                onClick={cancelBulkAction}
                className="px-3 py-1.5 rounded text-xs border"
                style={{ borderColor: uiTheme.border, color: uiTheme.textMuted, backgroundColor: uiTheme.panelBgSubtle }}
              >
                {t('common.cancel')}
              </button>
              <button
                type="button"
                onClick={confirmBulkAction}
                className="px-3 py-1.5 rounded text-xs text-white"
                style={{ backgroundColor: secondaryThemeColor }}
              >
                {t('subtitle.deleteCount', { count: pendingSelectedSubtitleIds.length })}
              </button>
            </div>
          </div>
        </Dialog>
      )}
      {bulkSpeakerModalIds ? (
        <Dialog aria-label={t('subtitle.contextBulkChangeSpeaker', { count: bulkSpeakerModalIds.length })} onClose={() => setBulkSpeakerModalIds(null)} className="absolute inset-0 z-30 flex items-center justify-center bg-black/55 backdrop-blur-sm p-4">
          <div className="w-full max-w-xl overflow-hidden rounded-[28px] border shadow-2xl" style={{ background: `linear-gradient(180deg, ${uiTheme.panelBgElevated} 0%, ${uiTheme.panelBg} 68%, ${rgba(secondaryThemeColor, isDarkMode ? 0.12 : 0.08)} 100%)`, borderColor: rgba(secondaryThemeColor, isDarkMode ? 0.32 : 0.26), color: uiTheme.text }}>
            <div className="flex items-start justify-between gap-4 border-b px-6 py-5" style={{ borderColor: uiTheme.border, backgroundColor: rgba(themeColor, isDarkMode ? 0.1 : 0.06) }}>
              <div>
                <h3 className="text-xl font-semibold">{t('subtitle.contextBulkChangeSpeaker', { count: bulkSpeakerModalIds.length })}</h3>
                <p className="mt-1 text-sm" style={{ color: uiTheme.textMuted }}>{t('subtitle.contextBulkChangeSpeakerHint')}</p>
              </div>
              <button type="button" onClick={() => setBulkSpeakerModalIds(null)} className="rounded-full p-2" style={{ backgroundColor: rgba(themeColor, isDarkMode ? 0.16 : 0.08) }}>
                <X size={18} />
              </button>
            </div>
            <div className="space-y-4 px-6 py-6">
              <div className="rounded-2xl border p-3 text-sm" style={{ borderColor: uiTheme.border, backgroundColor: rgba(themeColor, isDarkMode ? 0.08 : 0.04) }}>
                {t('subtitle.contextBulkSelectionHint', { count: bulkSpeakerModalIds.length })}
              </div>
              <SpeakerPicker
                options={bulkSpeakerOptions}
                value={effectiveBulkSpeakerId}
                onChange={setBulkSpeakerId}
                accentColor={themeColor}
                theme={uiTheme}
                ariaLabel={t('subtitle.bulkChangeSpeaker')}
                buttonClassName="w-full rounded-xl px-3 py-2 text-sm outline-none"
              />
            </div>
            <div className="flex justify-end gap-2 border-t px-6 py-4" style={{ borderColor: uiTheme.border }}>
              <button type="button" onClick={() => setBulkSpeakerModalIds(null)} className="rounded-xl border px-4 py-2 text-sm" style={{ borderColor: uiTheme.border, backgroundColor: uiTheme.panelBgSubtle, color: uiTheme.textMuted }}>{t('common.cancel')}</button>
              <button
                type="button"
                disabled={!effectiveBulkSpeakerId}
                onClick={() => {
                  if (!bulkSpeakerModalIds || !effectiveBulkSpeakerId) return;
                  void onBulkUpdateSpeaker(bulkSpeakerModalIds, effectiveBulkSpeakerId); resetMultiSelectState();
                  setBulkSpeakerModalIds(null);
                }}
                className="rounded-xl px-4 py-2 text-sm text-white disabled:opacity-40"
                style={{ backgroundColor: secondaryThemeColor }}
              >
                {t('action.replaceSpeaker')}
              </button>
            </div>
          </div>
        </Dialog>
      ) : null}
      {contextMenu && typeof document !== 'undefined' ? createPortal(
        <div
          key={contextMenu.openedAt}
          role="menu" aria-label={t('subtitle.title')}
          inert={contextMenu.closing}
          onAnimationEnd={event => {
            if (event.animationName === 'menu-close') setContextMenu(null);
          }}
          onKeyDown={event => {
            if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); closeContextMenu(); return; }
            if (event.key === 'Tab') { closeContextMenu(); return; }
            if (!['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(event.key)) return;
            event.preventDefault(); event.stopPropagation();
            const items = Array.from(event.currentTarget.querySelectorAll<HTMLButtonElement>('button'));
            const index = items.indexOf(document.activeElement as HTMLButtonElement);
            const next = event.key === 'Home' ? 0 : event.key === 'End' ? items.length - 1 : (index + (event.key === 'ArrowDown' ? 1 : -1) + items.length) % items.length;
            items[next]?.focus();
          }}
          className={`fixed z-[1200] min-w-[12rem] origin-top-left overflow-hidden rounded-2xl border shadow-2xl ${contextMenu.closing ? 'pointer-events-none animate-menu-close' : 'motion-safe:animate-menu-open'}`}
          style={{ left: Math.max(8, Math.min(contextMenu.x, window.innerWidth - 240)), top: Math.max(8, Math.min(contextMenu.y, window.innerHeight - (contextMenu.selectedIds.length > 0 ? 330 : 260))), backgroundColor: uiTheme.panelBgElevated, borderColor: `${secondaryThemeColor}33`, color: uiTheme.text }}
          onClick={(event) => event.stopPropagation()}
        >
          {contextMenuItems.map((item, index) => (
            <button
              role="menuitem" autoFocus={index === 0}
              key={item.key}
              type="button"
              onClick={() => {
                closeContextMenu();
                item.action();
              }}
              className="flex w-full items-center px-3 py-2 text-left text-[0.6875rem] transition-colors"
              style={{ borderTop: index === 0 ? 'none' : `1px solid ${uiTheme.border}`, backgroundColor: 'transparent' }}
              onMouseEnter={(event) => {
                event.currentTarget.style.backgroundColor = rgba(themeColor, isDarkMode ? 0.14 : 0.08);
              }}
              onMouseLeave={(event) => {
                event.currentTarget.style.backgroundColor = 'transparent';
              }}
            >
              <item.icon size={12} className="mr-2 shrink-0" aria-hidden="true" />
              {item.label}
            </button>
          ))}
        </div>,
        document.body
      ) : null}
      {editModalSubtitle ? (
        <Dialog aria-label={t('subtitle.contextEdit')} onClose={() => setEditModalSubtitleId(null)} className="absolute inset-0 z-40 flex items-center justify-center bg-black/55 backdrop-blur-sm p-4">
          <div className="w-full max-w-2xl overflow-hidden rounded-[28px] border shadow-2xl" style={{ background: `linear-gradient(180deg, ${uiTheme.panelBgElevated} 0%, ${uiTheme.panelBg} 68%, ${rgba(secondaryThemeColor, isDarkMode ? 0.12 : 0.08)} 100%)`, borderColor: rgba(secondaryThemeColor, isDarkMode ? 0.32 : 0.26), color: uiTheme.text }}>
            <div className="flex items-start justify-between gap-4 border-b px-6 py-5" style={{ borderColor: uiTheme.border, backgroundColor: rgba(themeColor, isDarkMode ? 0.1 : 0.06) }}>
              <div>
                <h3 className="text-xl font-semibold">{t('subtitle.contextEdit')}</h3>
                <p className="mt-1 text-sm" style={{ color: uiTheme.textMuted }}>{t('subtitle.contextEditHint')}</p>
              </div>
              <button type="button" onClick={() => setEditModalSubtitleId(null)} className="rounded-full p-2" style={{ backgroundColor: rgba(themeColor, isDarkMode ? 0.16 : 0.08) }}>
                <X size={18} />
              </button>
            </div>
            <div className="space-y-4 px-6 py-6">
              <div className="grid gap-3 md:grid-cols-2">
                <TimeInput language={language} field="start" start={parseTimeInput(modalEditForm.start) ?? 0} end={parseTimeInput(modalEditForm.end) ?? Infinity} value={modalEditForm.start} onValueChange={(value) => setModalEditForm(prev => ({ ...prev, start: value }))} className="rounded-xl border px-3 py-2 text-sm outline-none" style={{ backgroundColor: uiTheme.inputBg, borderColor: rgba(themeColor, 0.24), color: uiTheme.text }} />
                <TimeInput language={language} field="end" start={parseTimeInput(modalEditForm.start) ?? 0} end={parseTimeInput(modalEditForm.end) ?? Infinity} value={modalEditForm.end} onValueChange={(value) => setModalEditForm(prev => ({ ...prev, end: value }))} className="rounded-xl border px-3 py-2 text-sm outline-none" style={{ backgroundColor: uiTheme.inputBg, borderColor: rgba(themeColor, 0.24), color: uiTheme.text }} />
              </div>
              <div className="space-y-1.5">
                <textarea ref={modalEditTextareaRef} data-paste-owner={`modal:${editModalSubtitleId ?? ''}`} value={modalEditForm.text} onChange={(e) => setModalEditForm((prev) => ({ ...prev, text: e.target.value }))} onPaste={handleEditorPaste} onKeyDown={(e) => { if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) { e.preventDefault(); saveModalEdit(); } }} className="min-h-[12rem] w-full rounded-2xl border px-3 py-3 text-sm outline-none resize-y" style={{ backgroundColor: uiTheme.inputBg, borderColor: rgba(themeColor, 0.24), color: uiTheme.text }} />
                <div className="text-[0.6875rem] leading-5" style={{ color: uiTheme.textMuted }}>{t('subtitle.markdownHint')}</div>
                <div className="text-[0.6875rem]" style={{ color: uiTheme.textMuted }}>{t('subtitle.imagePasteHint')}</div>
              </div>
              <label className="flex items-center gap-2 text-sm" style={{ color: uiTheme.textMuted }}>
                <input type="checkbox" checked={modalEditForm.visible} onChange={(e) => setModalEditForm((prev) => ({ ...prev, visible: e.target.checked }))} style={{ accentColor: secondaryThemeColor }} />
                {t('subtitle.visibleOne')}
              </label>
              <label className="flex items-start gap-2 text-sm" style={{ color: uiTheme.textMuted }}>
                <input type="checkbox" checked={modalEditForm.clearBubblesBefore} onChange={(e) => setModalEditForm((prev) => ({ ...prev, clearBubblesBefore: e.target.checked }))} style={{ accentColor: secondaryThemeColor }} />
                <span>
                  <span className="block">{t('subtitle.clearBubblesBefore')}</span>
                  <span className="block text-xs opacity-75">{t('subtitle.clearBubblesBeforeHint')}</span>
                </span>
              </label>
            </div>
            <div className="flex justify-end gap-2 border-t px-6 py-4" style={{ borderColor: uiTheme.border }}>
              <button type="button" onClick={() => setEditModalSubtitleId(null)} className="rounded-xl border px-4 py-2 text-sm" style={{ borderColor: uiTheme.border, backgroundColor: uiTheme.panelBgSubtle, color: uiTheme.textMuted }}>{t('common.cancel')}</button>
              <button type="button" onClick={saveModalEdit} className="rounded-xl px-4 py-2 text-sm text-white" style={{ backgroundColor: secondaryThemeColor }}>{t('subtitle.save')}</button>
            </div>
          </div>
        </Dialog>
      ) : null}
      {speakerModalSubtitle ? (
        <Dialog aria-label={t('subtitle.contextChangeSpeaker')} onClose={() => setSpeakerModalSubtitleId(null)} className="absolute inset-0 z-40 flex items-center justify-center bg-black/55 backdrop-blur-sm p-4">
          <div className="w-full max-w-xl overflow-hidden rounded-[28px] border shadow-2xl" style={{ background: `linear-gradient(180deg, ${uiTheme.panelBgElevated} 0%, ${uiTheme.panelBg} 68%, ${rgba(secondaryThemeColor, isDarkMode ? 0.12 : 0.08)} 100%)`, borderColor: rgba(secondaryThemeColor, isDarkMode ? 0.32 : 0.26), color: uiTheme.text }}>
            <div className="flex items-start justify-between gap-4 border-b px-6 py-5" style={{ borderColor: uiTheme.border, backgroundColor: rgba(themeColor, isDarkMode ? 0.1 : 0.06) }}>
              <div>
                <h3 className="text-xl font-semibold">{t('subtitle.contextChangeSpeaker')}</h3>
                <p className="mt-1 text-sm" style={{ color: uiTheme.textMuted }}>{t('subtitle.contextChangeSpeakerHint')}</p>
              </div>
              <button type="button" onClick={() => setSpeakerModalSubtitleId(null)} className="rounded-full p-2" style={{ backgroundColor: rgba(themeColor, isDarkMode ? 0.16 : 0.08) }}>
                <X size={18} />
              </button>
            </div>
            <div className="space-y-4 px-6 py-6">
              <div className="rounded-2xl border p-3 text-sm" style={{ borderColor: uiTheme.border, backgroundColor: rgba(themeColor, isDarkMode ? 0.08 : 0.04) }}>{speakerModalSubtitle.text}</div>
              <SpeakerPicker
                options={allSpeakerOptions}
                value={modalSpeakerId}
                onChange={setModalSpeakerId}
                accentColor={themeColor}
                theme={uiTheme}
                ariaLabel={t('subtitle.changeSpeaker')}
                buttonClassName="w-full rounded-xl px-3 py-2 text-sm outline-none"
              />
            </div>
            <div className="flex justify-end gap-2 border-t px-6 py-4" style={{ borderColor: uiTheme.border }}>
              <button type="button" onClick={() => setSpeakerModalSubtitleId(null)} className="rounded-xl border px-4 py-2 text-sm" style={{ borderColor: uiTheme.border, backgroundColor: uiTheme.panelBgSubtle, color: uiTheme.textMuted }}>{t('common.cancel')}</button>
              <button type="button" onClick={saveSpeakerModal} className="rounded-xl px-4 py-2 text-sm text-white" style={{ backgroundColor: secondaryThemeColor }}>{t('action.replaceSpeaker')}</button>
            </div>
          </div>
        </Dialog>
      ) : null}
    </div>
  );
});
