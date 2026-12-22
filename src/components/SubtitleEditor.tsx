import { useRef, useState, type ClipboardEventHandler } from 'react';
import { SubtitleFormatBar } from './SubtitleFormatBar';
import { ChevronLeft, ChevronRight, X } from 'lucide-react';
import type { SubtitleItem } from '../hooks/useAssSubtitle';
import { translate, type Language } from '../i18n';
import { createThemeTokens, getSecondaryTextColor, rgba } from '../theme';
import { formatClockTime, parseTimeInput } from '../utils/timeInput';
import { ChatAnnotationBubble, ChatMessageBubble } from './chat/SharedChatBubbles';
import { SpeakerPicker, type SpeakerPickerOption } from './SpeakerPicker';
import { Dialog } from './ui/Dialog';
import { DraftGuard } from './ui/DraftGuard';
import { TimeInput } from './ui/TimeInput';

interface Props {
  subtitles: SubtitleItem[];
  index: number;
  speakers: SpeakerPickerOption[];
  language: Language;
  isDarkMode: boolean;
  themeColor: string;
  secondaryThemeColor: string;
  resolveAssetSrc: (src: string) => string | undefined;
  onUpdate: (id: string, updates: Partial<SubtitleItem>) => void;
  onNavigate: (target: SubtitleItem | null) => void;
  onPaste: ClipboardEventHandler<HTMLTextAreaElement>;
}

function draftFor(sub: SubtitleItem) {
  return {
    start: formatClockTime(sub.start), end: formatClockTime(sub.end), text: sub.text,
    speakerId: sub.speakerId, visible: sub.visible !== false, clearBubblesBefore: !!sub.clearBubblesBefore,
  };
}

