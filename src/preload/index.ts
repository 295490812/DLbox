import { contextBridge, ipcRenderer } from 'electron';
import type {
  AppLocale,
  AppUpdateProgressEvent,
  DlsiteClientApi,
  DownloadProgressEvent,
  LibrarySyncProgressEvent,
  SubtitleAudioAction,
  SubtitleOverlayState,
  SubtitlePrefs,
  WorkRecord
} from '../shared/types';

const api: DlsiteClientApi = {
  getSettings: () => ipcRenderer.invoke('settings:get'),
  saveSettings: (partial) => ipcRenderer.invoke('settings:save', partial),
  testProxyConnection: () => ipcRenderer.invoke('settings:testProxy'),
  getAppVersion: () => ipcRenderer.invoke('app:getVersion'),
  checkAppUpdate: () => ipcRenderer.invoke('app:checkUpdate'),
  downloadAndInstallAppUpdate: (payload) => ipcRenderer.invoke('app:downloadAndInstallUpdate', payload),
  cancelAppUpdateDownload: () => ipcRenderer.invoke('app:cancelUpdateDownload'),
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
  hydrateLibraryPlayMeta: () => ipcRenderer.invoke('library:hydratePlayMeta'),
  fetchStoreHome: (site, floor) => ipcRenderer.invoke('store:home', site, floor),
  fetchStoreLatestReleaseGroups: (site, floor, beforeJstDate, daysCount) =>
    ipcRenderer.invoke('store:latestReleaseGroups', site, floor, beforeJstDate, daysCount),
  fetchStoreFeed: (site, mode, query, filters) =>
    ipcRenderer.invoke('store:feed', site, mode, query, filters),
  fetchStoreWorkDetail: (site, workId) => ipcRenderer.invoke('store:workDetail', site, workId),
  fetchSingleStoreWork: (site, workId) => ipcRenderer.invoke('store:singleWork', site, workId),
  fetchGenreList: (site) => ipcRenderer.invoke('store:genreList', site),
  fetchStoreCampaign: (site, campaignUrl, page, order, filters) =>
    ipcRenderer.invoke('store:campaign', site, campaignUrl, page, order, filters),
  fetchStoreCampaignTypeCounts: (site, campaignUrl, filters) =>
    ipcRenderer.invoke('store:campaignTypeCounts', site, campaignUrl, filters),
  fetchStoreAnnounce: (site, mode, pageUrl) =>
    ipcRenderer.invoke('store:announce', site, mode, pageUrl),
  fetchStoreReleaseCalendar: (site, date, category) =>
    ipcRenderer.invoke('store:releaseCalendar', site, date, category),
  fetchStoreCategoryRanking: (site, category, limit) =>
    ipcRenderer.invoke('store:categoryRanking', site, category, limit),
  fetchCircleProfile: (site, makerId, order, page, lang) =>
    ipcRenderer.invoke('store:circleProfile', site, makerId, order, page, lang),
  fetchSeriesProfile: (site, seriesId, seriesName, page) =>
    ipcRenderer.invoke('store:seriesProfile', site, seriesId, seriesName, page),
  followCircle: (site, makerId) => ipcRenderer.invoke('store:followCircle', site, makerId),
  translateTexts: (texts, targetLocale) =>
    ipcRenderer.invoke('translate:texts', texts, targetLocale),
  fetchCienFeed: (mode, query) => ipcRenderer.invoke('cien:feed', mode, query),
  getUserProfile: () => ipcRenderer.invoke('account:profile'),
  fetchUpgradeNotifications: () => ipcRenderer.invoke('account:upgrades'),
  fetchOwnedCoupons: (forceRefresh) => ipcRenderer.invoke('account:coupons', forceRefresh),
  fetchWishlist: () => ipcRenderer.invoke('account:wishlist'),
  fetchWishlistData: (limit, forceRefresh) =>
    ipcRenderer.invoke('account:wishlistData', limit, forceRefresh),
  fetchFollowList: (forceRefresh) => ipcRenderer.invoke('account:followList', forceRefresh),
  unfollowCreator: (followKey, site) => ipcRenderer.invoke('account:unfollowCreator', followKey, site),
  fetchCart: () => ipcRenderer.invoke('account:cart'),
  fetchCartData: (forceRefresh) => ipcRenderer.invoke('account:cartData', forceRefresh),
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
  touchWorkLastPlayed: (workId) => ipcRenderer.invoke('work:touchLastPlayed', workId),
  importLocalWork: (input) => ipcRenderer.invoke('library:importLocal', input),
  matchLocalFolder: (folderPath) => ipcRenderer.invoke('library:matchLocalFolder', folderPath),
  setWorkCover: (workId, options) => ipcRenderer.invoke('library:setCover', workId, options),
  setWorkParent: (workId, parentWorkId) => ipcRenderer.invoke('library:setParentWork', workId, parentWorkId),
  getDiscoveredDlcs: () => ipcRenderer.invoke('library:getDiscoveredDlcs'),
  scanUnownedDlcs: () => ipcRenderer.invoke('library:scanUnownedDlcs'),
  scanUnownedDlcsForWork: (workId) => ipcRenderer.invoke('library:scanUnownedDlcsForWork', workId),
  addWorkVersion: (workId, folderPath, label) =>
    ipcRenderer.invoke('library:addVersion', workId, folderPath, label),
  switchWorkVersion: (workId, versionId) => ipcRenderer.invoke('library:switchVersion', workId, versionId),
  removeWorkVersion: (workId, versionId) => ipcRenderer.invoke('library:removeVersion', workId, versionId),
  installDlcIntoBase: (dlcWorkId, baseWorkId, customSourcePath) =>
    ipcRenderer.invoke('work:installDlc', dlcWorkId, baseWorkId, customSourcePath),
  applyPatchToWork: (baseWorkId, sourcePath) => ipcRenderer.invoke('work:applyPatch', baseWorkId, sourcePath),
  getCollections: () => ipcRenderer.invoke('library:getCollections'),
  saveCollections: (collections) => ipcRenderer.invoke('library:saveCollections', collections),
  getPlayPlaylists: () => ipcRenderer.invoke('library:getPlayPlaylists'),
  syncPlayLists: () => ipcRenderer.invoke('dlsite:syncPlayLists'),
  updatePlayMylistWork: (remoteId, workId, action) =>
    ipcRenderer.invoke('dlsite:updatePlayMylistWork', remoteId, workId, action),
  renamePlayMylist: (remoteId, title) =>
    ipcRenderer.invoke('dlsite:renamePlayMylist', remoteId, title),
  createPlayPlaylist: (title) => ipcRenderer.invoke('dlsite:createPlayPlaylist', title),
  renamePlayPlaylist: (remoteId, title) =>
    ipcRenderer.invoke('dlsite:renamePlayPlaylist', remoteId, title),
  deletePlayPlaylist: (remoteId) => ipcRenderer.invoke('dlsite:deletePlayPlaylist', remoteId),
  addTrackToPlayPlaylist: (remoteId, workId, src) =>
    ipcRenderer.invoke('dlsite:addTrackToPlayPlaylist', remoteId, workId, src),
  removeTrackFromPlayPlaylist: (remoteId, trackIndex) =>
    ipcRenderer.invoke('dlsite:removeTrackFromPlayPlaylist', remoteId, trackIndex),
  updateWorkConfig: (workId, patch) => ipcRenderer.invoke('library:updateConfig', workId, patch),
  removeWorkFromLibrary: (workId, deleteFiles, deleteSaves) =>
    ipcRenderer.invoke('library:remove', workId, deleteFiles, deleteSaves),

  installOrUpdateWork: (workId, customArchivePath) =>
    ipcRenderer.invoke('work:installOrUpdate', workId, customArchivePath),
  downloadTrialWork: (input) => ipcRenderer.invoke('work:downloadTrial', input),
  getDownloadHistory: () => ipcRenderer.invoke('downloads:getHistory'),
  deleteDownloadHistoryItem: (id) => ipcRenderer.invoke('downloads:deleteHistoryItem', id),
  clearDownloadHistory: () => ipcRenderer.invoke('downloads:clearHistory'),
  pauseDownload: (workId) => ipcRenderer.invoke('downloads:pause', workId),
  resumeDownload: (workId) => ipcRenderer.invoke('downloads:resume', workId),
  cancelDownload: (workId) => ipcRenderer.invoke('downloads:cancel', workId),
  fetchWorkFileSize: (workId) => ipcRenderer.invoke('work:fetchFileSize', workId),
  checkUpdate: (workId) => ipcRenderer.invoke('work:checkUpdate', workId),
  checkAllUpdates: () => ipcRenderer.invoke('work:checkAllUpdates'),
  uninstallWork: (workId, deleteSaves) => ipcRenderer.invoke('work:uninstall', workId, deleteSaves),

  fetchPlayWorkContent: (workId, forceRefresh) =>
    ipcRenderer.invoke('work:fetchPlayContent', workId, forceRefresh),
  openPlayViewer: (workId, title) => ipcRenderer.invoke('work:openPlayViewer', workId, title),
  openMediaWindow: (payload) => ipcRenderer.invoke('work:openMediaWindow', payload),
  getMediaViewerPayload: (sessionId) => ipcRenderer.invoke('mediaViewer:getPayload', sessionId),
  toggleMediaWindowFullscreen: () => ipcRenderer.invoke('mediaViewer:toggleFullscreen'),
  closeMediaWindow: () => ipcRenderer.invoke('mediaViewer:close'),
  openSubtitleWindow: (initialState) => ipcRenderer.invoke('subtitle:open', initialState),
  closeSubtitleWindow: () => ipcRenderer.invoke('subtitle:close'),
  isSubtitleWindowOpen: () => ipcRenderer.invoke('subtitle:isOpen'),
  updateSubtitleState: (state) => ipcRenderer.send('subtitle:update', state),
  getSubtitleState: () => ipcRenderer.invoke('subtitle:getState'),
  toggleAudioFromSubtitle: () => ipcRenderer.send('subtitle:togglePlay'),
  sendSubtitleAudioAction: (action) => ipcRenderer.send('subtitle:audioAction', action),
  seekAudioFromSubtitle: (targetSec) => ipcRenderer.send('subtitle:seekTo', targetSec),
  setAudioVolumeFromSubtitle: (volume) => ipcRenderer.send('subtitle:setVolume', volume),
  focusSubtitleWork: () => ipcRenderer.send('subtitle:focusWork'),
  moveSubtitleWindow: (dx, dy) => ipcRenderer.send('subtitle:moveBy', dx, dy),
  startSubtitleDrag: () => ipcRenderer.send('subtitle:dragStart'),
  updateSubtitleDrag: () => ipcRenderer.invoke('subtitle:dragStep'),
  endSubtitleDrag: () => ipcRenderer.send('subtitle:dragEnd'),
  reportSubtitleActionsRect: (rect) => ipcRenderer.send('subtitle:setActionsRect', rect),
  setSubtitleInteracting: (active) => ipcRenderer.send('subtitle:setInteracting', active),
  showSubtitleContextMenu: (prefs) => ipcRenderer.send('subtitle:contextMenu', prefs),
  syncSubtitlePrefs: (prefs) => ipcRenderer.send('subtitle:syncPrefs', prefs),
  setSubtitleIgnoreMouse: (ignore) => ipcRenderer.send('subtitle:setIgnoreMouse', ignore),
  setSubtitleLocked: (locked) => ipcRenderer.send('subtitle:setLocked', locked),
  launchWork: (workId, options) => ipcRenderer.invoke('work:launch', workId, options),
  stopWork: (workId) => ipcRenderer.invoke('work:stop', workId),
  getRunningWorkIds: () => ipcRenderer.invoke('work:runningIds'),
  getSoftDenchiStatus: () => ipcRenderer.invoke('softdenchi:status'),
  installSoftDenchiRuntime: () => ipcRenderer.invoke('softdenchi:install'),
  openSoftDenchiMeter: () => ipcRenderer.invoke('softdenchi:openMeter'),
  inspectUnityDemosaic: (workId) => ipcRenderer.invoke('demosaic:inspect', workId),
  installDynamicDemosaic: (workId) => ipcRenderer.invoke('demosaic:installDynamic', workId),
  toggleDynamicDemosaic: (workId, enabled) =>
    ipcRenderer.invoke('demosaic:toggleDynamic', workId, enabled),
  uninstallDynamicDemosaic: (workId) => ipcRenderer.invoke('demosaic:uninstallDynamic', workId),
  openDemosaicTexturesDir: (workId) => ipcRenderer.invoke('demosaic:openTexturesDir', workId),
  scanStaticDemosaic: (workId) => ipcRenderer.invoke('demosaic:scanStatic', workId),
  applyStaticDemosaic: (workId, targets) =>
    ipcRenderer.invoke('demosaic:applyStatic', workId, targets),
  restoreStaticDemosaic: (workId) => ipcRenderer.invoke('demosaic:restoreStatic', workId),
  fetchWorkActivationKey: (workId, forceRefresh) =>
    ipcRenderer.invoke('work:fetchActivationKey', workId, forceRefresh),
  saveWorkActivationKey: (workId, input) =>
    ipcRenderer.invoke('work:saveActivationKey', workId, input),
  createDesktopShortcut: (workId) => ipcRenderer.invoke('work:createDesktopShortcut', workId),
  getSaveVaultInfo: (workId) => ipcRenderer.invoke('saves:info', workId),
  syncSavesToVault: (workId) => ipcRenderer.invoke('saves:backup', workId),
  restoreSavesFromVault: (workId) => ipcRenderer.invoke('saves:restore', workId),
  listGameScreenshots: (workId) => ipcRenderer.invoke('screenshots:list', workId),
  importGameScreenshots: (workId) => ipcRenderer.invoke('screenshots:import', workId),
  deleteGameScreenshot: (workId, filePath) =>
    ipcRenderer.invoke('screenshots:delete', workId, filePath),
  openGameScreenshotsDir: (workId) => ipcRenderer.invoke('screenshots:openDir', workId),

  onDownloadProgress: (cb) => {
    const listener = (_e: Electron.IpcRendererEvent, event: DownloadProgressEvent) => cb(event);
    ipcRenderer.on('download:progress', listener);
    return () => ipcRenderer.removeListener('download:progress', listener);
  },

  onLibrarySyncProgress: (cb) => {
    const listener = (_e: Electron.IpcRendererEvent, event: LibrarySyncProgressEvent) => cb(event);
    ipcRenderer.on('library:syncProgress', listener);
    return () => ipcRenderer.removeListener('library:syncProgress', listener);
  },

  onWorkUpdated: (cb) => {
    const listener = (_e: Electron.IpcRendererEvent, work: WorkRecord) => cb(work);
    ipcRenderer.on('work:updated', listener);
    return () => ipcRenderer.removeListener('work:updated', listener);
  },

  onRunningWorksChanged: (cb) => {
    const listener = (_e: Electron.IpcRendererEvent, workIds: string[]) => cb(workIds);
    ipcRenderer.on('work:runningChanged', listener);
    return () => ipcRenderer.removeListener('work:runningChanged', listener);
  },

  onOpenStoreWorkById: (cb) => {
    const listener = (
      _e: Electron.IpcRendererEvent,
      payload: { workId: string; site?: 'maniax' | 'home' }
    ) => cb(payload);
    ipcRenderer.on('store:openWorkById', listener);
    return () => ipcRenderer.removeListener('store:openWorkById', listener);
  },

  onSubtitleState: (cb) => {
    const listener = (_e: Electron.IpcRendererEvent, state: SubtitleOverlayState) => cb(state);
    ipcRenderer.on('subtitle:state', listener);
    return () => ipcRenderer.removeListener('subtitle:state', listener);
  },

  onToggleAudioFromSubtitle: (cb) => {
    const listener = () => cb();
    ipcRenderer.on('subtitle:togglePlay', listener);
    return () => ipcRenderer.removeListener('subtitle:togglePlay', listener);
  },

  onSubtitleAudioAction: (cb) => {
    const listener = (_e: Electron.IpcRendererEvent, action: SubtitleAudioAction) => cb(action);
    ipcRenderer.on('subtitle:audioAction', listener);
    return () => ipcRenderer.removeListener('subtitle:audioAction', listener);
  },

  onSeekAudioFromSubtitle: (cb) => {
    const listener = (_e: Electron.IpcRendererEvent, targetSec: number) => cb(targetSec);
    ipcRenderer.on('subtitle:seekTo', listener);
    return () => ipcRenderer.removeListener('subtitle:seekTo', listener);
  },
  onSetAudioVolumeFromSubtitle: (cb) => {
    const listener = (_e: Electron.IpcRendererEvent, volume: number) => cb(volume);
    ipcRenderer.on('subtitle:setVolume', listener);
    return () => ipcRenderer.removeListener('subtitle:setVolume', listener);
  },

  onFocusSubtitleWork: (cb) => {
    const listener = (_e: Electron.IpcRendererEvent, workId: string) => cb(workId);
    ipcRenderer.on('subtitle:focusWork', listener);
    return () => ipcRenderer.removeListener('subtitle:focusWork', listener);
  },

  onSubtitlePrefsChange: (cb) => {
    const listener = (_e: Electron.IpcRendererEvent, patch: Partial<SubtitlePrefs>) => cb(patch);
    ipcRenderer.on('subtitle:prefsChange', listener);
    return () => ipcRenderer.removeListener('subtitle:prefsChange', listener);
  },

  onSubtitleVisibilityChange: (cb) => {
    const listener = (_e: Electron.IpcRendererEvent, open: boolean) => cb(open);
    ipcRenderer.on('subtitle:visibility', listener);
    return () => ipcRenderer.removeListener('subtitle:visibility', listener);
  }
  ,
  onSubtitleHoverZone: (cb) => {
    const listener = (_e: Electron.IpcRendererEvent, zone: 'none' | 'window' | 'actions') => cb(zone);
    ipcRenderer.on('subtitle:hoverZone', listener);
    return () => ipcRenderer.removeListener('subtitle:hoverZone', listener);
  }
  ,
  onLocaleChanged: (cb) => {
    const listener = (_e: Electron.IpcRendererEvent, locale: AppLocale) => cb(locale);
    ipcRenderer.on('settings:localeChanged', listener);
    return () => ipcRenderer.removeListener('settings:localeChanged', listener);
  },
  onAppUpdateProgress: (cb) => {
    const listener = (_e: Electron.IpcRendererEvent, ev: AppUpdateProgressEvent) => cb(ev);
    ipcRenderer.on('app:updateProgress', listener);
    return () => ipcRenderer.removeListener('app:updateProgress', listener);
  },
  onAppToast: (cb) => {
    const listener = (_e: Electron.IpcRendererEvent, message: string) => cb(message);
    ipcRenderer.on('app:toast', listener);
    return () => ipcRenderer.removeListener('app:toast', listener);
  },
  onMainWindowActivated: (cb) => {
    const listener = (
      _e: Electron.IpcRendererEvent,
      payload: { loggedIn: boolean; switchedAccount?: boolean }
    ) => cb(payload);
    ipcRenderer.on('window:mainActivated', listener);
    return () => ipcRenderer.removeListener('window:mainActivated', listener);
  },
  onCouponsUpdated: (cb) => {
    const listener = (_e: Electron.IpcRendererEvent, items: import('../shared/types').OwnedCoupon[]) =>
      cb(items);
    ipcRenderer.on('account:couponsUpdated', listener);
    return () => ipcRenderer.removeListener('account:couponsUpdated', listener);
  },
  onWishlistUpdated: (cb) => {
    const listener = (_e: Electron.IpcRendererEvent, data: import('../shared/types').WishlistData) =>
      cb(data);
    ipcRenderer.on('account:wishlistUpdated', listener);
    return () => ipcRenderer.removeListener('account:wishlistUpdated', listener);
  },
  onCartUpdated: (cb) => {
    const listener = (_e: Electron.IpcRendererEvent, data: import('../shared/types').CartPageData) =>
      cb(data);
    ipcRenderer.on('account:cartUpdated', listener);
    return () => ipcRenderer.removeListener('account:cartUpdated', listener);
  },
  onFollowListUpdated: (cb) => {
    const listener = (_e: Electron.IpcRendererEvent, data: import('../shared/types').FollowListData) =>
      cb(data);
    ipcRenderer.on('account:followListUpdated', listener);
    return () => ipcRenderer.removeListener('account:followListUpdated', listener);
  }
};

contextBridge.exposeInMainWorld('dlsiteApi', api);
