import { spawn, type ChildProcess } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import {
  app,
  BrowserWindow,
  dialog,
  ipcMain,
  Menu,
  nativeImage,
  net,
  protocol,
  screen,
  session,
  shell,
  Tray
} from 'electron';
import type {
  AppLocale,
  AppSettings,
  AppUpdateCheckResult,
  AppUpdateDownloadRequest,
  AppUpdateProgressEvent,
  CienFeedMode,
  DownloadTrialInput,
  GameScreenshotItem,
  LibraryCollection,
  LoginResult,
  MediaViewerPayload,
  OAuthProvider,
  SavedLoginCredentials,
  StoreFeedMode,
  StoreFloor,
  StoreSearchFilters,
  StoreSite,
  StoreSortOrder,
  SubtitleActionsRect,
  SubtitleAudioAction,
  SubtitleOverlayState,
  SubtitlePrefs,
  WorkRecord
} from '../shared/types';
import {
  clearDownloadHistory,
  deleteDownloadHistoryItem,
  getDiscoveredDlcs,
  getDownloadHistory,
  getLibraryCollections,
  getPlayPlaylists,
  getSavedLoginCredentials,
  getSettings,
  getWork,
  initDatabase,
  listWorks,
  mergeWorkDetailMeta,
  saveLibraryCollections,
  saveSavedLoginCredentials,
  saveSettings,
  touchWorkLastPlayed,
  upsertWork
} from './db';
import { fetchCienFeed } from './cien';
import {
  clearPlayRuntimeCaches,
  fetchPlayCdnWithAutoRetry,
  fetchPlayWorkContent,
  registerLocalVideoSession,
  serveLocalPlayFile,
  stopLocalPlayServer
} from './dlsitePlay';

protocol.registerSchemesAsPrivileged([
  {
    scheme: 'dlsite-play',
    privileges: {
      standard: true,
      secure: true,
      supportFetchAPI: true,
      stream: true,
      corsEnabled: true
    }
  }
]);

// Preserve legacy userData directory (%APPDATA%\dlsite-client) when upgrading from dlsite-client -> DLbox
try {
  const appDataDir = app.getPath('appData');
  const legacyUserData = path.join(appDataDir, 'dlsite-client');
  const newUserData = path.join(appDataDir, 'dlbox');
  if (
    fs.existsSync(path.join(legacyUserData, 'dlsite-client.sqlite')) &&
    !fs.existsSync(path.join(newUserData, 'dlsite-client.sqlite'))
  ) {
    app.setPath('userData', legacyUserData);
  }
} catch {
  // Ignore userData fallback check error
}
import {
  addToCart,
  addToWishlist,
  clearAllAccountCaches,
  fetchCart,
  fetchCartData,
  fetchFollowList,
  fetchOwnedCoupons,
  fetchUpgradeNotifications,
  fetchWishlist,
  fetchWishlistData,
  getCachedCartSnapshot,
  getCachedFollowListSnapshot,
  getCachedWishlistSnapshot,
  getCartAndWishlistIds,
  getUserProfile,
  removeFromCart,
  removeFromWishlist,
  setActiveCouponAccount,
  setCartItemSelected,
  unfollowCreator
} from './dlsiteAccount';
import {
  addTrackToPlayPlaylist,
  checkAllInstalledUpdates,
  checkWorkUpdate,
  createPlayPlaylist,
  deletePlayPlaylist,
  fetchWorkMetadata,
  getLoginStatus,
  hydrateLibraryPlayMeta,
  loginWithPassword,
  logoutDlsite,
  removeTrackFromPlayPlaylist,
  renamePlayMylist,
  renamePlayPlaylist,
  syncDlsitePlayLists,
  syncOwnedLibrary,
  updatePlayMylistWork
} from './dlsite';
import {
  clearStoreCache,
  fetchCircleProfile,
  fetchGenreList,
  fetchSeriesProfile,
  fetchSingleProduct,
  fetchStoreAnnounce,
  fetchStoreCampaign,
  fetchStoreCampaignTypeCounts,
  fetchStoreCategoryRanking,
  fetchStoreFeed,
  fetchStoreHome,
  fetchStoreLatestReleaseGroups,
  fetchStoreReleaseCalendar,
  fetchStoreWorkDetail,
  followCircle,
  scanUnownedDlcsForLibrary,
  syncDlsiteLocaleCookie
} from './store';
import { translateTexts } from './translate';
import {
  applyPatchToWork,
  cancelDownload,
  detectBestExecutable,
  installDlcIntoBaseWork,
  installOrUpdateWork,
  isInternalDownloaderWebContents,
  pauseDownload,
  registerDownloadController,
  removeWorkCompletely,
  resumeDownload,
  scanLocalLibrary,
  uninstallWork,
  unregisterDownloadController
} from './downloader';
import { getRunningWorkIds, launchWork, stopWork } from './launcher';
import {
  fetchWorkActivationKey,
  getSoftDenchiStatus,
  installSoftDenchiRuntime,
  openSoftDenchiMeter,
  saveWorkActivationKey
} from './softdenchi';
import {
  applyStaticDemosaic,
  inspectUnityDemosaic,
  installDynamicDemosaic,
  openDemosaicTexturesDir,
  restoreStaticDemosaic,
  scanStaticDemosaic,
  toggleDynamicDemosaic,
  uninstallDynamicDemosaic
} from './unityDemosaic';
import { backupSavesToVault, getSaveVaultInfo, restoreSavesBeforeLaunch } from './saveVault';
import {
  copyLocalImageToCoverCache,
  detectLocalCoverForWork,
  detectLocalWorkType,
  extractDlsiteIdFromFolder,
  findFuzzyMatchingWork,
  getCoversRootDir,
  mergeWorkVersionSlot
} from './localMedia';
import {
  cancelAppUpdateDownload,
  checkForAppUpdate,
  downloadAndInstallAppUpdate
} from './appUpdater';
import { t as i18nT } from '../shared/i18n';

let mainWindow: BrowserWindow | null = null;
let mainWindowPreloadedOnly = false;
let mainWindowReadyPromise: Promise<void> | null = null;
let loginWindow: BrowserWindow | null = null;
let mediaViewerWindow: BrowserWindow | null = null;
let subtitleWindow: BrowserWindow | null = null;
let appTray: Tray | null = null;
let isAppQuitting = false;
const externalVideoProcs = new Set<ChildProcess>();
const mediaViewerSessions = new Map<string, MediaViewerPayload>();
let latestSubtitleState: SubtitleOverlayState = { text: '', trackTitle: '', isPlaying: false };
let latestSubtitlePrefs: SubtitlePrefs = {
  opacity: 0.96,
  activeColor: '#38bdf8',
  baseColor: '#f1f5f9',
  bgColor: 'rgba(10, 14, 24, 0.28)',
  fontSize: 26,
  locked: false,
  disableSweep: false
};
let subtitleLocked = false;
let subtitleHoverTimer: NodeJS.Timeout | null = null;
let subtitleLastHoverZone: 'none' | 'window' | 'actions' = 'none';
let subtitleIgnoreMouseActive = false;
let subtitleDragOrigin: {
  offsetX: number;
  offsetY: number;
  width: number;
  height: number;
  lastX: number;
  lastY: number;
} | null = null;
let subtitleActionsRect: SubtitleActionsRect | null = null;
let subtitleInteracting = false;

function stopSubtitleHoverPolling(): void {
  if (subtitleHoverTimer) {
    clearInterval(subtitleHoverTimer);
    subtitleHoverTimer = null;
  }
  subtitleLastHoverZone = 'none';
  subtitleIgnoreMouseActive = false;
  subtitleInteracting = false;
}

function syncSubtitleHoverZone(): void {
  if (!subtitleWindow || subtitleWindow.isDestroyed()) {
    stopSubtitleHoverPolling();
    return;
  }
  if (subtitleDragOrigin) return;
  const b = subtitleWindow.getBounds();
  const pt = screen.getCursorScreenPoint();
  const inWindow =
    pt.x >= b.x && pt.x <= b.x + b.width && pt.y >= b.y && pt.y <= b.y + b.height;
  let inActions = subtitleInteracting;
  if (!inActions) {
    if (subtitleActionsRect && subtitleActionsRect.width > 0 && subtitleActionsRect.height > 0) {
      const pad = 10;
      const ax = b.x + subtitleActionsRect.x;
      const ay = b.y + subtitleActionsRect.y;
      inActions =
        pt.x >= ax - pad &&
        pt.x <= ax + subtitleActionsRect.width + pad &&
        pt.y >= ay - pad &&
        pt.y <= ay + subtitleActionsRect.height + pad;
    } else {
      const centerX = b.x + b.width / 2;
      inActions =
        pt.x >= centerX - 140 && pt.x <= centerX + 140 && pt.y >= b.y && pt.y <= b.y + 56;
    }
  }
  const zone: 'none' | 'window' | 'actions' = inActions ? 'actions' : inWindow ? 'window' : 'none';

  if (subtitleLocked) {
    const shouldIgnore = zone !== 'actions';
    if (shouldIgnore !== subtitleIgnoreMouseActive) {
      subtitleIgnoreMouseActive = shouldIgnore;
      if (shouldIgnore) {
        subtitleWindow.setIgnoreMouseEvents(true, { forward: true });
      } else {
        subtitleWindow.setIgnoreMouseEvents(false);
      }
    }
  } else if (subtitleIgnoreMouseActive) {
    subtitleIgnoreMouseActive = false;
    subtitleWindow.setIgnoreMouseEvents(false);
  }

  if (zone !== subtitleLastHoverZone) {
    subtitleLastHoverZone = zone;
    subtitleWindow.webContents.send('subtitle:hoverZone', zone);
  }
}

function startSubtitleHoverPolling(): void {
  if (!subtitleWindow || subtitleWindow.isDestroyed()) return;
  syncSubtitleHoverZone();
  if (!subtitleHoverTimer) {
    subtitleHoverTimer = setInterval(syncSubtitleHoverZone, 60);
  }
}

function applySubtitleLockState(locked: boolean): void {
  subtitleLocked = locked;
  rebuildTrayMenu(getSettings().locale || 'zh-cn');
  if (!subtitleWindow || subtitleWindow.isDestroyed()) {
    stopSubtitleHoverPolling();
    return;
  }
  if (!locked) {
    subtitleIgnoreMouseActive = false;
    subtitleWindow.setIgnoreMouseEvents(false);
  }
  startSubtitleHoverPolling();
}

function resolveAppIconPath(preferIco = true): string | undefined {
  const names = preferIco ? ['icon.ico', 'icon.png'] : ['icon.png', 'icon.ico'];
  const bases = [
    process.resourcesPath || '',
    path.join(app.getAppPath(), 'resources'),
    path.join(process.cwd(), 'resources')
  ];
  for (const base of bases) {
    if (!base || base.includes('.asar')) continue;
    for (const name of names) {
      const candidate = path.join(base, name);
      if (fs.existsSync(candidate)) {
        return candidate;
      }
    }
  }
  return undefined;
}

function createTrayIcon() {
  const iconPath = resolveAppIconPath(process.platform === 'win32');
  if (iconPath) {
    const img = nativeImage.createFromPath(iconPath);
    if (!img.isEmpty()) {
      return iconPath.toLowerCase().endsWith('.ico') ? img : img.resize({ width: 32, height: 32 });
    }
  }
  // Built-in 16x16 BGRA rounded blue badge with white play triangle (zero external asset dependency)
  const size = 16;
  const buf = Buffer.alloc(size * size * 4);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const idx = (y * size + x) * 4;
      const inCorner =
        (x < 2 && y < 2) ||
        (x >= size - 2 && y < 2) ||
        (x < 2 && y >= size - 2) ||
        (x >= size - 2 && y >= size - 2);
      if (inCorner) {
        buf[idx] = 0;
        buf[idx + 1] = 0;
        buf[idx + 2] = 0;
        buf[idx + 3] = 0;
        continue;
      }
      // Small white play triangle in center
      const inTriangle = x >= 6 && x <= 11 && y >= 4 + Math.floor((x - 6) * 0.65) && y <= 11 - Math.floor((x - 6) * 0.65);
      if (inTriangle) {
        buf[idx] = 255;     // B
        buf[idx + 1] = 255; // G
        buf[idx + 2] = 255; // R
        buf[idx + 3] = 255; // A
      } else {
        // Sky/royal blue gradient
        buf[idx] = Math.min(255, 225 + y * 2);     // B
        buf[idx + 1] = Math.min(255, 118 + y * 4); // G
        buf[idx + 2] = Math.min(255, 24 + y);      // R
        buf[idx + 3] = 255;                        // A
      }
    }
  }
  return nativeImage.createFromBitmap(buf, { width: size, height: size });
}

function showMainWindowFromTray(): void {
  if (mainWindow && !mainWindow.isDestroyed()) {
    if (mainWindow.isMinimized()) mainWindow.restore();
    mainWindow.show();
    mainWindow.focus();
  } else if (loginWindow && !loginWindow.isDestroyed()) {
    if (loginWindow.isMinimized()) loginWindow.restore();
    loginWindow.show();
    loginWindow.focus();
  }
}

