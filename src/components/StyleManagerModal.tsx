import { Toast, type ToastType } from './ui/Toast';
import { handleAvatarError } from '../utils/avatarFallback';
import { ColorPicker } from './ui/ColorPicker';
import { Dialog } from './ui/Dialog';
import { SettingsDialogPanel } from './ui/SettingsDialogPanel';
import { DraftGuard } from './ui/DraftGuard';
import { NameInput } from './ui/NameInput';
import { flushSync } from 'react-dom';
import { NumberInput } from './ui/NumberInput';
import { memo, useState, useEffect, useLayoutEffect, useRef } from 'react';
import { Plus, Trash2, Copy, Save, Sparkles, GripVertical, FolderOpen, ChevronDown, Wrench } from 'lucide-react';
import { translate, type Language } from '../i18n';
import { createThemeTokens, getScrollbarColors, getSecondaryTextColor, rgba } from '../theme';
import { formatFontFamilyValue } from '../fontPresets';
import { Tooltip } from './ui/Tooltip';
import { SpeakerDot } from './SpeakerPicker';
import type { SpeakerConfig, FontPreset, SpeakerStyle } from '../remotion/types';
import { captureTextInsertion, insertTextUndoably } from '../utils/undoableTextInput';

type SpeakerPresetPayload = {
  style: SpeakerStyle;
  avatar?: string;
  side?: SpeakerConfig['side'];
  name?: string;
  [key: string]: unknown;
};

type SpeakerPresetCollection = Record<string, SpeakerPresetPayload>;
type StyleEditorData = SpeakerStyle & { annotationStyle?: boolean };
type StyleUpdateValue = string | number | boolean;
type StyleEditorUpdate = (key: keyof SpeakerStyle, value: StyleUpdateValue) => void;

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function normalizePresetPayload(value: unknown): SpeakerPresetPayload | null {
  if (!isRecord(value)) return null;
  const hasPayloadStyle = Object.prototype.hasOwnProperty.call(value, 'style');
  const style = hasPayloadStyle ? value.style : value;
  if (!isRecord(style)) return null;

  const payload: SpeakerPresetPayload = { ...value, style: style as SpeakerStyle };
  if (!hasPayloadStyle) {
    payload.avatar = '';
    payload.side = 'left';
  } else {
    if (typeof value.avatar === 'string') payload.avatar = value.avatar;
    else delete payload.avatar;
    if (value.side === 'left' || value.side === 'right' || value.side === 'center') payload.side = value.side;
    else delete payload.side;
  }
  return payload;
}

function normalizePresetCollection(value?: Record<string, unknown>): SpeakerPresetCollection {
  const result: SpeakerPresetCollection = {};
  Object.entries(value || {}).forEach(([name, preset]) => {
    const normalized = normalizePresetPayload(preset);
    if (normalized) result[name] = normalized;
  });
  return result;
}

const FONT_OPTIONS = [
  { label: 'System UI', value: 'system-ui' },
  { label: 'Segoe UI', value: '"Segoe UI", sans-serif' },
  { label: 'PingFang SC', value: '"PingFang SC", "Microsoft YaHei", sans-serif' },
  { label: 'Microsoft YaHei', value: '"Microsoft YaHei", sans-serif' },
  { label: 'Noto Sans SC', value: '"Noto Sans SC", "PingFang SC", sans-serif' },
  { label: 'Helvetica Neue', value: '"Helvetica Neue", Helvetica, Arial, sans-serif' },
  { label: 'Arial', value: 'Arial, sans-serif' },
  { label: 'Georgia', value: 'Georgia, serif' },
  { label: 'Times New Roman', value: '"Times New Roman", Times, serif' },
  { label: 'JetBrains Mono', value: '"JetBrains Mono", "SFMono-Regular", Menlo, monospace' },
  { label: 'Monospace UI', value: 'ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace' }
];


const formatBubbleShadow = (shadowSize: number) => {
  if (shadowSize <= 0) {
    return 'none';
  }
  return `0 ${Math.round(shadowSize * 0.35)}px ${shadowSize}px rgba(15, 23, 42, 0.24)`;
};

const COLLAPSED_SECTIONS_STORAGE_KEY = 'pomchat.styleManagerCollapsed';
const DEFAULT_COLLAPSED_SECTIONS = ['basic', 'typography', 'name', 'colors', 'border', 'layout', 'position', 'animation', 'bubble'];

const loadCollapsedSections = (): Set<string> => {
  try {
    const raw = typeof localStorage !== 'undefined' ? localStorage.getItem(COLLAPSED_SECTIONS_STORAGE_KEY) : null;
    if (raw) {
      const arr = JSON.parse(raw);
      if (Array.isArray(arr)) return new Set(arr);
    }
  } catch { /* ignore */ }
  return new Set(DEFAULT_COLLAPSED_SECTIONS);
};

function CollapsibleSection({ title, collapsed, onToggle, sectionStyle, chevronColor, children }: {
  title: React.ReactNode;
  collapsed: boolean;
  onToggle: () => void;
  sectionStyle: React.CSSProperties;
  chevronColor: string;
  children: React.ReactNode;
}) {
  return (
    <div className="rounded-xl border overflow-hidden" style={sectionStyle}>
      <button type="button" aria-expanded={!collapsed} className="w-full flex items-center justify-between gap-2 px-3 py-2 cursor-pointer select-none border-b" style={{ borderColor: sectionStyle.borderColor as string }} onClick={onToggle}>
        <span className="text-xs font-semibold opacity-80">{title}</span>
        <ChevronDown size={14} className={`transition-transform duration-150 shrink-0 ${collapsed ? '' : 'rotate-180'}`} style={{ color: chevronColor }} />
      </button>
      {!collapsed && <div className="p-3 space-y-2">{children}</div>}
    </div>
  );
}

interface StyleManagerModalProps {
  isOpen: boolean;
  language: Language;
  isDarkMode: boolean;
  themeColor: string;
  secondaryThemeColor: string;
  speakers: Record<string, SpeakerConfig>;
  fontPresets?: Record<string, FontPreset>;
  speakerPresets?: Record<string, unknown>;
  annotationPresets?: Record<string, unknown>;
  projectPath?: string;
  projectIdentity?: string;
  projectAssetsCacheEnabled?: boolean;
  initialPresetName?: string | null;
  onSelectImage?: () => Promise<string | null>;
  subtitleSpeakerIds?: string[];
  onSave: (speakers: Record<string, SpeakerConfig>, presets?: SpeakerPresetCollection, annotations?: SpeakerPresetCollection, reassignments?: Record<string, string>) => void | Promise<void>;
  onSpeakerPresetsChange?: (presets: SpeakerPresetCollection) => void;
  onAnnotationPresetsChange?: (presets: SpeakerPresetCollection) => void;
  onClose: () => void;
}

const DEFAULT_SPEAKER: SpeakerConfig = {
  name: '', avatar: '', side: 'left', type: 'speaker',
  style: {
    bgColor: '#2563eb', textColor: '#ffffff', nameColor: '#ffffff',
    nameStrokeWidth: 0, nameStrokeColor: '#000000', borderRadius: 28,
    opacity: 0.9, borderWidth: 0, avatarBorderColor: '#ffffff', avatarBorderWidth: 4,
    borderColor: '#ffffff', borderOpacity: 1, margin: 14,
    paddingX: 20, paddingY: 12, shadowSize: 1,
    fontFamily: 'system-ui', fontSize: 30, fontWeight: 'normal',
    animationStyle: 'rise',
  },
};

