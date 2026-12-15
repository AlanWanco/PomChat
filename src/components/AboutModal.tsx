import { Dialog } from './ui/Dialog';
import { ExternalLink, GitBranch, RefreshCw, Sparkles, X } from 'lucide-react';
import { translate, type Language } from '../i18n';
import { createThemeTokens, getSecondaryTextColor } from '../theme';

export type UpdateCheckResult = {
  ok: boolean;
  latestVersion?: string;
  currentVersion?: string;
  htmlUrl?: string;
  publishedAt?: string;
  hasUpdate?: boolean;
  error?: string;
};

function UpdateFireworks({ primary, secondary }: { primary: string; secondary: string }) {
  const colors = [primary, '#ffcb52', secondary, '#54d9c1', '#ff779b', '#a99bff'];
  return (
    <div aria-hidden="true" className="update-fireworks pointer-events-none absolute inset-0 overflow-hidden motion-reduce:hidden">
      {[0, 1, 2, 3].map(burst => (
        <svg key={burst} viewBox="-100 -100 200 200" fill="none" strokeLinecap="round"
          className="absolute -translate-x-1/2 -translate-y-1/2"
          style={{
            left: burst % 2 ? 'min(86%, 50% + 355px)' : 'max(14%, 50% - 355px)',
            top: ['31%', '24%', '65%', '58%'][burst],
            width: burst < 2 ? 'clamp(144px, 27vw, 320px)' : 'clamp(108px, 21vw, 240px)',
          }}>
          {Array.from({ length: 30 }, (_, i) => (
            <path key={i} d={`M0 0 L0 -${55 + (i * 17) % 39}`}
              transform={`rotate(${i * 12 + burst * 17})`} pathLength={100}
              stroke={colors[(i + burst) % colors.length]} strokeWidth={i % 3 ? 2 : 3.5}
              style={{ animationDelay: `${burst * 220 + (i % 4) * 18}ms` }} />
          ))}
        </svg>
      ))}
    </div>
  );
}

interface AboutModalProps {
  isOpen: boolean;
  isDarkMode: boolean;
  language: Language;
  themeColor: string;
  secondaryThemeColor: string;
  onClose: () => void;
  onOpenGithub: () => void;
  onOpenWiki: () => void;
  onOpenReleases: () => void;
  onCheckUpdates: () => void;
  isCheckingUpdates: boolean;
  updateResult: UpdateCheckResult | null;
}

