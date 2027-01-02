import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  BatteryCharging,
  Bell,
  Camera,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Clock,
  Cloud,
  Coins,
  Copy,
  Download,
  ExternalLink,
  Eye,
  EyeOff,
  FolderOpen,
  FolderPlus,
  Gamepad2,
  Globe,
  HardDrive,
  Heart,
  KeyRound,
  Languages,
  Layers,
  LayoutGrid,
  ListFilter,
  ListMusic,
  ListPlus,
  Loader2,
  Lock,
  LogIn,
  LogOut,
  Maximize2,
  Minimize2,
  Minus,
  Monitor,
  Moon,
  Palette,
  Pause,
  Pencil,
  Play,
  PlayCircle,
  Plus,
  RefreshCw,
  RotateCcw,
  RotateCw,
  Save,
  Search,
  Settings as SettingsIcon,
  Shield,
  ShoppingCart,
  SkipBack,
  SkipForward,
  Sparkles,
  Square,
  Star,
  Store,
  Sun,
  Ticket,
  Trash2,
  User,
  Volume2,
  VolumeX,
  X
} from 'lucide-react';
import type {
  AppLocale,
  AppSettings,
  AppTheme,
  AppUpdateCheckResult,
  AppUpdateProgressEvent,
  DownloadHistoryItem,
  DownloadProgressEvent,
  LibraryCategory,
  LibraryCollection,
  LibrarySyncProgressEvent,
  LocalFolderMatchResult,
  LoginStatus,
  GameScreenshotItem,
  OwnedCoupon,
  PlaySyncedPlaylist,
  SaveVaultInfo,
  SoftDenchiStatus,
  StoreGenreGroup,
  StoreSite,
  StoreWorkDetail,
  StoreWorkTag,
  StoreWorkUpdateEntry,
  StoreWorkItem,
  UnownedDlcRecord,
  UnityDemosaicStatus,
  UpgradeNotification,
  UserProfile,
  WorkRecord,
  WorkType
} from '../shared/types';
import CollectionView from './CollectionView';
import ExcludedTagsSetting from './ExcludedTagsSetting';
import { useGlobalAudio } from './AudioPlayerContext';
import { useI18n } from './i18n';
import LoginGate from './LoginGate';
import MyPageView from './MyPageView';
import { PlayMediaBrowser } from './PlayMediaBrowser';
import { PlaylistPopover } from './PlaylistPopover';
import StoreView, { getStoreRouteUrl, type StoreRoute } from './StoreView';
import UnityDemosaicModal from './UnityDemosaicModal';
import {
  isWebviewTranslationDirty,
  restoreWebviewTranslation,
  translateWebviewPage
} from './webviewTranslator';
import { matchesTextWithPinyin, matchesWorkSearchQuery } from './workSearch';
import leIconUrl from './assets/le-icon.png';

type TabKey = 'store' | 'cien' | 'downloads' | 'library' | 'wishlist' | 'cart' | 'mypage' | 'points' | 'settings';

type AppNavEntry =
  | { tab: 'store'; storeRoute: StoreRoute }
  | { tab: 'cien'; url?: string }
  | { tab: 'downloads' }
  | { tab: 'library'; workId?: string }
  | { tab: 'wishlist' }
  | { tab: 'cart' }
  | { tab: 'mypage'; subView?: 'home' | 'upgrade' | 'coupons' }
  | { tab: 'points'; url: string }
  | { tab: 'settings' };

const DISMISSED_UPDATE_VERSION_KEY = 'dlbox_dismissed_update_version_v1';

function maskSerialKey(raw: string): string {
  const clean = raw.trim();
  if (!clean) return '';
  if (clean.length <= 6) return '•'.repeat(clean.length);
  const tail = clean.slice(-4);
  const head = clean.slice(0, -4).replace(/[A-Za-z0-9]/g, '•');
  return `${head}${tail}`;
}

function getDismissedUpdateVersion(): string {
  try {
    return window.localStorage.getItem(DISMISSED_UPDATE_VERSION_KEY) || '';
  } catch {
    return '';
  }
}

function setDismissedUpdateVersion(version: string): void {
  try {
    if (version) {
      window.localStorage.setItem(DISMISSED_UPDATE_VERSION_KEY, version);
    } else {
      window.localStorage.removeItem(DISMISSED_UPDATE_VERSION_KEY);
    }
  } catch {
    // Ignore storage errors
  }
}

function formatReleaseDateLabel(raw?: string): string {
  if (!raw) return '';
  const m = raw.trim().match(/^(\d{4})[-/](\d{1,2})[-/](\d{1,2})/);
  if (!m) return `${raw.trim()} 上架`;
  return `${Number(m[1])}年${Number(m[2])}月${Number(m[3])}日 上架`;
}

function isSameNavEntry(a: AppNavEntry, b: AppNavEntry): boolean {
  if (a.tab !== b.tab) return false;
  if (a.tab === 'store' && b.tab === 'store') {
    return JSON.stringify(a.storeRoute) === JSON.stringify(b.storeRoute);
  }
  if (a.tab === 'cien' && b.tab === 'cien') {
    return (a.url || '') === (b.url || '');
  }
  if (a.tab === 'library' && b.tab === 'library') {
    return (a.workId || '') === (b.workId || '');
  }
  if (a.tab === 'mypage' && b.tab === 'mypage') {
    return (a.subView || 'home') === (b.subView || 'home');
  }
  if (a.tab === 'points' && b.tab === 'points') {
    return a.url === b.url;
  }
  return true;
}

type CollectionSortMode =
  | 'alpha'
  | 'playtime'
  | 'last_played'
  | 'release'
  | 'added'
  | 'size'
  | 'rating';

const COLLECTION_SORT_OPTIONS: { value: CollectionSortMode; label: string }[] = [
  { value: 'alpha', label: '按字母顺序' },
  { value: 'playtime', label: '游戏时间' },
  { value: 'last_played', label: '按最后运行日期' },
  { value: 'release', label: '发行日期' },
  { value: 'added', label: '添加至库的日期' },
  { value: 'size', label: '按占用空间大小' },
  { value: 'rating', label: 'DLsite 评分' }
];

function parseFileSizeToBytes(raw?: string): number {
  if (!raw) return 0;
  const m = raw.trim().match(/^([\d.,]+)\s*(B|KB|MB|GB|TB)/i);
  if (!m) return 0;
  const val = parseFloat(m[1].replace(/,/g, ''));
  if (!Number.isFinite(val)) return 0;
  const unit = m[2].toUpperCase();
  if (unit === 'TB') return val * 1024 ** 4;
  if (unit === 'GB') return val * 1024 ** 3;
  if (unit === 'MB') return val * 1024 ** 2;
  if (unit === 'KB') return val * 1024;
  return val;
}

const WORK_TYPE_LABELS: Record<WorkType, string> = {
  game: '游戏',
  voice: '语音/ASMR',
  video: '动画',
  comic: '漫画/CG',
  other: '其他'
};

type LibraryFilterType = WorkType | 'dlc';

const LIBRARY_FILTER_ORDER: LibraryFilterType[] = ['game', 'dlc', 'voice', 'video', 'comic', 'other'];

const LIBRARY_FILTER_LABELS: Record<LibraryFilterType, string> = {
  game: '游戏',
  dlc: 'DLC/翻译补丁',
  voice: '语音/ASMR',
  video: '动画',
  comic: '漫画/CG',
  other: '其他'
};

const ENGINE_LABELS: Record<string, string> = {
  rpgmaker_mv: 'RPG Maker MV',
  rpgmaker_mz: 'RPG Maker MZ',
  rpgmaker_vx: 'RPG Maker VX / Ace',
  wolf_rpg: 'WOLF RPG Editor',
  kirikiri: '吉里吉里 / Kirikiri',
  tyrano: 'TyranoScript',
  custom: '自定义目录',
  unknown: '未自动识别（可手动指定）'
};

function formatPlayTime(sec: number): string {
  if (!sec || sec <= 0) return '尚未游玩';
  if (sec < 60) return `${sec} 秒`;
  const mins = Math.floor(sec / 60);
  if (mins < 60) return `${mins} 分钟`;
  return `${(mins / 60).toFixed(1)} 小时`;
}

function formatLastPlayedLabel(iso?: string): string {
  if (!iso) return '从未运行';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '从未运行';
  const now = new Date();
  const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  const startOfTarget = new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
  const diffDays = Math.round((startOfToday - startOfTarget) / (24 * 60 * 60 * 1000));
  if (diffDays === 0) return '今天';
  if (diffDays === 1) return '昨天';
  return `${d.getFullYear()}年${d.getMonth() + 1}月${d.getDate()}日`;
}

const DAILY_WORK_CHECK_KEY = 'dlbox_daily_work_check_v1';

function getLocalTodayDateKey(): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function hasCheckedWorkToday(workId: string): boolean {
  try {
    const raw = window.localStorage.getItem(DAILY_WORK_CHECK_KEY);
    if (!raw) return false;
    const map = JSON.parse(raw) as Record<string, string>;
    return map[workId.toUpperCase()] === getLocalTodayDateKey();
  } catch {
    return false;
  }
}

function markWorkCheckedToday(workId: string): void {
  try {
    const today = getLocalTodayDateKey();
    const raw = window.localStorage.getItem(DAILY_WORK_CHECK_KEY);
    const prev = raw ? (JSON.parse(raw) as Record<string, string>) : {};
    const next: Record<string, string> = {};
    for (const [k, v] of Object.entries(prev)) {
      if (v === today) next[k] = v;
    }
    next[workId.toUpperCase()] = today;
    window.localStorage.setItem(DAILY_WORK_CHECK_KEY, JSON.stringify(next));
  } catch {
    // Ignore storage errors
  }
}

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
}

const ONLINE_VIEWABLE_TYPE_CODES = new Set([
  'SOU',
  'MUS',
  'MNG',
  'ICG',
  'SCM',
  'WBT',
  'VCM',
  'NRE',
  'PBC',
  'MOV',
  'AMT',
  'IMT',
  'ET3'
]);

function isOnlineViewableWork(work: WorkRecord): boolean {
  if (!work.isOwned || !/^[RVB]J\d{6,8}$/i.test(work.workId)) return false;
  if (work.workType === 'voice' || work.workType === 'video' || work.workType === 'comic' || work.workType === 'other') {
    return true;
  }
  return Boolean(work.dlsiteTypeCode && ONLINE_VIEWABLE_TYPE_CODES.has(work.dlsiteTypeCode.toUpperCase()));
}

function isMediaBrowserWork(work: WorkRecord): boolean {
  if (isOnlineViewableWork(work)) return true;
  if (work.status === 'installed' && work.installDir) {
    if (
      work.workType === 'voice' ||
      work.workType === 'video' ||
      work.workType === 'comic' ||
      (work.workType === 'other' && !work.exePath)
    ) {
      return true;
    }
  }
  return false;
}

const DLC_TITLE_RE =
  /\b(?:dlc|append|expansion|fandisc|patch|after\s*story)(?:\b|\d)|追加\s*dlc|追加コンテンツ|追加シナリオ|追加エピソード|追加データ|追加パック|追加衣装|追加キャラ|追加ストーリー|追加(?:h|ｈ|エッチ|エロ)?シーン|追加cg|追加ボイス|追加イベント|追加ルート|アペンド|拡張パック|拡張データ|ファンディスク|サイドストーリー|ミニシナリオ|アフター(?:ストーリー|シナリオ|エピソード)?(?:$|[\s!！?？~～\-_()（）[\]【】])|パッチ|翻译补丁|翻譯補丁|汉化补丁|漢化補丁|中文补丁|中文補丁|语言补丁|語言補丁|补丁|補丁/i;

function normalizeDlcKey(raw: string): string {
  return (raw || '')
    .normalize('NFKC')
    .toLowerCase()
    .replace(/\[[^\]]*\]|【[^】]*】|\([^)]*\)|（[^）]*）/g, ' ')
    .replace(/[\s\-_~!！?？。、,.·・:：;；'"“”‘’/\\|()（）[\]【】「」『』<>《》+～〜]+/g, '');
}

function extractPrimaryTitle(title: string): string {
  const stripped = (title || '')
    .replace(/^(?:\s*(?:\[[^\]]*\]|【[^】]*】|\([^)]*\)|（[^）]*）)\s*)+/g, '')
    .trim();
  const split = stripped.split(/\s*(?:〜|~|～|―|—|\s-\s|：|:|「|『)\s*/)[0]?.trim() || stripped;
  return split.length >= 2 ? split : stripped;
}

