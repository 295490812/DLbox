import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  Download,
  FolderOpen,
  Gamepad2,
  Globe,
  HardDrive,
  LogOut,
  Play,
  Plus,
  RefreshCw,
  RotateCw,
  Save,
  Settings as SettingsIcon,
  ShieldCheck,
  Store,
  Trash2
} from 'lucide-react';
import type {
  AppSettings,
  DownloadProgressEvent,
  LoginStatus,
  SaveVaultInfo,
  WorkRecord,
  WorkType
} from '../shared/types';
import LoginGate from './LoginGate';

type TabKey = 'store' | 'library' | 'downloads' | 'settings';
type AuthPhase = 'checking' | 'login' | 'ready';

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
  const [authPhase, setAuthPhase] = useState<AuthPhase>('checking');
  const [activeTab, setActiveTab] = useState<TabKey>('store');
  const [works, setWorks] = useState<WorkRecord[]>([]);
  const [selectedWorkId, setSelectedWorkId] = useState<string>('');
  const [settings, setSettings] = useState<AppSettings | null>(null);
  const [loginStatus, setLoginStatus] = useState<LoginStatus>({
    loggedIn: false,
    cookieCount: 0,
    message: '检测中...'
  });
  const [progressMap, setProgressMap] = useState<Record<string, DownloadProgressEvent>>({});
  const [vaultInfo, setVaultInfo] = useState<SaveVaultInfo | null>(null);
  const [toast, setToast] = useState<string>('');

  // Library filters
  const [searchQuery, setSearchQuery] = useState('');
  const [typeFilter, setTypeFilter] = useState<WorkType | 'all'>('all');
  const [onlyInstalled, setOnlyInstalled] = useState(false);
  const [addIdInput, setAddIdInput] = useState('');
  const [busy, setBusy] = useState(false);

  // Store webview state
  const webviewRef = useRef<any>(null);
  const [storeUrl, setStoreUrl] = useState('https://www.dlsite.com/maniax/');
  const [storeInput, setStoreInput] = useState('https://www.dlsite.com/maniax/');

  // Uninstall confirmation modal
  const [uninstallTarget, setUninstallTarget] = useState<WorkRecord | null>(null);
  const [deleteSavesChecked, setDeleteSavesChecked] = useState(false);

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

  const refreshLogin = async () => {
    const status = await window.dlsiteApi.getLoginStatus();
    setLoginStatus(status);
  };

  useEffect(() => {
    (async () => {
      const [s, list, login] = await Promise.all([
        window.dlsiteApi.getSettings(),
        window.dlsiteApi.listWorks(),
        window.dlsiteApi.getLoginStatus()
      ]);
      setSettings(s);
      setWorks(list);
      setLoginStatus(login);
      if (list.length > 0) setSelectedWorkId(list[0].workId);
      setAuthPhase(login.loggedIn ? 'ready' : 'login');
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

    return () => {
      offProgress();
      offWork();
    };
  }, []);

  // Track webview URL changes & login cookies
  useEffect(() => {
    const el = webviewRef.current;
    if (!el) return;
    const onNav = (e: any) => {
      if (e?.url) {
        setStoreUrl(e.url);
        setStoreInput(e.url);
      }
      refreshLogin();
    };
    el.addEventListener('did-navigate', onNav);
    el.addEventListener('did-navigate-in-page', onNav);
    return () => {
      el.removeEventListener('did-navigate', onNav);
      el.removeEventListener('did-navigate-in-page', onNav);
    };
  }, [activeTab]);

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

  const activeDownloadsCount = useMemo(
    () => Object.values(progressMap).filter((p) => p.stage === 'downloading' || p.stage === 'extracting').length,
    [progressMap]
  );

  const detectedStoreWorkId = useMemo(() => {
    const m = storeUrl.toUpperCase().match(/\b([RVB]J\d{6,8})\b/);
    return m ? m[1] : null;
  }, [storeUrl]);

  const handleSyncOwned = async () => {
    setBusy(true);
    try {
      const res = await window.dlsiteApi.syncOwnedLibrary();
      await refreshLibrary();
      await refreshLogin();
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
      setActiveTab('library');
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

  const handleLoginSuccess = async () => {
    await refreshLogin();
    setAuthPhase('ready');
    setActiveTab('store');
    showToast('已登录 DLsite，正在后台同步已购库...');
    window.dlsiteApi
      .syncOwnedLibrary()
      .then(async (res) => {
        await refreshLibrary();
        if (res.total > 0) showToast(res.message);
      })
      .catch(() => {});
  };

  const handleLogout = async () => {
    await window.dlsiteApi.logout();
    setLoginStatus({ loggedIn: false, cookieCount: 0, message: '已退出登录' });
    setAuthPhase('login');
  };

  if (authPhase === 'checking') {
    return (
      <div className="splash-screen">
        <div className="splash-title">
          <span className="brand-dot" />
          <span>DLsite Client</span>
        </div>
        <div className="splash-sub">正在检查 DLsite 登录会话...</div>
      </div>
    );
  }

  if (authPhase === 'login') {
    return (
      <LoginGate
        settings={settings}
        onUpdateSettings={handleSaveSettings}
        onLoginSuccess={handleLoginSuccess}
        onEnterOffline={() => {
          setAuthPhase('ready');
          setActiveTab('library');
        }}
      />
    );
  }

  return (
    <div className="app-shell">
      {/* Top Bar */}
      <header className="topbar">
        <div className="topbar-left">
          <div className="brand">
            <span className="brand-dot" />
            <span>DLsite Client</span>
          </div>
          <nav className="nav-tabs">
            <button
              className={`nav-tab ${activeTab === 'store' ? 'active' : ''}`}
              onClick={() => setActiveTab('store')}
            >
              <Store size={16} /> 商店
            </button>
            <button
              className={`nav-tab ${activeTab === 'library' ? 'active' : ''}`}
              onClick={() => setActiveTab('library')}
            >
              <Gamepad2 size={16} /> 库
              <span className="nav-badge">{works.length}</span>
            </button>
            <button
              className={`nav-tab ${activeTab === 'downloads' ? 'active' : ''}`}
              onClick={() => setActiveTab('downloads')}
            >
              <Download size={16} /> 下载与更新
              {activeDownloadsCount > 0 && <span className="nav-badge">{activeDownloadsCount}</span>}
            </button>
            <button
              className={`nav-tab ${activeTab === 'settings' ? 'active' : ''}`}
              onClick={() => setActiveTab('settings')}
            >
              <SettingsIcon size={16} /> 设置
            </button>
          </nav>
        </div>

        <div className="topbar-right">
          {loginStatus.loggedIn ? (
            <>
              <span className="status-pill ok">
                <ShieldCheck size={14} /> DLsite 已登录
              </span>
              <button
                className="btn btn-secondary btn-sm"
                onClick={handleLogout}
                title="退出登录 / 切换账号"
              >
                <LogOut size={13} /> 退出登录
              </button>
            </>
          ) : (
            <button
              className="btn btn-primary btn-sm"
              onClick={() => setAuthPhase('login')}
            >
              登录 DLsite
            </button>
          )}
          {settings?.proxyEnabled && (
            <span className="status-pill">
              <Globe size={14} /> 代理 {settings.proxyUrl.replace(/^https?:\/\//, '')}
            </span>
          )}
        </div>
      </header>

      <main className="main-area">
        {/* STORE TAB */}
        <section className="store-wrap" style={{ display: activeTab === 'store' ? 'flex' : 'none' }}>
          <div className="store-toolbar">
            <button
              className="btn btn-secondary btn-sm"
              onClick={() => webviewRef.current?.goBack()}
              title="后退"
            >
              <ArrowLeft size={14} />
            </button>
            <button
              className="btn btn-secondary btn-sm"
              onClick={() => webviewRef.current?.goForward()}
              title="前进"
            >
              <ArrowRight size={14} />
            </button>
            <button
              className="btn btn-secondary btn-sm"
              onClick={() => webviewRef.current?.reload()}
              title="刷新"
            >
              <RotateCw size={14} />
            </button>

            <button
              className="btn btn-secondary btn-sm"
              onClick={() => webviewRef.current?.loadURL('https://www.dlsite.com/maniax/')}
            >
              同人(Maniax)
            </button>
            <button
              className="btn btn-secondary btn-sm"
              onClick={() => webviewRef.current?.loadURL('https://www.dlsite.com/home/')}
            >
              全年龄(Home)
            </button>
            <button
              className="btn btn-secondary btn-sm"
              onClick={() => webviewRef.current?.loadURL('https://www.dlsite.com/maniax/mypage/userbuy')}
            >
              我的已购
            </button>

            <input
              className="store-url-input"
              value={storeInput}
              onChange={(e) => setStoreInput(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && storeInput.trim()) {
                  webviewRef.current?.loadURL(storeInput.trim());
                }
              }}
            />

            {detectedStoreWorkId && (
              <button
                className="btn btn-primary btn-sm"
                disabled={busy}
                onClick={() => handleAddById(detectedStoreWorkId)}
              >
                <Plus size={14} /> 加入库 ({detectedStoreWorkId})
              </button>
            )}

            <button className="btn btn-secondary btn-sm" disabled={busy} onClick={handleSyncOwned}>
              <RefreshCw size={14} /> 同步已购库
            </button>
          </div>

          <webview
            ref={webviewRef}
            className="store-webview"
            src="https://www.dlsite.com/maniax/"
          />
        </section>

        {/* LIBRARY TAB */}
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
                      可以在「商店」登录后点同步已购，或者输入 RJ 号 / 在设置中扫描本地目录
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
                    {/* Launch & Locale Emulator Card */}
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

                    {/* Independent Save Vault Card */}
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

        {/* DOWNLOADS TAB */}
        {activeTab === 'downloads' && (
          <section className="page-container">
            <div className="card">
              <h3 className="card-title">
                <Download size={16} /> 下载与解压任务
              </h3>
              {Object.values(progressMap).length === 0 ? (
                <div style={{ color: 'var(--text-secondary)', fontSize: 13 }}>
                  当前没有进行中或最近的下载任务。
                </div>
              ) : (
                Object.values(progressMap).map((item) => (
                  <div key={item.workId} style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                    <div className="kv-row">
                      <strong>{item.workId}</strong>
                      <span>{item.message}</span>
                    </div>
                    <div className="progress-bar-bg">
                      <div className="progress-bar-fill" style={{ width: `${item.percent}%` }} />
                    </div>
                  </div>
                ))
              )}
            </div>

            <div className="card">
              <h3 className="card-title">
                <RefreshCw size={16} /> 可用更新
              </h3>
              {works.filter((w) => w.hasUpdate).length === 0 ? (
                <div style={{ color: 'var(--text-secondary)', fontSize: 13 }}>
                  暂无待更新作品。
                </div>
              ) : (
                works
                  .filter((w) => w.hasUpdate)
                  .map((w) => (
                    <div key={w.workId} className="kv-row">
                      <span>
                        {w.title} ({w.workId})
                      </span>
                      <button
                        className="btn btn-warn btn-sm"
                        onClick={() => handleInstallOrUpdate(w, false)}
                      >
                        立即更新
                      </button>
                    </div>
                  ))
              )}
            </div>
          </section>
        )}

        {/* SETTINGS TAB */}
        {activeTab === 'settings' && settings && (
          <section className="page-container">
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
