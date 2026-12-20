import { Camera, Maximize, Minimize, Pause, Play } from 'lucide-react';
import { useCallback, useEffect, useState, type MouseEventHandler, type RefObject } from 'react';
import { translate, type Language } from '../i18n';
import { hasOpenDialog } from '../utils/dialogStack';
import { formatClockTime } from '../utils/timeInput';

interface Props {
  area: RefObject<HTMLDivElement | null>;
  language: Language;
  color: string;
  currentTime: number;
  duration: number;
  playing: boolean;
  onPlayPause: () => void;
  onSeek: (time: number) => void;
  onCopy: MouseEventHandler<HTMLButtonElement>;
  onError: (message: string, type: 'error') => void;
}

export function PreviewControls({ area, language, color, currentTime, duration, playing, onPlayPause, onSeek, onCopy, onError }: Props) {
  const [fullscreen, setFullscreen] = useState(false);
  const t = (key: string) => translate(language, key);
  const toggleFullscreen = useCallback(async (preview: HTMLDivElement | null) => {
    if (!preview) return;
    try {
      if (document.fullscreenElement === preview) await document.exitFullscreen();
      else await preview.requestFullscreen({ navigationUI: 'hide' });
    } catch {
      onError(translate(language, 'player.fullscreenFailed'), 'error');
    }
  }, [language, onError]);

  useEffect(() => {
    const sync = () => {
      const active = document.fullscreenElement === area.current;
      setFullscreen(active);
      if (active) area.current?.focus({ preventScroll: true });
    };
    const keydown = (event: KeyboardEvent) => {
      if (event.defaultPrevented || event.isComposing || hasOpenDialog()) return;
      const active = document.fullscreenElement === area.current;
      if (event.key === 'F11' || (active && event.key === 'Escape')) {
        event.preventDefault();
        if (!event.repeat) void toggleFullscreen(area.current);
      } else if (active && event.code === 'Space' && !(event.target instanceof HTMLButtonElement)) {
        event.preventDefault();
        if (!event.repeat) onPlayPause();
      }
    };
    document.addEventListener('fullscreenchange', sync);
    window.addEventListener('keydown', keydown);
    return () => {
      document.removeEventListener('fullscreenchange', sync);
      window.removeEventListener('keydown', keydown);
    };
  }, [area, toggleFullscreen, onPlayPause]);

  useEffect(() => {
    const preview = area.current;
    if (!preview || !fullscreen) return;
    let timer: number;
    const wake = (event: PointerEvent) => {
      preview.classList.remove('preview-idle');
      window.clearTimeout(timer);
      if (!event.buttons) timer = window.setTimeout(() => preview.classList.add('preview-idle'), 2000);
    };
    preview.classList.add('preview-idle');
    preview.addEventListener('pointermove', wake);
    preview.addEventListener('pointerdown', wake);
    window.addEventListener('pointerup', wake);
    window.addEventListener('pointercancel', wake);
    return () => {
      window.clearTimeout(timer);
      preview.classList.remove('preview-idle');
      preview.removeEventListener('pointermove', wake);
      preview.removeEventListener('pointerdown', wake);
      window.removeEventListener('pointerup', wake);
      window.removeEventListener('pointercancel', wake);
    };
  }, [area, fullscreen]);

  if (!fullscreen) return <div className="preview-tools absolute bottom-1 left-1 z-50" style={{ color }}>
    <button type="button" title={t('app.previewCopied')} onClick={onCopy}><Camera size={18} /></button>
    {document.fullscreenEnabled && <div className="preview-expand absolute bottom-full left-0 pb-1.5">
      <button type="button" title={t('player.fullscreen')} aria-label={t('player.fullscreen')} onClick={() => toggleFullscreen(area.current)}><Maximize size={18} /></button>
    </div>}
  </div>;

  return <div className="fullscreen-controls absolute inset-x-0 bottom-0 z-50 px-4 pb-4 pt-6 sm:px-8 sm:pb-6">
    <div className="mx-auto flex max-w-5xl items-center gap-2 rounded-2xl bg-black/75 px-3 py-2 text-white sm:gap-4">
      <button type="button" className="p-2" title={t(playing ? 'player.pause' : 'player.play')} onClick={onPlayPause}>
        {playing ? <Pause size={20} fill="currentColor" /> : <Play size={20} fill="currentColor" />}
      </button>
      <span className="font-mono text-xs">{formatClockTime(currentTime, false)}</span>
      <input type="range" min={0} max={duration} step="0.01" disabled={!duration} value={Math.min(currentTime, duration)}
        aria-label={t('player.timeline')} aria-valuetext={formatClockTime(currentTime)} onChange={event => onSeek(event.target.valueAsNumber)}
        className="min-w-0 flex-1 cursor-pointer" style={{ accentColor: color }} />
      <span className="font-mono text-xs">{formatClockTime(duration, false)}</span>
      <button type="button" className="p-2" title={t('player.exitFullscreen')} onClick={() => toggleFullscreen(area.current)}><Minimize size={20} /></button>
    </div>
  </div>;
}
