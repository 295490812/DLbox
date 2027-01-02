import fs from 'node:fs';
import path from 'node:path';
import { app, safeStorage } from 'electron';
import initSqlJs, { Database } from 'sql.js';
import type {
  AppLocale,
  AppSettings,
  SavedLoginCredentials,
  WorkDetailMeta,
  WorkRecord
} from '../shared/types';

let db: Database | null = null;
let dbFilePath = '';

interface InstallerPrefs {
  downloadDir?: string;
  locale?: AppLocale;
  mtimeMs: number;
}

function readInstallerPrefs(): InstallerPrefs | null {
  try {
    if (!app.isPackaged) return null;
    const iniPath = path.join(path.dirname(app.getPath('exe')), 'installer-prefs.ini');
    if (!fs.existsSync(iniPath)) return null;
    const stat = fs.statSync(iniPath);
    const rawBuf = fs.readFileSync(iniPath);
    let text = '';
    if (rawBuf.length >= 2 && rawBuf[0] === 0xff && rawBuf[1] === 0xfe) {
      text = rawBuf.slice(2).toString('utf16le');
    } else if (rawBuf.includes(0x00)) {
      text = rawBuf.toString('utf16le');
    } else {
      text = rawBuf.toString('utf8');
    }
    const prefs: InstallerPrefs = { mtimeMs: Math.floor(stat.mtimeMs) };
    const dlMatch = text.match(/^\s*DownloadDir\s*=\s*(.+?)\s*$/im);
    if (dlMatch?.[1]) {
      const dir = dlMatch[1].trim().replace(/^["']|["']$/g, '');
      if (dir) prefs.downloadDir = dir;
    }
    const langMatch = text.match(/^\s*LanguageId\s*=\s*(\d+)\s*$/im);
    if (langMatch?.[1]) {
      const langMap: Record<string, AppLocale> = {
        '2052': 'zh-cn',
        '1028': 'zh-tw',
        '1041': 'ja-jp',
        '1033': 'en-us'
      };
      if (langMap[langMatch[1]]) {
        prefs.locale = langMap[langMatch[1]];
      }
    }
    return prefs.downloadDir || prefs.locale ? prefs : null;
  } catch {
    return null;
  }
}

function getDefaultSettings(): AppSettings {
  const baseDataDir = path.join(app.getPath('userData'), 'DLsiteClientData');
  const installerPrefs = readInstallerPrefs();
  return {
    proxyEnabled: false,
    proxyUrl: 'http://127.0.0.1:7890',
    r18Enabled: true,
    locale: installerPrefs?.locale || 'zh-cn',
    theme: 'light',
    gamesDir: installerPrefs?.downloadDir || path.join(baseDataDir, 'Games'),
    savesDir: path.join(baseDataDir, 'Saves'),
    localeEmulatorPath: '',
    sevenZipPath: '',
    excludedTags: [],
    videoQualityPref: 'highest',
    videoVolume: 1,
    videoUpscalePref: 'off'
  };
}

export async function initDatabase(): Promise<void> {
  const userData = app.getPath('userData');
  fs.mkdirSync(userData, { recursive: true });
  dbFilePath = path.join(userData, 'dlsite-client.sqlite');

  const wasmPath = require.resolve('sql.js/dist/sql-wasm.wasm');
  const SQL = await initSqlJs({
    locateFile: () => wasmPath
  });

  if (fs.existsSync(dbFilePath)) {
    const fileBuffer = fs.readFileSync(dbFilePath);
    db = new SQL.Database(fileBuffer);
  } else {
    db = new SQL.Database();
  }

  db.run(`
    CREATE TABLE IF NOT EXISTS settings (
      key TEXT PRIMARY KEY,
      value TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS works (
      work_id TEXT PRIMARY KEY,
      title TEXT NOT NULL,
      circle_name TEXT DEFAULT '',
      work_type TEXT DEFAULT 'game',
      dlsite_type_code TEXT DEFAULT '',
      cover_url TEXT DEFAULT '',
      product_url TEXT DEFAULT '',
      tags_json TEXT DEFAULT '[]',
      remote_version TEXT DEFAULT '',
      remote_updated_at TEXT DEFAULT '',
      installed_version TEXT DEFAULT '',
      installed_at TEXT DEFAULT '',
      install_dir TEXT DEFAULT '',
      exe_path TEXT DEFAULT '',
      use_locale_emulator INTEGER DEFAULT 0,
      save_engine TEXT DEFAULT 'unknown',
      save_source_path TEXT DEFAULT '',
      save_last_synced_at TEXT DEFAULT '',
      play_time_sec INTEGER DEFAULT 0,
      last_played_at TEXT DEFAULT '',
      status TEXT DEFAULT 'not_installed',
      has_update INTEGER DEFAULT 0,
      is_owned INTEGER DEFAULT 0,
      library_category TEXT DEFAULT '',
      download_url TEXT DEFAULT '',
      parent_work_id TEXT DEFAULT '',
      versions_json TEXT DEFAULT '[]',
      file_size TEXT DEFAULT '',
      purchased_at TEXT DEFAULT '',
      detail_meta_json TEXT DEFAULT '',
      created_at TEXT NOT NULL
    );
  `);

  // Safe migration for existing databases
  try {
    db.run("ALTER TABLE works ADD COLUMN library_category TEXT DEFAULT ''");
  } catch {
    // Column already exists
  }
  try {
    db.run("ALTER TABLE works ADD COLUMN download_url TEXT DEFAULT ''");
  } catch {
    // Column already exists
  }
  try {
    db.run("ALTER TABLE works ADD COLUMN parent_work_id TEXT DEFAULT ''");
  } catch {
    // Column already exists
  }
  try {
    db.run("ALTER TABLE works ADD COLUMN versions_json TEXT DEFAULT '[]'");
  } catch {
    // Column already exists
  }
  try {
    db.run("ALTER TABLE works ADD COLUMN file_size TEXT DEFAULT ''");
  } catch {
    // Column already exists
  }
  try {
    db.run("ALTER TABLE works ADD COLUMN purchased_at TEXT DEFAULT ''");
  } catch {
    // Column already exists
  }
  try {
    db.run("ALTER TABLE works ADD COLUMN detail_meta_json TEXT DEFAULT ''");
  } catch {
    // Column already exists
  }

  // Reclassify existing works: separate animation (MOV -> video) from voice, merge CG (ICG/cg -> comic)
  try {
    db.run("UPDATE works SET work_type = 'video' WHERE UPPER(COALESCE(dlsite_type_code, '')) = 'MOV'");
    db.run("UPDATE works SET work_type = 'comic' WHERE work_type = 'cg' OR UPPER(COALESCE(dlsite_type_code, '')) = 'ICG'");
  } catch {
    // Ignore migration errors
  }

  // Clean up stale downloading/extracting statuses left behind if the app closed mid-transfer
  try {
    const staleStmt = db.prepare(
      "SELECT work_id, install_dir FROM works WHERE status IN ('downloading', 'extracting')"
    );
    const staleRows: Array<{ workId: string; installDir: string }> = [];
    while (staleStmt.step()) {
      const row = staleStmt.getAsObject() as { work_id?: string; install_dir?: string };
      if (row.work_id) {
        staleRows.push({
          workId: String(row.work_id),
          installDir: String(row.install_dir || '')
        });
      }
    }
    staleStmt.free();
    for (const item of staleRows) {
      const restoredStatus =
        item.installDir && fs.existsSync(item.installDir) ? 'installed' : 'not_installed';
      db.run('UPDATE works SET status = ? WHERE work_id = ?', [restoredStatus, item.workId]);
    }
  } catch {
    // Ignore stale status cleanup errors
  }

  // One-time migration: default Locale Emulator switch to OFF for all works (per-game toggle remembers ON)
  try {
    const migStmt = db.prepare("SELECT value FROM settings WHERE key = 'migrated_le_default_off'");
    const alreadyMigrated = migStmt.step();
    migStmt.free();
    if (!alreadyMigrated) {
      db.run('UPDATE works SET use_locale_emulator = 0');
      db.run("INSERT OR REPLACE INTO settings (key, value) VALUES ('migrated_le_default_off', '1')");
    }
  } catch {
    // Ignore migration errors
  }

  const isUpdatedLaunch = process.argv.includes('--updated');
  const defaults = getDefaultSettings();
  const installerPrefs = readInstallerPrefs();
  if (installerPrefs && !isUpdatedLaunch) {
    const appliedStmt = db.prepare("SELECT value FROM settings WHERE key = 'installer_prefs_mtime'");
    let prevMtime = 0;
    if (appliedStmt.step()) {
      prevMtime = Number(appliedStmt.getAsObject().value || 0);
    }
    appliedStmt.free();
    if (installerPrefs.mtimeMs > prevMtime) {
      if (installerPrefs.downloadDir) {
        db.run("INSERT OR REPLACE INTO settings (key, value) VALUES ('gamesDir', ?)", [
          JSON.stringify(installerPrefs.downloadDir)
        ]);
      }
      if (installerPrefs.locale) {
        db.run("INSERT OR REPLACE INTO settings (key, value) VALUES ('locale', ?)", [
          JSON.stringify(installerPrefs.locale)
        ]);
      }
      db.run("INSERT OR REPLACE INTO settings (key, value) VALUES ('installer_prefs_mtime', ?)", [
        String(installerPrefs.mtimeMs)
      ]);
    }
  }
  const current = getSettings();
  fs.mkdirSync(current.gamesDir, { recursive: true });
  fs.mkdirSync(current.savesDir, { recursive: true });

  // Ensure default keys exist
  for (const [k, v] of Object.entries(defaults)) {
    const existing = queryOne<{ value: string }>('SELECT value FROM settings WHERE key = ?', [k]);
    if (!existing) {
      db.run('INSERT OR REPLACE INTO settings (key, value) VALUES (?, ?)', [k, JSON.stringify(v)]);
    }
  }

  persistDb();
}

function requireDb(): Database {
  if (!db) throw new Error('Database has not been initialized');
  return db;
}

export function persistDb(): void {
  if (!db || !dbFilePath) return;
  const data = db.export();
  fs.writeFileSync(dbFilePath, Buffer.from(data));
}

function queryAll<T = Record<string, unknown>>(sql: string, params: (string | number | null)[] = []): T[] {
  const stmt = requireDb().prepare(sql);
  stmt.bind(params);
  const rows: T[] = [];
  while (stmt.step()) {
    rows.push(stmt.getAsObject() as T);
  }
  stmt.free();
  return rows;
}

function queryOne<T = Record<string, unknown>>(sql: string, params: (string | number | null)[] = []): T | null {
  const rows = queryAll<T>(sql, params);
  return rows.length > 0 ? rows[0] : null;
}

export function getSettings(): AppSettings {
  const defaults = getDefaultSettings();
  const rows = queryAll<{ key: string; value: string }>('SELECT key, value FROM settings');
  const map: Record<string, unknown> = { ...defaults };
  for (const row of rows) {
    try {
      map[row.key] = JSON.parse(row.value);
    } catch {
      map[row.key] = row.value;
    }
  }
  return map as unknown as AppSettings;
}

export function saveSettings(partial: Partial<AppSettings>): AppSettings {
  const database = requireDb();
  for (const [k, v] of Object.entries(partial)) {
    if (v !== undefined) {
      database.run('INSERT OR REPLACE INTO settings (key, value) VALUES (?, ?)', [k, JSON.stringify(v)]);
    }
  }
  const merged = getSettings();
  fs.mkdirSync(merged.gamesDir, { recursive: true });
  fs.mkdirSync(merged.savesDir, { recursive: true });
  persistDb();
  return merged;
}

interface RawWorkRow {
  work_id: string;
  title: string;
  circle_name: string;
  work_type: string;
  dlsite_type_code: string;
  cover_url: string;
  product_url: string;
  tags_json: string;
  remote_version: string;
  remote_updated_at: string;
  installed_version: string;
  installed_at: string;
  install_dir: string;
  exe_path: string;
  use_locale_emulator: number;
  save_engine: string;
  save_source_path: string;
  save_last_synced_at: string;
  play_time_sec: number;
  last_played_at: string;
  status: string;
  has_update: number;
  is_owned: number;
  library_category?: string;
  download_url?: string;
  parent_work_id?: string;
  versions_json?: string;
  file_size?: string;
  purchased_at?: string;
  detail_meta_json?: string;
  created_at: string;
}

function mergeDetailMetaObj(
  existing?: WorkDetailMeta,
  incoming?: WorkDetailMeta
): WorkDetailMeta | undefined {
  if (!existing && !incoming) return undefined;
  if (!incoming) return existing;
  if (!existing) return incoming;
  const isAuthoritative = Boolean(incoming.fetchedAt);
  return {
    makerId: incoming.makerId || existing.makerId,
    seriesId: incoming.seriesId || existing.seriesId,
    seriesName: incoming.seriesName || existing.seriesName,
    cienUrl: incoming.cienUrl || existing.cienUrl,
    ageRating: incoming.ageRating || existing.ageRating,
    releaseDate: incoming.releaseDate || existing.releaseDate,
    rateAverage:
      typeof incoming.rateAverage === 'number' && incoming.rateAverage > 0
        ? incoming.rateAverage
        : existing.rateAverage,
    ratingCheckedAt: incoming.ratingCheckedAt || existing.ratingCheckedAt,
    creators: isAuthoritative
      ? incoming.creators || []
      : incoming.creators && incoming.creators.length > 0
        ? incoming.creators
        : existing.creators,
    detailedTags: isAuthoritative
      ? incoming.detailedTags || []
      : incoming.detailedTags && incoming.detailedTags.length > 0
        ? incoming.detailedTags
        : existing.detailedTags,
    updates:
      incoming.updates && incoming.updates.length > 0 ? incoming.updates : existing.updates,
    fetchedAt: incoming.fetchedAt || existing.fetchedAt,
    serialKey: incoming.serialKey !== undefined ? incoming.serialKey : existing.serialKey,
    serialKeyLabel:
      incoming.serialKeyLabel !== undefined ? incoming.serialKeyLabel : existing.serialKeyLabel,
    serialKeyCheckedAt: incoming.serialKeyCheckedAt || existing.serialKeyCheckedAt,
    activationDone:
      typeof incoming.activationDone === 'boolean'
        ? incoming.activationDone
        : existing.activationDone,
    requiresSoftDenchi:
      typeof incoming.requiresSoftDenchi === 'boolean'
        ? incoming.requiresSoftDenchi
        : existing.requiresSoftDenchi,
    drmKind: incoming.drmKind ?? existing.drmKind
  };
}

function inferLibraryCategory(row: RawWorkRow): WorkRecord['libraryCategory'] {
  const raw = (row.library_category || '').trim();
  if (raw === 'dlsite' || raw === 'trial_cien' || raw === 'local') return raw;
  const id = (row.work_id || '').toUpperCase();
  if (id.startsWith('LOCAL_')) return 'local';
  if (id.startsWith('TRIAL_') || id.startsWith('CIEN_')) return 'trial_cien';
  return 'dlsite';
}

function mapRowToWork(row: RawWorkRow): WorkRecord {
  let tags: string[] = [];
  try {
    tags = JSON.parse(row.tags_json || '[]');
  } catch {
    tags = [];
  }
  let versions: WorkRecord['versions'] = [];
  try {
    const parsed = JSON.parse(row.versions_json || '[]');
    versions = Array.isArray(parsed) ? parsed : [];
  } catch {
    versions = [];
  }
  let detailMeta: WorkDetailMeta | undefined;
  try {
    if (row.detail_meta_json) {
      const parsed = JSON.parse(row.detail_meta_json);
      if (parsed && typeof parsed === 'object') {
        detailMeta = parsed as WorkDetailMeta;
      }
    }
  } catch {
    detailMeta = undefined;
  }
  return {
    workId: row.work_id,
    title: row.title,
    circleName: row.circle_name || '',
    workType: (row.work_type as WorkRecord['workType']) || 'game',
    dlsiteTypeCode: row.dlsite_type_code || '',
    coverUrl: row.cover_url || '',
    productUrl: row.product_url || '',
    tags,
    remoteVersion: row.remote_version || '',
    remoteUpdatedAt: row.remote_updated_at || '',
    installedVersion: row.installed_version || '',
    installedAt: row.installed_at || '',
    installDir: row.install_dir || '',
    exePath: row.exe_path || '',
    useLocaleEmulator: Boolean(row.use_locale_emulator),
    saveEngine: (row.save_engine as WorkRecord['saveEngine']) || 'unknown',
    saveSourcePath: row.save_source_path || '',
    saveLastSyncedAt: row.save_last_synced_at || '',
    playTimeSec: Number(row.play_time_sec || 0),
    lastPlayedAt: row.last_played_at || '',
    status: (row.status as WorkRecord['status']) || 'not_installed',
    hasUpdate: Boolean(row.has_update),
    isOwned: Boolean(row.is_owned),
    libraryCategory: inferLibraryCategory(row),
    downloadUrl: row.download_url || '',
    parentWorkId: row.parent_work_id || '',
    versions,
    fileSize: row.file_size || '',
    purchasedAt: row.purchased_at || '',
    detailMeta,
    createdAt: row.created_at
  };
}

export function listWorks(): WorkRecord[] {
  const rows = queryAll<RawWorkRow>(
    `SELECT * FROM works ORDER BY
      CASE status WHEN 'installed' THEN 0 WHEN 'downloading' THEN 1 WHEN 'extracting' THEN 1 ELSE 2 END,
      last_played_at DESC,
      created_at DESC`
  );
  return rows.map(mapRowToWork);
}

export function getWork(workId: string): WorkRecord | null {
  const row = queryOne<RawWorkRow>('SELECT * FROM works WHERE work_id = ?', [workId.toUpperCase()]);
  return row ? mapRowToWork(row) : null;
}

export function upsertWork(
  input: Partial<WorkRecord> & { workId: string },
  options?: { skipPersist?: boolean }
): WorkRecord {
  const id = input.workId.toUpperCase();
  const existing = getWork(id);
  const now = new Date().toISOString();

  const merged: WorkRecord = {
    workId: id,
    title: input.title ?? existing?.title ?? id,
    circleName: input.circleName ?? existing?.circleName ?? '',
    workType: input.workType ?? existing?.workType ?? 'game',
    dlsiteTypeCode: input.dlsiteTypeCode ?? existing?.dlsiteTypeCode ?? '',
    coverUrl: input.coverUrl ?? existing?.coverUrl ?? '',
    productUrl: input.productUrl ?? existing?.productUrl ?? `https://www.dlsite.com/maniax/work/=/product_id/${id}.html`,
    tags: input.tags ?? existing?.tags ?? [],
    remoteVersion: input.remoteVersion ?? existing?.remoteVersion ?? '',
    remoteUpdatedAt: input.remoteUpdatedAt ?? existing?.remoteUpdatedAt ?? '',
    installedVersion: input.installedVersion ?? existing?.installedVersion ?? '',
    installedAt: input.installedAt ?? existing?.installedAt ?? '',
    installDir: input.installDir ?? existing?.installDir ?? '',
    exePath: input.exePath ?? existing?.exePath ?? '',
    useLocaleEmulator: input.useLocaleEmulator ?? existing?.useLocaleEmulator ?? false,
    saveEngine: input.saveEngine ?? existing?.saveEngine ?? 'unknown',
    saveSourcePath: input.saveSourcePath ?? existing?.saveSourcePath ?? '',
    saveLastSyncedAt: input.saveLastSyncedAt ?? existing?.saveLastSyncedAt ?? '',
    playTimeSec: input.playTimeSec ?? existing?.playTimeSec ?? 0,
    lastPlayedAt: input.lastPlayedAt ?? existing?.lastPlayedAt ?? '',
    status: input.status ?? existing?.status ?? 'not_installed',
    hasUpdate: input.hasUpdate ?? existing?.hasUpdate ?? false,
    isOwned: input.isOwned ?? existing?.isOwned ?? false,
    libraryCategory:
      input.libraryCategory ??
      existing?.libraryCategory ??
      (id.startsWith('LOCAL_') ? 'local' : id.startsWith('TRIAL_') || id.startsWith('CIEN_') ? 'trial_cien' : 'dlsite'),
    downloadUrl: input.downloadUrl ?? existing?.downloadUrl ?? '',
    parentWorkId: input.parentWorkId ?? existing?.parentWorkId ?? '',
    versions: input.versions ?? existing?.versions ?? [],
    fileSize: input.fileSize ?? existing?.fileSize ?? '',
    purchasedAt: input.purchasedAt || existing?.purchasedAt || '',
    detailMeta: mergeDetailMetaObj(existing?.detailMeta, input.detailMeta),
    createdAt: existing?.createdAt ?? now
  };

  requireDb().run(
    `INSERT OR REPLACE INTO works (
      work_id, title, circle_name, work_type, dlsite_type_code,
      cover_url, product_url, tags_json, remote_version, remote_updated_at,
      installed_version, installed_at, install_dir, exe_path, use_locale_emulator,
      save_engine, save_source_path, save_last_synced_at, play_time_sec, last_played_at,
      status, has_update, is_owned, library_category, download_url, parent_work_id, versions_json, file_size, purchased_at, detail_meta_json, created_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      merged.workId,
      merged.title,
      merged.circleName,
      merged.workType,
      merged.dlsiteTypeCode,
      merged.coverUrl,
      merged.productUrl,
      JSON.stringify(merged.tags),
      merged.remoteVersion,
      merged.remoteUpdatedAt,
      merged.installedVersion,
      merged.installedAt,
      merged.installDir,
      merged.exePath,
      merged.useLocaleEmulator ? 1 : 0,
      merged.saveEngine,
      merged.saveSourcePath,
      merged.saveLastSyncedAt,
      merged.playTimeSec,
      merged.lastPlayedAt,
      merged.status,
      merged.hasUpdate ? 1 : 0,
      merged.isOwned ? 1 : 0,
      merged.libraryCategory || 'dlsite',
      merged.downloadUrl || '',
      merged.parentWorkId || '',
      JSON.stringify(merged.versions || []),
      merged.fileSize || '',
      merged.purchasedAt || '',
      merged.detailMeta ? JSON.stringify(merged.detailMeta) : '',
      merged.createdAt
    ]
  );

  if (!options?.skipPersist) {
    persistDb();
  }
  return merged;
}

export function touchWorkLastPlayed(workId: string): WorkRecord | null {
  const existing = getWork(workId);
  if (!existing) return null;
  return upsertWork({
    workId: existing.workId,
    lastPlayedAt: new Date().toISOString()
  });
}

export function mergeWorkDetailMeta(
  workId: string,
  patch: WorkDetailMeta,
  extra?: {
    title?: string;
    coverUrl?: string;
    fileSize?: string;
    circleName?: string;
    skipPersist?: boolean;
  }
): WorkRecord | null {
  const existing = getWork(workId);
  if (!existing) return null;
  const tagNames =
    patch.detailedTags && patch.detailedTags.length > 0
      ? patch.detailedTags.map((t) => t.name).filter(Boolean)
      : patch.fetchedAt
        ? []
        : existing.tags;
  const existingTitle = (existing.title || '').trim();
  const isBareIdTitle =
    !existingTitle ||
    existingTitle.toUpperCase() === existing.workId.toUpperCase() ||
    /^[RVB]J\d{6,9}$/i.test(existingTitle);
  const nextTitle =
    isBareIdTitle && extra?.title && extra.title.trim() ? extra.title.trim() : existing.title;
  const nextCover =
    !existing.coverUrl && extra?.coverUrl && extra.coverUrl.trim()
      ? extra.coverUrl.trim()
      : existing.coverUrl;
  return upsertWork(
    {
      workId: existing.workId,
      title: nextTitle,
      coverUrl: nextCover,
      tags: tagNames,
      fileSize: extra?.fileSize && !existing.fileSize ? extra.fileSize : existing.fileSize,
      circleName: extra?.circleName && !existing.circleName ? extra.circleName : existing.circleName,
      detailMeta: patch
    },
    { skipPersist: extra?.skipPersist }
  );
}

export function deleteWorkRow(workId: string): void {
  requireDb().run('DELETE FROM works WHERE work_id = ?', [workId.toUpperCase()]);
  persistDb();
}

export function getLibraryCollections(): import('../shared/types').LibraryCollection[] {
  const row = queryOne<{ value: string }>('SELECT value FROM settings WHERE key = ?', ['library_collections']);
  if (!row?.value) return [];
  try {
    const parsed = JSON.parse(row.value);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export function saveLibraryCollections(
  collections: import('../shared/types').LibraryCollection[]
): import('../shared/types').LibraryCollection[] {
  requireDb().run('INSERT OR REPLACE INTO settings (key, value) VALUES (?, ?)', [
    'library_collections',
    JSON.stringify(collections)
  ]);
  persistDb();
  return collections;
}

export function getPlayPlaylists(): import('../shared/types').PlaySyncedPlaylist[] {
  const row = queryOne<{ value: string }>('SELECT value FROM settings WHERE key = ?', [
    'play_synced_playlists'
  ]);
  if (!row?.value) return [];
  try {
    const parsed = JSON.parse(row.value);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export function savePlayPlaylists(
  playlists: import('../shared/types').PlaySyncedPlaylist[]
): import('../shared/types').PlaySyncedPlaylist[] {
  requireDb().run('INSERT OR REPLACE INTO settings (key, value) VALUES (?, ?)', [
    'play_synced_playlists',
    JSON.stringify(playlists)
  ]);
  persistDb();
  return playlists;
}

export function getDownloadHistory(): import('../shared/types').DownloadHistoryItem[] {
  const row = queryOne<{ value: string }>('SELECT value FROM settings WHERE key = ?', ['download_history']);
  if (!row?.value) return [];
  try {
    const parsed = JSON.parse(row.value);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export function addDownloadHistory(
  item: Omit<import('../shared/types').DownloadHistoryItem, 'id' | 'timestamp'>
): import('../shared/types').DownloadHistoryItem[] {
  const list = getDownloadHistory();
  const entry: import('../shared/types').DownloadHistoryItem = {
    ...item,
    id: `dl_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
    timestamp: new Date().toISOString()
  };
  const next = [entry, ...list].slice(0, 120);
  requireDb().run('INSERT OR REPLACE INTO settings (key, value) VALUES (?, ?)', [
    'download_history',
    JSON.stringify(next)
  ]);
  persistDb();
  return next;
}

export function deleteDownloadHistoryItem(
  id: string
): import('../shared/types').DownloadHistoryItem[] {
  const next = getDownloadHistory().filter((item) => item.id !== id);
  requireDb().run('INSERT OR REPLACE INTO settings (key, value) VALUES (?, ?)', [
    'download_history',
    JSON.stringify(next)
  ]);
  persistDb();
  return next;
}

export function clearDownloadHistory(): import('../shared/types').DownloadHistoryItem[] {
  requireDb().run('INSERT OR REPLACE INTO settings (key, value) VALUES (?, ?)', [
    'download_history',
    '[]'
  ]);
  persistDb();
  return [];
}

export function getDiscoveredDlcs(): Record<string, import('../shared/types').UnownedDlcRecord[]> {
  const row = queryOne<{ value: string }>('SELECT value FROM settings WHERE key = ?', [
    'discovered_unowned_dlcs'
  ]);
  if (!row?.value) return {};
  try {
    const parsed = JSON.parse(row.value) as Record<
      string,
      import('../shared/types').UnownedDlcRecord[]
    >;
    if (!parsed || typeof parsed !== 'object') return {};
    const ownedIds = new Set(
      listWorks()
        .filter((w) => w.isOwned || w.status === 'installed')
        .map((w) => w.workId.toUpperCase())
    );
    const cleaned: Record<string, import('../shared/types').UnownedDlcRecord[]> = {};
    for (const [parentId, items] of Object.entries(parsed)) {
      if (!Array.isArray(items)) continue;
      const filtered = items.filter(
        (item) => item && item.workId && !ownedIds.has(item.workId.toUpperCase())
      );
      if (filtered.length > 0) {
        cleaned[parentId.toUpperCase()] = filtered;
      }
    }
    return cleaned;
  } catch {
    return {};
  }
}

export function saveDiscoveredDlcs(
  map: Record<string, import('../shared/types').UnownedDlcRecord[]>
): Record<string, import('../shared/types').UnownedDlcRecord[]> {
  requireDb().run('INSERT OR REPLACE INTO settings (key, value) VALUES (?, ?)', [
    'discovered_unowned_dlcs',
    JSON.stringify(map || {})
  ]);
  persistDb();
  return getDiscoveredDlcs();
}

interface StoredLoginRecord {
  rememberAccount: boolean;
  rememberPassword: boolean;
  loginId: string;
  passwordEnc?: string;
  passwordPlain?: string;
}

export function getSavedLoginCredentials(): SavedLoginCredentials {
  const fallback: SavedLoginCredentials = {
    rememberAccount: true,
    rememberPassword: false,
    loginId: '',
    password: ''
  };
  const row = queryOne<{ value: string }>('SELECT value FROM settings WHERE key = ?', ['saved_login_credentials']);
  if (!row?.value) return fallback;
  try {
    const parsed = JSON.parse(row.value) as StoredLoginRecord;
    const rememberAccount = Boolean(parsed.rememberAccount);
    const rememberPassword = rememberAccount && Boolean(parsed.rememberPassword);
    const loginId = rememberAccount ? String(parsed.loginId || '') : '';
    let password = '';
    if (rememberPassword) {
      if (parsed.passwordEnc && safeStorage.isEncryptionAvailable()) {
        try {
          password = safeStorage.decryptString(Buffer.from(parsed.passwordEnc, 'base64'));
        } catch {
          password = '';
        }
      } else if (parsed.passwordPlain) {
        password = String(parsed.passwordPlain);
      }
    }
    return { rememberAccount, rememberPassword, loginId, password };
  } catch {
    return fallback;
  }
}

export function saveSavedLoginCredentials(creds: SavedLoginCredentials): void {
  const rememberAccount = Boolean(creds.rememberAccount);
  const rememberPassword = rememberAccount && Boolean(creds.rememberPassword);
  const loginId = rememberAccount ? String(creds.loginId || '').trim() : '';
  const record: StoredLoginRecord = {
    rememberAccount,
    rememberPassword,
    loginId
  };
  if (rememberPassword && creds.password) {
    if (safeStorage.isEncryptionAvailable()) {
      record.passwordEnc = safeStorage.encryptString(creds.password).toString('base64');
    } else {
      record.passwordPlain = creds.password;
    }
  }
  requireDb().run('INSERT OR REPLACE INTO settings (key, value) VALUES (?, ?)', [
    'saved_login_credentials',
    JSON.stringify(record)
  ]);
  persistDb();
}