function cleanupAuxiliaryWindowsAndPlayers(): void {
  stopLocalPlayServer();

  for (const proc of externalVideoProcs) {
    try {
      if (proc.pid && process.platform === 'win32') {
        const killer = spawn('taskkill', ['/PID', String(proc.pid), '/T', '/F'], {
          windowsHide: true,
          stdio: 'ignore'
        });
        killer.unref();
      } else {
        proc.kill();
      }
    } catch {
      // ignore
    }
  }
  externalVideoProcs.clear();

  if (subtitleWindow && !subtitleWindow.isDestroyed()) {
    subtitleWindow.destroy();
    subtitleWindow = null;
  }
  if (mediaViewerWindow && !mediaViewerWindow.isDestroyed()) {
    mediaViewerWindow.destroy();
    mediaViewerWindow = null;
  }
  for (const w of BrowserWindow.getAllWindows()) {
    if (w !== mainWindow && !w.isDestroyed()) {
      w.destroy();
    }
  }
}

function quitAppCleanly(): void {
  isAppQuitting = true;
  cleanupAuxiliaryWindowsAndPlayers();
  if (appTray) {
    try {
      appTray.destroy();
    } catch {
      // ignore
    }
    appTray = null;
  }
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.destroy();
    mainWindow = null;
  }
  app.quit();
}

function rebuildTrayMenu(locale: AppLocale): void {
  if (!appTray) return;
  try {
    const items: Electron.MenuItemConstructorOptions[] = [
      { label: i18nT(locale, '显示主窗口'), click: () => showMainWindowFromTray() }
    ];
    if (subtitleWindow && !subtitleWindow.isDestroyed()) {
      items.push({ type: 'separator' });
      if (subtitleLocked) {
        items.push({
          label: i18nT(locale, '解锁桌面字幕'),
          click: () => {
            applySubtitleLockState(false);
            if (subtitleWindow && !subtitleWindow.isDestroyed()) {
              subtitleWindow.webContents.send('subtitle:prefsChange', { locked: false });
            }
          }
        });
      }
      items.push({
        label: i18nT(locale, '关闭桌面字幕'),
        click: () => {
          if (subtitleWindow && !subtitleWindow.isDestroyed()) {
            subtitleWindow.close();
          }
        }
      });
    }
    items.push({ type: 'separator' });
    items.push({ label: i18nT(locale, '退出客户端'), click: () => quitAppCleanly() });
    appTray.setContextMenu(Menu.buildFromTemplate(items));
  } catch {
    // ignore tray menu rebuild error
  }
}

function ensureTray(): void {
  if (appTray) return;
  try {
    appTray = new Tray(createTrayIcon());
    appTray.setToolTip('DLbox');
    appTray.on('click', () => showMainWindowFromTray());
    appTray.on('double-click', () => showMainWindowFromTray());
    rebuildTrayMenu(getSettings().locale || 'zh-cn');
  } catch {
    // ignore tray init error on unsupported desktop
  }
}

const SCREENSHOT_IMAGE_EXT_RE = /\.(png|jpe?g|webp|bmp|gif)$/i;

function getScreenshotsRootDir(): string {
  return path.join(app.getPath('userData'), 'DLsiteClientData', 'Screenshots');
}

function getWorkScreenshotsDir(workId: string): string {
  const safeId = workId.replace(/[^a-zA-Z0-9_-]/g, '_').toUpperCase() || 'UNKNOWN';
  return path.join(getScreenshotsRootDir(), safeId);
}

function isPathInsideDir(targetPath: string, baseDir: string): boolean {
  const rel = path.relative(path.resolve(baseDir), path.resolve(targetPath));
  return Boolean(rel) && !rel.startsWith('..') && !path.isAbsolute(rel);
}

function listScreenshotsForWork(workId: string): { dir: string; items: GameScreenshotItem[] } {
  const vaultDir = getWorkScreenshotsDir(workId);
  const items: GameScreenshotItem[] = [];
  const seen = new Set<string>();

  const scanDir = (dirPath: string, source: 'vault' | 'game') => {
    if (!dirPath || !fs.existsSync(dirPath)) return;
    let entries: fs.Dirent[] = [];
    try {
      entries = fs.readdirSync(dirPath, { withFileTypes: true });
    } catch {
      return;
    }
    for (const ent of entries) {
      if (!ent.isFile() || !SCREENSHOT_IMAGE_EXT_RE.test(ent.name)) continue;
      const fullPath = path.join(dirPath, ent.name);
      const normKey = fullPath.toLowerCase();
      if (seen.has(normKey)) continue;
      seen.add(normKey);
      try {
        const st = fs.statSync(fullPath);
        items.push({
          id: `${source}:${fullPath}`,
          name: ent.name,
          filePath: fullPath,
          url: `dlsite-play://local-screenshot?path=${encodeURIComponent(fullPath)}&t=${Math.floor(st.mtimeMs)}`,
          mtimeMs: st.mtimeMs,
          source
        });
      } catch {
        // ignore unreadable file
      }
    }
  };

  scanDir(vaultDir, 'vault');

  const work = getWork(workId);
  if (work?.installDir && fs.existsSync(work.installDir)) {
    const subNames = ['screenshot', 'screenshots', 'capture', 'captures', 'snap', 'snaps'];
    for (const sub of subNames) {
      scanDir(path.join(work.installDir, sub), 'game');
    }
  }

  items.sort((a, b) => b.mtimeMs - a.mtimeMs);
  return { dir: vaultDir, items };
}

async function applyProxySettings(settings: AppSettings): Promise<void> {
  session.defaultSession.setUserAgent(
    'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Safari/537.36'
  );
  if (settings.proxyEnabled && settings.proxyUrl.trim()) {
    await session.defaultSession.setProxy({
      proxyRules: settings.proxyUrl.trim(),
      proxyBypassRules: 'localhost,127.0.0.1'
    });
  } else {
    await session.defaultSession.setProxy({ mode: 'system' });
  }

  // Apply DLsite locale & R18 cookies
  const localeMap: Record<AppSettings['locale'], string> = {
    'zh-cn': 'zh_CN',
    'zh-tw': 'zh_TW',
    'ja-jp': 'ja_JP',
    'en-us': 'en_US'
  };
  await session.defaultSession.cookies
    .set({
      url: 'https://www.dlsite.com',
      name: 'locale',
      value: localeMap[settings.locale] || 'zh_CN',
      domain: '.dlsite.com',
      path: '/'
    })
    .catch(() => {});

  if (settings.r18Enabled) {
    await session.defaultSession.cookies
      .set({
        url: 'https://www.dlsite.com',
        name: 'adultchecked',
        value: '1',
        domain: '.dlsite.com',
        path: '/'
      })
      .catch(() => {});
  }
}

async function loadRendererRoute(win: BrowserWindow, hash: string): Promise<void> {
  const cleanHash = hash ? `#${hash}` : '';
  if (process.env.VITE_DEV_SERVER_URL || !app.isPackaged) {
    const devUrl = `${process.env.VITE_DEV_SERVER_URL || 'http://127.0.0.1:5173'}${cleanHash}`;
    try {
      await win.loadURL(devUrl);
      return;
    } catch {
      // Fallback to built dist/index.html
    }
  }
  await win.loadFile(path.join(__dirname, '../../dist/index.html'), { hash });
}

async function createLoginWindow(): Promise<void> {
  if (loginWindow && !loginWindow.isDestroyed()) {
    loginWindow.focus();
    return;
  }

  loginWindow = new BrowserWindow({
    width: 520,
    height: 620,
    icon: resolveAppIconPath(true),
    resizable: false,
    maximizable: false,
    fullscreenable: false,
    frame: false,
    transparent: true,
    hasShadow: false,
    center: true,
    title: 'DLsite 登录',
    webPreferences: {
      preload: path.join(__dirname, '../preload/index.js'),
      contextIsolation: true,
      nodeIntegration: false,
      webviewTag: false
    }
  });

  await loadRendererRoute(loginWindow, 'login');

  // Preload the main window (home/store + library) silently in the background while user is at login
  setTimeout(() => {
    if (loginWindow && !loginWindow.isDestroyed() && !mainWindow) {
      void preloadMainWindowInBackground();
    }
  }, 120);

  loginWindow.on('closed', () => {
    loginWindow = null;
    // If user closed the login window without ever entering main window, destroy the hidden preloaded window so app quits cleanly
    if (mainWindowPreloadedOnly && mainWindow && !mainWindow.isDestroyed()) {
      mainWindowPreloadedOnly = false;
      mainWindowReadyPromise = null;
      mainWindow.destroy();
      mainWindow = null;
    }
  });
}

function openAuthPopupWindow(targetUrl: string, title: string): Promise<LoginResult> {
  return new Promise((resolve) => {
    let settled = false;
    const finish = (result: LoginResult) => {
      if (settled) return;
      settled = true;
      resolve(result);
    };

    const authWin = new BrowserWindow({
      width: 520,
      height: 680,
      icon: resolveAppIconPath(true),
      parent: loginWindow || undefined,
      modal: true,
      autoHideMenuBar: true,
      center: true,
      title,
      backgroundColor: '#e8eef5',
      webPreferences: {
        contextIsolation: true,
        nodeIntegration: false
      }
    });

    const checkLoggedIn = async (url: string) => {
      if (settled) return;
      if (url && !url.includes('login.dlsite.com') && url.includes('dlsite.com')) {
        const status = await getLoginStatus();
        if (status.loggedIn) {
          if (!authWin.isDestroyed()) authWin.close();
          await createMainWindow('main-loggedin', true);
          if (loginWindow && !loginWindow.isDestroyed()) loginWindow.close();
          finish({ ok: true, message: '登录成功' });
        }
      }
    };

    authWin.webContents.on('did-navigate', (_e, url) => {
      void checkLoggedIn(url);
    });
    authWin.webContents.on('did-redirect-navigation', (_e, url) => {
      void checkLoggedIn(url);
    });
    authWin.webContents.on('did-finish-load', () => {
      void checkLoggedIn(authWin.webContents.getURL());
    });

    authWin.on('closed', async () => {
      if (settled) return;
      const status = await getLoginStatus();
      if (status.loggedIn) {
        await createMainWindow('main-loggedin', true);
        if (loginWindow && !loginWindow.isDestroyed()) loginWindow.close();
        finish({ ok: true, message: '登录成功' });
      } else {
        finish({ ok: false, message: '已取消授权登录' });
      }
    });

    void authWin.loadURL(targetUrl);
  });
}

function attachMainWindowLifecycle(win: BrowserWindow): void {
  if (!app.isPackaged) {
    win.webContents.on('did-finish-load', () => {
      try {
        const localHookPath = path.join(app.getAppPath(), 'scripts', 'dev-privacy-mask.local.js');
        if (fs.existsSync(localHookPath)) {
          const code = fs.readFileSync(localHookPath, 'utf8');
          void win.webContents.executeJavaScript(code).catch(() => {});
        }
      } catch {
        // Ignore local dev hook errors
      }
    });
  }

  win.on('close', (e) => {
    if (!isAppQuitting && !mainWindowPreloadedOnly) {
      e.preventDefault();
      ensureTray();
      win.hide();
    }
  });

  win.on('closed', () => {
    if (mainWindow === win) {
      mainWindow = null;
      mainWindowPreloadedOnly = false;
      mainWindowReadyPromise = null;
    }
    if (isAppQuitting) {
      cleanupAuxiliaryWindowsAndPlayers();
    }
  });
}

async function preloadMainWindowInBackground(): Promise<void> {
  if (mainWindow && !mainWindow.isDestroyed()) return;

  const workArea = screen.getPrimaryDisplay().workAreaSize;
  const winWidth = Math.min(1180, Math.max(960, workArea.width - 80));
  const winHeight = Math.min(740, Math.max(620, workArea.height - 80));

  const win = new BrowserWindow({
    width: winWidth,
    height: winHeight,
    icon: resolveAppIconPath(true),
    minWidth: 960,
    minHeight: 620,
    center: true,
    show: false,
    skipTaskbar: true,
    frame: false,
    backgroundColor: '#e8eef5',
    title: 'DLbox',
    autoHideMenuBar: true,
    webPreferences: {
      preload: path.join(__dirname, '../preload/index.js'),
      contextIsolation: true,
      nodeIntegration: false,
      webviewTag: true
    }
  });

  mainWindow = win;
  mainWindowPreloadedOnly = true;
  attachMainWindowLifecycle(win);

  const loadPromise = loadRendererRoute(win, 'main-preload').catch(() => {});
  mainWindowReadyPromise = loadPromise;
  await loadPromise;
}

