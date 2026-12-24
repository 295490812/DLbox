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

export type AppLocale = 'zh-cn' | 'zh-tw' | 'ja-jp' | 'en-us';

export interface AppSettings {
  proxyEnabled: boolean;
  proxyUrl: string;
  r18Enabled: boolean;
  locale: AppLocale;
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

export type StoreSite = 'maniax' | 'home';
export type StoreFloor = 'doujin' | 'pro' | 'appx' | 'voice' | 'tool' | 'ai' | 'netgame';
export type StoreFeedMode =
  | 'ranking'
  | 'new'
  | 'sale'
  | 'game'
  | 'video'
  | 'voice'
  | 'comic'
  | 'cg'
  | 'announce'
  | 'calendar'
  | 'cn'
  | 'search'
  | 'indie'
  | 'adv'
  | 'rpg'
  | 'sln'
  | 'act'
  | 'other_game'
  | 'music'
  | 'material'
  | 'software';

export type StoreSearchScope = 'all' | 'game' | 'video' | 'voice' | 'comic' | 'cg' | 'tool';
export type StoreSortOrder = 'trend' | 'dl_d' | 'release_d' | 'price_a' | 'price_d' | 'rate_d';
export type StoreAiFilter = 'all' | 'only_ai' | 'exclude_ai';

export interface StoreSearchFilters {
  floor?: StoreFloor;
  scope?: StoreSearchScope;
  order?: StoreSortOrder;
  isSale?: boolean;
  cnOnly?: boolean;
  aiFilter?: StoreAiFilter;
  priceMin?: number;
  priceMax?: number;
  page?: number;
}

export interface StoreWorkItem {
  workId: string;
  title: string;
  circleName: string;
  makerId?: string;
  siteId?: string;
  bulkbuyKey?: string;
  bulkbuyTitle?: string;
  workType: WorkType;
  dlsiteTypeCode: string;
  coverUrl: string;
  sampleImages: string[];
  productUrl: string;
  price: number;
  officialPrice: number;
  priceCny?: number;
  officialPriceCny?: number;
  discountRate: number;
  dlCount?: number;
  rateAverage?: number;
  rateCount?: number;
  reviewCount?: number;
  tags: string[];
  summary: string;
  remoteUpdatedAt: string;
  isOwned: boolean;
  isTranslated?: boolean;
  releaseNote?: string;
}

export interface StoreWorkContentSection {
  heading?: string;
  images: string[];
  text: string;
}

export interface StoreWorkSpecRow {
  label: string;
  value: string;
  linkType?: 'circle' | 'search';
  items?: string[];
}

export interface StoreWorkReview {
  id: string;
  author: string;
  title: string;
  text: string;
  rating: number;
  date: string;
  goodCount: number;
  isPurchased: boolean;
  spoiler: boolean;
}

export interface StoreWorkUpdateEntry {
  date: string;
  fileName?: string;
  fileSize?: string;
  note?: string;
}

export interface StoreCircleProfile {
  makerId: string;
  circleName: string;
  site: StoreSite;
  description?: string;
  cienUrl?: string;
  totalWorks: number;
  works: StoreWorkItem[];
}

export interface StoreWorkDetail {
  workId: string;
  title: string;
  circleName: string;
  makerId?: string;
  productUrl: string;
  coverUrl: string;
  sampleImages: string[];
  specs: StoreWorkSpecRow[];
  creators?: { role: string; names: string[] }[];
  sections: StoreWorkContentSection[];
  updates?: StoreWorkUpdateEntry[];
  reviews?: StoreWorkReview[];
  circleWorks?: StoreWorkItem[];
  alsoBoughtWorks?: StoreWorkItem[];
  ratingBreakdown?: Record<string, number>;
  trialUrl?: string;
  trialSize?: string;
  fileSize?: string;
  releaseDate?: string;
  updateDate?: string;
  dlCount?: number;
  rateAverage?: number;
  rateCount?: number;
  reviewCount?: number;
}

export interface StoreHomeData {
  ranking: StoreWorkItem[];
  newest: StoreWorkItem[];
  sale: StoreWorkItem[];
}

export type CienFeedMode = 'following' | 'ranking' | 'search';

export interface CienItem {
  id: string;
  kind: 'article' | 'creator';
  title: string;
  creatorName: string;
  coverUrl: string;
  url: string;
  publishedAt: string;
  excerpt: string;
}

export interface CienFeedResult {
  connected: boolean;
  items: CienItem[];
  message: string;
}

export interface UserProfile {
  loggedIn: boolean;
  displayName: string;
  avatarUrl: string;
  points?: number;
}

export interface OwnedCoupon {
  id: string;
  title: string;
  discountText: string;
  expiresAt?: string;
  conditionText?: string;
  targetUrl?: string;
  makerIds?: string[];
  workIds?: string[];
  titleKeywords?: string[];
  siteScopes?: string[];
  workTypes?: WorkType[];
  minPriceJpy?: number;
  maxPriceJpy?: number;
  translatedOnly?: boolean;
  excludeSale?: boolean;
  r18Only?: boolean;
  allAgesOnly?: boolean;
  strictNoMatch?: boolean;
}

export interface WishlistData {
  items: StoreWorkItem[];
  totalCount: number;
  coupons: OwnedCoupon[];
}

export interface UpgradeNotification {
  workId: string;
  title: string;
  circleName: string;
  coverUrl: string;
  productUrl: string;
  updatedAt: string;
  isInstalled: boolean;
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
  minimizeWindow: () => Promise<void>;
  toggleMaximizeWindow: () => Promise<void>;
  closeCurrentWindow: () => Promise<void>;
  syncOwnedLibrary: () => Promise<{ added: number; updated: number; total: number; message: string }>;

