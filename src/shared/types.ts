export type WorkType = 'game' | 'voice' | 'video' | 'comic' | 'other';

export type LibraryCategory = 'dlsite' | 'trial_cien' | 'local';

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

export interface WorkVersionSlot {
  id: string;
  label: string;
  installDir: string;
  exePath: string;
  addedAt: string;
}

export interface UnownedDlcRecord {
  workId: string;
  parentWorkId: string;
  title: string;
  circleName: string;
  siteId: StoreSite;
  coverUrl: string;
  productUrl: string;
  price: number;
  officialPrice: number;
  priceCny?: number;
  officialPriceCny?: number;
  discountRate: number;
  detectedAt: string;
}

export interface DlcDiscoveryResult {
  ok: boolean;
  message: string;
  scannedCircles: number;
  foundCount: number;
  itemsByParent: Record<string, UnownedDlcRecord[]>;
}

export interface WorkDetailMeta {
  makerId?: string;
  seriesId?: string;
  seriesName?: string;
  cienUrl?: string;
  ageRating?: 'r18' | 'r15' | 'all';
  ageSchemaVer?: number;
  releaseDate?: string;
  rateAverage?: number;
  ratingCheckedAt?: string;
  creators?: { role: string; names: string[] }[];
  detailedTags?: StoreWorkTag[];
  updates?: StoreWorkUpdateEntry[];
  fetchedAt?: string;
  serialKey?: string;
  serialKeyLabel?: string;
  serialKeyCheckedAt?: string;
  activationDone?: boolean;
  requiresSoftDenchi?: boolean;
  drmKind?: 'playdrm' | 'softdenchi' | 'none';
}

export interface SoftDenchiStatus {
  installed: boolean;
  bundledAvailable: boolean;
  version?: string;
  meterPath?: string;
  installDir?: string;
}

export type UnityBackend = 'mono' | 'il2cpp';
export type UnityArch = 'x64' | 'x86';

export interface UnityStaticShaderItem {
  relPath: string;
  isBundle: boolean;
  bundleEntryName: string;
  pathId: number;
  shaderName: string;
  passCount: number;
  alreadyZero: boolean;
  suggested: boolean;
  reason?: string;
}

export interface UnityStaticScanResult {
  ok: boolean;
  message?: string;
  unityVersion?: string;
  scannedFiles: number;
  totalShaders: number;
  suggestedCount: number;
  hasAddressablesCatalog: boolean;
  shaders: UnityStaticShaderItem[];
}

export interface UnityDemosaicStatus {
  isUnity: boolean;
  backend?: UnityBackend;
  arch?: UnityArch;
  unityRootDir?: string;
  dynamicInstalled: boolean;
  dynamicEnabled: boolean;
  hasPreExistingBepInEx: boolean;
  dynamicPluginName?: string;
  staticPatched: boolean;
  staticPatchedCount: number;
  staticPatchedShaders: string[];
  staticPatchedAt?: string;
  staticCrcCleared?: boolean;
  bundledReady: boolean;
  message?: string;
}

export interface WorkActivationInfo {
  ok: boolean;
  serialKey: string;
  serialKeyLabel?: string;
  activationDone: boolean;
  requiresSoftDenchi: boolean;
  softDenchiInstalled: boolean;
  source: 'cache' | 'dlsite' | 'manual' | 'none';
  message?: string;
}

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
  libraryCategory?: LibraryCategory;
  downloadUrl?: string;
  parentWorkId?: string;
  versions?: WorkVersionSlot[];
  fileSize?: string;
  purchasedAt?: string;
  detailMeta?: WorkDetailMeta;
  createdAt: string;
}

export interface LibraryCollection {
  id: string;
  name: string;
  workIds: string[];
  createdAt: string;
  source?: 'local' | 'dlsite_play';
  remoteId?: string;
}

export interface PlaySyncedPlaylistTrack {
  workId: string;
  src: string;
  title: string;
}

export interface PlaySyncedPlaylist {
  id: string;
  remoteId: string;
  title: string;
  tracks: PlaySyncedPlaylistTrack[];
  createdAt: string;
}

export interface SyncPlayListsResult {
  ok: boolean;
  mylistsCount: number;
  playlistsCount: number;
  collections: LibraryCollection[];
  playlists: PlaySyncedPlaylist[];
  message: string;
}

export interface DownloadHistoryItem {
  id: string;
  workId: string;
  title: string;
  coverUrl: string;
  source: 'dlsite' | 'trial' | 'cien';
  status: 'completed' | 'error';
  message: string;
  totalBytes?: number;
  archivePath?: string;
  timestamp: string;
}

export interface DownloadTrialInput {
  workId: string;
  title: string;
  circleName?: string;
  workType?: WorkType;
  coverUrl?: string;
  productUrl?: string;
  trialUrl: string;
}

