import React, { useState } from 'react';
import { Save, FolderOpen, Plus, Download, ChevronDown, Music, Subtitles, XCircle, Undo2, Redo2, Settings, Upload } from 'lucide-react';
import { translate, type Language } from '../../i18n';
import { createThemeTokens } from '../../theme';

import { useBiliupActions } from '../BiliupContext';

interface MenuBarProps {
  isDarkMode: boolean;
  language: Language;
  themeColor: string;
  secondaryThemeColor: string;
  projectPath: string | null;
  assPath?: string;
  shouldHideSidePanels?: boolean;
  projectName: string;
  onNewProject: () => void;
  onOpenProject: () => void;
  onImportProjectSettings: () => void;
  onSaveProject: () => void;
  autoSaveProject: boolean;
  onSetAudio: () => void;
  onSetSubtitle: () => void;
  onIncrementalImportSubtitle: () => void;
  onAddSubtitle: () => void;
  onClearAudio: () => void;
  onClearSubtitle: () => void;
  onImportPresets: () => void;
  onExportPresets: () => void;
  onSortSubtitles: () => void;
  onUndo: () => void;
  onRedo: () => void;
  canUndo: boolean;
  canRedo: boolean;
  onCloseProject: () => void;
  onExportVideo: () => void;
  onExportAss: () => void;
  onExportConfig: () => void;
  onOpenAbout: () => void;
  onOpenStyleManager: () => void;
  onOpenGlobalSettings: () => void;
}