export function SubtitleEditor({ subtitles, index, speakers, language, isDarkMode, themeColor, secondaryThemeColor, resolveAssetSrc, onUpdate, onNavigate, onPaste }: Props) {
  const sub = subtitles[index];
  const editor = useRef<HTMLTextAreaElement>(null);
  const [draft, setDraft] = useState(() => draftFor(sub));
  const [pending, setPending] = useState<SubtitleItem | null | undefined>();
  const t = (key: string) => translate(language, key);
  const theme = createThemeTokens(themeColor, isDarkMode);
  const accent = getSecondaryTextColor(secondaryThemeColor, isDarkMode);
  const fieldStyle = { backgroundColor: theme.inputBg, borderColor: rgba(themeColor, 0.24), color: theme.text };
  const start = parseTimeInput(draft.start);
  const end = parseTimeInput(draft.end);
  const speaker = speakers.find(([id]) => id === draft.speakerId)?.[1];
  const previewItem = { key: sub.id, start: start ?? sub.start, end: end ?? sub.end, text: draft.text, speakerId: draft.speakerId };
  const previewLayout = { bubbleScale: 1, animationDuration: 0, compactSpacing: 0, showAvatar: false, showTimestamp: false };
  const renderImage: NonNullable<React.ComponentProps<typeof ChatMessageBubble>['renderInlineImage']> = ({ src, alt, key, style }) => (
    <img key={key} src={resolveAssetSrc(src) || src} alt={alt} style={{ ...style, maxWidth: '100%' }} />
  );

  function navigate(target: SubtitleItem | null) {
    setPending(undefined);
    if (target) setDraft(draftFor(target));
    onNavigate(target);
  }

  function requestNavigation(target: SubtitleItem | null) {
    const initial = draftFor(sub);
    if ((Object.keys(initial) as (keyof typeof initial)[]).some(key => initial[key] !== draft[key])) setPending(target);
    else navigate(target);
  }

  function save() {
    if (start === null || end === null || start < 0 || end < start) return;
    const initial = draftFor(sub);
    const from = draft.start === initial.start ? sub.start : start;
    const to = draft.end === initial.end ? sub.end : end;
    onUpdate(sub.id, {
      start: from, end: to, duration: Number((to - from).toFixed(3)), text: draft.text,
      ...(draft.speakerId !== sub.speakerId && { speakerId: draft.speakerId }),
      visible: draft.visible, clearBubblesBefore: draft.clearBubblesBefore,
    });
    navigate(pending ?? null);
  }

  return <>
    <Dialog aria-label={t('subtitle.contextEdit')} onClose={() => requestNavigation(null)} onSave={save}
      className="fixed inset-0 z-[120] flex items-center justify-center bg-black/55 backdrop-blur-sm p-3">
      <div className="flex max-h-[94dvh] w-full max-w-2xl flex-col overflow-hidden rounded-[28px] border shadow-2xl"
        style={{ background: `linear-gradient(180deg, ${theme.panelBgElevated}, ${theme.panelBg})`, borderColor: theme.border, color: theme.text }}>
        <div className="flex shrink-0 items-center gap-3 border-b px-4 py-3 sm:px-6" style={{ borderColor: theme.border }}>
          <h3 className="text-xl font-semibold">{t('subtitle.contextEdit')}</h3>
          <span aria-live="polite" className="font-mono text-xs" style={{ color: theme.textMuted }}>{index + 1} / {subtitles.length}</span>
          <button type="button" aria-label={t('common.close')} onClick={() => requestNavigation(null)} className="ml-auto rounded-full p-2" style={{ backgroundColor: theme.panelBgSubtle }}><X size={16} /></button>
        </div>
        <div className="custom-scrollbar min-h-0 space-y-4 overflow-y-auto p-4 sm:px-6">
          <div className="grid grid-cols-2 gap-3">
            {([-1, 1] as const).map(step => {
              const neighbor = subtitles[index + step];
              const label = t(step < 0 ? 'subtitle.previous' : 'subtitle.next');
              const name = neighbor && (speakers.find(([id]) => id === neighbor.speakerId)?.[1].name || neighbor.speakerId);
              return <button key={step} type="button" disabled={!neighbor} onClick={() => requestNavigation(neighbor)} title={neighbor?.text}
                className="min-w-0 rounded-xl border px-3 py-2 text-left transition-colors enabled:hover:brightness-110 disabled:opacity-40 motion-reduce:transition-none"
                style={{ backgroundColor: theme.panelBgSubtle, borderColor: theme.border }}>
                <span className="flex items-center gap-1 text-xs" style={{ color: accent }}>
                  {step < 0 && <ChevronLeft size={14} />}{label}{step > 0 && <ChevronRight size={14} />}
                  <span className="ml-auto truncate" style={{ color: theme.textMuted }}>{name}</span>
                </span>
                <span className="mt-1 block truncate text-sm">{neighbor?.text || '—'}</span>
              </button>;
            })}
          </div>
          <div key={sub.id} className="grid grid-cols-2 items-start gap-3 sm:grid-cols-3">
            {(['start', 'end'] as const).map(field => <TimeInput key={field} language={language} field={field} start={start ?? 0} end={end ?? Infinity}
              formatClock={formatClockTime} value={draft[field]} onValueChange={value => setDraft(prev => ({ ...prev, [field]: value }))}
              className="min-w-0 rounded-xl border px-2.5 py-2 font-mono text-sm" style={fieldStyle} />)}
            <div className="col-span-2 flex min-w-0 flex-col gap-1 text-xs sm:col-span-1">
              {t('import.name')}
              <SpeakerPicker options={speakers} value={draft.speakerId} onChange={speakerId => setDraft(prev => ({ ...prev, speakerId }))}
                accentColor={secondaryThemeColor} theme={theme} ariaLabel={t('subtitle.changeSpeaker')} buttonClassName="w-full rounded-xl px-3 py-2 text-sm" />
            </div>
          </div>
          <div className="space-y-1 text-[0.6875rem] leading-4" style={{ color: theme.textMuted }}>
            <SubtitleFormatBar editor={editor} language={language} theme={theme} />
            <textarea ref={editor} key={sub.id} aria-label={t('subtitle.contextEdit')} data-paste-owner={`modal:${sub.id}`} rows={3} value={draft.text}
              onChange={e => setDraft({ ...draft, text: e.target.value })} onPaste={onPaste}
              onKeyDown={e => { if (!e.nativeEvent.isComposing && e.key === 'Enter' && (e.ctrlKey || e.metaKey)) { e.preventDefault(); save(); } }}
              className="block min-h-20 w-full resize-y rounded-xl border p-3 text-sm" style={fieldStyle} />
            <p>{t('subtitle.imagePasteHint')}</p>
          </div>
          <section aria-label={t('subtitle.preview')} className="rounded-xl border px-3 py-2" style={{ borderColor: theme.border, backgroundColor: theme.panelBgSubtle }}>
            <div className="mb-1 text-xs" style={{ color: theme.textMuted }}>{t('subtitle.preview')}</div>
            <div key={sub.id} className="custom-scrollbar max-h-32 overflow-auto p-1 [overflow-wrap:anywhere]">
              {!draft.visible ? <span className="inline-flex items-center gap-2 text-xs" style={{ color: theme.textMuted }}>{t('subtitle.hiddenPreview')}</span> : speaker && (speaker.type === 'annotation'
                ? <ChatAnnotationBubble item={previewItem} speaker={speaker} currentTime={previewItem.start} layoutScale={0.55} chatLayout={previewLayout} renderInlineImage={renderImage} />
                : <ChatMessageBubble item={previewItem} speaker={speaker} currentTime={previewItem.start} layoutScale={0.5} canvasWidth={600} bubbleMaxWidthOverridePx="90%" chatLayout={previewLayout} renderInlineImage={renderImage}
                    renderBubble={({ outerStyle, contentStyle, children }) => <div style={outerStyle}><div style={contentStyle}>{children}</div></div>} />)}
            </div>
          </section>
          <div className="flex flex-wrap gap-x-6 gap-y-2 text-sm">
            {(['visible', 'clearBubblesBefore'] as const).map(field => <label key={field} className="flex items-center gap-2">
              <input type="checkbox" className="size-4" checked={draft[field]} onChange={e => setDraft({ ...draft, [field]: e.target.checked })} style={{ accentColor: secondaryThemeColor }} />
              {t(field === 'visible' ? 'subtitle.visibleOne' : 'subtitle.clearBubblesBefore')}
            </label>)}
            <p className="w-full text-xs" style={{ color: theme.textMuted }}>{t('subtitle.clearBubblesBeforeHint')}</p>
          </div>
        </div>
        <div className="flex shrink-0 justify-end gap-2 border-t px-4 py-3 sm:px-6" style={{ borderColor: theme.border }}>
          <button type="button" onClick={() => requestNavigation(null)} className="rounded-xl border px-4 py-2 text-sm" style={{ borderColor: theme.border, backgroundColor: theme.panelBgSubtle }}>{t('common.cancel')}</button>
          <button type="button" onClick={save} className="rounded-xl px-4 py-2 text-sm text-white" style={{ backgroundColor: secondaryThemeColor }}>{t('subtitle.save')}</button>
        </div>
      </div>
    </Dialog>
    {pending !== undefined && <DraftGuard language={language} isDarkMode={isDarkMode} themeColor={themeColor} secondaryThemeColor={secondaryThemeColor}
      onCancel={() => setPending(undefined)} onDiscard={() => navigate(pending)} onSave={save} />}
  </>;
}