export interface ImportLocalWorkInput {
  category: 'trial_cien' | 'local';
  folderPath: string;
  title?: string;
  workType?: WorkType | 'auto';
  rjId?: string;
  coverPath?: string;
  linkWorkId?: string;
}

export interface LocalFolderMatchResult {
  workId: string;
  title: string;
  coverUrl: string;
  score: number;
}

export type AppLocale = 'zh-cn' | 'zh-tw' | 'ja-jp' | 'en-us';

export type AppTheme = 'light' | 'dark' | 'system';

export interface ExcludedTagEntry {
  id?: string;
  name: string;
}

export interface AppSettings {
  proxyEnabled: boolean;
  proxyUrl: string;
  r18Enabled: boolean;
  locale: AppLocale;
  theme?: AppTheme;
  gamesDir: string;
  savesDir: string;
  localeEmulatorPath: string;
  sevenZipPath: string;
  excludedTags?: ExcludedTagEntry[];
  videoQualityPref?: string;
  videoVolume?: number;
  videoUpscalePref?: string;
}

export interface DownloadProgressEvent {
  workId: string;
  stage: 'downloading' | 'extracting' | 'done' | 'error' | 'cancelled';
  percent: number;
  receivedBytes?: number;
  totalBytes?: number;
  message: string;
  paused?: boolean;
}

export interface LibrarySyncProgressEvent {
  phase: 'auth' | 'list' | 'meta_play' | 'meta_store' | 'saving' | 'dlc_scan' | 'done' | 'error';
  percent: number;
  message: string;
  current?: number;
  total?: number;
}