async function createMainWindow(initialHash = 'main', switchedAccount = false): Promise<void> {
  if (mainWindow && !mainWindow.isDestroyed()) {
    if (mainWindowPreloadedOnly) {
      if (mainWindowReadyPromise) {
        await mainWindowReadyPromise;
      }
      if (!mainWindow || mainWindow.isDestroyed()) {
        // Fallback if destroyed while awaiting
      } else {
        mainWindowPreloadedOnly = false;
        mainWindow.setSkipTaskbar(false);
        ensureTray();
        mainWindow.webContents.send('window:mainActivated', {
          loggedIn: initialHash === 'main-loggedin',
          switchedAccount
        });
        if (mainWindow.isMinimized()) mainWindow.restore();
        mainWindow.show();
        mainWindow.focus();
        return;
      }
    } else {
      if (mainWindow.isMinimized()) mainWindow.restore();
      mainWindow.show();
      mainWindow.focus();
      return;
    }
  }

  const workArea = screen.getPrimaryDisplay().workAreaSize;
  const winWidth = Math.min(1180, Math.max(960, workArea.width - 80));
  const winHeight = Math.min(740, Math.max(620, workArea.height - 80));

  mainWindow = new BrowserWindow({
    width: winWidth,
    height: winHeight,
    icon: resolveAppIconPath(true),
    minWidth: 960,
    minHeight: 620,
    center: true,
    frame: false,
    backgroundColor: '#e8eef5',
    title: 'DLbox',
    autoHideMenuBar: true,
    webPreferences: {
      preload: path.join(__dirname, '../preload/index.js'),
      contextIsolation: true,
      nodeIntegration: false,
      webviewTag: true
    }
  });
  mainWindowPreloadedOnly = false;
  mainWindowReadyPromise = null;

  ensureTray();
  attachMainWindowLifecycle(mainWindow);
  await loadRendererRoute(mainWindow, initialHash);
}

