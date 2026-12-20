import { useState, type RefObject } from 'react';
import { Bold, ImagePlus, Italic, Strikethrough, Baseline } from 'lucide-react';
import { translate, type Language } from '../i18n';
import type { ThemeTokens } from '../theme';
import { captureTextInsertion, insertTextUndoably } from '../utils/undoableTextInput';
import { ColorPicker } from './ui/ColorPicker';

export function SubtitleFormatBar({ editor, language, theme }: {
  editor: RefObject<HTMLTextAreaElement | null>;
  language: Language;
  theme: ThemeTokens;
}) {
  const [color, setColor] = useState('#ff4d4f');
  const commands = [
    [Bold, 'fontWeight.bold', '**', '**'],
    [Italic, 'subtitle.italic', '*', '*'],
    [Strikethrough, 'subtitle.strike', '~~', '~~'],
    [Baseline, 'subtitle.textColor', `<color=${color}>`, '</color>'],
    [ImagePlus, 'subtitle.insertImage', '![', ']()'],
  ] as const;

  function insert(prefix: string, suffix: string) {
    const target = editor.current;
    if (!target) return;
    const snapshot = captureTextInsertion(target);
    const selected = snapshot.value.slice(snapshot.selectionStart, snapshot.selectionEnd);
    if (!insertTextUndoably(snapshot, prefix + selected + suffix)) return;
    const start = snapshot.selectionStart + prefix.length;
    if (prefix === '![') {
      const path = start + selected.length + 2;
      target.setSelectionRange(path, path);
    } else {
      target.setSelectionRange(start, start + selected.length, snapshot.selectionDirection);
    }
  }

  return <div className="flex flex-wrap items-center gap-1" style={{ color: theme.text }}>
    {commands.map(([Icon, key, prefix, suffix]) => {
      const label = translate(language, key);
      return <div key={key} className="flex items-center">
        <button type="button" aria-label={label} title={label}
          className="grid size-[2.125rem] place-items-center rounded-md hover:bg-current/10 focus-visible:outline-2"
          onMouseDown={e => e.preventDefault()} onClick={() => insert(prefix, suffix)}>
          <Icon size={17} color={Icon === Baseline ? color : undefined} />
        </button>
        {Icon === Baseline && <ColorPicker value={color} onChange={setColor} language={language} theme={theme} />}
      </div>;
    })}
  </div>;
}