export interface GameScreenshotItem {
  id: string;
  name: string;
  filePath: string;
  url: string;
  mtimeMs: number;
  source: 'vault' | 'game';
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

export type AppInstallMode = 'nsis' | 'portable' | 'dev';

export interface AppUpdateCheckResult {
  ok: boolean;
  currentVersion: string;
  latestVersion?: string;
  tagName?: string;
  hasUpdate: boolean;
  releaseUrl: string;
  releaseName?: string;
  releaseNotes?: string;
  publishedAt?: string;
  installMode?: AppInstallMode;
  downloadUrl?: string;
  assetName?: string;
  assetSize?: number;
  error?: string;
}

export interface AppUpdateDownloadRequest {
  downloadUrl: string;
  latestVersion: string;
  assetName?: string;
  assetSize?: number;
  installMode?: AppInstallMode;
}

export interface AppUpdateProgressEvent {
  stage: 'idle' | 'downloading' | 'verifying' | 'extracting' | 'installing' | 'error' | 'cancelled';
  percent: number;
  receivedBytes?: number;
  totalBytes?: number;
  speedBps?: number;
  message: string;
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
export type StoreFloor =
  | 'doujin'
  | 'books'
  | 'pro'
  | 'appx'
  | 'voice'
  | 'tool'
  | 'ai'
  | 'netgame';
export type StoreFeedMode =
  | 'ranking'
  | 'new'
  | 'sale'
  | 'game'
  | 'video'
  | 'voice'
  | 'comic'
  | 'cg'
  | 'comic_book'
  | 'magazine'
  | 'oneshot'
  | 'webtoon'
  | 'announce'
  | 'announce_ranking'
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
  | 'sound_material'
  | 'software';

export type StoreSearchScope =
  | 'all'
  | 'books'
  | 'pro'
  | 'appx'
  | 'game'
  | 'video'
  | 'voice'
  | 'comic'
  | 'cg'
  | 'tool'
  | 'ai';
export type StoreSortOrder = 'trend' | 'dl_d' | 'release_d' | 'price_a' | 'price_d' | 'rate_d';
export type StoreAiFilter = 'all' | 'only_ai' | 'exclude_ai';
export type StoreDiscountFilter = 'none' | 'all_sale' | '1_29' | '30_plus' | '50_plus' | '80_plus';
export type StorePriceBand =
  | ''
  | 'free'
  | 'under_500'
  | '500_1000'
  | '1000_2000'
  | '2000_3000'
  | '3000_5000'
  | '5000_plus';
export type StoreReleaseTerm = '' | 'day' | 'week' | 'month' | 'half_year' | 'year';
export type StoreSalesStatus = '' | 'on_sale' | 'reserve' | 'all';
export type StoreWorkCategory = 'doujin' | 'pc' | 'smartphone' | 'ai';
export type StoreAgeCategory = 'general' | 'r15' | 'adult';

export interface StoreSearchFilters {
  floor?: StoreFloor;
  scope?: StoreSearchScope;
  order?: StoreSortOrder;
  perPage?: 30 | 50 | 100;
  isSale?: boolean;
  discountRate?: StoreDiscountFilter;
  discountEndSoon?: boolean;
  priceBand?: StorePriceBand;
  workTypes?: string[];
  genres?: string[];
  workCategories?: StoreWorkCategory[];
  ageCategories?: StoreAgeCategory[];
  options?: string[];
  languages?: string[];
  excludeAi?: boolean;
  excludePartialAi?: boolean;
  releaseTerm?: StoreReleaseTerm;
  salesStatus?: StoreSalesStatus;
  cnOnly?: boolean;
  aiFilter?: StoreAiFilter;
  priceMin?: number;
  priceMax?: number;
  rankingCategory?: 'game' | 'video' | 'voice' | 'comic' | 'cg';
  page?: number;
}

export interface StoreGenreItem {
  id: string;
  name: string;
  count?: number;
}

export interface StoreGenreGroup {
  title: string;
  items: StoreGenreItem[];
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
  tagIds?: string[];
  tagAliases?: string[];
  summary: string;
  remoteUpdatedAt: string;
  isOwned: boolean;
  isTranslated?: boolean;
  releaseNote?: string;
  aiType?: 'none' | 'partial' | 'full';
  categoryLabel?: string;
  saleEndDate?: string;
  isExclusive?: boolean;
  ageRating?: 'all' | 'r15' | 'r18';
  authorNote?: string;
}

export interface StoreWorkContentSection {
  heading?: string;
  images: string[];
  text: string;
}

export interface StoreWorkSpecRow {
  label: string;
  value: string;
  linkType?: 'circle' | 'search' | 'series';
  items?: string[];
}

export interface StoreWorkTag {
  id?: string;
  name: string;
}

export interface StoreSeriesProfile {
  seriesId: string;
  seriesName: string;
  site: StoreSite;
  circleName?: string;
  makerId?: string;
  coverUrl?: string;
  totalWorks: number;
  works: StoreWorkItem[];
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
  tags?: StoreWorkTag[];
  seriesId?: string;
  seriesName?: string;
  cienUrl?: string;
  ageRating?: 'r18' | 'r15' | 'all';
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
  isAnnounce?: boolean;
  expectedReleaseDate?: string;
  expectedPriceText?: string;
  wishlistCount?: number;
  dlCount?: number;
  rateAverage?: number;
  rateCount?: number;
  reviewCount?: number;
  price?: number;
  officialPrice?: number;
  priceCny?: number;
  officialPriceCny?: number;
  discountRate?: number;
}

export interface StoreCampaignBanner {
  url: string;
  bannerImageUrl: string;
  heroImageUrl?: string;
  bgColor?: string;
  limitText?: string;
  subcopy?: string;
  title: string;
  periodText?: string;
  noticeText?: string;
}

export interface StoreCampaignPageData {
  campaign: StoreCampaignBanner;
  works: StoreWorkItem[];
  hasMore: boolean;
  totalCount?: number;
}

export interface StoreCampaignFilters {
  workType?: 'all' | 'game' | 'voice' | 'comic' | 'cg' | 'video' | 'other';
  workTypes?: ('game' | 'voice' | 'comic' | 'cg' | 'video' | 'other')[];
  genres?: string[];
  keyword?: string;
  minDiscount?: number;
  cnOnly?: boolean;
}

export interface StoreAnnounceDateOption {
  label: string;
  url: string;
  active: boolean;
}

export interface StoreAnnounceWorkItem {
  workId: string;
  title: string;
  circleName: string;
  makerId?: string;
  siteId: StoreSite;
  coverUrl: string;
  productUrl: string;
  categoryLabel: string;
  workType: WorkType;
  expectedDate: string;
  badges: string[];
  priceText: string;
  description: string;
  tags: string[];
  tagIds?: string[];
  wishlistCount?: number;
  hasTrial?: boolean;
}

export interface StoreAnnounceRankItem {
  rank: number;
  workId: string;
  title: string;
  circleName: string;
  makerId?: string;
  coverUrl: string;
  productUrl: string;
  siteId: StoreSite;
}

export interface StoreAnnouncePageData {
  mode: 'day' | 'release';
  sectionTitle: string;
  dateOptions: StoreAnnounceDateOption[];
  subDateOptions?: StoreAnnounceDateOption[];
  works: StoreAnnounceWorkItem[];
  ranking: StoreAnnounceRankItem[];
}

export type StoreCalendarCategory = 'all' | 'comic' | 'illust' | 'game' | 'voice' | 'etc';

export interface StoreCalendarPageData {
  date: string;
  totalCount: number;
  sectionTitle: string;
  works: StoreWorkItem[];
}

export type StoreHomeMoreAction =
  | {
      kind: 'category';
      floor?: StoreFloor;
      mode: Exclude<StoreFeedMode, 'search'>;
      label: string;
      filters?: StoreSearchFilters;
    }
  | {
      kind: 'campaign';
      floor?: StoreFloor;
      campaignUrl: string;
      title?: string;
    };

export interface StoreHomeSectionTab {
  key: string;
  label: string;
  items: StoreWorkItem[];
  showRankBadge?: boolean;
  moreAction?: StoreHomeMoreAction;
}

export interface StoreHomeCampaignGroup {
  id: string;
  title: string;
  label?: string;
  periodText?: string;
  url: string;
  items: StoreWorkItem[];
}

export interface StoreHomeReleaseGroup {
  id: string;
  title: string;
  jstDate?: string;
  batchShortLabel?: string;
  totalCount?: number;
  items: StoreWorkItem[];
}

export interface StoreHomeSection {
  id: string;
  title: string;
  subtitle?: string;
  headerStyle?: 'default' | 'pink';
  icon?:
    | 'star'
    | 'translate'
    | 'crown'
    | 'tag'
    | 'sparkles'
    | 'clock'
    | 'flame'
    | 'book'
    | 'gamepad'
    | 'headphones'
    | 'wrench';
  kind: 'slider' | 'tabs' | 'campaign_groups' | 'latest_feed' | 'detailed_tabs';
  showRankBadge?: boolean;
  showAgeFilter?: boolean;
  items?: StoreWorkItem[];
  tabs?: StoreHomeSectionTab[];
  campaignGroups?: StoreHomeCampaignGroup[];
  releaseGroups?: StoreHomeReleaseGroup[];
  moreLabel?: string;
  moreAction?: StoreHomeMoreAction;
}

export interface StoreHomeData {
  ranking: StoreWorkItem[];
  newest: StoreWorkItem[];
  sale: StoreWorkItem[];
  campaign?: StoreCampaignBanner | null;
  campaigns?: StoreCampaignBanner[];
  sections?: StoreHomeSection[];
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

export type CouponFloorCategory = 'doujin' | 'comic' | 'game' | 'app' | 'ai' | 'female';

export interface CouponDetailLink {
  label: string;
  url: string;
}

export interface CouponDetailBlock {
  kind: 'text' | 'bold' | 'link' | 'spacer';
  text?: string;
  url?: string;
}

export interface CouponDetailSection {
  label: string;
  blocks: CouponDetailBlock[];
}

export interface CouponFeaturedWork {
  workId?: string;
  coverUrl: string;
  url: string;
  title?: string;
}

export interface OwnedCoupon {
  id: string;
  title: string;
  discountText: string;
  discountKind?: 'percent' | 'amount' | 'other';
  discountValue?: number;
  isNew?: boolean;
  isExpiringSoon?: boolean;
  usageLimitText?: string;
  expiresAt?: string;
  expiresAtMs?: number;
  isAdult?: boolean;
  categories?: CouponFloorCategory[];
  badgeImageUrl?: string;
  primaryAction?: CouponDetailLink;
  featuredWorks?: CouponFeaturedWork[];
  conditionText?: string;
  detailSections?: CouponDetailSection[];
  detailLines?: string[];
  detailLinks?: CouponDetailLink[];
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

export interface FollowListFolder {
  id: string;
  name: string;
  count: number;
}

export interface FollowListItem {
  followKey: string;
  makerId?: string;
  creatorName: string;
  roleLabel: string;
  siteId: StoreSite;
  profileUrl: string;
  coverUrl?: string;
  folderName: string;
  hasSale: boolean;
  latestWorkTitle?: string;
  latestWorkId?: string;
}

export interface FollowListData {
  items: FollowListItem[];
  folders: FollowListFolder[];
  totalCount: number;
}

export interface CartItem extends StoreWorkItem {
  selectedForCheckout: boolean;
  moveLaterUrl?: string;
  moveCartUrl?: string;
  deleteUrl?: string;
}

export interface CartPageData {
  items: CartItem[];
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
  updateTags?: string[];
  updateComment?: string;
}

export interface SavedLoginCredentials {
  rememberAccount: boolean;
  rememberPassword: boolean;
  loginId: string;
  password: string;
}

export type PlayMediaKind = 'audio' | 'video' | 'image' | 'pdf' | 'text' | 'other';

export interface PlayTreeNode {
  type: 'folder' | 'file';
  name: string;
  path: string;
  children?: PlayTreeNode[];
  hashname?: string;
  mediaKind?: PlayMediaKind;
  mediaUrl?: string;
  durationSec?: number;
  fileSize?: number;
  width?: number;
  height?: number;
  crypt?: boolean;
  optimizedName?: string;
}

export interface PlayWorkContentResult {
  ok: boolean;
  workId: string;
  tree: PlayTreeNode[];
  totalFiles: number;
  message?: string;
}

export interface MediaViewerPayload {
  kind: 'video' | 'image' | 'pdf';
  workId: string;
  workTitle: string;
  coverUrl?: string;
  items: PlayTreeNode[];
  initialIndex: number;
  initialTimeSec?: number;
}

export interface SubtitlePrefs {
  opacity: number;
  activeColor: string;
  baseColor: string;
  bgColor: string;
  fontSize: number;
  locked: boolean;
  disableSweep?: boolean;
}

export type SubtitleAudioAction =
  | 'togglePlay'
  | 'prev'
  | 'next'
  | 'seekBack15'
  | 'seekForward15';

export interface SubtitleActionsRect {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface SubtitleOverlayState {
  workId?: string;
  text: string;
  trackTitle?: string;
  isPlaying: boolean;
  lineStartSec?: number;
  lineEndSec?: number;
  audioTimeSec?: number;
  trackDurationSec?: number;
  volume?: number;
  playbackRate?: number;
  updatedAtMs?: number;
}

export interface DlsiteClientApi {
  // Settings
  getSettings: () => Promise<AppSettings>;
  saveSettings: (partial: Partial<AppSettings>) => Promise<AppSettings>;
  testProxyConnection: () => Promise<{ ok: boolean; status?: number; message: string }>;
  getAppVersion: () => Promise<string>;
  checkAppUpdate: () => Promise<AppUpdateCheckResult>;
  downloadAndInstallAppUpdate: (
    payload: AppUpdateDownloadRequest
  ) => Promise<{ ok: boolean; message?: string; error?: string }>;
  cancelAppUpdateDownload: () => Promise<{ ok: boolean }>;
  pickFile: (title: string, filters?: { name: string; extensions: string[] }[]) => Promise<string | null>;
  pickFolder: (title: string) => Promise<string | null>;
  openPath: (targetPath: string) => Promise<string>;
  openExternal: (url: string) => Promise<void>;

