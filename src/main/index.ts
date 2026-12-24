import fs from 'node:fs';
import path from 'node:path';
import { app, BrowserWindow, dialog, ipcMain, net, session, shell } from 'electron';
import type {
  AppLocale,
  AppSettings,
  CienFeedMode,
  DownloadTrialInput,
  LibraryCollection,
  LoginResult,
  OAuthProvider,
  SavedLoginCredentials,
  StoreFeedMode,
  StoreFloor,
  StoreSearchFilters,
  StoreSite,
  StoreSortOrder,
  WorkRecord
} from '../shared/types';
import {
  clearDownloadHistory,
  deleteDownloadHistoryItem,
  getDownloadHistory,
  getLibraryCollections,
  getSavedLoginCredentials,
  getSettings,
  getWork,
  initDatabase,
  listWorks,
  saveLibraryCollections,
  saveSavedLoginCredentials,
  saveSettings,
  upsertWork
} from './db';
import { fetchCienFeed } from './cien';
import {
  addToCart,
  addToWishlist,
  fetchCart,
  fetchCartData,
  fetchUpgradeNotifications,
  fetchWishlist,
  fetchWishlistData,
  getCartAndWishlistIds,
  getUserProfile,
  removeFromCart,
  removeFromWishlist,
  setCartItemSelected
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
  fetchGenreList,
  fetchSingleProduct,
  fetchStoreCampaign,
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
    width: 740,
    height: 490,
    resizable: false,
    frame: false,
    center: true,
    backgroundColor: '#e8eef5',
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
    backgroundColor: '#e8eef5',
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
  ipcMain.handle('dlsite:getSavedLogin', () => getSavedLoginCredentials());
  ipcMain.handle('dlsite:saveSavedLogin', (_e, creds: SavedLoginCredentials) => {
    saveSavedLoginCredentials(creds);
  });

  ipcMain.handle('dlsite:loginWithPassword', async (_e, loginId: string, password: string): Promise<LoginResult> => {
    const res = await loginWithPassword(loginId, password);
    if (res.ok) {
      await createMainWindow('main-loggedin');
      void backfillCienCovers();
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
  ipcMain.handle('store:genreList', (_e, site: StoreSite) => fetchGenreList(site));
  ipcMain.handle(
    'store:campaign',
    (_e, site: StoreSite, campaignUrl: string, page?: number, order?: StoreSortOrder) =>
      fetchStoreCampaign(site, campaignUrl, page, order)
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
  ipcMain.handle('account:cartData', () => fetchCartData());
  ipcMain.handle(
    'account:setCartSelected',
    (_e, workId: string, selected: boolean, site?: StoreSite, actionUrl?: string) =>
      setCartItemSelected(workId, selected, site, actionUrl)
  );
  ipcMain.handle('account:cartAndWishlistIds', () => getCartAndWishlistIds());
  ipcMain.handle('account:addToCart', (_e, workId: string, site: StoreSite) =>
    addToCart(workId, site)
  );
  ipcMain.handle('account:removeFromCart', (_e, workId: string, site: StoreSite, deleteUrl?: string) =>
    removeFromCart(workId, site, deleteUrl)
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
  ipcMain.handle('library:getCollections', () => getLibraryCollections());
  ipcMain.handle('library:saveCollections', (_e, collections: LibraryCollection[]) =>
    saveLibraryCollections(Array.isArray(collections) ? collections : [])
  );

  ipcMain.handle(
    'library:importLocal',
    async (
      _e,
      input: {
        category: 'trial_cien' | 'local';
        folderPath: string;
        title?: string;
        workType?: WorkRecord['workType'];
        rjId?: string;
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

      const rawRj = (input.rjId || '').trim().toUpperCase();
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

      const fallbackTitle = path.basename(installDir) || workId;
      const title = (input.title || '').trim() || fetchedMeta.title || fallbackTitle;
      const now = new Date().toISOString();

      return upsertWork({
        workId,
        title,
        circleName: fetchedMeta.circleName || (input.category === 'trial_cien' ? '体验版 / Ci-en' : '本地导入'),
        workType: input.workType || fetchedMeta.workType || 'game',
        coverUrl: fetchedMeta.coverUrl || '',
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
  ipcMain.handle('work:checkUpdate', (_e, workId: string) => checkWorkUpdate(workId));
  ipcMain.handle('work:checkAllUpdates', () => checkAllInstalledUpdates());
  ipcMain.handle('work:uninstall', (_e, workId: string, deleteSaves: boolean) =>
    uninstallWork(workId, deleteSaves, mainWindow)
  );

  // Launch & Save Vault
  ipcMain.handle('work:launch', (_e, workId: string) => launchWork(workId, mainWindow));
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
      .replace(/[<>:"/\\|?*]/g, '_')
      .replace(/\s+/g, ' ')
      .trim()
      .slice(0, 80);
    const shortcutPath = path.join(desktopDir, `${safeName || work.workId}.lnk`);
    const ok = shell.writeShortcutLink(shortcutPath, 'replace', {
      target,
      cwd: targetExe ? path.dirname(targetExe) : targetDir,
      description: work.title || work.workId,
      ...(targetExe ? { icon: targetExe, iconIndex: 0 } : {})
    });
    if (!ok) {
      return { ok: false, message: '创建桌面快捷方式失败' };
    }
    return { ok: true, message: `已在桌面创建快捷方式：${safeName || work.workId}` };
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
      /dlsite\.com/i.test(pageUrl);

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

    item.on('updated', (_ev, state) => {
      if (state !== 'progressing' || !mainWindow || mainWindow.isDestroyed()) return;
      const total = item.getTotalBytes();
      const received = item.getReceivedBytes();
      const percent = total > 0 ? Math.round((received / total) * 100) : 0;
      mainWindow.webContents.send('download:progress', {
        workId,
        stage: 'downloading',
        percent,
        receivedBytes: received,
        totalBytes: total,
        message: total > 0 ? `正在下载 (${percent}%)` : `正在下载 (${(received / 1024 / 1024).toFixed(1)} MB)`
      });
    });

    item.once('done', (_ev, state) => {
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
        const reverted = upsertWork({ workId, status: 'not_installed' });
        if (mainWindow && !mainWindow.isDestroyed()) {
          mainWindow.webContents.send('work:updated', reverted);
          mainWindow.webContents.send('download:progress', {
            workId,
            stage: 'error',
            percent: 0,
            message: '下载已取消或失败'
          });
        }
      }
    });
  });
}

app.whenReady().then(async () => {
  await initDatabase();
  await applyProxySettings(getSettings());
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

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') {
    app.quit();
  }
});