function registerIpcHandlers(): void {
  ipcMain.handle('settings:get', () => getSettings());

  ipcMain.handle('settings:save', async (_e, partial: Partial<AppSettings>) => {
    const updated = saveSettings(partial);
    await applyProxySettings(updated);
    if (
      partial.r18Enabled !== undefined ||
      partial.locale !== undefined ||
      partial.excludedTags !== undefined
    ) {
      clearStoreCache();
    }
    if (partial.locale !== undefined) {
      clearAllAccountCaches();
      await syncDlsiteLocaleCookie(updated.locale);
      rebuildTrayMenu(updated.locale);
      for (const win of BrowserWindow.getAllWindows()) {
        if (!win.isDestroyed()) {
          win.webContents.send('settings:localeChanged', updated.locale);
        }
      }
    }
    return updated;
  });

  ipcMain.handle('settings:testProxy', async () => {
    const loc = getSettings().locale || 'zh-cn';
    try {
      const res = await net.fetch('https://www.dlsite.com/maniax/', { method: 'HEAD' });
      return { ok: res.ok, status: res.status, message: i18nT(loc, `连接成功 (HTTP ${res.status})`) };
    } catch (err) {
      return {
        ok: false,
        message: i18nT(loc, `连接失败：${err instanceof Error ? err.message : String(err)}`)
      };
    }
  });

  ipcMain.handle('app:getVersion', () => app.getVersion());

  ipcMain.handle('app:checkUpdate', async (): Promise<AppUpdateCheckResult> => {
    return checkForAppUpdate();
  });

  ipcMain.handle('app:downloadAndInstallUpdate', async (_e, payload: AppUpdateDownloadRequest) => {
    const emitProgress = (ev: AppUpdateProgressEvent) => {
      if (mainWindow && !mainWindow.isDestroyed()) {
        mainWindow.webContents.send('app:updateProgress', ev);
      }
    };
    return downloadAndInstallAppUpdate(payload, emitProgress, () => quitAppCleanly());
  });

  ipcMain.handle('app:cancelUpdateDownload', () => {
    return cancelAppUpdateDownload();
  });

  ipcMain.handle('dialog:pickFile', async (e, title: string, filters?: { name: string; extensions: string[] }[]) => {
    const owner = BrowserWindow.fromWebContents(e.sender) || mainWindow || loginWindow;
    const loc = getSettings().locale || 'zh-cn';
    const res = await dialog.showOpenDialog(owner!, {
      title: i18nT(loc, title),
      properties: ['openFile'],
      filters
    });
    return res.canceled ? null : res.filePaths[0] || null;
  });

  ipcMain.handle('dialog:pickFolder', async (e, title: string) => {
    const owner = BrowserWindow.fromWebContents(e.sender) || mainWindow || loginWindow;
    const loc = getSettings().locale || 'zh-cn';
    const res = await dialog.showOpenDialog(owner!, {
      title: i18nT(loc, title),
      properties: ['openDirectory']
    });
    return res.canceled ? null : res.filePaths[0] || null;
  });

  ipcMain.handle('shell:openPath', async (_e, targetPath: string) => {
    return shell.openPath(targetPath);
  });

  ipcMain.handle('shell:openExternal', async (_e, url: string) => {
    await shell.openExternal(url);
  });

  // Auth & Window transitions
  ipcMain.handle('dlsite:loginStatus', () => getLoginStatus());
  ipcMain.handle('dlsite:getSavedLogin', () => getSavedLoginCredentials());
  ipcMain.handle('dlsite:saveSavedLogin', (_e, creds: SavedLoginCredentials) => {
    saveSavedLoginCredentials(creds);
  });

  ipcMain.handle('dlsite:loginWithPassword', async (_e, loginId: string, password: string): Promise<LoginResult> => {
    const res = await loginWithPassword(loginId, password);
    if (res.ok) {
      setActiveCouponAccount(loginId);
      await createMainWindow('main-loggedin', true);
      void backfillCienCovers();
      if (loginWindow && !loginWindow.isDestroyed()) {
        loginWindow.close();
      }
      return res;
    }

    if (res.needsVerification && res.verificationUrl) {
      return openAuthPopupWindow(res.verificationUrl, i18nT(getSettings().locale || 'zh-cn', '安全验证'));
    }

    return res;
  });

  ipcMain.handle('dlsite:loginWithProvider', async (_e, provider: OAuthProvider): Promise<LoginResult> => {
    const url = `https://login.dlsite.com/login/${provider}`;
    return openAuthPopupWindow(url, i18nT(getSettings().locale || 'zh-cn', '第三方账号授权'));
  });

  ipcMain.handle('dlsite:logout', async () => {
    clearStoreCache();
    clearPlayRuntimeCaches();
    clearAllAccountCaches();
    await logoutDlsite();
    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindowPreloadedOnly = false;
      mainWindowReadyPromise = null;
      mainWindow.destroy();
      mainWindow = null;
    }
    await createLoginWindow();
    return { ok: true };
  });

  ipcMain.handle('window:enterMain', async (_e, loggedIn: boolean) => {
    await createMainWindow(loggedIn ? 'main-loggedin' : 'main-offline', false);
    if (loginWindow && !loginWindow.isDestroyed()) {
      loginWindow.close();
    }
  });

  ipcMain.handle('window:minimize', (e) => {
    BrowserWindow.fromWebContents(e.sender)?.minimize();
  });

  ipcMain.handle('window:toggleMaximize', (e) => {
    const win = BrowserWindow.fromWebContents(e.sender);
    if (!win) return;
    if (win.isMaximized()) win.unmaximize();
    else win.maximize();
  });

  ipcMain.handle('window:closeCurrent', (e) => {
    const win = BrowserWindow.fromWebContents(e.sender);
    win?.close();
  });

  ipcMain.handle('dlsite:syncOwned', async (e) => {
    const res = await syncOwnedLibrary((ev) => {
      if (!e.sender.isDestroyed()) {
        e.sender.send('library:syncProgress', ev);
      } else if (mainWindow && !mainWindow.isDestroyed()) {
        mainWindow.webContents.send('library:syncProgress', ev);
      }
    });
    // Non-blocking background hydration of full creators/series/localized tags/Ci-en via fast product.json
    void hydrateLibraryPlayMeta((updatedWork) => {
      if (mainWindow && !mainWindow.isDestroyed()) {
        mainWindow.webContents.send('work:updated', updatedWork);
      }
    }).catch(() => {});
    return res;
  });
  ipcMain.handle('library:hydratePlayMeta', () =>
    hydrateLibraryPlayMeta((updatedWork) => {
      if (mainWindow && !mainWindow.isDestroyed()) {
        mainWindow.webContents.send('work:updated', updatedWork);
      }
    })
  );
  ipcMain.handle('store:home', (_e, site: StoreSite, floor?: StoreFloor) =>
    fetchStoreHome(site, floor)
  );
  ipcMain.handle(
    'store:latestReleaseGroups',
    (_e, site: StoreSite, floor: StoreFloor, beforeJstDate: string, daysCount?: number) =>
      fetchStoreLatestReleaseGroups(site, floor, beforeJstDate, daysCount)
  );
  ipcMain.handle(
    'store:feed',
    (_e, site: StoreSite, mode: StoreFeedMode, query?: string, filters?: StoreSearchFilters) =>
      fetchStoreFeed(site, mode, query, filters)
  );
  ipcMain.handle('store:workDetail', async (_e, site: StoreSite, workId: string) => {
    const detail = await fetchStoreWorkDetail(site, workId);
    if (detail) {
      const saved = mergeWorkDetailMeta(
        workId,
        {
          makerId: detail.makerId,
          seriesId: detail.seriesId,
          seriesName: detail.seriesName,
          cienUrl: detail.cienUrl,
          ageRating: detail.ageRating,
          ageSchemaVer: 2,
          releaseDate: detail.releaseDate,
          rateAverage: detail.rateAverage,
          creators: detail.creators,
          detailedTags: detail.tags,
          updates: Array.isArray(detail.updates) ? detail.updates.slice(0, 3) : undefined,
          fetchedAt: new Date().toISOString()
        },
        {
          title: detail.title,
          coverUrl: detail.coverUrl,
          fileSize: detail.fileSize,
          circleName: detail.circleName
        }
      );
      if (saved && mainWindow && !mainWindow.isDestroyed()) {
        mainWindow.webContents.send('work:updated', saved);
      }
    }
    return detail;
  });
  ipcMain.handle('store:singleWork', (_e, site: StoreSite, workId: string) =>
    fetchSingleProduct(site, workId)
  );
  ipcMain.handle('store:genreList', (_e, site: StoreSite) => fetchGenreList(site));
  ipcMain.handle(
    'store:campaign',
    (
      _e,
      site: StoreSite,
      campaignUrl: string,
      page?: number,
      order?: StoreSortOrder,
      filters?: {
        workType?: 'all' | 'game' | 'voice' | 'comic' | 'cg' | 'video' | 'other';
        workTypes?: ('game' | 'voice' | 'comic' | 'cg' | 'video' | 'other')[];
        genres?: string[];
        keyword?: string;
        minDiscount?: number;
        cnOnly?: boolean;
      }
    ) => fetchStoreCampaign(site, campaignUrl, page, order, filters)
  );
  ipcMain.handle(
    'store:campaignTypeCounts',
    (
      _e,
      site: StoreSite,
      campaignUrl: string,
      filters?: {
        workType?: 'all' | 'game' | 'voice' | 'comic' | 'cg' | 'video' | 'other';
        workTypes?: ('game' | 'voice' | 'comic' | 'cg' | 'video' | 'other')[];
        genres?: string[];
        keyword?: string;
        minDiscount?: number;
        cnOnly?: boolean;
      }
    ) => fetchStoreCampaignTypeCounts(site, campaignUrl, filters)
  );
  ipcMain.handle(
    'store:announce',
    (_e, site: StoreSite, mode?: 'day' | 'release', pageUrl?: string) =>
      fetchStoreAnnounce(site, mode, pageUrl)
  );
  ipcMain.handle(
    'store:releaseCalendar',
    (_e, site: StoreSite, date?: string, category?: import('../shared/types').StoreCalendarCategory) =>
      fetchStoreReleaseCalendar(site, date, category)
  );
  ipcMain.handle(
    'store:categoryRanking',
    (
      _e,
      site: StoreSite,
      category: 'game' | 'video' | 'voice' | 'comic' | 'cg',
      limit?: number
    ) => fetchStoreCategoryRanking(site, category, limit)
  );
  ipcMain.handle(
    'store:circleProfile',
    (_e, site: StoreSite, makerId: string, order?: string, page?: number, lang?: string) =>
      fetchCircleProfile(site, makerId, order as any, page, lang)
  );
  ipcMain.handle(
    'store:seriesProfile',
    (_e, site: StoreSite, seriesId: string, seriesName?: string, page?: number) =>
      fetchSeriesProfile(site, seriesId, seriesName, page)
  );
  ipcMain.handle('store:followCircle', async (_e, site: StoreSite, makerId: string) => {
    const res = await followCircle(site, makerId);
    if (res.ok) {
      setTimeout(() => {
        void fetchFollowList({ forceRefresh: true })
          .then((data) => {
            if (mainWindow && !mainWindow.isDestroyed()) {
              mainWindow.webContents.send('account:followListUpdated', data);
            }
          })
          .catch(() => {});
      }, 800);
    }
    return res;
  });
  ipcMain.handle('translate:texts', (_e, texts: string[], targetLocale: AppLocale) =>
    translateTexts(texts, targetLocale)
  );
  ipcMain.handle('cien:feed', (_e, mode: CienFeedMode, query?: string) => fetchCienFeed(mode, query));
  ipcMain.handle('account:profile', () => getUserProfile());
  ipcMain.handle('account:upgrades', () => fetchUpgradeNotifications());
  ipcMain.handle('account:coupons', (_e, forceRefresh?: boolean) =>
    fetchOwnedCoupons({
      forceRefresh: Boolean(forceRefresh),
      enrichTargets: false,
      onBackgroundUpdate: (items) => {
        if (mainWindow && !mainWindow.isDestroyed()) {
          mainWindow.webContents.send('account:couponsUpdated', items);
        }
      }
    })
  );
  ipcMain.handle('account:wishlist', () => fetchWishlist());
  ipcMain.handle('account:wishlistData', (_e, limit?: number, forceRefresh?: boolean) =>
    fetchWishlistData({
      limit,
      forceRefresh: Boolean(forceRefresh),
      onBackgroundUpdate: (data) => {
        if (mainWindow && !mainWindow.isDestroyed()) {
          mainWindow.webContents.send('account:wishlistUpdated', data);
        }
      }
    })
  );
  ipcMain.handle('account:followList', (_e, forceRefresh?: boolean) =>
    fetchFollowList({
      forceRefresh: Boolean(forceRefresh),
      onBackgroundUpdate: (data) => {
        if (mainWindow && !mainWindow.isDestroyed()) {
          mainWindow.webContents.send('account:followListUpdated', data);
        }
      }
    })
  );
  ipcMain.handle('account:unfollowCreator', async (_e, followKey: string, site?: StoreSite) => {
    const res = await unfollowCreator(followKey, site);
    if (res.ok) {
      const snap = getCachedFollowListSnapshot();
      if (snap && mainWindow && !mainWindow.isDestroyed()) {
        mainWindow.webContents.send('account:followListUpdated', snap);
      }
    }
    return res;
  });
  ipcMain.handle('account:cart', () => fetchCart());
  ipcMain.handle('account:cartData', (_e, forceRefresh?: boolean) =>
    fetchCartData({
      forceRefresh: Boolean(forceRefresh),
      onBackgroundUpdate: (data) => {
        if (mainWindow && !mainWindow.isDestroyed()) {
          mainWindow.webContents.send('account:cartUpdated', data);
        }
      }
    })
  );
  ipcMain.handle(
    'account:setCartSelected',
    async (_e, workId: string, selected: boolean, site?: StoreSite, actionUrl?: string) => {
      const res = await setCartItemSelected(workId, selected, site, actionUrl);
      if (res.ok) {
        const snap = getCachedCartSnapshot();
        if (snap && mainWindow && !mainWindow.isDestroyed()) {
          mainWindow.webContents.send('account:cartUpdated', snap);
        }
      }
      return res;
    }
  );
  ipcMain.handle('account:cartAndWishlistIds', () => getCartAndWishlistIds());
  ipcMain.handle('account:addToCart', async (_e, workId: string, site: StoreSite) => {
    const res = await addToCart(workId, site);
    if (res.ok) {
      const snap = getCachedCartSnapshot();
      if (snap && mainWindow && !mainWindow.isDestroyed()) {
        mainWindow.webContents.send('account:cartUpdated', snap);
      }
    }
    return res;
  });
  ipcMain.handle(
    'account:removeFromCart',
    async (_e, workId: string, site: StoreSite, deleteUrl?: string) => {
      const res = await removeFromCart(workId, site, deleteUrl);
      if (res.ok) {
        const snap = getCachedCartSnapshot();
        if (snap && mainWindow && !mainWindow.isDestroyed()) {
          mainWindow.webContents.send('account:cartUpdated', snap);
        }
      }
      return res;
    }
  );
  ipcMain.handle('account:addToWishlist', async (_e, workId: string, site: StoreSite) => {
    const res = await addToWishlist(workId, site);
    if (res.ok) {
      const snap = getCachedWishlistSnapshot();
      if (snap && mainWindow && !mainWindow.isDestroyed()) {
        mainWindow.webContents.send('account:wishlistUpdated', snap);
      }
    }
    return res;
  });
  ipcMain.handle('account:removeFromWishlist', async (_e, workId: string, site: StoreSite) => {
    const res = await removeFromWishlist(workId, site);
    if (res.ok) {
      const snap = getCachedWishlistSnapshot();
      if (snap && mainWindow && !mainWindow.isDestroyed()) {
        mainWindow.webContents.send('account:wishlistUpdated', snap);
      }
    }
    return res;
  });

  ipcMain.handle('dlsite:addById', async (_e, workId: string) => {
    const meta = await fetchWorkMetadata(workId);
    const saved = upsertWork(meta);
    return saved;
  });

  ipcMain.handle('library:scanLocal', (_e, folderPath?: string) => scanLocalLibrary(folderPath));
  ipcMain.handle('library:list', () => listWorks());
  ipcMain.handle('work:touchLastPlayed', (_e, workId: string) => {
    if (!workId) return;
    const saved = touchWorkLastPlayed(workId);
    if (saved && mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.webContents.send('work:updated', saved);
    }
  });
  ipcMain.handle('library:getCollections', () => getLibraryCollections());
  ipcMain.handle('library:saveCollections', (_e, collections: LibraryCollection[]) =>
    saveLibraryCollections(Array.isArray(collections) ? collections : [])
  );
  ipcMain.handle('library:getPlayPlaylists', () => getPlayPlaylists());
  ipcMain.handle('dlsite:syncPlayLists', () => syncDlsitePlayLists());
  ipcMain.handle(
    'dlsite:updatePlayMylistWork',
    (_e, remoteId: string, workId: string, action: 'add' | 'remove') =>
      updatePlayMylistWork(remoteId, workId, action)
  );
  ipcMain.handle('dlsite:renamePlayMylist', (_e, remoteId: string, title: string) =>
    renamePlayMylist(remoteId, title)
  );
  ipcMain.handle('dlsite:createPlayPlaylist', (_e, title: string) => createPlayPlaylist(title));
  ipcMain.handle('dlsite:renamePlayPlaylist', (_e, remoteId: string, title: string) =>
    renamePlayPlaylist(remoteId, title)
  );
  ipcMain.handle('dlsite:deletePlayPlaylist', (_e, remoteId: string) =>
    deletePlayPlaylist(remoteId)
  );
  ipcMain.handle(
    'dlsite:addTrackToPlayPlaylist',
    (_e, remoteId: string, workId: string, src: string) =>
      addTrackToPlayPlaylist(remoteId, workId, src)
  );
  ipcMain.handle(
    'dlsite:removeTrackFromPlayPlaylist',
    (_e, remoteId: string, trackIndex: number) =>
      removeTrackFromPlayPlaylist(remoteId, trackIndex)
  );

  ipcMain.handle('library:matchLocalFolder', (_e, folderPath: string) => {
    const cleaned = (folderPath || '').trim();
    if (!cleaned) return null;
    const allWorks = listWorks();
    const extractedRj = extractDlsiteIdFromFolder(cleaned);
    if (extractedRj) {
      const byId = allWorks.find((w) => w.workId.toUpperCase() === extractedRj);
      if (byId) {
        return {
          workId: byId.workId,
          title: byId.title,
          coverUrl: byId.coverUrl || '',
          score: 100
        };
      }
    }
    const baseName = path.basename(cleaned);
    const fuzzy = findFuzzyMatchingWork(baseName, allWorks, 70);
    if (!fuzzy) return null;
    return {
      workId: fuzzy.work.workId,
      title: fuzzy.work.title,
      coverUrl: fuzzy.work.coverUrl || '',
      score: fuzzy.score
    };
  });

  ipcMain.handle(
    'library:importLocal',
    async (
      _e,
      input: {
        category: 'trial_cien' | 'local';
        folderPath: string;
        title?: string;
        workType?: WorkRecord['workType'] | 'auto';
        rjId?: string;
        coverPath?: string;
        linkWorkId?: string;
      }
    ) => {
      const fsSync = await import('node:fs');
      const folderPath = (input.folderPath || '').trim();
      if (!folderPath || !fsSync.existsSync(folderPath)) {
        throw new Error('所选目录不存在');
      }
      const stat = fsSync.statSync(folderPath);
      const installDir = stat.isDirectory() ? folderPath : path.dirname(folderPath);
      let exePath = stat.isFile() && /\.exe$/i.test(folderPath) ? folderPath : '';

      if (!exePath) {
        try {
          const entries = fsSync.readdirSync(installDir, { withFileTypes: true });
          const exes = entries
            .filter((e) => e.isFile() && /\.exe$/i.test(e.name) && !/unins|crash|redist|unitycrash/i.test(e.name))
            .map((e) => path.join(installDir, e.name));
          const gameExe = exes.find((p) => /(^|\\)game\.exe$/i.test(p));
          exePath = gameExe || exes[0] || '';
        } catch {
          // Ignore exe detection failure
        }
      }

      const linkTargetId = (input.linkWorkId || '').trim().toUpperCase();
      if (linkTargetId) {
        const existingTarget = getWork(linkTargetId);
        if (existingTarget) {
          const now = new Date().toISOString();
          const mergedVer = mergeWorkVersionSlot(
            existingTarget,
            installDir,
            exePath,
            (input.title || '').trim() || undefined
          );
          const updated = upsertWork({
            workId: existingTarget.workId,
            status: 'installed',
            installDir: mergedVer.installDir,
            exePath: mergedVer.exePath,
            versions: mergedVer.versions,
            installedAt: existingTarget.installedAt || now
          });
          if (mainWindow && !mainWindow.isDestroyed()) {
            mainWindow.webContents.send('work:updated', updated);
          }
          return updated;
        }
      }

      const rawRj = (input.rjId || '').trim().toUpperCase() || extractDlsiteIdFromFolder(installDir);
      const validRj = /^[RVB]J\d{6,8}$/.test(rawRj) ? rawRj : '';
      let fetchedMeta: Partial<WorkRecord> = {};
      if (validRj) {
        try {
          fetchedMeta = await fetchWorkMetadata(validRj);
        } catch {
          // Fallback to manual / folder title
        }
      }

      const workId =
        input.category === 'trial_cien'
          ? validRj
            ? `TRIAL_${validRj}`
            : `CIEN_${Date.now().toString(36).toUpperCase()}`
          : `LOCAL_${Date.now().toString(36).toUpperCase()}`;

      const resolvedWorkType: WorkRecord['workType'] =
        input.workType && input.workType !== 'auto'
          ? input.workType
          : fetchedMeta.workType || detectLocalWorkType(installDir, exePath);

      let coverUrl = '';
      const customCover = (input.coverPath || '').trim();
      if (customCover && fsSync.existsSync(customCover)) {
        coverUrl = copyLocalImageToCoverCache(workId, customCover);
      }
      if (!coverUrl && fetchedMeta.coverUrl) {
        coverUrl = fetchedMeta.coverUrl;
      }
      if (!coverUrl) {
        coverUrl = await detectLocalCoverForWork(workId, installDir, exePath);
      }

      const fallbackTitle = path.basename(installDir) || workId;
      const title = (input.title || '').trim() || fetchedMeta.title || fallbackTitle;
      const now = new Date().toISOString();

      return upsertWork({
        workId,
        title,
        circleName: fetchedMeta.circleName || (input.category === 'trial_cien' ? '体验版 / Ci-en' : '本地导入'),
        workType: resolvedWorkType,
        coverUrl,
        productUrl: validRj
          ? `https://www.dlsite.com/maniax/work/=/product_id/${validRj}.html`
          : '',
        tags: fetchedMeta.tags || [],
        installDir,
        exePath,
        installedAt: now,
        status: 'installed',
        isOwned: false,
        libraryCategory: input.category
      });
    }
  );

  ipcMain.handle(
    'library:setCover',
    async (_e, workId: string, options: { filePath?: string; rjId?: string }) => {
      const existing = getWork(workId);
      if (!existing) throw new Error('作品不存在');

      let nextCoverUrl = '';
      const patch: Partial<WorkRecord> = {};

      if (options?.filePath) {
        const src = options.filePath.trim();
        if (!src || !fs.existsSync(src)) throw new Error('所选图片文件不存在');
        nextCoverUrl = copyLocalImageToCoverCache(existing.workId, src);
        if (!nextCoverUrl) throw new Error('无法读取该图片文件');
        patch.coverUrl = nextCoverUrl;
      } else if (options?.rjId) {
        const cleanRj = options.rjId.trim().toUpperCase();
        if (!/^[RVB]J\d{6,8}$/.test(cleanRj)) {
          throw new Error('请输入有效的 DLsite 编号（如 RJ01234567）');
        }
        const meta = await fetchWorkMetadata(cleanRj);
        if (!meta.coverUrl) {
          throw new Error(`未能从 DLsite 获取到 ${cleanRj} 的封面`);
        }
        patch.coverUrl = meta.coverUrl;
        if (!existing.productUrl) {
          patch.productUrl = `https://www.dlsite.com/maniax/work/=/product_id/${cleanRj}.html`;
        }
        if (
          meta.circleName &&
          (!existing.circleName || existing.circleName === '本地导入' || existing.circleName === '体验版 / Ci-en')
        ) {
          patch.circleName = meta.circleName;
        }
        if (meta.tags && meta.tags.length > 0 && (!existing.tags || existing.tags.length === 0)) {
          patch.tags = meta.tags;
        }
      } else {
        throw new Error('请提供本地图片或 DLsite 编号');
      }

      const updated = upsertWork({ workId: existing.workId, ...patch });
      if (mainWindow && !mainWindow.isDestroyed()) {
        mainWindow.webContents.send('work:updated', updated);
      }
      return updated;
    }
  );

  ipcMain.handle('library:setParentWork', (_e, workId: string, parentWorkId: string) => {
    const existing = getWork(workId);
    if (!existing) throw new Error('作品不存在');
    const cleanParent = (parentWorkId || '').trim().toUpperCase();
    const updated = upsertWork({
      workId: existing.workId,
      parentWorkId: cleanParent === existing.workId ? '' : cleanParent
    });
    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.webContents.send('work:updated', updated);
    }
    return updated;
  });

  ipcMain.handle('library:getDiscoveredDlcs', () => getDiscoveredDlcs());
  ipcMain.handle('library:scanUnownedDlcs', (e) =>
    scanUnownedDlcsForLibrary((ev) => {
      if (!e.sender.isDestroyed()) {
        e.sender.send('library:syncProgress', ev);
      } else if (mainWindow && !mainWindow.isDestroyed()) {
        mainWindow.webContents.send('library:syncProgress', ev);
      }
    })
  );
  ipcMain.handle('library:scanUnownedDlcsForWork', (_e, workId: string) =>
    scanUnownedDlcsForLibrary(undefined, workId)
  );

  ipcMain.handle('library:addVersion', (_e, workId: string, folderPath: string, label?: string) => {
    const existing = getWork(workId);
    if (!existing) throw new Error('作品不存在');
    const cleanDir = (folderPath || '').trim();
    if (!cleanDir || !fs.existsSync(cleanDir)) throw new Error('所选版本文件夹不存在');
    const exePath = detectBestExecutable(cleanDir);
    const mergedVer = mergeWorkVersionSlot(existing, cleanDir, exePath, label);
    const updated = upsertWork({
      workId: existing.workId,
      status: 'installed',
      installDir: mergedVer.installDir,
      exePath: mergedVer.exePath,
      versions: mergedVer.versions,
      installedAt: existing.installedAt || new Date().toISOString()
    });
    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.webContents.send('work:updated', updated);
    }
    return updated;
  });

  ipcMain.handle('library:switchVersion', (_e, workId: string, versionId: string) => {
    const existing = getWork(workId);
    if (!existing) throw new Error('作品不存在');
    const slot = (existing.versions || []).find((v) => v.id === versionId);
    if (!slot) throw new Error('未找到对应的版本记录');
    const updated = upsertWork({
      workId: existing.workId,
      installDir: slot.installDir,
      exePath: slot.exePath || detectBestExecutable(slot.installDir),
      status: fs.existsSync(slot.installDir) ? 'installed' : 'not_installed'
    });
    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.webContents.send('work:updated', updated);
    }
    return updated;
  });

  ipcMain.handle('library:removeVersion', (_e, workId: string, versionId: string) => {
    const existing = getWork(workId);
    if (!existing) throw new Error('作品不存在');
    const nextVersions = (existing.versions || []).filter((v) => v.id !== versionId);
    let nextDir = existing.installDir;
    let nextExe = existing.exePath;
    const removed = (existing.versions || []).find((v) => v.id === versionId);
    if (
      removed &&
      existing.installDir &&
      path.resolve(removed.installDir).toLowerCase() === path.resolve(existing.installDir).toLowerCase()
    ) {
      nextDir = nextVersions[0]?.installDir || '';
      nextExe = nextVersions[0]?.exePath || '';
    }
    const updated = upsertWork({
      workId: existing.workId,
      versions: nextVersions,
      installDir: nextDir,
      exePath: nextExe,
      status: nextDir && fs.existsSync(nextDir) ? 'installed' : 'not_installed'
    });
    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.webContents.send('work:updated', updated);
    }
    return updated;
  });

  ipcMain.handle(
    'work:installDlc',
    (_e, dlcWorkId: string, baseWorkId: string, customSourcePath?: string) =>
      installDlcIntoBaseWork(dlcWorkId, baseWorkId, mainWindow, customSourcePath)
  );

  ipcMain.handle('work:applyPatch', (_e, baseWorkId: string, sourcePath: string) =>
    applyPatchToWork(baseWorkId, sourcePath, mainWindow)
  );

  ipcMain.handle(
    'library:updateConfig',
    (
      _e,
      workId: string,
      patch: Partial<
        Pick<
          WorkRecord,
          'exePath' | 'useLocaleEmulator' | 'saveSourcePath' | 'saveEngine' | 'title' | 'libraryCategory' | 'workType'
        >
      >
    ) => {
      const existing = getWork(workId);
      if (!existing) throw new Error('作品不存在');
      const saved = upsertWork({ workId, ...patch });
      if (mainWindow && !mainWindow.isDestroyed()) {
        mainWindow.webContents.send('work:updated', saved);
      }
      return saved;
    }
  );

  ipcMain.handle('library:remove', (_e, workId: string, deleteFiles: boolean, deleteSaves: boolean) =>
    removeWorkCompletely(workId, deleteFiles, deleteSaves)
  );

  // Install / Update / Uninstall
  ipcMain.handle('work:installOrUpdate', (_e, workId: string, customArchivePath?: string) =>
    installOrUpdateWork(workId, mainWindow, customArchivePath)
  );
  ipcMain.handle('work:downloadTrial', async (_e, input: DownloadTrialInput) => {
    const baseId = (input.workId || '').toUpperCase().replace(/[^A-Z0-9_]/g, '');
    const trialWorkId = baseId.startsWith('TRIAL_') ? baseId : `TRIAL_${baseId || Date.now().toString(36).toUpperCase()}`;
    const trialTitle = input.title?.includes('体验版') ? input.title : `${input.title || baseId} [体验版]`;

    const saved = upsertWork({
      workId: trialWorkId,
      title: trialTitle,
      circleName: input.circleName || 'DLsite 体验版',
      workType: input.workType || 'game',
      coverUrl: input.coverUrl || '',
      productUrl: input.productUrl || '',
      downloadUrl: input.trialUrl,
      libraryCategory: 'trial_cien',
      isOwned: false,
      status: 'downloading'
    });
    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.webContents.send('work:updated', saved);
    }

    // Run download & extraction asynchronously so UI gets immediate confirmation
    void installOrUpdateWork(trialWorkId, mainWindow);
    return {
      ok: true,
      workId: trialWorkId,
      message: `已将《${trialTitle}》加入「体验版 / Ci-en 支援者版」并开始下载`
    };
  });
  ipcMain.handle('downloads:getHistory', () => getDownloadHistory());
  ipcMain.handle('downloads:deleteHistoryItem', (_e, id: string) => deleteDownloadHistoryItem(id));
  ipcMain.handle('downloads:clearHistory', () => clearDownloadHistory());
  ipcMain.handle('downloads:pause', (_e, workId: string) => pauseDownload(workId));
  ipcMain.handle('downloads:resume', (_e, workId: string) => resumeDownload(workId));
  ipcMain.handle('downloads:cancel', (_e, workId: string) => cancelDownload(workId, mainWindow));
  ipcMain.handle('work:fetchFileSize', async (_e, workId: string) => {
    const id = String(workId || '').trim().toUpperCase();
    if (!id) return { fileSize: '' };
    const existing = getWork(id);
    if (existing?.fileSize) return { fileSize: existing.fileSize };
    if (/^[RVB]J\d{6,8}$/i.test(id)) {
      try {
        const meta = await fetchWorkMetadata(id);
        if (meta.fileSize) {
          const updated = upsertWork({ workId: id, fileSize: meta.fileSize });
          if (mainWindow && !mainWindow.isDestroyed()) {
            mainWindow.webContents.send('work:updated', updated);
          }
          return { fileSize: meta.fileSize };
        }
      } catch {
        // ignore network errors
      }
    }
    return { fileSize: '' };
  });
  ipcMain.handle('work:checkUpdate', (_e, workId: string) => checkWorkUpdate(workId));
  ipcMain.handle('work:checkAllUpdates', () => checkAllInstalledUpdates());
  ipcMain.handle('work:uninstall', (_e, workId: string, deleteSaves: boolean) =>
    uninstallWork(workId, deleteSaves, mainWindow)
  );

  // Launch & Save Vault
  ipcMain.handle('work:fetchPlayContent', (_e, workId: string, forceRefresh?: boolean) =>
    fetchPlayWorkContent(workId, Boolean(forceRefresh))
  );
  const playViewerWindows = new Map<string, BrowserWindow>();
  ipcMain.handle('work:openPlayViewer', async (_e, workId: string, title?: string) => {
    const id = String(workId || '').trim().toUpperCase();
    if (!id) return { ok: false, message: '无效的作品编号' };

    const existing = playViewerWindows.get(id);
    if (existing && !existing.isDestroyed()) {
      if (existing.isMinimized()) existing.restore();
      existing.focus();
      return { ok: true };
    }

    const viewerWin = new BrowserWindow({
      width: 1220,
      height: 820,
      icon: resolveAppIconPath(true),
      minWidth: 860,
      minHeight: 600,
      title: `${title || id} - DLsite Play`,
      autoHideMenuBar: true,
      backgroundColor: '#121318',
      webPreferences: {
        nodeIntegration: false,
        contextIsolation: true
      }
    });

    playViewerWindows.set(id, viewerWin);
    viewerWin.on('closed', () => {
      if (playViewerWindows.get(id) === viewerWin) {
        playViewerWindows.delete(id);
      }
    });

    viewerWin.webContents.setWindowOpenHandler(({ url }) => {
      if (url && /^https?:\/\/(?:play|login|www)\.dlsite\.com/i.test(url)) {
        viewerWin.loadURL(url).catch(() => {});
        return { action: 'deny' };
      }
      if (url && /^https?:\/\//i.test(url)) {
        shell.openExternal(url).catch(() => {});
      }
      return { action: 'deny' };
    });

    await viewerWin.loadURL(`https://play.dlsite.com/work/${id}`).catch(() => {});
    return { ok: true };
  });
  ipcMain.handle(
    'work:launch',
    (
      _e,
      workId: string,
      options?: { forceLocaleEmulator?: boolean; skipSoftDenchiCheck?: boolean }
    ) => launchWork(workId, mainWindow, options)
  );
  ipcMain.handle('work:stop', (_e, workId: string) => stopWork(workId));
  ipcMain.handle('work:runningIds', () => getRunningWorkIds());
  ipcMain.handle('softdenchi:status', () => getSoftDenchiStatus());
  ipcMain.handle('softdenchi:install', () => installSoftDenchiRuntime());
  ipcMain.handle('softdenchi:openMeter', () => openSoftDenchiMeter());
  ipcMain.handle('demosaic:inspect', (_e, workId: string) => inspectUnityDemosaic(workId));
  ipcMain.handle('demosaic:installDynamic', (_e, workId: string) => installDynamicDemosaic(workId));
  ipcMain.handle('demosaic:toggleDynamic', (_e, workId: string, enabled: boolean) =>
    toggleDynamicDemosaic(workId, enabled)
  );
  ipcMain.handle('demosaic:uninstallDynamic', (_e, workId: string) =>
    uninstallDynamicDemosaic(workId)
  );
  ipcMain.handle('demosaic:openTexturesDir', (_e, workId: string) =>
    openDemosaicTexturesDir(workId)
  );
  ipcMain.handle('demosaic:scanStatic', (_e, workId: string) => scanStaticDemosaic(workId));
  ipcMain.handle(
    'demosaic:applyStatic',
    (
      _e,
      workId: string,
      targets: {
        relPath: string;
        isBundle: boolean;
        bundleEntryName: string;
        pathId: number;
        shaderName: string;
      }[]
    ) => applyStaticDemosaic(workId, targets)
  );
  ipcMain.handle('demosaic:restoreStatic', (_e, workId: string) => restoreStaticDemosaic(workId));
  ipcMain.handle('work:fetchActivationKey', (_e, workId: string, forceRefresh?: boolean) =>
    fetchWorkActivationKey(workId, Boolean(forceRefresh), (updated) => {
      if (mainWindow && !mainWindow.isDestroyed()) {
        mainWindow.webContents.send('work:updated', updated);
      }
    })
  );
  ipcMain.handle(
    'work:saveActivationKey',
    (_e, workId: string, input: { serialKey?: string; activationDone?: boolean }) =>
      saveWorkActivationKey(workId, input || {}, (updated) => {
        if (mainWindow && !mainWindow.isDestroyed()) {
          mainWindow.webContents.send('work:updated', updated);
        }
      })
  );

  ipcMain.handle('screenshots:list', (_e, workId: string) => {
    const { dir, items } = listScreenshotsForWork(workId);
    return { ok: true, dir, items };
  });

  ipcMain.handle('screenshots:import', async (_e, workId: string) => {
    if (!mainWindow || mainWindow.isDestroyed()) {
      return { ok: false, added: 0, items: [] as GameScreenshotItem[] };
    }
    const picked = await dialog.showOpenDialog(mainWindow, {
      title: '选择游戏截图（可多选）',
      properties: ['openFile', 'multiSelections'],
      filters: [{ name: '图片文件', extensions: ['png', 'jpg', 'jpeg', 'webp', 'bmp', 'gif'] }]
    });
    if (picked.canceled || picked.filePaths.length === 0) {
      const cur = listScreenshotsForWork(workId);
      return { ok: true, added: 0, items: cur.items };
    }
    const targetDir = getWorkScreenshotsDir(workId);
    fs.mkdirSync(targetDir, { recursive: true });
    let added = 0;
    for (const src of picked.filePaths) {
      if (!fs.existsSync(src)) continue;
      const baseName = path.basename(src);
      const ext = path.extname(baseName);
      const stem = path.basename(baseName, ext);
      let dest = path.join(targetDir, baseName);
      if (fs.existsSync(dest)) {
        dest = path.join(targetDir, `${stem}_${Date.now()}_${added}${ext}`);
      }
      try {
        fs.copyFileSync(src, dest);
        added += 1;
      } catch {
        // ignore single copy error
      }
    }
    const updated = listScreenshotsForWork(workId);
    return { ok: true, added, items: updated.items };
  });

  ipcMain.handle('screenshots:delete', (_e, workId: string, filePath: string) => {
    const vaultDir = getWorkScreenshotsDir(workId);
    if (!filePath || !isPathInsideDir(filePath, vaultDir)) {
      return { ok: false, message: '仅支持删除客户端截图目录中的文件' };
    }
    try {
      if (fs.existsSync(filePath)) fs.unlinkSync(filePath);
      return { ok: true, message: '已删除截图' };
    } catch (err) {
      return {
        ok: false,
        message: err instanceof Error ? err.message : '删除截图失败'
      };
    }
  });

  ipcMain.handle('screenshots:openDir', async (_e, workId: string) => {
    const dir = getWorkScreenshotsDir(workId);
    fs.mkdirSync(dir, { recursive: true });
    await shell.openPath(dir);
    return { ok: true };
  });
  ipcMain.handle('work:createDesktopShortcut', (_e, workId: string) => {
    const work = getWork(workId);
    if (!work) return { ok: false, message: '未找到作品记录' };
    const targetExe = work.exePath && fs.existsSync(work.exePath) ? work.exePath : '';
    const targetDir = work.installDir && fs.existsSync(work.installDir) ? work.installDir : '';
    const target = targetExe || targetDir;
    if (!target) {
      return { ok: false, message: '该作品尚未安装，请先下载或导入后再创建快捷方式' };
    }
    const desktopDir = app.getPath('desktop');
    const safeName = (work.title || work.workId)
      .replace(/[<>:"/\\|?*\r\n\t]/g, '_')
      .replace(/\s+/g, ' ')
      .trim()
      .replace(/[. ]+$/g, '')
      .slice(0, 80);
    const shortcutPath = path.join(desktopDir, `${safeName || work.workId}.lnk`);
    const normalizedTarget = path.normalize(target);
    const normalizedCwd = path.normalize(targetExe ? path.dirname(targetExe) : targetDir);
    const cleanDesc = (work.title || work.workId).replace(/[\r\n\t]+/g, ' ').slice(0, 200);
    const ok = shell.writeShortcutLink(shortcutPath, 'create', {
      target: normalizedTarget,
      cwd: normalizedCwd,
      description: cleanDesc,
      ...(targetExe ? { icon: normalizedTarget, iconIndex: 0 } : {})
    });
    if (!ok) {
      return { ok: false, message: '创建桌面快捷方式失败' };
    }
    return { ok: true, message: `已在桌面创建快捷方式：${safeName || work.workId}` };
  });
  ipcMain.handle('work:openMediaWindow', async (_e, payload: MediaViewerPayload) => {
    if (payload.workId) {
      const touched = touchWorkLastPlayed(payload.workId);
      if (touched && mainWindow && !mainWindow.isDestroyed()) {
        mainWindow.webContents.send('work:updated', touched);
      }
    }
    const sessionId = `mv_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
    mediaViewerSessions.set(sessionId, payload);
    // Keep only the latest 10 sessions in memory
    if (mediaViewerSessions.size > 10) {
      const oldestKey = mediaViewerSessions.keys().next().value;
      if (oldestKey) mediaViewerSessions.delete(oldestKey);
    }

    let fallbackVideoUrl = '';
    if (payload.kind === 'video') {
      const playerUrl = await registerLocalVideoSession(payload);
      fallbackVideoUrl = playerUrl;

      const launchExternalBrowserVideo = (): boolean => {
        const browserCandidates = [
          'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
          'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe',
          path.join(process.env.LOCALAPPDATA || '', 'Google\\Chrome\\Application\\chrome.exe'),
          'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
          'C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe'
        ];
        const browserExe = browserCandidates.find((p) => p && fs.existsSync(p));
        if (!browserExe) return false;
        const videoProfileDir = path.join(app.getPath('userData'), 'DLsiteClientData', 'VideoPlayerProfile');
        fs.mkdirSync(videoProfileDir, { recursive: true });
        const child = spawn(
          browserExe,
          [
            `--user-data-dir=${videoProfileDir}`,
            `--app=${playerUrl}`,
            '--window-size=1120,700',
            '--force-dark-mode'
          ],
          {
            detached: false,
            stdio: 'ignore'
          }
        );
        externalVideoProcs.add(child);
        child.on('exit', () => externalVideoProcs.delete(child));
        child.on('error', () => externalVideoProcs.delete(child));
        return true;
      };

      const videoHostCandidates = [
        path.join(process.resourcesPath || '', 'video-host', 'DLboxVideoHost.exe'),
        path.join(process.cwd(), 'resources', 'video-host', 'DLboxVideoHost.exe'),
        path.join(app.getAppPath(), 'resources', 'video-host', 'DLboxVideoHost.exe')
      ];
      const videoHostExe = videoHostCandidates.find((p) => p && fs.existsSync(p));
      if (videoHostExe) {
        const wv2DataDir = path.join(app.getPath('userData'), 'DLsiteClientData', 'VideoHostWebView2');
        fs.mkdirSync(wv2DataDir, { recursive: true });
        const initItem = payload.items[Math.max(0, Math.min(payload.items.length - 1, payload.initialIndex || 0))];
        const hostTitle = initItem?.name || payload.workTitle || payload.workId || 'DLbox';
        const iconPath = resolveAppIconPath(true) || '';
        const hostArgs = [
          '--url', playerUrl,
          '--user-data-dir', wv2DataDir,
          '--title', hostTitle,
          '--width', '1280',
          '--height', '740'
        ];
        if (iconPath) {
          hostArgs.push('--icon', iconPath);
        }
        const child = spawn(videoHostExe, hostArgs, {
          detached: false,
          stdio: 'ignore'
        });
        externalVideoProcs.add(child);
        child.on('exit', (code) => {
          externalVideoProcs.delete(child);
          if (code === 42) {
            launchExternalBrowserVideo();
          }
        });
        child.on('error', () => {
          externalVideoProcs.delete(child);
          launchExternalBrowserVideo();
        });
        return { ok: true };
      }

      if (launchExternalBrowserVideo()) {
        return { ok: true };
      }
    }

    const routeHash = `media-viewer?session=${encodeURIComponent(sessionId)}`;
    const loadViewerContent = async (win: BrowserWindow) => {
      if (fallbackVideoUrl) {
        await win.loadURL(fallbackVideoUrl);
      } else {
        await loadRendererRoute(win, routeHash);
      }
    };
    if (mediaViewerWindow && !mediaViewerWindow.isDestroyed()) {
      mediaViewerWindow.setTitle(payload.workTitle || payload.workId || '媒体播放器');
      await loadViewerContent(mediaViewerWindow);
      if (mediaViewerWindow.isMinimized()) mediaViewerWindow.restore();
      mediaViewerWindow.focus();
      return { ok: true };
    }

    mediaViewerWindow = new BrowserWindow({
      width: 1080,
      height: 700,
      icon: resolveAppIconPath(true),
      minWidth: 720,
      minHeight: 480,
      center: true,
      fullscreen: false,
      fullscreenable: true,
      autoHideMenuBar: true,
      backgroundColor: '#0b0f17',
      title: payload.workTitle || payload.workId || '媒体播放器',
      webPreferences: {
        preload: path.join(__dirname, '../preload/index.js'),
        contextIsolation: true,
        nodeIntegration: false
      }
    });

    await loadViewerContent(mediaViewerWindow);
    mediaViewerWindow.on('closed', () => {
      mediaViewerWindow = null;
    });
    return { ok: true };
  });

  ipcMain.handle('mediaViewer:getPayload', (_e, sessionId: string) => {
    return mediaViewerSessions.get(sessionId) || null;
  });

  ipcMain.handle('mediaViewer:toggleFullscreen', (e) => {
    const win = BrowserWindow.fromWebContents(e.sender);
    if (!win || win.isDestroyed()) return false;
    const next = !win.isFullScreen();
    win.setFullScreen(next);
    return next;
  });

  ipcMain.handle('mediaViewer:close', (e) => {
    const win = BrowserWindow.fromWebContents(e.sender);
    if (win && !win.isDestroyed()) {
      win.close();
    }
  });

  ipcMain.handle('subtitle:open', async (_e, initialState?: SubtitleOverlayState) => {
    if (initialState) latestSubtitleState = initialState;
    if (subtitleWindow && !subtitleWindow.isDestroyed()) {
      subtitleWindow.show();
      subtitleWindow.webContents.send('subtitle:state', latestSubtitleState);
      if (mainWindow && !mainWindow.isDestroyed()) {
        mainWindow.webContents.send('subtitle:visibility', true);
      }
      return { ok: true };
    }
    const { width: screenW, height: screenH } = screen.getPrimaryDisplay().workAreaSize;
    const winW = Math.min(720, Math.max(460, Math.round(screenW * 0.42)));
    const winH = 142;
    const x = Math.round((screenW - winW) / 2);
    const y = Math.max(40, screenH - winH - 36);

    subtitleWindow = new BrowserWindow({
      width: winW,
      height: winH,
      icon: resolveAppIconPath(true),
      x,
      y,
      useContentSize: true,
      frame: false,
      thickFrame: false,
      transparent: true,
      hasShadow: false,
      roundedCorners: false,
      alwaysOnTop: true,
      resizable: false,
      minimizable: false,
      maximizable: false,
      fullscreenable: false,
      skipTaskbar: false,
      backgroundColor: '#00000000',
      title: '桌面台本字幕',
      webPreferences: {
        preload: path.join(__dirname, '../preload/index.js'),
        contextIsolation: true,
        nodeIntegration: false,
        webgl: false,
        spellcheck: false,
        backgroundThrottling: false
      }
    });
    subtitleWindow.setAlwaysOnTop(true, 'screen-saver');

    await loadRendererRoute(subtitleWindow, 'subtitle-overlay');
    startSubtitleHoverPolling();
    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.webContents.send('subtitle:visibility', true);
    }
    rebuildTrayMenu(getSettings().locale || 'zh-cn');
    subtitleWindow.on('system-context-menu', (event) => {
      event.preventDefault();
      if (!subtitleLocked) {
        popupSubtitleContextMenu(latestSubtitlePrefs);
      }
    });
    subtitleWindow.on('blur', () => {
      subtitleDragOrigin = null;
    });
    subtitleWindow.on('closed', () => {
      stopSubtitleHoverPolling();
      subtitleLocked = false;
      subtitleDragOrigin = null;
      subtitleActionsRect = null;
      subtitleWindow = null;
      if (mainWindow && !mainWindow.isDestroyed()) {
        mainWindow.webContents.send('subtitle:visibility', false);
      }
      rebuildTrayMenu(getSettings().locale || 'zh-cn');
    });
    return { ok: true };
  });

  ipcMain.handle('subtitle:close', () => {
    if (subtitleWindow && !subtitleWindow.isDestroyed()) {
      subtitleWindow.close();
    }
  });

  ipcMain.handle('subtitle:isOpen', () => {
    return Boolean(subtitleWindow && !subtitleWindow.isDestroyed());
  });

  ipcMain.handle('subtitle:getState', () => latestSubtitleState);

  ipcMain.on('subtitle:update', (_e, state: SubtitleOverlayState) => {
    latestSubtitleState = state;
    if (subtitleWindow && !subtitleWindow.isDestroyed()) {
      subtitleWindow.webContents.send('subtitle:state', state);
    }
  });

  ipcMain.on('subtitle:togglePlay', () => {
    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.webContents.send('subtitle:togglePlay');
    }
  });

  ipcMain.on('subtitle:audioAction', (_e, action: SubtitleAudioAction) => {
    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.webContents.send('subtitle:audioAction', action);
    }
  });

  ipcMain.on('subtitle:seekTo', (_e, targetSec: number) => {
    if (!Number.isFinite(targetSec)) return;
    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.webContents.send('subtitle:seekTo', Math.max(0, targetSec));
    }
  });

  ipcMain.on('subtitle:setVolume', (_e, volume: number) => {
    if (!Number.isFinite(volume)) return;
    const clamped = Math.max(0, Math.min(3, volume));
    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.webContents.send('subtitle:setVolume', clamped);
    }
  });

  ipcMain.on('subtitle:setInteracting', (_e, active: boolean) => {
    subtitleInteracting = Boolean(active);
    if (subtitleLocked) {
      syncSubtitleHoverZone();
    }
  });

  ipcMain.on('subtitle:focusWork', () => {
    if (mainWindow && !mainWindow.isDestroyed()) {
      if (mainWindow.isMinimized()) mainWindow.restore();
      mainWindow.show();
      mainWindow.focus();
      mainWindow.webContents.send('subtitle:focusWork', latestSubtitleState.workId || '');
    }
  });

  ipcMain.on('subtitle:dragStart', () => {
    if (!subtitleWindow || subtitleWindow.isDestroyed()) return;
    const b = subtitleWindow.getBounds();
    const pt = screen.getCursorScreenPoint();
    subtitleDragOrigin = {
      offsetX: pt.x - b.x,
      offsetY: pt.y - b.y,
      width: b.width,
      height: b.height,
      lastX: b.x,
      lastY: b.y
    };
  });

  ipcMain.handle('subtitle:dragStep', () => {
    if (!subtitleWindow || subtitleWindow.isDestroyed() || !subtitleDragOrigin) return;
    const pt = screen.getCursorScreenPoint();
    const nx = Math.round(pt.x - subtitleDragOrigin.offsetX);
    const ny = Math.round(pt.y - subtitleDragOrigin.offsetY);
    if (nx === subtitleDragOrigin.lastX && ny === subtitleDragOrigin.lastY) return;
    subtitleDragOrigin.lastX = nx;
    subtitleDragOrigin.lastY = ny;
    subtitleWindow.setBounds(
      {
        x: nx,
        y: ny,
        width: subtitleDragOrigin.width,
        height: subtitleDragOrigin.height
      },
      false
    );
  });

  ipcMain.on('subtitle:dragEnd', () => {
    subtitleDragOrigin = null;
  });

  ipcMain.on('subtitle:setActionsRect', (_e, rect: SubtitleActionsRect | null) => {
    if (
      rect &&
      Number.isFinite(rect.x) &&
      Number.isFinite(rect.y) &&
      Number.isFinite(rect.width) &&
      Number.isFinite(rect.height) &&
      rect.width > 0 &&
      rect.height > 0
    ) {
      subtitleActionsRect = rect;
    } else {
      subtitleActionsRect = null;
    }
  });

  ipcMain.on('subtitle:moveBy', (_e, dx: number, dy: number) => {
    if (!subtitleWindow || subtitleWindow.isDestroyed()) return;
    if (!Number.isFinite(dx) || !Number.isFinite(dy)) return;
    const [winX, winY] = subtitleWindow.getPosition();
    subtitleWindow.setPosition(Math.round(winX + dx), Math.round(winY + dy));
  });

  ipcMain.on('subtitle:setIgnoreMouse', (_e, ignore: boolean) => {
    if (!subtitleWindow || subtitleWindow.isDestroyed()) return;
    if (ignore) {
      subtitleWindow.setIgnoreMouseEvents(true, { forward: true });
    } else {
      subtitleWindow.setIgnoreMouseEvents(false);
    }
  });

  ipcMain.on('subtitle:setLocked', (_e, locked: boolean) => {
    applySubtitleLockState(Boolean(locked));
  });

  const popupSubtitleContextMenu = (prefs: SubtitlePrefs) => {
    if (!subtitleWindow || subtitleWindow.isDestroyed()) return;
    latestSubtitlePrefs = { ...latestSubtitlePrefs, ...prefs };
    const loc = getSettings().locale || 'zh-cn';
    const tr = (s: string) => i18nT(loc, s);
    const sendPatch = (patch: Partial<SubtitlePrefs>) => {
      latestSubtitlePrefs = { ...latestSubtitlePrefs, ...patch };
      if (subtitleWindow && !subtitleWindow.isDestroyed()) {
        subtitleWindow.webContents.send('subtitle:prefsChange', patch);
      }
    };

    const activeColors: Array<{ label: string; value: string }> = [
      { label: tr('晴空蓝'), value: '#38bdf8' },
      { label: tr('樱花粉'), value: '#ff85c0' },
      { label: tr('暖阳金'), value: '#fde047' },
      { label: tr('翡翠绿'), value: '#4ade80' },
      { label: tr('薰衣草'), value: '#c084fc' },
      { label: tr('纯白'), value: '#ffffff' }
    ];

    const baseColors: Array<{ label: string; value: string }> = [
      { label: tr('柔和白'), value: '#f1f5f9' },
      { label: tr('浅灰白'), value: '#cbd5e1' },
      { label: tr('雾蓝灰'), value: '#94a3b8' },
      { label: tr('象牙黄'), value: '#fef3c7' }
    ];

    const bgColors: Array<{ label: string; value: string }> = [
      { label: tr('完全透明'), value: 'transparent' },
      { label: tr('极浅半透明'), value: 'rgba(10, 14, 24, 0.28)' },
      { label: tr('半透明深黑'), value: 'rgba(10, 14, 24, 0.56)' },
      { label: tr('深色护眼'), value: 'rgba(15, 23, 42, 0.82)' },
      { label: tr('暖夜微醺'), value: 'rgba(36, 20, 42, 0.56)' }
    ];

    const opacities = [1, 0.9, 0.8, 0.65, 0.5, 0.35];
    const fontSizes: Array<{ label: string; value: number }> = [
      { label: tr('小 (20px)'), value: 20 },
      { label: tr('标准 (26px)'), value: 26 },
      { label: tr('大 (32px)'), value: 32 },
      { label: tr('特大 (38px)'), value: 38 }
    ];

    const menu = Menu.buildFromTemplate([
      {
        label: latestSubtitleState.isPlaying ? tr('暂停播放') : tr('继续播放'),
        click: () => {
          if (mainWindow && !mainWindow.isDestroyed()) {
            mainWindow.webContents.send('subtitle:togglePlay');
          }
        }
      },
      {
        label: tr('打开当前作品'),
        click: () => {
          if (mainWindow && !mainWindow.isDestroyed()) {
            if (mainWindow.isMinimized()) mainWindow.restore();
            mainWindow.show();
            mainWindow.focus();
            mainWindow.webContents.send('subtitle:focusWork', latestSubtitleState.workId || '');
          }
        }
      },
      {
        label: tr('锁定位置'),
        type: 'checkbox',
        checked: Boolean(prefs.locked),
        click: () => sendPatch({ locked: !prefs.locked })
      },
      {
        label: tr('关闭变色（纯色字幕）'),
        type: 'checkbox',
        checked: Boolean(prefs.disableSweep),
        click: () => sendPatch({ disableSweep: !prefs.disableSweep })
      },
      { type: 'separator' },
      {
        label: tr('已唱字幕色（KTV 变色）'),
        submenu: activeColors.map((c) => ({
          label: c.label,
          type: 'radio' as const,
          checked: prefs.activeColor.toLowerCase() === c.value.toLowerCase(),
          click: () => sendPatch({ activeColor: c.value })
        }))
      },
      {
        label: tr('未唱字幕色（底色）'),
        submenu: baseColors.map((c) => ({
          label: c.label,
          type: 'radio' as const,
          checked: prefs.baseColor.toLowerCase() === c.value.toLowerCase(),
          click: () => sendPatch({ baseColor: c.value })
        }))
      },
      {
        label: tr('背景颜色'),
        submenu: bgColors.map((c) => ({
          label: c.label,
          type: 'radio' as const,
          checked: prefs.bgColor === c.value,
          click: () => sendPatch({ bgColor: c.value })
        }))
      },
      {
        label: tr('整体透明度'),
        submenu: opacities.map((val) => ({
          label: `${Math.round(val * 100)}%`,
          type: 'radio' as const,
          checked: Math.abs(prefs.opacity - val) < 0.03,
          click: () => sendPatch({ opacity: val })
        }))
      },
      {
        label: tr('字体大小'),
        submenu: fontSizes.map((s) => ({
          label: s.label,
          type: 'radio' as const,
          checked: prefs.fontSize === s.value,
          click: () => sendPatch({ fontSize: s.value })
        }))
      },
      { type: 'separator' },
      {
        label: tr('重置默认样式'),
        click: () =>
          sendPatch({
            opacity: 0.96,
            activeColor: '#38bdf8',
            baseColor: '#f1f5f9',
            bgColor: 'rgba(10, 14, 24, 0.28)',
            fontSize: 26,
            locked: false,
            disableSweep: false
          })
      },
      {
        label: tr('关闭桌面字幕'),
        click: () => {
          if (subtitleWindow && !subtitleWindow.isDestroyed()) {
            subtitleWindow.close();
          }
        }
      }
    ]);

    menu.popup({ window: subtitleWindow });
  };

  ipcMain.on('subtitle:syncPrefs', (_e, prefs: SubtitlePrefs) => {
    if (prefs && typeof prefs === 'object') {
      latestSubtitlePrefs = { ...latestSubtitlePrefs, ...prefs };
    }
  });

  ipcMain.on('subtitle:contextMenu', (_e, prefs: SubtitlePrefs) => {
    popupSubtitleContextMenu(prefs);
  });

  ipcMain.handle('saves:info', (_e, workId: string) => getSaveVaultInfo(workId));
  ipcMain.handle('saves:backup', (_e, workId: string) => {
    const res = backupSavesToVault(workId);
    return { ok: res.ok, message: res.message };
  });
  ipcMain.handle('saves:restore', (_e, workId: string) => {
    const res = restoreSavesBeforeLaunch(workId);
    return { ok: res.ok, message: res.message };
  });
}

function extractDlsiteWorkFromUrl(url: string): { workId: string; site?: StoreSite } | null {
  if (!/(?:dlsite\.com|dlaf\.jp)/i.test(url)) return null;
  const idMatch =
    url.match(/(?:product_id|workno|\/id)[=/]([RVB]J\d{6,9})/i) ||
    url.match(/\b([RVB]J\d{6,9})\b/i);
  if (!idMatch?.[1]) return null;
  const workId = idMatch[1].toUpperCase();
  const slugMatch = url.match(/(?:dlsite\.com|dlaf\.jp)\/([a-z]+)\//i);
  const slug = (slugMatch?.[1] || '').toLowerCase();
  const site: StoreSite | undefined =
    slug === 'home' || slug === 'soft' || slug === 'app' || slug === 'comic'
      ? 'home'
      : slug
        ? 'maniax'
        : undefined;
  return { workId, site };
}

app.on('web-contents-created', (_event, contents) => {
  if (contents.getType() !== 'webview') return;

  contents.setWindowOpenHandler(({ url }) => {
    const workHit = extractDlsiteWorkFromUrl(url);
    if (workHit && mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.webContents.send('store:openWorkById', workHit);
      return { action: 'deny' };
    }
    if (/^https?:\/\/ci-en\.(?:dlsite\.com|net)\//i.test(url)) {
      void contents.loadURL(url);
      return { action: 'deny' };
    }
    if (/^https?:\/\//i.test(url)) {
      void shell.openExternal(url);
    }
    return { action: 'deny' };
  });

  contents.on('will-navigate', (navEvent, url) => {
    const currentUrl = contents.getURL() || '';
    if (!/ci-en\.(?:dlsite\.com|net)/i.test(currentUrl)) return;
    const workHit = extractDlsiteWorkFromUrl(url);
    if (workHit && mainWindow && !mainWindow.isDestroyed()) {
      navEvent.preventDefault();
      mainWindow.webContents.send('store:openWorkById', workHit);
    }
  });
});

async function fetchCienArticleMeta(articleUrl: string): Promise<{ coverUrl?: string; authorName?: string }> {
  if (!articleUrl || !/ci-en\.(?:dlsite\.com|net|jp)/i.test(articleUrl)) return {};
  try {
    const res = await session.defaultSession.fetch(articleUrl, {
      credentials: 'include',
      redirect: 'follow',
      headers: {
        'User-Agent':
          'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Safari/537.36'
      }
    });
    if (!res.ok) return {};
    const html = await res.text();
    let coverUrl: string | undefined;
    const ogMatch =
      html.match(/<meta[^>]*property=["']og:image["'][^>]*content=["']([^"']+)["']/i) ||
      html.match(/<meta[^>]*content=["']([^"']+)["'][^>]*property=["']og:image["']/i) ||
      html.match(/<meta[^>]*name=["']twitter:image(?::src)?["'][^>]*content=["']([^"']+)["']/i);
    if (ogMatch?.[1]) {
      coverUrl = ogMatch[1].trim();
    } else {
      const jsonImgMatch = html.match(/"image"\s*:\s*"(https:\/\/media\.ci-en\.jp\/public\/article_cover\/[^"]+)"/i);
      if (jsonImgMatch?.[1]) coverUrl = jsonImgMatch[1];
    }
    let authorName: string | undefined;
    const authorMatch = html.match(/"author"\s*:\s*\{[^}]*"name"\s*:\s*"([^"]+)"/i);
    if (authorMatch?.[1]) {
      try {
        authorName = JSON.parse(`"${authorMatch[1]}"`);
      } catch {
        authorName = authorMatch[1];
      }
    }
    return { coverUrl, authorName };
  } catch {
    return {};
  }
}

async function backfillCienCovers(): Promise<void> {
  const works = listWorks();
  const targets = works.filter(
    (w) => w.workId.startsWith('CIEN_') && !w.coverUrl && w.productUrl
  );
  for (const w of targets) {
    const meta = await fetchCienArticleMeta(w.productUrl);
    if (meta.coverUrl) {
      const updated = upsertWork({
        workId: w.workId,
        coverUrl: meta.coverUrl,
        ...(meta.authorName && w.circleName === 'Ci-en 支援者版' ? { circleName: meta.authorName } : {})
      });
      if (mainWindow && !mainWindow.isDestroyed()) {
        mainWindow.webContents.send('work:updated', updated);
      }
    }
  }
}

function registerWebviewDownloadCapture(): void {
  session.defaultSession.on('will-download', (_event, item, webContents) => {
    if (webContents && isInternalDownloaderWebContents(webContents.id)) return;
    const urlChain = typeof item.getURLChain === 'function' ? item.getURLChain() : [];
    const finalDownloadUrl = item.getURL() || '';
    const initialDownloadUrl = urlChain[0] || finalDownloadUrl;
    const downloadUrl =
      /ci-en\.dlsite\.com/i.test(initialDownloadUrl) && !/px-time=/i.test(initialDownloadUrl)
        ? initialDownloadUrl
        : finalDownloadUrl;
    const pageUrl = webContents?.getURL?.() || '';
    const isCien =
      /ci-en\.(?:dlsite\.com|net|jp)/i.test(downloadUrl) ||
      /ci-en\.(?:dlsite\.com|net|jp)/i.test(finalDownloadUrl) ||
      /ci-en\.(?:dlsite\.com|net|jp)/i.test(pageUrl);
    const isDlsiteTrial =
      /trial\.dlsite\.com|dlsite\.com\/[^/]+\/download\/=\/product_id\/.*trial|\/trial\//i.test(downloadUrl) ||
      (/dlsite\.com/i.test(pageUrl) && !/play\.dlsite\.com/i.test(pageUrl));

    if (!isCien && !isDlsiteTrial) return;

    const rawFileName = item.getFilename() || `download_${Date.now()}.zip`;
    const safeFileName = rawFileName.replace(/[<>:"/\\|?*]/g, '_');
    const cleanTitle = safeFileName.replace(/\.(zip|7z|rar|tar\.gz|exe)$/i, '').trim() || safeFileName;

    let workId = '';
    if (isCien) {
      const artMatch = pageUrl.match(/\/article\/(\d+)/i);
      const slug = cleanTitle.replace(/[^a-zA-Z0-9]/g, '').slice(0, 10).toUpperCase();
      workId = artMatch
        ? `CIEN_${artMatch[1]}${slug ? '_' + slug : ''}`
        : `CIEN_${Date.now().toString(36).toUpperCase()}`;
    } else {
      const rjMatch = (downloadUrl + ' ' + pageUrl).match(/([RVB]J\d{6,8})/i);
      workId = rjMatch ? `TRIAL_${rjMatch[1].toUpperCase()}` : `TRIAL_${Date.now().toString(36).toUpperCase()}`;
    }

    const settings = getSettings();
    const downloadsDir = path.join(settings.gamesDir, '_downloads', workId);
    fs.mkdirSync(downloadsDir, { recursive: true });
    const archivePath = path.join(downloadsDir, safeFileName);
    item.setSavePath(archivePath);

    const isVoice = /\.(mp3|wav|flac|m4a)$/i.test(safeFileName) || /asmr|voice|音声/i.test(cleanTitle);
    const saved = upsertWork({
      workId,
      title: cleanTitle,
      circleName: isCien ? 'Ci-en 支援者版' : 'DLsite 体验版',
      workType: isVoice ? 'voice' : 'game',
      productUrl: pageUrl,
      downloadUrl,
      libraryCategory: 'trial_cien',
      isOwned: false,
      status: 'downloading'
    });
    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.webContents.send('work:updated', saved);
      mainWindow.webContents.send('download:progress', {
        workId,
        stage: 'downloading',
        percent: 0,
        message: `正在下载 ${safeFileName}...`
      });
    }

    if (isCien && pageUrl) {
      void (async () => {
        let coverUrl = '';
        let authorName = '';
        try {
          if (webContents && !webContents.isDestroyed()) {
            const fromDom = (await webContents.executeJavaScript(`
              (() => {
                const og = document.querySelector('meta[property="og:image"]');
                const tw = document.querySelector('meta[name="twitter:image:src"], meta[name="twitter:image"]');
                const img = document.querySelector('.e-eyecatch img, .article-eyecatch img, img[src*="article_cover"]');
                return (og && og.getAttribute('content')) || (tw && tw.getAttribute('content')) || (img && img.getAttribute('src')) || '';
              })()
            `)) as string;
            if (fromDom && /^https?:\/\//i.test(fromDom)) coverUrl = fromDom;
          }
        } catch {
          // fallback to HTTP fetch
        }
        if (!coverUrl) {
          const meta = await fetchCienArticleMeta(pageUrl);
          coverUrl = meta.coverUrl || '';
          authorName = meta.authorName || '';
        }
        if (coverUrl) {
          const withCover = upsertWork({
            workId,
            coverUrl,
            ...(authorName ? { circleName: authorName } : {})
          });
          if (mainWindow && !mainWindow.isDestroyed()) {
            mainWindow.webContents.send('work:updated', withCover);
          }
        }
      })();
    }

    const emitItemProgress = (paused: boolean) => {
      if (!mainWindow || mainWindow.isDestroyed()) return;
      const total = item.getTotalBytes();
      const received = item.getReceivedBytes();
      const percent = total > 0 ? Math.round((received / total) * 100) : 0;
      const prefix = paused ? '已暂停' : '正在下载';
      mainWindow.webContents.send('download:progress', {
        workId,
        stage: 'downloading',
        percent,
        receivedBytes: received,
        totalBytes: total,
        paused,
        message: total > 0 ? `${prefix} (${percent}%)` : `${prefix} (${(received / 1024 / 1024).toFixed(1)} MB)`
      });
    };

    const webviewCtrl = {
      isPaused: () => item.isPaused(),
      pause: () => {
        if (!item.isPaused()) item.pause();
        emitItemProgress(true);
      },
      resume: () => {
        if (item.canResume()) item.resume();
        emitItemProgress(false);
      },
      cancel: () => {
        item.cancel();
      }
    };
    registerDownloadController(workId, webviewCtrl);

    item.on('updated', (_ev, state) => {
      if (state !== 'progressing' || !mainWindow || mainWindow.isDestroyed()) return;
      emitItemProgress(item.isPaused());
    });

    item.once('done', (_ev, state) => {
      unregisterDownloadController(workId, webviewCtrl);
      if (state === 'completed') {
        const isArchive = /\.(zip|7z|rar)$/i.test(safeFileName);
        if (isArchive) {
          void installOrUpdateWork(workId, mainWindow, archivePath);
        } else {
          const installDir = path.join(settings.gamesDir, workId);
          fs.mkdirSync(installDir, { recursive: true });
          const destPath = path.join(installDir, safeFileName);
          try {
            fs.copyFileSync(archivePath, destPath);
          } catch {
            // Keep archivePath if copy fails
          }
          const doneWork = upsertWork({
            workId,
            status: 'installed',
            installDir,
            exePath: /\.exe$/i.test(destPath) ? destPath : '',
            installedAt: new Date().toISOString()
          });
          if (mainWindow && !mainWindow.isDestroyed()) {
            mainWindow.webContents.send('work:updated', doneWork);
            mainWindow.webContents.send('download:progress', {
              workId,
              stage: 'done',
              percent: 100,
              message: '下载完成，已加入库'
            });
          }
        }
      } else {
        if (state === 'cancelled') {
          try {
            if (fs.existsSync(archivePath)) fs.unlinkSync(archivePath);
          } catch {
            // ignore
          }
        }
        const reverted = upsertWork({ workId, status: 'not_installed' });
        if (mainWindow && !mainWindow.isDestroyed()) {
          mainWindow.webContents.send('work:updated', reverted);
          mainWindow.webContents.send('download:progress', {
            workId,
            stage: state === 'cancelled' ? 'cancelled' : 'error',
            percent: 0,
            message: state === 'cancelled' ? '已取消下载' : '下载失败'
          });
        }
      }
    });
  });
}

app.whenReady().then(async () => {
  await initDatabase();
  await applyProxySettings(getSettings());

  protocol.handle('dlsite-play', async (request) => {
    try {
      const reqUrl = new URL(request.url);
      if (reqUrl.hostname === 'local-screenshot') {
        const localPath = reqUrl.searchParams.get('path') || '';
        if (!localPath || !SCREENSHOT_IMAGE_EXT_RE.test(localPath) || !fs.existsSync(localPath)) {
          return new Response('Not Found', { status: 404 });
        }
        const screenshotsRoot = getScreenshotsRootDir();
        let allowed = isPathInsideDir(localPath, screenshotsRoot);
        if (!allowed) {
          const allWorks = listWorks();
          allowed = allWorks.some(
            (w) => w.installDir && isPathInsideDir(localPath, w.installDir)
          );
        }
        if (!allowed) {
          return new Response('Forbidden', { status: 403 });
        }
        const buf = fs.readFileSync(localPath);
        const ext = path.extname(localPath).toLowerCase();
        const mime =
          ext === '.png'
            ? 'image/png'
            : ext === '.webp'
              ? 'image/webp'
              : ext === '.gif'
                ? 'image/gif'
                : ext === '.bmp'
                  ? 'image/bmp'
                  : 'image/jpeg';
        return new Response(buf, {
          status: 200,
          headers: {
            'Content-Type': mime,
            'Cache-Control': 'no-store'
          }
        });
      }
      if (reqUrl.hostname === 'local-cover') {
        const localPath = reqUrl.searchParams.get('path') || '';
        if (!localPath || !SCREENSHOT_IMAGE_EXT_RE.test(localPath) || !fs.existsSync(localPath)) {
          return new Response('Not Found', { status: 404 });
        }
        if (!isPathInsideDir(localPath, getCoversRootDir())) {
          return new Response('Forbidden', { status: 403 });
        }
        const buf = fs.readFileSync(localPath);
        const ext = path.extname(localPath).toLowerCase();
        const mime =
          ext === '.png'
            ? 'image/png'
            : ext === '.webp'
              ? 'image/webp'
              : ext === '.gif'
                ? 'image/gif'
                : ext === '.bmp'
                  ? 'image/bmp'
                  : 'image/jpeg';
        return new Response(buf, {
          status: 200,
          headers: {
            'Content-Type': mime,
            'Access-Control-Allow-Origin': '*',
            'Cache-Control': 'no-store'
          }
        });
      }
      if (reqUrl.hostname === 'local-file') {
        const localPath = reqUrl.searchParams.get('path') || '';
        if (!localPath || !fs.existsSync(localPath)) {
          return new Response('Not Found', { status: 404 });
        }
        const allWorks = listWorks();
        const allowed = allWorks.some(
          (w) => w.installDir && isPathInsideDir(localPath, w.installDir)
        );
        if (!allowed) {
          return new Response('Forbidden', { status: 403 });
        }
        return serveLocalPlayFile(localPath, request.method, request.headers.get('range'));
      }
      const targetUrl = reqUrl.searchParams.get('url') || '';
      const fileNameHint = reqUrl.searchParams.get('name') || undefined;
      const workIdHint = reqUrl.searchParams.get('wid') || undefined;
      if (
        !targetUrl ||
        !/^https:\/\/[a-z0-9.-]*(?:dlsite\.(?:com|jp)|cloudfront\.net|akamaized\.net)\//i.test(targetUrl)
      ) {
        return new Response('Forbidden', { status: 403 });
      }
      return await fetchPlayCdnWithAutoRetry(
        targetUrl,
        request.method,
        request.headers.get('range'),
        fileNameHint,
        workIdHint
      );
    } catch {
      return new Response('Bad Gateway', { status: 502 });
    }
  });

  registerIpcHandlers();
  registerWebviewDownloadCapture();

  // Always start at the login screen on app launch
  await createLoginWindow();

  app.on('activate', async () => {
    if (BrowserWindow.getAllWindows().length === 0) {
      await createLoginWindow();
    }
  });
});

app.on('before-quit', () => {
  isAppQuitting = true;
  cleanupAuxiliaryWindowsAndPlayers();
  if (appTray) {
    try {
      appTray.destroy();
    } catch {
      // ignore
    }
    appTray = null;
  }
});

app.on('window-all-closed', () => {
  if (isAppQuitting || !mainWindow) {
    cleanupAuxiliaryWindowsAndPlayers();
    if (process.platform !== 'darwin') {
      app.quit();
    }
  }
});
