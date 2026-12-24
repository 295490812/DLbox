import path from 'node:path';
import { app, BrowserWindow, dialog, ipcMain, net, session, shell } from 'electron';
import type {
  AppLocale,
  AppSettings,
  CienFeedMode,
  LoginResult,
  OAuthProvider,
  StoreFeedMode,
  StoreFloor,
  StoreSearchFilters,
  StoreSite,
  WorkRecord
} from '../shared/types';
import { getSettings, getWork, initDatabase, listWorks, saveSettings, upsertWork } from './db';
import { fetchCienFeed } from './cien';
import {
  addToCart,
  addToWishlist,
  fetchCart,
  fetchUpgradeNotifications,
  fetchWishlist,
  fetchWishlistData,
  getCartAndWishlistIds,
  getUserProfile,
  removeFromCart,
  removeFromWishlist
} from './dlsiteAccount';
import {
  checkAllInstalledUpdates,
  checkWorkUpdate,
  fetchWorkMetadata,
  getLoginStatus,
  loginWithPassword,
  logoutDlsite,
  syncOwnedLibrary
} from './dlsite';
import {
  clearStoreCache,
  fetchCircleProfile,
  fetchSingleProduct,
  fetchStoreFeed,
  fetchStoreHome,
  fetchStoreWorkDetail,
  followCircle
} from './store';
import { translateTexts } from './translate';
import {
  installOrUpdateWork,
  removeWorkCompletely,
  scanLocalLibrary,
  uninstallWork
} from './downloader';
import { launchWork } from './launcher';
import { backupSavesToVault, getSaveVaultInfo, restoreSavesBeforeLaunch } from './saveVault';

let mainWindow: BrowserWindow | null = null;
let loginWindow: BrowserWindow | null = null;

async function applyProxySettings(settings: AppSettings): Promise<void> {
  if (settings.proxyEnabled && settings.proxyUrl.trim()) {
    await session.defaultSession.setProxy({
      proxyRules: settings.proxyUrl.trim(),
      proxyBypassRules: 'localhost,127.0.0.1'
    });
  } else {
    await session.defaultSession.setProxy({ mode: 'direct' });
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
    width: 740,
    height: 490,
    resizable: false,
    frame: false,
    center: true,
    backgroundColor: '#1b1d22',
    title: 'DLsite 登录',
    webPreferences: {
      preload: path.join(__dirname, '../preload/index.js'),
      contextIsolation: true,
      nodeIntegration: false,
      webviewTag: false
    }
  });

  await loadRendererRoute(loginWindow, 'login');

  loginWindow.on('closed', () => {
    loginWindow = null;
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
      parent: loginWindow || undefined,
      modal: true,
      autoHideMenuBar: true,
      center: true,
      title,
      backgroundColor: '#1b1d22',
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
          await createMainWindow('main-loggedin');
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
        await createMainWindow('main-loggedin');
        if (loginWindow && !loginWindow.isDestroyed()) loginWindow.close();
        finish({ ok: true, message: '登录成功' });
      } else {
        finish({ ok: false, message: '已取消授权登录' });
      }
    });

    void authWin.loadURL(targetUrl);
  });
}

async function createMainWindow(initialHash = 'main'): Promise<void> {
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.focus();
    return;
  }

  mainWindow = new BrowserWindow({
    width: 1360,
    height: 860,
    minWidth: 1080,
    minHeight: 700,
    center: true,
    frame: false,
    backgroundColor: '#171a21',
    title: 'DLsite Client',
    autoHideMenuBar: true,
    webPreferences: {
      preload: path.join(__dirname, '../preload/index.js'),
      contextIsolation: true,
      nodeIntegration: false,
      webviewTag: true
    }
  });

  await loadRendererRoute(mainWindow, initialHash);

  mainWindow.on('closed', () => {
    mainWindow = null;
  });
}

