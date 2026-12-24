import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  Bell,
  Coins,
  Download,
  ExternalLink,
  FolderOpen,
  Gamepad2,
  Globe,
  HardDrive,
  Heart,
  Lock,
  LogIn,
  LogOut,
  Minus,
  Play,
  RefreshCw,
  RotateCw,
  Save,
  Settings as SettingsIcon,
  ShoppingCart,
  Square,
  Star,
  Store,
  Trash2,
  User,
  X
} from 'lucide-react';
import type {
  AppLocale,
  AppSettings,
  DownloadProgressEvent,
  LoginStatus,
  SaveVaultInfo,
  UpgradeNotification,
  UserProfile,
  WorkRecord,
  WorkType
} from '../shared/types';
import CollectionView from './CollectionView';
import LoginGate from './LoginGate';
import MyPageView from './MyPageView';
import StoreView, { getStoreRouteUrl, type StoreRoute } from './StoreView';

type TabKey = 'store' | 'cien' | 'library' | 'wishlist' | 'cart' | 'mypage' | 'points' | 'settings';

type AppNavEntry =
  | { tab: 'store'; storeRoute: StoreRoute }
  | { tab: 'cien'; url?: string }
  | { tab: 'library'; workId?: string }
  | { tab: 'wishlist' }
  | { tab: 'cart' }
  | { tab: 'mypage' }
  | { tab: 'points'; url: string }
  | { tab: 'settings' };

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
  if (a.tab === 'points' && b.tab === 'points') {
    return a.url === b.url;
  }
  return true;
}

const WORK_TYPE_LABELS: Record<WorkType, string> = {
  game: '游戏',
  voice: '语音/ASMR',
  comic: '漫画',
  cg: 'CG图集',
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

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
}

export default function App() {
  if (window.location.hash === '#login') {
    return <LoginGate />;
  }
  return <MainApp />;
}