  // Native Store & Ci-en & Account views
  fetchStoreHome: (site: StoreSite, floor?: StoreFloor) => Promise<StoreHomeData>;
  fetchStoreFeed: (
    site: StoreSite,
    mode: StoreFeedMode,
    query?: string,
    filters?: StoreSearchFilters
  ) => Promise<StoreWorkItem[]>;
  fetchStoreWorkDetail: (site: StoreSite, workId: string) => Promise<StoreWorkDetail>;
  fetchSingleStoreWork: (site: StoreSite, workId: string) => Promise<StoreWorkItem | null>;
  fetchCircleProfile: (
    site: StoreSite,
    makerId: string,
    order?: StoreSortOrder,
    page?: number,
    lang?: string
  ) => Promise<StoreCircleProfile>;
  followCircle: (site: StoreSite, makerId: string) => Promise<{ ok: boolean; message: string }>;
  translateTexts: (texts: string[], targetLocale: AppLocale) => Promise<string[]>;
  fetchCienFeed: (mode: CienFeedMode, query?: string) => Promise<CienFeedResult>;
  getUserProfile: () => Promise<UserProfile>;
  fetchUpgradeNotifications: () => Promise<UpgradeNotification[]>;
  fetchWishlist: () => Promise<StoreWorkItem[]>;
  fetchWishlistData: (limit?: number) => Promise<WishlistData>;
  fetchCart: () => Promise<StoreWorkItem[]>;
  getCartAndWishlistIds: () => Promise<{ cartIds: string[]; wishlistIds: string[] }>;
  addToCart: (workId: string, site: StoreSite) => Promise<{ ok: boolean; message: string }>;
  removeFromCart: (workId: string, site: StoreSite) => Promise<{ ok: boolean; message: string }>;
  addToWishlist: (workId: string, site: StoreSite) => Promise<{ ok: boolean; message: string }>;
  removeFromWishlist: (workId: string, site: StoreSite) => Promise<{ ok: boolean; message: string }>;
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
  onOpenStoreWorkById: (cb: (payload: { workId: string; site?: StoreSite }) => void) => () => void;
}