  // Auth & DLsite sync
  getLoginStatus: () => Promise<LoginStatus>;
  getSavedLogin: () => Promise<SavedLoginCredentials>;
  saveSavedLogin: (creds: SavedLoginCredentials) => Promise<void>;
  loginWithPassword: (loginId: string, password: string) => Promise<LoginResult>;
  loginWithProvider: (provider: OAuthProvider) => Promise<LoginResult>;
  logout: () => Promise<{ ok: boolean }>;
  enterMainApp: (loggedIn: boolean) => Promise<void>;
  minimizeWindow: () => Promise<void>;
  toggleMaximizeWindow: () => Promise<void>;
  closeCurrentWindow: () => Promise<void>;
  syncOwnedLibrary: () => Promise<{ added: number; updated: number; total: number; message: string }>;
  hydrateLibraryPlayMeta: () => Promise<{ updated: number }>;

  // Native Store & Ci-en & Account views
  fetchStoreHome: (site: StoreSite, floor?: StoreFloor) => Promise<StoreHomeData>;
  fetchStoreLatestReleaseGroups: (
    site: StoreSite,
    floor: StoreFloor,
    beforeJstDate: string,
    daysCount?: number
  ) => Promise<StoreHomeReleaseGroup[]>;
  fetchStoreFeed: (
    site: StoreSite,
    mode: StoreFeedMode,
    query?: string,
    filters?: StoreSearchFilters
  ) => Promise<StoreWorkItem[]>;
  fetchStoreWorkDetail: (site: StoreSite, workId: string) => Promise<StoreWorkDetail>;
  fetchSingleStoreWork: (site: StoreSite, workId: string) => Promise<StoreWorkItem | null>;
  fetchGenreList: (site: StoreSite) => Promise<StoreGenreGroup[]>;
  fetchStoreCampaign: (
    site: StoreSite,
    campaignUrl: string,
    page?: number,
    order?: StoreSortOrder,
    filters?: StoreCampaignFilters
  ) => Promise<StoreCampaignPageData>;
  fetchStoreCampaignTypeCounts: (
    site: StoreSite,
    campaignUrl: string,
    filters?: StoreCampaignFilters
  ) => Promise<Record<string, number>>;
  fetchStoreAnnounce: (
    site: StoreSite,
    mode?: 'day' | 'release',
    pageUrl?: string
  ) => Promise<StoreAnnouncePageData>;
  fetchStoreReleaseCalendar: (
    site: StoreSite,
    date?: string,
    category?: StoreCalendarCategory
  ) => Promise<StoreCalendarPageData>;
  fetchStoreCategoryRanking: (
    site: StoreSite,
    category: 'game' | 'video' | 'voice' | 'comic' | 'cg',
    limit?: number
  ) => Promise<StoreWorkItem[]>;
  fetchCircleProfile: (
    site: StoreSite,
    makerId: string,
    order?: StoreSortOrder,
    page?: number,
    lang?: string
  ) => Promise<StoreCircleProfile>;
  fetchSeriesProfile: (
    site: StoreSite,
    seriesId: string,
    seriesName?: string,
    page?: number
  ) => Promise<StoreSeriesProfile>;
  followCircle: (site: StoreSite, makerId: string) => Promise<{ ok: boolean; message: string }>;
  translateTexts: (texts: string[], targetLocale: AppLocale) => Promise<string[]>;
  fetchCienFeed: (mode: CienFeedMode, query?: string) => Promise<CienFeedResult>;
  getUserProfile: () => Promise<UserProfile>;
  fetchUpgradeNotifications: () => Promise<UpgradeNotification[]>;
  fetchOwnedCoupons: (forceRefresh?: boolean) => Promise<OwnedCoupon[]>;
  fetchWishlist: () => Promise<StoreWorkItem[]>;
  fetchWishlistData: (limit?: number, forceRefresh?: boolean) => Promise<WishlistData>;
  fetchFollowList: (forceRefresh?: boolean) => Promise<FollowListData>;
  unfollowCreator: (followKey: string, site?: StoreSite) => Promise<{ ok: boolean; message: string }>;
  fetchCart: () => Promise<StoreWorkItem[]>;
  fetchCartData: (forceRefresh?: boolean) => Promise<CartPageData>;
  setCartItemSelected: (
    workId: string,
    selected: boolean,
    site?: StoreSite,
    actionUrl?: string
  ) => Promise<{ ok: boolean; message: string }>;
  getCartAndWishlistIds: () => Promise<{ cartIds: string[]; wishlistIds: string[] }>;
  addToCart: (workId: string, site: StoreSite) => Promise<{ ok: boolean; message: string }>;
  removeFromCart: (
    workId: string,
    site: StoreSite,
    deleteUrl?: string
  ) => Promise<{ ok: boolean; message: string }>;
  addToWishlist: (workId: string, site: StoreSite) => Promise<{ ok: boolean; message: string }>;
  removeFromWishlist: (workId: string, site: StoreSite) => Promise<{ ok: boolean; message: string }>;
  addWorkById: (workId: string) => Promise<WorkRecord>;
  scanLocalLibrary: (folderPath?: string) => Promise<{ imported: number; updated: number; message: string }>;