export function AboutModal({
  isOpen,
  isDarkMode,
  language,
  themeColor,
  secondaryThemeColor,
  onClose,
  onOpenGithub,
  onOpenWiki,
  onOpenReleases,
  onCheckUpdates,
  isCheckingUpdates,
  updateResult,
}: AboutModalProps) {
  const t = (key: string) => translate(language, key);
  const uiTheme = createThemeTokens(themeColor, isDarkMode);
  const secondaryTextColor = getSecondaryTextColor(secondaryThemeColor, isDarkMode);
  const updateErrorText = updateResult?.error || t('about.updateCheckFailedHint');
  const isGithubUnreachable = /failed to fetch|network|timeout|timed out|enotfound|econnrefused|fetch failed/i.test(updateErrorText);

  if (!isOpen) return null;

  return (
    <Dialog aria-label="PomChat Studio" onClose={onClose} className="fixed inset-0 z-[130] flex items-center justify-center bg-black/45 backdrop-blur-sm" onClick={onClose}>
      <div
        className="w-[min(92vw,640px)] max-h-[90dvh] overflow-y-auto custom-scrollbar rounded-2xl border shadow-2xl"
        style={{ backgroundColor: uiTheme.panelBg, borderColor: uiTheme.border, color: uiTheme.text }}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="px-6 py-5 border-b" style={{ borderColor: uiTheme.border, background: `linear-gradient(135deg, ${secondaryThemeColor}18 0%, transparent 58%)` }}>
          <div className="flex items-center justify-between gap-2 mb-1">
            <div className="inline-flex items-center gap-2 text-xs px-2.5 py-1 rounded-full border" style={{ borderColor: `${secondaryThemeColor}44`, color: secondaryTextColor, backgroundColor: `${secondaryThemeColor}10` }}>
              <Sparkles size={12} />
              {t('about.badge')}
            </div>
            <button
              type="button"
              onClick={onClose}
              className="h-9 w-9 shrink-0 rounded-lg border inline-flex items-center justify-center transition-colors"
              style={{ borderColor: uiTheme.border, backgroundColor: uiTheme.panelBgElevated, color: uiTheme.textMuted }}
              aria-label={t('settings.close')}
              title={t('settings.close')}
            >
              <X size={16} />
            </button>
          </div>
          <h2 className="text-2xl font-semibold tracking-tight">PomChat Studio</h2>
          <p className="text-sm mt-1" style={{ color: uiTheme.textMuted }}>{t('about.tagline')}</p>
        </div>

        <div className="px-6 py-5 space-y-5">
          <div className="grid grid-cols-2 gap-3 text-sm">
            <div className="rounded-xl border p-4" style={{ borderColor: uiTheme.border, backgroundColor: uiTheme.cardBg }}>
              <div className="text-xs uppercase tracking-wider mb-1" style={{ color: uiTheme.textMuted }}>{t('about.currentVersion')}</div>
              <div className="font-semibold" title={__APP_COMMIT__ !== 'unknown' ? __APP_COMMIT__ : undefined}>
                v{__APP_VERSION__}{__APP_COMMIT__ !== 'unknown' ? ` · ${__APP_COMMIT__.slice(0, 12)}` : ''}
              </div>
            </div>
            <div className="rounded-xl border p-4" style={{ borderColor: uiTheme.border, backgroundColor: uiTheme.cardBg }}>
              <div className="text-xs uppercase tracking-wider mb-1" style={{ color: uiTheme.textMuted }}>{t('about.platform')}</div>
              <div className="font-semibold">{window.electron ? t('about.desktop') : t('about.webPreview')}</div>
            </div>
          </div>

          <div className="rounded-xl border p-4 space-y-2" style={{ borderColor: uiTheme.border, backgroundColor: uiTheme.cardBg }}>
            <div className="text-sm font-medium">{t('about.descriptionTitle')}</div>
            <p className="text-sm leading-6" style={{ color: uiTheme.textSoft }}>{t('about.description')}</p>
          </div>

          <div className="rounded-xl border p-4 space-y-3" style={{ borderColor: uiTheme.border, backgroundColor: uiTheme.cardBg }}>
            <div className="flex items-center justify-between gap-3">
              <div>
                <div className="text-sm font-medium">{t('about.updatesTitle')}</div>
                <div className="text-xs mt-1" style={{ color: uiTheme.textMuted }}>{t('about.updatesHint')}</div>
              </div>
              <button
                type="button"
                onClick={onCheckUpdates}
                disabled={isCheckingUpdates}
                className="inline-flex shrink-0 items-center gap-2 px-3 py-2 rounded-lg text-sm border transition-colors disabled:opacity-60"
                style={{ borderColor: `${secondaryThemeColor}55`, color: secondaryTextColor, backgroundColor: `${secondaryThemeColor}12` }}
              >
                <RefreshCw size={14} className={isCheckingUpdates ? 'motion-safe:animate-spin' : ''} />
                {isCheckingUpdates ? t('about.checkingUpdates') : t('about.checkUpdates')}
              </button>
            </div>

            {updateResult ? (
              <div role="status" className="rounded-lg border p-3 text-sm" style={{ borderColor: uiTheme.border, backgroundColor: uiTheme.panelBgElevated }}>
                {updateResult.ok ? (
                  <div className="space-y-1.5">
                    <div className="font-medium" style={{ color: updateResult.hasUpdate ? secondaryTextColor : uiTheme.text }}>
                      {updateResult.hasUpdate ? t('about.updateAvailable') : t('about.upToDate')}
                    </div>
                    <div style={{ color: uiTheme.textSoft }}>{t('about.latestVersion')}: v{updateResult.latestVersion || __APP_VERSION__}</div>
                    {updateResult.publishedAt ? (
                      <div style={{ color: uiTheme.textMuted }}>{t('about.releaseDate')}: {new Date(updateResult.publishedAt).toLocaleDateString(language === 'zh-CN' ? 'zh-CN' : 'en-US')}</div>
                    ) : null}
                  </div>
                ) : (
                  <div>
                    <div className="font-medium text-red-500">{t('about.updateCheckFailed')}</div>
                    <div className="mt-1" style={{ color: uiTheme.textSoft }}>
                      {isGithubUnreachable ? t('about.networkHelp') : updateErrorText}
                    </div>
                  </div>
                )}
              </div>
            ) : null}
          </div>

          <div className="flex flex-wrap gap-3">
            <button type="button" onClick={onOpenGithub} className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl text-sm border transition-colors" style={{ borderColor: uiTheme.border, backgroundColor: uiTheme.panelBgElevated }}>
              <GitBranch size={16} />
              {t('about.githubRepo')}
            </button>
            <button type="button" onClick={onOpenWiki} className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl text-sm border transition-colors" style={{ borderColor: uiTheme.border, backgroundColor: uiTheme.panelBgElevated }}>
              <ExternalLink size={16} />
              {t('about.wikiPage')}
            </button>
            <button type="button" onClick={onOpenReleases} className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl text-sm border transition-colors" style={{ borderColor: uiTheme.border, backgroundColor: uiTheme.panelBgElevated }}>
              <ExternalLink size={16} />
              {t('about.releasePage')}
            </button>
          </div>
        </div>
      </div>
      {updateResult?.ok && updateResult.hasUpdate && (
        <UpdateFireworks primary={themeColor} secondary={secondaryThemeColor} />
      )}
    </Dialog>
  );
}