function registerIpcHandlers(): void {
  ipcMain.handle('settings:get', () => getSettings());

  ipcMain.handle('settings:save', async (_e, partial: Partial<AppSettings>) => {
    const updated = saveSettings(partial);
    await applyProxySettings(updated);
    if (partial.r18Enabled !== undefined || partial.locale !== undefined) {
      clearStoreCache();
    }
    return updated;
  });

  ipcMain.handle('settings:testProxy', async () => {
    try {
      const res = await net.fetch('https://www.dlsite.com/maniax/', { method: 'HEAD' });
      return { ok: res.ok, status: res.status, message: `连接成功 (HTTP ${res.status})` };
    } catch (err) {
      return {
        ok: false,
        message: `连接失败：${err instanceof Error ? err.message : String(err)}`
      };
    }
  });

  ipcMain.handle('dialog:pickFile', async (e, title: string, filters?: { name: string; extensions: string[] }[]) => {
    const owner = BrowserWindow.fromWebContents(e.sender) || mainWindow || loginWindow;
    const res = await dialog.showOpenDialog(owner!, {
      title,
      properties: ['openFile'],
      filters
    });
    return res.canceled ? null : res.filePaths[0] || null;
  });

  ipcMain.handle('dialog:pickFolder', async (e, title: string) => {
    const owner = BrowserWindow.fromWebContents(e.sender) || mainWindow || loginWindow;
    const res = await dialog.showOpenDialog(owner!, {
      title,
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

  ipcMain.handle('dlsite:loginWithPassword', async (_e, loginId: string, password: string): Promise<LoginResult> => {
    const res = await loginWithPassword(loginId, password);
    if (res.ok) {
      await createMainWindow('main-loggedin');
      if (loginWindow && !loginWindow.isDestroyed()) {
        loginWindow.close();
      }
      return res;
    }

    if (res.needsVerification && res.verificationUrl) {
      return openAuthPopupWindow(res.verificationUrl, '安全验证');
    }

    return res;
  });

  ipcMain.handle('dlsite:loginWithProvider', async (_e, provider: OAuthProvider): Promise<LoginResult> => {
    const url = `https://login.dlsite.com/login/${provider}`;
    return openAuthPopupWindow(url, '第三方账号授权');
  });

  ipcMain.handle('dlsite:logout', async () => {
    await logoutDlsite();
    await createLoginWindow();
    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.close();
    }
    return { ok: true };
  });

  ipcMain.handle('window:enterMain', async (_e, loggedIn: boolean) => {
    await createMainWindow(loggedIn ? 'main-loggedin' : 'main-offline');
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

  ipcMain.handle('dlsite:syncOwned', () => syncOwnedLibrary());
  ipcMain.handle('store:home', (_e, site: StoreSite, floor?: StoreFloor) =>
    fetchStoreHome(site, floor)
  );
  ipcMain.handle(
    'store:feed',
    (_e, site: StoreSite, mode: StoreFeedMode, query?: string, filters?: StoreSearchFilters) =>
      fetchStoreFeed(site, mode, query, filters)
  );
  ipcMain.handle('store:workDetail', (_e, site: StoreSite, workId: string) =>
    fetchStoreWorkDetail(site, workId)
  );
  ipcMain.handle('store:singleWork', (_e, site: StoreSite, workId: string) =>
    fetchSingleProduct(site, workId)
  );
  ipcMain.handle(
    'store:circleProfile',
    (_e, site: StoreSite, makerId: string, order?: string, page?: number, lang?: string) =>
      fetchCircleProfile(site, makerId, order as any, page, lang)
  );
  ipcMain.handle('store:followCircle', (_e, site: StoreSite, makerId: string) =>
    followCircle(site, makerId)
  );
  ipcMain.handle('translate:texts', (_e, texts: string[], targetLocale: AppLocale) =>
    translateTexts(texts, targetLocale)
  );
  ipcMain.handle('cien:feed', (_e, mode: CienFeedMode, query?: string) => fetchCienFeed(mode, query));
  ipcMain.handle('account:profile', () => getUserProfile());
  ipcMain.handle('account:upgrades', () => fetchUpgradeNotifications());
  ipcMain.handle('account:wishlist', () => fetchWishlist());
  ipcMain.handle('account:wishlistData', (_e, limit?: number) => fetchWishlistData(limit));
  ipcMain.handle('account:cart', () => fetchCart());
  ipcMain.handle('account:cartAndWishlistIds', () => getCartAndWishlistIds());
  ipcMain.handle('account:addToCart', (_e, workId: string, site: StoreSite) =>
    addToCart(workId, site)
  );
  ipcMain.handle('account:removeFromCart', (_e, workId: string, site: StoreSite) =>
    removeFromCart(workId, site)
  );
  ipcMain.handle('account:addToWishlist', (_e, workId: string, site: StoreSite) =>
    addToWishlist(workId, site)
  );
  ipcMain.handle('account:removeFromWishlist', (_e, workId: string, site: StoreSite) =>
    removeFromWishlist(workId, site)
  );

  ipcMain.handle('dlsite:addById', async (_e, workId: string) => {
    const meta = await fetchWorkMetadata(workId);
    const saved = upsertWork(meta);
    return saved;
  });

  ipcMain.handle('library:scanLocal', (_e, folderPath?: string) => scanLocalLibrary(folderPath));
  ipcMain.handle('library:list', () => listWorks());

  ipcMain.handle(
    'library:updateConfig',
    (
      _e,
      workId: string,
      patch: Partial<Pick<WorkRecord, 'exePath' | 'useLocaleEmulator' | 'saveSourcePath' | 'saveEngine' | 'title'>>
    ) => {
      const existing = getWork(workId);
      if (!existing) throw new Error('作品不存在');
      return upsertWork({ workId, ...patch });
    }
  );

  ipcMain.handle('library:remove', (_e, workId: string, deleteFiles: boolean, deleteSaves: boolean) =>
    removeWorkCompletely(workId, deleteFiles, deleteSaves)
  );

  // Install / Update / Uninstall
  ipcMain.handle('work:installOrUpdate', (_e, workId: string, customArchivePath?: string) =>
    installOrUpdateWork(workId, mainWindow, customArchivePath)
  );
  ipcMain.handle('work:checkUpdate', (_e, workId: string) => checkWorkUpdate(workId));
  ipcMain.handle('work:checkAllUpdates', () => checkAllInstalledUpdates());
  ipcMain.handle('work:uninstall', (_e, workId: string, deleteSaves: boolean) =>
    uninstallWork(workId, deleteSaves, mainWindow)
  );

  // Launch & Save Vault
  ipcMain.handle('work:launch', (_e, workId: string) => launchWork(workId, mainWindow));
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

app.whenReady().then(async () => {
  await initDatabase();
  await applyProxySettings(getSettings());
  registerIpcHandlers();

  const login = await getLoginStatus();
  if (login.loggedIn) {
    await createMainWindow('main');
  } else {
    await createLoginWindow();
  }

  app.on('activate', async () => {
    if (BrowserWindow.getAllWindows().length === 0) {
      const currentLogin = await getLoginStatus();
      if (currentLogin.loggedIn) await createMainWindow('main');
      else await createLoginWindow();
    }
  });
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') {
    app.quit();
  }
});