  // Library
  listWorks: () => Promise<WorkRecord[]>;
  touchWorkLastPlayed: (workId: string) => Promise<void>;
  importLocalWork: (input: ImportLocalWorkInput) => Promise<WorkRecord>;
  matchLocalFolder: (folderPath: string) => Promise<LocalFolderMatchResult | null>;
  setWorkCover: (workId: string, options: { filePath?: string; rjId?: string }) => Promise<WorkRecord>;
  getDiscoveredDlcs: () => Promise<Record<string, UnownedDlcRecord[]>>;
  scanUnownedDlcs: () => Promise<DlcDiscoveryResult>;
  scanUnownedDlcsForWork: (workId: string) => Promise<DlcDiscoveryResult>;
  setWorkParent: (workId: string, parentWorkId: string) => Promise<WorkRecord>;
  addWorkVersion: (workId: string, folderPath: string, label?: string) => Promise<WorkRecord>;
  switchWorkVersion: (workId: string, versionId: string) => Promise<WorkRecord>;
  removeWorkVersion: (workId: string, versionId: string) => Promise<WorkRecord>;
  installDlcIntoBase: (
    dlcWorkId: string,
    baseWorkId: string,
    customSourcePath?: string
  ) => Promise<{ ok: boolean; message: string }>;
  applyPatchToWork: (
    baseWorkId: string,
    sourcePath: string
  ) => Promise<{ ok: boolean; message: string }>;
  getCollections: () => Promise<LibraryCollection[]>;
  saveCollections: (collections: LibraryCollection[]) => Promise<LibraryCollection[]>;
  getPlayPlaylists: () => Promise<PlaySyncedPlaylist[]>;
  syncPlayLists: () => Promise<SyncPlayListsResult>;
  updatePlayMylistWork: (
    remoteId: string,
    workId: string,
    action: 'add' | 'remove'
  ) => Promise<{ ok: boolean; message?: string }>;
  renamePlayMylist: (remoteId: string, title: string) => Promise<{ ok: boolean; message?: string }>;
  createPlayPlaylist: (
    title: string
  ) => Promise<{ ok: boolean; playlistId?: string; playlists: PlaySyncedPlaylist[]; message?: string }>;
  renamePlayPlaylist: (
    remoteId: string,
    title: string
  ) => Promise<{ ok: boolean; playlists: PlaySyncedPlaylist[]; message?: string }>;
  deletePlayPlaylist: (
    remoteId: string
  ) => Promise<{ ok: boolean; playlists: PlaySyncedPlaylist[]; message?: string }>;
  addTrackToPlayPlaylist: (
    remoteId: string,
    workId: string,
    src: string
  ) => Promise<{ ok: boolean; playlists: PlaySyncedPlaylist[]; message?: string }>;
  removeTrackFromPlayPlaylist: (
    remoteId: string,
    trackIndex: number
  ) => Promise<{ ok: boolean; playlists: PlaySyncedPlaylist[]; message?: string }>;
  updateWorkConfig: (
    workId: string,
    patch: Partial<
      Pick<
        WorkRecord,
        'exePath' | 'useLocaleEmulator' | 'saveSourcePath' | 'saveEngine' | 'title' | 'libraryCategory' | 'workType'
      >
    >
  ) => Promise<WorkRecord>;
  removeWorkFromLibrary: (workId: string, deleteFiles: boolean, deleteSaves: boolean) => Promise<{ ok: boolean }>;

