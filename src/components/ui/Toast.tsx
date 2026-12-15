import { createPortal } from 'react-dom';
import { AlertCircle, AlertTriangle, CheckCircle2, Info } from 'lucide-react';
import { createThemeTokens, rgba } from '../../theme';

export type ToastType = 'success' | 'info' | 'warning' | 'error';

export function Toast({
  message,
  type = 'info',
  placement = 'top',
  isDarkMode = false,
  themeColor = '#9ca4b8',
}: {
  message: string;
  type?: ToastType;
  placement?: 'top' | 'bottom';
  isDarkMode?: boolean;
  themeColor?: string;
}) {
  const uiTheme = createThemeTokens(themeColor, isDarkMode);
  const tone = type === 'success'
    ? (isDarkMode ? '#34d399' : '#16a34a')
    : type === 'warning'
      ? (isDarkMode ? '#fbbf24' : '#d97706')
      : type === 'error'
        ? (isDarkMode ? '#f87171' : '#dc2626')
        : uiTheme.accent;
  const Icon = type === 'success'
    ? CheckCircle2
    : type === 'warning'
      ? AlertTriangle
      : type === 'error'
        ? AlertCircle
        : Info;
  const surfaceBg = isDarkMode ? uiTheme.panelBgElevated : uiTheme.panelBg;
  const borderColor = type === 'info' ? uiTheme.accentBorder : rgba(tone, isDarkMode ? 0.36 : 0.28);

  return createPortal(
    <div
      role={type === 'error' ? 'alert' : 'status'}
      className={`pointer-events-none fixed ${placement === 'bottom' ? 'bottom-20' : 'top-16'} left-1/2 -translate-x-1/2 max-w-[90vw] rounded-2xl border px-3.5 py-2.5 text-xs sm:text-sm font-medium flex items-center gap-2.5`}
      style={{
        zIndex: 10000,
        backgroundColor: surfaceBg,
        backgroundImage: `linear-gradient(90deg, ${rgba(tone, isDarkMode ? 0.12 : 0.08)} 0%, transparent 48%)`,
        color: uiTheme.text,
        borderColor,
        boxShadow: isDarkMode
          ? '0 14px 32px rgba(0, 0, 0, 0.42), 0 2px 8px rgba(0, 0, 0, 0.24)'
          : '0 12px 28px rgba(15, 23, 42, 0.12), 0 2px 8px rgba(15, 23, 42, 0.06)',
      }}
    >
      <span
        aria-hidden="true"
        className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-lg"
        style={{ backgroundColor: rgba(tone, isDarkMode ? 0.16 : 0.12), color: tone }}
      >
        <Icon size={15} />
      </span>
      <span className="leading-snug">{message}</span>
    </div>,
    document.body,
  );
}
