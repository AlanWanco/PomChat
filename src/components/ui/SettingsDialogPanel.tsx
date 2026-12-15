import type { CSSProperties, HTMLAttributes, ReactNode } from 'react';
import { X } from 'lucide-react';
import { getScrollbarColors, getSecondaryTextColor } from '../../theme';

type Props = HTMLAttributes<HTMLDivElement> & {
  theme: { panelBgElevated: string; panelBg: string; border: string; text: string; textMuted: string };
  themeColor: string;
  secondaryThemeColor: string;
  isDarkMode: boolean;
  badge: ReactNode;
  title: string;
  description?: string;
  closeLabel: string;
  onClose: () => void;
};

export function SettingsDialogPanel({
  theme, themeColor, secondaryThemeColor: accent, isDarkMode, badge, title, description,
  closeLabel, onClose, children, className = '', style, ...props
}: Props) {
  const scrollbarColors = getScrollbarColors(getSecondaryTextColor(accent, isDarkMode), isDarkMode);
  const panelStyle: CSSProperties & Record<`--${string}`, string> = {
    '--podchat-scrollbar-thumb': scrollbarColors.thumb,
    '--podchat-scrollbar-thumb-hover': scrollbarColors.hover,
    backgroundColor: theme.panelBg,
    backgroundImage: `linear-gradient(180deg, ${theme.panelBgElevated} 0%, ${theme.panelBg} 68%, ${accent}${isDarkMode ? '12' : '08'} 100%)`,
    borderColor: `${accent}33`, color: theme.text, ...style,
  };
  return (
    <div {...props} className={`flex flex-col w-full max-w-[45rem] max-h-[85dvh] overflow-hidden rounded-[28px] border shadow-2xl ${className}`} style={panelStyle}>
      <header className="flex shrink-0 items-start justify-between gap-4 border-b px-6 py-5" style={{ borderColor: theme.border, backgroundColor: isDarkMode ? `${themeColor}10` : `${themeColor}06` }}>
        <div className="min-w-0">
          <div className="mb-2 inline-flex items-center gap-2 rounded-full px-3 py-1 text-xs font-medium" style={{ backgroundColor: `${accent}14`, color: getSecondaryTextColor(accent, isDarkMode), border: `1px solid ${accent}24` }}>
            {badge}
          </div>
          <h2 className="text-xl font-semibold">{title}</h2>
          {description && <p className="mt-1 text-sm" style={{ color: theme.textMuted }}>{description}</p>}
        </div>
        <button type="button" aria-label={closeLabel} onClick={onClose} className="shrink-0 rounded-full p-2 transition-colors" style={{ backgroundColor: isDarkMode ? `${themeColor}16` : `${themeColor}08`, color: theme.textMuted }}>
          <X size={16} />
        </button>
      </header>
      {children}
    </div>
  );
}