function extractDlcBasePrefix(title: string): string {
  const m = (title || '').match(
    /^([\s\S]+?)(?:[\s_\-[（(【]+(?:\b(?:dlc|append|expansion|fandisc|patch|after\s*story)(?:\b|\d)|追加\s*dlc|追加コンテンツ|追加シナリオ|追加エピソード|追加データ|追加パック|追加衣装|追加キャラ|追加ストーリー|追加(?:h|ｈ|エッチ|エロ)?シーン|追加cg|追加ボイス|追加イベント|追加ルート|アペンド|拡張パック|拡張データ|ファンディスク|サイドストーリー|ミニシナリオ|アフター(?:ストーリー|シナリオ|エピソード)?|パッチ|翻译补丁|翻譯補丁|汉化补丁|漢化補丁|中文补丁|中文補丁|语言补丁|語言補丁|补丁|補丁)|(?:追加\s*dlc|追加コンテンツ|追加シナリオ|追加エピソード|追加データ|追加パック|追加衣装|追加キャラ|追加ストーリー|追加(?:h|ｈ|エッチ|エロ)?シーン|追加cg|追加ボイス|追加イベント|追加ルート|アペンド|拡張パック|拡張データ|ファンディスク|サイドストーリー|ミニシナリオ|アフター(?:ストーリー|シナリオ|エピソード)?|パッチ|翻译补丁|翻譯補丁|汉化补丁|漢化補丁|中文补丁|中文補丁|语言补丁|語言補丁|补丁|補丁))/i
  );
  return m?.[1]?.trim() || '';
}

function extractDlcBaseKeys(title: string): string[] {
  const raw = title || '';
  const candidates: string[] = [];

  // 1. Infix/suffix DLC: "Base Title DLC Subname"
  const beforeInfix = extractDlcBasePrefix(raw);
  if (beforeInfix) {
    candidates.push(beforeInfix, extractPrimaryTitle(beforeInfix));
  }

  // 2. Prefix DLC: "【DLC】Base Title ...", "[DLC] Base Title", "DLC: Base Title"
  const withoutLeadingDlc = raw
    .replace(
      /^\s*(?:[\s_\-[（(【]*(?:追加\s*|中国語|日本語|英語|簡体字|繁体字|中文)?(?:dlc|追加コンテンツ|追加シナリオ|追加エピソード|追加データ|追加パック|追加衣装|追加キャラ|追加ストーリー|追加(?:h|ｈ|エッチ|エロ)?シーン|追加cg|追加ボイス|追加イベント|追加ルート|アペンド|append|拡張パック|拡張データ|expansion|ファンディスク|fandisc|サイドストーリー|ミニシナリオ|アフター(?:ストーリー|シナリオ|エピソード)?|パッチ|翻译补丁|翻譯補丁|汉化补丁|漢化補丁|中文补丁|中文補丁|语言补丁|語言補丁|补丁|補丁|patch)(?:[.\s#＃-]?\d+)?[\s_\-\]）)】:：]*)+/i,
      ''
    )
    .trim();
  if (withoutLeadingDlc && withoutLeadingDlc !== raw.trim()) {
    candidates.push(withoutLeadingDlc, extractPrimaryTitle(withoutLeadingDlc));
  }

  // 3. Fallback: strip all DLC keywords & bracketed tags
  const strippedAll = raw
    .replace(/\[[^\]]*\]|【[^】]*】|\([^)]*\)|（[^）]*）/g, ' ')
    .replace(
      /(?:追加\s*|中国語|日本語|英語|簡体字|繁体字|中文)?(?:\b(?:dlc|append|expansion|fandisc|patch|after\s*story)(?:\b|\d)(?:[.\s#＃-]?\d+)?|追加コンテンツ|追加シナリオ|追加エピソード|追加データ|追加パック|追加衣装|追加キャラ|追加ストーリー|追加(?:h|ｈ|エッチ|エロ)?シーン|追加cg|追加ボイス|追加イベント|追加ルート|アペンド|拡張パック|拡張データ|ファンディスク|サイドストーリー|ミニシナリオ|アフター(?:ストーリー|シナリオ|エピソード)?|パッチ|翻译补丁|翻譯補丁|汉化补丁|漢化補丁|中文补丁|中文補丁|语言补丁|語言補丁|补丁|補丁)/gi,
      ' '
    )
    .trim();
  if (strippedAll) {
    candidates.push(strippedAll, extractPrimaryTitle(strippedAll));
  }

  const seen = new Set<string>();
  const keys: string[] = [];
  for (const c of candidates) {
    const k = normalizeDlcKey(c);
    if (k.length >= 2 && !seen.has(k)) {
      seen.add(k);
      keys.push(k);
    }
  }
  return keys;
}

function getOnlineViewLabel(work: WorkRecord): string {
  const code = (work.dlsiteTypeCode || '').toUpperCase();
  if (work.workType === 'voice' || code === 'SOU' || code === 'MUS') {
    return '在线播放';
  }
  if (work.workType === 'video' || code === 'MOV' || code === 'AMT') {
    return '在线观看';
  }
  if (work.workType === 'comic' || code === 'MNG' || code === 'ICG' || code === 'NRE' || code === 'PBC' || code === 'SCM' || code === 'WBT' || code === 'VCM') {
    return '在线阅读';
  }
  return '在线观看';
}

function getOnlineMediaCategoryLabel(work: WorkRecord): string {
  const code = (work.dlsiteTypeCode || '').toUpperCase();
  if (work.workType === 'voice' || code === 'SOU' || code === 'MUS') return '音声 / ASMR';
  if (work.workType === 'video' || code === 'MOV' || code === 'AMT') return '动画 / 视频';
  if (code === 'NRE' || code === 'PBC') return '小说 / 轻小说';
  if (code === 'ICG') return 'CG 图集';
  if (work.workType === 'comic' || code === 'MNG' || code === 'SCM' || code === 'WBT' || code === 'VCM') return '漫画 / CG';
  return '多媒体作品';
}

export default function App() {
  if (window.location.hash === '#login') {
    return <LoginGate />;
  }
  return <MainApp />;
}

function MainApp() {
  const globalAudio = useGlobalAudio();
  const initialHash = window.location.hash;
  const [navStack, setNavStack] = useState<{ entries: AppNavEntry[]; index: number }>(() => ({
    entries: [
      initialHash === '#main-offline'
        ? { tab: 'library' }
        : { tab: 'store', storeRoute: { kind: 'top' } }
    ],
    index: 0
  }));
  const [lastStoreRoute, setLastStoreRoute] = useState<StoreRoute>({ kind: 'top' });
  const [works, setWorks] = useState<WorkRecord[]>([]);
  const [selectedWorkId, setSelectedWorkId] = useState<string>('');
  const [settings, setSettings] = useState<AppSettings | null>(null);
  const [settingsSection, setSettingsSection] = useState<
    'appearance' | 'content' | 'storage' | 'tools' | 'network' | 'about'
  >('appearance');
  const [resolvedTheme, setResolvedTheme] = useState<'light' | 'dark'>(() => {
    try {
      return document.documentElement.dataset.theme === 'dark' ? 'dark' : 'light';
    } catch {
      return 'light';
    }
  });
  const [iconTheme, setIconTheme] = useState<'light' | 'dark'>(() => {
    try {
      return document.documentElement.dataset.theme === 'dark' ? 'dark' : 'light';
    } catch {
      return 'light';
    }
  });
  const themeDelayTimerRef = useRef<number | null>(null);
  const { setLocale: setI18nLocale } = useI18n();
  const [appVersion, setAppVersion] = useState<string>('');
  const [checkingAppUpdate, setCheckingAppUpdate] = useState(false);
  const [appUpdateResult, setAppUpdateResult] = useState<AppUpdateCheckResult | null>(null);
  const [updateModalOpen, setUpdateModalOpen] = useState(false);
  const [appUpdateProgress, setAppUpdateProgress] = useState<AppUpdateProgressEvent | null>(null);
  const mainWindowVisibleRef = useRef(initialHash !== '#main-preload');
  const pendingUpdateModalRef = useRef(false);
  const [cachedR18, setCachedR18] = useState<boolean>(() => {
    try {
      const saved = window.localStorage.getItem('dlsite_last_r18_enabled');
      if (saved === 'false') return false;
      if (saved === 'true') return true;
    } catch {
      // Ignore storage errors
    }
    return false;
  });
  const [cachedLocale, setCachedLocale] = useState<AppLocale>(() => {
    try {
      const saved = window.localStorage.getItem('dlsite_last_locale') as AppLocale | null;
      if (saved === 'zh-cn' || saved === 'zh-tw' || saved === 'ja-jp' || saved === 'en-us') {
        return saved;
      }
    } catch {
      // Ignore storage errors
    }
    return 'zh-cn';
  });
  const [loginStatus, setLoginStatus] = useState<LoginStatus>({
    loggedIn: false,
    cookieCount: 0,
    message: ''
  });
  const [progressMap, setProgressMap] = useState<Record<string, DownloadProgressEvent>>({});
  const [downloadHistory, setDownloadHistory] = useState<DownloadHistoryItem[]>([]);
  const [vaultInfo, setVaultInfo] = useState<SaveVaultInfo | null>(null);
  const [gameRecentUpdates, setGameRecentUpdates] = useState<StoreWorkUpdateEntry[]>([]);
  const [selectedWorkDetail, setSelectedWorkDetail] = useState<StoreWorkDetail | null>(null);
  const [gameScreenshots, setGameScreenshots] = useState<GameScreenshotItem[]>([]);
  const [lightboxShotIdx, setLightboxShotIdx] = useState<number | null>(null);
  const [gameManageOpen, setGameManageOpen] = useState(false);
  const gameManageRef = useRef<HTMLDivElement | null>(null);
  const [softDenchiStatus, setSoftDenchiStatus] = useState<SoftDenchiStatus | null>(null);
  const [installingSoftDenchi, setInstallingSoftDenchi] = useState(false);
  const [softDenchiPromptTarget, setSoftDenchiPromptTarget] = useState<{
    work: WorkRecord;
    forceLocaleEmulator?: boolean;
  } | null>(null);
  const [unityDemosaicStatus, setUnityDemosaicStatus] = useState<UnityDemosaicStatus | null>(null);
  const [unityDemosaicModalOpen, setUnityDemosaicModalOpen] = useState(false);
  const [fetchingActivationKey, setFetchingActivationKey] = useState(false);
  const [showSerialPlain, setShowSerialPlain] = useState(false);
  const [editingSerialKey, setEditingSerialKey] = useState(false);
  const [serialKeyDraft, setSerialKeyDraft] = useState('');
  const gameUpdatesCacheRef = useRef<Map<string, StoreWorkUpdateEntry[]>>(new Map());
  const workDetailCacheRef = useRef<Map<string, StoreWorkDetail>>(new Map());
  const [toast, setToast] = useState<string>('');
  const [runningWorkIds, setRunningWorkIds] = useState<Set<string>>(() => new Set());
  const [stoppingWorkId, setStoppingWorkId] = useState<string>('');
  const [syncProgress, setSyncProgress] = useState<LibrarySyncProgressEvent | null>(null);
  const syncProgressTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const unifiedSyncFlowRef = useRef(false);
  const [userProfile, setUserProfile] = useState<UserProfile>({
    loggedIn: false,
    displayName: '未登录',
    avatarUrl: ''
  });
  const [wishlistSaleCount, setWishlistSaleCount] = useState(0);
  const [mountedCollections, setMountedCollections] = useState<{ wishlist: boolean; cart: boolean }>({
    wishlist: false,
    cart: false
  });
  const [wishlistSyncToken, setWishlistSyncToken] = useState(0);
  const [wishlistSubTab, setWishlistSubTab] = useState<'works' | 'follow'>('works');
  const [cartSyncToken, setCartSyncToken] = useState(0);
  const [storeFlagsSyncToken, setStoreFlagsSyncToken] = useState(0);
  const [upgrades, setUpgrades] = useState<UpgradeNotification[]>([]);
  const [myPageSubView, setMyPageSubView] = useState<'home' | 'upgrade' | 'coupons'>('home');
  const [ownedCoupons, setOwnedCoupons] = useState<OwnedCoupon[]>([]);
  const [loadingCoupons, setLoadingCoupons] = useState(false);
  const [bellOpen, setBellOpen] = useState(false);
  const bellBtnRef = useRef<HTMLButtonElement | null>(null);
  const [bellPos, setBellPos] = useState<{ top: number; right: number }>({ top: 38, right: 200 });
  const [loadingUpgrades, setLoadingUpgrades] = useState(false);

  // Library Steam-style view & filters
  const [libraryViewMode, setLibraryViewMode] = useState<'home' | 'collections' | 'detail'>('home');
  const [overviewSelected, setOverviewSelected] = useState<
    { kind: 'collection'; id: string } | { kind: 'playlist'; id: string } | null
  >(null);
  const [renamingCollectionId, setRenamingCollectionId] = useState<string | null>(null);
  const [renamingCollectionText, setRenamingCollectionText] = useState('');
  const [dragWork, setDragWork] = useState<{
    workId: string;
    title: string;
    coverUrl: string;
    sourceCollectionId: string | null;
  } | null>(null);
  const [dropZone, setDropZone] = useState<
    { kind: 'collection'; id: string } | { kind: 'remove' } | { kind: 'overview' } | null
  >(null);
  const overviewHoverTimerRef = useRef<number | null>(null);
  const [searchQuery, setSearchQuery] = useState('');
  const [libSelectedGenres, setLibSelectedGenres] = useState<{ id: string; name: string }[]>([]);
  const [libGenreModalOpen, setLibGenreModalOpen] = useState(false);
  const [libGenreGroups, setLibGenreGroups] = useState<StoreGenreGroup[]>([]);
  const [libGenreLoading, setLibGenreLoading] = useState(false);
  const libGenreLoadedKeyRef = useRef('');
  const [libGenreDraft, setLibGenreDraft] = useState<string[]>([]);
  const [libGenreSearch, setLibGenreSearch] = useState('');
  const [selectedTypes, setSelectedTypes] = useState<LibraryFilterType[]>(['game']);
  const [typeDropdownOpen, setTypeDropdownOpen] = useState(false);
  const typeDropdownRef = useRef<HTMLDivElement | null>(null);
  const [discoveredDlcsByParent, setDiscoveredDlcsByParent] = useState<
    Record<string, UnownedDlcRecord[]>
  >({});
  const [scanningUnownedDlcs, setScanningUnownedDlcs] = useState(false);
  const [checkingWorkUpdate, setCheckingWorkUpdate] = useState(false);
  const [groupByCollections, setGroupByCollections] = useState(true);
  const [groupByCategory, setGroupByCategory] = useState(true);
  const [sortByRecent, setSortByRecent] = useState<boolean>(() => {
    try {
      return window.localStorage.getItem('dlbox_lib_sort_recent_v1') === 'true';
    } catch {
      return false;
    }
  });
  const [expandedRecentGroups, setExpandedRecentGroups] = useState<Record<string, boolean>>({});
  const [collectionSortMode, setCollectionSortMode] = useState<CollectionSortMode>(() => {
    try {
      const saved = window.localStorage.getItem('dlbox_collection_sort_v1') as CollectionSortMode | null;
      if (saved && COLLECTION_SORT_OPTIONS.some((o) => o.value === saved)) return saved;
    } catch {
      // Ignore
    }
    return 'added';
  });
  const [collectionSortOpen, setCollectionSortOpen] = useState(false);
  const collectionSortRef = useRef<HTMLDivElement | null>(null);
  const [onlyInstalled, setOnlyInstalled] = useState(false);
  const [collections, setCollections] = useState<LibraryCollection[]>([]);
  const [collapsedCollections, setCollapsedCollections] = useState<Record<string, boolean>>({});
  const [playPlaylists, setPlayPlaylists] = useState<PlaySyncedPlaylist[]>([]);
  const [playlistPopoverOpen, setPlaylistPopoverOpen] = useState(false);
  const [playlistExternalPick, setPlaylistExternalPick] = useState<{
    playlistId: string;
    work: WorkRecord;
  } | null>(null);
  const [ctxPlaylistSubOpen, setCtxPlaylistSubOpen] = useState(false);
  const [syncingPlayLists, setSyncingPlayLists] = useState(false);
  const [newCollectionModal, setNewCollectionModal] = useState<{ open: boolean; attachWorkId?: string }>({
    open: false
  });
  const [newCollectionName, setNewCollectionName] = useState('');
  const [ctxMenu, setCtxMenu] = useState<{ x: number; y: number; work: WorkRecord } | null>(null);
  const [removeModalTarget, setRemoveModalTarget] = useState<WorkRecord | null>(null);
  const [removeDeleteFiles, setRemoveDeleteFiles] = useState(false);
  const [collapsedGroups, setCollapsedGroups] = useState<Record<LibraryCategory, boolean>>({
    dlsite: false,
    trial_cien: false,
    local: false
  });
  const [expandedHomeSections, setExpandedHomeSections] = useState<Record<LibraryCategory, boolean>>({
    dlsite: false,
    trial_cien: false,
    local: false
  });
  type HomeShelfKey = 'collections' | 'play_playlists' | 'dlsite' | 'trial_cien' | 'local';
  const [collapsedHomeShelves, setCollapsedHomeShelves] = useState<Record<HomeShelfKey, boolean>>(() => {
    const fallback: Record<HomeShelfKey, boolean> = {
      collections: false,
      play_playlists: false,
      dlsite: false,
      trial_cien: false,
      local: false
    };
    try {
      const raw = window.localStorage.getItem('dlbox_lib_shelf_collapsed_v1');
      if (!raw) return fallback;
      const parsed = JSON.parse(raw) as Partial<Record<HomeShelfKey, unknown>>;
      return {
        collections: Boolean(parsed.collections),
        play_playlists: Boolean(parsed.play_playlists),
        dlsite: Boolean(parsed.dlsite),
        trial_cien: Boolean(parsed.trial_cien),
        local: Boolean(parsed.local)
      };
    } catch {
      return fallback;
    }
  });
  const toggleHomeShelf = useCallback((key: HomeShelfKey) => {
    setCollapsedHomeShelves((prev) => {
      const next = { ...prev, [key]: !prev[key] };
      try {
        window.localStorage.setItem('dlbox_lib_shelf_collapsed_v1', JSON.stringify(next));
      } catch {
        // ignore storage errors
      }
      return next;
    });
  }, []);
  const [addIdInput, setAddIdInput] = useState('');
  const [busy, setBusy] = useState(false);

  // Import local / trial / Ci-en modal
  const [importModalCategory, setImportModalCategory] = useState<'trial_cien' | 'local' | null>(null);
  const [importFolder, setImportFolder] = useState('');
  const [importTitle, setImportTitle] = useState('');
  const [importWorkType, setImportWorkType] = useState<WorkType | 'auto'>('auto');
  const [importRjId, setImportRjId] = useState('');
  const [importCoverPath, setImportCoverPath] = useState('');
  const [importMatch, setImportMatch] = useState<LocalFolderMatchResult | null>(null);
  const [importLinkToMatched, setImportLinkToMatched] = useState(true);
  const [importingLocal, setImportingLocal] = useState(false);

  // Manual cover change modal
  const [coverModalWork, setCoverModalWork] = useState<WorkRecord | null>(null);
  const [coverRjInput, setCoverRjInput] = useState('');
  const [coverBusy, setCoverBusy] = useState(false);

  // Manual DLC parent link modal
  const [dlcLinkModalWork, setDlcLinkModalWork] = useState<WorkRecord | null>(null);
  const [dlcLinkSearch, setDlcLinkSearch] = useState('');

  // Uninstall confirmation modal
  const [uninstallTarget, setUninstallTarget] = useState<WorkRecord | null>(null);
  const [deleteSavesChecked, setDeleteSavesChecked] = useState(false);

  // Store reload & webview URL display
  const [storeReloadToken, setStoreReloadToken] = useState(0);
  const cienWebviewRef = useRef<any>(null);
  const pendingCienUrlRef = useRef<string | null>(null);
  const isProgrammaticCienNavRef = useRef(false);
  const activeTabRef = useRef<TabKey>('store');
  const storeSiteRef = useRef<'maniax' | 'home'>('maniax');
  const [cienUrlDisplay, setCienUrlDisplay] = useState('https://ci-en.dlsite.com/');
  const pointsWebviewRef = useRef<any>(null);
  const pendingPointsUrlRef = useRef<string | null>(null);
  const [pointsUrl, setPointsUrl] = useState('https://www.ptpt-dianshu.com/');
  const [pointsUrlDisplay, setPointsUrlDisplay] = useState('https://www.ptpt-dianshu.com/');

  const effectiveR18 = settings ? settings.r18Enabled : cachedR18;
  const effectiveLocale = settings?.locale ?? cachedLocale;
  const effectiveLocaleRef = useRef<AppLocale>(effectiveLocale);
  effectiveLocaleRef.current = effectiveLocale;

  const [autoTranslate, setAutoTranslate] = useState<boolean>(() => {
    try {
      return window.localStorage.getItem('dlsite_auto_translate') === '1';
    } catch {
      return false;
    }
  });
  const autoTranslateRef = useRef<boolean>(autoTranslate);
  autoTranslateRef.current = autoTranslate;
  const [cienTranslating, setCienTranslating] = useState(false);
  const cienTranslateRunIdRef = useRef(0);
  const cienTranslateRunningRef = useRef(false);

  const currentNavEntry = navStack.entries[navStack.index] || navStack.entries[0];
  const activeTab: TabKey = currentNavEntry.tab;
  activeTabRef.current = activeTab;
  storeSiteRef.current = effectiveR18 ? 'maniax' : 'home';
  const currentStoreRoute: StoreRoute =
    currentNavEntry.tab === 'store' ? currentNavEntry.storeRoute : lastStoreRoute;

  const applyEntrySideEffects = (entry: AppNavEntry) => {
    if (entry.tab === 'store') {
      setLastStoreRoute(entry.storeRoute);
    } else if (entry.tab === 'cien') {
      const targetUrl = entry.url || cienUrlDisplay || 'https://ci-en.dlsite.com/';
      if (entry.url) {
        setCienUrlDisplay(entry.url);
        pendingCienUrlRef.current = entry.url;
        if (cienWebviewRef.current?.loadURL) {
          try {
            if (cienWebviewRef.current.getURL?.() !== entry.url) {
              isProgrammaticCienNavRef.current = true;
              cienWebviewRef.current.loadURL(targetUrl);
            }
            pendingCienUrlRef.current = null;
          } catch {
            // Will apply on dom-ready
          }
        }
      }
    } else if (entry.tab === 'library' && entry.workId) {
      setSelectedWorkId(entry.workId);
    } else if (entry.tab === 'mypage') {
      setMyPageSubView(entry.subView || 'home');
    } else if (entry.tab === 'points') {
      setPointsUrl(entry.url);
      setPointsUrlDisplay(entry.url);
      pendingPointsUrlRef.current = entry.url;
      if (pointsWebviewRef.current?.loadURL) {
        try {
          if (pointsWebviewRef.current.getURL?.() !== entry.url) {
            pointsWebviewRef.current.loadURL(entry.url);
          }
          pendingPointsUrlRef.current = null;
        } catch {
          // Will apply on dom-ready
        }
      }
    }
  };

  const pushNav = (next: AppNavEntry) => {
    applyEntrySideEffects(next);
    setNavStack((prev) => {
      const cur = prev.entries[prev.index];
      if (cur && isSameNavEntry(cur, next)) return prev;
      const sliced = prev.entries.slice(0, prev.index + 1);
      return {
        entries: [...sliced, next],
        index: sliced.length
      };
    });
  };

  const lastVolumeRef = useRef<number>(0.9);

  const focusWorkInLibrary = (workId: string) => {
    const targetId = workId || globalAudio.playingWork?.workId || '';
    if (!targetId) return;
    setSelectedWorkId(targetId);
    setLibraryViewMode('detail');
    setNavStack((prev) => {
      const next: AppNavEntry = { tab: 'library', workId: targetId };
      const cur = prev.entries[prev.index];
      if (cur && isSameNavEntry(cur, next)) return prev;
      const sliced = prev.entries.slice(0, prev.index + 1);
      return { entries: [...sliced, next], index: sliced.length };
    });
    window.setTimeout(() => {
      const el = document.querySelector('.pm-audio-studio');
      if (el) el.scrollIntoView({ behavior: 'smooth', block: 'center' });
    }, 180);
  };

  // Double-clicking the external KTV subtitle jumps straight to that work's player in Library
  useEffect(() => {
    const off = window.dlsiteApi.onFocusSubtitleWork((workId) => {
      focusWorkInLibrary(workId);
    });
    return off;
  }, [globalAudio.playingWork?.workId]);

  const setActiveTab = (tab: TabKey, workId?: string) => {
    if (tab === 'store') {
      pushNav({ tab: 'store', storeRoute: lastStoreRoute });
    } else if (tab === 'cien') {
      pushNav({ tab: 'cien', url: cienUrlDisplay || cienHomeUrl });
    } else if (tab === 'library') {
      if (workId) {
        setSelectedWorkId(workId);
        setLibraryViewMode('detail');
      }
      pushNav({ tab: 'library', workId: workId ?? (selectedWorkId || undefined) });
    } else if (tab === 'points') {
      pushNav({ tab: 'points', url: pointsUrl });
    } else {
      pushNav({ tab });
    }
  };

  const showToast = (msg: string) => {
    setToast(msg);
    window.setTimeout(() => {
      setToast((prev) => (prev === msg ? '' : prev));
    }, 4000);
  };

  const refreshLibrary = async () => {
    const [list, discDlcs, savedCols, savedPls] = await Promise.all([
      window.dlsiteApi.listWorks(),
      window.dlsiteApi.getDiscoveredDlcs().catch(() => ({} as Record<string, UnownedDlcRecord[]>)),
      window.dlsiteApi.getCollections().catch(() => [] as LibraryCollection[]),
      window.dlsiteApi.getPlayPlaylists().catch(() => [] as PlaySyncedPlaylist[])
    ]);
    setWorks(list);
    setDiscoveredDlcsByParent(discDlcs);
    setCollections(savedCols);
    setPlayPlaylists(savedPls);
    if (!selectedWorkId && list.length > 0) {
      setSelectedWorkId(list[0].workId);
    }
  };

  const handleSyncPlayLists = async () => {
    if (syncingPlayLists) return;
    setSyncingPlayLists(true);
    try {
      const res = await window.dlsiteApi.syncPlayLists();
      if (res.ok) {
        setCollections(res.collections);
        setPlayPlaylists(res.playlists);
        showToast(res.message);
      } else {
        showToast(res.message || '同步 DLsite Play 列表失败');
      }
    } catch (err) {
      showToast(err instanceof Error ? err.message : '同步 DLsite Play 列表失败');
    } finally {
      setSyncingPlayLists(false);
    }
  };

  const worksById = useMemo(() => {
    const map = new Map<string, WorkRecord>();
    for (const w of works) {
      map.set(w.workId.toUpperCase(), w);
    }
    return map;
  }, [works]);

  useEffect(() => {
    (async () => {
      const [s, list, login, savedCols, savedPls, dlHist, discDlcs, ver] = await Promise.all([
        window.dlsiteApi.getSettings(),
        window.dlsiteApi.listWorks(),
        window.dlsiteApi.getLoginStatus(),
        window.dlsiteApi.getCollections().catch(() => [] as LibraryCollection[]),
        window.dlsiteApi.getPlayPlaylists().catch(() => [] as PlaySyncedPlaylist[]),
        window.dlsiteApi.getDownloadHistory().catch(() => [] as DownloadHistoryItem[]),
        window.dlsiteApi.getDiscoveredDlcs().catch(() => ({} as Record<string, UnownedDlcRecord[]>)),
        window.dlsiteApi.getAppVersion().catch(() => '')
      ]);
      setSettings(s);
      if (ver) setAppVersion(ver);
      setCollections(savedCols);
      setPlayPlaylists(savedPls);
      setDownloadHistory(dlHist);
      setDiscoveredDlcsByParent(discDlcs);
      setCachedR18(s.r18Enabled);
      setCachedLocale(s.locale);
      setI18nLocale(s.locale);
      try {
        window.localStorage.setItem('dlsite_last_r18_enabled', String(s.r18Enabled));
        window.localStorage.setItem('dlsite_last_locale', s.locale);
      } catch {
        // Ignore storage errors
      }
      setWorks(list);
      setLoginStatus(login);
      if (list.length > 0) setSelectedWorkId(list[0].workId);
      if (login.loggedIn) {
        setUserProfile((prev) =>
          prev.loggedIn ? prev : { ...prev, loggedIn: true, displayName: 'DLsite 用户' }
        );
        window.dlsiteApi
          .fetchUpgradeNotifications()
          .then(setUpgrades)
          .catch(() => {});
        window.dlsiteApi
          .fetchOwnedCoupons(false)
          .then(setOwnedCoupons)
          .catch(() => {});
        window.dlsiteApi
          .fetchWishlistData(0, false)
          .then((data) => {
            const count = (data?.items || []).filter((it) => !it.isOwned && it.discountRate > 0).length;
            setWishlistSaleCount(count);
          })
          .catch(() => {});
        window.dlsiteApi.fetchCartData(false).catch(() => {});
        if (list.length > 0) {
          window.dlsiteApi.hydrateLibraryPlayMeta().catch(() => {});
        }
      }
      // Fetch full user profile (nickname, avatar, points) without blocking initial UI render
      window.dlsiteApi
        .getUserProfile()
        .then((profile) => {
          if (profile.loggedIn) {
            setUserProfile(profile);
            setLoginStatus((prev) => (prev.loggedIn ? prev : { ...prev, loggedIn: true }));
            if (!login.loggedIn) {
              window.dlsiteApi
                .fetchOwnedCoupons()
                .then(setOwnedCoupons)
                .catch(() => {});
              window.dlsiteApi
                .fetchWishlistData()
                .then((data) => {
                  const count = (data?.items || []).filter((it) => !it.isOwned && it.discountRate > 0).length;
                  setWishlistSaleCount(count);
                })
                .catch(() => {});
              if (list.length > 0) {
                window.dlsiteApi.hydrateLibraryPlayMeta().catch(() => {});
              }
            }
          } else if (!login.loggedIn) {
            setUserProfile(profile);
          }
        })
        .catch(() => {});

      // Silently check for app updates on startup
      window.dlsiteApi
        .checkAppUpdate()
        .then((res) => {
          if (res.currentVersion) setAppVersion(res.currentVersion);
          if (res.ok) {
            setAppUpdateResult(res);
            if (res.hasUpdate && res.latestVersion) {
              const dismissed = getDismissedUpdateVersion();
              if (dismissed !== res.latestVersion) {
                if (mainWindowVisibleRef.current) {
                  setUpdateModalOpen(true);
                } else {
                  pendingUpdateModalRef.current = true;
                }
              }
            }
          }
        })
        .catch(() => {});
    })();

    const offMainActivated = window.dlsiteApi.onMainWindowActivated(
      ({ loggedIn, switchedAccount }) => {
        mainWindowVisibleRef.current = true;
        if (pendingUpdateModalRef.current) {
          pendingUpdateModalRef.current = false;
          setUpdateModalOpen(true);
        }
        if (!loggedIn) {
          setNavStack({ entries: [{ tab: 'library' }], index: 0 });
          return;
        }
        if (switchedAccount) {
          setStoreReloadToken((t) => t + 1);
        }
        // Immediately hydrate coupons, wishlist sale badge & cart from SWR disk cache (0ms)
        // while refreshing silently in background, without blocking on getLoginStatus().
        void window.dlsiteApi
          .fetchOwnedCoupons(false)
          .then(setOwnedCoupons)
          .catch(() => {});
        void window.dlsiteApi
          .fetchWishlistData(0, false)
          .then((data) => {
            const count = (data?.items || []).filter(
              (it) => !it.isOwned && it.discountRate > 0
            ).length;
            setWishlistSaleCount(count);
          })
          .catch(() => {});
        void window.dlsiteApi.fetchCartData(false).catch(() => {});
        void window.dlsiteApi
          .getLoginStatus()
          .then((status) => {
            setLoginStatus(status);
            if (status.loggedIn) {
              window.dlsiteApi.fetchUpgradeNotifications().then(setUpgrades).catch(() => {});
              window.dlsiteApi.hydrateLibraryPlayMeta().catch(() => {});
            }
          })
          .catch(() => {});
        void window.dlsiteApi
          .getUserProfile()
          .then((profile) => {
            if (profile.loggedIn) {
              setUserProfile(profile);
              setLoginStatus((prev) => (prev.loggedIn ? prev : { ...prev, loggedIn: true }));
            }
          })
          .catch(() => {});
      }
    );

    const offAppUpdateProgress = window.dlsiteApi.onAppUpdateProgress((ev) => {
      setAppUpdateProgress(ev);
    });
    const offCouponsUpdated = window.dlsiteApi.onCouponsUpdated((items) => {
      setOwnedCoupons(items);
    });
    const offWishlistUpdated = window.dlsiteApi.onWishlistUpdated((data) => {
      const count = (data?.items || []).filter((it) => !it.isOwned && it.discountRate > 0).length;
      setWishlistSaleCount(count);
    });

    const offProgress = window.dlsiteApi.onDownloadProgress((ev) => {
      setProgressMap((prev) => {
        if (ev.stage === 'cancelled') {
          const next = { ...prev };
          delete next[ev.workId];
          return next;
        }
        return { ...prev, [ev.workId]: ev };
      });
      if (ev.stage === 'done' || ev.stage === 'error') {
        void window.dlsiteApi.getDownloadHistory().then(setDownloadHistory).catch(() => {});
      }
    });

    const offSyncProgress = window.dlsiteApi.onLibrarySyncProgress((ev) => {
      if (syncProgressTimerRef.current) {
        clearTimeout(syncProgressTimerRef.current);
        syncProgressTimerRef.current = null;
      }
      if (unifiedSyncFlowRef.current) {
        if (ev.phase === 'done') {
          // Library sync finished; keep progress bar open for the upcoming DLC scan phase
          setSyncProgress({
            phase: 'dlc_scan',
            percent: 72,
            message: '已购作品同步完成，正在检测未拥有 DLC...'
          });
          return;
        }
        if (ev.phase === 'error') {
          setSyncProgress(ev);
          return;
        }
        if (ev.phase === 'dlc_scan') {
          const scaled = Math.min(98, Math.round(72 + (ev.percent / 100) * 26));
          setSyncProgress({ ...ev, percent: scaled });
          return;
        }
        const scaled = Math.min(70, Math.round((ev.percent / 100) * 70));
        setSyncProgress({ ...ev, percent: scaled });
        return;
      }
      setSyncProgress(ev);
      if (ev.phase === 'done' || ev.phase === 'error') {
        syncProgressTimerRef.current = setTimeout(() => {
          setSyncProgress(null);
          syncProgressTimerRef.current = null;
        }, 2200);
      }
    });

    const offWork = window.dlsiteApi.onWorkUpdated((updated) => {
      setWorks((prev) => {
        const exists = prev.some((w) => w.workId === updated.workId);
        if (!exists) return [updated, ...prev];
        return prev.map((w) => (w.workId === updated.workId ? updated : w));
      });
    });

    window.dlsiteApi
      .getRunningWorkIds()
      .then((ids) => setRunningWorkIds(new Set(ids.map((x) => x.toUpperCase()))))
      .catch(() => {});

    const offRunningWorks = window.dlsiteApi.onRunningWorksChanged((ids) => {
      setRunningWorkIds(new Set(ids.map((x) => x.toUpperCase())));
    });

    const offAppToast = window.dlsiteApi.onAppToast((message) => {
      if (message) showToast(message);
    });

    const offOpenStoreWork = window.dlsiteApi.onOpenStoreWorkById(async ({ workId, site }) => {
      const targetSite = site || storeSiteRef.current;
      showToast(`正在打开作品 ${workId}...`);
      const fetched = await window.dlsiteApi
        .fetchSingleStoreWork(targetSite, workId)
        .catch(() => null);
      const workItem = fetched || {
        workId: workId.toUpperCase(),
        title: workId.toUpperCase(),
        circleName: '',
        siteId: targetSite,
        workType: 'other' as const,
        dlsiteTypeCode: '',
        coverUrl: '',
        sampleImages: [],
        productUrl: `https://www.dlsite.com/${targetSite}/work/=/product_id/${workId.toUpperCase()}.html`,
        price: 0,
        officialPrice: 0,
        discountRate: 0,
        tags: [],
        summary: '',
        remoteUpdatedAt: '',
        isOwned: false
      };
      pushNav({ tab: 'store', storeRoute: { kind: 'work', work: workItem } });
    });

    return () => {
      offMainActivated();
      offAppUpdateProgress();
      offCouponsUpdated();
      offWishlistUpdated();
      offProgress();
      offSyncProgress();
      offWork();
      offRunningWorks();
      offAppToast();
      offOpenStoreWork();
      if (syncProgressTimerRef.current) {
        clearTimeout(syncProgressTimerRef.current);
        syncProgressTimerRef.current = null;
      }
    };
  }, []);

  const selectedWork = useMemo(
    () => works.find((w) => w.workId === selectedWorkId) || null,
    [works, selectedWorkId]
  );

  useEffect(() => {
    if (activeTab === 'wishlist' && !mountedCollections.wishlist) {
      setMountedCollections((prev) => (prev.wishlist ? prev : { ...prev, wishlist: true }));
    } else if (activeTab === 'cart' && !mountedCollections.cart) {
      setMountedCollections((prev) => (prev.cart ? prev : { ...prev, cart: true }));
    }
  }, [activeTab, mountedCollections.wishlist, mountedCollections.cart]);

  const refreshWishlistSaleCountBg = (forceRefresh = false) => {
    window.dlsiteApi
      .fetchWishlistData(0, forceRefresh)
      .then((data) => {
        const count = (data?.items || []).filter((it) => !it.isOwned && it.discountRate > 0).length;
        setWishlistSaleCount(count);
      })
      .catch(() => {});
  };

  const handleStoreWishlistMutated = () => {
    // Main process updates wishlist cache in place & broadcasts account:wishlistUpdated immediately.
    // Avoid firing an immediate full HTML re-scrape which can hit DLsite's 1-2s propagation lag.
  };

  const handleStoreCartMutated = () => {
    // Main process updates cart cache in place & broadcasts account:cartUpdated immediately.
  };

  const fetchedFileSizeIdsRef = useRef<Set<string>>(new Set());
  useEffect(() => {
    if (!selectedWork || selectedWork.fileSize) return;
    if (!/^[RVB]J\d{6,8}$/i.test(selectedWork.workId)) return;
    if (fetchedFileSizeIdsRef.current.has(selectedWork.workId)) return;
    fetchedFileSizeIdsRef.current.add(selectedWork.workId);
    void window.dlsiteApi.fetchWorkFileSize(selectedWork.workId).catch(() => {});
  }, [selectedWork?.workId, selectedWork?.fileSize]);

  const { dlcParentById, dlcChildrenByParentId } = useMemo(() => {
    const byId = new Map<string, WorkRecord>();
    for (const w of works) byId.set(w.workId.toUpperCase(), w);

    const baseCandidates = works
      .filter((w) => !DLC_TITLE_RE.test(w.title || ''))
      .map((w) => ({
        work: w,
        norm: normalizeDlcKey(w.title || ''),
        primary: normalizeDlcKey(extractPrimaryTitle(w.title || ''))
      }))
      .filter((x) => x.norm.length >= 2);

    const parentMap = new Map<string, WorkRecord>();
    const childrenMap = new Map<string, WorkRecord[]>();

    for (const w of works) {
      let parent: WorkRecord | null = null;
      if (w.parentWorkId === '__NONE__') {
        parent = null;
      } else if (w.parentWorkId) {
        const explicit = byId.get(w.parentWorkId.toUpperCase());
        if (explicit && explicit.workId !== w.workId) parent = explicit;
      } else if (DLC_TITLE_RE.test(w.title || '')) {
        const dlcKeys = extractDlcBaseKeys(w.title || '');
        if (dlcKeys.length > 0) {
          let best: { work: WorkRecord; score: number } | null = null;
          for (const cand of baseCandidates) {
            if (cand.work.workId === w.workId) continue;
            const sameCircle = Boolean(
              w.circleName && cand.work.circleName && w.circleName === cand.work.circleName
            );
            let score = 0;
            const candKeys = cand.primary && cand.primary !== cand.norm ? [cand.norm, cand.primary] : [cand.norm];
            for (const dk of dlcKeys) {
              for (const ck of candKeys) {
                if (ck === dk) {
                  score = Math.max(score, ck === cand.norm ? 100 : 96);
                } else if (ck.length >= 4 && dk.length >= 4) {
                  if (dk.startsWith(ck) || ck.startsWith(dk)) {
                    const minLen = Math.min(ck.length, dk.length);
                    const maxLen = Math.max(ck.length, dk.length);
                    const ratio = minLen / maxLen;
                    if (sameCircle && minLen >= 4) {
                      score = Math.max(score, 82 + Math.round(ratio * 12));
                    } else if (ratio >= 0.65 || minLen >= 8) {
                      score = Math.max(score, Math.round(ratio * 92));
                    }
                  } else if (ck.includes(dk) || dk.includes(ck)) {
                    const ratio = Math.min(ck.length, dk.length) / Math.max(ck.length, dk.length);
                    if (ratio >= 0.7 || (sameCircle && Math.min(ck.length, dk.length) >= 6)) {
                      score = Math.max(score, Math.round(ratio * 88));
                    }
                  }
                }
              }
            }
            if (score > 0 && sameCircle) {
              score += 12;
            }
            if (score > 0 && (!best || score > best.score)) {
              best = { work: cand.work, score };
            }
          }
          if (best) parent = best.work;
        }
      } else if ((w.dlsiteTypeCode || '').toUpperCase() === 'ETC' && w.circleName) {
        // DLsite ETC items from the same circle whose title strictly extends an owned base game
        const wNorm = normalizeDlcKey(w.title || '');
        let bestEtc: { work: WorkRecord; len: number } | null = null;
        for (const cand of baseCandidates) {
          if (cand.work.workId === w.workId) continue;
          if ((cand.work.dlsiteTypeCode || '').toUpperCase() === 'ETC') continue;
          if (cand.work.circleName !== w.circleName) continue;
          if (cand.norm.length >= 4 && wNorm.length > cand.norm.length && wNorm.startsWith(cand.norm)) {
            if (!bestEtc || cand.norm.length > bestEtc.len) {
              bestEtc = { work: cand.work, len: cand.norm.length };
            }
          }
        }
        if (bestEtc) parent = bestEtc.work;
      }

      if (parent) {
        parentMap.set(w.workId, parent);
        const list = childrenMap.get(parent.workId) || [];
        list.push(w);
        childrenMap.set(parent.workId, list);
      }
    }

    return { dlcParentById: parentMap, dlcChildrenByParentId: childrenMap };
  }, [works]);

  const selectedDlcParent = selectedWork ? dlcParentById.get(selectedWork.workId) || null : null;
  const selectedDlcs = selectedWork ? dlcChildrenByParentId.get(selectedWork.workId) || [] : [];
  const selectedUnownedDlcs = useMemo(() => {
    if (!selectedWork || selectedDlcParent) return [];
    const raw = discoveredDlcsByParent[selectedWork.workId.toUpperCase()] || [];
    if (raw.length === 0) return [];
    const ownedSet = new Set(
      works
        .filter((w) => w.isOwned || w.status === 'installed')
        .map((w) => w.workId.toUpperCase())
    );
    return raw.filter((d) => !ownedSet.has(d.workId.toUpperCase()));
  }, [selectedWork, selectedDlcParent, discoveredDlcsByParent, works]);

  useEffect(() => {
    if (!selectedWork) {
      setVaultInfo(null);
      return;
    }
    window.dlsiteApi.getSaveVaultInfo(selectedWork.workId).then(setVaultInfo);
  }, [selectedWork?.workId, selectedWork?.status, selectedWork?.saveSourcePath, selectedWork?.saveLastSyncedAt]);

  useEffect(() => {
    if (!typeDropdownOpen) return;
    const onDocClick = (e: MouseEvent) => {
      if (typeDropdownRef.current && !typeDropdownRef.current.contains(e.target as Node)) {
        setTypeDropdownOpen(false);
      }
    };
    document.addEventListener('mousedown', onDocClick);
    return () => document.removeEventListener('mousedown', onDocClick);
  }, [typeDropdownOpen]);

  const getWorkCategory = (w: WorkRecord): LibraryCategory => {
    if (w.libraryCategory === 'dlsite' || w.libraryCategory === 'trial_cien' || w.libraryCategory === 'local') {
      return w.libraryCategory;
    }
    const id = w.workId.toUpperCase();
    if (id.startsWith('LOCAL_')) return 'local';
    if (id.startsWith('TRIAL_') || id.startsWith('CIEN_')) return 'trial_cien';
    return 'dlsite';
  };

  const getWorkFilterType = (w: WorkRecord): LibraryFilterType => {
    if (w.parentWorkId !== '__NONE__' && (dlcParentById.has(w.workId) || DLC_TITLE_RE.test(w.title || ''))) {
      return 'dlc';
    }
    return w.workType;
  };

  const workTypeCounts = useMemo(() => {
    const counts: Record<LibraryFilterType, number> = { game: 0, dlc: 0, voice: 0, video: 0, comic: 0, other: 0 };
    for (const w of works) {
      const ft = getWorkFilterType(w);
      counts[ft] = (counts[ft] || 0) + 1;
    }
    return counts;
  }, [works, dlcParentById]);

  const handleOpenLibraryWorkDetail = (w: WorkRecord) => {
    const id = w.workId.toUpperCase();
    if (/^[RVB]J\d{6,9}$/i.test(id)) {
      const targetSite: StoreSite = w.productUrl?.includes('/home/') ? 'home' : storeSite;
      const workItem: StoreWorkItem = {
        workId: id,
        title: w.title || id,
        circleName: w.circleName || '',
        siteId: targetSite,
        workType: w.workType,
        dlsiteTypeCode: w.dlsiteTypeCode || '',
        coverUrl: w.coverUrl || '',
        sampleImages: [],
        productUrl:
          w.productUrl || `https://www.dlsite.com/${targetSite}/work/=/product_id/${id}.html`,
        price: 0,
        officialPrice: 0,
        discountRate: 0,
        tags: w.tags || [],
        summary: '',
        remoteUpdatedAt: w.remoteUpdatedAt || '',
        isOwned: w.isOwned
      };
      pushNav({ tab: 'store', storeRoute: { kind: 'work', work: workItem } });
      return;
    }
    if (w.productUrl) {
      window.dlsiteApi.openExternal(w.productUrl);
    }
  };

  const handleOpenLibraryCircleDetail = async (w: WorkRecord) => {
    const circleName = (w.circleName || '').trim();
    const cachedMakerId =
      selectedWorkDetail?.workId?.toUpperCase() === w.workId.toUpperCase()
        ? selectedWorkDetail.makerId || w.detailMeta?.makerId
        : w.detailMeta?.makerId;
    if (cachedMakerId) {
      pushNav({
        tab: 'store',
        storeRoute: {
          kind: 'circle',
          makerId: cachedMakerId,
          circleName: circleName || cachedMakerId
        }
      });
      return;
    }
    const id = w.workId.toUpperCase();
    if (/^[RVB]J\d{6,9}$/i.test(id)) {
      const targetSite: StoreSite = w.productUrl?.includes('/home/') ? 'home' : storeSite;
      showToast(`正在打开社团 ${circleName || id}...`);
      const fetched = await window.dlsiteApi
        .fetchSingleStoreWork(targetSite, id)
        .catch(() => null);
      if (fetched?.makerId) {
        pushNav({
          tab: 'store',
          storeRoute: {
            kind: 'circle',
            makerId: fetched.makerId,
            circleName: fetched.circleName || circleName || fetched.makerId
          }
        });
        return;
      }
    }
    if (circleName) {
      pushNav({ tab: 'store', storeRoute: { kind: 'search', query: circleName } });
    }
  };

  const toggleWorkType = (t: LibraryFilterType) => {
    setSelectedTypes((prev) => {
      if (prev.includes(t)) {
        const next = prev.filter((x) => x !== t);
        return next.length === 0 ? prev : next;
      }
      return [...prev, t];
    });
  };

  const typeDropdownLabel = useMemo(() => {
    if (selectedTypes.length === LIBRARY_FILTER_ORDER.length || selectedTypes.length === 0) return '全部作品';
    const labels = LIBRARY_FILTER_ORDER.filter((t) => selectedTypes.includes(t)).map((t) => LIBRARY_FILTER_LABELS[t]);
    if (labels.length <= 2) return labels.join('、');
    return `${labels.slice(0, 2).join('、')} +${labels.length - 2}`;
  }, [selectedTypes]);

function getSortTitleKey(rawTitle: string): string {
  const nfkc = (rawTitle || '').normalize('NFKC').trim();
  const withoutBrackets = nfkc
    .replace(/\[[^\]]*\]|【[^】]*】|\([^)]*\)|（[^）]*）/g, ' ')
    .replace(/^[\s\-_~!！?？。、,.·・:：;；'"“”‘’「」『』《》<>【】\[\]()（）]+/, '')
    .trim();
  const base =
    withoutBrackets ||
    nfkc
      .replace(/^[\s\-_~!！?？。、,.·・:：;；'"“”‘’「」『』《》<>【】\[\]()（）]+/, '')
      .trim();
  return base;
}

function katakanaToHiragana(str: string): string {
  return str.replace(/[\u30A1-\u30F6]/g, (ch) => String.fromCharCode(ch.charCodeAt(0) - 0x60));
}

function getTitleScriptRank(key: string): number {
  if (!key) return 4;
  const ch = key[0];
  if (/^[a-zA-Z]/.test(ch)) return 0; // a-z
  if (/^[\u3040-\u309F\u30A0-\u30FF]/.test(ch)) return 1; // 日语平假名 / 片假名
  if (/^[\u4E00-\u9FFF\u3400-\u4DBF]/.test(ch)) return 2; // 汉语 / 汉字
  return 3; // 数字及其他符号
}

function parseWorkTimeMs(raw?: string): number {
  if (!raw) return 0;
  const trimmed = raw.trim();
  if (!trimmed) return 0;
  const normalized = /^\d{4}-\d{2}-\d{2}\s+\d{2}:\d{2}/.test(trimmed)
    ? `${trimmed.replace(/\s+/, 'T')}+09:00`
    : trimmed;
  const ms = Date.parse(normalized);
  return Number.isFinite(ms) ? ms : 0;
}

/**
 * Steam-style unified activity timestamp:
 * - Active downloads/extractions always pin right to the top immediately.
 * - Otherwise takes the latest of lastPlayedAt, installedAt, and purchasedAt
 *   (local library scans preserve real folder mtimes so old local folders never pollute Recent).
 */
function getWorkActivityTimestamp(w: WorkRecord): number {
  if (w.status === 'downloading' || w.status === 'extracting') {
    return Date.now() + 86_400_000;
  }
  const best = Math.max(
    parseWorkTimeMs(w.lastPlayedAt),
    parseWorkTimeMs(w.installedAt),
    parseWorkTimeMs(w.purchasedAt)
  );
  if (best > 0) return best;
  return parseWorkTimeMs(w.createdAt);
}

function compareWorksByCollectionSort(a: WorkRecord, b: WorkRecord, mode: CollectionSortMode): number {
  if (mode === 'alpha') return compareWorksByInitial(a, b);
  if (mode === 'playtime') {
    const diff = (b.playTimeSec || 0) - (a.playTimeSec || 0);
    return diff !== 0 ? diff : compareWorksByInitial(a, b);
  }
  if (mode === 'last_played') {
    const diff = parseWorkTimeMs(b.lastPlayedAt) - parseWorkTimeMs(a.lastPlayedAt);
    return diff !== 0 ? diff : compareWorksByInitial(a, b);
  }
  if (mode === 'release') {
    const ta = parseWorkTimeMs(a.detailMeta?.releaseDate || a.remoteUpdatedAt);
    const tb = parseWorkTimeMs(b.detailMeta?.releaseDate || b.remoteUpdatedAt);
    return tb !== ta ? tb - ta : compareWorksByInitial(a, b);
  }
  if (mode === 'added') {
    const ta = parseWorkTimeMs(a.purchasedAt || a.createdAt);
    const tb = parseWorkTimeMs(b.purchasedAt || b.createdAt);
    return tb !== ta ? tb - ta : compareWorksByInitial(a, b);
  }
  if (mode === 'size') {
    const diff = parseFileSizeToBytes(b.fileSize) - parseFileSizeToBytes(a.fileSize);
    return diff !== 0 ? diff : compareWorksByInitial(a, b);
  }
  if (mode === 'rating') {
    const ra = a.detailMeta?.rateAverage || 0;
    const rb = b.detailMeta?.rateAverage || 0;
    return rb !== ra ? rb - ra : compareWorksByInitial(a, b);
  }
  return compareWorksByInitial(a, b);
}

function formatCollectionCardSortMeta(w: WorkRecord, mode: CollectionSortMode): string {
  if (mode === 'playtime') return formatPlayTime(w.playTimeSec);
  if (mode === 'last_played') return formatLastPlayedLabel(w.lastPlayedAt);
  if (mode === 'release') {
    const d = w.detailMeta?.releaseDate || (w.remoteUpdatedAt ? w.remoteUpdatedAt.slice(0, 10) : '');
    return d || '未知日期';
  }
  if (mode === 'added') {
    const d = w.purchasedAt || w.createdAt || '';
    return d ? d.slice(0, 10) : '未知日期';
  }
  if (mode === 'size') return w.fileSize || '未知大小';
  if (mode === 'rating') {
    return w.detailMeta?.rateAverage ? `★ ${w.detailMeta.rateAverage.toFixed(2)}` : '暂无评分';
  }
  return w.workId;
}

function compareWorksByActivity(a: WorkRecord, b: WorkRecord): number {
  const ta = getWorkActivityTimestamp(a);
  const tb = getWorkActivityTimestamp(b);
  if (ta !== tb) return tb - ta;
  return compareWorksByInitial(a, b);
}

function compareWorksByInitial(a: WorkRecord, b: WorkRecord): number {
  const ka = getSortTitleKey(a.title || a.workId);
  const kb = getSortTitleKey(b.title || b.workId);
  const ra = getTitleScriptRank(ka);
  const rb = getTitleScriptRank(kb);
  if (ra !== rb) return ra - rb;
  if (ra === 0) {
    return ka.localeCompare(kb, 'en', { sensitivity: 'base', numeric: true });
  }
  if (ra === 1) {
    return katakanaToHiragana(ka).localeCompare(katakanaToHiragana(kb), 'ja', {
      sensitivity: 'base',
      numeric: true
    });
  }
  if (ra === 2) {
    return ka.localeCompare(kb, 'zh-CN', { sensitivity: 'base', numeric: true });
  }
  return ka.localeCompare(kb, 'zh-CN', { sensitivity: 'base', numeric: true });
}

  const filteredWorks = useMemo(() => {
    const typeSet = new Set(selectedTypes);
    const list = works.filter((w) => {
      if (
        typeSet.size > 0 &&
        typeSet.size < LIBRARY_FILTER_ORDER.length &&
        !typeSet.has(getWorkFilterType(w))
      ) {
        return false;
      }
      if (onlyInstalled && w.status !== 'installed') return false;
      if (libSelectedGenres.length > 0) {
        const detailed = w.detailMeta?.detailedTags || [];
        const rawTags = w.tags || [];
        const matchAllTags = libSelectedGenres.every((sel) => {
          const selNameLower = sel.name.toLowerCase();
          if (
            detailed.some(
              (t) =>
                (sel.id && t.id && t.id === sel.id) ||
                (t.name && t.name.toLowerCase() === selNameLower)
            )
          ) {
            return true;
          }
          return rawTags.some((t) => t.toLowerCase() === selNameLower);
        });
        if (!matchAllTags) return false;
      }
      if (searchQuery.trim() && !matchesWorkSearchQuery(w, searchQuery)) {
        return false;
      }
      return true;
    });
    if (sortByRecent) {
      return [...list].sort(compareWorksByActivity);
    }
    return [...list].sort((a, b) => {
      const aBusy = a.status === 'downloading' || a.status === 'extracting' ? 1 : 0;
      const bBusy = b.status === 'downloading' || b.status === 'extracting' ? 1 : 0;
      if (aBusy !== bBusy) return bBusy - aBusy;
      return compareWorksByInitial(a, b);
    });
  }, [works, selectedTypes, onlyInstalled, searchQuery, libSelectedGenres, sortByRecent, dlcParentById]);

  useEffect(() => {
    try {
      window.localStorage.setItem('dlbox_lib_sort_recent_v1', String(sortByRecent));
    } catch {
      // Ignore storage errors
    }
  }, [sortByRecent]);

  useEffect(() => {
    try {
      window.localStorage.setItem('dlbox_collection_sort_v1', collectionSortMode);
    } catch {
      // Ignore storage errors
    }
  }, [collectionSortMode]);

  useEffect(() => {
    if (!collectionSortOpen) return;
    const onDocClick = (e: MouseEvent) => {
      if (collectionSortRef.current && !collectionSortRef.current.contains(e.target as Node)) {
        setCollectionSortOpen(false);
      }
    };
    document.addEventListener('mousedown', onDocClick);
    return () => document.removeEventListener('mousedown', onDocClick);
  }, [collectionSortOpen]);

  const recentTimeGroups = useMemo(() => {
    if (!sortByRecent) return [] as Array<{ key: string; label: string; items: WorkRecord[]; installedCount: number }>;
    const now = Date.now();
    const recentCutoff = now - 30 * 24 * 60 * 60 * 1000;
    const monthCutoff = now - 365 * 24 * 60 * 60 * 1000;

    const buckets = new Map<string, { key: string; label: string; items: WorkRecord[]; installedCount: number }>();
    const pushBucket = (key: string, label: string, w: WorkRecord) => {
      let b = buckets.get(key);
      if (!b) {
        b = { key, label, items: [], installedCount: 0 };
        buckets.set(key, b);
      }
      b.items.push(w);
      if (w.status === 'installed') b.installedCount += 1;
    };

    for (const w of filteredWorks) {
      const ts = getWorkActivityTimestamp(w);
      if (!ts) {
        pushBucket('older', '更早', w);
        continue;
      }
      if (ts >= recentCutoff) {
        pushBucket('recent', '最近', w);
        continue;
      }
      const d = new Date(ts);
      const y = d.getFullYear();
      const m = d.getMonth() + 1;
      if (ts >= monthCutoff) {
        pushBucket(`m-${y}-${String(m).padStart(2, '0')}`, `${y}年${m}月`, w);
      } else {
        pushBucket(`y-${y}`, `${y}年`, w);
      }
    }
    return [...buckets.values()];
  }, [filteredWorks, sortByRecent]);

  const libGenreWorkCounts = useMemo(() => {
    const byId = new Map<string, number>();
    const byName = new Map<string, number>();
    for (const w of works) {
      const seenIds = new Set<string>();
      const seenNames = new Set<string>();
      for (const t of w.detailMeta?.detailedTags || []) {
        if (t.id && !seenIds.has(t.id)) {
          seenIds.add(t.id);
          byId.set(t.id, (byId.get(t.id) || 0) + 1);
        }
        const n = (t.name || '').trim().toLowerCase();
        if (n && !seenNames.has(n)) {
          seenNames.add(n);
          byName.set(n, (byName.get(n) || 0) + 1);
        }
      }
      for (const rawName of w.tags || []) {
        const n = rawName.trim().toLowerCase();
        if (n && !seenNames.has(n)) {
          seenNames.add(n);
          byName.set(n, (byName.get(n) || 0) + 1);
        }
      }
    }
    return { byId, byName };
  }, [works]);

  const filteredLibGenreGroups = useMemo(() => {
    const q = libGenreSearch.trim().toLowerCase();
    if (!q) return libGenreGroups;
    return libGenreGroups
      .map((grp) => ({
        ...grp,
        items: grp.items.filter(
          (it) => matchesTextWithPinyin(it.name, q) || it.id.toLowerCase().includes(q)
        )
      }))
      .filter((grp) => grp.items.length > 0);
  }, [libGenreGroups, libGenreSearch]);

  useEffect(() => {
    if (!libGenreModalOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setLibGenreModalOpen(false);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [libGenreModalOpen]);

  useEffect(() => {
    libGenreLoadedKeyRef.current = '';
    setLibGenreGroups([]);
  }, [effectiveR18, effectiveLocale]);

  useEffect(() => {
    if (!libGenreModalOpen && activeTab !== 'library') return;
    const genreSite: StoreSite = effectiveR18 ? 'maniax' : 'home';
    const cacheKey = `${genreSite}:${effectiveLocale}`;
    if (libGenreLoadedKeyRef.current === cacheKey) return;
    let cancelled = false;
    setLibGenreLoading(true);
    window.dlsiteApi
      .fetchGenreList(genreSite)
      .then((groups) => {
        if (cancelled) return;
        if (Array.isArray(groups) && groups.length > 0) {
          libGenreLoadedKeyRef.current = cacheKey;
          setLibGenreGroups(groups);
        }
      })
      .catch(() => {})
      .finally(() => {
        if (!cancelled) setLibGenreLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [libGenreModalOpen, activeTab, effectiveR18, effectiveLocale]);

  const openLibGenreModal = () => {
    setLibGenreDraft(libSelectedGenres.map((g) => g.id));
    setLibGenreSearch('');
    setLibGenreModalOpen(true);
  };

  const toggleLibGenreDraft = (id: string) => {
    setLibGenreDraft((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]
    );
  };

  const applyLibGenreDraft = () => {
    const nameById = new Map<string, string>();
    for (const grp of libGenreGroups) {
      for (const it of grp.items) {
        nameById.set(it.id, it.name);
      }
    }
    for (const prev of libSelectedGenres) {
      if (!nameById.has(prev.id)) nameById.set(prev.id, prev.name);
    }
    setLibSelectedGenres(
      libGenreDraft.map((id) => ({ id, name: nameById.get(id) || id }))
    );
    setLibGenreModalOpen(false);
  };

  const groupedFilteredWorks = useMemo(() => {
    const groups: Record<LibraryCategory, WorkRecord[]> = {
      dlsite: [],
      trial_cien: [],
      local: []
    };
    for (const w of filteredWorks) {
      groups[getWorkCategory(w)].push(w);
    }
    return groups;
  }, [filteredWorks]);

  useEffect(() => {
    if (!ctxMenu) return;
    const close = () => setCtxMenu(null);
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setCtxMenu(null);
    };
    window.addEventListener('click', close);
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('click', close);
      window.removeEventListener('keydown', onKey);
    };
  }, [ctxMenu]);

  const persistCollections = async (next: LibraryCollection[]) => {
    setCollections(next);
    try {
      await window.dlsiteApi.saveCollections(next);
    } catch {
      // Ignore persist errors
    }
  };

  const clearOverviewHoverTimer = useCallback(() => {
    if (overviewHoverTimerRef.current !== null) {
      window.clearTimeout(overviewHoverTimerRef.current);
      overviewHoverTimerRef.current = null;
    }
  }, []);

  const clearDragState = useCallback(() => {
    clearOverviewHoverTimer();
    setDragWork(null);
    setDropZone(null);
  }, [clearOverviewHoverTimer]);

  useEffect(() => {
    if (!dragWork) return;
    const onGlobalDragEnd = () => clearDragState();
    window.addEventListener('dragend', onGlobalDragEnd);
    return () => window.removeEventListener('dragend', onGlobalDragEnd);
  }, [dragWork, clearDragState]);

  const addWorkToCollection = async (collectionId: string, workId: string, silent = false) => {
    const upper = workId.toUpperCase();
    const targetCol = collections.find((c) => c.id === collectionId);
    if (!targetCol) return false;
    if (targetCol.workIds.some((id) => id.toUpperCase() === upper)) {
      if (!silent) showToast(`该作品已在「${targetCol.name}」中`);
      return true;
    }
    const prevCols = collections;
    const next = collections.map((c) =>
      c.id !== collectionId ? c : { ...c, workIds: [...c.workIds, upper] }
    );
    await persistCollections(next);
    if (targetCol.source === 'dlsite_play' && targetCol.remoteId) {
      const res = await window.dlsiteApi.updatePlayMylistWork(targetCol.remoteId, upper, 'add');
      if (!res.ok) {
        await persistCollections(prevCols);
        showToast(res.message || '同步添加到 DLsite Play 失败');
        return false;
      }
    }
    if (!silent) showToast(`已加入「${targetCol.name}」`);
    return true;
  };

  const removeWorkFromCollection = async (collectionId: string, workId: string, silent = false) => {
    const upper = workId.toUpperCase();
    const targetCol = collections.find((c) => c.id === collectionId);
    if (!targetCol) return false;
    if (!targetCol.workIds.some((id) => id.toUpperCase() === upper)) return true;
    const prevCols = collections;
    const next = collections.map((c) =>
      c.id !== collectionId
        ? c
        : { ...c, workIds: c.workIds.filter((id) => id.toUpperCase() !== upper) }
    );
    await persistCollections(next);
    if (targetCol.source === 'dlsite_play' && targetCol.remoteId) {
      const res = await window.dlsiteApi.updatePlayMylistWork(targetCol.remoteId, upper, 'remove');
      if (!res.ok) {
        await persistCollections(prevCols);
        showToast(res.message || '从 DLsite Play 移出失败');
        return false;
      }
    }
    if (!silent) showToast(`已从「${targetCol.name}」移除`);
    return true;
  };

  const moveWorkBetweenCollections = async (
    sourceColId: string,
    targetColId: string,
    workId: string
  ) => {
    if (sourceColId === targetColId) return;
    const upper = workId.toUpperCase();
    const srcCol = collections.find((c) => c.id === sourceColId);
    const dstCol = collections.find((c) => c.id === targetColId);
    if (!srcCol || !dstCol) return;

    const prevCols = collections;
    const next = collections.map((c) => {
      if (c.id === sourceColId) {
        return { ...c, workIds: c.workIds.filter((id) => id.toUpperCase() !== upper) };
      }
      if (c.id === targetColId) {
        const has = c.workIds.some((id) => id.toUpperCase() === upper);
        return has ? c : { ...c, workIds: [...c.workIds, upper] };
      }
      return c;
    });
    await persistCollections(next);

    if (dstCol.source === 'dlsite_play' && dstCol.remoteId) {
      const alreadyInDst = dstCol.workIds.some((id) => id.toUpperCase() === upper);
      if (!alreadyInDst) {
        const r = await window.dlsiteApi.updatePlayMylistWork(dstCol.remoteId, upper, 'add');
        if (!r.ok) {
          await persistCollections(prevCols);
          showToast(r.message || '同步到目标 Play 列表失败');
          return;
        }
      }
    }
    if (srcCol.source === 'dlsite_play' && srcCol.remoteId) {
      const r = await window.dlsiteApi.updatePlayMylistWork(srcCol.remoteId, upper, 'remove');
      if (!r.ok) {
        await persistCollections(prevCols);
        showToast(r.message || '从原 Play 列表移除失败');
        return;
      }
    }
    showToast(`已从「${srcCol.name}」移动至「${dstCol.name}」`);
  };

  const handleDropWorkIntoCollection = (targetColId: string) => {
    if (!dragWork) return;
    const { workId, sourceCollectionId } = dragWork;
    clearDragState();
    if (sourceCollectionId && sourceCollectionId !== targetColId) {
      void moveWorkBetweenCollections(sourceCollectionId, targetColId, workId);
    } else if (!sourceCollectionId) {
      void addWorkToCollection(targetColId, workId);
    }
  };

  const handleCommitRenameCollection = async (colId: string) => {
    const col = collections.find((c) => c.id === colId);
    const trimmed = renamingCollectionText.trim();
    setRenamingCollectionId(null);
    if (!col || !trimmed || trimmed === col.name) return;
    const prevCols = collections;
    const next = collections.map((c) => (c.id === colId ? { ...c, name: trimmed } : c));
    await persistCollections(next);
    if (col.source === 'dlsite_play' && col.remoteId) {
      const r = await window.dlsiteApi.renamePlayMylist(col.remoteId, trimmed);
      if (!r.ok) {
        await persistCollections(prevCols);
        showToast(r.message || '重命名 Play 列表失败');
        return;
      }
    }
    showToast(`已重命名为「${trimmed}」`);
  };

  const startWorkDrag = (
    e: React.DragEvent,
    work: WorkRecord,
    sourceCollectionId: string | null
  ) => {
    e.stopPropagation();
    e.dataTransfer.effectAllowed = 'copyMove';
    try {
      e.dataTransfer.setData('text/plain', work.workId);
    } catch {
      // ignore
    }
    setDragWork({
      workId: work.workId,
      title: work.title,
      coverUrl: work.coverUrl || '',
      sourceCollectionId
    });
  };

  const toggleWorkInCollection = (collectionId: string, workId: string) => {
    const upper = workId.toUpperCase();
    const targetCol = collections.find((c) => c.id === collectionId);
    if (!targetCol) return;
    const exists = targetCol.workIds.some((id) => id.toUpperCase() === upper);
    if (exists) {
      void removeWorkFromCollection(collectionId, upper);
    } else {
      void addWorkToCollection(collectionId, upper);
    }
  };

  const handleCreateCollection = () => {
    const name = newCollectionName.trim();
    if (!name) {
      showToast('请输入分类收藏夹名称');
      return;
    }
    const attach = newCollectionModal.attachWorkId?.toUpperCase();
    const created: LibraryCollection = {
      id: `col_${Date.now().toString(36)}`,
      name,
      workIds: attach ? [attach] : [],
      createdAt: new Date().toISOString()
    };
    const next = [...collections, created];
    void persistCollections(next);
    setLibraryViewMode('collections');
    setOverviewSelected({ kind: 'collection', id: created.id });
    setNewCollectionName('');
    setNewCollectionModal({ open: false });
    showToast(attach ? `已创建收藏夹「${name}」并加入该作品` : `已创建分类收藏夹「${name}」`);
  };

  const handleDeleteCollection = (collectionId: string) => {
    const col = collections.find((c) => c.id === collectionId);
    const next = collections.filter((c) => c.id !== collectionId);
    void persistCollections(next);
    if (overviewSelected?.kind === 'collection' && overviewSelected.id === collectionId) {
      setOverviewSelected(null);
    }
    if (col) showToast(`已删除分类收藏夹「${col.name}」`);
  };

  const handleAddWorkToPlaylistFromCtx = async (pl: PlaySyncedPlaylist, work: WorkRecord) => {
    setCtxMenu(null);
    setCtxPlaylistSubOpen(false);
    try {
      const res = await window.dlsiteApi.fetchPlayWorkContent(work.workId);
      if (res.ok) {
        const audios: string[] = [];
        const walk = (nodes: typeof res.tree) => {
          for (const n of nodes) {
            if (n.type === 'file' && n.mediaKind === 'audio') {
              audios.push(n.path);
            } else if (n.type === 'folder' && n.children) {
              walk(n.children);
            }
          }
        };
        walk(res.tree);
        if (audios.length === 1) {
          const added = await window.dlsiteApi.addTrackToPlayPlaylist(
            pl.remoteId,
            work.workId,
            audios[0]
          );
          if (added.ok) {
            setPlayPlaylists(added.playlists);
            showToast(`已添加到「${pl.title}」`);
          } else {
            showToast(added.message || '添加失败');
          }
          return;
        }
      }
    } catch {
      // Fallback to picker modal
    }
    setPlaylistExternalPick({ playlistId: pl.id, work });
  };

  const handleCreatePlaylistAndAddWork = async (work: WorkRecord) => {
    setCtxMenu(null);
    setCtxPlaylistSubOpen(false);
    const usedNames = new Set(playPlaylists.map((p) => p.title.trim()));
    let autoTitle = `播放列表 ${playPlaylists.length + 1}`;
    for (let n = 1; n <= 9999; n++) {
      const cand = `播放列表 ${n}`;
      if (!usedNames.has(cand)) {
        autoTitle = cand;
        break;
      }
    }
    const res = await window.dlsiteApi.createPlayPlaylist(autoTitle);
    if (!res.ok) {
      showToast(res.message || '创建播放列表失败');
      return;
    }
    setPlayPlaylists(res.playlists);
    const created = res.playlists.find((p) => p.id === res.playlistId) || res.playlists[res.playlists.length - 1];
    if (created) {
      await handleAddWorkToPlaylistFromCtx(created, work);
    }
  };

  const openWorkContextMenu = (e: React.MouseEvent, work: WorkRecord) => {
    e.preventDefault();
    e.stopPropagation();
    const menuW = 236;
    const colListH = Math.min(collections.length * 32, 160);
    const menuH = Math.min(window.innerHeight - 24, 340 + colListH);
    const x = Math.min(e.clientX, Math.max(8, window.innerWidth - menuW - 12));
    const y = Math.max(8, Math.min(e.clientY, window.innerHeight - menuH - 12));
    setCtxPlaylistSubOpen(false);
    setCtxMenu({ x, y, work });
  };

  const handleConfirmRemoveFromLibrary = async () => {
    if (!removeModalTarget) return;
    const target = removeModalTarget;
    setRemoveModalTarget(null);
    await window.dlsiteApi.removeWorkFromLibrary(target.workId, removeDeleteFiles, false);
    const upper = target.workId.toUpperCase();
    const cleanedCols = collections.map((c) => ({
      ...c,
      workIds: c.workIds.filter((id) => id !== upper)
    }));
    void persistCollections(cleanedCols);
    if (selectedWorkId === target.workId) {
      setSelectedWorkId('');
      setLibraryViewMode('home');
    }
    await refreshLibrary();
    showToast(removeDeleteFiles ? `已从库中移除并删除本地文件：${target.title}` : `已从库中移除：${target.title}`);
  };

  const openImportModal = (category: 'trial_cien' | 'local') => {
    setImportModalCategory(category);
    setImportFolder('');
    setImportTitle('');
    setImportWorkType('auto');
    setImportRjId('');
    setImportCoverPath('');
    setImportMatch(null);
    setImportLinkToMatched(true);
  };

  const handleConfirmImportLocal = async () => {
    if (!importModalCategory || !importFolder.trim()) {
      showToast('请先选择作品所在文件夹');
      return;
    }
    setImportingLocal(true);
    try {
      const shouldLink = Boolean(importMatch && importLinkToMatched);
      const added = await window.dlsiteApi.importLocalWork({
        category: importModalCategory,
        folderPath: importFolder.trim(),
        title: importTitle.trim() || undefined,
        workType: importWorkType,
        rjId: importRjId.trim() || undefined,
        coverPath: importCoverPath.trim() || undefined,
        linkWorkId: shouldLink ? importMatch?.workId : undefined
      });
      await refreshLibrary();
      setSelectedWorkId(added.workId);
      setLibraryViewMode('detail');
      setImportModalCategory(null);
      showToast(shouldLink ? `已关联到库中作品：${added.title}` : `已导入：${added.title}`);
    } catch (err) {
      showToast(err instanceof Error ? err.message : String(err));
    } finally {
      setImportingLocal(false);
    }
  };

  const refreshUpgrades = async () => {
    setLoadingUpgrades(true);
    try {
      const list = await window.dlsiteApi.fetchUpgradeNotifications();
      setUpgrades(list);
    } finally {
      setLoadingUpgrades(false);
    }
  };

  const refreshOwnedCoupons = async (forceRefresh = false) => {
    setLoadingCoupons(true);
    try {
      const list = await window.dlsiteApi.fetchOwnedCoupons(forceRefresh);
      setOwnedCoupons(list);
    } finally {
      setLoadingCoupons(false);
    }
  };

  const openCouponsPage = () => {
    if (!loginStatus.loggedIn) {
      void window.dlsiteApi.logout();
      return;
    }
    setBellOpen(false);
    pushNav({ tab: 'mypage', subView: 'coupons' });
    void refreshOwnedCoupons(false);
  };

  const openCouponTargetUrl = async (url: string) => {
    const clean = (url || '').trim();
    if (!clean) return;
    const workMatch = clean.match(/\/work\/=\/product_id\/([RVB]J\d{6,9})/i);
    if (workMatch?.[1]) {
      const workId = workMatch[1].toUpperCase();
      const targetSite: StoreSite = /\/home\//i.test(clean) ? 'home' : storeSiteRef.current;
      showToast(`正在打开作品 ${workId}...`);
      const fetched = await window.dlsiteApi
        .fetchSingleStoreWork(targetSite, workId)
        .catch(() => null);
      if (fetched) {
        navigateStore({ kind: 'work', work: fetched });
        return;
      }
    }
    const circleMatch = clean.match(/\/circle\/profile\/=\/maker_id\/(RG\d{4,10})/i);
    if (circleMatch?.[1]) {
      navigateStore({
        kind: 'circle',
        makerId: circleMatch[1].toUpperCase(),
        circleName: circleMatch[1].toUpperCase()
      });
      return;
    }
    if (/dlsite\.com\/[^/]+\/campaign\//i.test(clean)) {
      navigateStore({ kind: 'campaign', campaignUrl: clean });
      return;
    }
    openAccountWebUrl(clean);
  };

  const handleScanUnownedDlcs = async (silentStart = false) => {
    if (scanningUnownedDlcs) return;
    setScanningUnownedDlcs(true);
    if (!silentStart) {
      if (syncProgressTimerRef.current) {
        clearTimeout(syncProgressTimerRef.current);
        syncProgressTimerRef.current = null;
      }
      setSyncProgress({ phase: 'dlc_scan', percent: 5, message: '正在按社团检索未拥有的 DLC...' });
      showToast('正在按社团检索未拥有的 DLC...');
    }
    try {
      const dlcRes = await window.dlsiteApi.scanUnownedDlcs();
      await refreshLibrary();
      setDiscoveredDlcsByParent(dlcRes.itemsByParent || {});
      if (!silentStart) {
        setSyncProgress({ phase: 'done', percent: 100, message: dlcRes.message });
        syncProgressTimerRef.current = setTimeout(() => {
          setSyncProgress(null);
          syncProgressTimerRef.current = null;
        }, 2200);
        showToast(dlcRes.message);
      }
      return dlcRes;
    } catch (err) {
      if (!silentStart) {
        const msg = err instanceof Error ? err.message : '检索未拥有 DLC 失败';
        setSyncProgress({ phase: 'error', percent: 100, message: msg });
        syncProgressTimerRef.current = setTimeout(() => {
          setSyncProgress(null);
          syncProgressTimerRef.current = null;
        }, 2500);
        showToast(msg);
      }
      return null;
    } finally {
      setScanningUnownedDlcs(false);
    }
  };

  const handleOpenUnownedDlcInStore = (dlc: UnownedDlcRecord) => {
    const workItem: StoreWorkItem = {
      workId: dlc.workId.toUpperCase(),
      title: dlc.title || dlc.workId,
      circleName: dlc.circleName || '',
      siteId: dlc.siteId || storeSite,
      workType: 'game',
      dlsiteTypeCode: '',
      coverUrl: dlc.coverUrl || '',
      sampleImages: [],
      productUrl:
        dlc.productUrl ||
        `https://www.dlsite.com/${dlc.siteId || storeSite}/work/=/product_id/${dlc.workId.toUpperCase()}.html`,
      price: dlc.price || 0,
      officialPrice: dlc.officialPrice || dlc.price || 0,
      priceCny: dlc.priceCny,
      officialPriceCny: dlc.officialPriceCny,
      discountRate: dlc.discountRate || 0,
      tags: [],
      summary: '',
      remoteUpdatedAt: '',
      isOwned: false
    };
    pushNav({ tab: 'store', storeRoute: { kind: 'work', work: workItem } });
  };

  const handleSyncOwned = async () => {
    setBusy(true);
    unifiedSyncFlowRef.current = false;
    if (syncProgressTimerRef.current) {
      clearTimeout(syncProgressTimerRef.current);
      syncProgressTimerRef.current = null;
    }
    setSyncProgress({ phase: 'auth', percent: 2, message: '正在准备同步作品库...' });
    try {
      const res = await window.dlsiteApi.syncOwnedLibrary();
      await refreshLibrary();
      setSyncProgress({ phase: 'done', percent: 100, message: res.message });
      showToast(res.message);
      syncProgressTimerRef.current = setTimeout(() => {
        setSyncProgress(null);
        syncProgressTimerRef.current = null;
      }, 2400);
    } catch (err) {
      setSyncProgress({
        phase: 'error',
        percent: 100,
        message: err instanceof Error ? err.message : '同步失败'
      });
      syncProgressTimerRef.current = setTimeout(() => {
        setSyncProgress(null);
        syncProgressTimerRef.current = null;
      }, 2500);
    } finally {
      setBusy(false);
    }
  };

  const handleAddById = async (idToUse?: string) => {
    const raw = (idToUse ?? addIdInput).trim();
    if (!raw) return;
    setBusy(true);
    try {
      const added = await window.dlsiteApi.addWorkById(raw);
      await refreshLibrary();
      setSelectedWorkId(added.workId);
      setAddIdInput('');
      showToast(`已加入库：${added.title}`);
    } catch (err) {
      showToast(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  };

  useEffect(() => {
    setGameManageOpen(false);
    setLightboxShotIdx(null);
    if (!selectedWork) {
      setSelectedWorkDetail(null);
      setGameRecentUpdates([]);
      setGameScreenshots([]);
      return;
    }
    let cancelled = false;
    const wid = selectedWork.workId;

    // 1) Load local / vault game screenshots (games only)
    if (!isMediaBrowserWork(selectedWork)) {
      window.dlsiteApi
        .listGameScreenshots(wid)
        .then((res) => {
          if (!cancelled && res.ok) setGameScreenshots(res.items || []);
        })
        .catch(() => {
          if (!cancelled) setGameScreenshots([]);
        });
    } else {
      setGameScreenshots([]);
    }

    // 2) Render immediately from SQLite persisted detailMeta; fetch full store detail once in background only if not yet cached
    if (/^[RVB]J\d{6,9}$/i.test(wid)) {
      const cachedDetail = workDetailCacheRef.current.get(wid);
      const persisted = selectedWork.detailMeta;
      if (cachedDetail) {
        setSelectedWorkDetail(cachedDetail);
        setGameRecentUpdates(
          !isMediaBrowserWork(selectedWork) && Array.isArray(cachedDetail.updates)
            ? cachedDetail.updates.slice(0, 3)
            : []
        );
      } else {
        setSelectedWorkDetail(null);
        const persistedUpdates = persisted?.updates || gameUpdatesCacheRef.current.get(wid) || [];
        setGameRecentUpdates(!isMediaBrowserWork(selectedWork) ? persistedUpdates.slice(0, 3) : []);

        const needsAgeRefresh =
          persisted?.ageRating === 'r18' && (persisted?.ageSchemaVer || 0) < 2;
        if (!persisted?.fetchedAt || needsAgeRefresh) {
          const targetSite: StoreSite = selectedWork.productUrl?.includes('/home/')
            ? 'home'
            : effectiveR18
              ? 'maniax'
              : 'home';
          window.dlsiteApi
            .fetchStoreWorkDetail(targetSite, wid)
            .then((detail) => {
              if (!detail) return;
              workDetailCacheRef.current.set(wid, detail);
              const recent = Array.isArray(detail.updates) ? detail.updates.slice(0, 3) : [];
              gameUpdatesCacheRef.current.set(wid, recent);
              if (!cancelled) {
                setSelectedWorkDetail(detail);
                setGameRecentUpdates(!isMediaBrowserWork(selectedWork) ? recent : []);
              }
            })
            .catch(() => {});
        }
      }
    } else {
      setSelectedWorkDetail(null);
      setGameRecentUpdates([]);
    }

    return () => {
      cancelled = true;
    };
  }, [selectedWork?.workId, selectedWork?.installDir, effectiveR18]);

  useEffect(() => {
    if (!gameManageOpen) return;
    const onDocClick = (e: MouseEvent) => {
      if (gameManageRef.current && !gameManageRef.current.contains(e.target as Node)) {
        setGameManageOpen(false);
      }
    };
    window.addEventListener('mousedown', onDocClick);
    return () => window.removeEventListener('mousedown', onDocClick);
  }, [gameManageOpen]);

  useEffect(() => {
    if (lightboxShotIdx === null) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setLightboxShotIdx(null);
      } else if (e.key === 'ArrowLeft') {
        setLightboxShotIdx((prev) =>
          prev === null || gameScreenshots.length === 0
            ? null
            : (prev - 1 + gameScreenshots.length) % gameScreenshots.length
        );
      } else if (e.key === 'ArrowRight') {
        setLightboxShotIdx((prev) =>
          prev === null || gameScreenshots.length === 0
            ? null
            : (prev + 1) % gameScreenshots.length
        );
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [lightboxShotIdx, gameScreenshots.length]);

  const refreshSoftDenchiStatus = useCallback(async () => {
    try {
      const st = await window.dlsiteApi.getSoftDenchiStatus();
      setSoftDenchiStatus(st);
      return st;
    } catch {
      return null;
    }
  }, []);

  useEffect(() => {
    void refreshSoftDenchiStatus();
  }, [refreshSoftDenchiStatus]);

  useEffect(() => {
    if (activeTab === 'settings') {
      void refreshSoftDenchiStatus();
    }
  }, [activeTab, refreshSoftDenchiStatus]);

  useEffect(() => {
    setShowSerialPlain(false);
    setEditingSerialKey(false);
    setSerialKeyDraft('');
  }, [selectedWorkId, gameManageOpen]);

  useEffect(() => {
    setUnityDemosaicModalOpen(false);
    const work = works.find((w) => w.workId === selectedWorkId);
    if (!work || work.status !== 'installed' || work.workType !== 'game') {
      setUnityDemosaicStatus(null);
      return;
    }
    let cancelled = false;
    window.dlsiteApi
      .inspectUnityDemosaic(work.workId)
      .then((st) => {
        if (!cancelled) setUnityDemosaicStatus(st);
      })
      .catch(() => {
        if (!cancelled) setUnityDemosaicStatus(null);
      });
    return () => {
      cancelled = true;
    };
  }, [selectedWorkId, works]);

  const executeLaunch = async (
    work: WorkRecord,
    opts?: { forceLocaleEmulator?: boolean; skipSoftDenchiCheck?: boolean }
  ) => {
    const res = await window.dlsiteApi.launchWork(work.workId, opts);
    if (res.needsSoftDenchi) {
      void refreshSoftDenchiStatus();
      setSoftDenchiPromptTarget({
        work,
        forceLocaleEmulator: opts?.forceLocaleEmulator
      });
      return;
    }
    showToast(res.message);
  };

  const handleInstallSoftDenchi = async (launchAfter?: {
    work: WorkRecord;
    forceLocaleEmulator?: boolean;
  }) => {
    if (installingSoftDenchi) return;
    setInstallingSoftDenchi(true);
    try {
      const res = await window.dlsiteApi.installSoftDenchiRuntime();
      setSoftDenchiStatus(res.status);
      showToast(res.message);
      if (res.ok && launchAfter) {
        setSoftDenchiPromptTarget(null);
        await executeLaunch(launchAfter.work, {
          forceLocaleEmulator: launchAfter.forceLocaleEmulator,
          skipSoftDenchiCheck: true
        });
      }
    } catch (err) {
      showToast(err instanceof Error ? err.message : '安装ソフト電池运行库失败');
    } finally {
      setInstallingSoftDenchi(false);
    }
  };

  const handleLaunch = async (work: WorkRecord, forceLocaleEmulator?: boolean) => {
    await executeLaunch(
      work,
      typeof forceLocaleEmulator === 'boolean' ? { forceLocaleEmulator } : undefined
    );
  };

  const handleStopWork = async (work: WorkRecord) => {
    const id = work.workId.toUpperCase();
    if (stoppingWorkId === id) return;
    setStoppingWorkId(id);
    try {
      const res = await window.dlsiteApi.stopWork(work.workId);
      showToast(res.message);
    } catch (err) {
      showToast(err instanceof Error ? err.message : '停止游戏失败');
    } finally {
      setStoppingWorkId('');
    }
  };

  const handleImportScreenshots = async (work: WorkRecord) => {
    const res = await window.dlsiteApi.importGameScreenshots(work.workId);
    if (res.ok) {
      setGameScreenshots(res.items || []);
      if (res.added > 0) {
        showToast(`已导入 ${res.added} 张游戏截图`);
      }
    }
  };

  const handleDeleteScreenshot = async (work: WorkRecord, shot: GameScreenshotItem) => {
    const res = await window.dlsiteApi.deleteGameScreenshot(work.workId, shot.filePath);
    showToast(res.message);
    if (res.ok) {
      const next = gameScreenshots.filter((s) => s.id !== shot.id);
      setGameScreenshots(next);
      if (lightboxShotIdx !== null) {
        if (next.length === 0) setLightboxShotIdx(null);
        else if (lightboxShotIdx >= next.length) setLightboxShotIdx(next.length - 1);
      }
    }
  };

  const handleInstallOrUpdate = async (work: WorkRecord, localArchive = false) => {
    let customArchive: string | undefined;
    if (localArchive) {
      const picked = await window.dlsiteApi.pickFile('选择本地作品压缩包 (.zip / .7z / .rar / .exe)', [
        { name: '压缩包', extensions: ['zip', '7z', 'rar', 'exe'] }
      ]);
      if (!picked) return;
      customArchive = picked;
    }
    const res = await window.dlsiteApi.installOrUpdateWork(work.workId, customArchive);
    await refreshLibrary();
    showToast(res.message);
  };

  // Auto-check update + unowned DLC once per day when opening an official work detail page
  useEffect(() => {
    if (activeTab !== 'library' || libraryViewMode !== 'detail' || !selectedWork) return;
    const wid = selectedWork.workId.toUpperCase();
    if (!/^[RVB]J\d{6,9}$/.test(wid)) return;
    if (hasCheckedWorkToday(wid)) return;
    markWorkCheckedToday(wid);

    let cancelled = false;
    void window.dlsiteApi
      .checkUpdate(wid)
      .then((res) => {
        if (!cancelled && res && !res.error) {
          setWorks((prev) =>
            prev.map((w) =>
              w.workId.toUpperCase() === wid
                ? {
                    ...w,
                    hasUpdate: res.hasUpdate,
                    remoteUpdatedAt: res.remoteUpdatedAt || w.remoteUpdatedAt
                  }
                : w
            )
          );
        }
      })
      .catch(() => {});

    if (selectedWork.isOwned && selectedWork.workType === 'game' && !selectedDlcParent) {
      void window.dlsiteApi
        .scanUnownedDlcsForWork(wid)
        .then((res) => {
          if (!cancelled && res?.ok && res.itemsByParent) {
            setDiscoveredDlcsByParent(res.itemsByParent);
          }
        })
        .catch(() => {});
    }

    return () => {
      cancelled = true;
    };
  }, [activeTab, libraryViewMode, selectedWork?.workId]);

  const handleToggleWorkLocaleEmulator = async (work: WorkRecord) => {
    const nextVal = !work.useLocaleEmulator;
    setWorks((prev) =>
      prev.map((w) => (w.workId === work.workId ? { ...w, useLocaleEmulator: nextVal } : w))
    );
    try {
      await window.dlsiteApi.updateWorkConfig(work.workId, { useLocaleEmulator: nextVal });
    } catch {
      setWorks((prev) =>
        prev.map((w) => (w.workId === work.workId ? { ...w, useLocaleEmulator: !nextVal } : w))
      );
      showToast('保存转区设置失败');
    }
  };

  const handleScanSingleWorkDlcs = async (workId: string) => {
    if (scanningUnownedDlcs) return;
    setScanningUnownedDlcs(true);
    try {
      const res = await window.dlsiteApi.scanUnownedDlcsForWork(workId);
      if (res.itemsByParent) {
        setDiscoveredDlcsByParent(res.itemsByParent);
      }
      const cnt = (res.itemsByParent?.[workId.toUpperCase()] || []).length;
      showToast(cnt > 0 ? `检测到 ${cnt} 个未拥有 DLC` : '未发现新的未拥有 DLC');
    } catch (err) {
      showToast(err instanceof Error ? err.message : '检测未拥有 DLC 失败');
    } finally {
      setScanningUnownedDlcs(false);
    }
  };

  const handleCheckUpdate = async (work: WorkRecord) => {
    if (checkingWorkUpdate) return;
    setCheckingWorkUpdate(true);
    try {
      const wid = work.workId.toUpperCase();
      markWorkCheckedToday(wid);
      const shouldScanDlc =
        work.isOwned &&
        work.workType === 'game' &&
        /^[RVB]J\d{6,9}$/.test(wid) &&
        !dlcParentById.has(wid);

      const [res, dlcRes] = await Promise.all([
        window.dlsiteApi.checkUpdate(work.workId),
        shouldScanDlc
          ? window.dlsiteApi.scanUnownedDlcsForWork(work.workId).catch(() => null)
          : Promise.resolve(null)
      ]);
      if (dlcRes?.ok && dlcRes.itemsByParent) {
        setDiscoveredDlcsByParent(dlcRes.itemsByParent);
      }
      await refreshLibrary();
      const dlcCount = dlcRes?.ok ? (dlcRes.itemsByParent?.[wid] || []).length : 0;
      const dlcSuffix = dlcCount > 0 ? `，发现 ${dlcCount} 个未拥有 DLC` : '';
      if (res.error) {
        showToast(`检查更新失败：${res.error}`);
      } else if (res.hasUpdate) {
        showToast(`发现新版本（更新日期：${res.remoteUpdatedAt}）${dlcSuffix}`);
      } else {
        showToast(`当前已是最新版本${dlcSuffix}`);
      }
    } finally {
      setCheckingWorkUpdate(false);
    }
  };

  const handleConfirmUninstall = async () => {
    if (!uninstallTarget) return;
    const res = await window.dlsiteApi.uninstallWork(uninstallTarget.workId, deleteSavesChecked);
    setUninstallTarget(null);
    setDeleteSavesChecked(false);
    await refreshLibrary();
    showToast(res.message);
  };

  const handlePickExe = async (work: WorkRecord) => {
    const picked = await window.dlsiteApi.pickFile('选择游戏启动程序 (.exe)', [
      { name: '可执行文件', extensions: ['exe'] }
    ]);
    if (!picked) return;
    await window.dlsiteApi.updateWorkConfig(work.workId, { exePath: picked });
    await refreshLibrary();
    showToast('已更新启动程序路径');
  };

  const handlePickSaveFolder = async (work: WorkRecord) => {
    const picked = await window.dlsiteApi.pickFolder('选择该游戏真实的存档文件夹');
    if (!picked) return;
    await window.dlsiteApi.updateWorkConfig(work.workId, {
      saveSourcePath: picked,
      saveEngine: 'custom'
    });
    await refreshLibrary();
    showToast('已绑定自定义存档路径');
  };

  const handleToggleLE = async (work: WorkRecord, enabled: boolean) => {
    await window.dlsiteApi.updateWorkConfig(work.workId, { useLocaleEmulator: enabled });
    await refreshLibrary();
  };

  const handleSaveSettings = async (patch: Partial<AppSettings>, silent = false) => {
    const updated = await window.dlsiteApi.saveSettings(patch);
    setSettings(updated);
    setCachedR18(updated.r18Enabled);
    setCachedLocale(updated.locale);
    setI18nLocale(updated.locale);
    try {
      window.localStorage.setItem('dlsite_last_r18_enabled', String(updated.r18Enabled));
      window.localStorage.setItem('dlsite_last_locale', updated.locale);
      if (updated.theme) {
        window.localStorage.setItem('dlbox_theme_pref', updated.theme);
      }
    } catch {
      // Ignore storage errors
    }
    if (!silent) {
      showToast('设置已保存并生效');
    }
  };

  const themeTransitionTimerRef = useRef<number | null>(null);
  const themeTransitionGuardRef = useRef<number | null>(null);
  const themeTransitionSeqRef = useRef(0);
  const isThemeTransitioningRef = useRef(false);
  const targetThemePrefRef = useRef<AppTheme | null>(null);
  const pendingThemeSwitchRef = useRef<{
    pref: AppTheme;
    origin?: { x: number; y: number };
    persist?: boolean;
    toastText?: string;
  } | null>(null);
  const themeSaveSeqRef = useRef(0);

  const resolveAppTheme = (pref: AppTheme): 'light' | 'dark' =>
    pref === 'dark'
      ? 'dark'
      : pref === 'system' &&
          window.matchMedia &&
          window.matchMedia('(prefers-color-scheme: dark)').matches
        ? 'dark'
        : 'light';

  const persistThemeSetting = (nextPref: AppTheme) => {
    const saveSeq = ++themeSaveSeqRef.current;
    setSettings((prev) => (prev ? { ...prev, theme: nextPref } : prev));
    try {
      window.localStorage.setItem('dlbox_theme_pref', nextPref);
    } catch {
      // ignore
    }
    void window.dlsiteApi
      .saveSettings({ theme: nextPref })
      .then((updated) => {
        if (themeSaveSeqRef.current !== saveSeq) return;
        setSettings(updated);
        try {
          if (updated.theme) {
            window.localStorage.setItem('dlbox_theme_pref', updated.theme);
          }
        } catch {
          // ignore
        }
      })
      .catch(() => {
        // ignore
      });
  };

  const applyThemeWithTransition = (
    nextPref: AppTheme,
    origin?: { x: number; y: number },
    options?: { persist?: boolean; toastText?: string }
  ) => {
    // If a View Transition is currently running, queue the newest intent instead of aborting mid-flight (prevents white flash)
    if (isThemeTransitioningRef.current) {
      pendingThemeSwitchRef.current = {
        pref: nextPref,
        origin,
        persist: options?.persist,
        toastText: options?.toastText
      };
      targetThemePrefRef.current = nextPref;
      setIconTheme(resolveAppTheme(nextPref));
      return;
    }

    targetThemePrefRef.current = nextPref;
    const nextResolved = resolveAppTheme(nextPref);
    const prevResolved = document.documentElement.dataset.theme === 'dark' ? 'dark' : 'light';

    const commitDomOnly = () => {
      document.documentElement.dataset.theme = nextResolved;
      try {
        window.localStorage.setItem('dlbox_theme_pref', nextPref);
      } catch {
        // ignore
      }
    };

    const commitStateAndPersist = () => {
      setResolvedTheme(nextResolved);
      setIconTheme(nextResolved);
      if (options?.persist) {
        persistThemeSetting(nextPref);
      }
      if (options?.toastText) {
        showToast(options.toastText);
      }
    };

    if (nextResolved === prevResolved) {
      commitDomOnly();
      commitStateAndPersist();
      return;
    }

    const drainQueuedSwitch = () => {
      if (!pendingThemeSwitchRef.current) return;
      window.requestAnimationFrame(() => {
        const queued = pendingThemeSwitchRef.current;
        pendingThemeSwitchRef.current = null;
        if (queued) {
          applyThemeWithTransition(queued.pref, queued.origin, {
            persist: queued.persist,
            toastText: queued.toastText
          });
        }
      });
    };

    const runFallbackCssTransition = () => {
      if (themeTransitionTimerRef.current) {
        window.clearTimeout(themeTransitionTimerRef.current);
      }
      isThemeTransitioningRef.current = true;
      document.documentElement.classList.add('theme-transitioning');
      commitDomOnly();
      commitStateAndPersist();
      themeTransitionTimerRef.current = window.setTimeout(() => {
        document.documentElement.classList.remove('theme-transitioning');
        themeTransitionTimerRef.current = null;
        isThemeTransitioningRef.current = false;
        drainQueuedSwitch();
      }, 620);
    };

    const prefersReducedMotion =
      window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const startViewTransition = (
      document as Document & {
        startViewTransition?: (cb: () => void) => {
          ready: Promise<void>;
          finished: Promise<void>;
        };
      }
    ).startViewTransition;

    if (!prefersReducedMotion && typeof startViewTransition === 'function') {
      const seq = ++themeTransitionSeqRef.current;
      isThemeTransitioningRef.current = true;
      const rootEl = document.documentElement;
      const goingDark = nextResolved === 'dark';

      const finishCleanup = () => {
        if (themeTransitionSeqRef.current !== seq) return;
        if (themeTransitionGuardRef.current) {
          window.clearTimeout(themeTransitionGuardRef.current);
          themeTransitionGuardRef.current = null;
        }
        delete rootEl.dataset.themeTransition;
        isThemeTransitioningRef.current = false;
        drainQueuedSwitch();
      };

      try {
        let clipFrames: [string, string] | null = null;
        if (origin) {
          const endRadius = Math.ceil(
            Math.hypot(
              Math.max(origin.x, window.innerWidth - origin.x),
              Math.max(origin.y, window.innerHeight - origin.y)
            )
          );
          rootEl.style.setProperty('--vt-x', `${origin.x}px`);
          rootEl.style.setProperty('--vt-y', `${origin.y}px`);
          rootEl.style.setProperty('--vt-r', `${endRadius}px`);
          rootEl.dataset.themeTransition = goingDark ? 'to-dark' : 'to-light';
          clipFrames = [
            `circle(0px at ${origin.x}px ${origin.y}px)`,
            `circle(${endRadius}px at ${origin.x}px ${origin.y}px)`
          ];
        } else {
          rootEl.dataset.themeTransition = 'fade';
        }

        // Only flip data-theme inside startViewTransition's callback (after Chromium captures the old snapshot!)
        // React setSettings / persistence is deferred until snapshots are captured so useEffect can never race ahead.
        const transition = startViewTransition.call(document, () => {
          commitDomOnly();
        });

        // Safety watchdog in case Chromium suspends a transition indefinitely
        if (themeTransitionGuardRef.current) {
          window.clearTimeout(themeTransitionGuardRef.current);
        }
        themeTransitionGuardRef.current = window.setTimeout(finishCleanup, 1800);

        void transition.ready
          .then(() => {
            if (themeTransitionSeqRef.current !== seq) return;
            if (clipFrames) {
              rootEl.animate(
                {
                  clipPath: goingDark ? clipFrames : [clipFrames[1], clipFrames[0]]
                },
                {
                  duration: 760,
                  easing: goingDark
                    ? 'cubic-bezier(0.22, 1, 0.36, 1)'
                    : 'cubic-bezier(0.4, 0, 0.2, 1)',
                  fill: 'both',
                  pseudoElement: goingDark
                    ? '::view-transition-new(root)'
                    : '::view-transition-old(root)'
                }
              );
            } else {
              rootEl.animate(
                { opacity: [0, 1] },
                {
                  duration: 520,
                  easing: 'cubic-bezier(0.22, 1, 0.36, 1)',
                  fill: 'both',
                  pseudoElement: '::view-transition-new(root)'
                }
              );
            }
            commitStateAndPersist();
          })
          .catch(() => {
            if (themeTransitionSeqRef.current === seq) {
              commitDomOnly();
              commitStateAndPersist();
            }
          });

        void transition.finished.then(finishCleanup, finishCleanup);
        return;
      } catch {
        if (themeTransitionSeqRef.current === seq) {
          if (themeTransitionGuardRef.current) {
            window.clearTimeout(themeTransitionGuardRef.current);
            themeTransitionGuardRef.current = null;
          }
          delete rootEl.dataset.themeTransition;
          isThemeTransitioningRef.current = false;
        }
      }
    }

    runFallbackCssTransition();
  };

  // Sync theme preference (light / dark / system) to documentElement & localStorage
  useEffect(() => {
    const pref: AppTheme =
      settings?.theme ||
      ((() => {
        try {
          const s = window.localStorage.getItem('dlbox_theme_pref');
          if (s === 'dark' || s === 'light' || s === 'system') return s;
        } catch {
          // ignore
        }
        return 'light';
      })() as AppTheme);

    // Never touch DOM data-theme while an active or queued theme switch/View Transition is in flight
    if (
      !isThemeTransitioningRef.current &&
      !themeDelayTimerRef.current &&
      !pendingThemeSwitchRef.current
    ) {
      const next = resolveAppTheme(pref);
      if (document.documentElement.dataset.theme !== next) {
        document.documentElement.dataset.theme = next;
      }
      setResolvedTheme(next);
      setIconTheme(next);
      targetThemePrefRef.current = pref;
      try {
        window.localStorage.setItem('dlbox_theme_pref', pref);
      } catch {
        // ignore
      }
    }

    if (pref === 'system' && window.matchMedia) {
      const mq = window.matchMedia('(prefers-color-scheme: dark)');
      const onChange = () => applyThemeWithTransition('system');
      mq.addEventListener('change', onChange);
      return () => mq.removeEventListener('change', onChange);
    }
  }, [settings?.theme]);

  const handleToggleQuickTheme = (e: React.MouseEvent<HTMLButtonElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const origin = {
      x: Math.round(rect.left + rect.width / 2),
      y: Math.round(rect.top + rect.height / 2)
    };

    const baseResolved: 'light' | 'dark' =
      themeDelayTimerRef.current || isThemeTransitioningRef.current
        ? iconTheme
        : document.documentElement.dataset.theme === 'dark'
          ? 'dark'
          : 'light';
    const nextTheme: AppTheme = baseResolved === 'dark' ? 'light' : 'dark';

    // Trigger the bouncy web.dev SVG sun<->moon morph immediately
    setIconTheme(nextTheme);
    targetThemePrefRef.current = nextTheme;

    // If user clicks again during the 140ms icon-spring lead-in, cancel cleanly when reverting
    if (themeDelayTimerRef.current) {
      window.clearTimeout(themeDelayTimerRef.current);
      themeDelayTimerRef.current = null;
      const domActual: 'light' | 'dark' =
        document.documentElement.dataset.theme === 'dark' ? 'dark' : 'light';
      if (nextTheme === domActual) {
        return;
      }
    }

    // If a View Transition is currently playing, queue smoothly instead of aborting mid-animation
    if (isThemeTransitioningRef.current) {
      pendingThemeSwitchRef.current = { pref: nextTheme, origin, persist: true };
      return;
    }

    themeDelayTimerRef.current = window.setTimeout(() => {
      themeDelayTimerRef.current = null;
      applyThemeWithTransition(nextTheme, origin, { persist: true });
    }, 140);
  };

  const hasAppUpdateAvailable = Boolean(
    appUpdateResult?.ok && appUpdateResult?.hasUpdate && appUpdateResult?.latestVersion
  );

  const isAppUpdating = Boolean(
    appUpdateProgress &&
      (appUpdateProgress.stage === 'downloading' ||
        appUpdateProgress.stage === 'verifying' ||
        appUpdateProgress.stage === 'extracting' ||
        appUpdateProgress.stage === 'installing')
  );

  const handleCheckAppUpdate = async () => {
    if (isAppUpdating) {
      setUpdateModalOpen(true);
      return;
    }
    if (checkingAppUpdate) return;
    setCheckingAppUpdate(true);
    try {
      const res = await window.dlsiteApi.checkAppUpdate();
      setAppUpdateResult(res);
      if (res.currentVersion) setAppVersion(res.currentVersion);
      if (res.ok && res.hasUpdate && res.latestVersion) {
        setAppUpdateProgress(null);
        setUpdateModalOpen(true);
      } else if (res.ok) {
        showToast(`当前已是最新版本 (v${res.currentVersion})`);
      } else {
        showToast('检测更新失败');
      }
    } catch {
      showToast('检测更新失败');
    } finally {
      setCheckingAppUpdate(false);
    }
  };

  const handleDismissAppUpdate = () => {
    if (isAppUpdating) return;
    if (appUpdateResult?.latestVersion) {
      setDismissedUpdateVersion(appUpdateResult.latestVersion);
    }
    setUpdateModalOpen(false);
  };

  const handleStartAppAutoUpdate = async () => {
    if (!appUpdateResult?.hasUpdate || !appUpdateResult.latestVersion) return;
    if (isAppUpdating) return;
    if (!appUpdateResult.downloadUrl) {
      await window.dlsiteApi.openExternal(appUpdateResult.releaseUrl);
      return;
    }
    setAppUpdateProgress({
      stage: 'downloading',
      percent: 0,
      receivedBytes: 0,
      totalBytes: appUpdateResult.assetSize || 0,
      message: '正在更新'
    });
    try {
      const res = await window.dlsiteApi.downloadAndInstallAppUpdate({
        downloadUrl: appUpdateResult.downloadUrl,
        latestVersion: appUpdateResult.latestVersion,
        assetName: appUpdateResult.assetName,
        assetSize: appUpdateResult.assetSize,
        installMode: appUpdateResult.installMode
      });
      if (!res.ok && res.error && res.error !== '已取消更新下载') {
        setAppUpdateProgress({
          stage: 'error',
          percent: 0,
          message: res.error,
          error: res.error
        });
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      setAppUpdateProgress({
        stage: 'error',
        percent: 0,
        message: msg,
        error: msg
      });
    }
  };

  const storeSite = effectiveR18 ? 'maniax' : 'home';
  const cienHomeUrl = effectiveR18 ? 'https://ci-en.dlsite.com/' : 'https://ci-en.net/';
  const webviewKey = `${effectiveR18}-${effectiveLocale}`;

  const activeDownloads = useMemo(
    () =>
      Object.values(progressMap).filter(
        (ev) => ev.stage === 'downloading' || ev.stage === 'extracting'
      ),
    [progressMap]
  );

  const installedTrialWorkIds = useMemo(() => {
    const ids = new Set<string>();
    for (const w of works) {
      if (w.workId.startsWith('TRIAL_') && w.status === 'installed') {
        ids.add(w.workId.slice('TRIAL_'.length).toUpperCase());
      }
    }
    return ids;
  }, [works]);

  const formatFileBytes = (bytes?: number) => {
    if (!bytes || bytes <= 0) return '';
    if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
    if (bytes < 1024 * 1024 * 1024) return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
    return `${(bytes / 1024 / 1024 / 1024).toFixed(2)} GB`;
  };

  const ownedWorkIds = useMemo(() => new Set(works.map((w) => w.workId)), [works]);

  const navigateStore = (next: StoreRoute) => {
    pushNav({ tab: 'store', storeRoute: next });
  };

  useEffect(() => {
    setLastStoreRoute({ kind: 'top' });
    setStoreReloadToken((t) => t + 1);
  }, [webviewKey]);

  const runCienTranslate = useCallback(async (force = false) => {
    const el = cienWebviewRef.current;
    if (!el || !autoTranslateRef.current || effectiveLocaleRef.current === 'ja-jp') return;
    if (cienTranslateRunningRef.current) return;

    if (!force) {
      const dirty = await isWebviewTranslationDirty(el);
      if (!dirty) return;
    }

    const myRunId = ++cienTranslateRunIdRef.current;
    cienTranslateRunningRef.current = true;
    setCienTranslating(true);
    try {
      await translateWebviewPage(
        el,
        effectiveLocaleRef.current,
        () =>
          !autoTranslateRef.current ||
          effectiveLocaleRef.current === 'ja-jp' ||
          cienTranslateRunIdRef.current !== myRunId
      );
    } finally {
      cienTranslateRunningRef.current = false;
      if (cienTranslateRunIdRef.current === myRunId) {
        setCienTranslating(false);
      }
    }
  }, []);

  const toggleAutoTranslate = () => {
    setAutoTranslate((prev) => {
      const next = !prev;
      autoTranslateRef.current = next;
      try {
        window.localStorage.setItem('dlsite_auto_translate', next ? '1' : '0');
      } catch {
        // Ignore
      }
      showToast(
        next ? '已开启内置谷歌翻译（作用于商店与 Ci-en）' : '已关闭内置谷歌翻译'
      );
      if (!next) {
        cienTranslateRunIdRef.current += 1;
        setCienTranslating(false);
        void restoreWebviewTranslation(cienWebviewRef.current);
      } else {
        void runCienTranslate(true);
      }
      return next;
    });
  };

  useEffect(() => {
    if (!autoTranslate || effectiveLocale === 'ja-jp') {
      cienTranslateRunIdRef.current += 1;
      setCienTranslating(false);
      void restoreWebviewTranslation(cienWebviewRef.current);
      return;
    }

    if (activeTab === 'cien') {
      void runCienTranslate(true);
      const timer = window.setInterval(() => {
        void runCienTranslate(false);
      }, 1200);
      return () => window.clearInterval(timer);
    }
  }, [autoTranslate, effectiveLocale, activeTab, runCienTranslate]);

  useEffect(() => {
    const el = cienWebviewRef.current;
    let cienTranslateTimer: ReturnType<typeof setTimeout> | null = null;
    const scheduleCienTranslate = () => {
      if (!autoTranslateRef.current || effectiveLocaleRef.current === 'ja-jp') return;
      if (cienTranslateTimer) clearTimeout(cienTranslateTimer);
      cienTranslateTimer = setTimeout(() => {
        void runCienTranslate(true);
      }, 320);
    };
    const syncCien = () => {
      try {
        const current = el?.getURL ? el.getURL() || cienHomeUrl : cienHomeUrl;
        setCienUrlDisplay(current);
        if (isProgrammaticCienNavRef.current) {
          isProgrammaticCienNavRef.current = false;
          scheduleCienTranslate();
          return;
        }
        if (activeTabRef.current === 'cien' && /^https?:\/\//i.test(current)) {
          setNavStack((prev) => {
            const cur = prev.entries[prev.index];
            if (cur && cur.tab === 'cien' && (cur.url || '') === current) return prev;
            const sliced = prev.entries.slice(0, prev.index + 1);
            return {
              entries: [...sliced, { tab: 'cien', url: current }],
              index: sliced.length
            };
          });
        }
        scheduleCienTranslate();
      } catch {
        // Not ready
      }
    };
    const onCienDomReady = () => {
      if (pendingCienUrlRef.current && el?.loadURL) {
        const target = pendingCienUrlRef.current;
        pendingCienUrlRef.current = null;
        try {
          if (el.getURL?.() !== target) {
            isProgrammaticCienNavRef.current = true;
            el.loadURL(target);
            return;
          }
        } catch {
          // Ignore
        }
      }
      scheduleCienTranslate();
    };
    if (el) {
      el.addEventListener('dom-ready', onCienDomReady);
      el.addEventListener('did-navigate', syncCien);
      el.addEventListener('did-navigate-in-page', syncCien);
      el.addEventListener('did-finish-load', syncCien);
    }

    const pEl = pointsWebviewRef.current;
    const syncPoints = () => {
      try {
        if (pEl?.getURL) setPointsUrlDisplay(pEl.getURL() || pointsUrl);
      } catch {
        // Not ready
      }
    };
    const onPointsDomReady = () => {
      if (pendingPointsUrlRef.current && pEl?.loadURL) {
        const target = pendingPointsUrlRef.current;
        pendingPointsUrlRef.current = null;
        try {
          if (pEl.getURL?.() !== target) {
            pEl.loadURL(target);
          }
        } catch {
          // Ignore
        }
      }
    };
    if (pEl) {
      pEl.addEventListener('dom-ready', onPointsDomReady);
      pEl.addEventListener('did-navigate', syncPoints);
      pEl.addEventListener('did-navigate-in-page', syncPoints);
      pEl.addEventListener('did-finish-load', syncPoints);
    }

    return () => {
      if (cienTranslateTimer) clearTimeout(cienTranslateTimer);
      if (el) {
        el.removeEventListener('dom-ready', onCienDomReady);
        el.removeEventListener('did-navigate', syncCien);
        el.removeEventListener('did-navigate-in-page', syncCien);
        el.removeEventListener('did-finish-load', syncCien);
      }
      if (pEl) {
        pEl.removeEventListener('dom-ready', onPointsDomReady);
        pEl.removeEventListener('did-navigate', syncPoints);
        pEl.removeEventListener('did-navigate-in-page', syncPoints);
        pEl.removeEventListener('did-finish-load', syncPoints);
      }
    };
  }, [webviewKey, cienHomeUrl, pointsUrl, runCienTranslate]);

  const openAccountWebUrl = (url = 'https://www.ptpt-dianshu.com/') => {
    pushNav({ tab: 'points', url });
  };

  const openCienUrl = (url: string) => {
    pushNav({ tab: 'cien', url });
  };

  const isNavTab = activeTab === 'store' || activeTab === 'cien' || activeTab === 'points';
  const canGoBack = navStack.index > 0;
  const canGoForward = navStack.index < navStack.entries.length - 1;
  const activeUrlDisplay =
    activeTab === 'store'
      ? getStoreRouteUrl(storeSite, currentStoreRoute)
      : activeTab === 'cien'
        ? cienUrlDisplay || cienHomeUrl
        : activeTab === 'points'
          ? pointsUrlDisplay || pointsUrl
          : '';

  const handleNavBack = () => {
    setNavStack((prev) => {
      if (prev.index <= 0) return prev;
      const nextIdx = prev.index - 1;
      const target = prev.entries[nextIdx];
      if (target) applyEntrySideEffects(target);
      return { ...prev, index: nextIdx };
    });
  };

  const handleNavForward = () => {
    setNavStack((prev) => {
      if (prev.index >= prev.entries.length - 1) return prev;
      const nextIdx = prev.index + 1;
      const target = prev.entries[nextIdx];
      if (target) applyEntrySideEffects(target);
      return { ...prev, index: nextIdx };
    });
  };

  // Support mouse side buttons & Alt+Left / Alt+Right just like Steam
  useEffect(() => {
    const onMouseUp = (e: MouseEvent) => {
      if (e.button === 3) {
        e.preventDefault();
        handleNavBack();
      } else if (e.button === 4) {
        e.preventDefault();
        handleNavForward();
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.altKey && e.key === 'ArrowLeft') {
        e.preventDefault();
        handleNavBack();
      } else if (e.altKey && e.key === 'ArrowRight') {
        e.preventDefault();
        handleNavForward();
      }
    };
    window.addEventListener('mouseup', onMouseUp);
    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.removeEventListener('mouseup', onMouseUp);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, []);

  const handleNavReload = () => {
    if (activeTab === 'store') {
      setStoreReloadToken((t) => t + 1);
    } else if (activeTab === 'cien') {
      cienWebviewRef.current?.reload?.();
    } else if (activeTab === 'points') {
      pointsWebviewRef.current?.reload?.();
    }
  };

  return (
    <div className={`app-shell ${bellOpen ? 'bell-open' : ''}`}>
      {/* Steam-style Unified Frameless Header */}
      <header className="steam-header">
        {/* Row 1: Ultra-slim utility bar (left: logout/settings, right: bell/user/window controls) */}
        <div className="steam-row-top">
          <div className="steam-menu-left no-drag">
            <button
              className="steam-menu-item"
              onClick={() => window.dlsiteApi.logout()}
              title={loginStatus.loggedIn ? '退出登录 / 切换账号' : '登录 DLsite 账号'}
            >
              {loginStatus.loggedIn ? (
                <>
                  <LogOut size={12} /> 退出登录
                </>
              ) : (
                <>
                  <LogIn size={12} /> 登录
                </>
              )}
            </button>
            <button
              className={`steam-menu-item ${activeTab === 'settings' ? 'active' : ''}`}
              onClick={() => setActiveTab('settings')}
              title={
                hasAppUpdateAvailable
                  ? `检测到新版本 v${appUpdateResult?.latestVersion}`
                  : '设置'
              }
            >
              <SettingsIcon size={12} /> 设置
              {hasAppUpdateAvailable && <span className="app-update-dot" aria-label="有新版本" />}
            </button>
            <button
              className={`steam-menu-item steam-translate-btn ${autoTranslate ? 'active-translate' : ''}`}
              onClick={toggleAutoTranslate}
              title={`内置谷歌翻译：${autoTranslate ? '已开启' : '已关闭'}（点击切换）`}
            >
              {cienTranslating ? <Loader2 size={12} className="spin" /> : <Languages size={12} />}
              翻译
            </button>
            <button
              type="button"
              className={`steam-menu-item steam-theme-btn ${iconTheme === 'dark' ? 'is-dark' : ''}`}
              onClick={handleToggleQuickTheme}
              title={iconTheme === 'dark' ? '黑夜模式（点击切换浅色模式）' : '浅色模式（点击切换黑夜模式）'}
              aria-label={iconTheme === 'dark' ? '切换浅色模式' : '切换黑夜模式'}
              aria-live="polite"
            >
              <svg
                className="sun-and-moon"
                aria-hidden="true"
                width="15"
                height="15"
                viewBox="0 0 24 24"
              >
                <mask className="moon" id="dlbox-moon-mask">
                  <rect x="0" y="0" width="100%" height="100%" fill="white" />
                  <circle cx="24" cy="10" r="6" fill="black" />
                </mask>
                <circle
                  className="sun"
                  cx="12"
                  cy="12"
                  r="6"
                  mask="url(#dlbox-moon-mask)"
                  fill="currentColor"
                />
                <g
                  className="sun-beams"
                  stroke="currentColor"
                  strokeWidth="2"
                  strokeLinecap="round"
                >
                  <line x1="12" y1="1" x2="12" y2="3" />
                  <line x1="12" y1="21" x2="12" y2="23" />
                  <line x1="4.22" y1="4.22" x2="5.64" y2="5.64" />
                  <line x1="18.36" y1="18.36" x2="19.78" y2="19.78" />
                  <line x1="1" y1="12" x2="3" y2="12" />
                  <line x1="21" y1="12" x2="23" y2="12" />
                  <line x1="4.22" y1="19.78" x2="5.64" y2="18.36" />
                  <line x1="18.36" y1="5.64" x2="19.78" y2="4.22" />
                </g>
              </svg>
            </button>
          </div>

          <div className="steam-top-right no-drag">
            {/* Version Update Notification Bell */}
            <div className="bell-wrap">
              <button
                ref={bellBtnRef}
                className={`steam-bell-btn ${bellOpen ? 'active' : ''}`}
                onClick={() => {
                  const next = !bellOpen;
                  if (next && bellBtnRef.current) {
                    const rect = bellBtnRef.current.getBoundingClientRect();
                    setBellPos({
                      top: Math.round(rect.bottom + 8),
                      right: Math.max(12, Math.round(window.innerWidth - rect.right))
                    });
                  }
                  setBellOpen(next);
                  if (next) void refreshUpgrades();
                }}
                title="版本更新通知"
              >
                <Bell size={14} />
                {upgrades.length > 0 && <span className="bell-badge">{upgrades.length}</span>}
              </button>
            </div>

            {/* Points Balance Chip (click -> buy points page) */}
            <button
              className={`steam-points-chip ${activeTab === 'points' ? 'active' : ''}`}
              onClick={() => openAccountWebUrl('https://www.ptpt-dianshu.com/')}
              title="购买点数 / 查看点数"
            >
              <Coins size={13} />
              <span data-no-i18n="true">
                {userProfile.points !== undefined
                  ? `${userProfile.points.toLocaleString('en-US')} pt`
                  : '-- pt'}
              </span>
            </button>

            {/* User Avatar & Name (click -> MyPage if logged in, otherwise return to Login) */}
            <button
              className={`user-profile-chip clickable ${activeTab === 'mypage' && myPageSubView !== 'coupons' ? 'active' : ''}`}
              onClick={() => {
                if (!loginStatus.loggedIn) {
                  void window.dlsiteApi.logout();
                  return;
                }
                pushNav({ tab: 'mypage', subView: 'home' });
              }}
              title={loginStatus.loggedIn ? `进入 ${userProfile.displayName} 的个人主页` : '点击返回登录界面'}
            >
              {userProfile.avatarUrl ? (
                <img className="user-avatar" src={userProfile.avatarUrl} alt={userProfile.displayName} />
              ) : (
                <span className="user-avatar-fallback">
                  <User size={12} />
                </span>
              )}
              <span
                className="user-name"
                data-no-i18n={
                  loginStatus.loggedIn && userProfile.displayName !== 'DLsite 用户' ? 'true' : undefined
                }
              >
                {userProfile.displayName}
              </span>
            </button>

            {/* Coupons Quick Access Button */}
            <button
              className={`steam-coupon-btn ${activeTab === 'mypage' && myPageSubView === 'coupons' ? 'active' : ''}`}
              onClick={openCouponsPage}
              title="优惠券管理"
            >
              <Ticket size={14} />
              {ownedCoupons.length > 0 && (
                <span className="coupon-top-badge">{ownedCoupons.length}</span>
              )}
            </button>

            <div className="win-controls steam-win-controls">
              <button
                className="win-ctrl-btn"
                onClick={() => window.dlsiteApi.minimizeWindow()}
                title="最小化"
              >
                <Minus size={13} />
              </button>
              <button
                className="win-ctrl-btn"
                onClick={() => window.dlsiteApi.toggleMaximizeWindow()}
                title="最大化 / 还原"
              >
                <Square size={11} />
              </button>
              <button
                className="win-ctrl-btn close"
                onClick={() => window.dlsiteApi.closeCurrentWindow()}
                title="关闭"
              >
                <X size={14} />
              </button>
            </div>
          </div>
        </div>

        {/* Row 2: Steam Back/Forward + Main Tabs */}
        <div className="steam-row-nav">
          <div className="steam-nav-arrows no-drag">
            <button
              className="steam-arrow-btn"
              disabled={!canGoBack}
              onClick={handleNavBack}
              title="后退"
            >
              <ArrowLeft size={18} />
            </button>
            <button
              className="steam-arrow-btn"
              disabled={!canGoForward}
              onClick={handleNavForward}
              title="前进"
            >
              <ArrowRight size={18} />
            </button>
          </div>

          <nav className="steam-tabs no-drag">
            <button
              className={`steam-tab ${activeTab === 'store' ? 'active' : ''}`}
              onClick={() => {
                if (activeTab === 'store') {
                  if (currentStoreRoute.kind !== 'top') {
                    navigateStore({ kind: 'top' });
                  } else {
                    setStoreReloadToken((t) => t + 1);
                  }
                } else {
                  setActiveTab('store');
                }
              }}
            >
              商店
            </button>
            <button
              className={`steam-tab ${activeTab === 'wishlist' ? 'active' : ''}`}
              onClick={() => setActiveTab('wishlist')}
            >
              收藏
              {wishlistSaleCount > 0 && (
                <span
                  className="steam-tab-sale-badge"
                  title={`收藏夹中有 ${wishlistSaleCount} 部作品正在打折`}
                >
                  {wishlistSaleCount}
                </span>
              )}
            </button>
            <button
              className={`steam-tab ${activeTab === 'cart' ? 'active' : ''}`}
              onClick={() => setActiveTab('cart')}
            >
              购物车
            </button>
            <button
              className={`steam-tab ${activeTab === 'cien' ? 'active' : ''}`}
              onClick={() => {
                if (activeTab === 'cien') {
                  cienWebviewRef.current?.loadURL?.(cienHomeUrl);
                } else {
                  setActiveTab('cien');
                }
              }}
            >
              Ci-en
            </button>
            <button
              className={`steam-tab ${activeTab === 'mypage' ? 'active' : ''}`}
              onClick={() => {
                pushNav({ tab: 'mypage', subView: 'home' });
              }}
            >
              主页
            </button>
            <button
              className={`steam-tab ${activeTab === 'library' ? 'active' : ''}`}
              onClick={() => setActiveTab('library')}
            >
              库
            </button>
          </nav>

          {globalAudio.playingWork && globalAudio.activeTrack && (
            <div
              className="mini-audio-bar no-drag"
              onDoubleClick={() => focusWorkInLibrary(globalAudio.playingWork?.workId || '')}
              title={`正在播放：${globalAudio.playingWork.title} · 双击跳转到库中作品`}
            >
              <div className="mini-audio-info">
                {globalAudio.playingWork.coverUrl ? (
                  <img
                    className="mini-audio-cover"
                    src={globalAudio.playingWork.coverUrl}
                    alt=""
                  />
                ) : null}
                <div className="mini-audio-meta">
                  <div className="mini-audio-track">
                    {globalAudio.activeTrack.name.replace(/\.[a-z0-9]{2,5}$/i, '')}
                  </div>
                  <div className="mini-audio-work">{globalAudio.playingWork.title}</div>
                </div>
              </div>

              <div
                className="mini-audio-controls"
                onDoubleClick={(e) => e.stopPropagation()}
              >
                <button
                  type="button"
                  className="mini-audio-btn"
                  title="上一首"
                  onClick={() => globalAudio.playAdjacentTrack(-1)}
                >
                  <SkipBack size={13} />
                </button>
                <button
                  type="button"
                  className="mini-audio-btn mini-audio-play"
                  title={globalAudio.isPlaying ? '暂停' : '继续播放'}
                  onClick={() => globalAudio.togglePlayPause()}
                >
                  {globalAudio.isPlaying ? <Pause size={13} /> : <Play size={13} />}
                </button>
                <button
                  type="button"
                  className="mini-audio-btn"
                  title="下一首"
                  onClick={() => globalAudio.playAdjacentTrack(1)}
                >
                  <SkipForward size={13} />
                </button>
                <button
                  type="button"
                  className="mini-audio-btn mini-audio-stop"
                  title="停止播放"
                  onClick={() => globalAudio.stopAudio()}
                >
                  <Square size={11} />
                </button>
                <button
                  type="button"
                  className={`mini-audio-btn mini-audio-sub-btn ${globalAudio.isSubtitleOpen ? 'active' : ''}`}
                  title={globalAudio.isSubtitleOpen ? '关闭桌面字幕' : '打开桌面字幕'}
                  onClick={() => globalAudio.toggleDesktopSubtitle()}
                >
                  字
                </button>
              </div>

              <div
                className="mini-audio-volume"
                onDoubleClick={(e) => e.stopPropagation()}
              >
                <button
                  type="button"
                  className="mini-audio-btn mini-audio-vol-btn"
                  title={globalAudio.audioVolume <= 0 ? '取消静音' : '静音'}
                  onClick={() => {
                    if (globalAudio.audioVolume > 0) {
                      lastVolumeRef.current = globalAudio.audioVolume;
                      globalAudio.setVolume(0);
                    } else {
                      globalAudio.setVolume(lastVolumeRef.current > 0 ? lastVolumeRef.current : 0.9);
                    }
                  }}
                >
                  {globalAudio.audioVolume <= 0 ? <VolumeX size={13} /> : <Volume2 size={13} />}
                </button>
                <input
                  type="range"
                  className="mini-audio-slider"
                  min={0}
                  max={3}
                  step={0.05}
                  value={globalAudio.audioVolume}
                  title={`音量 ${Math.round(globalAudio.audioVolume * 100)}%${globalAudio.audioVolume > 1 ? '（增益）' : ''}`}
                  onChange={(e) => {
                    const v = Number(e.target.value);
                    if (v > 0) lastVolumeRef.current = v;
                    globalAudio.setVolume(v);
                  }}
                />
              </div>
            </div>
          )}
        </div>

        {/* Row 3: Steam-style subtle reload + lock + URL line (shown on Store & Ci-en) */}
        {isNavTab && (
          <div className="steam-row-url">
            <button
              className="steam-url-reload"
              onClick={handleNavReload}
              title="刷新页面"
            >
              <RotateCw size={12} />
            </button>
            <Lock size={11} className="steam-url-lock" />
            <span className="steam-url-text" title={activeUrlDisplay}>
              {activeUrlDisplay}
            </span>
          </div>
        )}
      </header>

      <main className="main-area">
        {/* 1. NATIVE DLSITE-STYLE STORE */}
        <section
          className="official-web-pane"
          style={{ display: activeTab === 'store' ? 'flex' : 'none' }}
        >
          <StoreView
            site={storeSite}
            locale={effectiveLocale}
            r18Enabled={effectiveR18}
            autoTranslate={autoTranslate}
            excludedTags={settings?.excludedTags || []}
            route={currentStoreRoute}
            reloadToken={storeReloadToken}
            flagsSyncToken={storeFlagsSyncToken}
            ownedWorkIds={ownedWorkIds}
            installedTrialWorkIds={installedTrialWorkIds}
            onNavigate={navigateStore}
            onWishlistMutated={handleStoreWishlistMutated}
            onCartMutated={handleStoreCartMutated}
            onOpenInLibrary={(workId) => {
              setActiveTab('library', workId);
            }}
            onAddWorkToLibrary={handleAddById}
            onOpenCienUrl={openCienUrl}
            onChangeLocale={(nextLocale) => void handleSaveSettings({ locale: nextLocale })}
            onToggleR18={(nextR18) => void handleSaveSettings({ r18Enabled: nextR18 })}
            onNotify={showToast}
          />
        </section>

        {/* 2. OFFICIAL CI-EN PAGE (SEAMLESS EDGE-TO-EDGE) */}
        <section
          className="official-web-pane"
          style={{ display: activeTab === 'cien' ? 'flex' : 'none' }}
        >
          <webview
            ref={cienWebviewRef}
            key={`cien-${webviewKey}`}
            className="official-webview"
            src={cienHomeUrl}
            {...({ allowpopups: 'true' } as any)}
          />
        </section>

        {/* 2.5 USER MYPAGE DASHBOARD */}
        {activeTab === 'mypage' && (
          <MyPageView
            profile={userProfile}
            subView={myPageSubView}
            onChangeSubView={(next) => pushNav({ tab: 'mypage', subView: next })}
            upgrades={upgrades}
            loadingUpgrades={loadingUpgrades}
            onRefreshUpgrades={() => void refreshUpgrades()}
            coupons={ownedCoupons}
            loadingCoupons={loadingCoupons}
            onRefreshCoupons={() => void refreshOwnedCoupons(true)}
            onOpenLibrary={() => setActiveTab('library')}
            onOpenLibraryWork={(id) => setActiveTab('library', id)}
            onOpenWishlist={() => {
              setWishlistSubTab('works');
              setActiveTab('wishlist');
            }}
            onOpenCart={() => setActiveTab('cart')}
            onOpenFollowList={() => {
              setWishlistSubTab('follow');
              setActiveTab('wishlist');
            }}
            onOpenUpgrades={() => {
              pushNav({ tab: 'mypage', subView: 'upgrade' });
              void refreshUpgrades();
            }}
            onOpenCoupons={openCouponsPage}
            onOpenCouponTargetUrl={(url) => void openCouponTargetUrl(url)}
            onOpenPointsPage={(url) => openAccountWebUrl(url)}
            onRefreshProfile={() => {
              window.dlsiteApi
                .getUserProfile()
                .then((p) => {
                  setUserProfile(p);
                  showToast('已刷新账户信息与点数');
                })
                .catch(() => {});
            }}
          />
        )}

        {/* 2.6 POINTS PURCHASE & ACCOUNT SUB-PAGE */}
        <section
          className="official-web-pane"
          style={{ display: activeTab === 'points' ? 'flex' : 'none' }}
        >
          <webview
            ref={pointsWebviewRef}
            key={`points-${webviewKey}`}
            className="official-webview"
            src={pointsUrl}
            {...({ allowpopups: 'true' } as any)}
          />
        </section>

        {/* 2.8 DOWNLOADS MANAGER */}
        {activeTab === 'downloads' && (
          <section className="downloads-view">
            <div className="downloads-inner">
              <div className="downloads-header">
                <h2>下载管理</h2>
                {downloadHistory.length > 0 && (
                  <button
                    type="button"
                    className="btn btn-secondary btn-sm"
                    onClick={async () => {
                      const next = await window.dlsiteApi.clearDownloadHistory();
                      setDownloadHistory(next);
                      showToast('已清空下载历史记录');
                    }}
                  >
                    <Trash2 size={13} /> 清空历史记录
                  </button>
                )}
              </div>

              <div className="downloads-section">
                <div className="downloads-section-title">
                  正在下载 ({activeDownloads.length})
                </div>
                {activeDownloads.length === 0 ? (
                  <div className="downloads-empty">当前没有正在进行的下载任务</div>
                ) : (
                  <div className="downloads-task-list">
                    {activeDownloads.map((ev) => {
                      const work = works.find((w) => w.workId === ev.workId);
                      return (
                        <div key={ev.workId} className="dl-task-card">
                          {work?.coverUrl ? (
                            <img className="dl-task-thumb" src={work.coverUrl} alt={work.title} />
                          ) : (
                            <div className="dl-task-thumb" />
                          )}
                          <div className="dl-task-body">
                            <div className="dl-task-title-row">
                              <span className="dl-task-title">{work?.title || ev.workId}</span>
                              <span className="dl-task-pct">
                                {ev.paused
                                  ? `已暂停${ev.percent > 0 ? ` · ${ev.percent}%` : ''}`
                                  : ev.percent > 0
                                    ? `${ev.percent}%`
                                    : ev.stage === 'extracting'
                                      ? '解压中'
                                      : '进行中'}
                              </span>
                            </div>
                            <div className="dl-progress-track">
                              <div
                                className={`dl-progress-fill${ev.paused ? ' paused' : ''}`}
                                style={{ width: `${Math.max(4, Math.min(100, ev.percent || 10))}%` }}
                              />
                            </div>
                            <div className="dl-task-meta">
                              <span>{ev.message}</span>
                              {ev.receivedBytes !== undefined && ev.receivedBytes > 0 && (
                                <span>
                                  {formatFileBytes(ev.receivedBytes)}
                                  {ev.totalBytes ? ` / ${formatFileBytes(ev.totalBytes)}` : ''}
                                </span>
                              )}
                            </div>
                          </div>
                          {ev.stage === 'downloading' && (
                            <div className="dl-task-actions">
                              <button
                                type="button"
                                className="btn btn-secondary btn-sm"
                                onClick={async () => {
                                  if (ev.paused) {
                                    await window.dlsiteApi.resumeDownload(ev.workId);
                                  } else {
                                    await window.dlsiteApi.pauseDownload(ev.workId);
                                  }
                                }}
                              >
                                {ev.paused ? (
                                  <>
                                    <Play size={13} /> 继续
                                  </>
                                ) : (
                                  <>
                                    <Pause size={13} /> 暂停
                                  </>
                                )}
                              </button>
                              <button
                                type="button"
                                className="btn btn-danger btn-sm"
                                title="取消下载"
                                onClick={async () => {
                                  await window.dlsiteApi.cancelDownload(ev.workId);
                                  showToast('已取消下载');
                                }}
                              >
                                <X size={13} /> 取消
                              </button>
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>

              <div className="downloads-section">
                <div className="downloads-section-title">
                  历史记录 ({downloadHistory.length})
                </div>
                {downloadHistory.length === 0 ? (
                  <div className="downloads-empty">暂无下载历史记录</div>
                ) : (
                  <div className="downloads-history-list">
                    {downloadHistory.map((item) => {
                      const sourceLabel =
                        item.source === 'cien'
                          ? 'Ci-en'
                          : item.source === 'trial'
                            ? '体验版'
                            : 'DLsite';
                      return (
                        <div key={item.id} className="dl-history-row">
                          {item.coverUrl ? (
                            <img className="dl-task-thumb" src={item.coverUrl} alt={item.title} />
                          ) : (
                            <div className="dl-task-thumb" />
                          )}
                          <div className="dl-history-info">
                            <div className="dl-history-title">{item.title}</div>
                            <div className="dl-history-meta">
                              <span className="dl-source-pill">{sourceLabel}</span>
                              <span
                                className={`dl-status-pill ${item.status === 'completed' ? 'ok' : 'err'}`}
                              >
                                {item.status === 'completed' ? '已完成' : '失败'}
                              </span>
                              {item.totalBytes ? <span>{formatFileBytes(item.totalBytes)}</span> : null}
                              <span>{item.timestamp.replace('T', ' ').slice(0, 16)}</span>
                            </div>
                            {item.status === 'error' && item.message && (
                              <div className="dl-history-err">{item.message}</div>
                            )}
                          </div>
                          <div className="dl-history-actions">
                            {works.some((w) => w.workId === item.workId) && (
                              <>
                                <button
                                  type="button"
                                  className="btn btn-secondary btn-sm"
                                  disabled={
                                    progressMap[item.workId]?.stage === 'downloading' ||
                                    progressMap[item.workId]?.stage === 'extracting'
                                  }
                                  onClick={async () => {
                                    showToast(`正在重新下载：${item.title}`);
                                    const res = await window.dlsiteApi.installOrUpdateWork(item.workId);
                                    if (!res.ok && res.message) {
                                      showToast(res.message);
                                    }
                                  }}
                                >
                                  <RotateCw size={13} /> 重新下载
                                </button>
                                <button
                                  type="button"
                                  className="btn btn-secondary btn-sm"
                                  onClick={() => setActiveTab('library', item.workId)}
                                >
                                  查看
                                </button>
                              </>
                            )}
                            <button
                              type="button"
                              className="btn btn-danger btn-sm"
                              title="删除此条记录"
                              onClick={async () => {
                                const next = await window.dlsiteApi.deleteDownloadHistoryItem(item.id);
                                setDownloadHistory(next);
                              }}
                            >
                              <Trash2 size={13} />
                            </button>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            </div>
          </section>
        )}

        {/* 3. LIBRARY TAB (Steam-style 3-section Library) */}
        {activeTab === 'library' && (
          <section className="library-wrap">
            <aside className="library-sidebar">
              <div className="sidebar-controls steam-lib-controls">
                {dragWork && dragWork.sourceCollectionId && (() => {
                  const srcCol = collections.find((c) => c.id === dragWork.sourceCollectionId);
                  return (
                    <div
                      className={`lib-drag-remove-zone ${dropZone?.kind === 'remove' ? 'is-over' : ''}`}
                      onDragOver={(e) => {
                        e.preventDefault();
                        e.dataTransfer.dropEffect = 'move';
                        if (dropZone?.kind !== 'remove') setDropZone({ kind: 'remove' });
                      }}
                      onDragLeave={(e) => {
                        if (!e.currentTarget.contains(e.relatedTarget as Node)) {
                          setDropZone((prev) => (prev?.kind === 'remove' ? null : prev));
                        }
                      }}
                      onDrop={(e) => {
                        e.preventDefault();
                        const srcId = dragWork.sourceCollectionId;
                        const wid = dragWork.workId;
                        clearDragState();
                        if (srcId) {
                          void removeWorkFromCollection(srcId, wid);
                        }
                      }}
                    >
                      <div className="lib-drag-remove-title">
                        拖放至此处，从「{srcCol?.name || '收藏夹'}」中移除
                      </div>
                      <div className="lib-drag-remove-item">
                        {dragWork.coverUrl && <img src={dragWork.coverUrl} alt="" />}
                        <span>{dragWork.title}</span>
                      </div>
                    </div>
                  );
                })()}
                {/* Row 1: Steam-style 主页 + Grid Button */}
                <div className="lib-home-row">
                  <button
                    type="button"
                    className={`lib-home-btn ${libraryViewMode === 'home' ? 'active' : ''}`}
                    onClick={() => setLibraryViewMode('home')}
                  >
                    <span>主页</span>
                  </button>
                  <button
                    type="button"
                    className={`lib-grid-btn ${libraryViewMode === 'collections' ? 'active' : ''}`}
                    title="收藏夹与我的列表"
                    onClick={() => {
                      setLibraryViewMode('collections');
                      setOverviewSelected(null);
                    }}
                  >
                    <LayoutGrid size={16} />
                  </button>
                </div>

                {/* Row 2: Steam-style Work-Type Multi-Select Dropdown + Recent & Installed Icon Toggles */}
                <div className="lib-filter-bar">
                  <div className="lib-type-dropdown-wrap" ref={typeDropdownRef}>
                    <button
                      type="button"
                      className={`lib-type-trigger ${typeDropdownOpen ? 'open' : ''}`}
                      onClick={() => setTypeDropdownOpen((v) => !v)}
                    >
                      <span className="lib-type-trigger-text">{typeDropdownLabel}</span>
                      <ChevronDown size={15} />
                    </button>

                    {typeDropdownOpen && (
                      <div className="lib-type-popover">
                        {LIBRARY_FILTER_ORDER.map((t) => {
                          const checked = selectedTypes.includes(t);
                          return (
                            <label key={t} className="lib-type-option">
                              <input
                                type="checkbox"
                                checked={checked}
                                onChange={() => toggleWorkType(t)}
                              />
                              <span className="lib-type-opt-name">{LIBRARY_FILTER_LABELS[t]}</span>
                              <span className="lib-type-opt-count">({workTypeCounts[t] || 0})</span>
                            </label>
                          );
                        })}
                        <div className="lib-type-divider" />
                        <label className="lib-type-option">
                          <input
                            type="checkbox"
                            checked={groupByCollections}
                            onChange={(e) => setGroupByCollections(e.target.checked)}
                          />
                          <span className="lib-type-opt-name">按收藏夹分组</span>
                        </label>
                        <label className="lib-type-option">
                          <input
                            type="checkbox"
                            checked={groupByCategory}
                            onChange={(e) => setGroupByCategory(e.target.checked)}
                          />
                          <span className="lib-type-opt-name">按来源分组</span>
                        </label>
                      </div>
                    )}
                  </div>

                  <button
                    type="button"
                    className={`lib-icon-toggle ${sortByRecent ? 'active' : ''}`}
                    title="按最近活动排序"
                    onClick={() => setSortByRecent((v) => !v)}
                  >
                    <Clock size={16} />
                  </button>
                  <button
                    type="button"
                    className={`lib-icon-toggle ${onlyInstalled ? 'active' : ''}`}
                    title="仅显示已安装（准备就绪）"
                    onClick={() => setOnlyInstalled((v) => !v)}
                  >
                    <PlayCircle size={16} />
                  </button>
                </div>

                {/* Row 3: Search + Quick Actions */}
                <div className="lib-search-row">
                  <div className={`lib-search-box ${libSelectedGenres.length > 0 ? 'has-tag-filter' : ''}`}>
                    <Search size={13} />
                    <input
                      placeholder="搜索..."
                      value={searchQuery}
                      onChange={(e) => setSearchQuery(e.target.value)}
                    />
                    {searchQuery && (
                      <button
                        type="button"
                        className="lib-search-clear-btn"
                        onClick={() => setSearchQuery('')}
                      >
                        <X size={12} />
                      </button>
                    )}
                    <button
                      type="button"
                      className={`lib-tag-filter-btn ${libSelectedGenres.length > 0 ? 'active' : ''}`}
                      onClick={openLibGenreModal}
                    >
                      <ListFilter size={14} />
                      {libSelectedGenres.length > 0 && (
                        <span className="lib-tag-filter-count">{libSelectedGenres.length}</span>
                      )}
                    </button>
                  </div>
                  <button
                    type="button"
                    className="lib-mini-action"
                    disabled={busy}
                    title="同步 DLsite 已购库"
                    onClick={handleSyncOwned}
                  >
                    <RefreshCw size={14} className={busy ? 'spin' : ''} />
                  </button>
                </div>

                {libSelectedGenres.length > 0 && (
                  <div className="lib-active-tags-bar">
                    {libSelectedGenres.map((tag) => (
                      <span key={tag.id} className="lib-active-tag-chip">
                        <span>{tag.name}</span>
                        <button
                          type="button"
                          onClick={() =>
                            setLibSelectedGenres((prev) => prev.filter((x) => x.id !== tag.id))
                          }
                        >
                          <X size={11} />
                        </button>
                      </span>
                    ))}
                    <button
                      type="button"
                      className="lib-active-tags-clear"
                      onClick={() => setLibSelectedGenres([])}
                    >
                      清空
                    </button>
                  </div>
                )}
              </div>

              <div className="work-list">
                {(() => {
                  const renderSidebarWorkItem = (
                    w: WorkRecord,
                    itemKey: string,
                    sourceCollectionId: string | null
                  ) => {
                    const isInstalled = w.status === 'installed';
                    const isTransferring =
                      w.status === 'downloading' || w.status === 'extracting';
                    const isRunning = runningWorkIds.has(w.workId.toUpperCase());
                    const isSelected =
                      libraryViewMode === 'detail' && selectedWorkId === w.workId;
                    const stateClass = isRunning
                      ? 'is-installed is-running'
                      : isTransferring
                        ? 'is-downloading'
                        : isInstalled
                          ? 'is-installed'
                          : 'is-uninstalled';
                    return (
                      <div
                        key={itemKey}
                        draggable
                        onDragStart={(e) => startWorkDrag(e, w, sourceCollectionId)}
                        onDragEnd={clearDragState}
                        className={`work-item ${stateClass} ${isSelected ? 'active' : ''}`}
                        onClick={() => {
                          setSelectedWorkId(w.workId);
                          setLibraryViewMode('detail');
                        }}
                        onContextMenu={(e) => openWorkContextMenu(e, w)}
                      >
                        {w.coverUrl ? (
                          <img
                            className="work-item-thumb"
                            src={w.coverUrl}
                            alt={w.title}
                            draggable={false}
                          />
                        ) : (
                          <div className="work-item-thumb" />
                        )}
                        <div className="work-item-info">
                          <div className={`work-item-title ${!isInstalled && !isTransferring ? 'muted' : ''}`}>
                            {w.title}
                          </div>
                          <div className="work-item-meta">
                            {isRunning ? (
                              <span className="work-item-state-tag running">
                                <span className="dot-running" /> 运行中
                              </span>
                            ) : isTransferring ? (
                              <span className="work-item-state-tag downloading">
                                {w.status === 'extracting' ? '解压中' : '下载中'}
                              </span>
                            ) : isInstalled ? (
                              <span className="dot-installed" title="已安装" />
                            ) : null}
                            {w.hasUpdate && <span className="dot-update" title="有可用更新" />}
                            <span>{w.workId}</span>
                            <span>· {WORK_TYPE_LABELS[w.workType]}</span>
                          </div>
                        </div>
                      </div>
                    );
                  };

                  if (filteredWorks.length === 0 && !(groupByCollections && collections.length > 0)) {
                    return (
                      <div className="empty-state" style={{ padding: 20 }}>
                        <div style={{ fontSize: 13 }}>没有符合条件的作品</div>
                        <div style={{ fontSize: 12 }}>
                          可切换上方筛选类型，或在主页同步已购 / 导入本地作品
                        </div>
                      </div>
                    );
                  }

                  return (
                    <>
                      {!sortByRecent && groupByCollections && collections.length > 0 && (
                        <>
                          {(() => {
                            const filteredById = new Map(
                              filteredWorks.map((w) => [w.workId.toUpperCase(), w] as const)
                            );
                            return collections.map((col) => {
                              const list = col.workIds
                                .map((id) => filteredById.get(id.toUpperCase()))
                                .filter((w): w is WorkRecord => Boolean(w))
                                .sort(sortByRecent ? compareWorksByActivity : compareWorksByInitial);
                              const totalInLib = col.workIds.reduce(
                                (acc, id) => acc + (worksById.has(id.toUpperCase()) ? 1 : 0),
                                0
                              );
                              const hasFilteredOut = totalInLib > list.length;
                              const countLabel = hasFilteredOut
                                ? `(${list.length}/${totalInLib})`
                                : `(${totalInLib})`;
                              const countTitle = hasFilteredOut
                                ? `当前筛选下匹配 ${list.length} 部，该收藏夹共 ${totalInLib} 部作品（点击名称查看全部）`
                                : `共 ${totalInLib} 部作品`;
                              const collapsed = Boolean(collapsedCollections[col.id]);
                              const isCloud = col.source === 'dlsite_play';
                              const isActiveCol =
                                libraryViewMode === 'collections' &&
                                overviewSelected?.kind === 'collection' &&
                                overviewSelected.id === col.id;
                              const canDropHere = Boolean(
                                dragWork && dragWork.sourceCollectionId !== col.id
                              );
                              const isDropOver =
                                canDropHere &&
                                dropZone?.kind === 'collection' &&
                                dropZone.id === col.id;
                              return (
                                <div
                                  key={col.id}
                                  className={`lib-group is-collection-group ${canDropHere ? 'is-drop-ready' : ''} ${isDropOver ? 'is-drop-over' : ''}`}
                                  onDragOver={(e) => {
                                    if (!canDropHere) return;
                                    e.preventDefault();
                                    e.dataTransfer.dropEffect = dragWork?.sourceCollectionId ? 'move' : 'copy';
                                    if (dropZone?.kind !== 'collection' || dropZone.id !== col.id) {
                                      setDropZone({ kind: 'collection', id: col.id });
                                    }
                                  }}
                                  onDragLeave={(e) => {
                                    if (!e.currentTarget.contains(e.relatedTarget as Node)) {
                                      setDropZone((prev) =>
                                        prev?.kind === 'collection' && prev.id === col.id ? null : prev
                                      );
                                    }
                                  }}
                                  onDrop={(e) => {
                                    if (!canDropHere) return;
                                    e.preventDefault();
                                    handleDropWorkIntoCollection(col.id);
                                  }}
                                >
                                  <div
                                    className={`lib-group-header lib-group-collection ${isCloud ? 'is-cloud' : ''} ${isActiveCol ? 'is-active-col' : ''}`}
                                    title={countTitle}
                                    onClick={() => {
                                      setLibraryViewMode('collections');
                                      setOverviewSelected({ kind: 'collection', id: col.id });
                                    }}
                                  >
                                    <button
                                      type="button"
                                      className="lib-group-collapse-btn"
                                      title={collapsed ? '展开列表' : '收起列表'}
                                      onClick={(e) => {
                                        e.stopPropagation();
                                        setCollapsedCollections((prev) => ({
                                          ...prev,
                                          [col.id]: !prev[col.id]
                                        }));
                                      }}
                                    >
                                      {collapsed ? <ChevronRight size={13} /> : <ChevronDown size={13} />}
                                    </button>
                                    {isCloud ? (
                                      <Cloud size={12} color="#0284c7" />
                                    ) : (
                                      <Star size={12} color="#d48806" fill="#d48806" />
                                    )}
                                    <span className="lib-group-name">{col.name}</span>
                                    <span className="lib-group-count">{countLabel}</span>
                                  </div>
                                  {!collapsed &&
                                    (list.length > 0 ? (
                                      list.map((w) =>
                                        renderSidebarWorkItem(w, `${col.id}-${w.workId}`, col.id)
                                      )
                                    ) : hasFilteredOut ? (
                                      <button
                                        type="button"
                                        className="lib-col-filtered-hint"
                                        onClick={() => {
                                          setLibraryViewMode('collections');
                                          setOverviewSelected({ kind: 'collection', id: col.id });
                                        }}
                                      >
                                        当前筛选下无匹配项，点击查看全部 {totalInLib} 部
                                      </button>
                                    ) : null)}
                                </div>
                              );
                            });
                          })()}
                        </>
                      )}

                      {sortByRecent
                        ? recentTimeGroups.map((grp, grpIdx) => {
                            const defaultExpanded = grp.key === 'recent' || grpIdx === 0;
                            const isExpanded =
                              grp.key in expandedRecentGroups
                                ? Boolean(expandedRecentGroups[grp.key])
                                : defaultExpanded;
                            const countLabel =
                              grp.installedCount > 0 && grp.installedCount < grp.items.length
                                ? `(${grp.installedCount}/${grp.items.length})`
                                : `(${grp.items.length})`;
                            return (
                              <div key={grp.key} className="lib-group lib-recent-time-group">
                                <button
                                  type="button"
                                  className="lib-group-header lib-recent-group-header"
                                  onClick={() =>
                                    setExpandedRecentGroups((prev) => ({
                                      ...prev,
                                      [grp.key]: !isExpanded
                                    }))
                                  }
                                >
                                  <span className="lib-recent-pm-sign">{isExpanded ? '−' : '+'}</span>
                                  <span className="lib-group-name">{grp.label}</span>
                                  <span className="lib-group-count">{countLabel}</span>
                                </button>
                                {isExpanded &&
                                  grp.items.map((w) => renderSidebarWorkItem(w, w.workId, null))}
                              </div>
                            );
                          })
                        : groupByCategory
                          ? (
                              [
                                { key: 'dlsite' as LibraryCategory, label: 'DLsite 库存' },
                                { key: 'trial_cien' as LibraryCategory, label: '体验版 / Ci-en 支援者版' },
                                { key: 'local' as LibraryCategory, label: '本地导入作品' }
                              ]
                            ).map((grp) => {
                              const list = groupedFilteredWorks[grp.key];
                              const collapsed = collapsedGroups[grp.key];
                              return (
                                <div key={grp.key} className="lib-group">
                                  <button
                                    type="button"
                                    className="lib-group-header"
                                    onClick={() =>
                                      setCollapsedGroups((prev) => ({ ...prev, [grp.key]: !prev[grp.key] }))
                                    }
                                  >
                                    {collapsed ? <ChevronRight size={13} /> : <ChevronDown size={13} />}
                                    <span className="lib-group-name">{grp.label}</span>
                                    <span className="lib-group-count">({list.length})</span>
                                  </button>
                                  {!collapsed &&
                                    list.map((w) => renderSidebarWorkItem(w, w.workId, null))}
                                </div>
                              );
                            })
                          : filteredWorks.map((w) => renderSidebarWorkItem(w, w.workId, null))}
                    </>
                  );
                })()}
              </div>
            </aside>

            <div className="detail-pane">
              {dragWork && !(libraryViewMode === 'collections' && overviewSelected === null) && (
                <div
                  className={`lib-drag-overview-zone ${dropZone?.kind === 'overview' ? 'is-over' : ''}`}
                  onDragOver={(e) => {
                    e.preventDefault();
                    e.dataTransfer.dropEffect = 'move';
                    if (dropZone?.kind !== 'overview') {
                      setDropZone({ kind: 'overview' });
                    }
                    if (overviewHoverTimerRef.current === null) {
                      overviewHoverTimerRef.current = window.setTimeout(() => {
                        overviewHoverTimerRef.current = null;
                        setLibraryViewMode('collections');
                        setOverviewSelected(null);
                        setDropZone(null);
                      }, 420);
                    }
                  }}
                  onDragLeave={(e) => {
                    if (!e.currentTarget.contains(e.relatedTarget as Node)) {
                      clearOverviewHoverTimer();
                      setDropZone((prev) => (prev?.kind === 'overview' ? null : prev));
                    }
                  }}
                  onDrop={(e) => {
                    e.preventDefault();
                    clearOverviewHoverTimer();
                    setLibraryViewMode('collections');
                    setOverviewSelected(null);
                    setDropZone(null);
                  }}
                >
                  拖放至此处悬停，查看所有收藏
                </div>
              )}
              {syncProgress && (
                <div
                  className={`lib-sync-progress-banner ${
                    syncProgress.phase === 'done'
                      ? 'is-done'
                      : syncProgress.phase === 'error'
                        ? 'is-error'
                        : ''
                  }`}
                >
                  <div className="lib-sync-progress-head">
                    <div className="lib-sync-progress-label">
                      <RefreshCw
                        size={13}
                        className={
                          syncProgress.phase !== 'done' && syncProgress.phase !== 'error'
                            ? 'spin'
                            : ''
                        }
                      />
                      <span>{syncProgress.message}</span>
                    </div>
                    <span className="lib-sync-progress-pct">{syncProgress.percent}%</span>
                  </div>
                  <div className="lib-sync-progress-track">
                    <div
                      className="lib-sync-progress-fill"
                      style={{ width: `${syncProgress.percent}%` }}
                    />
                  </div>
                </div>
              )}
              {libraryViewMode === 'home' ? (
                <div className="lib-home-view">
                  {/* Section 1: DLsite 库存 */}
                  <div className={`lib-shelf-section ${collapsedHomeShelves.dlsite ? 'collapsed' : ''}`}>
                    <div className="lib-shelf-header">
                      <button
                        type="button"
                        className="lib-shelf-title-toggle"
                        aria-expanded={!collapsedHomeShelves.dlsite}
                        title={collapsedHomeShelves.dlsite ? '展开分区' : '收起分区'}
                        onClick={() => toggleHomeShelf('dlsite')}
                      >
                        <h2 className="lib-shelf-title">DLsite 库存</h2>
                        <span className="lib-shelf-badge">{groupedFilteredWorks.dlsite.length}</span>
                        <span
                          className={`lib-shelf-chevron ${collapsedHomeShelves.dlsite ? 'collapsed' : ''}`}
                          aria-hidden="true"
                        >
                          <ChevronDown size={16} />
                        </span>
                      </button>
                      <div className="lib-shelf-actions">
                        <div className="lib-inline-add">
                          <input
                            className="search-input"
                            style={{ height: 30, width: 150 }}
                            placeholder="输入 RJ 号入库..."
                            value={addIdInput}
                            onChange={(e) => setAddIdInput(e.target.value)}
                            onKeyDown={(e) => e.key === 'Enter' && handleAddById()}
                          />
                          <button
                            className="btn btn-secondary btn-sm"
                            disabled={busy || !addIdInput.trim()}
                            onClick={() => handleAddById()}
                          >
                            添加
                          </button>
                        </div>
                        <button
                          className="btn btn-secondary btn-sm"
                          disabled={busy}
                          onClick={handleSyncOwned}
                        >
                          <RefreshCw size={13} className={busy ? 'spin' : ''} /> 同步已购
                        </button>
                      </div>
                    </div>

                    {!collapsedHomeShelves.dlsite && (groupedFilteredWorks.dlsite.length === 0 ? (
                      <div className="lib-shelf-empty">
                        当前筛选下没有 DLsite 库存作品，可点击右上角「同步已购」或调整左侧筛选条件。
                      </div>
                    ) : (
                      <>
                        <div className="lib-shelf-grid">
                          {(expandedHomeSections.dlsite
                            ? groupedFilteredWorks.dlsite
                            : groupedFilteredWorks.dlsite.slice(0, 12)
                          ).map((w) => (
                            <div
                              key={w.workId}
                              className="lib-shelf-card"
                              onClick={() => {
                                setSelectedWorkId(w.workId);
                                setLibraryViewMode('detail');
                              }}
                              onContextMenu={(e) => openWorkContextMenu(e, w)}
                            >
                              <div className="lib-shelf-cover-wrap">
                                {w.coverUrl ? (
                                  <img className="lib-shelf-cover" src={w.coverUrl} alt={w.title} loading="lazy" />
                                ) : (
                                  <div className="lib-shelf-cover lib-shelf-cover-empty">{w.workId}</div>
                                )}
                                {runningWorkIds.has(w.workId.toUpperCase()) ? (
                                  <span className="lib-shelf-pill running">运行中</span>
                                ) : w.status === 'downloading' ? (
                                  <span className="lib-shelf-pill running">下载中</span>
                                ) : w.status === 'extracting' ? (
                                  <span className="lib-shelf-pill running">解压中</span>
                                ) : w.status === 'installed' ? (
                                  <span className="lib-shelf-pill installed">已安装</span>
                                ) : null}
                                {w.hasUpdate && (
                                  <span className="lib-shelf-pill update">有更新</span>
                                )}
                              </div>
                              <div className="lib-shelf-card-title" title={w.title}>
                                {w.title}
                              </div>
                              <div className="lib-shelf-card-meta">
                                <span>{WORK_TYPE_LABELS[w.workType]}</span>
                                <span>· {w.workId}</span>
                              </div>
                            </div>
                          ))}
                        </div>
                        {groupedFilteredWorks.dlsite.length > 12 && (
                          <div className="lib-shelf-more">
                            <button
                              type="button"
                              className="btn btn-secondary btn-sm"
                              onClick={() =>
                                setExpandedHomeSections((prev) => ({ ...prev, dlsite: !prev.dlsite }))
                              }
                            >
                              {expandedHomeSections.dlsite
                                ? '收起部分'
                                : `展开全部 ${groupedFilteredWorks.dlsite.length} 部作品`}
                            </button>
                          </div>
                        )}
                      </>
                    ))}
                  </div>

                  {/* Section 2: 体验版 & Ci-en 支援者版 */}
                  <div className={`lib-shelf-section ${collapsedHomeShelves.trial_cien ? 'collapsed' : ''}`}>
                    <div className="lib-shelf-header">
                      <button
                        type="button"
                        className="lib-shelf-title-toggle"
                        aria-expanded={!collapsedHomeShelves.trial_cien}
                        title={collapsedHomeShelves.trial_cien ? '展开分区' : '收起分区'}
                        onClick={() => toggleHomeShelf('trial_cien')}
                      >
                        <h2 className="lib-shelf-title">体验版 / Ci-en 支援者版</h2>
                        <span className="lib-shelf-badge">{groupedFilteredWorks.trial_cien.length}</span>
                        <span
                          className={`lib-shelf-chevron ${collapsedHomeShelves.trial_cien ? 'collapsed' : ''}`}
                          aria-hidden="true"
                        >
                          <ChevronDown size={16} />
                        </span>
                      </button>
                      <div className="lib-shelf-actions">
                        <button
                          type="button"
                          className="btn btn-primary btn-sm"
                          onClick={() => openImportModal('trial_cien')}
                        >
                          <FolderPlus size={13} /> 导入体验版 / Ci-en
                        </button>
                      </div>
                    </div>

                    {!collapsedHomeShelves.trial_cien && (groupedFilteredWorks.trial_cien.length === 0 ? (
                      <div className="lib-shelf-empty">
                        <span>这里用来管理下载的免费体验版以及从 Ci-en 下载的支援者版内容。</span>
                        <button
                          type="button"
                          className="btn btn-secondary btn-sm"
                          onClick={() => openImportModal('trial_cien')}
                        >
                          <Plus size={13} /> 添加体验版 / Ci-en 文件夹
                        </button>
                      </div>
                    ) : (
                      <div className="lib-shelf-grid">
                        {groupedFilteredWorks.trial_cien.map((w) => (
                          <div
                            key={w.workId}
                            className="lib-shelf-card"
                            onClick={() => {
                              setSelectedWorkId(w.workId);
                              setLibraryViewMode('detail');
                            }}
                            onContextMenu={(e) => openWorkContextMenu(e, w)}
                          >
                            <div className="lib-shelf-cover-wrap">
                              {w.coverUrl ? (
                                <img className="lib-shelf-cover" src={w.coverUrl} alt={w.title} loading="lazy" />
                              ) : (
                                <div className="lib-shelf-cover lib-shelf-cover-empty">体验 / Ci-en</div>
                              )}
                              <span className="lib-shelf-pill trial">
                                {w.status === 'downloading'
                                  ? '下载中'
                                  : w.status === 'extracting'
                                    ? '解压中'
                                    : w.status === 'installed'
                                      ? '体验 / Ci-en'
                                      : '未安装'}
                              </span>
                            </div>
                            <div className="lib-shelf-card-title" title={w.title}>
                              {w.title}
                            </div>
                            <div className="lib-shelf-card-meta">
                              <span>{WORK_TYPE_LABELS[w.workType]}</span>
                              <span>· {w.circleName || w.workId}</span>
                            </div>
                          </div>
                        ))}
                      </div>
                    ))}
                  </div>

                  {/* Section 3: 本地导入的非库中内容 */}
                  <div className={`lib-shelf-section ${collapsedHomeShelves.local ? 'collapsed' : ''}`}>
                    <div className="lib-shelf-header">
                      <button
                        type="button"
                        className="lib-shelf-title-toggle"
                        aria-expanded={!collapsedHomeShelves.local}
                        title={collapsedHomeShelves.local ? '展开分区' : '收起分区'}
                        onClick={() => toggleHomeShelf('local')}
                      >
                        <h2 className="lib-shelf-title">本地导入作品</h2>
                        <span className="lib-shelf-badge">{groupedFilteredWorks.local.length}</span>
                        <span
                          className={`lib-shelf-chevron ${collapsedHomeShelves.local ? 'collapsed' : ''}`}
                          aria-hidden="true"
                        >
                          <ChevronDown size={16} />
                        </span>
                      </button>
                      <div className="lib-shelf-actions">
                        <button
                          type="button"
                          className="btn btn-primary btn-sm"
                          onClick={() => openImportModal('local')}
                        >
                          <FolderPlus size={13} /> 导入本地作品
                        </button>
                      </div>
                    </div>

                    {!collapsedHomeShelves.local && (groupedFilteredWorks.local.length === 0 ? (
                      <div className="lib-shelf-empty">
                        <span>这里用来收纳本地导入、不在 DLsite 库存中的游戏、音声或其他作品。</span>
                        <button
                          type="button"
                          className="btn btn-secondary btn-sm"
                          onClick={() => openImportModal('local')}
                        >
                          <Plus size={13} /> 选择本地文件夹导入
                        </button>
                      </div>
                    ) : (
                      <div className="lib-shelf-grid">
                        {groupedFilteredWorks.local.map((w) => (
                          <div
                            key={w.workId}
                            className="lib-shelf-card"
                            onClick={() => {
                              setSelectedWorkId(w.workId);
                              setLibraryViewMode('detail');
                            }}
                            onContextMenu={(e) => openWorkContextMenu(e, w)}
                          >
                            <div className="lib-shelf-cover-wrap">
                              {w.coverUrl ? (
                                <img className="lib-shelf-cover" src={w.coverUrl} alt={w.title} loading="lazy" />
                              ) : (
                                <div className="lib-shelf-cover lib-shelf-cover-empty">本地导入</div>
                              )}
                              <span className="lib-shelf-pill local">本地</span>
                            </div>
                            <div className="lib-shelf-card-title" title={w.title}>
                              {w.title}
                            </div>
                            <div className="lib-shelf-card-meta">
                              <span>{WORK_TYPE_LABELS[w.workType]}</span>
                              <span>· {w.circleName || '本地导入'}</span>
                            </div>
                          </div>
                        ))}
                      </div>
                    ))}
                  </div>
                </div>
              ) : libraryViewMode === 'collections' ? (
                <div className="lib-home-view lib-overview-view">
                  {overviewSelected === null ? (
                    <>
                      <div className="lib-ov-topbar">
                        <div className="lib-ov-topbar-left">
                          <LayoutGrid size={18} color="#0284c7" />
                          <h2 className="lib-ov-heading">列表总览</h2>
                        </div>
                        <div className="lib-shelf-actions">
                          <button
                            type="button"
                            className="btn btn-secondary btn-sm"
                            disabled={syncingPlayLists || busy}
                            onClick={handleSyncPlayLists}
                          >
                            <RefreshCw size={13} className={syncingPlayLists ? 'spin' : ''} /> 同步 Play 列表
                          </button>
                          <button
                            type="button"
                            className="btn btn-primary btn-sm"
                            onClick={() => {
                              setNewCollectionName('');
                              setNewCollectionModal({ open: true });
                            }}
                          >
                            <Plus size={13} /> 新建分类收藏夹
                          </button>
                        </div>
                      </div>

                      {/* Overview Block 1: Mylists & Custom Collections */}
                      <div className="lib-shelf-section">
                        <div className="lib-shelf-header">
                          <div className="lib-shelf-title-wrap">
                            <Star size={16} color="#d48806" fill="#d48806" />
                            <h3 className="lib-shelf-title">我的列表与收藏夹</h3>
                            <span className="lib-shelf-badge">{collections.length}</span>
                          </div>
                        </div>
                        {collections.length === 0 ? (
                          <div className="lib-shelf-empty">
                            <span>暂无列表，可点击右上角「同步 Play 列表」或「新建分类收藏夹」。</span>
                          </div>
                        ) : (
                          <div className="lib-ov-grid">
                            {collections.map((col) => {
                              const isCloud = col.source === 'dlsite_play';
                              const covers: string[] = [];
                              for (const wid of col.workIds) {
                                const w = worksById.get(wid.toUpperCase());
                                if (w?.coverUrl && !covers.includes(w.coverUrl)) {
                                  covers.push(w.coverUrl);
                                  if (covers.length >= 4) break;
                                }
                              }
                              const canDropCard = Boolean(
                                dragWork && dragWork.sourceCollectionId !== col.id
                              );
                              const isCardDropOver =
                                canDropCard &&
                                dropZone?.kind === 'collection' &&
                                dropZone.id === col.id;
                              return (
                                <div
                                  key={`ov-col-${col.id}`}
                                  className={`lib-ov-card ${isCloud ? 'is-cloud' : ''} ${canDropCard ? 'is-drop-ready' : ''} ${isCardDropOver ? 'is-drop-over' : ''}`}
                                  onClick={() => setOverviewSelected({ kind: 'collection', id: col.id })}
                                  onDragOver={(e) => {
                                    if (!canDropCard) return;
                                    e.preventDefault();
                                    e.dataTransfer.dropEffect = dragWork?.sourceCollectionId ? 'move' : 'copy';
                                    if (dropZone?.kind !== 'collection' || dropZone.id !== col.id) {
                                      setDropZone({ kind: 'collection', id: col.id });
                                    }
                                  }}
                                  onDragLeave={(e) => {
                                    if (!e.currentTarget.contains(e.relatedTarget as Node)) {
                                      setDropZone((prev) =>
                                        prev?.kind === 'collection' && prev.id === col.id ? null : prev
                                      );
                                    }
                                  }}
                                  onDrop={(e) => {
                                    if (!canDropCard) return;
                                    e.preventDefault();
                                    handleDropWorkIntoCollection(col.id);
                                  }}
                                >
                                  <div
                                    className={`lib-ov-collage count-${covers.length}`}
                                  >
                                    {covers.length === 0 ? (
                                      <div className="lib-ov-collage-empty">
                                        {isCloud ? (
                                          <Cloud size={28} />
                                        ) : (
                                          <Star size={28} />
                                        )}
                                      </div>
                                    ) : (
                                      covers.map((src, i) => (
                                        <img
                                          key={`${col.id}-cv-${i}`}
                                          src={src}
                                          alt=""
                                          loading="lazy"
                                          className={`lib-ov-collage-img item-${i}`}
                                        />
                                      ))
                                    )}
                                    {isCloud && (
                                      <span className="lib-ov-badge-cloud" title="同步自 DLsite Play">
                                        <Cloud size={12} />
                                      </span>
                                    )}
                                    {!isCloud && (
                                      <button
                                        type="button"
                                        className="lib-ov-del-btn"
                                        title={`删除收藏夹「${col.name}」`}
                                        onClick={(e) => {
                                          e.stopPropagation();
                                          handleDeleteCollection(col.id);
                                        }}
                                      >
                                        <X size={13} />
                                      </button>
                                    )}
                                  </div>
                                  <div className="lib-ov-card-body">
                                    <div className="lib-ov-card-title" title={col.name}>
                                      {col.name}
                                    </div>
                                    <div className="lib-ov-card-meta">
                                      {col.workIds.length} 部作品
                                    </div>
                                  </div>
                                </div>
                              );
                            })}
                          </div>
                        )}
                      </div>
                    </>
                  ) : overviewSelected.kind === 'collection' ? (
                    (() => {
                      const col = collections.find((c) => c.id === overviewSelected.id);
                      if (!col) {
                        return (
                          <div className="lib-shelf-empty">
                            <span>列表不存在</span>
                          </div>
                        );
                      }
                      const isCloud = col.source === 'dlsite_play';
                      const allColWorks = col.workIds
                        .map((wid) => worksById.get(wid.toUpperCase()))
                        .filter((w): w is WorkRecord => Boolean(w));
                      const hasColFilter =
                        onlyInstalled ||
                        Boolean(searchQuery.trim()) ||
                        libSelectedGenres.length > 0;
                      const colWorks = allColWorks
                        .filter((w) => {
                          if (onlyInstalled && w.status !== 'installed') return false;
                          if (libSelectedGenres.length > 0) {
                            const detailed = w.detailMeta?.detailedTags || [];
                            const rawTags = w.tags || [];
                            const okTags = libSelectedGenres.every((sel) => {
                              const selLower = sel.name.toLowerCase();
                              if (
                                detailed.some(
                                  (t) =>
                                    (sel.id && t.id && t.id === sel.id) ||
                                    (t.name && t.name.toLowerCase() === selLower)
                                )
                              ) {
                                return true;
                              }
                              return rawTags.some((t) => t.toLowerCase() === selLower);
                            });
                            if (!okTags) return false;
                          }
                          if (searchQuery.trim() && !matchesWorkSearchQuery(w, searchQuery)) {
                            return false;
                          }
                          return true;
                        })
                        .sort((a, b) => compareWorksByCollectionSort(a, b, collectionSortMode));
                      const curSortOption =
                        COLLECTION_SORT_OPTIONS.find((o) => o.value === collectionSortMode) ||
                        COLLECTION_SORT_OPTIONS[0];
                      const canDropPane = Boolean(
                        dragWork && dragWork.sourceCollectionId !== col.id
                      );
                      const isPaneDropOver =
                        canDropPane &&
                        dropZone?.kind === 'collection' &&
                        dropZone.id === col.id;
                      const isRenaming = renamingCollectionId === col.id;
                      return (
                        <div
                          className={`lib-shelf-section lib-col-stage ${canDropPane ? 'is-drop-ready' : ''} ${isPaneDropOver ? 'is-drop-over' : ''}`}
                          onDragOver={(e) => {
                            if (!canDropPane) return;
                            e.preventDefault();
                            e.dataTransfer.dropEffect = dragWork?.sourceCollectionId ? 'move' : 'copy';
                            if (dropZone?.kind !== 'collection' || dropZone.id !== col.id) {
                              setDropZone({ kind: 'collection', id: col.id });
                            }
                          }}
                          onDragLeave={(e) => {
                            if (!e.currentTarget.contains(e.relatedTarget as Node)) {
                              setDropZone((prev) =>
                                prev?.kind === 'collection' && prev.id === col.id ? null : prev
                              );
                            }
                          }}
                          onDrop={(e) => {
                            if (!canDropPane) return;
                            e.preventDefault();
                            handleDropWorkIntoCollection(col.id);
                          }}
                        >
                          <div className="lib-ov-detail-head">
                            <button
                              type="button"
                              className="btn btn-secondary btn-sm"
                              onClick={() => setOverviewSelected(null)}
                            >
                              <ChevronLeft size={14} /> 返回列表总览
                            </button>
                            <div className="lib-ov-detail-title-wrap">
                              {isCloud ? (
                                <Cloud size={16} color="#0284c7" />
                              ) : (
                                <Star size={16} color="#d48806" fill="#d48806" />
                              )}
                              {isRenaming ? (
                                <input
                                  className="lib-ov-rename-input"
                                  value={renamingCollectionText}
                                  autoFocus
                                  onChange={(e) => setRenamingCollectionText(e.target.value)}
                                  onBlur={() => void handleCommitRenameCollection(col.id)}
                                  onKeyDown={(e) => {
                                    if (e.key === 'Enter') {
                                      void handleCommitRenameCollection(col.id);
                                    } else if (e.key === 'Escape') {
                                      setRenamingCollectionId(null);
                                    }
                                  }}
                                />
                              ) : (
                                <>
                                  <h2 className="lib-ov-heading">{col.name}</h2>
                                  <button
                                    type="button"
                                    className="lib-ov-rename-btn"
                                    title="重命名"
                                    onClick={() => {
                                      setRenamingCollectionId(col.id);
                                      setRenamingCollectionText(col.name);
                                    }}
                                  >
                                    <Pencil size={13} />
                                  </button>
                                </>
                              )}
                              <span className="lib-shelf-badge">
                                {hasColFilter
                                  ? `${colWorks.length}/${allColWorks.length}`
                                  : colWorks.length}
                              </span>
                            </div>
                            {!isCloud && (
                              <button
                                type="button"
                                className="btn btn-secondary btn-sm"
                                onClick={() => handleDeleteCollection(col.id)}
                              >
                                <Trash2 size={13} /> 删除收藏夹
                              </button>
                            )}
                          </div>

                          <div className="lib-col-sort-bar">
                            <span className="lib-col-sort-label">排序方式：</span>
                            <div className="lib-col-sort-wrap" ref={collectionSortRef}>
                              <button
                                type="button"
                                className={`lib-col-sort-trigger ${collectionSortOpen ? 'open' : ''}`}
                                onClick={() => setCollectionSortOpen((v) => !v)}
                              >
                                <span>{curSortOption.label}</span>
                                <ChevronDown size={14} />
                              </button>
                              {collectionSortOpen && (
                                <div className="lib-col-sort-menu">
                                  {COLLECTION_SORT_OPTIONS.map((opt) => (
                                    <button
                                      key={opt.value}
                                      type="button"
                                      className={`lib-col-sort-item ${collectionSortMode === opt.value ? 'active' : ''}`}
                                      onClick={() => {
                                        setCollectionSortMode(opt.value);
                                        setCollectionSortOpen(false);
                                      }}
                                    >
                                      {opt.label}
                                    </button>
                                  ))}
                                </div>
                              )}
                            </div>
                          </div>

                          {colWorks.length === 0 ? (
                            <div className="lib-shelf-empty lib-col-empty-drop">
                              <span>
                                {hasColFilter && allColWorks.length > 0
                                  ? '当前筛选条件下没有匹配的作品。'
                                  : `从左侧拖动作品放进此处，即可添加到「${col.name}」。`}
                              </span>
                            </div>
                          ) : (
                            <div className="lib-shelf-grid">
                              {colWorks.map((w) => (
                                <div
                                  key={`ov-work-${w.workId}`}
                                  draggable
                                  onDragStart={(e) => startWorkDrag(e, w, col.id)}
                                  onDragEnd={clearDragState}
                                  className="lib-shelf-card"
                                  onClick={() => {
                                    setSelectedWorkId(w.workId);
                                    setLibraryViewMode('detail');
                                  }}
                                  onContextMenu={(e) => openWorkContextMenu(e, w)}
                                >
                                  <div className="lib-shelf-cover-wrap">
                                    {w.coverUrl ? (
                                      <img
                                        className="lib-shelf-cover"
                                        src={w.coverUrl}
                                        alt={w.title}
                                        loading="lazy"
                                        draggable={false}
                                      />
                                    ) : (
                                      <div className="lib-shelf-cover lib-shelf-cover-empty">
                                        {w.workId}
                                      </div>
                                    )}
                                    {w.status === 'installed' && (
                                      <span className="lib-shelf-pill installed">已安装</span>
                                    )}
                                  </div>
                                  <div className="lib-shelf-card-title" title={w.title}>
                                    {w.title}
                                  </div>
                                  <div className="lib-shelf-card-meta">
                                    <span>{WORK_TYPE_LABELS[w.workType]}</span>
                                    <span>· {formatCollectionCardSortMeta(w, collectionSortMode)}</span>
                                  </div>
                                </div>
                              ))}
                            </div>
                          )}
                        </div>
                      );
                    })()
                  ) : (
                    (() => {
                      const pl = playPlaylists.find((p) => p.id === overviewSelected.id);
                      if (!pl) {
                        return (
                          <div className="lib-shelf-empty">
                            <span>播放列表不存在</span>
                          </div>
                        );
                      }
                      return (
                        <div className="lib-shelf-section">
                          <div className="lib-ov-detail-head">
                            <button
                              type="button"
                              className="btn btn-secondary btn-sm"
                              onClick={() => setOverviewSelected(null)}
                            >
                              <ChevronLeft size={14} /> 返回列表总览
                            </button>
                            <div className="lib-ov-detail-title-wrap">
                              <ListMusic size={16} color="#0284c7" />
                              <h2 className="lib-ov-heading">{pl.title}</h2>
                              <span className="lib-shelf-badge">{pl.tracks.length} 首</span>
                            </div>
                            {pl.tracks.length > 0 && (
                              <button
                                type="button"
                                className="btn btn-primary btn-sm"
                                disabled={globalAudio.syncedPlaylistLoading}
                                onClick={() =>
                                  void globalAudio.playSyncedPlaylistTrack(pl, 0, worksById)
                                }
                              >
                                <Play size={13} /> 全部播放
                              </button>
                            )}
                          </div>
                          {pl.tracks.length === 0 ? (
                            <div className="lib-shelf-empty">
                              <span>该播放列表暂无曲目。</span>
                            </div>
                          ) : (
                            <div className="lib-playlist-panel lib-ov-playlist-full">
                              <div className="lib-playlist-tracks">
                                {pl.tracks.map((tr, idx) => {
                                  const trackWork = worksById.get(tr.workId.toUpperCase());
                                  const isCur =
                                    globalAudio.activeSyncedPlaylist?.playlistId === pl.id &&
                                    globalAudio.activeSyncedPlaylist.currentIndex === idx;
                                  return (
                                    <div
                                      key={`ov-pltr-${pl.id}-${idx}-${tr.workId}-${tr.src}`}
                                      className={`lib-playlist-track ${isCur ? 'active' : ''}`}
                                      onClick={() =>
                                        void globalAudio.playSyncedPlaylistTrack(pl, idx, worksById)
                                      }
                                    >
                                      <span className="lib-playlist-track-num">
                                        {isCur && globalAudio.isPlaying ? (
                                          <Volume2 size={13} />
                                        ) : (
                                          String(idx + 1).padStart(2, '0')
                                        )}
                                      </span>
                                      {trackWork?.coverUrl ? (
                                        <img
                                          className="lib-playlist-track-cover"
                                          src={trackWork.coverUrl}
                                          alt=""
                                          loading="lazy"
                                        />
                                      ) : (
                                        <div className="lib-playlist-track-cover is-empty">
                                          <ListMusic size={13} />
                                        </div>
                                      )}
                                      <div className="lib-playlist-track-meta">
                                        <div className="lib-playlist-track-name" title={tr.title}>
                                          {tr.title}
                                        </div>
                                        <div
                                          className="lib-playlist-track-work"
                                          title={trackWork?.title || tr.workId}
                                        >
                                          {trackWork?.title || tr.workId}
                                        </div>
                                      </div>
                                      {trackWork && (
                                        <button
                                          type="button"
                                          className="lib-playlist-track-jump"
                                          title="打开所属作品"
                                          onClick={(e) => {
                                            e.stopPropagation();
                                            setSelectedWorkId(trackWork.workId);
                                            setLibraryViewMode('detail');
                                          }}
                                        >
                                          <ExternalLink size={12} />
                                        </button>
                                      )}
                                    </div>
                                  );
                                })}
                              </div>
                            </div>
                          )}
                        </div>
                      );
                    })()
                  )}
                </div>
              ) : !selectedWork ? (
                <div className="empty-state">
                  <Gamepad2 size={44} />
                  <div>从左侧选择一部作品查看详情</div>
                </div>
              ) : (
                <>
                  <div className="hero-banner">
                    {selectedWork.coverUrl && (
                      <div
                        className="hero-bg"
                        style={{ backgroundImage: `url(${selectedWork.coverUrl})` }}
                      />
                    )}
                    <div className="hero-content">
                      {(() => {
                        const liveDetail =
                          selectedWorkDetail?.workId?.toUpperCase() ===
                          selectedWork.workId.toUpperCase()
                            ? selectedWorkDetail
                            : null;
                        const persisted = selectedWork.detailMeta;
                        const isOfficialId = /^[RVB]J\d{6,9}$/i.test(selectedWork.workId);
                        const seriesId = liveDetail?.seriesId || persisted?.seriesId;
                        const seriesName = liveDetail?.seriesName || persisted?.seriesName;
                        const makerId = liveDetail?.makerId || persisted?.makerId;
                        const cienUrl = liveDetail?.cienUrl || persisted?.cienUrl;
                        const creators =
                          liveDetail?.creators && liveDetail.creators.length > 0
                            ? liveDetail.creators
                            : persisted?.creators || [];
                        const resolvedTags: StoreWorkTag[] =
                          liveDetail?.tags && liveDetail.tags.length > 0
                            ? liveDetail.tags
                            : persisted?.detailedTags && persisted.detailedTags.length > 0
                              ? persisted.detailedTags
                              : selectedWork.tags.map((t) => ({ name: t }));
                        const ageRating =
                          liveDetail?.ageRating ||
                          persisted?.ageRating ||
                          (isOfficialId
                            ? selectedWork.productUrl?.includes('/home/')
                              ? 'all'
                              : 'r18'
                            : undefined);
                        const releaseDate =
                          liveDetail?.releaseDate ||
                          persisted?.releaseDate ||
                          (selectedWork.remoteUpdatedAt
                            ? selectedWork.remoteUpdatedAt.slice(0, 10)
                            : '');

                        return (
                          <>
                            <div className="hero-left-col">
                              <div className="hero-cover-wrap">
                                {selectedWork.coverUrl ? (
                                  <img
                                    className="hero-cover"
                                    src={selectedWork.coverUrl}
                                    alt={selectedWork.title}
                                  />
                                ) : (
                                  <div className="hero-cover hero-cover-empty">暂无封面</div>
                                )}
                                <button
                                  type="button"
                                  className="hero-cover-edit-btn"
                                  onClick={() => {
                                    setCoverModalWork(selectedWork);
                                    const m = `${selectedWork.workId} ${selectedWork.title}`.match(
                                      /([RVB]J\d{6,8})/i
                                    );
                                    setCoverRjInput(m?.[1]?.toUpperCase() || '');
                                  }}
                                >
                                  <Camera size={12} /> 更换封面
                                </button>
                              </div>

                              <div className="hero-meta-badges">
                                <div className="hero-meta-row">
                                  {ageRating && (
                                    <span
                                      className={`hero-age-pill ${
                                        ageRating === 'r18'
                                          ? 'r18'
                                          : ageRating === 'r15'
                                            ? 'r15'
                                            : 'all'
                                      }`}
                                    >
                                      {ageRating === 'r18'
                                        ? 'R18'
                                        : ageRating === 'r15'
                                          ? 'R15'
                                          : '全年龄'}
                                    </span>
                                  )}
                                  <span className={`hero-type-pill type-${selectedWork.workType}`}>
                                    {WORK_TYPE_LABELS[selectedWork.workType]}
                                    {selectedWork.dlsiteTypeCode
                                      ? ` · ${selectedWork.dlsiteTypeCode}`
                                      : ''}
                                  </span>
                                  {selectedWork.hasUpdate && (
                                    <span className="update-pill">有更新</span>
                                  )}
                                </div>
                                <div className="hero-meta-row hero-meta-sub">
                                  <span className="hero-meta-id">{selectedWork.workId}</span>
                                  {releaseDate && (
                                    <span className="hero-meta-date">
                                      · {formatReleaseDateLabel(releaseDate)}
                                    </span>
                                  )}
                                </div>
                              </div>
                            </div>

                            <div className="hero-text">
                              {selectedWork.libraryCategory === 'local' ? (
                                <h1 className="hero-title">{selectedWork.title}</h1>
                              ) : (
                                <h1
                                  className={`hero-title ${isOfficialId || selectedWork.productUrl ? 'hero-clickable' : ''}`}
                                  onClick={() => handleOpenLibraryWorkDetail(selectedWork)}
                                >
                                  {selectedWork.title}
                                </h1>
                              )}

                              <div className="hero-divider" />

                              {selectedWork.circleName && (
                                <div className="hero-circle">
                                  {selectedWork.circleName !== '本地导入' ? (
                                    <button
                                      type="button"
                                      className="hero-circle-link"
                                      onClick={() => void handleOpenLibraryCircleDetail(selectedWork)}
                                    >
                                      {selectedWork.circleName}
                                    </button>
                                  ) : (
                                    <span className="hero-circle-plain">{selectedWork.circleName}</span>
                                  )}
                                </div>
                              )}

                              {(seriesId || cienUrl) && (
                                <div className="hero-ext-row">
                                  {seriesId && (
                                    <button
                                      type="button"
                                      className="hero-series-card"
                                      onClick={() =>
                                        pushNav({
                                          tab: 'store',
                                          storeRoute: {
                                            kind: 'series',
                                            seriesId,
                                            seriesName: seriesName || seriesId,
                                            circleName:
                                              liveDetail?.circleName || selectedWork.circleName,
                                            makerId,
                                            coverUrl: selectedWork.coverUrl || liveDetail?.coverUrl
                                          }
                                        })
                                      }
                                    >
                                      <Layers size={14} className="hero-series-card-icon" />
                                      <span className="hero-series-card-label">系列</span>
                                      <span className="hero-series-card-name">
                                        {seriesName || seriesId}
                                      </span>
                                    </button>
                                  )}
                                  {cienUrl && (
                                    <button
                                      type="button"
                                      className="hero-cien-link"
                                      onClick={() => openCienUrl(cienUrl)}
                                    >
                                      <Heart size={13} className="hero-cien-icon" />
                                      <span>创作者支援</span>
                                    </button>
                                  )}
                                </div>
                              )}

                              {creators.length > 0 && (
                                <div className="hero-creators">
                                  {creators.map((grp) => (
                                    <div key={grp.role} className="hero-creator-row">
                                      <span className="hero-creator-role">{grp.role}：</span>
                                      <span className="hero-creator-names">
                                        {grp.names.map((name, idx) => (
                                          <React.Fragment key={`${grp.role}-${name}`}>
                                            {idx > 0 && <span className="hero-creator-sep">, </span>}
                                            <button
                                              type="button"
                                              className="hero-creator-link"
                                              onClick={() =>
                                                pushNav({
                                                  tab: 'store',
                                                  storeRoute: { kind: 'search', query: name }
                                                })
                                              }
                                            >
                                              {name}
                                            </button>
                                          </React.Fragment>
                                        ))}
                                      </span>
                                    </div>
                                  ))}
                                </div>
                              )}

                              {resolvedTags.length > 0 && (
                                <div className="tag-list">
                                  {resolvedTags.slice(0, 14).map((tag) => (
                                    <button
                                      type="button"
                                      className="tag tag-clickable"
                                      key={`${tag.id || ''}-${tag.name}`}
                                      onClick={() =>
                                        pushNav({
                                          tab: 'store',
                                          storeRoute: tag.id
                                            ? {
                                                kind: 'search',
                                                query: '',
                                                filters: { genres: [tag.id] }
                                              }
                                            : {
                                                kind: 'search',
                                                query: tag.name
                                              }
                                        })
                                      }
                                    >
                                      {tag.name}
                                    </button>
                                  ))}
                                </div>
                              )}
                            </div>
                          </>
                        );
                      })()}
                    </div>
                  </div>

                  {/* Steam Action Bar */}
                  {(() => {
                    const sizeText =
                      selectedWork.fileSize ||
                      (progressMap[selectedWork.workId]?.totalBytes
                        ? formatFileBytes(progressMap[selectedWork.workId].totalBytes)
                        : '');
                    const isOfficialId = /^[RVB]J\d{6,9}$/i.test(selectedWork.workId);
                    const isMedia = isMediaBrowserWork(selectedWork);
                    const isBusyTransfer =
                      selectedWork.status === 'downloading' || selectedWork.status === 'extracting';
                    const renderProgressActionButton = (work: WorkRecord) => {
                      const dlProg = progressMap[work.workId];
                      const isExtracting =
                        work.status === 'extracting' || dlProg?.stage === 'extracting';
                      const isPaused = Boolean(!isExtracting && dlProg?.paused);
                      const hasStartedTransfer = Boolean(
                        dlProg?.paused ||
                          (typeof dlProg?.receivedBytes === 'number' && dlProg.receivedBytes > 0) ||
                          (typeof dlProg?.percent === 'number' && dlProg.percent > 0)
                      );
                      const canTogglePause =
                        !isExtracting &&
                        work.status === 'downloading' &&
                        dlProg?.stage === 'downloading' &&
                        hasStartedTransfer;
                      const isPreparing = !isExtracting && work.status === 'downloading' && !canTogglePause;
                      const rawPct =
                        typeof dlProg?.percent === 'number' && Number.isFinite(dlProg.percent)
                          ? dlProg.percent
                          : 0;
                      const pct = Math.max(0, Math.min(100, Math.round(rawPct)));
                      const pctText = pct > 0 ? ` (${pct}%)` : '';
                      const handleCancelClick = async () => {
                        await window.dlsiteApi.cancelDownload(work.workId);
                        showToast('已取消下载');
                      };
                      const labelNode = isExtracting ? (
                        <>
                          <Loader2 size={15} className="spin" />
                          <span>{pct > 0 ? `解压中 (${pct}%)` : '解压中...'}</span>
                        </>
                      ) : canTogglePause ? (
                        isPaused ? (
                          <>
                            <Play size={15} />
                            <span>继续下载{pctText}</span>
                          </>
                        ) : (
                          <>
                            <Pause size={15} />
                            <span>暂停下载{pctText}</span>
                          </>
                        )
                      ) : (
                        <>
                          <span className="action-prep-default">
                            <Loader2 size={15} className="spin" />
                            <span>准备下载...</span>
                          </span>
                          <span className="action-prep-hover">
                            <X size={15} />
                            <span>取消下载</span>
                          </span>
                        </>
                      );
                      const fillPct = isExtracting ? pct : canTogglePause ? pct : 0;
                      return (
                        <div className="action-progress-group">
                          <button
                            type="button"
                            className={`btn action-progress-btn${isExtracting ? ' is-extracting' : ''}${isPaused ? ' is-paused' : ''}${isPreparing ? ' is-preparing' : ''}${isExtracting && pct === 0 ? ' is-indeterminate' : ''}`}
                            disabled={isExtracting}
                            onClick={
                              isPreparing
                                ? () => void handleCancelClick()
                                : canTogglePause
                                  ? async () => {
                                      if (isPaused) {
                                        await window.dlsiteApi.resumeDownload(work.workId);
                                      } else {
                                        await window.dlsiteApi.pauseDownload(work.workId);
                                      }
                                    }
                                  : undefined
                            }
                          >
                            <span className="action-progress-layer action-progress-base">
                              {labelNode}
                            </span>
                            <span
                              className="action-progress-layer action-progress-fill"
                              aria-hidden="true"
                              style={{ clipPath: `inset(0 ${100 - fillPct}% 0 0)` }}
                            >
                              {labelNode}
                            </span>
                          </button>
                          {canTogglePause && (
                            <button
                              type="button"
                              className="btn action-cancel-dl-btn"
                              aria-label="取消下载"
                              onClick={() => void handleCancelClick()}
                            >
                              <X size={16} />
                            </button>
                          )}
                        </div>
                      );
                    };
                    return (
                      <div className="action-strip steam-action-strip">
                        <div className="action-strip-left">
                          {selectedDlcParent ? (
                            <>
                              {selectedWork.status === 'downloading' ||
                              selectedWork.status === 'extracting' ? (
                                renderProgressActionButton(selectedWork)
                              ) : (
                                <button
                                  className="btn btn-primary action-install-btn"
                                  onClick={async () => {
                                    showToast(`正在安装 DLC 到《${selectedDlcParent.title}》...`);
                                    const res = await window.dlsiteApi.installDlcIntoBase(
                                      selectedWork.workId,
                                      selectedDlcParent.workId
                                    );
                                    showToast(res.message);
                                  }}
                                >
                                  <Download size={15} />{' '}
                                  {selectedWork.status === 'installed'
                                    ? '重新安装 DLC'
                                    : '下载并安装到本体'}
                                </button>
                              )}
                              {selectedDlcParent.status === 'installed' &&
                                (runningWorkIds.has(selectedDlcParent.workId.toUpperCase()) ? (
                                  <button
                                    className="btn btn-stop"
                                    disabled={stoppingWorkId === selectedDlcParent.workId.toUpperCase()}
                                    onClick={() => void handleStopWork(selectedDlcParent)}
                                  >
                                    {stoppingWorkId === selectedDlcParent.workId.toUpperCase() ? (
                                      <>
                                        <Loader2 size={15} className="spin" /> 正在停止...
                                      </>
                                    ) : (
                                      <>
                                        <X size={17} strokeWidth={2.6} /> 停止本体
                                      </>
                                    )}
                                  </button>
                                ) : (
                                  <button
                                    className="btn btn-play"
                                    onClick={() => handleLaunch(selectedDlcParent)}
                                  >
                                    <Play size={16} /> 启动本体游戏
                                  </button>
                                ))}
                              <button
                                className="btn btn-secondary"
                                onClick={() => setSelectedWorkId(selectedDlcParent.workId)}
                              >
                                前往本体
                              </button>
                            </>
                          ) : selectedWork.status === 'installed' ? (
                            runningWorkIds.has(selectedWork.workId.toUpperCase()) ? (
                              <button
                                className="btn btn-stop"
                                disabled={stoppingWorkId === selectedWork.workId.toUpperCase()}
                                onClick={() => void handleStopWork(selectedWork)}
                              >
                                {stoppingWorkId === selectedWork.workId.toUpperCase() ? (
                                  <>
                                    <Loader2 size={15} className="spin" /> 正在停止...
                                  </>
                                ) : (
                                  <>
                                    <X size={17} strokeWidth={2.6} /> 停止
                                  </>
                                )}
                              </button>
                            ) : (
                              <button
                                className="btn btn-play"
                                onClick={() => handleLaunch(selectedWork)}
                              >
                                <Play size={16} />{' '}
                                {selectedWork.workType === 'game' ? '开始游戏' : '打开目录'}
                              </button>
                            )
                          ) : selectedWork.status === 'downloading' ||
                            selectedWork.status === 'extracting' ? (
                            renderProgressActionButton(selectedWork)
                          ) : (
                            <button
                              className="btn btn-primary action-install-btn"
                              onClick={() => handleInstallOrUpdate(selectedWork, false)}
                            >
                              <Download size={15} /> 下载
                            </button>
                          )}

                          {/* Compact uninstall button + subtle file size right after Play/Install */}
                          {selectedWork.status === 'installed' && !selectedDlcParent && (
                            <div className="action-uninstall-stack">
                              <button
                                type="button"
                                className="btn btn-danger action-uninstall-sm"
                                onClick={() => {
                                  setDeleteSavesChecked(false);
                                  setUninstallTarget(selectedWork);
                                }}
                              >
                                <Trash2 size={12} /> 卸载
                              </button>
                              {sizeText && <span className="action-uninstall-size">{sizeText}</span>}
                            </div>
                          )}

                          {/* Steam-style inline stats: Space Required (when not installed), Last Played, Play Time */}
                          <div className="action-steam-stats">
                            {selectedWork.status !== 'installed' && sizeText && (
                              <div className="steam-stat-item">
                                <span className="steam-stat-label">需要的空间</span>
                                <span className="steam-stat-value">{sizeText}</span>
                              </div>
                            )}
                            <div className="steam-stat-item">
                              <span className="steam-stat-label">最后运行日期</span>
                              <span className="steam-stat-value">
                                {formatLastPlayedLabel(selectedWork.lastPlayedAt)}
                              </span>
                            </div>
                            {!isMedia && (
                              <div className="steam-stat-item">
                                <span className="steam-stat-label">游戏时间</span>
                                <span className="steam-stat-value">
                                  {formatPlayTime(selectedWork.playTimeSec)}
                                </span>
                              </div>
                            )}
                          </div>
                        </div>

                        <div className="action-strip-right">
                          {selectedWork.workType === 'game' &&
                            selectedWork.status === 'installed' &&
                            !selectedDlcParent &&
                            unityDemosaicStatus?.isUnity && (
                              <button
                                type="button"
                                className={`btn btn-secondary action-right-btn action-demosaic-btn ${
                                  unityDemosaicStatus.dynamicEnabled ||
                                  unityDemosaicStatus.staticPatched
                                    ? 'active'
                                    : ''
                                }`}
                                onClick={() => setUnityDemosaicModalOpen(true)}
                              >
                                <Sparkles size={13} /> 去码
                                {(unityDemosaicStatus.dynamicEnabled ||
                                  unityDemosaicStatus.staticPatched) && (
                                  <span className="demosaic-active-dot" />
                                )}
                              </button>
                            )}

                          {selectedWork.workType === 'game' && !selectedDlcParent && (
                            <button
                              type="button"
                              role="switch"
                              aria-label="Locale Emulator"
                              aria-checked={Boolean(selectedWork.useLocaleEmulator)}
                              className={`action-le-toggle ${selectedWork.useLocaleEmulator ? 'on' : ''}`}
                              onClick={() => void handleToggleWorkLocaleEmulator(selectedWork)}
                            >
                              <img
                                className="action-le-icon"
                                src={leIconUrl}
                                alt="LE"
                                draggable={false}
                              />
                              <span className="action-le-switch-track">
                                <span className="action-le-switch-thumb" />
                              </span>
                            </button>
                          )}

                          {isOfficialId &&
                            (selectedWork.status === 'installed' &&
                            selectedWork.hasUpdate &&
                            !selectedDlcParent ? (
                              <button
                                type="button"
                                className="btn action-right-btn action-update-btn"
                                onClick={() => handleInstallOrUpdate(selectedWork, false)}
                              >
                                <Download size={13} /> 更新
                              </button>
                            ) : (
                              <button
                                type="button"
                                className="btn btn-secondary action-right-btn"
                                disabled={checkingWorkUpdate || isBusyTransfer}
                                onClick={() => void handleCheckUpdate(selectedWork)}
                              >
                                <RefreshCw size={13} className={checkingWorkUpdate ? 'spin' : ''} />{' '}
                                检查更新
                              </button>
                            ))}

                          <div className="game-manage-wrap" ref={gameManageRef}>
                            <button
                              type="button"
                              aria-label="管理"
                              className={`btn btn-secondary action-gear-btn game-manage-trigger ${gameManageOpen ? 'active' : ''}`}
                              onClick={() => setGameManageOpen((v) => !v)}
                            >
                              <SettingsIcon size={16} />
                            </button>

                            {gameManageOpen && (
                              <div className="game-manage-popover">
                                <div className="game-manage-section">
                                  <div className="game-manage-heading">
                                    <Gamepad2 size={14} /> 本地文件与安装
                                  </div>
                                  <div className="game-manage-kv">
                                    <span>本地 / 官网版本</span>
                                    <strong>
                                      {selectedWork.installedVersion
                                        ? selectedWork.installedVersion.slice(0, 10)
                                        : '未安装'}{' '}
                                      /{' '}
                                      {selectedWork.remoteUpdatedAt
                                        ? selectedWork.remoteUpdatedAt.slice(0, 10)
                                        : '未知'}
                                    </strong>
                                  </div>
                                  <div className="game-manage-kv">
                                    <span>安装目录</span>
                                    <strong title={selectedWork.installDir || '未安装'}>
                                      {selectedWork.installDir || '未安装'}
                                    </strong>
                                  </div>
                                  {!isMedia && (
                                    <div className="game-manage-kv">
                                      <span>启动程序</span>
                                      <strong title={selectedWork.exePath || '未指定'}>
                                        {selectedWork.exePath || '未指定'}
                                      </strong>
                                    </div>
                                  )}
                                  <div className="game-manage-actions">
                                    {selectedDlcParent ? (
                                      <button
                                        type="button"
                                        className="btn btn-secondary btn-sm"
                                        onClick={async () => {
                                          setGameManageOpen(false);
                                          const file = await window.dlsiteApi.pickFile(
                                            '选择本地 DLC 压缩包',
                                            [{ name: '压缩包', extensions: ['zip', '7z', 'rar', 'exe'] }]
                                          );
                                          if (!file) return;
                                          const res = await window.dlsiteApi.installDlcIntoBase(
                                            selectedWork.workId,
                                            selectedDlcParent.workId,
                                            file
                                          );
                                          showToast(res.message);
                                        }}
                                      >
                                        <Download size={13} /> 导入本地 DLC 包
                                      </button>
                                    ) : (
                                      <button
                                        type="button"
                                        className="btn btn-secondary btn-sm"
                                        onClick={() => {
                                          setGameManageOpen(false);
                                          void handleInstallOrUpdate(selectedWork, true);
                                        }}
                                      >
                                        <Download size={13} /> 导入本地压缩包安装/更新
                                      </button>
                                    )}
                                    {isOfficialId && selectedWork.hasUpdate && (
                                      <button
                                        type="button"
                                        className="btn btn-secondary btn-sm"
                                        disabled={checkingWorkUpdate}
                                        onClick={() => {
                                          setGameManageOpen(false);
                                          void handleCheckUpdate(selectedWork);
                                        }}
                                      >
                                        <RefreshCw
                                          size={13}
                                          className={checkingWorkUpdate ? 'spin' : ''}
                                        />{' '}
                                        重新检查更新
                                      </button>
                                    )}
                                    {!isMedia && (
                                      <button
                                        type="button"
                                        className="btn btn-secondary btn-sm"
                                        onClick={() => {
                                          setGameManageOpen(false);
                                          void handlePickExe(selectedWork);
                                        }}
                                      >
                                        指定启动程序 (.exe)
                                      </button>
                                    )}
                                    {selectedWork.installDir && (
                                      <button
                                        type="button"
                                        className="btn btn-secondary btn-sm"
                                        onClick={() => window.dlsiteApi.openPath(selectedWork.installDir)}
                                      >
                                        <FolderOpen size={13} /> 打开本地目录
                                      </button>
                                    )}
                                    {!isMedia && (
                                      <button
                                        type="button"
                                        className="btn btn-secondary btn-sm"
                                        onClick={async () => {
                                          const dir = await window.dlsiteApi.pickFolder(
                                            '选择另一个版本的游戏文件夹'
                                          );
                                          if (!dir) return;
                                          try {
                                            await window.dlsiteApi.addWorkVersion(
                                              selectedWork.workId,
                                              dir
                                            );
                                            showToast('已添加新版本目录并切换为当前版本');
                                          } catch (err) {
                                            showToast(
                                              err instanceof Error ? err.message : String(err)
                                            );
                                          }
                                        }}
                                      >
                                        <Plus size={13} /> 添加其他版本目录
                                      </button>
                                    )}
                                    {!isMedia &&
                                      selectedWork.status === 'installed' &&
                                      unityDemosaicStatus?.isUnity && (
                                        <button
                                          type="button"
                                          className="btn btn-secondary btn-sm"
                                          onClick={() => {
                                            setGameManageOpen(false);
                                            setUnityDemosaicModalOpen(true);
                                          }}
                                        >
                                          <Sparkles size={13} /> Unity 去马赛克
                                          {unityDemosaicStatus.dynamicEnabled
                                            ? '（动态已启用）'
                                            : unityDemosaicStatus.staticPatched
                                              ? '（静态已修补）'
                                              : ''}
                                        </button>
                                      )}
                                    {!isMedia && selectedWork.status === 'installed' && (
                                      <button
                                        type="button"
                                        className="btn btn-secondary btn-sm"
                                        onClick={async () => {
                                          setGameManageOpen(false);
                                          const file = await window.dlsiteApi.pickFile(
                                            '选择本地补丁 / DLC 压缩包',
                                            [{ name: '压缩包', extensions: ['zip', '7z', 'rar', 'exe'] }]
                                          );
                                          if (!file) return;
                                          const res = await window.dlsiteApi.applyPatchToWork(
                                            selectedWork.workId,
                                            file
                                          );
                                          showToast(res.message);
                                        }}
                                      >
                                        <Download size={13} /> 安装本地补丁/DLC
                                      </button>
                                    )}
                                  </div>
                                  {!isMedia &&
                                    selectedWork.versions &&
                                    selectedWork.versions.length > 0 && (
                                      <div className="version-slot-list">
                                        {selectedWork.versions.map((ver) => {
                                          const isActive =
                                            ver.installDir.toLowerCase() ===
                                            (selectedWork.installDir || '').toLowerCase();
                                          return (
                                            <div
                                              key={ver.id}
                                              className={`version-slot-row ${isActive ? 'active' : ''}`}
                                            >
                                              <button
                                                type="button"
                                                className="version-slot-pick"
                                                title={ver.installDir}
                                                onClick={async () => {
                                                  await window.dlsiteApi.switchWorkVersion(
                                                    selectedWork.workId,
                                                    ver.id
                                                  );
                                                  showToast(`已切换版本：${ver.label}`);
                                                }}
                                              >
                                                <span>{ver.label}</span>
                                                {isActive && (
                                                  <span className="version-slot-badge">当前</span>
                                                )}
                                              </button>
                                              {selectedWork.versions &&
                                                selectedWork.versions.length > 1 && (
                                                  <button
                                                    type="button"
                                                    className="version-slot-del"
                                                    title="从版本列表移除（不删文件）"
                                                    onClick={() =>
                                                      void window.dlsiteApi.removeWorkVersion(
                                                        selectedWork.workId,
                                                        ver.id
                                                      )
                                                    }
                                                  >
                                                    <X size={12} />
                                                  </button>
                                                )}
                                            </div>
                                          );
                                        })}
                                      </div>
                                    )}
                                </div>

                                {!isMedia && (
                                  <div className="game-manage-section">
                                    <div className="game-manage-heading">
                                      <Save size={14} /> 独立存档仓库
                                    </div>
                                    <div className="game-manage-kv">
                                      <span>识别引擎</span>
                                      <strong>
                                        {ENGINE_LABELS[
                                          vaultInfo?.detectedEngine || selectedWork.saveEngine
                                        ]}
                                      </strong>
                                    </div>
                                    <div className="game-manage-kv">
                                      <span>仓库状态</span>
                                      <strong>
                                        {vaultInfo?.hasVaultFiles
                                          ? `${vaultInfo.fileCount} 个文件 (${formatBytes(vaultInfo.totalBytes)})`
                                          : '暂无备份'}
                                      </strong>
                                    </div>
                                    <div className="game-manage-actions">
                                      <button
                                        type="button"
                                        className="btn btn-secondary btn-sm"
                                        onClick={async () => {
                                          const res = await window.dlsiteApi.syncSavesToVault(
                                            selectedWork.workId
                                          );
                                          const info = await window.dlsiteApi.getSaveVaultInfo(
                                            selectedWork.workId
                                          );
                                          setVaultInfo(info);
                                          showToast(res.message);
                                        }}
                                      >
                                        立即备份
                                      </button>
                                      <button
                                        type="button"
                                        className="btn btn-secondary btn-sm"
                                        onClick={async () => {
                                          const res = await window.dlsiteApi.restoreSavesFromVault(
                                            selectedWork.workId
                                          );
                                          showToast(res.message);
                                        }}
                                      >
                                        恢复存档
                                      </button>
                                      <button
                                        type="button"
                                        className="btn btn-secondary btn-sm"
                                        onClick={() => {
                                          setGameManageOpen(false);
                                          void handlePickSaveFolder(selectedWork);
                                        }}
                                      >
                                        绑定存档目录
                                      </button>
                                      {vaultInfo?.vaultPath && (
                                        <button
                                          type="button"
                                          className="btn btn-secondary btn-sm"
                                          onClick={() =>
                                            window.dlsiteApi.openPath(vaultInfo.vaultPath)
                                          }
                                        >
                                          <FolderOpen size={13} /> 打开仓库
                                        </button>
                                      )}
                                    </div>
                                  </div>
                                )}

                                {!isMedia && (
                                  <div className="game-manage-section">
                                    <div className="game-manage-heading">
                                      <KeyRound size={14} />{' '}
                                      {selectedWork.detailMeta?.drmKind === 'playdrm'
                                        ? 'PlayDRM 密匙'
                                        : '激活码与ソフト電池'}
                                    </div>
                                    {selectedWork.detailMeta?.serialKey && !editingSerialKey && (
                                      <>
                                        <div className="serial-key-box">
                                          <code className="serial-key-text">
                                            {showSerialPlain
                                              ? selectedWork.detailMeta.serialKey
                                              : maskSerialKey(selectedWork.detailMeta.serialKey)}
                                          </code>
                                          <div className="serial-key-icons">
                                            <button
                                              type="button"
                                              className="serial-key-icon-btn"
                                              onClick={() => setShowSerialPlain((v) => !v)}
                                            >
                                              {showSerialPlain ? (
                                                <EyeOff size={13} />
                                              ) : (
                                                <Eye size={13} />
                                              )}
                                            </button>
                                            <button
                                              type="button"
                                              className="serial-key-icon-btn"
                                              onClick={async () => {
                                                try {
                                                  await navigator.clipboard.writeText(
                                                    selectedWork.detailMeta?.serialKey || ''
                                                  );
                                                  showToast('已复制激活码');
                                                } catch {
                                                  showToast('复制失败');
                                                }
                                              }}
                                            >
                                              <Copy size={13} />
                                            </button>
                                          </div>
                                        </div>
                                        <label className="serial-done-check">
                                          <input
                                            type="checkbox"
                                            checked={Boolean(
                                              selectedWork.detailMeta?.activationDone
                                            )}
                                            onChange={async (e) => {
                                              const res =
                                                await window.dlsiteApi.saveWorkActivationKey(
                                                  selectedWork.workId,
                                                  { activationDone: e.target.checked }
                                                );
                                              if (res.message) showToast(res.message);
                                            }}
                                          />
                                          <span>已激活（启动不再自动复制）</span>
                                        </label>
                                      </>
                                    )}
                                    {editingSerialKey && (
                                      <div className="serial-key-edit-row">
                                        <input
                                          className="text-input serial-key-input"
                                          placeholder="输入16位密匙 / 20位充电番号"
                                          value={serialKeyDraft}
                                          onChange={(e) => setSerialKeyDraft(e.target.value)}
                                          autoFocus
                                        />
                                        <button
                                          type="button"
                                          className="btn btn-primary btn-sm"
                                          onClick={async () => {
                                            const res =
                                              await window.dlsiteApi.saveWorkActivationKey(
                                                selectedWork.workId,
                                                { serialKey: serialKeyDraft }
                                              );
                                            setEditingSerialKey(false);
                                            if (res.message) showToast(res.message);
                                          }}
                                        >
                                          保存
                                        </button>
                                        <button
                                          type="button"
                                          className="btn btn-secondary btn-sm"
                                          onClick={() => setEditingSerialKey(false)}
                                        >
                                          取消
                                        </button>
                                      </div>
                                    )}
                                    <div className="game-manage-actions">
                                      {/^[RVB]J\d{6,9}$/i.test(selectedWork.workId) && (
                                        <button
                                          type="button"
                                          className="btn btn-secondary btn-sm"
                                          disabled={fetchingActivationKey}
                                          onClick={async () => {
                                            setFetchingActivationKey(true);
                                            try {
                                              const res =
                                                await window.dlsiteApi.fetchWorkActivationKey(
                                                  selectedWork.workId,
                                                  true
                                                );
                                              if (res.ok && res.serialKey) {
                                                try {
                                                  await navigator.clipboard.writeText(res.serialKey);
                                                } catch {
                                                  // ignore
                                                }
                                                showToast('已获取并复制激活码');
                                              } else if (res.message) {
                                                showToast(res.message);
                                              }
                                            } finally {
                                              setFetchingActivationKey(false);
                                            }
                                          }}
                                        >
                                          <RefreshCw
                                            size={12}
                                            className={fetchingActivationKey ? 'spin' : ''}
                                          />{' '}
                                          {fetchingActivationKey ? '获取中...' : '从官网获取'}
                                        </button>
                                      )}
                                      {!editingSerialKey && (
                                        <button
                                          type="button"
                                          className="btn btn-secondary btn-sm"
                                          onClick={() => {
                                            setSerialKeyDraft(
                                              selectedWork.detailMeta?.serialKey || ''
                                            );
                                            setEditingSerialKey(true);
                                          }}
                                        >
                                          <Pencil size={12} />{' '}
                                          {selectedWork.detailMeta?.serialKey ? '修改' : '手动填写'}
                                        </button>
                                      )}
                                      {/^[RVB]J\d{6,9}$/i.test(selectedWork.workId) && (
                                        <button
                                          type="button"
                                          className="btn btn-secondary btn-sm"
                                          onClick={() => {
                                            const siteSlug = selectedWork.workId
                                              .toUpperCase()
                                              .startsWith('VJ')
                                              ? 'pro'
                                              : 'maniax';
                                            void window.dlsiteApi.openExternal(
                                              `https://www.dlsite.com/${siteSlug}/mypage/userbuy/=/type/all/start/all`
                                            );
                                          }}
                                        >
                                          <ExternalLink size={12} /> 官网已购页
                                        </button>
                                      )}
                                      {selectedWork.detailMeta?.drmKind !== 'playdrm' &&
                                        (selectedWork.detailMeta?.requiresSoftDenchi ||
                                          selectedWork.detailMeta?.drmKind === 'softdenchi') &&
                                        softDenchiStatus &&
                                        (!softDenchiStatus.installed ? (
                                          <button
                                            type="button"
                                            className="btn btn-primary btn-sm"
                                            disabled={installingSoftDenchi}
                                            onClick={() => void handleInstallSoftDenchi()}
                                          >
                                            <BatteryCharging size={12} />{' '}
                                            {installingSoftDenchi
                                              ? '正在安装...'
                                              : '一键安装ソフト電池'}
                                          </button>
                                        ) : softDenchiStatus.meterPath ? (
                                          <button
                                            type="button"
                                            className="btn btn-secondary btn-sm"
                                            onClick={async () => {
                                              const res =
                                                await window.dlsiteApi.openSoftDenchiMeter();
                                              showToast(res.message);
                                            }}
                                          >
                                            <BatteryCharging size={12} /> 打开电池表
                                          </button>
                                        ) : null)}
                                    </div>
                                  </div>
                                )}
                              </div>
                            )}
                          </div>
                        </div>
                      </div>
                    );
                  })()}

                  {/* Detail Body: Native Media Explorer & Player for Media vs Updates + Screenshots Hub for Games */}
                  {isMediaBrowserWork(selectedWork) ? (
                    <div className="detail-body detail-body-media">
                      <PlayMediaBrowser
                        work={selectedWork}
                        playPlaylists={playPlaylists}
                        worksById={worksById}
                        onSelectWork={(wid) => {
                          setSelectedWorkId(wid);
                          setLibraryViewMode('detail');
                        }}
                      />

                      {selectedWork.installDir && (
                        <div className="card play-local-strip">
                          <div className="kv-row" style={{ marginBottom: 0 }}>
                            <span className="kv-label">本地已下载目录</span>
                            <span className="kv-val">{selectedWork.installDir}</span>
                          </div>
                          <button
                            className="btn btn-secondary btn-sm"
                            onClick={() => window.dlsiteApi.openPath(selectedWork.installDir)}
                          >
                            <FolderOpen size={13} /> 打开本地目录
                          </button>
                        </div>
                      )}
                    </div>
                  ) : (
                    <div className="detail-body detail-body-game">
                      {gameRecentUpdates.length > 0 && (
                        <section className="game-hub-card game-updates-card">
                          <div className="game-hub-header">
                            <h3 className="game-hub-title">
                              <span className="game-hub-accent" />
                              <Clock size={15} /> 近期更新
                            </h3>
                            <button
                              type="button"
                              className="game-hub-link-btn"
                              onClick={() => handleOpenLibraryWorkDetail(selectedWork)}
                            >
                              查看完整详情 <ChevronRight size={13} />
                            </button>
                          </div>
                          <div className="game-update-list">
                            {gameRecentUpdates.slice(0, 3).map((upd, idx) => (
                              <div key={`${upd.date}-${idx}`} className="game-update-row">
                                <span className="game-update-date">{upd.date}</span>
                                <span className="game-update-note">
                                  {upd.note || '作品文件更新'}
                                  {upd.fileName ? ` · ${upd.fileName}` : ''}
                                </span>
                                {upd.fileSize && <span className="game-update-size">{upd.fileSize}</span>}
                              </div>
                            ))}
                          </div>
                        </section>
                      )}

                      {selectedDlcParent && (
                        <section className="game-hub-card game-dlc-banner">
                          <div className="game-dlc-banner-text">
                            <strong>DLC 扩展内容</strong>
                            <span>
                              此作品属于《{selectedDlcParent.title}》（{selectedDlcParent.workId}
                              ）的扩展包，不能单独启动；点击上方「下载并安装到本体」即可自动合并到本体目录。
                            </span>
                          </div>
                          <div className="game-dlc-banner-actions">
                            <button
                              type="button"
                              className="btn btn-secondary btn-sm"
                              onClick={() => setSelectedWorkId(selectedDlcParent.workId)}
                            >
                              前往本体
                            </button>
                            <button
                              type="button"
                              className="btn btn-secondary btn-sm"
                              onClick={async () => {
                                await window.dlsiteApi.setWorkParent(selectedWork.workId, '__NONE__');
                                showToast('已取消 DLC 关联，恢复为独立作品');
                              }}
                            >
                              取消 DLC 关联
                            </button>
                          </div>
                        </section>
                      )}

                      {!selectedDlcParent && (selectedDlcs.length > 0 || selectedUnownedDlcs.length > 0) && (
                        <section className="game-hub-card game-dlc-card">
                          <div className="game-hub-header">
                            <h3 className="game-hub-title">
                              <span className="game-hub-accent" />
                              <Download size={15} /> DLC / 翻译补丁
                              <span className="game-shots-count">
                                {selectedDlcs.length + selectedUnownedDlcs.length}
                              </span>
                            </h3>
                            <div className="game-dlc-header-actions">
                              <button
                                type="button"
                                className="btn btn-secondary btn-sm"
                                disabled={scanningUnownedDlcs}
                                onClick={() => void handleScanSingleWorkDlcs(selectedWork.workId)}
                              >
                                <RefreshCw size={13} className={scanningUnownedDlcs ? 'spin' : ''} />{' '}
                                {scanningUnownedDlcs ? '检测中...' : '检测未拥有 DLC'}
                              </button>
                              {selectedWork.status === 'installed' && (
                                <button
                                  type="button"
                                  className="btn btn-secondary btn-sm"
                                  onClick={async () => {
                                    const file = await window.dlsiteApi.pickFile('选择本地补丁 / DLC 压缩包', [
                                      { name: '压缩包', extensions: ['zip', '7z', 'rar', 'exe'] }
                                    ]);
                                    if (!file) return;
                                    const res = await window.dlsiteApi.applyPatchToWork(selectedWork.workId, file);
                                    showToast(res.message);
                                  }}
                                >
                                  <Plus size={13} /> 安装本地补丁/DLC
                                </button>
                              )}
                            </div>
                          </div>
                          <div className="game-dlc-list">
                            {selectedDlcs.map((dlc) => {
                              const busyDlc = dlc.status === 'downloading' || dlc.status === 'extracting';
                              return (
                                <div key={dlc.workId} className="game-dlc-row">
                                  {dlc.coverUrl ? (
                                    <img className="game-dlc-thumb" src={dlc.coverUrl} alt={dlc.title} />
                                  ) : (
                                    <div className="game-dlc-thumb" />
                                  )}
                                  <div className="game-dlc-info">
                                    <div className="game-dlc-title">{dlc.title}</div>
                                    <div className="game-dlc-meta">
                                      <span>{dlc.workId}</span>
                                      <span
                                        className={`dl-status-pill ${dlc.status === 'installed' ? 'ok' : ''}`}
                                      >
                                        {dlc.status === 'installed'
                                          ? '已合并到本体'
                                          : busyDlc
                                            ? progressMap[dlc.workId]?.message || '处理中...'
                                            : '未安装'}
                                      </span>
                                    </div>
                                  </div>
                                  <div className="game-dlc-actions">
                                    <button
                                      type="button"
                                      className="btn btn-primary btn-sm"
                                      disabled={busyDlc || selectedWork.status !== 'installed'}
                                      title={
                                        selectedWork.status !== 'installed'
                                          ? '请先安装本体游戏'
                                          : '下载并合并到本体目录'
                                      }
                                      onClick={async () => {
                                        showToast(`正在安装 DLC：${dlc.title}`);
                                        const res = await window.dlsiteApi.installDlcIntoBase(
                                          dlc.workId,
                                          selectedWork.workId
                                        );
                                        showToast(res.message);
                                      }}
                                    >
                                      <Download size={13} />{' '}
                                      {dlc.status === 'installed' ? '重装' : '安装到本体'}
                                    </button>
                                  </div>
                                </div>
                              );
                            })}
                            {selectedUnownedDlcs.map((dlc) => (
                              <div key={dlc.workId} className="game-dlc-row unowned">
                                {dlc.coverUrl ? (
                                  <img className="game-dlc-thumb" src={dlc.coverUrl} alt={dlc.title} />
                                ) : (
                                  <div className="game-dlc-thumb" />
                                )}
                                <div className="game-dlc-info">
                                  <div className="game-dlc-title">{dlc.title}</div>
                                  <div className="game-dlc-meta">
                                    <span>{dlc.workId}</span>
                                    <span className="game-dlc-unowned-pill">未拥有</span>
                                    {dlc.price > 0 && (
                                      <span className="game-dlc-price">
                                        ¥{dlc.price}
                                        {dlc.priceCny ? ` (≈￥${dlc.priceCny})` : ''}
                                      </span>
                                    )}
                                    {dlc.discountRate > 0 && (
                                      <span className="game-dlc-off">-{dlc.discountRate}%</span>
                                    )}
                                  </div>
                                </div>
                                <div className="game-dlc-actions">
                                  <button
                                    type="button"
                                    className="btn btn-secondary btn-sm"
                                    onClick={() => handleOpenUnownedDlcInStore(dlc)}
                                  >
                                    <ExternalLink size={13} /> 前往商店
                                  </button>
                                </div>
                              </div>
                            ))}
                          </div>
                        </section>
                      )}

                      <section className="game-hub-card game-shots-card">
                        <div className="game-hub-header">
                          <h3 className="game-hub-title">
                            <span className="game-hub-accent" />
                            <Camera size={15} /> 游戏截图
                            {gameScreenshots.length > 0 && (
                              <span className="game-shots-count">{gameScreenshots.length}</span>
                            )}
                          </h3>
                          <div className="game-shots-actions">
                            <button
                              type="button"
                              className="btn btn-secondary btn-sm"
                              onClick={() => void handleImportScreenshots(selectedWork)}
                            >
                              <Plus size={13} /> 添加截图
                            </button>
                            <button
                              type="button"
                              className="btn btn-secondary btn-sm"
                              onClick={() => void window.dlsiteApi.openGameScreenshotsDir(selectedWork.workId)}
                            >
                              <FolderOpen size={13} /> 打开截图目录
                            </button>
                          </div>
                        </div>

                        {gameScreenshots.length === 0 ? (
                          <div className="game-shots-empty">
                            <Camera size={28} className="game-shots-empty-icon" />
                            <div className="game-shots-empty-title">还没有游戏截图</div>
                            <div className="game-shots-empty-sub">
                              点击上方「添加截图」导入，或直接把截图放进该游戏的截图目录（也会自动读取游戏目录内的 screenshots 文件夹）
                            </div>
                          </div>
                        ) : (
                          <div className="game-shots-grid">
                            {gameScreenshots.map((shot, idx) => (
                              <div
                                key={shot.id}
                                className="game-shot-item"
                                onClick={() => setLightboxShotIdx(idx)}
                                title={shot.name}
                              >
                                <img
                                  className="game-shot-img"
                                  src={shot.url}
                                  alt={shot.name}
                                  loading="lazy"
                                />
                                <div className="game-shot-overlay">
                                  <span className="game-shot-date">
                                    {new Date(shot.mtimeMs).toLocaleDateString('zh-CN')}
                                  </span>
                                  {shot.source === 'vault' && (
                                    <button
                                      type="button"
                                      className="game-shot-del"
                                      title="删除截图"
                                      onClick={(e) => {
                                        e.stopPropagation();
                                        void handleDeleteScreenshot(selectedWork, shot);
                                      }}
                                    >
                                      <Trash2 size={12} />
                                    </button>
                                  )}
                                </div>
                              </div>
                            ))}
                          </div>
                        )}
                      </section>

                      {lightboxShotIdx !== null && gameScreenshots[lightboxShotIdx] && (
                        <div
                          className="game-shot-lightbox"
                          onClick={() => setLightboxShotIdx(null)}
                        >
                          <div
                            className="game-shot-lightbox-inner"
                            onClick={(e) => e.stopPropagation()}
                          >
                            <button
                              type="button"
                              className="game-shot-lb-close"
                              onClick={() => setLightboxShotIdx(null)}
                              title="关闭预览 (ESC)"
                            >
                              <X size={18} />
                            </button>
                            {gameScreenshots.length > 1 && (
                              <>
                                <button
                                  type="button"
                                  className="game-shot-lb-nav prev"
                                  onClick={() =>
                                    setLightboxShotIdx(
                                      (lightboxShotIdx - 1 + gameScreenshots.length) % gameScreenshots.length
                                    )
                                  }
                                  title="上一张"
                                >
                                  <ChevronLeft size={22} />
                                </button>
                                <button
                                  type="button"
                                  className="game-shot-lb-nav next"
                                  onClick={() =>
                                    setLightboxShotIdx((lightboxShotIdx + 1) % gameScreenshots.length)
                                  }
                                  title="下一张"
                                >
                                  <ChevronRight size={22} />
                                </button>
                              </>
                            )}
                            <img
                              className="game-shot-lb-img"
                              src={gameScreenshots[lightboxShotIdx].url}
                              alt={gameScreenshots[lightboxShotIdx].name}
                            />
                            <div className="game-shot-lb-caption">
                              <span>{gameScreenshots[lightboxShotIdx].name}</span>
                              <span>
                                {lightboxShotIdx + 1} / {gameScreenshots.length} ·{' '}
                                {new Date(gameScreenshots[lightboxShotIdx].mtimeMs).toLocaleString('zh-CN')}
                              </span>
                            </div>
                          </div>
                        </div>
                      )}
                    </div>
                  )}
                </>
              )}
            </div>
          </section>
        )}

        {/* 4. WISHLIST TAB (keep-alive once opened so switching tabs never reloads) */}
        {mountedCollections.wishlist && (
          <section
            className="official-web-pane"
            style={{ display: activeTab === 'wishlist' ? 'flex' : 'none' }}
          >
            <CollectionView
              kind="wishlist"
              subTab={wishlistSubTab}
              onChangeSubTab={setWishlistSubTab}
              locale={settings?.locale}
              syncToken={wishlistSyncToken}
              onOpenLibraryWork={(id) => {
                setActiveTab('library', id);
              }}
              onOpenStoreWork={(work) => {
                navigateStore({ kind: 'work', work });
              }}
              onOpenStoreCircle={(makerId, circleName) => {
                navigateStore({ kind: 'circle', makerId, circleName });
              }}
              onOpenStoreSearch={(query) => {
                navigateStore({ kind: 'search', query });
              }}
              onNotify={showToast}
              onWishlistSaleCountChange={setWishlistSaleCount}
              onWishlistMutated={() => setStoreFlagsSyncToken((t) => t + 1)}
              onCartMutated={() => {
                setStoreFlagsSyncToken((t) => t + 1);
              }}
            />
          </section>
        )}

        {/* 5. CART TAB (keep-alive once opened so switching tabs never reloads) */}
        {mountedCollections.cart && (
          <section
            className="official-web-pane"
            style={{ display: activeTab === 'cart' ? 'flex' : 'none' }}
          >
            <CollectionView
              kind="cart"
              isActive={activeTab === 'cart'}
              locale={settings?.locale}
              r18Enabled={effectiveR18}
              syncToken={cartSyncToken}
              onOpenLibraryWork={(id) => {
                setActiveTab('library', id);
              }}
              onOpenStoreWork={(work) => {
                navigateStore({ kind: 'work', work });
              }}
              onNotify={showToast}
              onCartMutated={() => {
                setStoreFlagsSyncToken((t) => t + 1);
              }}
              onCheckoutComplete={() => {
                window.dlsiteApi.getUserProfile().then(setUserProfile).catch(() => {});
                window.dlsiteApi.fetchOwnedCoupons(true).then(setOwnedCoupons).catch(() => {});
                window.dlsiteApi
                  .syncOwnedLibrary()
                  .then(() => refreshLibrary())
                  .catch(() => {});
                setWishlistSyncToken((t) => t + 1);
                setCartSyncToken((t) => t + 1);
                setStoreFlagsSyncToken((t) => t + 1);
                if (!mountedCollections.wishlist) {
                  refreshWishlistSaleCountBg(true);
                }
              }}
            />
          </section>
        )}

        {/* SETTINGS TAB — Organized 2-Column Preferences Layout */}
        {activeTab === 'settings' && settings && (() => {
          const currentThemePref: AppTheme = settings.theme || 'light';
          const excludedCount = (settings.excludedTags || []).length;
          const navItems: Array<{
            key: 'appearance' | 'content' | 'storage' | 'tools' | 'network' | 'about';
            label: string;
            icon: React.ReactNode;
            badge?: string;
            dot?: boolean;
          }> = [
            {
              key: 'appearance',
              label: '外观与显示',
              icon: <Palette size={15} />,
              badge: resolvedTheme === 'dark' ? '黑夜' : '浅色'
            },
            {
              key: 'content',
              label: '内容与过滤',
              icon: <Shield size={15} />,
              badge: excludedCount > 0 ? `${excludedCount}` : undefined
            },
            {
              key: 'storage',
              label: '目录与存储',
              icon: <HardDrive size={15} />
            },
            {
              key: 'tools',
              label: '运行与工具',
              icon: <Gamepad2 size={15} />
            },
            {
              key: 'network',
              label: '网络与代理',
              icon: <Globe size={15} />,
              badge: settings.proxyEnabled ? '已启用' : undefined
            },
            {
              key: 'about',
              label: '关于与更新',
              icon: <RefreshCw size={15} />,
              dot: hasAppUpdateAvailable
            }
          ];

          return (
            <section className="settings-shell">
              <aside className="settings-sidebar">
                <div className="settings-sidebar-head">
                  <div className="settings-sidebar-title">偏好设置</div>
                  <div className="settings-sidebar-sub">DLbox v{appVersion || '0.4.1'}</div>
                </div>
                <nav className="settings-nav">
                  {navItems.map((item) => (
                    <button
                      key={item.key}
                      type="button"
                      className={`settings-nav-item ${settingsSection === item.key ? 'active' : ''}`}
                      onClick={() => setSettingsSection(item.key)}
                    >
                      <span className="settings-nav-icon">{item.icon}</span>
                      <span className="settings-nav-label">{item.label}</span>
                      {item.badge && <span className="settings-nav-badge">{item.badge}</span>}
                      {item.dot && <span className="settings-nav-dot" aria-label="有新版本" />}
                    </button>
                  ))}
                </nav>
              </aside>

              <div className="settings-content">
                <div className="settings-panel-inner">
                  {settingsSection === 'appearance' && (
                    <>
                      <div className="settings-panel-header">
                        <h2>外观与显示</h2>
                        <p>切换界面明暗风格与 DLsite 显示语言地区</p>
                      </div>

                      <div className="card settings-card">
                        <div className="settings-card-head">
                          <h3 className="card-title">
                            <Palette size={16} /> 主题风格
                          </h3>
                          <span className="settings-card-hint">顶栏左侧也支持一键快速切换白天 / 黑夜</span>
                        </div>
                        <div className="theme-picker-grid">
                          {(
                            [
                              {
                                value: 'light',
                                title: '浅色模式',
                                desc: '清爽明亮的日间配色',
                                icon: <Sun size={15} />,
                                previewClass: 'preview-light'
                              },
                              {
                                value: 'dark',
                                title: '黑夜模式',
                                desc: '柔和护眼的深海石墨暗色',
                                icon: <Moon size={15} />,
                                previewClass: 'preview-dark'
                              },
                              {
                                value: 'system',
                                title: '跟随系统',
                                desc: '自动同步 Windows 明暗模式',
                                icon: <Monitor size={15} />,
                                previewClass: 'preview-system'
                              }
                            ] as const
                          ).map((opt) => {
                            const active = currentThemePref === opt.value;
                            return (
                              <button
                                key={opt.value}
                                type="button"
                                className={`theme-picker-card ${active ? 'active' : ''}`}
                                onClick={(e) => {
                                  const rect = e.currentTarget.getBoundingClientRect();
                                  const origin = {
                                    x: Math.round(e.clientX || rect.left + rect.width / 2),
                                    y: Math.round(e.clientY || rect.top + rect.height / 2)
                                  };
                                  applyThemeWithTransition(opt.value, origin, {
                                    persist: true,
                                    toastText: `已切换为${opt.title}`
                                  });
                                }}
                              >
                                <div className={`theme-preview-box ${opt.previewClass}`}>
                                  <div className="theme-preview-top" />
                                  <div className="theme-preview-body">
                                    <div className="theme-preview-side" />
                                    <div className="theme-preview-main">
                                      <span className="theme-preview-bar" />
                                      <div className="theme-preview-cards">
                                        <span />
                                        <span />
                                      </div>
                                    </div>
                                  </div>
                                </div>
                                <div className="theme-picker-meta">
                                  <div className="theme-picker-title">
                                    {opt.icon}
                                    <span>{opt.title}</span>
                                  </div>
                                  <div className="theme-picker-desc">{opt.desc}</div>
                                </div>
                              </button>
                            );
                          })}
                        </div>
                      </div>

                      <div className="card settings-card">
                        <div className="settings-card-head">
                          <h3 className="card-title">
                            <Languages size={16} /> 语言与地区
                          </h3>
                        </div>
                        <div className="settings-row">
                          <div className="settings-row-info">
                            <div className="settings-row-title">界面与商店显示语言</div>
                            <div className="settings-row-desc">
                              影响商店界面语言、分类标签以及价格币种（简体中文下自动展示人民币价）
                            </div>
                          </div>
                          <select
                            className="text-input settings-select-sm"
                            value={settings.locale}
                            onChange={(e) => handleSaveSettings({ locale: e.target.value as AppLocale })}
                          >
                            <option value="zh-cn">简体中文 (中国大陆 · RMB)</option>
                            <option value="zh-tw">繁體中文 (台灣 / 香港)</option>
                            <option value="ja-jp">日本語 (日本 · JPY)</option>
                            <option value="en-us">English (Global)</option>
                          </select>
                        </div>
                      </div>
                    </>
                  )}

                  {settingsSection === 'content' && (
                    <>
                      <div className="settings-panel-header">
                        <h2>内容与过滤</h2>
                        <p>管理 R18 分区显示与全局自动隐藏的排除标签</p>
                      </div>

                      <div className="card settings-card">
                        <div className="settings-row">
                          <div className="settings-row-info">
                            <div className="settings-row-title">
                              <Store size={15} style={{ verticalAlign: -2, marginRight: 6 }} />
                              显示 R18 / 成人同人内容
                            </div>
                            <div className="settings-row-desc">
                              同时作用于商店分区楼层与 Ci-en 创作者页面；关闭后自动切换至全年龄专区
                            </div>
                          </div>
                          <label className="settings-switch">
                            <input
                              type="checkbox"
                              checked={settings.r18Enabled}
                              onChange={(e) => handleSaveSettings({ r18Enabled: e.target.checked })}
                            />
                            <span className="settings-switch-track" />
                          </label>
                        </div>
                      </div>

                      <ExcludedTagsSetting
                        excludedTags={settings.excludedTags || []}
                        r18Enabled={settings.r18Enabled}
                        locale={settings.locale}
                        onChange={async (next) => {
                          setSettings((prev) => (prev ? { ...prev, excludedTags: next } : prev));
                          await handleSaveSettings({ excludedTags: next }, true);
                          setStoreReloadToken((t) => t + 1);
                        }}
                        onNotify={showToast}
                      />
                    </>
                  )}

                  {settingsSection === 'storage' && (
                    <>
                      <div className="settings-panel-header">
                        <h2>目录与存储</h2>
                        <p>配置作品下载安装路径以及独立存档备份仓库</p>
                      </div>

                      <div className="card settings-card">
                        <h3 className="card-title">
                          <HardDrive size={16} /> 作品与存档路径
                        </h3>

                        <div className="settings-field-block">
                          <div className="settings-row-title">游戏统一安装目录</div>
                          <div className="settings-row-desc">
                            从 DLsite 下载解压的作品默认安装到此处，也支持扫描该目录自动入库
                          </div>
                          <div className="input-row">
                            <input className="text-input" value={settings.gamesDir} readOnly />
                            <button
                              type="button"
                              className="btn btn-secondary"
                              onClick={async () => {
                                const dir = await window.dlsiteApi.pickFolder('选择游戏安装目录');
                                if (dir) handleSaveSettings({ gamesDir: dir });
                              }}
                            >
                              浏览
                            </button>
                            <button
                              type="button"
                              className="btn btn-secondary"
                              onClick={() => void window.dlsiteApi.openPath(settings.gamesDir)}
                              title="在资源管理器中打开"
                            >
                              <FolderOpen size={14} /> 打开
                            </button>
                            <button
                              type="button"
                              className="btn btn-primary"
                              onClick={async () => {
                                const res = await window.dlsiteApi.scanLocalLibrary(settings.gamesDir);
                                await refreshLibrary();
                                showToast(res.message);
                              }}
                            >
                              扫描入库
                            </button>
                          </div>
                        </div>

                        <div className="settings-divider" />

                        <div className="settings-field-block">
                          <div className="settings-row-title">独立存档总仓库</div>
                          <div className="settings-row-desc">
                            每次游戏退出会自动将存档备份到此仓库，卸载或重装游戏时默认保留存档不丢失
                          </div>
                          <div className="input-row">
                            <input className="text-input" value={settings.savesDir} readOnly />
                            <button
                              type="button"
                              className="btn btn-secondary"
                              onClick={async () => {
                                const dir = await window.dlsiteApi.pickFolder('选择独立存档仓库目录');
                                if (dir) handleSaveSettings({ savesDir: dir });
                              }}
                            >
                              浏览
                            </button>
                            <button
                              type="button"
                              className="btn btn-secondary"
                              onClick={() => void window.dlsiteApi.openPath(settings.savesDir)}
                              title="在资源管理器中打开"
                            >
                              <FolderOpen size={14} /> 打开
                            </button>
                          </div>
                        </div>
                      </div>
                    </>
                  )}

                  {settingsSection === 'tools' && (
                    <>
                      <div className="settings-panel-header">
                        <h2>运行与工具</h2>
                        <p>管理转区启动工具、压缩包解压程序与ソフト電池运行库</p>
                      </div>

                      <div className="card settings-card">
                        <h3 className="card-title">
                          <Gamepad2 size={16} /> 转区与解压工具
                        </h3>

                        <div className="settings-field-block">
                          <div className="settings-row-title">Locale Emulator 路径（可选）</div>
                          <div className="settings-row-desc">
                            留空默认使用软件内置的 Locale Emulator 2.5.0.1（LEProc.exe）
                          </div>
                          <div className="input-row">
                            <input
                              className="text-input"
                              placeholder="留空默认使用内置 LEProc.exe"
                              value={settings.localeEmulatorPath}
                              onChange={(e) =>
                                setSettings({ ...settings, localeEmulatorPath: e.target.value })
                              }
                            />
                            <button
                              type="button"
                              className="btn btn-secondary"
                              onClick={async () => {
                                const f = await window.dlsiteApi.pickFile('选择 LEProc.exe', [
                                  { name: 'Locale Emulator', extensions: ['exe'] }
                                ]);
                                if (f) handleSaveSettings({ localeEmulatorPath: f });
                              }}
                            >
                              选择文件
                            </button>
                            {settings.localeEmulatorPath && (
                              <button
                                type="button"
                                className="btn btn-secondary"
                                title="清空并恢复使用内置版本"
                                onClick={() => handleSaveSettings({ localeEmulatorPath: '' })}
                              >
                                <RotateCcw size={13} /> 恢复内置
                              </button>
                            )}
                          </div>
                        </div>

                        <div className="settings-divider" />

                        <div className="settings-field-block">
                          <div className="settings-row-title">7-Zip 路径（可选）</div>
                          <div className="settings-row-desc">
                            留空默认使用软件内置的 7za 解压程序，支持 zip / rar / 7z 与分卷压缩包
                          </div>
                          <div className="input-row">
                            <input
                              className="text-input"
                              placeholder="留空默认使用内置解压程序"
                              value={settings.sevenZipPath}
                              onChange={(e) =>
                                setSettings({ ...settings, sevenZipPath: e.target.value })
                              }
                            />
                            <button
                              type="button"
                              className="btn btn-secondary"
                              onClick={async () => {
                                const f = await window.dlsiteApi.pickFile('选择 7z.exe', [
                                  { name: '7-Zip', extensions: ['exe'] }
                                ]);
                                if (f) handleSaveSettings({ sevenZipPath: f });
                              }}
                            >
                              选择文件
                            </button>
                            {settings.sevenZipPath && (
                              <button
                                type="button"
                                className="btn btn-secondary"
                                title="清空并恢复使用内置版本"
                                onClick={() => handleSaveSettings({ sevenZipPath: '' })}
                              >
                                <RotateCcw size={13} /> 恢复内置
                              </button>
                            )}
                          </div>
                        </div>
                      </div>

                      <div className="card settings-card">
                        <h3 className="card-title">
                          <BatteryCharging size={16} /> ソフト電池 (SoftDenchi) 运行库
                        </h3>
                        <div className="settings-row">
                          <div className="settings-row-info">
                            <div className="settings-row-title">运行库安装状态</div>
                            <div className="settings-row-desc">
                              部分美少女游戏（VJ 系列）依赖 SoftDenchi 运行库完成正版认证启动
                            </div>
                          </div>
                          <div className="settings-inline-actions">
                            <span
                              className={`sd-status-pill ${softDenchiStatus?.installed ? 'installed' : ''}`}
                            >
                              {softDenchiStatus?.installed
                                ? softDenchiStatus.version
                                  ? `已安装 (v${softDenchiStatus.version})`
                                  : '已安装'
                                : '未安装'}
                            </span>
                            {!softDenchiStatus?.installed ? (
                              <button
                                type="button"
                                className="btn btn-primary"
                                disabled={installingSoftDenchi}
                                onClick={() => void handleInstallSoftDenchi()}
                              >
                                <Download size={14} className={installingSoftDenchi ? 'spin' : ''} />{' '}
                                {installingSoftDenchi
                                  ? '正在安装...'
                                  : softDenchiStatus?.bundledAvailable
                                    ? '一键安装（内置）'
                                    : '一键下载并安装'}
                              </button>
                            ) : (
                              <>
                                {softDenchiStatus.meterPath && (
                                  <button
                                    type="button"
                                    className="btn btn-secondary"
                                    onClick={async () => {
                                      const res = await window.dlsiteApi.openSoftDenchiMeter();
                                      showToast(res.message);
                                    }}
                                  >
                                    <BatteryCharging size={14} /> 打开电池表
                                  </button>
                                )}
                                <button
                                  type="button"
                                  className="btn btn-secondary"
                                  onClick={async () => {
                                    await refreshSoftDenchiStatus();
                                    showToast('已刷新运行库状态');
                                  }}
                                >
                                  <RefreshCw size={14} /> 重新检测
                                </button>
                              </>
                            )}
                          </div>
                        </div>
                      </div>
                    </>
                  )}

                  {settingsSection === 'network' && (
                    <>
                      <div className="settings-panel-header">
                        <h2>网络与代理</h2>
                        <p>配置连接 DLsite、Ci-en 及下载服务所使用的网络代理</p>
                      </div>

                      <div className="card settings-card">
                        <div className="settings-row">
                          <div className="settings-row-info">
                            <div className="settings-row-title">
                              <Globe size={15} style={{ verticalAlign: -2, marginRight: 6 }} />
                              启用自定义本地代理
                            </div>
                            <div className="settings-row-desc">
                              关闭时自动跟随 Windows 系统代理 / 全局代理，开启后强制走下方指定地址
                            </div>
                          </div>
                          <label className="settings-switch">
                            <input
                              type="checkbox"
                              checked={settings.proxyEnabled}
                              onChange={(e) => handleSaveSettings({ proxyEnabled: e.target.checked })}
                            />
                            <span className="settings-switch-track" />
                          </label>
                        </div>

                        <div className="settings-divider" />

                        <div className="settings-field-block">
                          <div className="settings-row-title">代理服务器地址</div>
                          <div className="settings-row-desc">
                            支持 HTTP / SOCKS5 格式，例如 http://127.0.0.1:7890
                          </div>
                          <div className="input-row">
                            <input
                              className="text-input"
                              placeholder="http://127.0.0.1:7890"
                              value={settings.proxyUrl}
                              onChange={(e) =>
                                setSettings({ ...settings, proxyUrl: e.target.value })
                              }
                            />
                            <button
                              type="button"
                              className="btn btn-secondary"
                              onClick={() => handleSaveSettings({ proxyUrl: settings.proxyUrl })}
                            >
                              保存
                            </button>
                            <button
                              type="button"
                              className="btn btn-primary"
                              onClick={async () => {
                                const res = await window.dlsiteApi.testProxyConnection();
                                showToast(res.message);
                              }}
                            >
                              测试连接
                            </button>
                          </div>
                        </div>
                      </div>
                    </>
                  )}

                  {settingsSection === 'about' && (
                    <>
                      <div className="settings-panel-header">
                        <h2>关于与更新</h2>
                        <p>查看当前客户端版本、获取最新功能与问题修复</p>
                      </div>

                      <div className="card settings-card">
                        <div className="settings-about-hero">
                          <div className="settings-about-brand">
                            <div className="settings-about-logo">DL</div>
                            <div>
                              <div className="settings-about-name">
                                DLbox
                                <span className="settings-about-ver">v{appVersion || '0.4.1'}</span>
                              </div>
                              <div className="settings-row-desc">
                                原生 DLsite 商店浏览、下载管理、媒体播放与独立存档桌面客户端
                              </div>
                            </div>
                          </div>
                          <div className="settings-inline-actions">
                            <button
                              type="button"
                              className="btn btn-primary app-update-check-btn"
                              disabled={checkingAppUpdate}
                              onClick={() => void handleCheckAppUpdate()}
                            >
                              <RefreshCw
                                size={14}
                                className={checkingAppUpdate || isAppUpdating ? 'spin' : ''}
                              />{' '}
                              {isAppUpdating
                                ? '正在更新中...'
                                : checkingAppUpdate
                                  ? '正在检测更新...'
                                  : '检测更新'}
                              {hasAppUpdateAvailable && !isAppUpdating && (
                                <span className="app-update-btn-dot" aria-label="有新版本" />
                              )}
                            </button>
                            <button
                              type="button"
                              className="btn btn-secondary"
                              onClick={() =>
                                void window.dlsiteApi.openExternal(
                                  'https://github.com/295490812/DLbox'
                                )
                              }
                            >
                              <ExternalLink size={14} /> GitHub 仓库
                            </button>
                          </div>
                        </div>

                        {appUpdateResult && (
                          <div
                            className={`settings-update-banner ${
                              appUpdateResult.hasUpdate
                                ? 'has-update'
                                : appUpdateResult.ok
                                  ? 'up-to-date'
                                  : 'is-error'
                            }`}
                          >
                            <span>
                              {appUpdateResult.ok && appUpdateResult.hasUpdate
                                ? `检测到新版本 v${appUpdateResult.latestVersion}（当前 v${appUpdateResult.currentVersion}）`
                                : appUpdateResult.ok
                                  ? `当前已是最新版本 (v${appUpdateResult.currentVersion})`
                                  : `检测更新失败${appUpdateResult.error ? ` (${appUpdateResult.error})` : ''}`}
                            </span>
                            <div className="settings-inline-actions">
                              {appUpdateResult.ok && appUpdateResult.hasUpdate && (
                                <button
                                  type="button"
                                  className="btn btn-primary btn-sm"
                                  onClick={() => {
                                    if (!isAppUpdating) setAppUpdateProgress(null);
                                    setUpdateModalOpen(true);
                                  }}
                                >
                                  <Download size={13} /> {isAppUpdating ? '查看进度' : '立即更新'}
                                </button>
                              )}
                              {(appUpdateResult.hasUpdate || !appUpdateResult.ok) && (
                                <button
                                  type="button"
                                  className="btn btn-secondary btn-sm"
                                  onClick={() =>
                                    void window.dlsiteApi.openExternal(appUpdateResult.releaseUrl)
                                  }
                                >
                                  <ExternalLink size={13} /> 前往 GitHub 下载
                                </button>
                              )}
                            </div>
                          </div>
                        )}
                      </div>
                    </>
                  )}
                </div>
              </div>
            </section>
          );
        })()}
      </main>

      {/* Steam-style Footer Bar (Library only) */}
      {activeTab === 'library' && (
        <footer className="steam-footer-bar">
          <div className="steam-footer-left">
            <button
              type="button"
              className="steam-footer-btn"
              title="导入本地作品或游戏"
              onClick={() => openImportModal('local')}
            >
              <span className="steam-footer-plus-box">
                <Plus size={12} />
              </span>
              <span>导入游戏</span>
            </button>
          </div>

          <div className="steam-footer-center">
            <button
              type="button"
              className="steam-footer-btn steam-footer-dl-btn"
              onClick={() => {
                setPlaylistPopoverOpen(false);
                setActiveTab('downloads');
                void window.dlsiteApi.getDownloadHistory().then(setDownloadHistory).catch(() => {});
              }}
            >
              <span className="steam-footer-dl-icon-wrap">
                <Download size={14} />
                {activeDownloads.length > 0 && (
                  <span className="steam-footer-dl-badge">{activeDownloads.length}</span>
                )}
              </span>
              <span>管理下载</span>
            </button>
          </div>

          <div className="steam-footer-right">
            <button
              type="button"
              className={`steam-footer-btn steam-footer-pl-btn ${playlistPopoverOpen ? 'active' : ''}`}
              onClick={() => setPlaylistPopoverOpen((v) => !v)}
            >
              <span>播放列表</span>
              <span className="steam-footer-pl-icon-wrap">
                {globalAudio.activeSyncedPlaylist && globalAudio.isPlaying ? (
                  <Volume2 size={14} />
                ) : (
                  <ListMusic size={14} />
                )}
                {playPlaylists.length > 0 && (
                  <span className="steam-footer-pl-count">{playPlaylists.length}</span>
                )}
              </span>
            </button>
          </div>
        </footer>
      )}

      <PlaylistPopover
        open={activeTab === 'library' && playlistPopoverOpen}
        onClose={() => setPlaylistPopoverOpen(false)}
        playlists={playPlaylists}
        onPlaylistsChange={setPlayPlaylists}
        works={works}
        worksById={worksById}
        syncing={syncingPlayLists}
        onSync={handleSyncPlayLists}
        externalPickRequest={playlistExternalPick}
        onClearExternalPick={() => setPlaylistExternalPick(null)}
        onJumpToWork={(wid) => {
          setSelectedWorkId(wid);
          setLibraryViewMode('detail');
          setActiveTab('library');
        }}
        showToast={showToast}
      />

      {/* Uninstall Confirmation Modal */}
      {uninstallTarget && (
        <div className="modal-backdrop">
          <div className="modal-box">
            <h2 className="modal-title">卸载《{uninstallTarget.title}》？</h2>
            <p className="modal-desc">
              卸载会删除游戏安装目录中的本体文件，但你在独立存档仓库里的进度默认会安全保留，下次重新下载安装后可直接续玩。
            </p>
            <label className="modal-checkbox-box">
              <input
                type="checkbox"
                checked={deleteSavesChecked}
                onChange={(e) => setDeleteSavesChecked(e.target.checked)}
              />
              <span>
                <strong>同时永久删除独立存档</strong>
                <br />
                <span style={{ fontSize: 12, color: 'var(--text-secondary)' }}>
                  默认不勾选；勾选后将一并清空 Saves/{uninstallTarget.workId} 里的全部存档
                </span>
              </span>
            </label>
            <div className="modal-footer">
              <button className="btn btn-secondary" onClick={() => setUninstallTarget(null)}>
                取消
              </button>
              <button className="btn btn-danger" onClick={handleConfirmUninstall}>
                确认卸载
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Import Trial / Ci-en / Local Work Modal */}
      {importModalCategory && (
        <div className="modal-backdrop" onClick={() => !importingLocal && setImportModalCategory(null)}>
          <div className="modal-box" onClick={(e) => e.stopPropagation()}>
            <h2 className="modal-title">
              {importModalCategory === 'trial_cien' ? '导入体验版 / Ci-en 支援者版' : '导入本地作品'}
            </h2>
            <p className="modal-desc">
              {importModalCategory === 'trial_cien'
                ? '选择已下载的体验版或 Ci-en 支援者版文件夹，导入后会显示在「体验版 / Ci-en 支援者版」分区中。'
                : '选择本地未在 DLsite 库存中的作品目录，导入后会显示在「本地导入作品」分区中。'}
            </p>

            <div className="form-group">
              <span className="form-label">作品文件夹路径</span>
              <div className="input-row">
                <input
                  className="text-input"
                  placeholder="选择本地文件夹..."
                  value={importFolder}
                  onChange={(e) => setImportFolder(e.target.value)}
                />
                <button
                  type="button"
                  className="btn btn-secondary"
                  onClick={async () => {
                    const dir = await window.dlsiteApi.pickFolder('选择作品所在文件夹');
                    if (dir) {
                      setImportFolder(dir);
                      const base = dir.split(/[\\/]/).filter(Boolean).pop() || '';
                      if (!importTitle.trim()) {
                        setImportTitle(base);
                      }
                      if (!importRjId.trim()) {
                        const rjMatch = base.match(/([RVB]J\d{6,8})/i);
                        if (rjMatch?.[1]) setImportRjId(rjMatch[1].toUpperCase());
                      }
                      const matched = await window.dlsiteApi.matchLocalFolder(dir).catch(() => null);
                      setImportMatch(matched);
                      setImportLinkToMatched(Boolean(matched));
                    }
                  }}
                >
                  选择文件夹
                </button>
              </div>
            </div>

            {importMatch && (
              <div className="import-match-banner">
                <div className="import-match-title">
                  检测到库中疑似对应作品：<strong>{importMatch.title}</strong>（{importMatch.workId} · 匹配度 {importMatch.score}%）
                </div>
                <label className="import-match-check">
                  <input
                    type="checkbox"
                    checked={importLinkToMatched}
                    onChange={(e) => setImportLinkToMatched(e.target.checked)}
                  />
                  <span>直接关联到该库中作品（设为已安装，不重复创建本地条目）</span>
                </label>
              </div>
            )}

            <div className="form-group">
              <span className="form-label">作品名称（留空则自动使用文件夹名）</span>
              <input
                className="text-input"
                placeholder="输入作品标题..."
                value={importTitle}
                onChange={(e) => setImportTitle(e.target.value)}
              />
            </div>

            <div className="form-group">
              <span className="form-label">作品类型</span>
              <select
                className="text-input"
                value={importWorkType}
                onChange={(e) => setImportWorkType(e.target.value as WorkType | 'auto')}
              >
                <option value="auto">自动识别（根据文件夹内容）</option>
                <option value="game">游戏</option>
                <option value="voice">语音/ASMR</option>
                <option value="video">动画</option>
                <option value="comic">漫画/CG</option>
                <option value="other">其他</option>
              </select>
            </div>

            <div className="form-group">
              <span className="form-label">关联 RJ / VJ / BJ 号（可选，自动拉取官网封面与社团）</span>
              <input
                className="text-input"
                placeholder="留空则尝试从文件夹名自动识别，例如 RJ01234567"
                value={importRjId}
                onChange={(e) => setImportRjId(e.target.value)}
              />
            </div>

            <div className="form-group">
              <span className="form-label">自定义封面图片（可选，留空则自动扫描目录/内嵌封面）</span>
              <div className="input-row">
                <input
                  className="text-input"
                  placeholder="留空自动识别封面..."
                  value={importCoverPath}
                  onChange={(e) => setImportCoverPath(e.target.value)}
                />
                <button
                  type="button"
                  className="btn btn-secondary"
                  onClick={async () => {
                    const file = await window.dlsiteApi.pickFile('选择封面图片', [
                      { name: '图片文件', extensions: ['jpg', 'jpeg', 'png', 'webp', 'bmp'] }
                    ]);
                    if (file) setImportCoverPath(file);
                  }}
                >
                  选择图片
                </button>
              </div>
            </div>

            <div className="modal-footer">
              <button
                type="button"
                className="btn btn-secondary"
                disabled={importingLocal}
                onClick={() => setImportModalCategory(null)}
              >
                取消
              </button>
              <button
                type="button"
                className="btn btn-primary"
                disabled={importingLocal || !importFolder.trim()}
                onClick={() => void handleConfirmImportLocal()}
              >
                {importingLocal ? '导入中...' : '确认导入'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Change Work Cover Modal */}
      {coverModalWork && (
        <div className="modal-backdrop" onClick={() => !coverBusy && setCoverModalWork(null)}>
          <div className="modal-box" onClick={(e) => e.stopPropagation()}>
            <h2 className="modal-title">更换封面</h2>
            <p className="modal-desc">{coverModalWork.title}</p>

            <div className="form-group">
              <span className="form-label">方式一：选择本地图片</span>
              <button
                type="button"
                className="btn btn-secondary"
                disabled={coverBusy}
                onClick={async () => {
                  const file = await window.dlsiteApi.pickFile('选择封面图片', [
                    { name: '图片文件', extensions: ['jpg', 'jpeg', 'png', 'webp', 'bmp'] }
                  ]);
                  if (!file) return;
                  setCoverBusy(true);
                  try {
                    await window.dlsiteApi.setWorkCover(coverModalWork.workId, { filePath: file });
                    setCoverModalWork(null);
                    showToast('封面已更新');
                  } catch (err) {
                    showToast(err instanceof Error ? err.message : String(err));
                  } finally {
                    setCoverBusy(false);
                  }
                }}
              >
                <Camera size={14} /> 从本地选择图片...
              </button>
            </div>

            <div className="form-group">
              <span className="form-label">方式二：输入 DLsite 编号抓取官网封面</span>
              <div className="input-row">
                <input
                  className="text-input"
                  placeholder="例如 RJ01234567"
                  value={coverRjInput}
                  onChange={(e) => setCoverRjInput(e.target.value)}
                />
                <button
                  type="button"
                  className="btn btn-primary"
                  disabled={coverBusy || !coverRjInput.trim()}
                  onClick={async () => {
                    setCoverBusy(true);
                    try {
                      await window.dlsiteApi.setWorkCover(coverModalWork.workId, {
                        rjId: coverRjInput.trim()
                      });
                      setCoverModalWork(null);
                      showToast('已拉取并更新官网封面');
                    } catch (err) {
                      showToast(err instanceof Error ? err.message : String(err));
                    } finally {
                      setCoverBusy(false);
                    }
                  }}
                >
                  {coverBusy ? '抓取中...' : '抓取封面'}
                </button>
              </div>
            </div>

            <div className="modal-footer">
              <button
                type="button"
                className="btn btn-secondary"
                disabled={coverBusy}
                onClick={() => setCoverModalWork(null)}
              >
                关闭
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Link DLC to Base Work Modal */}
      {dlcLinkModalWork && (
        <div className="modal-backdrop" onClick={() => setDlcLinkModalWork(null)}>
          <div className="modal-box" onClick={(e) => e.stopPropagation()}>
            <h2 className="modal-title">关联为某游戏的 DLC</h2>
            <p className="modal-desc">为《{dlcLinkModalWork.title}》选择所属本体游戏：</p>
            <div className="form-group">
              <input
                className="text-input"
                placeholder="搜索本体游戏名或 RJ 号..."
                value={dlcLinkSearch}
                onChange={(e) => setDlcLinkSearch(e.target.value)}
              />
            </div>
            <div className="dlc-picker-list">
              {works
                .filter((w) => {
                  if (w.workId === dlcLinkModalWork.workId) return false;
                  const q = dlcLinkSearch.trim().toLowerCase();
                  if (!q) return w.workType === 'game';
                  return w.title.toLowerCase().includes(q) || w.workId.toLowerCase().includes(q);
                })
                .slice(0, 30)
                .map((cand) => (
                  <button
                    key={cand.workId}
                    type="button"
                    className="dlc-picker-row"
                    onClick={async () => {
                      await window.dlsiteApi.setWorkParent(dlcLinkModalWork.workId, cand.workId);
                      setDlcLinkModalWork(null);
                      showToast(`已将《${dlcLinkModalWork.title}》设为《${cand.title}》的 DLC`);
                    }}
                  >
                    <span className="dlc-picker-title">{cand.title}</span>
                    <span className="dlc-picker-id">{cand.workId}</span>
                  </button>
                ))}
            </div>
            <div className="modal-footer">
              <button
                type="button"
                className="btn btn-secondary"
                onClick={() => setDlcLinkModalWork(null)}
              >
                取消
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Library Work Right-Click Context Menu */}
      {ctxMenu && (
        <div
          className="lib-ctx-menu"
          style={{ left: ctxMenu.x, top: ctxMenu.y }}
          onClick={(e) => e.stopPropagation()}
        >
          <div className="lib-ctx-header" title={ctxMenu.work.title}>
            {ctxMenu.work.title}
          </div>

          <button
            type="button"
            className="lib-ctx-item"
            disabled={!ctxMenu.work.installDir}
            onClick={() => {
              const dir = ctxMenu.work.installDir;
              setCtxMenu(null);
              if (dir) void window.dlsiteApi.openPath(dir);
            }}
          >
            <FolderOpen size={14} />
            <span>打开目标文件夹</span>
          </button>

          <button
            type="button"
            className="lib-ctx-item"
            onClick={() => {
              const targetWork = ctxMenu.work;
              setCtxMenu(null);
              setCoverModalWork(targetWork);
              const m = `${targetWork.workId} ${targetWork.title}`.match(/([RVB]J\d{6,8})/i);
              setCoverRjInput(m?.[1]?.toUpperCase() || '');
            }}
          >
            <Camera size={14} />
            <span>更换封面</span>
          </button>

          <button
            type="button"
            className="lib-ctx-item"
            onClick={async () => {
              const targetWork = ctxMenu.work;
              setCtxMenu(null);
              if (dlcParentById.has(targetWork.workId)) {
                await window.dlsiteApi.setWorkParent(targetWork.workId, '__NONE__');
                showToast('已取消 DLC 关联');
              } else {
                setDlcLinkModalWork(targetWork);
                setDlcLinkSearch('');
              }
            }}
          >
            <FolderPlus size={14} />
            <span>{dlcParentById.has(ctxMenu.work.workId) ? '取消 DLC 关联' : '设为 DLC（关联本体）'}</span>
          </button>

          <button
            type="button"
            className="lib-ctx-item"
            disabled={!ctxMenu.work.installDir && !ctxMenu.work.exePath}
            onClick={async () => {
              const wid = ctxMenu.work.workId;
              setCtxMenu(null);
              const res = await window.dlsiteApi.createDesktopShortcut(wid);
              showToast(res.message);
            }}
          >
            <ExternalLink size={14} />
            <span>在桌面创建快捷方式</span>
          </button>

          {isOnlineViewableWork(ctxMenu.work) && (
            <button
              type="button"
              className="lib-ctx-item"
              onClick={() => {
                const targetWork = ctxMenu.work;
                setCtxMenu(null);
                setSelectedWorkId(targetWork.workId);
                setLibraryViewMode('detail');
              }}
            >
              <PlayCircle size={14} />
              <span>应用内{getOnlineViewLabel(ctxMenu.work)}</span>
            </button>
          )}

          {(ctxMenu.work.workType === 'voice' || (ctxMenu.work.dlsiteTypeCode || '').toUpperCase() === 'SOU') && (() => {
            const inQueue = globalAudio.workQueue.some((w) => w.workId === ctxMenu.work.workId);
            const flipSubLeft = ctxMenu.x + 236 + 216 > window.innerWidth;
            const estSubH = Math.min(240, 96 + playPlaylists.length * 34);
            const flipSubUp = ctxMenu.y + 190 + estSubH > window.innerHeight - 12;
            return (
              <div
                className="lib-ctx-sub-wrap"
                onMouseEnter={() => setCtxPlaylistSubOpen(true)}
                onMouseLeave={() => setCtxPlaylistSubOpen(false)}
              >
                <button
                  type="button"
                  className={`lib-ctx-item lib-ctx-has-sub ${ctxPlaylistSubOpen ? 'is-open' : ''}`}
                  onClick={() => setCtxPlaylistSubOpen((v) => !v)}
                >
                  <ListPlus size={14} />
                  <span style={{ flex: 1, textAlign: 'left' }}>添加到播放列表</span>
                  <ChevronRight size={13} style={{ opacity: 0.65 }} />
                </button>
                {ctxPlaylistSubOpen && (
                  <div
                    className={`lib-ctx-submenu ${flipSubLeft ? 'is-left' : ''} ${flipSubUp ? 'is-up' : ''}`}
                  >
                    <button
                      type="button"
                      className="lib-ctx-item"
                      onClick={() => {
                        const targetWork = ctxMenu.work;
                        setCtxMenu(null);
                        setCtxPlaylistSubOpen(false);
                        if (inQueue) {
                          globalAudio.removeQueuedWork(targetWork.workId);
                          showToast(`已从临时队列移除：${targetWork.title}`);
                        } else {
                          globalAudio.enqueueWork(targetWork);
                          showToast(`已添加到临时队列：${targetWork.title}`);
                        }
                      }}
                    >
                      <span className={`lib-ctx-check ${inQueue ? 'checked' : ''}`}>
                        {inQueue ? '✓' : ''}
                      </span>
                      <span className="lib-ctx-col-name">临时播放队列</span>
                    </button>

                    {playPlaylists.length > 0 && <div className="lib-ctx-divider" />}
                    {playPlaylists.map((pl) => (
                      <button
                        key={`ctx-pl-${pl.id}`}
                        type="button"
                        className="lib-ctx-item"
                        onClick={() => void handleAddWorkToPlaylistFromCtx(pl, ctxMenu.work)}
                      >
                        <ListMusic size={13} style={{ color: '#0073cc', flexShrink: 0 }} />
                        <span className="lib-ctx-col-name">{pl.title}</span>
                        <span className="lib-ctx-sub-count">{pl.tracks.length}</span>
                      </button>
                    ))}

                    <div className="lib-ctx-divider" />
                    <button
                      type="button"
                      className="lib-ctx-item"
                      onClick={() => void handleCreatePlaylistAndAddWork(ctxMenu.work)}
                    >
                      <Plus size={13} />
                      <span>新建播放列表并添加</span>
                    </button>
                  </div>
                )}
              </div>
            );
          })()}

          {(ctxMenu.work.isOwned || Boolean(ctxMenu.work.downloadUrl)) && (
            <button
              type="button"
              className="lib-ctx-item"
              onClick={() => {
                const targetWork = ctxMenu.work;
                setCtxMenu(null);
                setSelectedWorkId(targetWork.workId);
                setLibraryViewMode('detail');
                void handleInstallOrUpdate(targetWork);
              }}
            >
              <Download size={14} />
              <span>{ctxMenu.work.status === 'installed' ? '重新下载 / 更新' : '下载并安装'}</span>
            </button>
          )}

          <div className="lib-ctx-divider" />
          <div className="lib-ctx-label">添加到分类收藏夹</div>
          <div className="lib-ctx-col-scroll">
            {collections.map((col) => {
              const inCol = col.workIds.some((id) => id.toUpperCase() === ctxMenu.work.workId.toUpperCase());
              return (
                <button
                  key={col.id}
                  type="button"
                  className="lib-ctx-item"
                  onClick={() => {
                    toggleWorkInCollection(col.id, ctxMenu.work.workId);
                    setCtxMenu(null);
                  }}
                >
                  <span className={`lib-ctx-check ${inCol ? 'checked' : ''}`}>{inCol ? '✓' : ''}</span>
                  <span className="lib-ctx-col-name">{col.name}</span>
                </button>
              );
            })}
          </div>
          <button
            type="button"
            className="lib-ctx-item"
            onClick={() => {
              const wid = ctxMenu.work.workId;
              setCtxMenu(null);
              setNewCollectionName('');
              setNewCollectionModal({ open: true, attachWorkId: wid });
            }}
          >
            <Plus size={14} />
            <span>新建分类收藏夹并加入...</span>
          </button>

          {(ctxMenu.work.libraryCategory || 'dlsite') !== 'dlsite' && (
            <>
              <div className="lib-ctx-divider" />
              <button
                type="button"
                className="lib-ctx-item danger"
                onClick={() => {
                  const target = ctxMenu.work;
                  setCtxMenu(null);
                  setRemoveDeleteFiles(false);
                  setRemoveModalTarget(target);
                }}
              >
                <Trash2 size={14} />
                <span>从库中移除...</span>
              </button>
            </>
          )}
        </div>
      )}

      {/* New Custom Collection Modal */}
      {newCollectionModal.open && (
        <div className="modal-backdrop" onClick={() => setNewCollectionModal({ open: false })}>
          <div className="modal-box" onClick={(e) => e.stopPropagation()}>
            <h2 className="modal-title">新建分类收藏夹</h2>
            <p className="modal-desc">给你的库收藏夹起个名字，例如「正在游玩」「精选音声」「待推RPG」。</p>
            <div className="form-group">
              <span className="form-label">收藏夹名称</span>
              <input
                className="text-input"
                autoFocus
                placeholder="输入分类名称..."
                value={newCollectionName}
                onChange={(e) => setNewCollectionName(e.target.value)}
                onKeyDown={(e) => e.key === 'Enter' && handleCreateCollection()}
              />
            </div>
            <div className="modal-footer">
              <button
                type="button"
                className="btn btn-secondary"
                onClick={() => setNewCollectionModal({ open: false })}
              >
                取消
              </button>
              <button type="button" className="btn btn-primary" onClick={handleCreateCollection}>
                确认创建
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Remove From Library Modal */}
      {removeModalTarget && (
        <div className="modal-backdrop" onClick={() => setRemoveModalTarget(null)}>
          <div className="modal-box" onClick={(e) => e.stopPropagation()}>
            <h2 className="modal-title">从库中移除《{removeModalTarget.title}》？</h2>
            <p className="modal-desc">
              移除后该作品将不再显示在库列表中。如果以后还想重新下载体验版或已购作品，可再次下载或同步。
            </p>
            {removeModalTarget.installDir && (
              <label className="modal-checkbox-box">
                <input
                  type="checkbox"
                  checked={removeDeleteFiles}
                  onChange={(e) => setRemoveDeleteFiles(e.target.checked)}
                />
                <span>
                  <strong>同时删除本地已安装文件</strong>
                  <br />
                  <span style={{ fontSize: 12, color: 'var(--text-secondary)' }}>
                    {removeModalTarget.installDir}
                  </span>
                </span>
              </label>
            )}
            <div className="modal-footer">
              <button type="button" className="btn btn-secondary" onClick={() => setRemoveModalTarget(null)}>
                取消
              </button>
              <button type="button" className="btn btn-danger" onClick={() => void handleConfirmRemoveFromLibrary()}>
                确认移除
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Version Update Notification Bell Popover (portal-like fixed overlay outside header drag region) */}
      {bellOpen && (
        <>
          <div className="bell-backdrop" onClick={() => setBellOpen(false)} />
          <div
            className="bell-popover no-drag"
            style={{ top: bellPos.top, right: bellPos.right }}
            onClick={(e) => e.stopPropagation()}
          >
            <div className="bell-popover-head no-drag">
              <span>版本更新通知</span>
              <div style={{ display: 'flex', gap: 6 }}>
                <button
                  type="button"
                  className="btn btn-secondary btn-sm no-drag"
                  onClick={(e) => {
                    e.stopPropagation();
                    setBellOpen(false);
                    pushNav({ tab: 'mypage', subView: 'upgrade' });
                    void refreshUpgrades();
                  }}
                  title="查看版本更新信息"
                >
                  <ExternalLink size={12} />
                </button>
              </div>
            </div>

            <div className="bell-popover-list">
              {loadingUpgrades && upgrades.length === 0 ? (
                <div className="bell-empty">正在获取更新通知...</div>
              ) : upgrades.length === 0 ? (
                <div className="bell-empty">暂无版本更新通知</div>
              ) : (
                upgrades.map((u) => (
                  <div
                    key={u.workId}
                    className="bell-item"
                    onClick={() => {
                      setBellOpen(false);
                      setActiveTab('library', u.workId);
                    }}
                  >
                    {u.coverUrl ? (
                      <img className="bell-item-thumb" src={u.coverUrl} alt={u.title} />
                    ) : (
                      <div className="bell-item-thumb" />
                    )}
                    <div className="bell-item-info">
                      <div className="bell-item-title">{u.title}</div>
                      <div className="bell-item-meta">
                        <span>{u.workId}</span>
                        {u.updatedAt && <span>· {u.updatedAt.slice(0, 10)}</span>}
                        {u.isInstalled && <span style={{ color: '#e5a93c' }}>· 已安装</span>}
                      </div>
                    </div>
                  </div>
                ))
              )}
            </div>
          </div>
        </>
      )}

      {/* Library Tag/Genre Filter Modal (same official catalog as StoreView) */}
      {libGenreModalOpen && (
        <div className="dl-genre-overlay" onClick={() => setLibGenreModalOpen(false)}>
          <div
            className="dl-genre-modal"
            role="dialog"
            aria-modal="true"
            aria-label="选择分类"
            onClick={(e) => e.stopPropagation()}
          >
            <button
              type="button"
              className="dl-genre-close-btn"
              onClick={() => setLibGenreModalOpen(false)}
            >
              <X size={20} />
            </button>

            <div className="dl-genre-head">
              <div className="dl-genre-title">
                选择分类
                {libGenreDraft.length > 0 && (
                  <span className="dl-genre-count">已选 {libGenreDraft.length}</span>
                )}
              </div>
              <div className="dl-genre-search-wrap">
                <Search size={15} className="dl-genre-search-icon" />
                <input
                  type="text"
                  className="dl-genre-search-input"
                  placeholder="搜索分类..."
                  value={libGenreSearch}
                  onChange={(e) => setLibGenreSearch(e.target.value)}
                  autoFocus
                />
                {libGenreSearch && (
                  <button
                    type="button"
                    className="dl-genre-search-clear"
                    onClick={() => setLibGenreSearch('')}
                  >
                    <X size={13} />
                  </button>
                )}
              </div>
            </div>

            <div className="dl-genre-body">
              {libGenreLoading ? (
                <div className="dl-genre-loading">
                  <Loader2 size={20} className="spin" />
                  <span>正在加载分类列表...</span>
                </div>
              ) : filteredLibGenreGroups.length === 0 ? (
                <div className="dl-genre-empty">
                  {libGenreSearch.trim()
                    ? `未找到匹配「${libGenreSearch.trim()}」的分类`
                    : '暂无分类数据'}
                </div>
              ) : (
                <div className="dl-genre-groups-box">
                  {filteredLibGenreGroups.map((grp) => (
                    <section key={grp.title} className="dl-genre-group">
                      <h3 className="dl-genre-group-title">{grp.title}</h3>
                      <div className="dl-genre-grid">
                        {grp.items.map((item) => {
                          const checked = libGenreDraft.includes(item.id);
                          const hitCount =
                            libGenreWorkCounts.byId.get(item.id) ||
                            libGenreWorkCounts.byName.get(item.name.trim().toLowerCase()) ||
                            0;
                          return (
                            <label
                              key={item.id}
                              className={`dl-genre-item ${hitCount === 0 && !checked ? 'is-empty-in-lib' : ''}`}
                            >
                              <input
                                type="checkbox"
                                checked={checked}
                                onChange={() => toggleLibGenreDraft(item.id)}
                              />
                              <span className="dl-genre-item-name">
                                {item.name}
                                {hitCount > 0 && (
                                  <span className="dl-genre-lib-count"> ({hitCount})</span>
                                )}
                              </span>
                            </label>
                          );
                        })}
                      </div>
                    </section>
                  ))}
                </div>
              )}
            </div>

            <div className="dl-genre-footer">
              <button
                type="button"
                className="dl-genre-btn-reset"
                onClick={() => setLibGenreDraft([])}
              >
                重置
              </button>
              <button
                type="button"
                className="dl-genre-btn-apply"
                onClick={applyLibGenreDraft}
              >
                指定
              </button>
            </div>
          </div>
        </div>
      )}

      {/* App Auto-Update Modal */}
      {updateModalOpen && appUpdateResult?.ok && appUpdateResult.hasUpdate && appUpdateResult.latestVersion && (
        <div
          className="modal-backdrop"
          onClick={() => {
            if (!isAppUpdating) handleDismissAppUpdate();
          }}
        >
          <div
            className="modal-box app-update-modal"
            onClick={(e) => e.stopPropagation()}
          >
            {isAppUpdating && appUpdateProgress ? (
              <>
                <div className="app-update-simple-head">
                  <h2 className="modal-title">正在更新</h2>
                  <span className="app-update-pct">
                    {Math.max(0, Math.min(100, appUpdateProgress.percent || 0))}%
                  </span>
                </div>
                <div className="app-update-progress-track">
                  <div
                    className={`app-update-progress-fill ${
                      appUpdateProgress.stage === 'installing' ? 'installing' : ''
                    }`}
                    style={{
                      width: `${Math.max(2, Math.min(100, appUpdateProgress.percent || 0))}%`
                    }}
                  />
                </div>
              </>
            ) : appUpdateProgress?.stage === 'error' ? (
              <>
                <h2 className="modal-title">更新失败</h2>
                <div className="app-update-error-box">{appUpdateProgress.message}</div>
                <div className="modal-footer app-update-actions">
                  <button
                    type="button"
                    className="btn btn-primary app-update-btn-yes"
                    onClick={() => void handleStartAppAutoUpdate()}
                  >
                    重试
                  </button>
                  <button
                    type="button"
                    className="btn btn-secondary app-update-btn-no"
                    onClick={handleDismissAppUpdate}
                  >
                    关闭
                  </button>
                </div>
              </>
            ) : (
              <>
                <h2 className="modal-title">检测到新版本 v{appUpdateResult.latestVersion}</h2>
                <p className="modal-desc">是否更新？</p>
                <div className="modal-footer app-update-actions">
                  <button
                    type="button"
                    className="btn btn-primary app-update-btn-yes"
                    onClick={() => void handleStartAppAutoUpdate()}
                  >
                    是
                  </button>
                  <button
                    type="button"
                    className="btn btn-secondary app-update-btn-no"
                    onClick={handleDismissAppUpdate}
                  >
                    否
                  </button>
                </div>
              </>
            )}
          </div>
        </div>
      )}

      {/* SoftDenchi Runtime Prompt Modal before launching commercial games */}
      {softDenchiPromptTarget && (
        <div
          className="modal-backdrop"
          onClick={() => {
            if (!installingSoftDenchi) setSoftDenchiPromptTarget(null);
          }}
        >
          <div
            className="modal-box app-update-modal"
            onClick={(e) => e.stopPropagation()}
          >
            <h2 className="modal-title">未安装 ソフト電池 运行库</h2>
            <p className="modal-desc">该游戏可能需要 ソフト電池 才能激活运行，是否现在安装？</p>
            <div className="modal-footer app-update-actions">
              <button
                type="button"
                className="btn btn-primary app-update-btn-yes"
                disabled={installingSoftDenchi}
                onClick={() => void handleInstallSoftDenchi(softDenchiPromptTarget)}
              >
                {installingSoftDenchi ? '正在安装...' : '一键安装'}
              </button>
              <button
                type="button"
                className="btn btn-secondary app-update-btn-no"
                disabled={installingSoftDenchi}
                onClick={() => {
                  const target = softDenchiPromptTarget;
                  setSoftDenchiPromptTarget(null);
                  void executeLaunch(target.work, {
                    forceLocaleEmulator: target.forceLocaleEmulator,
                    skipSoftDenchiCheck: true
                  });
                }}
              >
                直接启动
              </button>
            </div>
          </div>
        </div>
      )}

      {unityDemosaicModalOpen && selectedWork && unityDemosaicStatus?.isUnity && (
        <UnityDemosaicModal
          workId={selectedWork.workId}
          workTitle={selectedWork.title}
          status={unityDemosaicStatus}
          onStatusChange={setUnityDemosaicStatus}
          onNotify={showToast}
          onClose={() => setUnityDemosaicModalOpen(false)}
        />
      )}

      {toast && <div className="toast">{toast}</div>}
    </div>
  );
}
