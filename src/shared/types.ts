export type WorkType = 'game' | 'voice' | 'comic' | 'cg' | 'other';

export type InstallStatus =
  | 'not_installed'
  | 'downloading'
  | 'extracting'
  | 'installed';

export type SaveEngine =
  | 'rpgmaker_mv'
  | 'rpgmaker_mz'
  | 'rpgmaker_vx'
  | 'wolf_rpg'
  | 'kirikiri'
  | 'tyrano'
  | 'custom'
  | 'unknown';

export interface WorkRecord {
  workId: string;
  title: string;
  circleName: string;
  workType: WorkType;
  dlsiteTypeCode: string;
  coverUrl: string;
  productUrl: string;
  tags: string[];
  remoteVersion: string;
  remoteUpdatedAt: string;
  installedVersion: string;
  installedAt: string;
  installDir: string;
  exePath: string;
  useLocaleEmulator: boolean;
  saveEngine: SaveEngine;
  saveSourcePath: string;
  saveLastSyncedAt: string;
  playTimeSec: number;
  lastPlayedAt: string;
  status: InstallStatus;
  hasUpdate: boolean;
  isOwned: boolean;
  createdAt: string;
}

export interface AppSettings {
  proxyEnabled: boolean;
  proxyUrl: string;
  gamesDir: string;
  savesDir: string;
  localeEmulatorPath: string;
  sevenZipPath: string;
}

export interface DownloadProgressEvent {
  workId: string;
  stage: 'downloading' | 'extracting' | 'done' | 'error';
  percent: number;
  receivedBytes?: number;
  totalBytes?: number;
  message: string;
}

export interface SaveVaultInfo {
  workId: string;
  vaultPath: string;
  hasVaultFiles: boolean;
  fileCount: number;
  totalBytes: number;
  detectedEngine: SaveEngine;
  gameSavePath: string;
  lastSyncedAt: string;
}

export interface LoginStatus {
  loggedIn: boolean;
  cookieCount: number;
  message: string;
}

export interface UpdateCheckResult {
  workId: string;
  hasUpdate: boolean;
  remoteUpdatedAt: string;
  installedVersion: string;
  error?: string;
}

export type OAuthProvider =
  | 'google'
  | 'twitter'
  | 'amazon'
  | 'line-v2'
  | 'yahoo'
  | 'facebook'
  | 'mixi';

export interface LoginResult {
  ok: boolean;
  needsVerification?: boolean;
  verificationUrl?: string;
  message: string;
}

export interface DlsiteClientApi {
  // Settings
  getSettings: () => Promise<AppSettings>;
  saveSettings: (partial: Partial<AppSettings>) => Promise<AppSettings>;
  testProxyConnection: () => Promise<{ ok: boolean; status?: number; message: string }>;
  pickFile: (title: string, filters?: { name: string; extensions: string[] }[]) => Promise<string | null>;
  pickFolder: (title: string) => Promise<string | null>;
  openPath: (targetPath: string) => Promise<string>;
  openExternal: (url: string) => Promise<void>;

  // Auth & DLsite sync
  getLoginStatus: () => Promise<LoginStatus>;
  loginWithPassword: (loginId: string, password: string) => Promise<LoginResult>;
  loginWithProvider: (provider: OAuthProvider) => Promise<LoginResult>;
  logout: () => Promise<{ ok: boolean }>;
  enterMainApp: (loggedIn: boolean) => Promise<void>;
  closeCurrentWindow: () => Promise<void>;
  syncOwnedLibrary: () => Promise<{ added: number; updated: number; total: number; message: string }>;
  addWorkById: (workId: string) => Promise<WorkRecord>;
  scanLocalLibrary: (folderPath?: string) => Promise<{ imported: number; updated: number; message: string }>;

  // Library
  listWorks: () => Promise<WorkRecord[]>;
  updateWorkConfig: (
    workId: string,
    patch: Partial<Pick<WorkRecord, 'exePath' | 'useLocaleEmulator' | 'saveSourcePath' | 'saveEngine' | 'title'>>
  ) => Promise<WorkRecord>;
  removeWorkFromLibrary: (workId: string, deleteFiles: boolean, deleteSaves: boolean) => Promise<{ ok: boolean }>;

  // Download / Install / Update / Uninstall
  installOrUpdateWork: (workId: string, customArchivePath?: string) => Promise<{ ok: boolean; message: string }>;
  checkUpdate: (workId: string) => Promise<UpdateCheckResult>;
  checkAllUpdates: () => Promise<UpdateCheckResult[]>;
  uninstallWork: (workId: string, deleteSaves: boolean) => Promise<{ ok: boolean; message: string }>;

  // Launch & Save Vault
  launchWork: (workId: string) => Promise<{ ok: boolean; message: string }>;
  getSaveVaultInfo: (workId: string) => Promise<SaveVaultInfo>;
  syncSavesToVault: (workId: string) => Promise<{ ok: boolean; message: string }>;
  restoreSavesFromVault: (workId: string) => Promise<{ ok: boolean; message: string }>;

  // Events
  onDownloadProgress: (cb: (event: DownloadProgressEvent) => void) => () => void;
  onWorkUpdated: (cb: (work: WorkRecord) => void) => () => void;
}
