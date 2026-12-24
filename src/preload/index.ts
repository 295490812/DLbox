import { contextBridge, ipcRenderer } from 'electron';
import type { DlsiteClientApi, DownloadProgressEvent, WorkRecord } from '../shared/types';

const api: DlsiteClientApi = {
  getSettings: () => ipcRenderer.invoke('settings:get'),
  saveSettings: (partial) => ipcRenderer.invoke('settings:save', partial),
  testProxyConnection: () => ipcRenderer.invoke('settings:testProxy'),
  pickFile: (title, filters) => ipcRenderer.invoke('dialog:pickFile', title, filters),
  pickFolder: (title) => ipcRenderer.invoke('dialog:pickFolder', title),
  openPath: (targetPath) => ipcRenderer.invoke('shell:openPath', targetPath),
  openExternal: (url) => ipcRenderer.invoke('shell:openExternal', url),

  getLoginStatus: () => ipcRenderer.invoke('dlsite:loginStatus'),
  getSavedLogin: () => ipcRenderer.invoke('dlsite:getSavedLogin'),
  saveSavedLogin: (creds) => ipcRenderer.invoke('dlsite:saveSavedLogin', creds),
  loginWithPassword: (loginId, password) =>
    ipcRenderer.invoke('dlsite:loginWithPassword', loginId, password),
  loginWithProvider: (provider) => ipcRenderer.invoke('dlsite:loginWithProvider', provider),
  logout: () => ipcRenderer.invoke('dlsite:logout'),
  enterMainApp: (loggedIn) => ipcRenderer.invoke('window:enterMain', loggedIn),
  minimizeWindow: () => ipcRenderer.invoke('window:minimize'),
  toggleMaximizeWindow: () => ipcRenderer.invoke('window:toggleMaximize'),
  closeCurrentWindow: () => ipcRenderer.invoke('window:closeCurrent'),
  syncOwnedLibrary: () => ipcRenderer.invoke('dlsite:syncOwned'),
  fetchStoreHome: (site, floor) => ipcRenderer.invoke('store:home', site, floor),
  fetchStoreFeed: (site, mode, query, filters) =>
    ipcRenderer.invoke('store:feed', site, mode, query, filters),
  fetchStoreWorkDetail: (site, workId) => ipcRenderer.invoke('store:workDetail', site, workId),
  fetchSingleStoreWork: (site, workId) => ipcRenderer.invoke('store:singleWork', site, workId),
  fetchGenreList: (site) => ipcRenderer.invoke('store:genreList', site),
  fetchStoreCampaign: (site, campaignUrl, page, order) =>
    ipcRenderer.invoke('store:campaign', site, campaignUrl, page, order),
  fetchCircleProfile: (site, makerId, order, page, lang) =>
    ipcRenderer.invoke('store:circleProfile', site, makerId, order, page, lang),
  followCircle: (site, makerId) => ipcRenderer.invoke('store:followCircle', site, makerId),
  translateTexts: (texts, targetLocale) =>
    ipcRenderer.invoke('translate:texts', texts, targetLocale),
  fetchCienFeed: (mode, query) => ipcRenderer.invoke('cien:feed', mode, query),
  getUserProfile: () => ipcRenderer.invoke('account:profile'),
  fetchUpgradeNotifications: () => ipcRenderer.invoke('account:upgrades'),
  fetchWishlist: () => ipcRenderer.invoke('account:wishlist'),
  fetchWishlistData: (limit) => ipcRenderer.invoke('account:wishlistData', limit),
  fetchCart: () => ipcRenderer.invoke('account:cart'),
  fetchCartData: () => ipcRenderer.invoke('account:cartData'),
  setCartItemSelected: (workId, selected, site, actionUrl) =>
    ipcRenderer.invoke('account:setCartSelected', workId, selected, site, actionUrl),
  getCartAndWishlistIds: () => ipcRenderer.invoke('account:cartAndWishlistIds'),
  addToCart: (workId, site) => ipcRenderer.invoke('account:addToCart', workId, site),
  removeFromCart: (workId, site, deleteUrl) =>
    ipcRenderer.invoke('account:removeFromCart', workId, site, deleteUrl),
  addToWishlist: (workId, site) => ipcRenderer.invoke('account:addToWishlist', workId, site),
  removeFromWishlist: (workId, site) => ipcRenderer.invoke('account:removeFromWishlist', workId, site),
  addWorkById: (workId) => ipcRenderer.invoke('dlsite:addById', workId),
  scanLocalLibrary: (folderPath) => ipcRenderer.invoke('library:scanLocal', folderPath),

  listWorks: () => ipcRenderer.invoke('library:list'),
  importLocalWork: (input) => ipcRenderer.invoke('library:importLocal', input),
  getCollections: () => ipcRenderer.invoke('library:getCollections'),
  saveCollections: (collections) => ipcRenderer.invoke('library:saveCollections', collections),
  updateWorkConfig: (workId, patch) => ipcRenderer.invoke('library:updateConfig', workId, patch),
  removeWorkFromLibrary: (workId, deleteFiles, deleteSaves) =>
    ipcRenderer.invoke('library:remove', workId, deleteFiles, deleteSaves),

  installOrUpdateWork: (workId, customArchivePath) =>
    ipcRenderer.invoke('work:installOrUpdate', workId, customArchivePath),
  downloadTrialWork: (input) => ipcRenderer.invoke('work:downloadTrial', input),
  getDownloadHistory: () => ipcRenderer.invoke('downloads:getHistory'),
  deleteDownloadHistoryItem: (id) => ipcRenderer.invoke('downloads:deleteHistoryItem', id),
  clearDownloadHistory: () => ipcRenderer.invoke('downloads:clearHistory'),
  checkUpdate: (workId) => ipcRenderer.invoke('work:checkUpdate', workId),
  checkAllUpdates: () => ipcRenderer.invoke('work:checkAllUpdates'),
  uninstallWork: (workId, deleteSaves) => ipcRenderer.invoke('work:uninstall', workId, deleteSaves),

  launchWork: (workId) => ipcRenderer.invoke('work:launch', workId),
  createDesktopShortcut: (workId) => ipcRenderer.invoke('work:createDesktopShortcut', workId),
  getSaveVaultInfo: (workId) => ipcRenderer.invoke('saves:info', workId),
  syncSavesToVault: (workId) => ipcRenderer.invoke('saves:backup', workId),
  restoreSavesFromVault: (workId) => ipcRenderer.invoke('saves:restore', workId),

  onDownloadProgress: (cb) => {
    const listener = (_e: Electron.IpcRendererEvent, event: DownloadProgressEvent) => cb(event);
    ipcRenderer.on('download:progress', listener);
    return () => ipcRenderer.removeListener('download:progress', listener);
  },

  onWorkUpdated: (cb) => {
    const listener = (_e: Electron.IpcRendererEvent, work: WorkRecord) => cb(work);
    ipcRenderer.on('work:updated', listener);
    return () => ipcRenderer.removeListener('work:updated', listener);
  },

  onOpenStoreWorkById: (cb) => {
    const listener = (
      _e: Electron.IpcRendererEvent,
      payload: { workId: string; site?: 'maniax' | 'home' }
    ) => cb(payload);
    ipcRenderer.on('store:openWorkById', listener);
    return () => ipcRenderer.removeListener('store:openWorkById', listener);
  }
};

contextBridge.exposeInMainWorld('dlsiteApi', api);