export function MenuBar({
  isDarkMode,
  language,
  themeColor,
  secondaryThemeColor,
  projectPath,
  assPath,
  shouldHideSidePanels,
  onNewProject,
  onOpenProject,
  onImportProjectSettings,
  onSaveProject,
  autoSaveProject,
  onSetAudio,
  onSetSubtitle,
  onIncrementalImportSubtitle,
  onAddSubtitle,
  onClearAudio,
  onClearSubtitle,
  onImportPresets,
  onExportPresets,
  onSortSubtitles,
  onUndo,
  onRedo,
  canUndo,
  canRedo,
  onCloseProject,
  onExportVideo,
  onExportAss,
  onExportConfig,
  onOpenAbout,
  onOpenStyleManager,
  onOpenGlobalSettings
}: MenuBarProps) {
  const isWebMode = !window.electron;
  const [activeMenu, setActiveMenu] = useState<string | null>(null);
  const biliup = useBiliupActions();
  const t = (key: string) => translate(language, key);
  const uiTheme = createThemeTokens(themeColor, isDarkMode);

  const textClass = isDarkMode ? 'text-gray-300' : 'text-gray-600';
  const hoverClass = isDarkMode ? 'hover:text-white' : 'hover:text-gray-900';
  const activeMenuStyle = { backgroundColor: uiTheme.accentSoft, color: uiTheme.text, border: `1px solid ${uiTheme.accentBorder}` };

  // Handle click outside to close menus
  React.useEffect(() => {
    const handleClickOutside = () => setActiveMenu(null);
    document.addEventListener('click', handleClickOutside);
    return () => document.removeEventListener('click', handleClickOutside);
  }, []);

  const toggleMenu = (e: React.MouseEvent, menu: string) => {
    e.stopPropagation();
    setActiveMenu(activeMenu === menu ? null : menu);
  };

  const executeAction = (action: () => void) => {
    setActiveMenu(null);
    action();
  };

  const handleMenuKeyDown = (event: React.KeyboardEvent<HTMLDivElement>) => {
    const target = event.target as HTMLElement;
    const trigger = event.currentTarget.querySelector<HTMLButtonElement>(`[data-menu-trigger="${activeMenu}"]`);
    if (event.key === 'Escape' && activeMenu) {
      event.preventDefault(); event.stopPropagation(); setActiveMenu(null); trigger?.focus(); return;
    }
    if (event.key === 'Tab') { setActiveMenu(null); return; }
    if (['ArrowLeft', 'ArrowRight'].includes(event.key)) {
      const triggers = Array.from(event.currentTarget.querySelectorAll<HTMLButtonElement>('[data-menu-trigger]'));
      const current = triggers.indexOf(target as HTMLButtonElement);
      if (current < 0) return;
      event.preventDefault();
      const next = triggers[(current + (event.key === 'ArrowRight' ? 1 : -1) + triggers.length) % triggers.length];
      next.focus(); if (activeMenu) setActiveMenu(next.dataset.menuTrigger!); return;
    }
    if (!['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(event.key)) return;
    event.preventDefault();
    if (target.dataset.menuTrigger && activeMenu !== target.dataset.menuTrigger) {
      const group = target.parentElement;
      setActiveMenu(target.dataset.menuTrigger);
      requestAnimationFrame(() => group?.querySelector<HTMLButtonElement>('[data-menu-popup] button:not(:disabled)')?.focus());
      return;
    }
    const items = Array.from(trigger?.parentElement?.querySelectorAll<HTMLButtonElement>('[data-menu-popup] button:not(:disabled)') || []);
    const index = items.indexOf(target as HTMLButtonElement);
    const nextIndex = event.key === 'Home' ? 0 : event.key === 'End' ? items.length - 1 : (index + (event.key === 'ArrowDown' ? 1 : -1) + items.length) % items.length;
    items[nextIndex]?.focus();
  };

  return (
    <div onKeyDown={handleMenuKeyDown} className={`h-10 border-b flex items-center justify-between px-2 shrink-0 z-50 relative ${textClass}`} style={{ backgroundColor: uiTheme.toolbarBg, borderColor: uiTheme.border }}>
      <div className="flex items-center gap-1">
        {/* App Title */}
        <button
          type="button"
          onClick={onOpenAbout}
          className="font-bold px-3 py-1 flex items-center gap-2 rounded transition-colors"
          onMouseEnter={(e) => { e.currentTarget.style.backgroundColor = uiTheme.hoverBg; }}
          onMouseLeave={(e) => { e.currentTarget.style.backgroundColor = 'transparent'; }}
        >
          <span className="w-3 h-3 rounded-full" style={{ backgroundColor: secondaryThemeColor }}></span>
          <span className="hidden md:inline">PomChat Studio</span>
        </button>

        {/* File Menu */}
        <div className="relative">
          <button 
            data-menu-trigger="file" aria-haspopup="true" aria-expanded={activeMenu === 'file'} onClick={(e) => toggleMenu(e, 'file')}
            className={`px-3 py-1 text-sm rounded transition-colors ${activeMenu === 'file' ? '' : hoverClass}`}
            onMouseEnter={(e) => { if (activeMenu !== 'file') (e.currentTarget.style.backgroundColor = uiTheme.hoverBg); }}
            onMouseLeave={(e) => { if (activeMenu !== 'file') e.currentTarget.style.backgroundColor = 'transparent'; }}
            style={activeMenu === 'file' ? activeMenuStyle : undefined}
          >
            {t('menu.file')}
          </button>
          
          {activeMenu === 'file' && (
            <div data-menu-popup="true" className="absolute top-full left-0 mt-1 w-48 rounded shadow-xl border py-1 z-50" style={{ backgroundColor: uiTheme.panelBgElevated, borderColor: uiTheme.border }}>
              <button onClick={() => executeAction(onNewProject)} className={`w-full text-left px-4 py-2 text-sm flex items-center gap-2 ${hoverClass}`}>
                <Plus size={14} /> {t('menu.newProject')}
              </button>
              <button onClick={() => executeAction(onOpenProject)} className={`w-full text-left px-4 py-2 text-sm flex items-center gap-2 ${hoverClass}`}>
                <FolderOpen size={14} /> {t('menu.openProject')}
              </button>
              <button onClick={() => executeAction(onImportProjectSettings)} disabled={!projectPath || isWebMode} className={`w-full text-left px-4 py-2 text-sm flex items-center gap-2 ${hoverClass} ${(!projectPath || isWebMode) && 'opacity-50 cursor-not-allowed'}`}>
                <FolderOpen size={14} /> {t('menu.importProjectSettings')}
              </button>
              <div className={`my-1 border-t ${isDarkMode ? 'border-gray-700' : 'border-gray-200'}`}></div>
              <button 
                onClick={() => executeAction(onSetAudio)} 
                disabled={!projectPath}
                className={`w-full text-left px-4 py-2 text-sm flex items-center gap-2 ${hoverClass} ${!projectPath && 'opacity-50 cursor-not-allowed'}`}
              >
                <Music size={14} /> {t('menu.importAudio')}
              </button>
              <button 
                onClick={() => executeAction(onSetSubtitle)} 
                disabled={!projectPath}
                className={`w-full text-left px-4 py-2 text-sm flex items-center gap-2 ${hoverClass} ${!projectPath && 'opacity-50 cursor-not-allowed'}`}
              >
                <Subtitles size={14} /> {t('menu.importSubtitleOverwrite')}
              </button>
              <div className={`my-1 border-t ${isDarkMode ? 'border-gray-700' : 'border-gray-200'}`}></div>
              <button 
                onClick={() => executeAction(onClearAudio)} 
                disabled={!projectPath}
                className={`w-full text-left px-4 py-2 text-sm flex items-center gap-2 transition-colors ${!projectPath && 'opacity-50 cursor-not-allowed'}`}
                style={{ color: secondaryThemeColor }}
                onMouseEnter={(e) => { if (projectPath) e.currentTarget.style.backgroundColor = `${secondaryThemeColor}14`; }}
                onMouseLeave={(e) => { e.currentTarget.style.backgroundColor = 'transparent'; }}
              >
                <XCircle size={14} /> {t('menu.clearAudio')}
              </button>
              <button 
                onClick={() => executeAction(onClearSubtitle)} 
                disabled={!projectPath}
                className={`w-full text-left px-4 py-2 text-sm flex items-center gap-2 transition-colors ${!projectPath && 'opacity-50 cursor-not-allowed'}`}
                style={{ color: secondaryThemeColor }}
                onMouseEnter={(e) => { if (projectPath) e.currentTarget.style.backgroundColor = `${secondaryThemeColor}14`; }}
                onMouseLeave={(e) => { e.currentTarget.style.backgroundColor = 'transparent'; }}
              >
                <XCircle size={14} /> {t('menu.clearSubtitle')}
              </button>
              <div className={`my-1 border-t ${isDarkMode ? 'border-gray-700' : 'border-gray-200'}`}></div>
              <button 
                onClick={() => executeAction(onSaveProject)} 
                disabled={!projectPath}
                className={`w-full text-left px-4 py-2 text-sm flex items-center gap-2 ${hoverClass} ${!projectPath && 'opacity-50 cursor-not-allowed'}`}
              >
                <Save size={14} /> {t('menu.saveProject')}
              </button>
              <button 
                onClick={() => executeAction(onCloseProject)} 
                disabled={!projectPath}
                className={`w-full text-left px-4 py-2 text-sm flex items-center gap-2 text-red-500 hover:bg-red-500/10 ${!projectPath && 'opacity-50 cursor-not-allowed'}`}
              >
                <XCircle size={14} /> {t('menu.closeProject')}
              </button>
            </div>
          )}
        </div>

        <div className="relative">
          <button
            data-menu-trigger="edit" aria-haspopup="true" aria-expanded={activeMenu === 'edit'} onClick={(e) => toggleMenu(e, 'edit')}
            className={`px-3 py-1 text-sm rounded transition-colors ${activeMenu === 'edit' ? '' : hoverClass}`}
            onMouseEnter={(e) => { if (activeMenu !== 'edit') (e.currentTarget.style.backgroundColor = uiTheme.hoverBg); }}
            onMouseLeave={(e) => { if (activeMenu !== 'edit') e.currentTarget.style.backgroundColor = 'transparent'; }}
            style={activeMenu === 'edit' ? activeMenuStyle : undefined}
          >
            {t('menu.edit')}
          </button>

          {activeMenu === 'edit' && (
            <div data-menu-popup="true" className="absolute top-full left-0 mt-1 w-48 rounded shadow-xl border py-1 z-50" style={{ backgroundColor: uiTheme.panelBgElevated, borderColor: uiTheme.border }}>
              <button
                onClick={() => executeAction(onUndo)}
                disabled={!canUndo}
                className={`w-full text-left px-4 py-2 text-sm flex items-center gap-2 ${hoverClass} ${!canUndo ? 'opacity-50 cursor-not-allowed' : ''}`}
              >
                <Undo2 size={14} /> {t('menu.undo')}
              </button>
              <button
                onClick={() => executeAction(onRedo)}
                disabled={!canRedo}
                className={`w-full text-left px-4 py-2 text-sm flex items-center gap-2 ${hoverClass} ${!canRedo ? 'opacity-50 cursor-not-allowed' : ''}`}
              >
                <Redo2 size={14} /> {t('menu.redo')}
              </button>
            </div>
          )}
        </div>

        <div className="relative">
          <button
            data-menu-trigger="subtitle" aria-haspopup="true" aria-expanded={activeMenu === 'subtitle'} onClick={(e) => toggleMenu(e, 'subtitle')}
            className={`px-3 py-1 text-sm rounded transition-colors ${activeMenu === 'subtitle' ? '' : hoverClass}`}
            onMouseEnter={(e) => { if (activeMenu !== 'subtitle') (e.currentTarget.style.backgroundColor = uiTheme.hoverBg); }}
            onMouseLeave={(e) => { if (activeMenu !== 'subtitle') e.currentTarget.style.backgroundColor = 'transparent'; }}
            style={activeMenu === 'subtitle' ? activeMenuStyle : undefined}
          >
            {t('menu.subtitle')}
          </button>

          {activeMenu === 'subtitle' && (
            <div data-menu-popup="true" className="absolute top-full left-0 mt-1 w-56 rounded shadow-xl border py-1 z-50" style={{ backgroundColor: uiTheme.panelBgElevated, borderColor: uiTheme.border }}>
              <button
                onClick={() => executeAction(onAddSubtitle)}
                disabled={!projectPath}
                className={`w-full text-left px-4 py-2 text-sm flex items-center gap-2 ${hoverClass} ${!projectPath && 'opacity-50 cursor-not-allowed'}`}
              >
                <Plus size={14} /> {t('menu.addSubtitle')}
              </button>
              <button
                onClick={() => executeAction(onIncrementalImportSubtitle)}
                disabled={!projectPath}
                className={`w-full text-left px-4 py-2 text-sm flex items-center gap-2 ${hoverClass} ${!projectPath && 'opacity-50 cursor-not-allowed'}`}
              >
                <Subtitles size={14} /> {t('menu.importSubtitleIncremental')}
              </button>
              <button
                onClick={() => executeAction(onImportPresets)}
                disabled={!projectPath}
                className={`w-full text-left px-4 py-2 text-sm flex items-center gap-2 ${hoverClass} ${!projectPath && 'opacity-50 cursor-not-allowed'}`}
              >
                <FolderOpen size={14} /> {t('menu.importPresets')}
              </button>
              <button
                onClick={() => executeAction(onExportPresets)}
                disabled={!projectPath}
                className={`w-full text-left px-4 py-2 text-sm flex items-center gap-2 ${hoverClass} ${!projectPath && 'opacity-50 cursor-not-allowed'}`}
              >
                <Download size={14} /> {t('menu.exportPresets')}
              </button>
              <button
                onClick={() => executeAction(onSortSubtitles)}
                disabled={!projectPath}
                className={`w-full text-left px-4 py-2 text-sm flex items-center gap-2 ${hoverClass} ${!projectPath && 'opacity-50 cursor-not-allowed'}`}
              >
                <Subtitles size={14} /> {t('menu.sortSubtitles')}
              </button>
              <button
                onClick={() => executeAction(onOpenStyleManager)}
                disabled={!projectPath}
                className={`w-full text-left px-4 py-2 text-sm flex items-center gap-2 ${hoverClass} ${!projectPath && 'opacity-50 cursor-not-allowed'}`}
              >
                <Settings size={14} /> {t('menu.styleManager')}
              </button>
            </div>
          )}
        </div>

        {/* Export Menu */}
        <div className="relative">
          <button 
            data-menu-trigger="export" aria-haspopup="true" aria-expanded={activeMenu === 'export'} onClick={(e) => toggleMenu(e, 'export')}
            className={`px-3 py-1 text-sm rounded transition-colors flex items-center gap-1 ${activeMenu === 'export' ? '' : hoverClass}`}
            onMouseEnter={(e) => { if (activeMenu !== 'export') (e.currentTarget.style.backgroundColor = uiTheme.hoverBg); }}
            onMouseLeave={(e) => { if (activeMenu !== 'export') e.currentTarget.style.backgroundColor = 'transparent'; }}
            style={activeMenu === 'export' ? activeMenuStyle : undefined}
          >
            {t('menu.export')} <ChevronDown size={12} />
          </button>
          
          {activeMenu === 'export' && (
            <div data-menu-popup="true" className="absolute top-full left-0 mt-1 w-52 rounded shadow-xl border py-1 z-50" style={{ backgroundColor: uiTheme.panelBgElevated, borderColor: uiTheme.border }}>
              <button onClick={() => executeAction(biliup.open)} disabled={isWebMode} className={`w-full text-left px-4 py-2 text-sm flex items-center gap-2 ${hoverClass} disabled:opacity-50`}>
                <Upload size={14} /> {t('biliup.settings')}
              </button>
              <button onClick={() => executeAction(onExportAss)} disabled={!projectPath} className={`w-full text-left px-4 py-2 text-sm flex items-center gap-2 ${hoverClass} ${!projectPath ? 'opacity-50 cursor-not-allowed' : ''}`}>
                <Subtitles size={14} /> {t('menu.exportAss')}
              </button>
              <button onClick={() => executeAction(onExportConfig)} disabled={!projectPath} className={`w-full text-left px-4 py-2 text-sm flex items-center gap-2 ${hoverClass} ${!projectPath ? 'opacity-50 cursor-not-allowed' : ''}`}>
                <Download size={14} /> {t('menu.exportConfig')}
              </button>
              <button onClick={() => executeAction(onExportVideo)} disabled={isWebMode} title={isWebMode ? t('welcome.webMode') : undefined} className={`w-full text-left px-4 py-2 text-sm flex items-center gap-2 transition-colors ${hoverClass} ${isWebMode ? 'opacity-50 cursor-not-allowed' : ''}`} style={{ color: secondaryThemeColor }} onMouseEnter={(e) => { if (!isWebMode) e.currentTarget.style.backgroundColor = uiTheme.hoverBg; }} onMouseLeave={(e) => { e.currentTarget.style.backgroundColor = 'transparent'; }}>
                <Download size={14} /> <span>{t('menu.exportVideo')}</span>
              </button>
            </div>
          )}
        </div>
      </div>

      {/* Center Display - Project Path */}
      {!shouldHideSidePanels && (assPath || projectPath) && (
        <div className="absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 max-w-[40%] px-4 pointer-events-none">
          <div 
            className="text-xs truncate text-center"
            style={{ color: secondaryThemeColor }}
            title={assPath || projectPath || ''}
          >
            {assPath || projectPath}
          </div>
        </div>
      )}

      <div className="mr-4 flex items-center gap-1.5 shrink-0">
          <button
            type="button"
            onClick={onOpenGlobalSettings}
            className={`p-1.5 rounded-md transition-colors ${isDarkMode ? 'hover:bg-gray-800 text-gray-300 hover:text-white' : 'hover:bg-gray-100 text-gray-600 hover:text-gray-900'}`}
            style={{ border: `1px solid ${secondaryThemeColor}22` }}
            title={t('globalSettings.title')}
            aria-label={t('globalSettings.title')}
          >
            <Settings size={15} />
          </button>
        <button
          type="button"
          onClick={() => onSaveProject()}
          aria-label={t('settings.save')}
          className="flex items-center gap-1.5 px-2.5 py-1 rounded-md transition-colors text-xs font-medium cursor-pointer"
          style={{ color: '#fff', backgroundColor: secondaryThemeColor, boxShadow: '0 2px 8px rgba(0,0,0,0.12)' }}
          title={t('settings.save')}
        >
          <Save size={14} />
          <span className="hidden sm:inline">{t('settings.save')}</span>
        </button>
        {autoSaveProject && (
          <span className="text-[0.6875rem] font-medium" style={{ color: uiTheme.textMuted }} title={t('global.autoSaveProject')}>
            {t('menu.autoSaveBadge')}
          </span>
        )}
      </div>
    </div>
  );
}
