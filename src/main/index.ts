import path from 'node:path';
import { app, BrowserWindow, dialog, ipcMain, net, session, shell } from 'electron';
import type { AppSettings, WorkRecord } from '../shared/types';
import { getSettings, getWork, initDatabase, listWorks, saveSettings, upsertWork } from './db';
import {
  checkAllInstalledUpdates,
  checkWorkUpdate,
  fetchWorkMetadata,
  getLoginStatus,
  logoutDlsite,
  syncOwnedLibrary
} from './dlsite';
import {
  installOrUpdateWork,
  removeWorkCompletely,
  scanLocalLibrary,
  uninstallWork
} from './downloader';
import { launchWork } from './launcher';
import { backupSavesToVault, getSaveVaultInfo, restoreSavesBeforeLaunch } from './saveVault';

let mainWindow: BrowserWindow | null = null;

async function applyProxySettings(settings: AppSettings): Promise<void> {
  if (settings.proxyEnabled && settings.proxyUrl.trim()) {
    await session.defaultSession.setProxy({
      proxyRules: settings.proxyUrl.trim(),
      proxyBypassRules: 'localhost,127.0.0.1'
    });
  } else {
    await session.defaultSession.setProxy({ mode: 'direct' });
  }
}

async function createWindow(): Promise<void> {
  mainWindow = new BrowserWindow({
    width: 1360,
    height: 860,
    minWidth: 1080,
    minHeight: 700,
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

  if (process.env.VITE_DEV_SERVER_URL || !app.isPackaged) {
    const devUrl = process.env.VITE_DEV_SERVER_URL || 'http://127.0.0.1:5173';
    try {
      await mainWindow.loadURL(devUrl);
    } catch {
      await mainWindow.loadFile(path.join(__dirname, '../../dist/index.html'));
    }
  } else {
    await mainWindow.loadFile(path.join(__dirname, '../../dist/index.html'));
  }

  mainWindow.on('closed', () => {
    mainWindow = null;
  });
}

function registerIpcHandlers(): void {
  ipcMain.handle('settings:get', () => getSettings());

  ipcMain.handle('settings:save', async (_e, partial: Partial<AppSettings>) => {
    const updated = saveSettings(partial);
    await applyProxySettings(updated);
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

  ipcMain.handle('dialog:pickFile', async (_e, title: string, filters?: { name: string; extensions: string[] }[]) => {
    const res = await dialog.showOpenDialog(mainWindow!, {
      title,
      properties: ['openFile'],
      filters
    });
    return res.canceled ? null : res.filePaths[0] || null;
  });

  ipcMain.handle('dialog:pickFolder', async (_e, title: string) => {
    const res = await dialog.showOpenDialog(mainWindow!, {
      title,
      properties: ['openDirectory']
    });
    return res.canceled ? null : res.filePaths[0] || null;
  });

  ipcMain.handle('shell:openPath', async (_e, targetPath: string) => {
    return shell.openPath(targetPath);
  });

  // Auth & Sync
  ipcMain.handle('dlsite:loginStatus', () => getLoginStatus());
  ipcMain.handle('dlsite:logout', () => logoutDlsite());
  ipcMain.handle('dlsite:syncOwned', () => syncOwnedLibrary());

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

app.whenReady().then(async () => {
  await initDatabase();
  await applyProxySettings(getSettings());
  registerIpcHandlers();
  await createWindow();

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) {
      createWindow();
    }
  });
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') {
    app.quit();
  }
});