export const StyleManagerModal = memo(function StyleManagerModal({ isOpen, language, isDarkMode, themeColor, secondaryThemeColor, speakers, fontPresets, speakerPresets, annotationPresets, projectPath, projectIdentity, projectAssetsCacheEnabled, initialPresetName, onSelectImage, onSave, onClose, subtitleSpeakerIds = [] }: StyleManagerModalProps) {
  const t = (key: string, vars?: Record<string, string | number>) => translate(language, key, vars);
  const uiTheme = createThemeTokens(themeColor, isDarkMode);
  const secondaryTextColor = getSecondaryTextColor(secondaryThemeColor, isDarkMode);
  const scrollbarColors = getScrollbarColors(secondaryTextColor, isDarkMode);
  const currentProjectIdentity = projectIdentity || projectPath || '';
  const projectIdentityRef = useRef(currentProjectIdentity);
  useLayoutEffect(() => {
    projectIdentityRef.current = currentProjectIdentity;
  }, [currentProjectIdentity]);
  const [localSpeakers, setLocalSpeakers] = useState<Record<string, SpeakerConfig>>(() => structuredClone(speakers || {}));
  const [selectedIds, setSelectedIds] = useState<Set<string>>(() => new Set());
  const [editingSpeakerId, setEditingSpeakerId] = useState<string | null>(() => null);
  const [leftTab, setLeftTab] = useState<'speakers' | 'presets' | 'annotations'>(() => initialPresetName ? 'presets' : 'speakers');
  const [localPresets, setLocalPresets] = useState<SpeakerPresetCollection>(() => normalizePresetCollection(speakerPresets));
  const localSpeakersRef = useRef(localSpeakers);
  const localPresetsRef = useRef(localPresets);
  useLayoutEffect(() => {
    localSpeakersRef.current = localSpeakers;
    localPresetsRef.current = localPresets;
  }, [localPresets, localSpeakers]);
  const [selectedPresetIds, setSelectedPresetIds] = useState<Set<string>>(() => new Set(initialPresetName ? [initialPresetName] : []));
  const [editingPresetName, setEditingPresetName] = useState<string | null>(() => initialPresetName || null);
  const [speakersDirty, setSpeakersDirty] = useState(false);
  const [presetsDirty, setPresetsDirty] = useState(false);
  const [presetSavePromptOpen, setPresetSavePromptOpen] = useState(false);
  const [presetSaveDraft, setPresetSaveDraft] = useState('');
  const [localAnnotationPresets, setLocalAnnotationPresets] = useState<SpeakerPresetCollection>(() => normalizePresetCollection(annotationPresets));
  const [editingAnnotPresetName, setEditingAnnotPresetName] = useState<string | null>(null);
  const [selectedAnnotPresetIds, setSelectedAnnotPresetIds] = useState<Set<string>>(new Set());
  const [annotPresetsDirty, setAnnotPresetsDirty] = useState(false);
  type DragItem = { id: string; type: 'speaker' | 'preset' | 'annotPreset' };
  const dragRef = useRef<DragItem | null>(null);
  const [dragOverSpeakerId, setDragOverSpeakerId] = useState<string | null>(null);
  const [dragOverPresetName, setDragOverPresetName] = useState<string | null>(null);
  const [collapsedSections, setCollapsedSections] = useState<Set<string>>(() => loadCollapsedSections());
  const [closePrompt, setClosePrompt] = useState(false);
  const [nameDirty, setNameDirty] = useState(false);
  const nameCommitRef = useRef<(() => boolean) | null>(null);
  const annotationPresetsRef = useRef(localAnnotationPresets);
  useLayoutEffect(() => { annotationPresetsRef.current = localAnnotationPresets; }, [localAnnotationPresets]);
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState('');
  const [reassignments, setReassignments] = useState<Record<string, string>>({});
  const [deletePrompt, setDeletePrompt] = useState<string[] | null>(null);
  const [replacement, setReplacement] = useState('');
  const [savedState, setSavedState] = useState(() => JSON.stringify([localSpeakers, localPresets, localAnnotationPresets]));
  const dirty = nameDirty || savedState !== JSON.stringify([localSpeakers, localPresets, localAnnotationPresets]);
  const requestClose = () => { if (saving) return; if (dirty) setClosePrompt(true); else onClose(); };
  const saveAll = async (close = false) => {
    if (saving) return;
    let nameValid = true;
    flushSync(() => { nameValid = nameCommitRef.current?.() ?? !nameDirty; });
    if (!nameValid) { setSaveError(t('input.namePending')); return; }
    setSaving(true); setSaveError('');
    try {
      const snapshot = [localSpeakersRef.current, localPresetsRef.current, annotationPresetsRef.current] as const;
      await onSave(...snapshot, reassignments);
      setSavedState(JSON.stringify(snapshot));
      setSpeakersDirty(false); setPresetsDirty(false); setAnnotPresetsDirty(false); setReassignments({});
      setClosePrompt(false);
      if (close) onClose();
    } catch (error) { setSaveError(String(error)); }
    finally { setSaving(false); }
  };
  const confirmOverwrite = (name: string, annotation = false) => {
    const collection = annotation ? localAnnotationPresets : localPresets;
    if (!Object.hasOwn(collection, name)) return true;
    const affected = Object.entries(localSpeakers).filter(([, speaker]) => speaker.preset === name && (annotation ? speaker.type === 'annotation' : speaker.type !== 'annotation')).map(([id, speaker]) => speaker.name || id);
    return window.confirm(t('preset.overwrite', { name, speakers: affected.join(', ') || '—' }));
  };
  const [toastMsg, setToast] = useState<{ message: string; type: ToastType } | null>(null);
  const setToastMsg = (message: string, type: ToastType = 'info') => setToast({ message, type });

  useEffect(() => {
    if (!toastMsg) return;
    const timer = window.setTimeout(() => setToast(null), 3000);
    return () => window.clearTimeout(timer);
  }, [toastMsg]);

  useEffect(() => {
    try {
      localStorage.setItem(COLLAPSED_SECTIONS_STORAGE_KEY, JSON.stringify(Array.from(collapsedSections)));
    } catch { /* ignore */ }
  }, [collapsedSections]);

  if (!isOpen) return null;

  const editingSpeaker = editingSpeakerId ? localSpeakers[editingSpeakerId] : null;
  const editingPreset = editingPresetName ? localPresets[editingPresetName] : null;
  const ic = isDarkMode ? 'bg-gray-800 border-gray-700 text-white' : 'bg-white border-gray-200 text-gray-900';

  const handleAdd = () => {
    let key = 'S'; for (let i = 0; i < 99; i++) { key = i === 0 ? 'S' : `S_${i + 1}`; if (!localSpeakers[key]) break; }
    setLocalSpeakers({ ...localSpeakers, [key]: {
      name: t('defaults.speakerName', { id: key }),
      avatar: `https://api.dicebear.com/7.x/adventurer/svg?seed=${key}`,
      side: 'left',
      type: 'speaker',
      style: { bgColor: "#6b7280", textColor: "#ffffff", nameColor: "#ffffff", nameStrokeWidth: 0, nameStrokeColor: "#000000", borderRadius: 28, opacity: 0.9, borderWidth: 0, avatarBorderColor: "#ffffff", avatarBorderWidth: 4, borderColor: "#ffffff", borderOpacity: 1.0, margin: 14, paddingX: 20, paddingY: 12, shadowSize: 1, fontFamily: 'system-ui', fontSize: 30, fontWeight: 'normal', animationStyle: 'rise' }
    } });
    setEditingSpeakerId(key);
    setSelectedIds(new Set([key]));
    setSpeakersDirty(true);
  };
  const deleteSpeakers = (ids: string[], target?: string) => {
    const next = { ...localSpeakers }; ids.forEach(id => delete next[id]);
    if (target) setReassignments(previous => Object.fromEntries([
      ...Object.entries(previous).map(([id, to]) => [id, ids.includes(to) ? target : to]),
      ...ids.map(id => [id, target]),
    ]));
    setLocalSpeakers(next); setSelectedIds(new Set());
    if (editingSpeakerId && ids.includes(editingSpeakerId)) setEditingSpeakerId(null);
    setSpeakersDirty(true); setDeletePrompt(null);
  };
  const handleDelete = () => {
    const ids = [...selectedIds].filter(id => localSpeakers[id]?.type !== 'annotation' && id !== 'ANNOTATION');
    if (!ids.length) return;
    const remaining = Object.keys(localSpeakers).filter(id => !ids.includes(id) && id !== 'ANNOTATION' && localSpeakers[id].type !== 'annotation');
    if (!remaining.length) { setToastMsg(t('speakers.keepOne'), 'warning'); return; }
    if (subtitleSpeakerIds.some(id => ids.includes(reassignments[id] || id))) {
      setReplacement(remaining[0]); setDeletePrompt(ids);
    } else deleteSpeakers(ids);
  };
  const handleDuplicate = () => {
    if (selectedIds.size === 0) return; const next = { ...localSpeakers };
    selectedIds.forEach((id) => { let ck = `${id}_copy`; let c = 1; while (next[ck]) { c++; ck = `${id}_copy${c}`; } next[ck] = JSON.parse(JSON.stringify(localSpeakers[id])); if (next[ck].name) next[ck].name = `${next[ck].name} (copy)`; });
    setLocalSpeakers(next);
    setSpeakersDirty(true);
  };
  const handlePresetDelete = () => {
    if (selectedPresetIds.size === 0) return;
    const next = { ...localPresets }; selectedPresetIds.forEach((id) => delete next[id]);
    setLocalPresets(next);
    setSelectedPresetIds(new Set());
    if (editingPresetName && selectedPresetIds.has(editingPresetName)) setEditingPresetName(null);
    setLocalSpeakers((p) => {
      let changed = false;
      const spkNext = { ...p };
      Object.entries(p).forEach(([id, spk]) => {
        if (id !== 'ANNOTATION' && spk.type !== 'annotation' && spk.preset && selectedPresetIds.has(spk.preset)) {
          spkNext[id] = { ...spk, preset: '', lockPreset: false };
          changed = true;
        }
      });
      return changed ? spkNext : p;
    });
    setPresetsDirty(true);
    setSpeakersDirty(true);
  };
  const handleSaveSpeakerAsPreset = () => {
    const speaker = editingSpeaker;
    if (!speaker) return;
    const name = presetSaveDraft.trim() || `${speaker.name || editingSpeakerId || 'speaker'} preset`;
    if (!confirmOverwrite(name)) return;
    const next = { ...localPresets, [name]: { style: JSON.parse(JSON.stringify(speaker.style || {})), avatar: speaker.avatar || '', side: speaker.side || 'left' } };
    setLocalPresets(next);
    setPresetsDirty(true);
    // 覆盖已有预设时，也必须立即把新值传播给仍锁定该预设的说话人。
    propagatePresetToLockedSpeakers(name, next[name]);
    setPresetSavePromptOpen(false);
    setPresetSaveDraft('');
  };
  const handleRenamePreset = (oldName: string, rawNewName: string) => {
    const newName = rawNewName.trim();
    if (!newName || !localPresets[oldName]) return false;
    if (newName === oldName) return true;
    if (!confirmOverwrite(newName)) return false;

    const nextPresets = { ...localPresets };
    const preset = nextPresets[oldName];
    delete nextPresets[oldName];
    nextPresets[newName] = preset;

    const nextSpeakers = { ...localSpeakers };
    let speakersChanged = false;
    Object.entries(localSpeakers).forEach(([id, speaker]) => {
      if (id === 'ANNOTATION' || speaker.type === 'annotation') return;
      if (speaker.preset === oldName) {
        nextSpeakers[id] = { ...speaker, preset: newName };
        speakersChanged = true;
        return;
      }
      // 若目标名称已存在，重命名会覆盖目标预设；目标预设的锁定使用者也要同步新内容。
      if (speaker.preset === newName && speaker.lockPreset === true) {
        nextSpeakers[id] = applyPresetPayload(speaker, preset);
        speakersChanged = true;
      }
    });

    setLocalPresets(nextPresets);
    setEditingPresetName(newName);
    setSelectedPresetIds(new Set([newName]));
    setPresetsDirty(true);
    if (speakersChanged) {
      setLocalSpeakers(nextSpeakers);
      setSpeakersDirty(true);
    }
    return true;
  };
  const jumpToPreset = () => {
    const name = editingSpeaker?.preset;
    if (!name) return;
    setLeftTab('presets');
    setEditingPresetName(name);
    setSelectedPresetIds(new Set([name]));
  };
  const handlePersistAllPresetAvatars = async () => {
    const expectedProjectIdentity = projectIdentityRef.current;
    const electron = window.electron;
    if (!electron) {
      setToastMsg(t('preset.persistDesktopOnly') || '仅桌面端支持持久化头像');
      return;
    }
    const entries = Object.entries(localPresetsRef.current).map(([name, preset]) => ({ name, preset, avatar: preset?.avatar }));
    if (entries.length === 0) {
      setToastMsg(t('preset.persistNoPresets') || '暂无预设');
      return;
    }
    const persistedAvatars = new Map<string, { source: string; value: string }>();
    let failedCount = 0;
    for (const { name, preset, avatar } of entries) {
      if (projectIdentityRef.current !== expectedProjectIdentity) return;
      if (!avatar || !avatar.trim()) continue;
      try {
        const result = await electron.persistPresetAvatar({ value: avatar, projectFilePath: projectPath || null, preferredName: preset?.name || name });
        if (projectIdentityRef.current !== expectedProjectIdentity) return;
        if (result && result !== avatar) {
          persistedAvatars.set(name, { source: avatar, value: result });
        }
      } catch {
        failedCount += 1;
      }
    }
    if (projectIdentityRef.current !== expectedProjectIdentity) return;

    const currentPresets = localPresetsRef.current;
    const next = { ...currentPresets };
    let changedCount = 0;
    persistedAvatars.forEach(({ source, value }, name) => {
      const current = currentPresets[name];
      // 不覆盖持久化期间用户对同一预设头像做出的新编辑。
      if (!current || current.avatar !== source) return;
      next[name] = { ...current, avatar: value };
      changedCount += 1;
    });

    if (changedCount > 0) {
      const currentSpeakers = localSpeakersRef.current;
      let nextSpeakers = currentSpeakers;
      let speakersChanged = false;
      const spkNext = { ...currentSpeakers };
      Object.entries(currentSpeakers).forEach(([id, spk]) => {
        if (spk?.lockPreset !== true || !spk?.preset) return;
        const payload = next[spk.preset];
        if (!payload) return;
        spkNext[id] = applyPresetPayload(spk, payload);
        speakersChanged = true;
      });
      if (speakersChanged) nextSpeakers = spkNext;
      setLocalPresets(next);
      setLocalSpeakers(nextSpeakers);
      setPresetsDirty(true);
      setSpeakersDirty(true);
      setToastMsg(t('preset.persistAllDone', { count: changedCount }) + (failedCount > 0 ? ` / ${t('preset.persistFailed') || '持久化失败'} ${failedCount}` : ''));
    } else {
      setToastMsg(t('preset.persistNoChanges') || '预设头像均已持久化，无需处理');
    }
  };
  const toggleSelect = (id: string) => {
    setSelectedIds((previous) => {
      const next = new Set(previous);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };
  const togglePresetSelect = (name: string) => {
    setSelectedPresetIds((previous) => {
      const next = new Set(previous);
      if (next.has(name)) next.delete(name);
      else next.add(name);
      return next;
    });
  };
  const updateSpeaker = (id: string, u: (s: SpeakerConfig) => SpeakerConfig, keepPreset?: boolean) => { setLocalSpeakers((p) => { const updated = u(p[id]); return { ...p, [id]: keepPreset ? updated : { ...updated, preset: '' } }; }); setSpeakersDirty(true); };
  const updateStyle = (id: string, key: keyof SpeakerStyle, value: StyleUpdateValue) => {
    setLocalSpeakers((previous) => ({
      ...previous,
      [id]: { ...previous[id], preset: '', style: { ...(previous[id]?.style || {}), [key]: value } },
    }));
    setSpeakersDirty(true);
  };
  const updatePreset = (name: string, updater: (preset: SpeakerPresetPayload) => SpeakerPresetPayload) => {
    const current = localPresets[name];
    if (!current) return;
    const updated = updater(current);
    const next = { ...localPresets, [name]: updated };
    setLocalPresets(next);
    setPresetsDirty(true);
    propagatePresetToLockedSpeakers(name, updated);
  };
  const updatePresetStyle = (name: string, key: keyof SpeakerStyle, value: StyleUpdateValue) => {
    updatePreset(name, (preset) => ({
      ...preset,
      style: { ...(preset.style || {}), [key]: value },
    }));
  };
  const updatePresetField = (name: string, key: 'avatar' | 'side', value: string) => {
    updatePreset(name, (preset) => key === 'side'
      ? { ...preset, side: value as SpeakerConfig['side'] }
      : { ...preset, avatar: value });
  };
  const swapPresetBackgroundAndText = (name: string) => {
    updatePreset(name, (preset) => {
      const style = preset?.style || {};
      const bg = style.bgColor || '#2563eb';
      const text = style.textColor || '#ffffff';
      return {
        ...preset,
        style: { ...style, bgColor: text, textColor: bg },
      };
    });
  };
  const propagatePresetToLockedSpeakers = (name: string, preset: SpeakerPresetPayload) => {
    if (!name) return;
    const payload = preset;
    if (!Object.values(localSpeakers).some((speaker) => speaker.preset === name && speaker.lockPreset === true)) {
      return;
    }
    setLocalSpeakers((previous) => {
      let changed = false;
      const nextSpeakers = { ...previous };
      Object.entries(previous).forEach(([id, speaker]) => {
        if (id === 'ANNOTATION' || speaker.type === 'annotation' || speaker.preset !== name || speaker.lockPreset !== true) return;
        nextSpeakers[id] = applyPresetPayload(speaker, payload);
        changed = true;
      });
      return changed ? nextSpeakers : previous;
    });
    setSpeakersDirty(true);
  };

  const applyPresetPayload = (speaker: SpeakerConfig, payload: SpeakerPresetPayload): SpeakerConfig => ({
    ...speaker,
    avatar: Object.prototype.hasOwnProperty.call(payload, 'avatar') ? (payload.avatar || '') : speaker.avatar,
    side: Object.prototype.hasOwnProperty.call(payload, 'side') ? (payload.side || 'left') : (speaker.side || 'left'),
    style: { ...(speaker.style || {}), ...(payload.style || {}) },
  });

  const toggleSpeakerPresetLock = (id: string) => {
    updateSpeaker(id, (speaker) => {
      const nextLocked = speaker.lockPreset !== true;
      if (!nextLocked || !speaker.preset) {
        return { ...speaker, lockPreset: nextLocked };
      }
      const preset = localPresets[speaker.preset];
      if (!preset) {
        return { ...speaker, lockPreset: nextLocked };
      }
      return {
        ...applyPresetPayload(speaker, preset),
        lockPreset: true,
      };
    }, true);
  };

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
      if (filePath && matchesAcceptedExtension(filePath, extensions)) return filePath;
    }
    const text = event.clipboardData?.getData('text/plain')?.trim() || '';
    if (text && matchesAcceptedExtension(text, extensions)) return text.replace(/^['"]|['"]$/g, '');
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
    const cachedPath = await electron.saveClipboardImageToCache({ bytes: Array.from(new Uint8Array(arrayBuffer)), contentType: file.type, preferredName: file.name });
    return projectIdentityRef.current === expectedProjectIdentity ? (cachedPath || '') : '';
  };
  const createImageAwarePathPasteHandler = (extensions: string[], targetOwner: string) => {
    return (event: React.ClipboardEvent<HTMLInputElement>) => {
      const textOrFilePath = extractClipboardFilePath(event, extensions);
      const imageItem = Array.from(event.clipboardData?.items || []).find((item) => item.kind === 'file' && item.type.startsWith('image/'));
      const file = imageItem?.getAsFile();
      if (!textOrFilePath && (!file || !window.electron)) return;

      const insertion = captureTextInsertion(event.currentTarget);
      const expectedProjectIdentity = projectIdentityRef.current;
      const expectedTargetOwner = targetOwner;
      event.preventDefault();
      if (textOrFilePath) {
        insertTextUndoably(insertion, textOrFilePath, { replaceAll: true });
        return;
      }

      void (async () => {
        const cachedImagePath = await saveClipboardImageToCache(file!, expectedProjectIdentity);
        if (
          !cachedImagePath
          || projectIdentityRef.current !== expectedProjectIdentity
          || insertion.target.dataset.pasteOwner !== expectedTargetOwner
        ) return;
        insertTextUndoably(insertion, cachedImagePath, { replaceAll: true, abortIfChanged: true, abortIfFocusChanged: true });
      })();
    };
  };

  const handleBrowseFile = async (): Promise<string | null> => {
    if (onSelectImage) return onSelectImage();
    const electron = window.electron; if (!electron) return null;
    try {
      const res = await electron.showOpenDialog({
        title: t('project.selectLocalImage'),
        filters: [{ name: t('dialog.filterMedia') || 'Media', extensions: ['png', 'jpg', 'jpeg', 'webp', 'gif', 'mp4', 'webm', 'mov', 'mkv'] }],
        properties: ['openFile']
      });
      if (!res.canceled && res.filePaths.length > 0) return res.filePaths[0];
    } catch { /* ignore */ }
    return null;
  };

  const toFsPreviewPath = (localPath: string) => {
    const normalized = localPath.replace(/\\/g, '/');
    if (/^[a-zA-Z]:\//.test(normalized)) {
      const [drive, ...segments] = normalized.split('/');
      return `/@fs/${drive}/${segments.map((s) => encodeURIComponent(s)).join('/')}`;
    }
    if (normalized.startsWith('//')) {
      const [host, ...segments] = normalized.replace(/^\/\//, '').split('/');
      return `/@fs//${host}/${segments.map((s) => encodeURIComponent(s)).join('/')}`;
    }
    const segments = normalized.split('/');
    return `/@fs${segments.map((s, i) => (i === 0 ? s : `/${encodeURIComponent(s)}`)).join('')}`;
  };

  const resolveAssetPathAgainstProject = (value: string | undefined, baseProjectFilePath: string | null | undefined): string | undefined => {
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
        if (!segment || segment === '.') return;
        if (segment === '..') {
          if (baseSegments.length > 1 || !/^[a-zA-Z]:$/.test(baseSegments[0] || '')) baseSegments.pop();
          return;
        }
        baseSegments.push(segment);
      });
      return baseSegments.join('/');
    } catch { return trimmed; }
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

  const resolveLocalPreviewPath = (path: string | undefined): string | undefined => {
    if (!path) return path;
    const trimmed = path.trim();
    if (!trimmed) return undefined;
    const useFilePreviewPath = typeof window !== 'undefined' && Boolean(window.electron);
    const resolveAbs = (p: string) => useFilePreviewPath ? toFilePreviewPath(p) : toFsPreviewPath(p);
    if (/^(https?:)?\/\//i.test(trimmed) || trimmed.startsWith('data:') || trimmed.startsWith('blob:')) return trimmed;
    if (trimmed.startsWith('file://')) {
      try {
        const url = new URL(trimmed);
        const host = url.host ? `//${url.host}` : '';
        const pathname = decodeURIComponent(url.pathname);
        const normalizedPath = /^\/[a-zA-Z]:\//.test(pathname) ? pathname.slice(1) : pathname;
        return resolveAbs(`${host}${normalizedPath}`);
      } catch {
        return resolveAbs(trimmed.replace(/^file:\/\/?/, '/'));
      }
    }
    if (/^www\./i.test(trimmed)) return `https://${trimmed}`;
    if (/^[a-zA-Z]:[\\/]/.test(trimmed) || trimmed.startsWith('\\\\')) return resolveAbs(trimmed);
    if (trimmed.startsWith('/') && !trimmed.startsWith('/projects/') && !trimmed.startsWith('/assets/')) return resolveAbs(trimmed);
    if (trimmed.startsWith('/')) return trimmed;
    const resolved = resolveAssetPathAgainstProject(trimmed, projectPath);
    if (resolved && resolved !== trimmed) return resolveAbs(resolved);
    return `/${trimmed}`;
  };

  const renderFontField = (updateFn: StyleEditorUpdate, value: string | undefined, disabled?: boolean) => {
    const presetEntries = Object.entries(fontPresets || {});
    const fontPresetOptions = presetEntries.map(([id_, p]) => ({
      label: `${t('fontPresets.optionPrefix')} ${p.name}`,
      value: formatFontFamilyValue(p.family),
      id: id_,
    }));
    const combinedFontOptions = [...fontPresetOptions, ...FONT_OPTIONS];
    const isKnownValue = combinedFontOptions.some((f) => f.value === (value || ''));
    return (
      <div className="space-y-1.5" style={{ opacity: disabled ? 0.5 : 1 }}>
        <select disabled={disabled} value={isKnownValue ? value : ''} onChange={(e) => { if (e.target.value) updateFn('fontFamily', e.target.value); }}
          className={`w-full border rounded px-2 py-1 text-xs focus:outline-none ${ic}`} style={{ backgroundColor: uiTheme.inputBg, borderColor: uiTheme.border, color: uiTheme.text }}>
          <option value="">{t('speakers.fontPreset')}</option>
          {fontPresetOptions.length > 0 && (
            <optgroup label={t('fontPresets.title')}>
              {fontPresetOptions.map((f) => <option key={f.id} value={f.value}>{f.label}</option>)}
            </optgroup>
          )}
          <optgroup label={t('fontPresets.systemFonts')}>
            {FONT_OPTIONS.map((f) => <option key={f.value} value={f.value}>{f.label}</option>)}
          </optgroup>
        </select>
        <input type="text" disabled={disabled} placeholder={t('speakers.fontPlaceholder')} value={value || ''} onChange={(e) => updateFn('fontFamily', e.target.value)}
          title={t('speakers.fontTitle')} className={`w-full border rounded px-2 py-1 text-xs focus:outline-none ${ic}`} style={{ backgroundColor: uiTheme.inputBg, borderColor: uiTheme.border, color: uiTheme.text }} />
        <div className="text-[0.625rem] opacity-55 leading-relaxed" title={t('speakers.fontHelpTitle')}>{t('speakers.fontHelp')}</div>
      </div>
    );
  };
  const renderColor = (updateFn: StyleEditorUpdate, key: keyof SpeakerStyle, value: string | undefined, disabled?: boolean) => (
    <div className="flex items-center gap-2 rounded px-2 py-1.5" style={{ backgroundColor: uiTheme.panelBgSubtle, opacity: disabled ? 0.5 : 1 }}>
      <ColorPicker disabled={disabled} theme={uiTheme} language={language} value={value || '#000000'} onChange={next => updateFn(key, next)} />
      <input type="text" disabled={disabled} value={(value || '').toUpperCase()} onChange={(e) => updateFn(key, e.target.value)}
        onBlur={(e) => { const v = e.target.value.trim(); if (/^#([0-9A-Fa-f]{3}|[0-9A-Fa-f]{6}|[0-9A-Fa-f]{8})$/.test(v)) updateFn(key, v.toUpperCase()); }}
        placeholder="#RRGGBB / #RRGGBBAA" className={`w-full rounded border px-2 py-1 text-[0.6875rem] font-mono focus:outline-none ${ic}`}
        style={{ backgroundColor: uiTheme.inputBg, borderColor: uiTheme.border, color: uiTheme.text }} />
    </div>
  );
  const renderNum = (updateFn: StyleEditorUpdate, key: keyof SpeakerStyle, value: number | undefined, min?: number, max?: number, step?: number, disabled?: boolean) => {
    return <NumberInput language={language} value={value ?? 0} min={min ?? 0} max={max} step={step} disabled={disabled}
      onValueChange={(next) => updateFn(key, next)} aria-label={String(key)}
      className={`w-full border rounded px-2 py-1 pr-8 text-xs ${ic}`}
      style={{ backgroundColor: uiTheme.inputBg, borderColor: uiTheme.border, color: uiTheme.text }} />;
  };
  const renderToggle = (updateFn: StyleEditorUpdate, key: keyof SpeakerStyle, value: boolean, disabled?: boolean) => (
    <button
      type="button"
      disabled={disabled}
      aria-pressed={value}
      data-toggle-key={String(key)}
      onClick={() => updateFn(key, !value)}
      className="w-full flex items-center justify-center rounded-md border px-2 py-1 text-xs transition-colors disabled:opacity-50"
      style={{
        backgroundColor: value ? `${secondaryThemeColor}14` : uiTheme.panelBgSubtle,
        borderColor: value ? `${secondaryThemeColor}55` : uiTheme.border,
        color: uiTheme.text,
      }}
    >
      {value ? t('common.enabled') : t('common.disabled')}
    </button>
  );
  const renderRange = (updateFn: StyleEditorUpdate, key: keyof SpeakerStyle, value: number | undefined, min: number, max: number, step: number, disabled?: boolean) => (
    <div className="flex items-center gap-2" style={{ opacity: disabled ? 0.5 : 1 }}><input type="range" disabled={disabled} min={min} max={max} step={step} value={value ?? 0} onChange={(e) => updateFn(key, parseFloat(e.target.value))} className="flex-1" style={{ accentColor: themeColor }} /><span className="text-xs w-8 text-right font-mono">{value ?? 0}</span></div>
  );
  const renderSel = (updateFn: StyleEditorUpdate, key: keyof SpeakerStyle, value: string | undefined, opts: string[], disabled?: boolean) => (
    <select disabled={disabled} value={value || ''} onChange={(e) => updateFn(key, e.target.value)}
      className={`w-full border rounded px-2 py-1 text-xs focus:outline-none ${ic}`} style={{ backgroundColor: uiTheme.inputBg, borderColor: uiTheme.border, color: uiTheme.text, opacity: disabled ? 0.5 : 1 }}>
      {opts.map((o) => <option key={o} value={o}>{o}</option>)}
    </select>
  );

  const modalBg = isDarkMode ? 'rgba(2, 6, 23, 0.72)' : 'rgba(15, 23, 42, 0.48)';
  const sectionStyle = { borderColor: uiTheme.border, backgroundColor: uiTheme.cardBg };

  const toggleSection = (key: string) => {
    setCollapsedSections((previous) => {
      const next = new Set(previous);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  };
  const isExternalFileDrag = (e: React.DragEvent) => Array.from(e.dataTransfer.types).includes('Files');
  const startReorder = (event: React.DragEvent<HTMLDivElement>, item: DragItem) => {
    event.stopPropagation();
    event.dataTransfer.effectAllowed = 'move';
    dragRef.current = item;

    // Chromium snapshots the drag image after dragstart, before the next paint.
    const row = event.currentTarget.parentElement!;
    const card = row.cloneNode(true) as HTMLDivElement;
    card.querySelector('input')?.remove();
    card.setAttribute('aria-hidden', 'true');
    card.className = 'fixed top-0 left-0 pointer-events-none flex items-center gap-2 rounded-xl border px-3 py-2 text-xs font-medium shadow-xl';
    Object.assign(card.style, {
      width: `${Math.min(row.offsetWidth, 224)}px`,
      backgroundColor: uiTheme.panelBgElevated,
      color: uiTheme.text,
      borderColor: secondaryThemeColor,
    });
    document.body.appendChild(card);
    event.dataTransfer.setDragImage(card, card.offsetWidth - 16, card.offsetHeight / 2);
    requestAnimationFrame(() => card.remove());
  };
  const endReorder = () => {
    dragRef.current = null;
    setDragOverSpeakerId(null);
    setDragOverPresetName(null);
  };
  const isRelativePathLike = (value?: string) => {
    const trimmed = (value || '').trim();
    if (!trimmed) return false;
    if (/^https?:\/\//i.test(trimmed) || /^www\./i.test(trimmed)) return false;
    if (trimmed.startsWith('data:') || trimmed.startsWith('blob:') || trimmed.startsWith('file://') || trimmed.startsWith('/@fs/')) return false;
    if (trimmed.startsWith('\\\\') || /^[a-zA-Z]:[\\/]/.test(trimmed) || trimmed.startsWith('/')) return false;
    return true;
  };
  const renderSection = (title: React.ReactNode, sectionKey: string, children: React.ReactNode) => (
    <CollapsibleSection title={title} collapsed={collapsedSections.has(sectionKey)} onToggle={() => toggleSection(sectionKey)} sectionStyle={sectionStyle} chevronColor={uiTheme.textMuted}>{children}</CollapsibleSection>
  );

  const renderEditorFields = (style: StyleEditorData | undefined, updateFn: StyleEditorUpdate, swapBgText?: () => void, disabled?: boolean) => {
    const isAnnotationStyle = Boolean(style?.annotationStyle);
    return (
    <>
      {renderSection(t('speakers.typography'), 'typography', <>
        <div className="space-y-1"><span className="text-[0.625rem] opacity-70">{t('speakers.font')}</span>{renderFontField(updateFn, style?.fontFamily, disabled)}</div>
        <div className="grid grid-cols-2 gap-2">
          <div className="space-y-1"><span className="text-[0.625rem] opacity-70">{t('speakers.fontSize')}</span>{renderNum(updateFn, 'fontSize', style?.fontSize, 8, undefined, undefined, disabled)}</div>
          <div className="space-y-1"><span className="text-[0.625rem] opacity-70">{t('speakers.fontWeight')}</span>{renderSel(updateFn, 'fontWeight', style?.fontWeight, ['normal','bold','bolder','lighter','100','300','500','700','900'], disabled)}</div>
        </div>
      </>)}
      {!isAnnotationStyle && renderSection(t('speakers.name'), 'name', <>
        <div className="space-y-1"><span className="text-[0.625rem] opacity-70">{t('speakers.nameFont')}</span>{renderFontField(updateFn, style?.nameFontFamily, disabled)}</div>
        <div className="grid grid-cols-2 gap-2">
          <div className="space-y-1"><span className="text-[0.625rem] opacity-70">{t('speakers.nameColor')}</span>{renderColor(updateFn, 'nameColor', style?.nameColor, disabled)}</div>
          <div className="space-y-1"><span className="text-[0.625rem] opacity-70">{t('speakers.nameFontWeight')}</span>{renderSel(updateFn, 'nameFontWeight', style?.nameFontWeight, ['normal','bold','bolder','lighter','100','300','500','700','900'], disabled)}</div>
        </div>
        <div className="grid grid-cols-2 gap-2">
          <div className="space-y-1"><span className="text-[0.625rem] opacity-70">{t('speakers.nameStrokeColor')}</span>{renderColor(updateFn, 'nameStrokeColor', style?.nameStrokeColor, disabled)}</div>
          <div className="space-y-1"><span className="text-[0.625rem] opacity-70">{t('speakers.nameStrokeWidth')}</span>{renderNum(updateFn, 'nameStrokeWidth', style?.nameStrokeWidth, 0, 12, undefined, disabled)}</div>
        </div>
      </>)}
      {renderSection(t('speakers.colors'), 'colors', <>
        <div className="grid grid-cols-2 gap-2">
          <div className="space-y-1"><span className="text-[0.625rem] opacity-70">{t('style.backgroundColor')}</span>{renderColor(updateFn, 'bgColor', style?.bgColor, disabled)}</div>
          <div className="space-y-1"><span className="text-[0.625rem] opacity-70">{t('style.textColor')}</span>{renderColor(updateFn, 'textColor', style?.textColor, disabled)}</div>
        </div>
        <button disabled={disabled} onClick={swapBgText ? () => swapBgText() : () => { const bg = style?.bgColor || '#2563eb'; const tc = style?.textColor || '#ffffff'; updateFn('bgColor', tc); updateFn('textColor', bg); }} className="text-xs px-2 py-1 rounded w-full" style={{ backgroundColor: uiTheme.panelBgSubtle, color: uiTheme.text, opacity: disabled ? 0.5 : 1 }}>{t('speakers.swapBgText') || 'Swap'}</button>
        <div className="space-y-1"><span className="text-[0.625rem] opacity-70">{t('speakers.opacity')}</span>{renderRange(updateFn, 'opacity', style?.opacity, 0, 1, 0.05, disabled)}</div>
        <div className="grid grid-cols-2 gap-2">
          <div className="space-y-1"><span className="text-[0.625rem] opacity-70">{t('speakers.bubbleShadow')}</span>{renderToggle(updateFn, 'bubbleShadow', style?.bubbleShadow !== false, disabled)}</div>
          <div className="space-y-1"><span className="text-[0.625rem] opacity-70">{t('speakers.textShadow')}</span>{renderToggle(updateFn, 'textShadow', style?.textShadow !== false, disabled)}</div>
        </div>
      </>)}
      {!isAnnotationStyle && renderSection(t('speakers.border'), 'border', <>
        <div className="grid grid-cols-2 gap-2">
          <div className="space-y-1"><span className="text-[0.625rem] opacity-70">{t('speakers.avatarBorderColor')}</span>{renderColor(updateFn, 'avatarBorderColor', style?.avatarBorderColor, disabled)}</div>
          <div className="space-y-1"><span className="text-[0.625rem] opacity-70">{t('speakers.avatarBorderWidth')}</span>{renderNum(updateFn, 'avatarBorderWidth', style?.avatarBorderWidth ?? 4, 0, 10, undefined, disabled)}</div>
        </div>
        <div className="grid grid-cols-2 gap-2">
          <div className="space-y-1"><span className="text-[0.625rem] opacity-70">{t('speakers.borderColor')}</span>{renderColor(updateFn, 'borderColor', style?.borderColor, disabled)}</div>
          <div className="space-y-1"><span className="text-[0.625rem] opacity-70">{t('speakers.borderWidth')}</span>{renderNum(updateFn, 'borderWidth', style?.borderWidth, 0, 10, undefined, disabled)}</div>
        </div>
        <div className="grid grid-cols-2 gap-2">
          <div className="space-y-1"><span className="text-[0.625rem] opacity-70">{t('speakers.borderRadius')}</span>{renderNum(updateFn, 'borderRadius', style?.borderRadius, 0, 64, undefined, disabled)}</div>
          <div className="space-y-1"><span className="text-[0.625rem] opacity-70">{t('speakers.borderOpacity')}</span>{renderRange(updateFn, 'borderOpacity', style?.borderOpacity, 0, 1, 0.05, disabled)}</div>
        </div>
      </>)}
      {renderSection(t('speakers.layout'), 'layout', <>
        <div className="grid grid-cols-2 gap-2">
          <div className="space-y-1"><span className="text-[0.625rem] opacity-70">{t('speakers.paddingX')}</span>{renderNum(updateFn, 'paddingX', style?.paddingX, 0, undefined, undefined, disabled)}</div>
          <div className="space-y-1"><span className="text-[0.625rem] opacity-70">{t('speakers.paddingY')}</span>{renderNum(updateFn, 'paddingY', style?.paddingY, 0, undefined, undefined, disabled)}</div>
        </div>
        <div className="space-y-1"><span className="text-[0.625rem] opacity-70">{t('speakers.shadow')}</span>{renderNum(updateFn, 'shadowSize', style?.shadowSize, 0, 64, undefined, disabled)}</div>
      </>)}
    </>
    );
  };

  return (
    <Dialog aria-label={t('speakers.title')} onClose={requestClose} onSave={() => void saveAll()} className="fixed inset-0 z-[200] flex items-center justify-center px-4 py-6" style={{ backgroundColor: modalBg }}>
      <SettingsDialogPanel
        theme={uiTheme} themeColor={themeColor} secondaryThemeColor={secondaryThemeColor} isDarkMode={isDarkMode}
        badge={<><Sparkles size={12} /> {t('menu.styleManager')}</>} title={t('speakers.title')} description={t('style.description')}
        closeLabel={t('common.close')} onClose={requestClose}
        onClick={(e) => e.stopPropagation()}
        onDragOver={(e) => { if (!isExternalFileDrag(e)) { e.preventDefault(); e.stopPropagation(); } }}
        onDragEnter={(e) => { if (!isExternalFileDrag(e)) { e.preventDefault(); e.stopPropagation(); } }}
        onDragLeave={(e) => { if (!isExternalFileDrag(e)) e.stopPropagation(); }}
        onDrop={(e) => { if (!isExternalFileDrag(e)) { e.preventDefault(); e.stopPropagation(); } }}
      >
        {/* Tab bar */}
        <div className="flex border-b shrink-0" style={{ borderColor: uiTheme.border, backgroundColor: uiTheme.panelBgSubtle }}>
          <button onClick={() => setLeftTab('speakers')} className={`flex-1 py-2 text-sm font-medium transition-colors ${leftTab === 'speakers' ? 'border-b-2' : ''}`}
            style={leftTab === 'speakers' ? { borderColor: secondaryThemeColor, color: uiTheme.text } : { color: uiTheme.textSoft, borderColor: 'transparent' }}>
            {t('speakers.title')}
          </button>
          <button onClick={() => setLeftTab('presets')} className={`flex-1 py-2 text-sm font-medium transition-colors ${leftTab === 'presets' ? 'border-b-2' : ''}`}
            style={leftTab === 'presets' ? { borderColor: secondaryThemeColor, color: uiTheme.text } : { color: uiTheme.textSoft, borderColor: 'transparent' }}>
            {t('style.presets')}
          </button>
          <button onClick={() => setLeftTab('annotations')} className={`flex-1 py-2 text-sm font-medium transition-colors ${leftTab === 'annotations' ? 'border-b-2' : ''}`}
            style={leftTab === 'annotations' ? { borderColor: secondaryThemeColor, color: uiTheme.text } : { color: uiTheme.textSoft, borderColor: 'transparent' }}>
            {t('speakers.annotations')}
          </button>
        </div>

        <div className="flex flex-1 min-h-0">
          {/* Left Panel */}
          <div className="w-60 shrink-0 border-r flex flex-col" style={{ borderColor: uiTheme.border }}>
            {leftTab === 'speakers' ? (
              <>
                <div className="flex items-center justify-between px-4 py-3 border-b" style={{ borderColor: uiTheme.border }}>
                  <span className="text-xs font-medium opacity-70">{t('style.speakerCount', { count: Object.keys(localSpeakers).filter((k) => localSpeakers[k]?.type !== 'annotation').length })}</span>
                  <button aria-label={t('speakers.add')} onClick={handleAdd} className="p-1.5 rounded-md hover:opacity-80" style={{ backgroundColor: `${secondaryThemeColor}18`, color: secondaryTextColor }}><Plus size={14} /></button>
                </div>
                <div className="flex gap-1 px-3 py-2 border-b" style={{ borderColor: uiTheme.border }}>
                  <button onClick={handleDelete} disabled={selectedIds.size === 0} className="flex-1 flex items-center justify-center gap-1 px-2 py-1 rounded text-[0.625rem]" style={{ opacity: selectedIds.size > 0 ? 1 : 0.4, backgroundColor: selectedIds.size > 0 ? 'rgba(239,68,68,0.12)' : 'transparent', color: selectedIds.size > 0 ? '#ef4444' : uiTheme.textMuted }}><Trash2 size={12} /> {t('common.delete')}</button>
                  <button onClick={handleDuplicate} disabled={selectedIds.size === 0} className="flex-1 flex items-center justify-center gap-1 px-2 py-1 rounded text-[0.625rem]" style={{ opacity: selectedIds.size > 0 ? 1 : 0.4, backgroundColor: selectedIds.size > 0 ? `${secondaryThemeColor}14` : 'transparent', color: selectedIds.size > 0 ? secondaryTextColor : uiTheme.textMuted }}><Copy size={12} /> {t('common.copy')}</button>
                </div>
                <div className="flex-1 overflow-y-auto custom-scrollbar" style={{ '--podchat-scrollbar-thumb': scrollbarColors.thumb, '--podchat-scrollbar-thumb-hover': scrollbarColors.hover } as React.CSSProperties}>
                  {Object.entries(localSpeakers).filter(([, s]) => s.type !== 'annotation').map(([id, speaker]) => (
                    <div key={id} onClick={() => { setEditingSpeakerId(id); setSelectedIds(new Set([id])); }}
                      onDragOver={(e) => { if (!isExternalFileDrag(e)) { e.preventDefault(); e.dataTransfer.dropEffect = 'move'; setDragOverSpeakerId(id); } }}
                      onDragLeave={() => setDragOverSpeakerId(null)}
                      onDrop={(e) => {
                        if (isExternalFileDrag(e)) return;
                        e.preventDefault(); e.stopPropagation();
                        setDragOverSpeakerId(null);
                        const from = dragRef.current;
                          dragRef.current = null;
                          if (!from || from.type !== 'speaker' || from.id === id) return;
                          const entries = Object.entries(localSpeakers).filter(([, s]) => s.type !== 'annotation');
                          const fromIdx = entries.findIndex(([k]) => k === from.id);
                          const toIdx = entries.findIndex(([k]) => k === id);
                          if (fromIdx < 0 || toIdx < 0) return;
                          const [moved] = entries.splice(fromIdx, 1);
                          entries.splice(toIdx, 0, moved);
                          const ordered: Record<string, SpeakerConfig> = {};
                          entries.forEach(([k, v]) => { ordered[k] = v as SpeakerConfig; });
                          Object.entries(localSpeakers).filter(([, s]) => s.type === 'annotation').forEach(([k, v]) => { ordered[k] = v as SpeakerConfig; });
                          setLocalSpeakers(ordered);
                          setSpeakersDirty(true);
                        }}
                      className="flex items-center gap-2 px-3 py-2 cursor-pointer border-b text-xs transition-all"
                      style={{
                        backgroundColor: editingSpeakerId === id ? `${themeColor}14` : dragOverSpeakerId === id ? `${secondaryThemeColor}14` : 'transparent',
                        borderColor: dragOverSpeakerId === id ? secondaryThemeColor : uiTheme.border,
                        color: editingSpeakerId === id ? uiTheme.text : uiTheme.textMuted,
                        borderTop: dragOverSpeakerId === id ? `2px solid ${secondaryThemeColor}` : undefined,
                      }}>
                      <input type="checkbox" checked={selectedIds.has(id)} onClick={(e) => e.stopPropagation()} onChange={() => toggleSelect(id)} style={{ accentColor: secondaryThemeColor }} />
                      <SpeakerDot speaker={speaker} accentColor={secondaryThemeColor} />
                      <span className="truncate flex-1">{speaker.name || id}</span>
                      <div
                        draggable
                        onDragStart={(e) => startReorder(e, { id, type: 'speaker' })}
                        onDragEnd={endReorder}
                        className="shrink-0 cursor-grab active:cursor-grabbing"
                      >
                        <GripVertical size={12} className="opacity-30 hover:opacity-60 pointer-events-none" style={{ color: uiTheme.textMuted }} />
                      </div>
                    </div>
                  ))}
                </div>
              </>
            ) : leftTab === 'presets' ? (
              <>
                <div className="flex items-center justify-between px-4 py-3 border-b" style={{ borderColor: uiTheme.border }}>
                  <span className="text-xs font-medium opacity-70">{t('style.presetCount', { count: Object.keys(localPresets).length })}</span>
                  <button onClick={() => {
                    const name = `preset-${Date.now()}`;
                    const next = { ...localPresets, [name]: { ...JSON.parse(JSON.stringify(DEFAULT_SPEAKER)), name } };
                    setLocalPresets(next);
                    setEditingPresetName(name);
                    setSelectedPresetIds(new Set([name]));
                    setPresetsDirty(true);
                  }} className="p-1.5 rounded-md hover:opacity-80" style={{ backgroundColor: `${secondaryThemeColor}18`, color: secondaryTextColor }}><Plus size={14} /></button>
                </div>
                <div className="flex gap-1 px-3 py-2 border-b" style={{ borderColor: uiTheme.border }}>
                  <button onClick={handlePresetDelete} disabled={selectedPresetIds.size === 0} className="flex-1 flex items-center justify-center gap-1 px-2 py-1 rounded text-[0.625rem]" style={{ opacity: selectedPresetIds.size > 0 ? 1 : 0.4, backgroundColor: selectedPresetIds.size > 0 ? 'rgba(239,68,68,0.12)' : 'transparent', color: selectedPresetIds.size > 0 ? '#ef4444' : uiTheme.textMuted }}><Trash2 size={12} /> {t('common.delete')}</button>
                  <button onClick={() => {
                    if (selectedPresetIds.size === 0) return; const next = { ...localPresets };
                    selectedPresetIds.forEach((name) => { let ck = `${name}_copy`; let c = 1; while (next[ck]) { c++; ck = `${name}_copy${c}`; } next[ck] = JSON.parse(JSON.stringify(localPresets[name])); if (next[ck].name) next[ck].name = `${next[ck].name} (copy)`; });
                    setLocalPresets(next);
                    setPresetsDirty(true);
                  }} disabled={selectedPresetIds.size === 0} className="flex-1 flex items-center justify-center gap-1 px-2 py-1 rounded text-[0.625rem]" style={{ opacity: selectedPresetIds.size > 0 ? 1 : 0.4, backgroundColor: selectedPresetIds.size > 0 ? `${secondaryThemeColor}14` : 'transparent', color: selectedPresetIds.size > 0 ? secondaryTextColor : uiTheme.textMuted }}><Copy size={12} /> {t('common.copy')}</button>
                </div>
                <div className="flex-1 overflow-y-auto custom-scrollbar" style={{ '--podchat-scrollbar-thumb': scrollbarColors.thumb, '--podchat-scrollbar-thumb-hover': scrollbarColors.hover } as React.CSSProperties}>
                  {Object.keys(localPresets).length > 0 ? (
                    Object.entries(localPresets).map(([name, preset]) => (
                      <div key={name} onClick={() => { setEditingPresetName(name); setSelectedPresetIds(new Set([name])); }}
                        onDragOver={(e) => { if (!isExternalFileDrag(e)) { e.preventDefault(); e.dataTransfer.dropEffect = 'move'; setDragOverPresetName(name); } }}
                        onDragLeave={() => setDragOverPresetName(null)}
                        onDrop={(e) => {
                          if (isExternalFileDrag(e)) return;
                          e.preventDefault(); e.stopPropagation();
                          setDragOverPresetName(null);
                          const from = dragRef.current;
                          dragRef.current = null;
                          if (!from || from.type !== 'preset' || from.id === name) return;
                          const entries = Object.entries(localPresets);
                          const fromIdx = entries.findIndex(([k]) => k === from!.id);
                          const toIdx = entries.findIndex(([k]) => k === name);
                          if (fromIdx < 0 || toIdx < 0) return;
                          const [moved] = entries.splice(fromIdx, 1);
                          entries.splice(toIdx, 0, moved);
                          const ordered: SpeakerPresetCollection = {};
                          entries.forEach(([k, v]) => { ordered[k] = v; });
                          setLocalPresets(ordered);
                          setPresetsDirty(true);
                        }}
                        className="flex items-center gap-2 px-3 py-2 cursor-pointer border-b text-xs transition-all"
                        style={{
                          backgroundColor: editingPresetName === name ? `${themeColor}14` : dragOverPresetName === name ? `${secondaryThemeColor}14` : 'transparent',
                          borderColor: dragOverPresetName === name ? secondaryThemeColor : uiTheme.border,
                          color: editingPresetName === name ? uiTheme.text : uiTheme.textMuted,
                          borderTop: dragOverPresetName === name ? `2px solid ${secondaryThemeColor}` : undefined,
                        }}>
                        <input type="checkbox" checked={selectedPresetIds.has(name)} onClick={(e) => e.stopPropagation()} onChange={() => togglePresetSelect(name)} style={{ accentColor: secondaryThemeColor }} />
                        <SpeakerDot speaker={preset} accentColor={secondaryThemeColor} />
                        <span className="truncate flex-1">{name}</span>
                        <div
                          draggable
                          onDragStart={(e) => startReorder(e, { id: name, type: 'preset' })}
                          onDragEnd={endReorder}
                          className="shrink-0 cursor-grab active:cursor-grabbing"
                        >
                          <GripVertical size={12} className="opacity-30 hover:opacity-60 pointer-events-none" style={{ color: uiTheme.textMuted }} />
                        </div>
                      </div>
                    ))
                  ) : (
                    <div className="flex items-center justify-center h-full text-sm opacity-50 p-4 text-center">{t('style.noPresets')}</div>
                  )}
                </div>
              </>
            ) : leftTab === 'annotations' ? (() => {
              const annotationSpeaker = localSpeakers['ANNOTATION'];
              const annotName = annotationSpeaker?.name || 'ANNOTATION';
              const annotPresetEntries = Object.entries(localAnnotationPresets);
              const annotPresetSelectedCount = annotPresetEntries.filter(([n]) => selectedAnnotPresetIds.has(n)).length;
              return (
              <>
                <div className="flex-1 overflow-y-auto custom-scrollbar" style={{ '--podchat-scrollbar-thumb': scrollbarColors.thumb, '--podchat-scrollbar-thumb-hover': scrollbarColors.hover } as React.CSSProperties}>
                  <div className="px-3 py-2 text-[0.625rem] opacity-50 uppercase">{t('style.currentAnnotation')}</div>
                  <div className="flex items-center gap-2 px-3 py-2 cursor-pointer text-xs" onClick={() => setEditingAnnotPresetName(null)}
                    style={{ backgroundColor: `${themeColor}14`, color: uiTheme.text }}>
                    <SpeakerDot speaker={annotationSpeaker} accentColor={secondaryThemeColor} />
                    <span className="truncate flex-1">{annotName}</span>
                  </div>
                  <div className="border-t" style={{ borderColor: uiTheme.border }} />
                  <div className="px-3 pt-2 text-[0.625rem] opacity-50 uppercase">{t('style.annotationPresets')}</div>
                  {annotPresetEntries.length > 0 && (
                    <div className="flex gap-1 px-3 py-2" style={{ borderColor: uiTheme.border }}>
                      <button onClick={() => {
                        if (selectedAnnotPresetIds.size === 0) return;
                        const next = { ...localAnnotationPresets };
                        selectedAnnotPresetIds.forEach((name) => delete next[name]);
                        setLocalAnnotationPresets(next);
                        setSelectedAnnotPresetIds(new Set());
                        if (editingAnnotPresetName && selectedAnnotPresetIds.has(editingAnnotPresetName)) setEditingAnnotPresetName(null);
                        setAnnotPresetsDirty(true);
                      }} disabled={annotPresetSelectedCount === 0} className="flex-1 flex items-center justify-center gap-1 px-2 py-1 rounded text-[0.625rem]" style={{ opacity: annotPresetSelectedCount > 0 ? 1 : 0.4, backgroundColor: annotPresetSelectedCount > 0 ? 'rgba(239,68,68,0.12)' : 'transparent', color: annotPresetSelectedCount > 0 ? '#ef4444' : uiTheme.textMuted }}><Trash2 size={12} /> {t('common.delete')}</button>
                      <button onClick={() => {
                        if (selectedAnnotPresetIds.size === 0) return;
                        const next = { ...localAnnotationPresets };
                        selectedAnnotPresetIds.forEach((name) => { let ck = `${name}_copy`; let c = 1; while (next[ck]) { c++; ck = `${name}_copy${c}`; } next[ck] = JSON.parse(JSON.stringify(localAnnotationPresets[name])); });
                        setLocalAnnotationPresets(next);
                        setAnnotPresetsDirty(true);
                      }} disabled={annotPresetSelectedCount === 0} className="flex-1 flex items-center justify-center gap-1 px-2 py-1 rounded text-[0.625rem]" style={{ opacity: annotPresetSelectedCount > 0 ? 1 : 0.4, backgroundColor: annotPresetSelectedCount > 0 ? `${secondaryThemeColor}14` : 'transparent', color: annotPresetSelectedCount > 0 ? secondaryTextColor : uiTheme.textMuted }}><Copy size={12} /> {t('common.copy')}</button>
                    </div>
                  )}
                  {annotPresetEntries.length > 0 ? (
                    annotPresetEntries.map(([name, preset]) => (
                      <div key={name} onClick={() => { setEditingAnnotPresetName(name); setSelectedAnnotPresetIds(new Set([name])); }}
                        onDragOver={(e) => { if (!isExternalFileDrag(e)) { e.preventDefault(); e.dataTransfer.dropEffect = 'move'; setDragOverPresetName(name); } }}
                        onDragLeave={() => setDragOverPresetName(null)}
                        onDrop={(e) => {
                          if (isExternalFileDrag(e)) return;
                          e.preventDefault(); e.stopPropagation();
                          setDragOverPresetName(null);
                          const from = dragRef.current;
                          dragRef.current = null;
                          if (!from || from.type !== 'annotPreset' || from.id === name) return;
                          const entries = Object.entries(localAnnotationPresets);
                          const fromIdx = entries.findIndex(([k]) => k === from!.id);
                          const toIdx = entries.findIndex(([k]) => k === name);
                          if (fromIdx < 0 || toIdx < 0) return;
                          const [moved] = entries.splice(fromIdx, 1);
                          entries.splice(toIdx, 0, moved);
                          const ordered: SpeakerPresetCollection = {};
                          entries.forEach(([k, v]) => { ordered[k] = v; });
                          setLocalAnnotationPresets(ordered);
                          setAnnotPresetsDirty(true);
                        }}
                        className="flex items-center gap-2 px-3 py-2 cursor-pointer border-b text-xs transition-all"
                        style={{
                          backgroundColor: editingAnnotPresetName === name ? `${themeColor}14` : dragOverPresetName === name ? `${secondaryThemeColor}14` : 'transparent',
                          borderColor: dragOverPresetName === name ? secondaryThemeColor : uiTheme.border,
                          color: editingAnnotPresetName === name ? uiTheme.text : uiTheme.textMuted,
                          borderTop: dragOverPresetName === name ? `2px solid ${secondaryThemeColor}` : undefined,
                        }}>
                        <input type="checkbox" checked={selectedAnnotPresetIds.has(name)} onClick={(e) => e.stopPropagation()} onChange={() => {
                          const next = new Set(selectedAnnotPresetIds);
                          if (next.has(name)) next.delete(name);
                          else next.add(name);
                          setSelectedAnnotPresetIds(next);
                        }} style={{ accentColor: secondaryThemeColor }} />
                        <SpeakerDot speaker={preset} accentColor={secondaryThemeColor} />
                        <span className="truncate flex-1">{name}</span>
                        <div
                          draggable
                          onDragStart={(e) => startReorder(e, { id: name, type: 'annotPreset' })}
                          onDragEnd={endReorder}
                          className="shrink-0 cursor-grab active:cursor-grabbing"
                        >
                          <GripVertical size={12} className="opacity-30 hover:opacity-60 pointer-events-none" style={{ color: uiTheme.textMuted }} />
                        </div>
                      </div>
                    ))
                  ) : (
                    <div className="flex items-center justify-center h-full text-sm opacity-50 p-4 text-center">{t('style.noAnnotationPresets')}</div>
                  )}
                </div>
              </>
              );
            })() : null}
            <div className="px-4 py-3 border-t" style={{ borderColor: uiTheme.border }}>
              <button onClick={() => void saveAll()} disabled={!dirty || saving}
                className="w-full flex items-center justify-center gap-2 px-4 py-2 rounded-xl text-sm font-medium text-white transition-all"
                style={{ backgroundColor: (speakersDirty || presetsDirty || annotPresetsDirty) ? secondaryThemeColor : uiTheme.border, opacity: (speakersDirty || presetsDirty || annotPresetsDirty) ? 1 : 0.5, cursor: (speakersDirty || presetsDirty || annotPresetsDirty) ? 'pointer' : 'default' }}>
                <Save size={14} /> {t('action.save') || 'Save'}
              </button>
            </div>
          </div>

          {/* Right Panel */}
          <div className="flex-1 flex flex-col min-w-0">
            {leftTab === 'speakers' && editingSpeaker ? (() => {
                const isLeft = (editingSpeaker.side || 'left') === 'left';
                const locked = editingSpeaker.lockPreset === true;
                const s = editingSpeaker.style;
                const PREVIEW_SCALE = 0.63;
                const AVATAR_DEFAULT = 80;
                const NAME_DEFAULT = 22;
                const FONT_DEFAULT = 30;
                const PADX_DEFAULT = 20;
                const PADY_DEFAULT = 12;
                const RADIUS_DEFAULT = 28;
                const BUBBLE_GAP_DEFAULT = 16;
                const NAME_MARGIN_DEFAULT = 4;
                const BORDER_DEFAULT = 0;

                const fontFamily = s?.fontFamily || 'system-ui';
                const fz = Math.max(10, (s?.fontSize ?? FONT_DEFAULT) * PREVIEW_SCALE);
                const fw = s?.fontWeight || 'normal';
                const py = (s?.paddingY ?? PADY_DEFAULT) * PREVIEW_SCALE;
                const px = (s?.paddingX ?? PADX_DEFAULT) * PREVIEW_SCALE;
                const br = (s?.borderRadius ?? RADIUS_DEFAULT) * PREVIEW_SCALE;
                const sharp = Math.max(3, 4 * PREVIEW_SCALE);
                const bw = s?.borderWidth ?? BORDER_DEFAULT;
                const bco = s?.borderColor || '#ffffff';
                const bop = s?.borderOpacity ?? 1;
                const rawBg = s?.bgColor || '#2563eb';
                const bg = rawBg.startsWith('#') ? rawBg : '#2563eb';
                const op = s?.opacity ?? 0.9;
                const tc = s?.textColor || '#fff';
                const ss = (s?.shadowSize ?? 1) * PREVIEW_SCALE;
                const shadow = (s?.bubbleShadow !== false) ? formatBubbleShadow(ss) : 'none';
                const textShadowFilter = (s?.textShadow !== false && ss > 0) ? `drop-shadow(0 ${Math.round(ss * 0.2)}px ${Math.max(6, ss * 0.55)}px rgba(15, 23, 42, 0.22))` : 'none';
                const avSizePx = Math.round(AVATAR_DEFAULT * PREVIEW_SCALE);
                const namePx = Math.round(NAME_DEFAULT * PREVIEW_SCALE);
                const bubbleGapPx = Math.round(BUBBLE_GAP_DEFAULT * PREVIEW_SCALE);
                const nameMarginPx = Math.round(NAME_MARGIN_DEFAULT * PREVIEW_SCALE);
                
                const nameColor = s?.nameColor || '#fff';
                const nameFontFamily = s?.nameFontFamily || fontFamily;
                const nameFontWeight = s?.nameFontWeight || '700';
                const nameText = editingSpeaker.name || 'Speaker';
                const nameStrokeWidth = Math.round((s?.nameStrokeWidth ?? 0) * PREVIEW_SCALE);
                const nameStrokeColor = s?.nameStrokeColor || '#000000';
                
                const showAvatarForSpeaker = editingSpeaker.showAvatar !== false;
                const avatarEl = showAvatarForSpeaker ? <img src={resolveLocalPreviewPath(editingSpeaker.avatar) || `https://api.dicebear.com/7.x/initials/svg?seed=${encodeURIComponent(editingSpeaker.name || editingSpeakerId || '')}`} alt="" className="rounded-full object-cover shrink-0" style={{ width: avSizePx, height: avSizePx, border: `${Math.round((s?.avatarBorderWidth ?? 4) * PREVIEW_SCALE)}px solid ${s?.avatarBorderColor || '#fff'}`, boxShadow: shadow }} referrerPolicy="no-referrer" onError={handleAvatarError} /> : null;
                
                const bubbleEl = (
                  <div style={{ width: 'fit-content', maxWidth: '100%', filter: textShadowFilter }}>
                    {nameText ? <div className="font-bold" style={{ color: nameColor, fontFamily: nameFontFamily, fontWeight: nameFontWeight, fontSize: `${namePx}px`, lineHeight: 1, whiteSpace: 'nowrap', marginBottom: `${nameMarginPx}px`, textAlign: isLeft ? 'left' : 'right', WebkitTextStrokeWidth: nameStrokeWidth > 0 ? `${nameStrokeWidth}px` : undefined, WebkitTextStrokeColor: nameStrokeWidth > 0 ? nameStrokeColor : undefined, paintOrder: 'stroke fill' }}>{nameText}</div> : null}
                    <div style={{ overflow: 'hidden', isolation: 'isolate', padding: `${py}px ${px}px`, backgroundClip: 'padding-box', backgroundColor: rgba(bg, op), color: tc, fontFamily, fontSize: `${fz}px`, fontWeight: fw, borderTopLeftRadius: isLeft ? `${sharp}px` : `${br}px`, borderTopRightRadius: isLeft ? `${br}px` : `${sharp}px`, borderBottomLeftRadius: `${br}px`, borderBottomRightRadius: `${br}px`, border: bw > 0 ? `${bw}px solid ${rgba(bco, bop)}` : 'none', boxShadow: shadow, width: 'fit-content', maxWidth: '100%' }}>
                      <span style={{ whiteSpace: 'pre-wrap', overflowWrap: 'break-word', lineHeight: 1.35 }}>{t('style.preview')}</span>
                    </div>
                  </div>
                );
                
                return (
              <div className="flex-1 overflow-y-auto custom-scrollbar" style={{ overflowAnchor: 'none' }}>
                <div className="sticky top-0 z-10 border-b" style={{ borderColor: uiTheme.border, backgroundColor: uiTheme.cardBg, padding: '12px 16px' }}>
                  <div className="flex items-start" style={{ flexDirection: isLeft ? 'row' : 'row-reverse', gap: `${bubbleGapPx}px` }}>
                    {avatarEl}
                    {bubbleEl}
                  </div>
                </div>
                <div className="p-4 space-y-3">
                {renderSection(t('speakers.title'), 'basic', <>
                  <div className="space-y-1"><span className="text-[0.625rem] opacity-70">{t('speakers.name') || 'Name'}</span><input type="text" value={editingSpeaker.name || ''} onChange={(e) => updateSpeaker(editingSpeakerId!, (s) => ({ ...s, name: e.target.value }), locked)} className={`w-full border rounded px-2 py-1 text-xs focus:outline-none ${ic}`} style={{ backgroundColor: uiTheme.inputBg, borderColor: uiTheme.border, color: uiTheme.text }} /></div>
                  <div className="space-y-1"><span className="text-[0.625rem] opacity-70">{t('speakers.avatar') || 'Avatar'}</span>
                    <div className="flex items-center gap-2">
                      <img
                        src={resolveLocalPreviewPath(editingSpeaker.avatar) || `https://api.dicebear.com/7.x/initials/svg?seed=${encodeURIComponent(editingSpeaker.name || editingSpeakerId || '')}`}
                        alt="" className="w-8 h-8 rounded-full border object-cover shrink-0" style={{ borderColor: uiTheme.border, backgroundColor: uiTheme.panelBgSubtle }}
                        referrerPolicy="no-referrer"
                        onError={handleAvatarError}
                      />
                      <input type="text" disabled={locked} value={editingSpeaker.avatar || ''} data-paste-owner={`speaker:${editingSpeakerId}`} onChange={(e) => updateSpeaker(editingSpeakerId!, (s) => ({ ...s, avatar: e.target.value }), true)}
                        onPaste={createImageAwarePathPasteHandler(['png', 'jpg', 'jpeg', 'webp', 'gif', 'mp4', 'webm', 'mov', 'mkv'], `speaker:${editingSpeakerId}`)}
                        className={`flex-1 border rounded px-2 py-1 text-xs focus:outline-none ${ic}`} style={{ backgroundColor: uiTheme.inputBg, borderColor: uiTheme.border, color: uiTheme.text, opacity: locked ? 0.5 : 1 }}
                        title={t('project.quickPasteFilePathTip') || '支持右键粘贴文件路径；若剪贴板里是图片，也会自动保存到缓存并填入路径。'} />
                      <button disabled={locked} onClick={async () => { const path = await handleBrowseFile(); if (path) updateSpeaker(editingSpeakerId!, (s) => ({ ...s, avatar: path }), true); }}
                        className="shrink-0 p-1.5 rounded-md hover:brightness-90" style={{ backgroundColor: `${secondaryThemeColor}18`, color: uiTheme.textMuted, opacity: locked ? 0.5 : 1 }} title={t('project.selectLocalImage') || '选择本地文件'}>
                        <FolderOpen size={14} />
                      </button>
                    </div>
                  </div>
                  <div className="space-y-1"><span className="text-xs font-semibold">{t('speakers.presetSettings')}</span>
                    <div className="flex items-center gap-2">
                      <select aria-label={t('speakers.presetSettings')} value={editingSpeaker.preset || ''} onChange={(e) => {
                        const val = e.target.value;
                        if (val) {
                          const presetData = normalizePresetPayload(localPresets[val]);
                          if (isRelativePathLike(presetData?.avatar)) {
                            setToastMsg(t('preset.avatarRelativeWarning') || '该预设头像为相对路径，可能在其他项目失效；可在预设管理器中「持久化预设头像到 avatar 文件夹」');
                          }
                        }
                        updateSpeaker(editingSpeakerId!, (s) => {
                          if (!val) return { ...s, preset: '', lockPreset: false };
                          const presetData = normalizePresetPayload(localPresets[val]);
                          if (!presetData) return s;
                          return { ...applyPresetPayload(s, presetData), preset: val, lockPreset: true };
                        }, true);
                      }} className={`flex-1 border rounded px-2 py-1 text-xs focus:outline-none ${ic}`} style={{ backgroundColor: uiTheme.inputBg, borderColor: uiTheme.border, color: uiTheme.text }}>
                        <option value="">{editingSpeaker.preset ? (t('speakers.custom') || 'Custom') : (t('speakers.applyPreset') || 'Apply preset')}</option>
                        {Object.keys(localPresets).map((p) => <option key={p} value={p}>{p}</option>)}
                      </select>
                      <Tooltip content={t('speakers.lockPresetHint') || '锁定预设：开启后样式只能通过预设修改，此处除名称与预设外均不可编辑'} placement="top" width={240} backgroundColor={isDarkMode ? 'rgba(17, 24, 39, 0.78)' : 'rgba(255, 255, 255, 0.78)'} borderColor={`${secondaryThemeColor}33`} textColor={uiTheme.text}>
                        <label className="flex items-center gap-1.5 shrink-0 cursor-pointer select-none" style={{ opacity: editingSpeaker.preset ? 1 : 0.45 }}>
                          <input type="checkbox" disabled={!editingSpeaker.preset} checked={locked} onChange={() => toggleSpeakerPresetLock(editingSpeakerId!)} className="w-3.5 h-3.5" style={{ accentColor: secondaryThemeColor }} />
                          <span className="text-[0.625rem] whitespace-nowrap">{t('speakers.lockPreset') || '锁定预设'}</span>
                        </label>
                      </Tooltip>
                    </div>
                  </div>
                  <div className="flex gap-2">
                    <button type="button" onClick={() => { setPresetSavePromptOpen(!presetSavePromptOpen); setPresetSaveDraft(`${editingSpeaker?.name || editingSpeakerId || 'speaker'} preset`); }}
                      className="flex-1 text-xs px-2 py-1.5 rounded border transition-all duration-300"
                      style={{ borderColor: `${secondaryThemeColor}55`, color: secondaryTextColor, backgroundColor: `${secondaryThemeColor}12` }}>
                      {t('speakers.savePreset') || '保存为预设'}
                    </button>
                    <button type="button" disabled={!editingSpeaker.preset} onClick={jumpToPreset}
                      className="flex-1 inline-flex items-center justify-center gap-1.5 text-xs px-2 py-1.5 rounded border transition-all duration-300"
                      style={{ borderColor: `${secondaryThemeColor}55`, color: editingSpeaker.preset ? secondaryTextColor : uiTheme.textMuted, backgroundColor: `${secondaryThemeColor}12`, opacity: editingSpeaker.preset ? 1 : 0.45, cursor: editingSpeaker.preset ? 'pointer' : 'default' }}
                      title={t('speakers.jumpToPreset') || '跳转到该预设的设置'}>
                      <Wrench size={14} aria-hidden="true" />
                      {t('speakers.jumpToPreset') || '跳转到预设设置'}
                    </button>
                  </div>
                  {presetSavePromptOpen && (
                    <div className="space-y-1.5">
                      <input type="text" value={presetSaveDraft} onChange={(e) => setPresetSaveDraft(e.target.value)}
                        placeholder={t('speakers.presetName') || '输入预设名称'} autoFocus
                        className={`w-full border rounded px-2 py-1 text-xs focus:outline-none ${ic}`} style={{ backgroundColor: uiTheme.inputBg, borderColor: uiTheme.border, color: uiTheme.text }} />
                      <div className="flex gap-2">
                        <button type="button" onClick={handleSaveSpeakerAsPreset} className="flex-1 text-xs px-2 py-1 rounded font-medium text-white" style={{ backgroundColor: secondaryThemeColor }}>{t('speakers.savePreset')}</button>
                        <button type="button" onClick={() => setPresetSavePromptOpen(false)} className="flex-1 text-xs px-2 py-1 rounded" style={{ backgroundColor: uiTheme.panelBgSubtle, color: uiTheme.text }}>{t('common.cancel') || '取消'}</button>
                      </div>
                    </div>
                  )}
                  <div className="flex items-center justify-between gap-3">
                    <span className="text-xs opacity-70">{t('project.showAvatar')}</span>
                    <button
                      type="button"
                      aria-label={t('project.showAvatar')}
                      aria-pressed={editingSpeaker.showAvatar !== false}
                      onClick={() => updateSpeaker(editingSpeakerId!, (s) => ({ ...s, showAvatar: editingSpeaker.showAvatar === false }), true)}
                      className="w-24 shrink-0 rounded-md border px-2 py-1 text-xs transition-colors"
                      style={{
                        backgroundColor: editingSpeaker.showAvatar !== false ? `${secondaryThemeColor}14` : uiTheme.panelBgSubtle,
                        borderColor: editingSpeaker.showAvatar !== false ? `${secondaryThemeColor}55` : uiTheme.border,
                        color: uiTheme.text,
                      }}
                    >
                      {editingSpeaker.showAvatar !== false ? t('common.enabled') : t('common.disabled')}
                    </button>
                  </div>
                  <div className="space-y-1"><span className="text-[0.625rem] opacity-70">{t('speakers.side') || 'Side'}</span>
                    <select disabled={locked} value={editingSpeaker.side || 'left'} onChange={(e) => updateSpeaker(editingSpeakerId!, (s) => ({ ...s, side: e.target.value as 'left' | 'right' }))} className={`w-full border rounded px-2 py-1 text-xs focus:outline-none ${ic}`} style={{ backgroundColor: uiTheme.inputBg, borderColor: uiTheme.border, color: uiTheme.text, opacity: locked ? 0.5 : 1 }}><option value="left">{t('speakers.side.left') || 'Left'}</option><option value="right">{t('speakers.side.right') || 'Right'}</option></select>
                  </div>
                </>)}
                {renderEditorFields(editingSpeaker.style, (k, v) => updateStyle(editingSpeakerId!, k, v), () => {
                  setLocalSpeakers((p) => {
                    const s = p[editingSpeakerId!]?.style || {};
                    const bg = s.bgColor || '#2563eb';
                    const tc = s.textColor || '#ffffff';
                    return { ...p, [editingSpeakerId!]: { ...p[editingSpeakerId!], preset: '', style: { ...s, bgColor: tc, textColor: bg } } };
                  });
                  setSpeakersDirty(true);
                }, locked)}
              </div>
                </div>
            ); })(            ) : leftTab === 'presets' && editingPreset ? (() => {
                const isLeft = (editingPreset.side || 'left') === 'left';
                const s = editingPreset.style;
                const PREVIEW_SCALE = 0.63;
                const AVATAR_DEFAULT = 80;
                const NAME_DEFAULT = 22;
                const FONT_DEFAULT = 30;
                const PADX_DEFAULT = 20;
                const PADY_DEFAULT = 12;
                const RADIUS_DEFAULT = 28;
                const BUBBLE_GAP_DEFAULT = 16;
                const NAME_MARGIN_DEFAULT = 4;
                const BORDER_DEFAULT = 0;

                const fontFamily = s?.fontFamily || 'system-ui';
                const fz = Math.max(10, (s?.fontSize ?? FONT_DEFAULT) * PREVIEW_SCALE);
                const fw = s?.fontWeight || 'normal';
                const py = (s?.paddingY ?? PADY_DEFAULT) * PREVIEW_SCALE;
                const px = (s?.paddingX ?? PADX_DEFAULT) * PREVIEW_SCALE;
                const br = (s?.borderRadius ?? RADIUS_DEFAULT) * PREVIEW_SCALE;
                const sharp = Math.max(3, 4 * PREVIEW_SCALE);
                const bw = s?.borderWidth ?? BORDER_DEFAULT;
                const bco = s?.borderColor || '#ffffff';
                const bop = s?.borderOpacity ?? 1;
                const rawBg = s?.bgColor || '#2563eb';
                const bg = rawBg.startsWith('#') ? rawBg : '#2563eb';
                const op = s?.opacity ?? 0.9;
                const tc = s?.textColor || '#fff';
                const ss = (s?.shadowSize ?? 1) * PREVIEW_SCALE;
                const shadow = (s?.bubbleShadow !== false) ? formatBubbleShadow(ss) : 'none';
                const textShadowFilter = (s?.textShadow !== false && ss > 0) ? `drop-shadow(0 ${Math.round(ss * 0.2)}px ${Math.max(6, ss * 0.55)}px rgba(15, 23, 42, 0.22))` : 'none';
                const avSizePx = Math.round(AVATAR_DEFAULT * PREVIEW_SCALE);
                const namePx = Math.round(NAME_DEFAULT * PREVIEW_SCALE);
                const bubbleGapPx = Math.round(BUBBLE_GAP_DEFAULT * PREVIEW_SCALE);
                const nameMarginPx = Math.round(NAME_MARGIN_DEFAULT * PREVIEW_SCALE);
                
                const nameColor = s?.nameColor || '#fff';
                const nameFontFamily = s?.nameFontFamily || fontFamily;
                const nameFontWeight = s?.nameFontWeight || '700';
                const nameText = editingPresetName || 'Preset';
                const nameStrokeWidth = Math.round((s?.nameStrokeWidth ?? 0) * PREVIEW_SCALE);
                const nameStrokeColor = s?.nameStrokeColor || '#000000';
                
                const avatarEl = <img src={resolveLocalPreviewPath(editingPreset.avatar) || `https://api.dicebear.com/7.x/initials/svg?seed=${encodeURIComponent(editingPresetName || '')}`} alt="" className="rounded-full object-cover shrink-0" style={{ width: avSizePx, height: avSizePx, border: `${Math.round((s?.avatarBorderWidth ?? 4) * PREVIEW_SCALE)}px solid ${s?.avatarBorderColor || '#fff'}`, boxShadow: shadow }} referrerPolicy="no-referrer" onError={handleAvatarError} />;
                
                const bubbleEl = (
                  <div style={{ width: 'fit-content', maxWidth: '100%', filter: textShadowFilter }}>
                    {nameText ? <div className="font-bold" style={{ color: nameColor, fontFamily: nameFontFamily, fontWeight: nameFontWeight, fontSize: `${namePx}px`, lineHeight: 1, whiteSpace: 'nowrap', marginBottom: `${nameMarginPx}px`, textAlign: isLeft ? 'left' : 'right', WebkitTextStrokeWidth: nameStrokeWidth > 0 ? `${nameStrokeWidth}px` : undefined, WebkitTextStrokeColor: nameStrokeWidth > 0 ? nameStrokeColor : undefined, paintOrder: 'stroke fill' }}>{nameText}</div> : null}
                    <div style={{ overflow: 'hidden', isolation: 'isolate', padding: `${py}px ${px}px`, backgroundClip: 'padding-box', backgroundColor: rgba(bg, op), color: tc, fontFamily, fontSize: `${fz}px`, fontWeight: fw, borderTopLeftRadius: isLeft ? `${sharp}px` : `${br}px`, borderTopRightRadius: isLeft ? `${br}px` : `${sharp}px`, borderBottomLeftRadius: `${br}px`, borderBottomRightRadius: `${br}px`, border: bw > 0 ? `${bw}px solid ${rgba(bco, bop)}` : 'none', boxShadow: shadow, width: 'fit-content', maxWidth: '100%' }}>
                      <span style={{ whiteSpace: 'pre-wrap', overflowWrap: 'break-word', lineHeight: 1.35 }}>{t('style.preview')}</span>
                    </div>
                  </div>
                );
                
                return (
              <div className="flex-1 overflow-y-auto custom-scrollbar" style={{ overflowAnchor: 'none' }}>
                <div className="sticky top-0 z-10 border-b" style={{ borderColor: uiTheme.border, backgroundColor: uiTheme.cardBg, padding: '12px 16px' }}>
                  <div className="flex items-start" style={{ flexDirection: isLeft ? 'row' : 'row-reverse', gap: `${bubbleGapPx}px` }}>
                    {avatarEl}
                    {bubbleEl}
                  </div>
                </div>
                <div className="p-4 space-y-3">
                {renderSection(t('style.presetConfig'), 'basic', <>
                  <div className="space-y-1"><span className="text-[0.625rem] opacity-70">{t('style.presetName')}</span>
                    <NameInput commitRef={nameCommitRef} key={editingPresetName} type="text" value={editingPresetName || ''} onDraftChange={setNameDirty} onCommit={(name) => handleRenamePreset(editingPresetName!, name)} className={`w-full border rounded px-2 py-1 text-xs focus:outline-none ${ic}`} style={{ backgroundColor: uiTheme.inputBg, borderColor: uiTheme.border, color: uiTheme.text }} />
                  </div>
                  <div className="space-y-1"><span className="text-[0.625rem] opacity-70">{t('speakers.avatar') || 'Avatar'}</span>
                    <div className="flex items-center gap-2">
                      <img
                        src={resolveLocalPreviewPath(editingPreset.avatar) || `https://api.dicebear.com/7.x/initials/svg?seed=${encodeURIComponent(editingPresetName || '')}`}
                        alt="" className="w-8 h-8 rounded-full border object-cover shrink-0" style={{ borderColor: uiTheme.border, backgroundColor: uiTheme.panelBgSubtle }}
                        referrerPolicy="no-referrer"
                        onError={handleAvatarError}
                      />
                      <input type="text" value={editingPreset.avatar || ''} data-paste-owner={`preset:${editingPresetName}`} onChange={(e) => updatePresetField(editingPresetName!, 'avatar', e.target.value)}
                        onPaste={createImageAwarePathPasteHandler(['png', 'jpg', 'jpeg', 'webp', 'gif', 'mp4', 'webm', 'mov', 'mkv'], `preset:${editingPresetName}`)}
                        className={`flex-1 border rounded px-2 py-1 text-xs focus:outline-none ${ic}`} style={{ backgroundColor: uiTheme.inputBg, borderColor: uiTheme.border, color: uiTheme.text }}
                        title={t('project.quickPasteFilePathTip') || '支持右键粘贴文件路径；若剪贴板里是图片，也会自动保存到缓存并填入路径。'} />
                      <button onClick={async () => { const path = await handleBrowseFile(); if (path) updatePresetField(editingPresetName!, 'avatar', path); }}
                        className="shrink-0 p-1.5 rounded-md hover:brightness-90" style={{ backgroundColor: `${secondaryThemeColor}18`, color: uiTheme.textMuted }} title={t('project.selectLocalImage') || '选择本地文件'}>
                        <FolderOpen size={14} />
                      </button>
                    </div>
                  </div>
                  <div className="space-y-1"><span className="text-[0.625rem] opacity-70">{t('speakers.side') || 'Side'}</span>
                    <select value={editingPreset.side || 'left'} onChange={(e) => updatePresetField(editingPresetName!, 'side', e.target.value)} className={`w-full border rounded px-2 py-1 text-xs focus:outline-none ${ic}`} style={{ backgroundColor: uiTheme.inputBg, borderColor: uiTheme.border, color: uiTheme.text }}><option value="left">{t('speakers.side.left') || 'Left'}</option><option value="right">{t('speakers.side.right') || 'Right'}</option></select>
                  </div>
                </>)}
                {renderEditorFields(editingPreset.style, (k, v) => updatePresetStyle(editingPresetName!, k, v), () => swapPresetBackgroundAndText(editingPresetName!))}
              </div>
                </div>
            ); })() : leftTab === 'annotations' ? (() => {
                const annot = localSpeakers['ANNOTATION'];
                if (editingAnnotPresetName && localAnnotationPresets[editingAnnotPresetName]) {
                  const editingAnnotPreset = localAnnotationPresets[editingAnnotPresetName];
                  const s = editingAnnotPreset.style;
                  const PREVIEW_SCALE = 0.5;
                  const FONT_DEFAULT = 24; const PADX_DEFAULT = 24; const PADY_DEFAULT = 12; const RADIUS_DEFAULT = 28;
                  const fontFamily = s?.fontFamily || 'system-ui';
                  const fz = Math.max(10, (s?.fontSize ?? FONT_DEFAULT) * PREVIEW_SCALE);
                  const py = (s?.paddingY ?? PADY_DEFAULT) * PREVIEW_SCALE;
                  const px = (s?.paddingX ?? PADX_DEFAULT) * PREVIEW_SCALE;
                  const br = (s?.annotationBorderRadius ?? s?.borderRadius ?? RADIUS_DEFAULT) * PREVIEW_SCALE;
                  const rawBg = s?.bgColor || '#111827';
                  const bg = rawBg.startsWith('#') ? rawBg : '#111827';
                  const op = s?.opacity ?? 0.9; const tc = s?.textColor || '#fff';
                  const ss = (s?.shadowSize ?? 1) * PREVIEW_SCALE;
                  const shadow = (s?.bubbleShadow !== false) ? formatBubbleShadow(ss) : 'none';
                  const textShadowFilter = (s?.textShadow !== false && ss > 0) ? `drop-shadow(0 ${Math.round(ss * 0.2)}px ${Math.max(6, ss * 0.55)}px rgba(15, 23, 42, 0.22))` : 'none';
                  const previewMaxWidth = Math.max(40, (s?.maxWidth ?? 720) * PREVIEW_SCALE);
                  return (
              <div className="flex-1 overflow-y-auto custom-scrollbar" style={{ '--podchat-scrollbar-thumb': scrollbarColors.thumb, '--podchat-scrollbar-thumb-hover': scrollbarColors.hover, overflowAnchor: 'none' } as React.CSSProperties}>
                <div className="sticky top-0 z-10 border-b" style={{ borderColor: uiTheme.border, backgroundColor: uiTheme.cardBg, padding: '12px 16px' }}>
                  <div style={{ display: 'flex', justifyContent: (s?.annotationAlign || 'center') === 'left' ? 'flex-start' : (s?.annotationAlign || 'center') === 'right' ? 'flex-end' : 'center' }}>
                    <div style={{ overflow: 'hidden', isolation: 'isolate', padding: `${py}px ${px}px`, backgroundClip: 'padding-box', backgroundColor: `${bg}${Math.floor(op * 255).toString(16).padStart(2, '0')}`, color: tc, fontFamily, fontSize: `${fz}px`, fontWeight: s?.fontWeight || 'normal', borderRadius: `${br}px`, boxShadow: shadow, filter: textShadowFilter, width: 'fit-content', maxWidth: `${previewMaxWidth}px`, textAlign: (s?.annotationTextAlign || 'center') as React.CSSProperties['textAlign'], lineHeight: 1.35 }}>
                      {editingAnnotPresetName}
                    </div>
                  </div>
                </div>
                <div className="p-4 space-y-3">
                  <div className="space-y-1"><span className="text-[0.625rem] opacity-70">{t('style.presetName')}</span>
                    <NameInput commitRef={nameCommitRef} key={editingAnnotPresetName} value={editingAnnotPresetName || ''} onDraftChange={setNameDirty}
                      className={`w-full border rounded px-2 py-1 text-xs ${ic}`} style={{ backgroundColor: uiTheme.inputBg, borderColor: uiTheme.border, color: uiTheme.text }}
                      onCommit={(raw) => {
                        const name = raw.trim();
                        if (!name) return false;
                        if (name === editingAnnotPresetName) return true;
                        if (!confirmOverwrite(name, true)) return false;
                        const next = { ...localAnnotationPresets };
                        const preset = next[editingAnnotPresetName];
                        delete next[editingAnnotPresetName]; next[name] = preset;
                        setLocalAnnotationPresets(next); setEditingAnnotPresetName(name);
                        setSelectedAnnotPresetIds(new Set([name])); setAnnotPresetsDirty(true);
                        setLocalSpeakers(previous => Object.fromEntries(Object.entries(previous).map(([id, speaker]) => [id,
                          speaker.type === 'annotation' || id === 'ANNOTATION'
                            ? speaker.preset === editingAnnotPresetName ? { ...speaker, preset: name }
                              : speaker.preset === name && speaker.lockPreset ? applyPresetPayload(speaker, preset) : speaker
                            : speaker])));
                        return true;
                      }} />
                  </div>
                  {renderEditorFields({ ...s, annotationStyle: true }, (k, v) => {
                    const next = { ...localAnnotationPresets, [editingAnnotPresetName]: { ...editingAnnotPreset, style: { ...(editingAnnotPreset.style || {}), [k]: v } } };
                    setLocalAnnotationPresets(next);
                    setAnnotPresetsDirty(true);
                  }, () => {
                    setLocalAnnotationPresets((p) => {
                      const style = p[editingAnnotPresetName]?.style || {};
                      const bg = style.bgColor || '#111827';
                      const tc = style.textColor || '#ffffff';
                      return { ...p, [editingAnnotPresetName]: { ...p[editingAnnotPresetName], style: { ...style, bgColor: tc, textColor: bg } } };
                    });
                    setAnnotPresetsDirty(true);
                  })}
                </div>
              </div>
              );
                }
                const s = annot?.style;
                const PREVIEW_SCALE = 0.5;
                const FONT_DEFAULT = 24;
                const PADX_DEFAULT = 24;
                const PADY_DEFAULT = 12;
                const RADIUS_DEFAULT = 28;

                const fontFamily = s?.fontFamily || 'system-ui';
                const fz = Math.max(10, (s?.fontSize ?? FONT_DEFAULT) * PREVIEW_SCALE);
                const fw = s?.fontWeight || 'normal';
                const py = (s?.paddingY ?? PADY_DEFAULT) * PREVIEW_SCALE;
                const px = (s?.paddingX ?? PADX_DEFAULT) * PREVIEW_SCALE;
                const br = (s?.annotationBorderRadius ?? s?.borderRadius ?? RADIUS_DEFAULT) * PREVIEW_SCALE;
                const rawBg = s?.bgColor || '#111827';
                const bg = rawBg.startsWith('#') ? rawBg : '#111827';
                const op = s?.opacity ?? 0.9;
                const tc = s?.textColor || '#fff';
                const ss = (s?.shadowSize ?? 1) * PREVIEW_SCALE;
                const shadow = (s?.bubbleShadow !== false) ? formatBubbleShadow(ss) : 'none';
                const textShadowFilter = (s?.textShadow !== false && ss > 0) ? `drop-shadow(0 ${Math.round(ss * 0.2)}px ${Math.max(6, ss * 0.55)}px rgba(15, 23, 42, 0.22))` : 'none';
                const previewMaxWidth = Math.max(40, (s?.maxWidth ?? 720) * PREVIEW_SCALE);
                const textAlign = s?.annotationTextAlign || 'center';
                
                return (
              <div className="flex-1 overflow-y-auto custom-scrollbar" style={{ '--podchat-scrollbar-thumb': scrollbarColors.thumb, '--podchat-scrollbar-thumb-hover': scrollbarColors.hover, overflowAnchor: 'none' } as React.CSSProperties}>
                <div className="sticky top-0 z-10 border-b" style={{ borderColor: uiTheme.border, backgroundColor: uiTheme.cardBg, padding: '12px 16px' }}>
                  <div style={{ display: 'flex', justifyContent: (s?.annotationAlign || 'center') === 'left' ? 'flex-start' : (s?.annotationAlign || 'center') === 'right' ? 'flex-end' : 'center' }}>
                    <div style={{ overflow: 'hidden', isolation: 'isolate', padding: `${py}px ${px}px`, backgroundClip: 'padding-box', backgroundColor: `${bg}${Math.floor(op * 255).toString(16).padStart(2, '0')}`, color: tc, fontFamily, fontSize: `${fz}px`, fontWeight: fw, borderRadius: `${br}px`, boxShadow: shadow, filter: textShadowFilter, width: 'fit-content', maxWidth: `${previewMaxWidth}px`, textAlign: textAlign as React.CSSProperties['textAlign'], lineHeight: 1.35 }}>
                      {t('speakers.annotationPreview')}
                    </div>
                  </div>
                </div>
                <div className="p-4 space-y-3">
                {Object.keys(localAnnotationPresets).length > 0 && (
                  <div className="space-y-1">
                    <span className="text-[0.625rem] opacity-70">{t('style.applyAnnotationPreset')}</span>
                    <select value={annot?.preset || ''} onChange={(e) => {
                      const val = e.target.value;
                      if (!val) { updateSpeaker('ANNOTATION', (s) => ({ ...s, preset: '' })); return; }
                      const presetData = normalizePresetPayload(localAnnotationPresets[val]);
                      if (!presetData) return;
                      if (isRelativePathLike(presetData?.avatar)) {
                        setToastMsg(t('preset.avatarRelativeWarning') || '该预设头像为相对路径，可能在其他项目失效；可在预设管理器中「持久化预设头像到 avatar 文件夹」');
                      }
                      updateSpeaker('ANNOTATION', (s) => ({ ...s, preset: val, side: presetData.side || s.side, style: { ...s.style, ...(presetData.style || {}) } }), true);
                    }} className={`w-full border rounded px-2 py-1 text-xs focus:outline-none ${ic}`} style={{ backgroundColor: uiTheme.inputBg, borderColor: uiTheme.border, color: uiTheme.text }}>
                      <option value="">{annot?.preset ? (t('speakers.custom') || 'Custom') : (t('speakers.applyPreset') || 'Apply preset')}</option>
                      {Object.keys(localAnnotationPresets).map((p) => <option key={p} value={p}>{p}</option>)}
                    </select>
                  </div>
                )}
                {renderSection(t('style.position'), 'position', <>
                  <div className="grid grid-cols-2 gap-2">
                    <div className="space-y-1">
                      <span className="text-[0.625rem] opacity-70">{t('annotation.position')}</span>
                      <select value={s?.annotationPosition || 'bottom'} onChange={(e) => { updateStyle('ANNOTATION', 'annotationPosition', e.target.value); }} className={`w-full border rounded px-2 py-1 text-xs focus:outline-none ${ic}`} style={{ backgroundColor: uiTheme.inputBg, borderColor: uiTheme.border, color: uiTheme.text }}>
                        <option value="top">{t('annotation.position.top')}</option>
                        <option value="bottom">{t('annotation.position.bottom')}</option>
                      </select>
                    </div>
                    <div className="space-y-1">
                      <span className="text-[0.625rem] opacity-70">{t('annotation.align')}</span>
                      <select value={s?.annotationAlign || 'center'} onChange={(e) => { updateStyle('ANNOTATION', 'annotationAlign', e.target.value); }} className={`w-full border rounded px-2 py-1 text-xs focus:outline-none ${ic}`} style={{ backgroundColor: uiTheme.inputBg, borderColor: uiTheme.border, color: uiTheme.text }}>
                        <option value="left">{t('annotation.align.left')}</option>
                        <option value="center">{t('annotation.align.center')}</option>
                        <option value="right">{t('annotation.align.right')}</option>
                      </select>
                    </div>
                  </div>
                  <div className="grid grid-cols-2 gap-2">
                    <div className="space-y-1">
                      <span className="text-[0.625rem] opacity-70">{t('annotation.textAlign')}</span>
                      <select value={s?.annotationTextAlign || 'center'} onChange={(e) => { updateStyle('ANNOTATION', 'annotationTextAlign', e.target.value); }} className={`w-full border rounded px-2 py-1 text-xs focus:outline-none ${ic}`} style={{ backgroundColor: uiTheme.inputBg, borderColor: uiTheme.border, color: uiTheme.text }}>
                        <option value="left">{t('annotation.textAlign.left')}</option>
                        <option value="center">{t('annotation.textAlign.center')}</option>
                        <option value="right">{t('annotation.textAlign.right')}</option>
                      </select>
                    </div>
                    <div className="space-y-1">
                      <span className="text-[0.625rem] opacity-70">{t('annotation.followGlobalPadding')}</span>
                      <button type="button" onClick={() => { updateStyle('ANNOTATION', 'annotationFollowGlobalPadding', !(s?.annotationFollowGlobalPadding !== false)); }}
                        className="w-full rounded-md border px-2 py-1 text-xs" style={{ backgroundColor: (s?.annotationFollowGlobalPadding !== false) ? `${secondaryThemeColor}14` : uiTheme.panelBgSubtle, borderColor: (s?.annotationFollowGlobalPadding !== false) ? `${secondaryThemeColor}55` : uiTheme.border, color: uiTheme.text }}>
                        {(s?.annotationFollowGlobalPadding !== false) ? t('common.enabled') : t('common.disabled')}
                      </button>
                    </div>
                  </div>
                </>)}
                {renderSection(t('speakers.typography'), 'typography', <>
                  <div className="space-y-1"><span className="text-[0.625rem] opacity-70">{t('speakers.font')}</span>{renderFontField((k, v) => updateStyle('ANNOTATION', k, v), s?.fontFamily)}</div>
                  <div className="grid grid-cols-2 gap-2">
                    <div className="space-y-1"><span className="text-[0.625rem] opacity-70">{t('speakers.fontSize')}</span>{renderNum((k, v) => updateStyle('ANNOTATION', k, v), 'fontSize', s?.fontSize ?? 24)}</div>
                    <div className="space-y-1"><span className="text-[0.625rem] opacity-70">{t('speakers.fontWeight')}</span>{renderSel((k, v) => updateStyle('ANNOTATION', k, v), 'fontWeight', s?.fontWeight || 'normal', ['normal','bold','bolder','lighter','100','300','500','700','900'])}</div>
                  </div>
                </>)}
                {renderSection(t('project.animationStyle'), 'animation', <>
                  <div className="grid grid-cols-2 gap-2">
                     <div className="space-y-1"><span className="text-[0.625rem] opacity-70">{t('project.animationStyle')}</span>{renderSel((k, v) => updateStyle('ANNOTATION', k, v), 'animationStyle', s?.animationStyle || 'rise', ['none','fade','rise','pop','slide','blur'])}</div>
                    <div className="space-y-1"><span className="text-[0.625rem] opacity-70">{t('speakers.shadow')}</span>{renderNum((k, v) => updateStyle('ANNOTATION', k, v), 'shadowSize', s?.shadowSize ?? 1, 0, 64)}</div>
                  </div>
                  <div className="grid grid-cols-2 gap-2">
                    <div className="space-y-1"><span className="text-[0.625rem] opacity-70">{t('speakers.bubbleShadow')}</span>{renderToggle((k, v) => updateStyle('ANNOTATION', k, v), 'bubbleShadow', s?.bubbleShadow !== false)}</div>
                    <div className="space-y-1"><span className="text-[0.625rem] opacity-70">{t('speakers.textShadow')}</span>{renderToggle((k, v) => updateStyle('ANNOTATION', k, v), 'textShadow', s?.textShadow !== false)}</div>
                  </div>
                </>)}
                {renderSection(t('style.bubbleStyle'), 'bubble', <>
                  <div className="grid grid-cols-2 gap-2">
                    <div className="space-y-1"><span className="text-[0.625rem] opacity-70">{t('style.backgroundColor')}</span>{renderColor((k, v) => updateStyle('ANNOTATION', k, v), 'bgColor', s?.bgColor)}</div>
                    <div className="space-y-1"><span className="text-[0.625rem] opacity-70">{t('style.textColor')}</span>{renderColor((k, v) => updateStyle('ANNOTATION', k, v), 'textColor', s?.textColor)}</div>
                  </div>
                  <div className="grid grid-cols-2 gap-2">
                    <div className="space-y-1"><span className="text-[0.625rem] opacity-70">{t('speakers.paddingX')}</span>{renderNum((k, v) => updateStyle('ANNOTATION', k, v), 'paddingX', s?.paddingX ?? 24)}</div>
                    <div className="space-y-1"><span className="text-[0.625rem] opacity-70">{t('speakers.paddingY')}</span>{renderNum((k, v) => updateStyle('ANNOTATION', k, v), 'paddingY', s?.paddingY ?? 12)}</div>
                  </div>
                  <div className="grid grid-cols-2 gap-2">
                    <div className="space-y-1"><span className="text-[0.625rem] opacity-70">{t('annotation.marginX')}</span>{renderNum((k, v) => updateStyle('ANNOTATION', k, v), 'annotationMarginX', s?.annotationMarginX ?? 0, 0)}</div>
                    <div className="space-y-1"><span className="text-[0.625rem] opacity-70">{t('speakers.margin')}</span>{renderNum((k, v) => updateStyle('ANNOTATION', k, v), 'margin', s?.margin ?? 12)}</div>
                  </div>
                  <div className="grid grid-cols-2 gap-2">
                    <div className="space-y-1"><span className="text-[0.625rem] opacity-70">{t('annotation.roundness')}</span>{renderNum((k, v) => updateStyle('ANNOTATION', k, v), 'annotationBorderRadius', s?.annotationBorderRadius ?? s?.borderRadius ?? 28)}</div>
                    <div className="space-y-1"><span className="text-[0.625rem] opacity-70">{t('speakers.opacity')}</span>{renderRange((k, v) => updateStyle('ANNOTATION', k, v), 'opacity', s?.opacity ?? 0.9, 0, 1, 0.05)}</div>
                  </div>
                  <div className="space-y-1"><span className="text-[0.625rem] opacity-70">{t('annotation.maxWidth')}</span>{renderNum((k, v) => updateStyle('ANNOTATION', k, v), 'maxWidth', s?.maxWidth ?? 720)}</div>
                </>)}
              </div>
              </div>
              );
            })() : (
              <div className="flex-1 flex items-center justify-center text-sm opacity-50">{t('speakers.applyPreset') || 'Select a speaker to edit'}</div>
            )}
            <div className="px-4 py-3 border-t flex items-center justify-between gap-2" style={{ borderColor: uiTheme.border }}>
              {leftTab === 'presets' && typeof window !== 'undefined' && window.electron && (
                <button onClick={() => void handlePersistAllPresetAvatars()} className="px-3 py-2 rounded-xl text-xs transition-all duration-300"
                  style={{ border: `1px solid ${secondaryThemeColor}55`, color: secondaryTextColor, backgroundColor: `${secondaryThemeColor}12` }}
                  title={t('preset.persistAvatarHint')}>
                  {t('preset.persistAvatar') || '持久化全部预设头像'}
                </button>
              )}
              <button aria-label={t('common.close')} onClick={requestClose} className="px-4 py-2 rounded-xl text-sm" style={{ backgroundColor: uiTheme.panelBgSubtle, color: uiTheme.text }}>{t('common.close')}</button>
            </div>
          </div>
        </div>
      </SettingsDialogPanel>
      {saveError && <p role="alert" className="fixed bottom-4 text-red-500">{saveError}</p>}
      {nameDirty && <p role="status" className="fixed bottom-4">{t('input.namePending')}</p>}
      {closePrompt && <DraftGuard isDarkMode={isDarkMode} themeColor={themeColor} secondaryThemeColor={secondaryThemeColor} language={language} busy={saving} error={saveError} onSave={() => void saveAll(true)} onDiscard={onClose} onCancel={() => setClosePrompt(false)} />}
      {deletePrompt && <Dialog aria-label={t('speakers.reassign')} onClose={() => setDeletePrompt(null)} className="fixed inset-0 z-[2100] flex items-center justify-center bg-black/60 p-4">
        <div className="rounded-xl p-5 space-y-4" style={{ backgroundColor: uiTheme.panelBg, color: uiTheme.text }}>
          <p>{t('speakers.reassign')}</p>
          <select aria-label={t('speakers.reassign')} value={replacement} onChange={e => setReplacement(e.target.value)} style={{ backgroundColor: uiTheme.inputBg }}>
            {Object.entries(localSpeakers).filter(([id, speaker]) => !deletePrompt.includes(id) && id !== 'ANNOTATION' && speaker.type !== 'annotation').map(([id, speaker]) => <option key={id} value={id}>{speaker.name || id}</option>)}
          </select>
          <button onClick={() => deleteSpeakers(deletePrompt, replacement)}>{t('common.delete')}</button>
          <button onClick={() => setDeletePrompt(null)}>{t('common.cancel')}</button>
        </div>
      </Dialog>}
      {toastMsg && <Toast isDarkMode={isDarkMode} themeColor={themeColor} message={toastMsg.message} type={toastMsg.type} />}
    </Dialog>
  );
});
