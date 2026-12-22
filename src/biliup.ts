export interface BiliupTemplate {
  id: string;
  name: string;
  title: string;
  tag: string;
  tid: number;
  copyright: 1 | 2;
  source: string;
  desc: string;
  dynamic: string;
  cover: string;
  dtime: string;
  line: string;
  limit: number;
  submit: '' | 'app' | 'web' | 'bcutandroid';
  noReprint: boolean;
  dolby: boolean;
  hires: boolean;
  interactive: number;
  missionId: string;
  isOnlySelf: '' | '0' | '1';
  chargingPay: boolean;
  upSelectionReply: boolean;
  closeReply: boolean;
  closeDanmu: boolean;
}

export const BILIUP_MAX_TITLE_LENGTH = 80;
export const BILIUP_MIN_SEASON_VERSION = '1.2.9';

export function supportsBiliupSeasons(version: string): boolean {
  const match = version.match(/(\d+)\.(\d+)\.(\d+)(-[0-9A-Za-z.-]+)?/);
  if (!match) return false;
  const actual = match.slice(1, 4).map(Number);
  const minimum = BILIUP_MIN_SEASON_VERSION.split('.').map(Number);
  for (let index = 0; index < minimum.length; index += 1) {
    if (actual[index] !== minimum[index]) return actual[index] > minimum[index];
  }
  return !match[4];
}

export interface BiliupCapabilities { version: string; seasonsSupported: boolean }
export interface BiliupSeason { id: number; title: string; sections: Array<{ id: number; title: string }> }
export interface BiliupSeasonContents {
  id: number; title: string;
  sections: Array<{ id: number; title: string; episodes: Array<{ id: number; aid: number; cid: number; title: string }> }>;
}
export interface BiliupVideoParts {
  aid: number; bvid: string; title: string;
  pages: Array<{ cid: number; page: number; part: string; duration: number }>;
}

export const BILIUP_MAX_TAGS = 10;
export const BILIUP_MAX_TAG_HISTORY = 100;
export const BILIUP_SCHEDULE_MIN_LEAD_SECONDS = 4 * 60 * 60;
export const BILIUP_SCHEDULE_MAX_AHEAD_SECONDS = 15 * 24 * 60 * 60;
export const BILIUP_VIDEO_EXTENSIONS = ['mp4', 'mkv', 'flv', 'webm', 'ts', 'm2ts', 'mts', 'mov', 'avi', 'm4v', 'mpeg', 'mpg', '3gp', 'wmv', 'ogv'] as const;

/** The title an upload will use: trimmed and capped exactly like the upload protocol does. */
export function getBiliupUploadTitle(template?: Pick<BiliupTemplate, 'title'> | null) {
  const raw = (template?.title || '').trim();
  const effective = Array.from(raw).slice(0, BILIUP_MAX_TITLE_LENGTH).join('');
  return { raw, effective, shortened: effective !== raw };
}

