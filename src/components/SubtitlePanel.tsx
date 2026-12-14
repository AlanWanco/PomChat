import type { ToastType } from './ui/Toast';
import { Dialog } from './ui/Dialog';
import { hasOpenDialog } from '../utils/dialogStack';
import { TimeInput } from './ui/TimeInput';
import { parseTimeInput } from '../utils/timeInput';
import { FileText, Clock, MousePointer2, Check, Trash2, Search, ChevronUp, ChevronDown, X, List, CheckSquare, Square, Eye, EyeOff, Eraser, LocateFixed } from 'lucide-react';
import { memo, useState, useEffect, useLayoutEffect, useMemo, useRef, useCallback } from 'react';
import { createPortal } from 'react-dom';
import type { SubtitleItem } from '../hooks/useAssSubtitle';
import { translate, type Language } from '../i18n';
import { createThemeTokens, rgba } from '../theme';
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

const colorWithOpacity = (value: string, opacity: number) => {
  if (/^#[0-9a-f]{3,6}$/i.test(value)) {
    return rgba(value, Math.min(1, Math.max(0, opacity)));
  }
  return value;
};

const getSpeakerIndicatorStyle = (speaker: SharedChatSpeaker | undefined) => {
  const style = speaker?.style || {};
  const backgroundColor = style.bgColor || (speaker?.type === 'annotation' ? '#111827' : '#2563eb');
  const borderColor = style.borderColor || '#ffffff';
  const backgroundOpacity = 0.4;
  const borderOpacity = speaker?.type === 'annotation' ? 0.333 : 0.45;
  const shadowSize = Math.max(0, Number(style.shadowSize ?? 1));

  return {
    backgroundColor: colorWithOpacity(backgroundColor, backgroundOpacity),
    color: style.textColor || '#ffffff',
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
  const [inlineEditingId, setInlineEditingId] = useState<string | null>(null);
  const [focusedSubtitleId, setFocusedSubtitleId] = useState<string | null>(null);
  const [editForm, setEditForm] = useState<{ start: string; end: string; text: string; speakerId: string; visible: boolean; clearBubblesBefore: boolean }>({ start: '', end: '', text: '', speakerId: '', visible: true, clearBubblesBefore: false });
  const [searchQuery, setSearchQuery] = useState('');
  const [searchIndex, setSearchIndex] = useState(0);
  const [searchOpen, setSearchOpen] = useState(false);
  const [multiSelectMode, setMultiSelectMode] = useState(false);
  const [selectedSubtitleIds, setSelectedSubtitleIds] = useState<string[]>([]);
  const [lastSelectedSubtitleId, setLastSelectedSubtitleId] = useState<string | null>(null);
  const [autoFollow, setAutoFollow] = useState(true);
  const scrollContainerRef = useRef<HTMLDivElement>(null);
  const compactListRef = useRef<HTMLDivElement>(null);
  const projectPathRef = useRef(projectPath);
  useLayoutEffect(() => {
    projectPathRef.current = projectPath;
  }, [projectPath]);
  const [compactScrollTop, setCompactScrollTop] = useState(0);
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
  const [contextMenu, setContextMenu] = useState<{ subtitle: SubtitleItem; x: number; y: number; selectedIds: string[] } | null>(null);
  const [editModalSubtitleId, setEditModalSubtitleId] = useState<string | null>(null);
  const [speakerModalSubtitleId, setSpeakerModalSubtitleId] = useState<string | null>(null);
  const [modalEditForm, setModalEditForm] = useState<{ start: string; end: string; text: string; visible: boolean; clearBubblesBefore: boolean }>({ start: '', end: '', text: '', visible: true, clearBubblesBefore: false });
  const [modalSpeakerId, setModalSpeakerId] = useState('');
  const editTextareaRef = useRef<HTMLTextAreaElement | null>(null);
  const modalEditTextareaRef = useRef<HTMLTextAreaElement | null>(null);
  const validSelectedSubtitleIds = useMemo(() => {
    const validIdSet = new Set(subtitles.map((sub) => sub.id));
    return selectedSubtitleIds.filter((id) => validIdSet.has(id));
  }, [selectedSubtitleIds, subtitles]);
  const selectedSubtitleIdSet = useMemo(() => new Set(validSelectedSubtitleIds), [validSelectedSubtitleIds]);
  const subtitleIndexMap = useMemo(
    () => new Map(subtitles.map((subtitle, index) => [subtitle.id, index + 1])),
    [subtitles]
  );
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

  useEffect(() => {
    if (!contextMenu) return;
    const handleClose = () => setContextMenu(null);
    const handleEscape = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setContextMenu(null);
      }
    };
    window.addEventListener('click', handleClose);
    window.addEventListener('contextmenu', handleClose);
    window.addEventListener('keydown', handleEscape);
    return () => {
      window.removeEventListener('click', handleClose);
      window.removeEventListener('contextmenu', handleClose);
      window.removeEventListener('keydown', handleEscape);
    };
  }, [contextMenu]);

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

  const compactVisibleStart = Math.max(0, Math.floor(compactScrollTop / COMPACT_ROW_HEIGHT) - 8);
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
    setContextMenu({ subtitle: sub, x: event.clientX, y: event.clientY, selectedIds });
  };

  const openBulkSpeakerModal = (ids = validSelectedSubtitleIds) => {
    if (ids.length === 0 || bulkSpeakerOptions.length === 0) return;
    setContextMenu(null);
    setShowBulkSpeakerPicker(false);
    setBulkSpeakerModalIds(ids);
  };

  const openEditModal = (sub: SubtitleItem) => {
    setContextMenu(null);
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
    setContextMenu(null);
    setFocusedSubtitleId(sub.id);
    setSpeakerModalSubtitleId(sub.id);
    setModalSpeakerId(sub.speakerId);
  };

  const openDurationModal = (sub: SubtitleItem) => {
    setContextMenu(null);
    if (setEditingSub) setEditingSub({ id: sub.id, start: sub.start, end: sub.end, text: sub.text });
  };

  const handleCopySubtitleText = async (sub: SubtitleItem) => {
    setContextMenu(null);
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

  const handleDuplicateSubtitle = (sub: SubtitleItem) => {
    setContextMenu(null);
    void onDuplicateSubtitle(sub.id);
  };

  const handleDeleteOne = (sub: SubtitleItem) => {
    setContextMenu(null);
    void onDeleteSubtitle(sub.id);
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
            label: t('subtitle.contextBulkDelete', { count: contextMenu.selectedIds.length }),
            action: () => {
              setContextMenu(null);
              setPendingBulkAction({ type: 'delete', ids: contextMenu.selectedIds });
            },
          },
          {
            key: 'bulk-show',
            label: t('subtitle.contextBulkShow', { count: contextMenu.selectedIds.length }),
            action: () => {
              setContextMenu(null);
              void onBulkUpdateVisibility(contextMenu.selectedIds, true);
            },
          },
          {
            key: 'bulk-hide',
            label: t('subtitle.contextBulkHide', { count: contextMenu.selectedIds.length }),
            action: () => {
              setContextMenu(null);
              void onBulkUpdateVisibility(contextMenu.selectedIds, false);
            },
          },
          {
            key: 'bulk-speaker',
            label: t('subtitle.contextBulkChangeSpeaker', { count: contextMenu.selectedIds.length }),
            action: () => openBulkSpeakerModal(contextMenu.selectedIds),
          },
          {
            key: 'bulk-snapshot',
            label: t('subtitle.contextBulkSnapshot', { count: contextMenu.selectedIds.length }),
            action: () => {
              setContextMenu(null);
              handleCreateBubbleSnapshot(contextMenu.selectedIds);
            },
          },
        ]
      : [
          { key: 'duplicate', label: t('subtitle.contextDuplicate'), action: () => handleDuplicateSubtitle(contextMenu.subtitle) },
          { key: 'delete', label: t('subtitle.contextDelete'), action: () => handleDeleteOne(contextMenu.subtitle) },
          { key: 'edit', label: t('subtitle.contextEdit'), action: () => openEditModal(contextMenu.subtitle) },
          { key: 'copy-text', label: t('subtitle.contextCopyText'), action: () => { void handleCopySubtitleText(contextMenu.subtitle); } },
          { key: 'speaker', label: t('subtitle.contextChangeSpeaker'), action: () => openSpeakerModal(contextMenu.subtitle) },
          { key: 'clear-bubbles', label: contextMenu.subtitle.clearBubblesBefore ? t('subtitle.clearBubblesBeforeActive') : t('subtitle.clearBubblesBefore'), action: () => { toggleClearBubblesBefore(contextMenu.subtitle); setContextMenu(null); } },
          { key: 'duration', label: t('subtitle.contextAdjustDuration'), action: () => openDurationModal(contextMenu.subtitle) },
        ]
    : [];

  return (
    <div className="h-full flex flex-col overflow-hidden relative" style={{ backgroundColor: uiTheme.panelBg, borderColor: uiTheme.border, color: uiTheme.textMuted }}>
      <div className="p-4 border-b flex items-center justify-between shrink-0" style={{ backgroundColor: uiTheme.panelBgElevated, borderColor: uiTheme.border, color: uiTheme.text }}>
        <h2 className="font-bold flex items-center gap-2 text-sm">
          <FileText size={16} />
          <span className="inline-flex items-center gap-1">
            {t('subtitle.title')}
            <Tooltip content={t('subtitle.titleTip')} placement="bottom" width={288} backgroundColor={isDarkMode ? 'rgba(17, 24, 39, 0.95)' : 'rgba(255, 255, 255, 0.96)'} borderColor={`${secondaryThemeColor}33`} textColor={uiTheme.text}>
              <span className="inline-flex h-4 w-4 cursor-help items-center justify-center rounded-full border text-[0.625rem] font-semibold" style={{ borderColor: `${secondaryThemeColor}66`, color: secondaryThemeColor, backgroundColor: `${secondaryThemeColor}14` }}>?</span>
            </Tooltip>
          </span>
          <button type="button" onClick={() => setSearchOpen((v) => !v)} title={t('subtitle.search')}>
            <Search size={14} style={{ color: secondaryThemeColor }} />
          </button>
          <button
            type="button"
            onClick={() => onCompactModeChange(!compactMode)}
            title={compactMode ? t('subtitle.detailedMode') : t('subtitle.compactMode')}
          >
            <List size={14} style={{ color: compactMode ? themeColor : secondaryThemeColor }} />
          </button>
          <button
            type="button"
            onClick={() => {
              if (multiSelectMode) {
                resetMultiSelectState();
                setMultiSelectMode(false);
                return;
              }
              setMultiSelectMode(true);
            }}
            title={multiSelectMode ? t('subtitle.multiSelectClose') : t('subtitle.multiSelectOpen')}
          >
            <CheckSquare size={14} style={{ color: multiSelectMode ? themeColor : secondaryThemeColor }} />
          </button>
          <button
            type="button"
            onClick={() => {
              if (autoFollow) {
                setAutoFollow(false);
                return;
              }
              setAutoFollow(true);
              if (activeSubId) {
                scrollToSubtitle(activeSubId);
              }
            }}
            title={autoFollow ? t('subtitle.autoFollowOn') : t('subtitle.autoFollowOff')}
          >
            <LocateFixed size={14} style={{ color: autoFollow ? secondaryThemeColor : themeColor, opacity: autoFollow ? 1 : 0.75 }} />
          </button>
        </h2>
        <div className="text-xs opacity-60">{t('subtitle.count', { count: subtitles.length })}</div>
      </div>
      {(searchOpen || multiSelectMode) && <div className="px-3 py-2 border-b flex flex-col gap-2 shrink-0" style={{ backgroundColor: uiTheme.panelBgSubtle, borderColor: uiTheme.border }}>
        {searchOpen && <div className="flex items-center gap-2">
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
          className="flex-1 px-2 py-1 rounded text-xs border focus:outline-none"
          style={{ backgroundColor: uiTheme.inputBg, color: uiTheme.text, borderColor: `${secondaryThemeColor}44` }}
        />
        <button
          type="button"
          disabled={searchMatches.length === 0}
          onClick={() => jumpToSearchMatch(-1)}
          className="p-1 rounded border disabled:opacity-40"
          style={{ borderColor: `${secondaryThemeColor}33`, color: secondaryThemeColor, backgroundColor: `${secondaryThemeColor}12` }}
          title={t('subtitle.searchPrev')}
        >
          <ChevronUp size={14} />
        </button>
        <button
          type="button"
          disabled={searchMatches.length === 0}
          onClick={() => jumpToSearchMatch(1)}
          className="p-1 rounded border disabled:opacity-40"
          style={{ borderColor: `${secondaryThemeColor}33`, color: secondaryThemeColor, backgroundColor: `${secondaryThemeColor}12` }}
          title={t('subtitle.searchNext')}
        >
          <ChevronDown size={14} />
        </button>
        <div className="text-[0.625rem] font-mono min-w-[3rem] text-right" style={{ color: secondaryThemeColor }}>
          {searchMatches.length > 0 ? t('subtitle.searchCount', { current: searchIndex + 1, total: searchMatches.length }) : '0/0'}
        </div>
        </div>}
        {multiSelectMode && <div className="flex items-center gap-2 flex-wrap">
          <button
            type="button"
            onClick={handleSelectAll}
            className="px-2 py-1 rounded border text-[0.625rem]"
            style={{ borderColor: `${secondaryThemeColor}33`, color: secondaryThemeColor, backgroundColor: `${secondaryThemeColor}12` }}
          >
            {t('common.selectAll')}
          </button>
          <button
            type="button"
            onClick={handleClearSelection}
            className="px-2 py-1 rounded border text-[0.625rem]"
            style={{ borderColor: `${secondaryThemeColor}33`, color: secondaryThemeColor, backgroundColor: `${secondaryThemeColor}12` }}
          >
            {t('common.selectNone')}
          </button>
          <div className="text-[0.625rem] font-mono min-w-[3.5rem]" style={{ color: secondaryThemeColor }}>
            {t('subtitle.multiSelectCount', { count: validSelectedSubtitleIds.length })}
          </div>
          <button
            type="button"
            disabled={subtitleSpeakerOptions.length === 0}
            onClick={() => {
              setShowSelectionSpeakerPicker((prev) => !prev);
              setShowBulkSpeakerPicker(false);
            }}
            className="px-2 py-1 rounded border text-[0.625rem] disabled:opacity-40"
            style={{ borderColor: `${secondaryThemeColor}33`, color: secondaryThemeColor, backgroundColor: `${secondaryThemeColor}12` }}
          >
            {t('subtitle.selectSpeaker')}
          </button>
          <button
            type="button"
            disabled={validSelectedSubtitleIds.length === 0 || bulkSpeakerOptions.length === 0}
            onClick={() => {
              setShowBulkSpeakerPicker((prev) => !prev);
              setShowSelectionSpeakerPicker(false);
            }}
            className="px-2 py-1 rounded border text-[0.625rem] disabled:opacity-40"
            style={{ borderColor: `${secondaryThemeColor}33`, color: secondaryThemeColor, backgroundColor: `${secondaryThemeColor}12` }}
          >
            {t('subtitle.bulkChangeSpeaker')}
          </button>
          {showSelectionSpeakerPicker ? (
            <>
              <SpeakerPicker
                options={subtitleSpeakerOptions}
                value={effectiveSelectionSpeakerId}
                onChange={setSelectionSpeakerId}
                accentColor={secondaryThemeColor}
                theme={uiTheme}
                ariaLabel={t('subtitle.selectSpeaker')}
                buttonClassName="px-2 py-1 rounded text-[0.625rem] focus:outline-none"
              />
              <button
                type="button"
                disabled={!effectiveSelectionSpeakerId}
                onClick={handleSelectSpeaker}
                className="px-2 py-1 rounded border text-[0.625rem] disabled:opacity-40"
                style={{ borderColor: `${secondaryThemeColor}33`, color: secondaryThemeColor, backgroundColor: `${secondaryThemeColor}12` }}
              >
                {t('subtitle.selectSpeaker')}
              </button>
            </>
          ) : null}
          {showBulkSpeakerPicker ? (
            <>
              <SpeakerPicker
                options={bulkSpeakerOptions}
                value={effectiveBulkSpeakerId}
                onChange={setBulkSpeakerId}
                accentColor={secondaryThemeColor}
                theme={uiTheme}
                ariaLabel={t('subtitle.bulkChangeSpeaker')}
                buttonClassName="px-2 py-1 rounded text-[0.625rem] focus:outline-none"
              />
              <button
                type="button"
                disabled={validSelectedSubtitleIds.length === 0 || !effectiveBulkSpeakerId}
                onClick={handleApplyBulkSpeaker}
                className="px-2 py-1 rounded border text-[0.625rem] disabled:opacity-40"
                style={{ borderColor: `${secondaryThemeColor}33`, color: secondaryThemeColor, backgroundColor: `${secondaryThemeColor}12` }}
              >
                {t('subtitle.contextBulkChangeSpeaker', { count: validSelectedSubtitleIds.length })}
              </button>
            </>
          ) : null}
        </div>}
      </div>}
      
      <div ref={scrollContainerRef} onWheel={pauseAutoFollowOnUserScroll} onTouchMove={pauseAutoFollowOnUserScroll} className="flex-1 overflow-y-auto p-2 custom-scrollbar space-y-2">
        {compactMode ? (
          <div
            ref={compactListRef}
            className="h-full overflow-y-auto custom-scrollbar rounded-md border"
            style={{ borderColor: `${secondaryThemeColor}33`, backgroundColor: uiTheme.cardBg }}
            onWheel={pauseAutoFollowOnUserScroll}
            onTouchMove={pauseAutoFollowOnUserScroll}
            onScroll={(e) => setCompactScrollTop(e.currentTarget.scrollTop)}
          >
            {subtitles.length === 0 ? (
              <div className="p-8 text-center text-xs opacity-50">{t('subtitle.empty')}</div>
            ) : (
              <div style={{ height: `${compactTotalHeight}px`, position: 'relative' }}>
                <div style={{ transform: `translateY(${compactVisibleStart * COMPACT_ROW_HEIGHT}px)` }}>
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
                        className="w-full text-left px-2 py-1 text-xs border-b transition-colors flex items-center gap-2 cursor-pointer"
                        style={{
                          height: `${COMPACT_ROW_HEIGHT}px`,
                          backgroundColor: isFocused
                            ? `${secondaryThemeColor}${isDarkMode ? '42' : '24'}`
                            : isSelected
                              ? `${secondaryThemeColor}${isDarkMode ? '2C' : '1C'}`
                              : isActive
                                ? `${secondaryThemeColor}${isDarkMode ? '20' : '12'}`
                                : isSearchMatched
                                  ? `${secondaryThemeColor}${isDarkMode ? '16' : '0E'}`
                                  : 'transparent',
                          borderColor: isFocused ? `${secondaryThemeColor}AA` : `${secondaryThemeColor}22`,
                          boxShadow: isFocused ? `0 0 0 1px ${secondaryThemeColor}55, 0 4px 14px ${secondaryThemeColor}24` : undefined,
                          color: uiTheme.text
                        }}
                      >
                        <button
                          type="button"
                          onClick={(event) => toggleSubtitleVisibility(sub, event)}
                          className="shrink-0"
                          title={sub.visible === false ? t('subtitle.showOne') : t('subtitle.hideOne')}
                          style={{ color: sub.visible === false ? uiTheme.textMuted : secondaryThemeColor }}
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
                          style={{ color: sub.clearBubblesBefore ? secondaryThemeColor : uiTheme.textMuted }}
                        >
                          <Eraser size={14} />
                        </button>
                        <span className="shrink-0 font-mono text-[0.625rem] opacity-65">
                          {subtitleIndex}
                        </span>
                        {multiSelectMode ? (
                          <span className="shrink-0" style={{ color: selectedSubtitleIdSet.has(sub.id) ? secondaryThemeColor : uiTheme.textMuted }}>
                            {selectedSubtitleIdSet.has(sub.id) ? <CheckSquare size={14} /> : <Square size={14} />}
                          </span>
                        ) : null}
                        <span className="font-mono opacity-70 shrink-0">{formatTime(sub.start)}</span>
                        <SpeakerPicker
                          options={allSpeakerOptions}
                          value={sub.speakerId}
                          onChange={(speakerId) => changeSubtitleSpeaker(sub, speakerId)}
                          accentColor={secondaryThemeColor}
                          theme={uiTheme}
                          ariaLabel={t('subtitle.changeSpeaker')}
                          buttonClassName="max-w-[8rem] px-1 rounded text-[0.625rem] shrink-0 focus:outline-none cursor-pointer"
                          buttonStyle={getSpeakerIndicatorStyle(speaker)}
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
                          <span className="block truncate opacity-90">{sub.text}</span>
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
                onContextMenu={(e) => openSubtitleContextMenu(sub, e)}
                onClick={(e) => handleSubtitleListClick(sub, e, isInlineEditing)}
                onDoubleClick={(e) => {
                  if (!isInlineEditing && !multiSelectMode) startInlineEdit(sub, e);
                }}
                className={`p-3 rounded-lg border text-xs transition-all duration-200 relative group
                  ${isInlineEditing ? (isDarkMode ? 'bg-gray-800' : 'bg-gray-50') : 
                   isRegionEditing ? (isDarkMode ? 'bg-gray-800 border-green-500 shadow-[0_0_10px_rgba(34,197,94,0.2)]' : 'bg-green-50 border-green-400 shadow-sm') :
                    (isActive ? `cursor-pointer` : `${hoverClass} cursor-pointer`)}
                `}
                style={{
                  contain: 'layout style',
                  ...(isInlineEditing
                    ? { borderColor: `${themeColor}88`, backgroundColor: `${themeColor}${isDarkMode ? '18' : '10'}` }
                    : isFocused
                      ? { borderColor: `${secondaryThemeColor}CC`, backgroundColor: `${secondaryThemeColor}${isDarkMode ? '38' : '20'}`, boxShadow: `0 0 0 2px ${secondaryThemeColor}55, 0 8px 24px ${secondaryThemeColor}28`, opacity: sub.visible === false ? 0.72 : 1 }
                      : isSelected
                        ? { borderColor: `${secondaryThemeColor}88`, backgroundColor: `${secondaryThemeColor}${isDarkMode ? '2A' : '18'}`, boxShadow: `0 4px 16px ${secondaryThemeColor}1C`, opacity: sub.visible === false ? 0.72 : 1 }
                        : currentSearchMatchId === sub.id
                          ? { borderColor: `${secondaryThemeColor}88`, backgroundColor: `${secondaryThemeColor}${isDarkMode ? '18' : '10'}`, boxShadow: `0 6px 18px ${secondaryThemeColor}18`, opacity: sub.visible === false ? 0.62 : 1 }
                          : isActive
                            ? { borderColor: `${themeColor}88`, backgroundColor: `${themeColor}${isDarkMode ? '22' : '14'}`, boxShadow: `0 6px 18px ${secondaryThemeColor}18`, opacity: sub.visible === false ? 0.62 : 1 }
                            : { backgroundColor: uiTheme.cardBg, borderColor: uiTheme.border, opacity: sub.visible === false ? 0.62 : 1 })
                }}
              >
                {!isInlineEditing && (
                  <>
                    <div className="flex justify-between items-center mb-2 opacity-70 relative gap-2">
                      <div className="flex items-center gap-2 min-w-0">
                        {multiSelectMode ? (
                          <button
                            type="button"
                            onClick={(e) => {
                              e.preventDefault();
                              e.stopPropagation();
                              toggleSelectedSubtitle(sub.id, e.shiftKey);
                            }}
                            className="shrink-0"
                            title={t('subtitle.multiSelectToggle')}
                            style={{ color: selectedSubtitleIdSet.has(sub.id) ? secondaryThemeColor : uiTheme.textMuted }}
                          >
                            {selectedSubtitleIdSet.has(sub.id) ? <CheckSquare size={14} /> : <Square size={14} />}
                          </button>
                        ) : null}
                        <div className="flex items-center gap-1 font-mono text-[0.625rem] shrink-0">
                        <Clock size={10} />
                        <span>{formatTime(sub.start)} - {formatTime(sub.end)}</span>
                        </div>
                        <span className="px-1.5 py-0.5 rounded text-[0.625rem] shrink-0" style={{ backgroundColor: `${secondaryThemeColor}14`, color: secondaryThemeColor }}>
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
                          style={isRegionEditing ? { backgroundColor: secondaryThemeColor, borderColor: `${secondaryThemeColor}55`, boxShadow: `0 4px 12px ${secondaryThemeColor}24` } : { backgroundColor: `${secondaryThemeColor}12`, color: secondaryThemeColor, borderColor: `${secondaryThemeColor}33` }}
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
                            style={{ backgroundColor: `${secondaryThemeColor}12`, color: secondaryThemeColor, borderColor: `${secondaryThemeColor}33` }}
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
                        buttonStyle={getSpeakerIndicatorStyle(speaker)}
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
                    <span className="px-1.5 py-0.5 rounded" style={{ backgroundColor: `${secondaryThemeColor}14`, color: secondaryThemeColor }}>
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
          role="menu" aria-label={t('subtitle.title')}
          onKeyDown={event => {
            if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); setContextMenu(null); return; }
            if (event.key === 'Tab') { setContextMenu(null); return; }
            if (!['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(event.key)) return;
            event.preventDefault(); event.stopPropagation();
            const items = Array.from(event.currentTarget.querySelectorAll<HTMLButtonElement>('button'));
            const index = items.indexOf(document.activeElement as HTMLButtonElement);
            const next = event.key === 'Home' ? 0 : event.key === 'End' ? items.length - 1 : (index + (event.key === 'ArrowDown' ? 1 : -1) + items.length) % items.length;
            items[next]?.focus();
          }}
          className="fixed z-[1200] min-w-[12rem] overflow-hidden rounded-2xl border shadow-2xl"
          style={{ left: Math.max(8, Math.min(contextMenu.x, window.innerWidth - 240)), top: Math.max(8, Math.min(contextMenu.y, window.innerHeight - (contextMenu.selectedIds.length > 0 ? 330 : 260))), backgroundColor: uiTheme.panelBgElevated, borderColor: `${secondaryThemeColor}33`, color: uiTheme.text }}
          onClick={(event) => event.stopPropagation()}
        >
          {contextMenuItems.map((item, index) => (
            <button
              role="menuitem" autoFocus={index === 0}
              key={item.key}
              type="button"
              onClick={item.action}
              className="flex w-full items-center px-3 py-2 text-left text-[0.6875rem] transition-colors"
              style={{ borderTop: index === 0 ? 'none' : `1px solid ${uiTheme.border}`, backgroundColor: 'transparent' }}
              onMouseEnter={(event) => {
                event.currentTarget.style.backgroundColor = rgba(themeColor, isDarkMode ? 0.14 : 0.08);
              }}
              onMouseLeave={(event) => {
                event.currentTarget.style.backgroundColor = 'transparent';
              }}
            >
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
