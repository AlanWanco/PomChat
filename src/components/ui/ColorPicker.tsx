import { useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Pipette, X } from 'lucide-react';
import { HexColorPicker } from 'react-colorful';
import { translate, type Language } from '../../i18n';
import type { createThemeTokens } from '../../theme';

interface PickerProps {
  value: string;
  onChange: (hex: string) => void;
  theme: ReturnType<typeof createThemeTokens>;
  language: Language;
  disabled?: boolean;
  'data-testid'?: string;
}

const EyeDropper = (window as Window & { EyeDropper?: new () => {
  open(options: { signal: AbortSignal }): Promise<{ sRGBHex: string }>;
} }).EyeDropper;

export function ColorPicker({ value, onChange, theme, language, disabled, 'data-testid': testId }: PickerProps) {
  const [open, setOpen] = useState(false);
  const [failed, setFailed] = useState(false);
  const trigger = useRef<HTMLButtonElement>(null);
  const popup = useRef<HTMLDivElement>(null);
  const sampling = useRef<AbortController | null>(null);
  const t = (key: string) => translate(language, key);
  const raw = value.trim();
  const hex = (/^#[a-f\d]{3}$/i.test(raw) ? raw.replace(/[a-f\d]/gi, '$&$&')
    : /^#[a-f\d]{6}([a-f\d]{2})?$/i.test(raw) ? raw.slice(0, 7) : '#FFFFFF').toUpperCase();
  const commit = (next: string) => onChange((next + (/^#[a-f\d]{8}$/i.test(raw) ? raw.slice(7) : '')).toUpperCase());
  const close = () => {
    setOpen(false);
    trigger.current?.focus({ preventScroll: true });
  };

  useLayoutEffect(() => {
    if (!open) return;
    const panel = popup.current!;
    const button = trigger.current!;
    const position = () => {
      const rect = button.getBoundingClientRect();
      const top = rect.bottom + 6 + panel.offsetHeight <= innerHeight - 8 ? rect.bottom + 6 : rect.top - panel.offsetHeight - 6;
      panel.style.top = `${Math.max(8, top)}px`;
      panel.style.left = `${Math.max(8, Math.min(rect.left, innerWidth - panel.offsetWidth - 8))}px`;
    };
    const outside = (event: Event) => {
      if (!sampling.current && event.target instanceof Node && !panel.contains(event.target) && !button.contains(event.target)) setOpen(false);
    };
    position();
    panel.focus({ preventScroll: true });
    window.addEventListener('resize', position);
    document.addEventListener('scroll', outside, true);
    document.addEventListener('pointerdown', outside, true);
    document.addEventListener('focusin', outside);
    return () => {
      sampling.current?.abort();
      window.removeEventListener('resize', position);
      document.removeEventListener('scroll', outside, true);
      document.removeEventListener('pointerdown', outside, true);
      document.removeEventListener('focusin', outside);
    };
  }, [open]);

  const sample = async () => {
    if (!EyeDropper) return;
    const controller = new AbortController();
    sampling.current = controller;
    setFailed(false);
    try {
      const result = await new EyeDropper().open({ signal: controller.signal });
      commit(result.sRGBHex);
    } catch (error) {
      if (!(error instanceof DOMException && error.name === 'AbortError')) setFailed(true);
    } finally {
      sampling.current = null;
    }
  };

  return <>
    <button ref={trigger} type="button" className="color-swatch" disabled={disabled} data-testid={testId}
      aria-label={`${t('audioViz.color')} ${hex}`} aria-haspopup="dialog" aria-expanded={open}
      onClick={() => { setFailed(false); setOpen(!open); }}>
      <span className="block h-full w-full rounded-sm" style={{ backgroundColor: hex }} />
    </button>
    {open && createPortal(<div ref={popup} role="dialog" data-dialog-popup="true" tabIndex={-1} aria-label={t('audioViz.color')}
      className="color-picker fixed z-[9999] w-64 max-w-[calc(100vw-16px)] max-h-[calc(100dvh-16px)] overflow-auto rounded-xl border p-3 shadow-xl outline-none"
      style={{ color: theme.text, backgroundColor: theme.panelBgElevated, borderColor: theme.border }}
      onKeyDown={event => {
        if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); close(); }
      }}>
      <div className="mb-2 flex items-center gap-2">
        <span className="size-5 rounded border" style={{ backgroundColor: hex, borderColor: theme.border }} />
        <span className="flex-1 font-mono text-sm">{hex}</span>
        {EyeDropper && <button type="button" className="p-1" title={t('picker.sample')} onClick={sample}><Pipette size={16} /></button>}
        <button type="button" className="p-1" title={t('common.close')} onClick={close}><X size={16} /></button>
      </div>
      {failed && <p role="alert" className="text-xs">{t('picker.failed')}</p>}
      <HexColorPicker color={hex} onChange={commit} />
      <div className="mt-3 flex gap-2">
        {['R', 'G', 'B'].map((channel, index) => {
          const start = 1 + index * 2;
          const current = parseInt(hex.slice(start, start + 2), 16);
          return <label key={channel} className="min-w-0 flex-1 text-center text-xs" style={{ color: theme.textMuted }}>
            <input type="number" min={0} max={255} value={current} onFocus={event => event.target.select()}
              className="mb-1 block h-8 w-full rounded-md border text-center text-sm tabular-nums"
              style={{ color: theme.text, backgroundColor: theme.inputBg, borderColor: theme.border }}
              onChange={event => {
                const n = Math.min(255, Math.max(0, Math.round(Number(event.target.value))));
                commit(hex.slice(0, start) + n.toString(16).padStart(2, '0') + hex.slice(start + 2));
              }} />{channel}
          </label>;
        })}
      </div>
    </div>, document.body)}
  </>;
}