export function isBiliupVideoPath(value: string): boolean {
  const trimmed = value.trim();
  const path = /^(?:https?|blob|data):/i.test(trimmed) ? trimmed.split(/[?#]/, 1)[0] : trimmed;
  const lowerPath = path.toLocaleLowerCase();
  return BILIUP_VIDEO_EXTENSIONS.some((extension) => lowerPath.endsWith(`.${extension}`));
}

export function splitBiliupTags(value: string): string[] {
  return value.split(/[,，\n]/).map((tag) => tag.trim()).filter(Boolean);
}

export function mergeBiliupTags(...values: string[][]): string[] {
  const merged: string[] = [];
  const seen = new Set<string>();
  for (const tags of values) {
    for (const tag of tags) {
      const normalized = tag.trim();
      const key = normalized.toLocaleLowerCase();
      if (!normalized || seen.has(key)) continue;
      seen.add(key);
      merged.push(normalized);
    }
  }
  return merged;
}

export function validateBiliupSchedule(dtime: string, now = Math.floor(Date.now() / 1000)): string | null {
  if (!dtime) return null;
  if (!/^\d{10}$/.test(dtime)) return 'schedule';
  const timestamp = Number(dtime);
  if (!Number.isSafeInteger(timestamp) || timestamp < now + BILIUP_SCHEDULE_MIN_LEAD_SECONDS || timestamp > now + BILIUP_SCHEDULE_MAX_AHEAD_SECONDS) return 'schedule';
  return null;
}

export interface BiliupAccount {
  id: string;
  name: string;
  directory: string;
  seasonSectionId?: string;
}
export const BILIUP_DEFAULT_PROJECT_FOLDER_TEMPLATE = '{$yyyyMMdd}_{$BVID}_{$ProjectName}';

export interface BiliupPostUploadOptions {
  createProjectFolder: boolean;
  projectFolderDirectory: string;
  projectFolderTemplate: string;
  checkSubmission: boolean;
  projectName?: string;
  language?: 'zh-CN' | 'en';
}

export interface BiliupPreferences {
  directory: string;
  autoUpload: boolean;
  selectedAccountId: string;
  accounts: BiliupAccount[];
  selectedTemplateId: string;
  templates: BiliupTemplate[];
  tagHistory: string[];
  createProjectFolder: boolean;
  projectFolderDirectory: string;
  projectFolderTemplate: string;
  checkSubmission: boolean;
}
export interface BiliupCheck {
  binaryOk: boolean;
  cookieOk: boolean;
  cookieExists: boolean;
  version: string;
  cookieFile: string;
  username?: string;
  error?: string;
}
export interface BiliupLineTestResult {
  name: string;
  ok: boolean;
  status?: number;
  elapsedMs?: number;
  error?: 'tls' | 'network';
}
export type BiliupPhase = 'idle' | 'starting' | 'qr' | 'country' | 'phone' | 'captcha' | 'captchaChallenge' | 'captchaValidate' | 'code' | 'uploading' | 'success' | 'failed' | 'cancelled';
export interface SubmissionCheck {
  bvid: string;
  status: 'checking' | 'pending' | 'retrying' | 'accessible' | 'timeout';
  attempt: number;
  updatedAt: number;
}
export interface BiliupState {
  submissionChecks: SubmissionCheck[];
  busy: boolean;
  kind: 'login' | 'upload' | null;
  phase: BiliupPhase;
  logs: string[];
  progress: number | null;
  progressText: string;
  qrImage: string | null;
  captchaUrl: string | null;
  captchaStatus: string;
  error?: string;
  /** Sanitized terminal output explaining a failed task, when available. */
  errorDetail?: string;
  bvid?: string;
}
export interface BiliupUploadRequest {
  directory: string;
  template: BiliupTemplate;
  mode?: 'new' | 'append';
  targetVideoId?: string;
  seasonSectionId?: string;
  filePath: string;
  filePaths?: string[];
  postUpload?: BiliupPostUploadOptions;
}
export interface BiliupUploadPlan {
  directory: string;
  template: BiliupTemplate;
  mode?: 'new' | 'append';
  targetVideoId?: string;
  seasonSectionId?: string;
  postUpload?: BiliupPostUploadOptions;
}
export interface BiliupResult<T> {
  ok: boolean;
  value?: T;
  error?: string;
}
export interface BiliupApi {
  load: () => Promise<BiliupResult<BiliupPreferences>>;
  save: (preferences: BiliupPreferences) => Promise<BiliupResult<BiliupPreferences>>;
  check: (directory: string) => Promise<BiliupResult<BiliupCheck>>;
  inspect: (directory: string) => Promise<BiliupResult<BiliupCapabilities>>;
  seasons: (directory: string) => Promise<BiliupResult<BiliupSeason[]>>;
  seasonContents: (directory: string, seasonId: number) => Promise<BiliupResult<BiliupSeasonContents>>;
  videoParts: (videoId: string) => Promise<BiliupResult<BiliupVideoParts>>;
  testLines: () => Promise<BiliupResult<BiliupLineTestResult[]>>;
  login: (directory: string, method: 'qr' | 'sms') => Promise<BiliupResult<void>>;
  attachCaptchaView: (webContentsId: number) => Promise<BiliupResult<void>>;
  dismissCaptchaView: () => Promise<BiliupResult<void>>;
  input: (phase: BiliupPhase, value: string) => Promise<BiliupResult<void>>;
  upload: (request: BiliupUploadRequest) => Promise<BiliupResult<void>>;
  cancel: () => Promise<BiliupResult<void>>;
  state: () => Promise<BiliupResult<BiliupState>>;
  onState: (callback: (state: BiliupState) => void) => () => void;
}

export const emptyBiliupPreferences: BiliupPreferences = {
  directory: '', autoUpload: false, selectedAccountId: '', accounts: [], selectedTemplateId: '', templates: [], tagHistory: [],
  createProjectFolder: false, projectFolderDirectory: '', projectFolderTemplate: BILIUP_DEFAULT_PROJECT_FOLDER_TEMPLATE, checkSubmission: false,
};

export function getBiliupPostUploadOptions(preferences: BiliupPreferences, projectName = '', language?: 'zh-CN' | 'en'): BiliupPostUploadOptions {
  return {
    createProjectFolder: preferences.createProjectFolder === true,
    projectFolderDirectory: preferences.projectFolderDirectory,
    projectFolderTemplate: preferences.projectFolderTemplate || BILIUP_DEFAULT_PROJECT_FOLDER_TEMPLATE,
    checkSubmission: preferences.checkSubmission === true,
    projectName: projectName.trim().slice(0, 512) || undefined,
    language,
  };
}
export const idleBiliupState: BiliupState = {
  submissionChecks: [],
  busy: false, kind: null, phase: 'idle', logs: [], progress: null, progressText: '', qrImage: null, captchaUrl: null, captchaStatus: '',
};
export const newBiliupTemplate = (): BiliupTemplate => ({
  id: '', name: '', title: '', tag: '', tid: 5, copyright: 1,
  source: '', desc: '', dynamic: '', cover: '', dtime: '', line: '', limit: 3, submit: 'app',
  noReprint: false, dolby: false, hires: false, interactive: 0, missionId: '', isOnlySelf: '',
  chargingPay: false, upSelectionReply: false, closeReply: false, closeDanmu: false,
});

export const biliupLines = ['', 'bldsa', 'cnbldsa', 'andsa', 'atdsa', 'bda2', 'cnbd', 'anbd', 'atbd', 'tx', 'cntx', 'antx', 'attx', 'txa', 'alia', 'estx', 'akbd'];

export function validateBiliupTemplate(template: BiliupTemplate): string | null {
  if (!template || typeof template !== 'object') return 'template';
  for (const key of ['id', 'name', 'title', 'tag', 'source', 'desc', 'dynamic', 'cover', 'dtime', 'line', 'submit', 'missionId', 'isOnlySelf'] as const) {
    if (typeof template[key] !== 'string' || template[key].includes('\0') || template[key].length > 10000) return 'template';
  }
  if (!template.name.trim() || !template.title.trim() || !template.tag.trim()) return 'template';
  if (!Number.isInteger(template.tid) || template.tid < 1 || template.tid > 65535) return 'template';
  if (![1, 2].includes(template.copyright) || (template.copyright === 2 && !template.source.trim())) return 'template';
  if (!Number.isInteger(template.limit) || template.limit < 1 || template.limit > 32) return 'template';
  if (!Number.isInteger(template.interactive) || template.interactive < 0 || template.interactive > 1) return 'template';
  if (!/^\d*$/.test(template.missionId) || (template.missionId && Number(template.missionId) > 4294967295)) return 'template';
  if (!['', '0', '1'].includes(template.isOnlySelf)) return 'template';
  if (!biliupLines.includes(template.line) || !['', 'app', 'web', 'bcutandroid'].includes(template.submit)) return 'template';
  if (template.dtime && !/^\d{10}$/.test(template.dtime)) return 'schedule';
  if (splitBiliupTags(template.tag).length > BILIUP_MAX_TAGS) return 'template';
  return null;
}

export function normalizeBiliupPreferences(value: unknown): BiliupPreferences {
  if (!value || typeof value !== 'object') return { ...emptyBiliupPreferences };
  const data = value as Partial<BiliupPreferences>;
  const legacyDirectory = typeof data.directory === 'string' ? data.directory.slice(0, 4096) : '';
  const rawAccounts = Array.isArray(data.accounts) ? data.accounts : [];
  const accounts = rawAccounts.slice(0, 50).map((account, index) => {
    const item = account && typeof account === 'object' ? account as Partial<BiliupAccount> : {};
    return {
      id: typeof item.id === 'string' && item.id.trim() ? item.id.slice(0, 120) : `account-${index + 1}`,
      name: typeof item.name === 'string' && item.name.trim() ? item.name.slice(0, 120) : `Account ${index + 1}`,
      directory: typeof item.directory === 'string' ? item.directory.slice(0, 4096) : '',
      seasonSectionId: typeof item.seasonSectionId === 'string' && /^\d{1,16}$/.test(item.seasonSectionId) && Number(item.seasonSectionId) > 0 ? item.seasonSectionId : '',
    };
  });
  if (accounts.length === 0 && legacyDirectory) {
    accounts.push({ id: 'default', name: 'Default account', directory: legacyDirectory, seasonSectionId: '' });
  }
  const selectedAccount = accounts.find((account) => account.id === data.selectedAccountId) || accounts[0];
  const templates = Array.isArray(data.templates) ? data.templates.slice(0, 100)
    .filter((t) => !validateBiliupTemplate(t) && typeof t.id === 'string' && t.id.length > 0)
    .map((t) => {
      const normalized = Object.fromEntries(Object.keys(newBiliupTemplate()).map((key) => [key, t[key as keyof BiliupTemplate]])) as unknown as BiliupTemplate;
      // Migrate the removed placeholder instead of ever submitting it literally.
      normalized.title = normalized.title.replaceAll('{filename}', '').trim();
      if (normalized.copyright === 1) normalized.source = '';
      if (normalized.copyright === 2) normalized.noReprint = false;
      if (normalized.submit !== 'app') normalized.submit = 'app';
      return normalized;
    }) : [];
  const storedTagHistory = Array.isArray(data.tagHistory) ? data.tagHistory.filter((tag): tag is string => typeof tag === 'string') : [];
  const templateTagHistory = templates.flatMap((template) => splitBiliupTags(template.tag));
  const tagHistory = mergeBiliupTags(storedTagHistory, templateTagHistory).slice(0, BILIUP_MAX_TAG_HISTORY);
  const projectFolderDirectory = typeof data.projectFolderDirectory === 'string' ? data.projectFolderDirectory.slice(0, 4096) : '';
  const projectFolderTemplate = typeof data.projectFolderTemplate === 'string' && data.projectFolderTemplate.trim()
    ? data.projectFolderTemplate.slice(0, 512)
    : BILIUP_DEFAULT_PROJECT_FOLDER_TEMPLATE;
  return {
    directory: selectedAccount ? selectedAccount.directory : legacyDirectory,
    autoUpload: data.autoUpload === true,
    selectedAccountId: selectedAccount?.id || '',
    accounts,
    selectedTemplateId: templates.some((t) => t.id === data.selectedTemplateId) ? data.selectedTemplateId! : '',
    templates,
    tagHistory,
    createProjectFolder: data.createProjectFolder === true,
    projectFolderDirectory,
    projectFolderTemplate,
    checkSubmission: data.checkSubmission === true,
  };
}