  // Download / Install / Update / Uninstall
  installOrUpdateWork: (workId: string, customArchivePath?: string) => Promise<{ ok: boolean; message: string }>;
  downloadTrialWork: (input: DownloadTrialInput) => Promise<{ ok: boolean; message: string; workId: string }>;
  getDownloadHistory: () => Promise<DownloadHistoryItem[]>;
  deleteDownloadHistoryItem: (id: string) => Promise<DownloadHistoryItem[]>;
  clearDownloadHistory: () => Promise<DownloadHistoryItem[]>;
  pauseDownload: (workId: string) => Promise<{ ok: boolean; paused: boolean }>;
  resumeDownload: (workId: string) => Promise<{ ok: boolean; paused: boolean }>;
  cancelDownload: (workId: string) => Promise<{ ok: boolean }>;
  fetchWorkFileSize: (workId: string) => Promise<{ fileSize: string }>;
  checkUpdate: (workId: string) => Promise<UpdateCheckResult>;
  checkAllUpdates: () => Promise<UpdateCheckResult[]>;
  uninstallWork: (workId: string, deleteSaves: boolean) => Promise<{ ok: boolean; message: string }>;

  // Launch & Save Vault
  fetchPlayWorkContent: (workId: string, forceRefresh?: boolean) => Promise<PlayWorkContentResult>;
  openPlayViewer: (workId: string, title?: string) => Promise<{ ok: boolean; message?: string }>;
  openMediaWindow: (payload: MediaViewerPayload) => Promise<{ ok: boolean }>;
  getMediaViewerPayload: (sessionId: string) => Promise<MediaViewerPayload | null>;
  toggleMediaWindowFullscreen: () => Promise<boolean>;
  closeMediaWindow: () => Promise<void>;
  openSubtitleWindow: (initialState?: SubtitleOverlayState) => Promise<{ ok: boolean }>;
  closeSubtitleWindow: () => Promise<void>;
  isSubtitleWindowOpen: () => Promise<boolean>;
  updateSubtitleState: (state: SubtitleOverlayState) => void;
  getSubtitleState: () => Promise<SubtitleOverlayState>;
  toggleAudioFromSubtitle: () => void;
  sendSubtitleAudioAction: (action: SubtitleAudioAction) => void;
  seekAudioFromSubtitle: (targetSec: number) => void;
  setAudioVolumeFromSubtitle: (volume: number) => void;
  focusSubtitleWork: () => void;
  moveSubtitleWindow: (dx: number, dy: number) => void;
  startSubtitleDrag: () => void;
  updateSubtitleDrag: () => Promise<void>;
  endSubtitleDrag: () => void;
  reportSubtitleActionsRect: (rect: SubtitleActionsRect | null) => void;
  setSubtitleInteracting: (active: boolean) => void;
  showSubtitleContextMenu: (prefs: SubtitlePrefs) => void;
  syncSubtitlePrefs: (prefs: SubtitlePrefs) => void;
  setSubtitleIgnoreMouse: (ignore: boolean) => void;
  setSubtitleLocked: (locked: boolean) => void;
  launchWork: (
    workId: string,
    options?: { forceLocaleEmulator?: boolean; skipSoftDenchiCheck?: boolean }
  ) => Promise<{
    ok: boolean;
    message: string;
    copiedSerialKey?: boolean;
    needsSoftDenchi?: boolean;
  }>;
  stopWork: (workId: string) => Promise<{ ok: boolean; message: string }>;
  getRunningWorkIds: () => Promise<string[]>;
  getSoftDenchiStatus: () => Promise<SoftDenchiStatus>;
  installSoftDenchiRuntime: () => Promise<{ ok: boolean; message: string; status: SoftDenchiStatus }>;
  openSoftDenchiMeter: () => Promise<{ ok: boolean; message: string }>;
  inspectUnityDemosaic: (workId: string) => Promise<UnityDemosaicStatus>;
  installDynamicDemosaic: (
    workId: string
  ) => Promise<{ ok: boolean; message: string; status: UnityDemosaicStatus }>;
  toggleDynamicDemosaic: (
    workId: string,
    enabled: boolean
  ) => Promise<{ ok: boolean; message: string; status: UnityDemosaicStatus }>;
  uninstallDynamicDemosaic: (
    workId: string
  ) => Promise<{ ok: boolean; message: string; status: UnityDemosaicStatus }>;
  openDemosaicTexturesDir: (workId: string) => Promise<{ ok: boolean; message: string }>;
  scanStaticDemosaic: (workId: string) => Promise<UnityStaticScanResult>;
  applyStaticDemosaic: (
    workId: string,
    targets: Pick<
      UnityStaticShaderItem,
      'relPath' | 'isBundle' | 'bundleEntryName' | 'pathId' | 'shaderName'
    >[]
  ) => Promise<{
    ok: boolean;
    message: string;
    patchedShaders?: number;
    patchedFiles?: number;
    crcCleared?: boolean;
    status: UnityDemosaicStatus;
  }>;
  restoreStaticDemosaic: (
    workId: string
  ) => Promise<{
    ok: boolean;
    message: string;
    restoredFiles?: number;
    status: UnityDemosaicStatus;
  }>;
  fetchWorkActivationKey: (workId: string, forceRefresh?: boolean) => Promise<WorkActivationInfo>;
  saveWorkActivationKey: (
    workId: string,
    input: { serialKey?: string; activationDone?: boolean }
  ) => Promise<WorkActivationInfo>;
  createDesktopShortcut: (workId: string) => Promise<{ ok: boolean; message: string }>;
  getSaveVaultInfo: (workId: string) => Promise<SaveVaultInfo>;
  syncSavesToVault: (workId: string) => Promise<{ ok: boolean; message: string }>;
  restoreSavesFromVault: (workId: string) => Promise<{ ok: boolean; message: string }>;
  listGameScreenshots: (workId: string) => Promise<{ ok: boolean; dir: string; items: GameScreenshotItem[] }>;
  importGameScreenshots: (workId: string) => Promise<{ ok: boolean; added: number; items: GameScreenshotItem[] }>;
  deleteGameScreenshot: (workId: string, filePath: string) => Promise<{ ok: boolean; message: string }>;
  openGameScreenshotsDir: (workId: string) => Promise<{ ok: boolean }>;