function MainApp() {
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
  const [loginStatus, setLoginStatus] = useState<LoginStatus>({
    loggedIn: false,
    cookieCount: 0,
    message: ''
  });
  const [progressMap, setProgressMap] = useState<Record<string, DownloadProgressEvent>>({});
  const [vaultInfo, setVaultInfo] = useState<SaveVaultInfo | null>(null);
  const [toast, setToast] = useState<string>('');
  const [userProfile, setUserProfile] = useState<UserProfile>({
    loggedIn: false,
    displayName: '未登录',
    avatarUrl: ''
  });
  const [upgrades, setUpgrades] = useState<UpgradeNotification[]>([]);
  const [bellOpen, setBellOpen] = useState(false);
  const [loadingUpgrades, setLoadingUpgrades] = useState(false);

  // Library filters
  const [searchQuery, setSearchQuery] = useState('');
  const [typeFilter, setTypeFilter] = useState<WorkType | 'all'>('all');
  const [onlyInstalled, setOnlyInstalled] = useState(false);
  const [addIdInput, setAddIdInput] = useState('');
  const [busy, setBusy] = useState(false);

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
  const [pointsUrl, setPointsUrl] = useState('https://www.ptpt-dianshu.com/');
  const [pointsUrlDisplay, setPointsUrlDisplay] = useState('https://www.ptpt-dianshu.com/');

  const currentNavEntry = navStack.entries[navStack.index] || navStack.entries[0];
  const activeTab: TabKey = currentNavEntry.tab;
  activeTabRef.current = activeTab;
  storeSiteRef.current = (settings?.r18Enabled ?? true) ? 'maniax' : 'home';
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
    } else if (entry.tab === 'points') {
      setPointsUrl(entry.url);
      setPointsUrlDisplay(entry.url);
      if (pointsWebviewRef.current?.loadURL) {
        try {
          if (pointsWebviewRef.current.getURL?.() !== entry.url) {
            pointsWebviewRef.current.loadURL(entry.url);
          }
        } catch {
          // Webview not ready yet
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

  const setActiveTab = (tab: TabKey, workId?: string) => {
    if (tab === 'store') {
      pushNav({ tab: 'store', storeRoute: lastStoreRoute });
    } else if (tab === 'cien') {
      pushNav({ tab: 'cien', url: cienUrlDisplay || cienHomeUrl });
    } else if (tab === 'library') {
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
    const list = await window.dlsiteApi.listWorks();
    setWorks(list);
    if (!selectedWorkId && list.length > 0) {
      setSelectedWorkId(list[0].workId);
    }
  };

  useEffect(() => {
    (async () => {
      const [s, list, login, profile] = await Promise.all([
        window.dlsiteApi.getSettings(),
        window.dlsiteApi.listWorks(),
        window.dlsiteApi.getLoginStatus(),
        window.dlsiteApi.getUserProfile()
      ]);
      setSettings(s);
      setWorks(list);
      setLoginStatus(login);
      setUserProfile(profile);
      if (list.length > 0) setSelectedWorkId(list[0].workId);
      if (login.loggedIn) {
        window.dlsiteApi
          .fetchUpgradeNotifications()
          .then(setUpgrades)
          .catch(() => {});
      }
      if (initialHash === '#main-loggedin' && login.loggedIn) {
        showToast('正在后台同步已购库...');
        window.dlsiteApi
          .syncOwnedLibrary()
          .then(async (res) => {
            const refreshed = await window.dlsiteApi.listWorks();
            setWorks(refreshed);
            if (res.total > 0) showToast(res.message);
          })
          .catch(() => {});
      }
    })();

    const offProgress = window.dlsiteApi.onDownloadProgress((ev) => {
      setProgressMap((prev) => ({ ...prev, [ev.workId]: ev }));
    });

    const offWork = window.dlsiteApi.onWorkUpdated((updated) => {
      setWorks((prev) => {
        const exists = prev.some((w) => w.workId === updated.workId);
        if (!exists) return [updated, ...prev];
        return prev.map((w) => (w.workId === updated.workId ? updated : w));
      });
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
      offProgress();
      offWork();
      offOpenStoreWork();
    };
  }, []);

  const selectedWork = useMemo(
    () => works.find((w) => w.workId === selectedWorkId) || null,
    [works, selectedWorkId]
  );

  useEffect(() => {
    if (!selectedWork) {
      setVaultInfo(null);
      return;
    }
    window.dlsiteApi.getSaveVaultInfo(selectedWork.workId).then(setVaultInfo);
  }, [selectedWork?.workId, selectedWork?.status, selectedWork?.saveSourcePath, selectedWork?.saveLastSyncedAt]);

  const filteredWorks = useMemo(() => {
    return works.filter((w) => {
      if (typeFilter !== 'all' && w.workType !== typeFilter) return false;
      if (onlyInstalled && w.status !== 'installed') return false;
      if (searchQuery.trim()) {
        const q = searchQuery.toLowerCase();
        const hit =
          w.workId.toLowerCase().includes(q) ||
          w.title.toLowerCase().includes(q) ||
          w.circleName.toLowerCase().includes(q);
        if (!hit) return false;
      }
      return true;
    });
  }, [works, typeFilter, onlyInstalled, searchQuery]);

  const refreshUpgrades = async () => {
    setLoadingUpgrades(true);
    try {
      const list = await window.dlsiteApi.fetchUpgradeNotifications();
      setUpgrades(list);
    } finally {
      setLoadingUpgrades(false);
    }
  };

  const handleSyncOwned = async () => {
    setBusy(true);
    try {
      const res = await window.dlsiteApi.syncOwnedLibrary();
      await refreshLibrary();
      showToast(res.message);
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

  const handleLaunch = async (work: WorkRecord) => {
    const res = await window.dlsiteApi.launchWork(work.workId);
    showToast(res.message);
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

  const handleCheckUpdate = async (work: WorkRecord) => {
    setBusy(true);
    try {
      const res = await window.dlsiteApi.checkUpdate(work.workId);
      await refreshLibrary();
      if (res.error) showToast(`检查更新失败：${res.error}`);
      else if (res.hasUpdate) showToast(`发现新版本（更新日期：${res.remoteUpdatedAt}），可直接点击更新`);
      else showToast('当前已是最新版本');
    } finally {
      setBusy(false);
    }
  };

  const handleCheckAllUpdates = async () => {
    setBusy(true);
    try {
      const results = await window.dlsiteApi.checkAllUpdates();
      await refreshLibrary();
      const count = results.filter((r) => r.hasUpdate).length;
      showToast(count > 0 ? `检测到 ${count} 部作品有可用更新` : '已安装作品均为最新版本');
    } finally {
      setBusy(false);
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

  const handleSaveSettings = async (patch: Partial<AppSettings>) => {
    const updated = await window.dlsiteApi.saveSettings(patch);
    setSettings(updated);
    showToast('设置已保存并生效');
  };

  const storeSite = settings?.r18Enabled === false ? 'home' : 'maniax';
  const cienHomeUrl =
    settings?.r18Enabled === false ? 'https://ci-en.net/' : 'https://ci-en.dlsite.com/';
  const webviewKey = `${settings?.r18Enabled ?? true}-${settings?.locale ?? 'zh-cn'}`;

  const ownedWorkIds = useMemo(() => new Set(works.map((w) => w.workId)), [works]);

  const navigateStore = (next: StoreRoute) => {
    pushNav({ tab: 'store', storeRoute: next });
  };

  useEffect(() => {
    setLastStoreRoute({ kind: 'top' });
    setStoreReloadToken((t) => t + 1);
  }, [webviewKey]);

  useEffect(() => {
    const el = cienWebviewRef.current;
    const syncCien = () => {
      try {
        const current = el?.getURL ? el.getURL() || cienHomeUrl : cienHomeUrl;
        setCienUrlDisplay(current);
        if (isProgrammaticCienNavRef.current) {
          isProgrammaticCienNavRef.current = false;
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
          }
        } catch {
          // Ignore
        }
      }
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
    if (pEl) {
      pEl.addEventListener('did-navigate', syncPoints);
      pEl.addEventListener('did-navigate-in-page', syncPoints);
      pEl.addEventListener('did-finish-load', syncPoints);
    }

    return () => {
      if (el) {
        el.removeEventListener('dom-ready', onCienDomReady);
        el.removeEventListener('did-navigate', syncCien);
        el.removeEventListener('did-navigate-in-page', syncCien);
        el.removeEventListener('did-finish-load', syncCien);
      }
      if (pEl) {
        pEl.removeEventListener('did-navigate', syncPoints);
        pEl.removeEventListener('did-navigate-in-page', syncPoints);
        pEl.removeEventListener('did-finish-load', syncPoints);
      }
    };
  }, [webviewKey, cienHomeUrl, pointsUrl]);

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
    <div className="app-shell">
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
            >
              <SettingsIcon size={12} /> 设置
            </button>
          </div>

          <div className="steam-top-right no-drag">
            {/* Version Update Notification Bell */}
            <div className="bell-wrap">
              <button
                className={`steam-bell-btn ${bellOpen ? 'active' : ''}`}
                onClick={() => {
                  const next = !bellOpen;
                  setBellOpen(next);
                  if (next) void refreshUpgrades();
                }}
                title="版本更新通知"
              >
                <Bell size={14} />
                {upgrades.length > 0 && <span className="bell-badge">{upgrades.length}</span>}
              </button>

              {bellOpen && (
                <div className="bell-popover">
                  <div className="bell-popover-head">
                    <span>版本更新通知</span>
                    <div style={{ display: 'flex', gap: 6 }}>
                      <button
                        className="btn btn-secondary btn-sm"
                        disabled={loadingUpgrades}
                        onClick={refreshUpgrades}
                      >
                        <RefreshCw size={12} className={loadingUpgrades ? 'spin' : ''} />
                      </button>
                      <button
                        className="btn btn-secondary btn-sm"
                        onClick={() =>
                          window.dlsiteApi.openExternal('https://www.dlsite.com/home/mypage/upgrade')
                        }
                        title="打开官方更新页"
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
              )}
            </div>

            {/* Points Balance Chip (click -> buy points page) */}
            <button
              className={`steam-points-chip ${activeTab === 'points' ? 'active' : ''}`}
              onClick={() => openAccountWebUrl('https://www.ptpt-dianshu.com/')}
              title="购买点数 / 查看点数"
            >
              <Coins size={13} />
              <span>
                {userProfile.points !== undefined
                  ? `${userProfile.points.toLocaleString('en-US')} pt`
                  : '-- pt'}
              </span>
            </button>

            {/* User Avatar & Name (click -> MyPage) */}
            <button
              className={`user-profile-chip clickable ${activeTab === 'mypage' ? 'active' : ''}`}
              onClick={() => setActiveTab('mypage')}
              title={`进入 ${userProfile.displayName} 的个人主页`}
            >
              {userProfile.avatarUrl ? (
                <img className="user-avatar" src={userProfile.avatarUrl} alt={userProfile.displayName} />
              ) : (
                <span className="user-avatar-fallback">
                  <User size={12} />
                </span>
              )}
              <span className="user-name">{userProfile.displayName}</span>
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
              className={`steam-tab ${activeTab === 'library' ? 'active' : ''}`}
              onClick={() => setActiveTab('library')}
            >
              库
              <span className="steam-tab-count">{works.length}</span>
            </button>
            <button
              className={`steam-tab ${activeTab === 'wishlist' ? 'active' : ''}`}
              onClick={() => setActiveTab('wishlist')}
            >
              收藏
            </button>
            <button
              className={`steam-tab ${activeTab === 'cart' ? 'active' : ''}`}
              onClick={() => setActiveTab('cart')}
            >
              购物车
            </button>
            <button
              className={`steam-tab ${activeTab === 'mypage' ? 'active' : ''}`}
              onClick={() => setActiveTab('mypage')}
            >
              主页
            </button>
          </nav>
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
            locale={settings?.locale}
            r18Enabled={settings?.r18Enabled ?? true}
            route={currentStoreRoute}
            reloadToken={storeReloadToken}
            ownedWorkIds={ownedWorkIds}
            onNavigate={navigateStore}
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
            onOpenLibrary={() => setActiveTab('library')}
            onOpenWishlist={() => setActiveTab('wishlist')}
            onOpenUpgrades={() => {
              setBellOpen(true);
              void refreshUpgrades();
            }}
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
          />
        </section>

        {/* 3. LIBRARY TAB */}
        {activeTab === 'library' && (
          <section className="library-wrap">
            <aside className="library-sidebar">
              <div className="sidebar-controls">
                <input
                  className="search-input"
                  placeholder="搜索作品名 / RJ号 / 社团..."
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                />

                <div className="filter-row">
                  {(['all', 'game', 'voice', 'comic', 'cg'] as const).map((t) => (
                    <button
                      key={t}
                      className={`filter-chip ${typeFilter === t ? 'active' : ''}`}
                      onClick={() => setTypeFilter(t)}
                    >
                      {t === 'all' ? '全部' : WORK_TYPE_LABELS[t]}
                    </button>
                  ))}
                  <button
                    className={`filter-chip ${onlyInstalled ? 'active' : ''}`}
                    onClick={() => setOnlyInstalled((v) => !v)}
                  >
                    仅已安装
                  </button>
                </div>

                <div className="sidebar-actions">
                  <input
                    className="search-input"
                    style={{ height: 30 }}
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

                <div className="sidebar-actions">
                  <button
                    className="btn btn-secondary btn-sm"
                    style={{ flex: 1, justifyContent: 'center' }}
                    disabled={busy}
                    onClick={handleSyncOwned}
                  >
                    <RefreshCw size={13} /> 同步已购
                  </button>
                  <button
                    className="btn btn-secondary btn-sm"
                    style={{ flex: 1, justifyContent: 'center' }}
                    disabled={busy}
                    onClick={handleCheckAllUpdates}
                  >
                    <Download size={13} /> 查全部更新
                  </button>
                </div>
              </div>

              <div className="work-list">
                {filteredWorks.length === 0 ? (
                  <div className="empty-state" style={{ padding: 20 }}>
                    <div style={{ fontSize: 13 }}>库里还没有作品</div>
                    <div style={{ fontSize: 12 }}>
                      可点上方「同步已购」、输入 RJ 号，或在设置中扫描本地目录
                    </div>
                  </div>
                ) : (
                  filteredWorks.map((w) => (
                    <div
                      key={w.workId}
                      className={`work-item ${selectedWorkId === w.workId ? 'active' : ''}`}
                      onClick={() => setSelectedWorkId(w.workId)}
                    >
                      {w.coverUrl ? (
                        <img className="work-item-thumb" src={w.coverUrl} alt={w.title} />
                      ) : (
                        <div className="work-item-thumb" />
                      )}
                      <div className="work-item-info">
                        <div className={`work-item-title ${w.status !== 'installed' ? 'muted' : ''}`}>
                          {w.title}
                        </div>
                        <div className="work-item-meta">
                          {w.status === 'installed' && <span className="dot-installed" />}
                          {w.hasUpdate && <span className="dot-update" title="有可用更新" />}
                          <span>{w.workId}</span>
                          <span>· {WORK_TYPE_LABELS[w.workType]}</span>
                        </div>
                      </div>
                    </div>
                  ))
                )}
              </div>
            </aside>

            <div className="detail-pane">
              {!selectedWork ? (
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
                      {selectedWork.coverUrl ? (
                        <img className="hero-cover" src={selectedWork.coverUrl} alt={selectedWork.title} />
                      ) : (
                        <div className="hero-cover" />
                      )}
                      <div className="hero-text">
                        <div className="hero-id-row">
                          <span className="type-pill">
                            {WORK_TYPE_LABELS[selectedWork.workType]}
                            {selectedWork.dlsiteTypeCode ? ` · ${selectedWork.dlsiteTypeCode}` : ''}
                          </span>
                          <span>{selectedWork.workId}</span>
                          {selectedWork.hasUpdate && <span className="update-pill">检测到新版本</span>}
                        </div>
                        <h1 className="hero-title">{selectedWork.title}</h1>
                        <div className="hero-circle">
                          社团：{selectedWork.circleName || '未知社团'}
                        </div>
                        <div className="tag-list">
                          {selectedWork.tags.slice(0, 10).map((tag) => (
                            <span className="tag" key={tag}>
                              {tag}
                            </span>
                          ))}
                        </div>
                      </div>
                    </div>
                  </div>

                  {/* Steam Action Bar */}
                  <div className="action-strip">
                    {selectedWork.status === 'installed' ? (
                      <>
                        <button className="btn btn-play" onClick={() => handleLaunch(selectedWork)}>
                          <Play size={16} /> {selectedWork.workType === 'game' ? '开始游戏' : '打开目录'}
                        </button>
                        {selectedWork.hasUpdate && (
                          <button
                            className="btn btn-warn"
                            onClick={() => handleInstallOrUpdate(selectedWork, false)}
                          >
                            <Download size={15} /> 直接更新
                          </button>
                        )}
                      </>
                    ) : selectedWork.status === 'downloading' || selectedWork.status === 'extracting' ? (
                      <button className="btn btn-primary" disabled>
                        {progressMap[selectedWork.workId]?.message || '处理中...'}
                      </button>
                    ) : (
                      <button
                        className="btn btn-primary"
                        onClick={() => handleInstallOrUpdate(selectedWork, false)}
                      >
                        <Download size={15} /> 从 DLsite 下载安装
                      </button>
                    )}

                    <button
                      className="btn btn-secondary"
                      onClick={() => handleInstallOrUpdate(selectedWork, true)}
                    >
                      导入本地压缩包安装/更新
                    </button>

                    <button
                      className="btn btn-secondary"
                      disabled={busy}
                      onClick={() => handleCheckUpdate(selectedWork)}
                    >
                      <RefreshCw size={14} /> 检查更新
                    </button>

                    {selectedWork.status === 'installed' && (
                      <button
                        className="btn btn-danger"
                        onClick={() => {
                          setDeleteSavesChecked(false);
                          setUninstallTarget(selectedWork);
                        }}
                      >
                        <Trash2 size={14} /> 卸载
                      </button>
                    )}

                    <div className="stat-block">
                      <span className="stat-label">游玩时长</span>
                      <span className="stat-value">{formatPlayTime(selectedWork.playTimeSec)}</span>
                    </div>

                    <div className="stat-block">
                      <span className="stat-label">本地版本 / 官网更新</span>
                      <span className="stat-value">
                        {selectedWork.installedVersion
                          ? selectedWork.installedVersion.slice(0, 10)
                          : '未安装'}{' '}
                        /{' '}
                        {selectedWork.remoteUpdatedAt
                          ? selectedWork.remoteUpdatedAt.slice(0, 10)
                          : '未知'}
                      </span>
                    </div>
                  </div>

                  {/* Detail Cards */}
                  <div className="detail-body">
                    <div className="card">
                      <h3 className="card-title">
                        <Gamepad2 size={16} /> 启动与日区转区设置
                      </h3>
                      <label className="toggle-label">
                        <input
                          type="checkbox"
                          checked={selectedWork.useLocaleEmulator}
                          onChange={(e) => handleToggleLE(selectedWork, e.target.checked)}
                        />
                        <span>启用 Locale Emulator 日区转区启动</span>
                      </label>
                      <div className="kv-row">
                        <span className="kv-label">安装目录</span>
                        <span className="kv-val">{selectedWork.installDir || '未安装'}</span>
                      </div>
                      <div className="kv-row">
                        <span className="kv-label">启动程序</span>
                        <span className="kv-val">{selectedWork.exePath || '未指定'}</span>
                      </div>
                      <div className="card-actions">
                        <button
                          className="btn btn-secondary btn-sm"
                          onClick={() => handlePickExe(selectedWork)}
                        >
                          指定启动程序 (.exe)
                        </button>
                        {selectedWork.installDir && (
                          <button
                            className="btn btn-secondary btn-sm"
                            onClick={() => window.dlsiteApi.openPath(selectedWork.installDir)}
                          >
                            <FolderOpen size={13} /> 打开游戏目录
                          </button>
                        )}
                      </div>
                    </div>

                    <div className="card">
                      <h3 className="card-title">
                        <Save size={16} /> 统一独立存档仓库
                      </h3>
                      <div className="kv-row">
                        <span className="kv-label">识别引擎</span>
                        <span className="kv-val">
                          {ENGINE_LABELS[vaultInfo?.detectedEngine || selectedWork.saveEngine]}
                        </span>
                      </div>
                      <div className="kv-row">
                        <span className="kv-label">游戏存档路径</span>
                        <span className="kv-val">{vaultInfo?.gameSavePath || '未绑定'}</span>
                      </div>
                      <div className="kv-row">
                        <span className="kv-label">独立仓库状态</span>
                        <span className="kv-val">
                          {vaultInfo?.hasVaultFiles
                            ? `${vaultInfo.fileCount} 个文件 (${formatBytes(vaultInfo.totalBytes)})`
                            : '暂无备份（卸载游戏不会自动删除此处存档）'}
                        </span>
                      </div>
                      <div className="kv-row">
                        <span className="kv-label">仓库位置</span>
                        <span className="kv-val">{vaultInfo?.vaultPath || '-'}</span>
                      </div>
                      <div className="card-actions">
                        <button
                          className="btn btn-secondary btn-sm"
                          onClick={async () => {
                            const res = await window.dlsiteApi.syncSavesToVault(selectedWork.workId);
                            const info = await window.dlsiteApi.getSaveVaultInfo(selectedWork.workId);
                            setVaultInfo(info);
                            showToast(res.message);
                          }}
                        >
                          立即备份到仓库
                        </button>
                        <button
                          className="btn btn-secondary btn-sm"
                          onClick={async () => {
                            const res = await window.dlsiteApi.restoreSavesFromVault(selectedWork.workId);
                            showToast(res.message);
                          }}
                        >
                          从仓库恢复到游戏
                        </button>
                        <button
                          className="btn btn-secondary btn-sm"
                          onClick={() => handlePickSaveFolder(selectedWork)}
                        >
                          手动绑定存档目录
                        </button>
                        {vaultInfo?.vaultPath && (
                          <button
                            className="btn btn-secondary btn-sm"
                            onClick={() => window.dlsiteApi.openPath(vaultInfo.vaultPath)}
                          >
                            <FolderOpen size={13} /> 打开仓库
                          </button>
                        )}
                      </div>
                    </div>
                  </div>
                </>
              )}
            </div>
          </section>
        )}

        {/* 4. WISHLIST TAB */}
        {activeTab === 'wishlist' && (
          <CollectionView
            kind="wishlist"
            locale={settings?.locale}
            onOpenLibraryWork={(id) => {
              setActiveTab('library', id);
            }}
            onOpenStoreWork={(work) => {
              navigateStore({ kind: 'work', work });
            }}
            onNotify={showToast}
          />
        )}

        {/* 5. CART TAB */}
        {activeTab === 'cart' && (
          <CollectionView
            kind="cart"
            locale={settings?.locale}
            onOpenLibraryWork={(id) => {
              setActiveTab('library', id);
            }}
            onOpenStoreWork={(work) => {
              navigateStore({ kind: 'work', work });
            }}
            onNotify={showToast}
          />
        )}

        {/* SETTINGS TAB */}
        {activeTab === 'settings' && settings && (
          <section className="page-container">
            <div className="card">
              <h3 className="card-title">
                <Store size={16} /> 内容分级与语言地区
              </h3>
              <label className="toggle-label">
                <input
                  type="checkbox"
                  checked={settings.r18Enabled}
                  onChange={(e) => handleSaveSettings({ r18Enabled: e.target.checked })}
                />
                <span>显示 R18 / 成人同人内容（同时作用于商店与 Ci-en）</span>
              </label>

              <div className="form-group">
                <span className="form-label">语言与地区</span>
                <select
                  className="text-input"
                  value={settings.locale}
                  onChange={(e) => handleSaveSettings({ locale: e.target.value as AppLocale })}
                >
                  <option value="zh-cn">简体中文 (中国大陆)</option>
                  <option value="zh-tw">繁體中文 (台灣 / 香港)</option>
                  <option value="ja-jp">日本語 (日本)</option>
                  <option value="en-us">English (Global)</option>
                </select>
              </div>
            </div>

            <div className="card">
              <h3 className="card-title">
                <Globe size={16} /> 网络与本地代理
              </h3>
              <label className="toggle-label">
                <input
                  type="checkbox"
                  checked={settings.proxyEnabled}
                  onChange={(e) => handleSaveSettings({ proxyEnabled: e.target.checked })}
                />
                <span>启用本地代理访问 DLsite</span>
              </label>
              <div className="form-group">
                <span className="form-label">代理地址（默认 127.0.0.1:7890）</span>
                <div className="input-row">
                  <input
                    className="text-input"
                    value={settings.proxyUrl}
                    onChange={(e) => setSettings({ ...settings, proxyUrl: e.target.value })}
                  />
                  <button
                    className="btn btn-secondary"
                    onClick={() => handleSaveSettings({ proxyUrl: settings.proxyUrl })}
                  >
                    保存
                  </button>
                  <button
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

            <div className="card">
              <h3 className="card-title">
                <HardDrive size={16} /> 目录与独立存档位置
              </h3>
              <div className="form-group">
                <span className="form-label">游戏统一安装目录</span>
                <div className="input-row">
                  <input className="text-input" value={settings.gamesDir} readOnly />
                  <button
                    className="btn btn-secondary"
                    onClick={async () => {
                      const dir = await window.dlsiteApi.pickFolder('选择游戏安装目录');
                      if (dir) handleSaveSettings({ gamesDir: dir });
                    }}
                  >
                    浏览
                  </button>
                  <button
                    className="btn btn-secondary"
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

              <div className="form-group">
                <span className="form-label">独立存档总仓库（删除游戏默认保留此处存档）</span>
                <div className="input-row">
                  <input className="text-input" value={settings.savesDir} readOnly />
                  <button
                    className="btn btn-secondary"
                    onClick={async () => {
                      const dir = await window.dlsiteApi.pickFolder('选择独立存档仓库目录');
                      if (dir) handleSaveSettings({ savesDir: dir });
                    }}
                  >
                    浏览
                  </button>
                </div>
              </div>
            </div>

            <div className="card">
              <h3 className="card-title">
                <Gamepad2 size={16} /> 转区与解压工具
              </h3>
              <div className="form-group">
                <span className="form-label">Locale Emulator 路径（选择 LEProc.exe）</span>
                <div className="input-row">
                  <input
                    className="text-input"
                    placeholder="例如：D:\Tools\Locale.Emulator\LEProc.exe"
                    value={settings.localeEmulatorPath}
                    onChange={(e) => setSettings({ ...settings, localeEmulatorPath: e.target.value })}
                  />
                  <button
                    className="btn btn-secondary"
                    onClick={async () => {
                      const f = await window.dlsiteApi.pickFile('选择 LEProc.exe', [
                        { name: 'Locale Emulator', extensions: ['exe'] }
                      ]);
                      if (f) handleSaveSettings({ localeEmulatorPath: f });
                    }}
                  >
                    选择 LEProc.exe
                  </button>
                </div>
              </div>

              <div className="form-group">
                <span className="form-label">7-Zip 路径（可选，留空则使用内置 7za）</span>
                <div className="input-row">
                  <input
                    className="text-input"
                    placeholder="留空默认使用内置解压程序"
                    value={settings.sevenZipPath}
                    onChange={(e) => setSettings({ ...settings, sevenZipPath: e.target.value })}
                  />
                  <button
                    className="btn btn-secondary"
                    onClick={async () => {
                      const f = await window.dlsiteApi.pickFile('选择 7z.exe', [
                        { name: '7-Zip', extensions: ['exe'] }
                      ]);
                      if (f) handleSaveSettings({ sevenZipPath: f });
                    }}
                  >
                    选择 7z.exe
                  </button>
                </div>
              </div>
            </div>
          </section>
        )}
      </main>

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

      {toast && <div className="toast">{toast}</div>}
    </div>
  );
}