  // Events
  onDownloadProgress: (cb: (event: DownloadProgressEvent) => void) => () => void;
  onLibrarySyncProgress: (cb: (event: LibrarySyncProgressEvent) => void) => () => void;
  onWorkUpdated: (cb: (work: WorkRecord) => void) => () => void;
  onRunningWorksChanged: (cb: (workIds: string[]) => void) => () => void;
  onOpenStoreWorkById: (cb: (payload: { workId: string; site?: StoreSite }) => void) => () => void;
  onSubtitleState: (cb: (state: SubtitleOverlayState) => void) => () => void;
  onToggleAudioFromSubtitle: (cb: () => void) => () => void;
  onSubtitleAudioAction: (cb: (action: SubtitleAudioAction) => void) => () => void;
  onSeekAudioFromSubtitle: (cb: (targetSec: number) => void) => () => void;
  onSetAudioVolumeFromSubtitle: (cb: (volume: number) => void) => () => void;
  onFocusSubtitleWork: (cb: (workId: string) => void) => () => void;
  onSubtitlePrefsChange: (cb: (patch: Partial<SubtitlePrefs>) => void) => () => void;
  onSubtitleVisibilityChange: (cb: (open: boolean) => void) => () => void;
  onSubtitleHoverZone: (cb: (zone: 'none' | 'window' | 'actions') => void) => () => void;
  onLocaleChanged: (cb: (locale: AppLocale) => void) => () => void;
  onAppUpdateProgress: (cb: (event: AppUpdateProgressEvent) => void) => () => void;
  onAppToast: (cb: (message: string) => void) => () => void;
  onMainWindowActivated: (
    cb: (payload: { loggedIn: boolean; switchedAccount?: boolean }) => void
  ) => () => void;
  onCouponsUpdated: (cb: (items: OwnedCoupon[]) => void) => () => void;
  onWishlistUpdated: (cb: (data: WishlistData) => void) => () => void;
  onCartUpdated: (cb: (data: CartPageData) => void) => () => void;
  onFollowListUpdated: (cb: (data: FollowListData) => void) => () => void;
}
