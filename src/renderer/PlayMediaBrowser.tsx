import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AudioLines,
  Check,
  ChevronLeft,
  ChevronRight,
  Disc3,
  ExternalLink,
  FileAudio,
  FileImage,
  FileText,
  FileVideo,
  Folder,
  Maximize2,
  Mic,
  MoreHorizontal,
  Pause,
  Play,
  RotateCcw,
  RotateCw,
  Scissors,
  SkipBack,
  SkipForward,
  SlidersHorizontal,
  Sparkles,
  Subtitles,
  Trash2,
  Upload,
  Volume2,
  X
} from 'lucide-react';
import type { PlaySyncedPlaylist, PlayTreeNode, WorkRecord } from '../shared/types';
import { useGlobalAudio } from './AudioPlayerContext';
import {
  buildSectionsFromCustomMarkers,
  decodeTextBuffer,
  extractTrackNumber,
  getExtLabel,
  loadCustomScriptSections,
  matchBestScriptSectionForTrack,
  normalizeTrackMatchKey,
  splitScriptIntoSections,
  stripExt,
  type ScriptSection
} from './scriptSections';
import { ScriptSectionEditorModal } from './ScriptSectionEditorModal';

interface LyricLine {
  time: number;
  text: string;
}

type SeMode = 'se_on' | 'se_off';

interface ScriptSyncConfig {
  offsetSec: number;
  rateScale: number;
}

function getScriptSyncStorageKey(workId: string, scriptPath: string): string {
  return `dlsite_script_sync_v1:${workId}:${scriptPath}`;
}

function loadScriptSyncConfig(workId: string, scriptPath: string): ScriptSyncConfig {
  try {
    const raw = localStorage.getItem(getScriptSyncStorageKey(workId, scriptPath));
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<ScriptSyncConfig>;
      return {
        offsetSec: typeof parsed.offsetSec === 'number' && Number.isFinite(parsed.offsetSec) ? parsed.offsetSec : 0,
        rateScale:
          typeof parsed.rateScale === 'number' && Number.isFinite(parsed.rateScale)
            ? Math.max(0.5, Math.min(2.0, parsed.rateScale))
            : 1.0
      };
    }
  } catch {
    // ignore
  }
  return { offsetSec: 0, rateScale: 1.0 };
}

function saveScriptSyncConfig(workId: string, scriptPath: string, cfg: ScriptSyncConfig): void {
  try {
    localStorage.setItem(getScriptSyncStorageKey(workId, scriptPath), JSON.stringify(cfg));
  } catch {
    // ignore
  }
}

interface WorkScriptPreference {
  preferredDir?: string;
  preferredExt?: string;
  pinnedCombinedPath?: string;
  perTrackScript?: Record<string, string>;
}

function getWorkScriptPrefKey(workId: string): string {
  return `dlsite_script_pref_v1:${workId}`;
}

function loadWorkScriptPreference(workId: string): WorkScriptPreference {
  try {
    const raw = localStorage.getItem(getWorkScriptPrefKey(workId));
    if (raw) {
      const parsed = JSON.parse(raw) as WorkScriptPreference;
      if (parsed && typeof parsed === 'object') {
        return {
          preferredDir: typeof parsed.preferredDir === 'string' ? parsed.preferredDir : undefined,
          preferredExt: typeof parsed.preferredExt === 'string' ? parsed.preferredExt : undefined,
          pinnedCombinedPath:
            typeof parsed.pinnedCombinedPath === 'string' ? parsed.pinnedCombinedPath : undefined,
          perTrackScript:
            parsed.perTrackScript && typeof parsed.perTrackScript === 'object'
              ? parsed.perTrackScript
              : {}
        };
      }
    }
  } catch {
    // ignore
  }
  return { perTrackScript: {} };
}

function saveWorkScriptPreference(workId: string, pref: WorkScriptPreference): void {
  try {
    localStorage.setItem(getWorkScriptPrefKey(workId), JSON.stringify(pref));
  } catch {
    // ignore
  }
}

const IMPORTED_SCRIPT_PREFIX = '__imported__/';

interface ImportedScriptRecord {
  path: string;
  name: string;
  content: string;
  importedAt: number;
}

function getImportedScriptsStorageKey(workId: string): string {
  return `dlsite_imported_scripts_v1:${workId}`;
}

function loadImportedScripts(workId: string): ImportedScriptRecord[] {
  try {
    const raw = localStorage.getItem(getImportedScriptsStorageKey(workId));
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(
      (item): item is ImportedScriptRecord =>
        Boolean(item) &&
        typeof item.path === 'string' &&
        typeof item.name === 'string' &&
        typeof item.content === 'string'
    );
  } catch {
    return [];
  }
}

function saveImportedScripts(workId: string, list: ImportedScriptRecord[]): boolean {
  try {
    localStorage.setItem(getImportedScriptsStorageKey(workId), JSON.stringify(list));
    return true;
  } catch {
    return false;
  }
}

function getParentDirPath(filePath: string): string {
  const normalized = filePath.replace(/\\/g, '/');
  const idx = normalized.lastIndexOf('/');
  return idx >= 0 ? normalized.slice(0, idx) : '';
}

function isBrokenErrorScriptText(text: string): boolean {
  const head = text.trim().slice(0, 600);
  if (!head) return true;
  if (
    /^<\?xml[\s\S]*?<Error>[\s\S]*?<Code>(?:NoSuchKey|AccessDenied|NoSuchBucket|InvalidRequest)/i.test(
      head
    )
  ) {
    return true;
  }
  if (/^<Error>[\s\S]*?<Code>(?:NoSuchKey|AccessDenied)/i.test(head)) {
    return true;
  }
  if (/^<!doctype html|^<html[\s>]/i.test(head) && /(404|not found|access denied|error)/i.test(head)) {
    return true;
  }
  return false;
}

function formatDuration(sec?: number): string {
  if (!sec || !Number.isFinite(sec) || sec <= 0) return '';
  const total = Math.floor(sec);
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  const pad = (n: number) => String(n).padStart(2, '0');
  return h > 0 ? `${h}:${pad(m)}:${pad(s)}` : `${pad(m)}:${pad(s)}`;
}

function formatFileSize(bytes?: number): string {
  if (!bytes || !Number.isFinite(bytes) || bytes <= 0) return '';
  if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))} KB`;
  if (bytes < 1024 * 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  return `${(bytes / (1024 * 1024 * 1024)).toFixed(2)} GB`;
}

function inferSeMode(file: PlayTreeNode): SeMode {
  const target = `${file.path} ${file.name}`;
  if (
    /(?:se\s*(?:なし|無し|無|无|off|cut|カット|ぬき|抜き)|(?:无|無|なし|無し)\s*se|no[\s_-]*se|without[\s_-]*se|(?:効果音|效果音|音效|bgm|環境音|环境音|背景音)\s*(?:なし|無し|無|无|off|cut|カット|ぬき|抜き)|(?:无|無|没有|不含|去)\s*(?:効果音|效果音|音效|bgm|環境音|环境音|背景音)|声のみ|音声のみ|ボイスのみ|纯人声|純人聲|纯语音|純語音|仅人声|僅人聲|voice[\s_-]*only)/i.test
      (target)
  ) {
    return 'se_off';
  }
  return 'se_on';
}

function countLeafFiles(nodes: PlayTreeNode[]): number {
  let total = 0;
  for (const n of nodes) {
    if (n.type === 'file') total += 1;
    else if (n.children) total += countLeafFiles(n.children);
  }
  return total;
}

function collectFilesByKind(nodes: PlayTreeNode[], kind: PlayTreeNode['mediaKind']): PlayTreeNode[] {
  const out: PlayTreeNode[] = [];
  const walk = (list: PlayTreeNode[]) => {
    const sorted = [...list].sort((a, b) => a.name.localeCompare(b.name, 'ja', { numeric: true }));
    for (const n of sorted) {
      if (n.type === 'file' && n.mediaKind === kind && n.mediaUrl) {
        out.push(n);
      } else if (n.type === 'folder' && n.children) {
        walk(n.children);
      }
    }
  };
  walk(nodes);
  return out;
}

function inferAudioQualityKey(file: PlayTreeNode): string {
  const ext = getExtLabel(file.name);
  if (['MP3', 'WAV', 'FLAC', 'M4A', 'OGG', 'AAC', 'OPUS', 'WMA'].includes(ext)) {
    return ext;
  }
  const lowerPath = file.path.toLowerCase();
  if (/\bflac\b/.test(lowerPath)) return 'FLAC';
  if (/\bwav\b/.test(lowerPath)) return 'WAV';
  if (/\bmp3\b/.test(lowerPath)) return 'MP3';
  return 'AUDIO';
}

function parseTimestampToSec(h: string | undefined, m: string, s: string, ms?: string): number {
  const hh = h ? Number(h) : 0;
  const mm = Number(m) || 0;
  const ss = Number(s) || 0;
  const frac = ms ? Number(`0.${ms}`) : 0;
  return hh * 3600 + mm * 60 + ss + frac;
}

function parseScriptToLines(
  rawText: string,
  fileName: string,
  fallbackDurationSec: number
): { lines: LyricLine[]; hasExactTimestamps: boolean } {
  const ext = getExtLabel(fileName).toLowerCase();
  const normalized = rawText.replace(/\r\n/g, '\n').replace(/\r/g, '\n');

  // 1) LRC format
  if (ext === 'lrc' || /\[\d{1,2}:\d{2}(?:[.:]\d{1,3})?\]/.test(normalized)) {
    const out: LyricLine[] = [];
    for (const rawLine of normalized.split('\n')) {
      const matches = [...rawLine.matchAll(/\[(\d{1,2}):(\d{2})(?:[.:](\d{1,3}))?\]/g)];
      if (matches.length === 0) continue;
      const text = rawLine.replace(/\[(\d{1,2}):(\d{2})(?:[.:](\d{1,3}))?\]/g, '').trim();
      if (!text) continue;
      for (const m of matches) {
        out.push({
          time: parseTimestampToSec(undefined, m[1], m[2], m[3]),
          text
        });
      }
    }
    if (out.length >= 2) {
      out.sort((a, b) => a.time - b.time);
      return { lines: out, hasExactTimestamps: true };
    }
  }

  // 2) SRT / VTT format
  if (ext === 'srt' || ext === 'vtt' || /-->/.test(normalized)) {
    const out: LyricLine[] = [];
    const blocks = normalized.split(/\n{2,}/);
    for (const block of blocks) {
      const lines = block
        .split('\n')
        .map((l) => l.trim())
        .filter(Boolean);
      const timeIdx = lines.findIndex((l) => l.includes('-->'));
      if (timeIdx < 0) continue;
      const m = lines[timeIdx].match(/(?:(\d{1,2}):)?(\d{2}):(\d{2})[.,](\d{1,3})\s*-->/);
      if (!m) continue;
      const text = lines
        .slice(timeIdx + 1)
        .join(' ')
        .replace(/<[^>]+>/g, '')
        .trim();
      if (!text) continue;
      out.push({
        time: parseTimestampToSec(m[1], m[2], m[3], m[4]),
        text
      });
    }
    if (out.length >= 2) {
      out.sort((a, b) => a.time - b.time);
      return { lines: out, hasExactTimestamps: true };
    }
  }

  // 3) Plain TXT with inline leading timestamps
  const rawLines = normalized
    .split('\n')
    .map((l) => l.trim())
    .filter((l) => l.length > 0);
  const timedTxt: LyricLine[] = [];
  for (const l of rawLines) {
    const m = l.match(/^(?:(\d{1,2}):)?(\d{1,2}):(\d{2})(?:[.,](\d{1,3}))?\s+(.+)$/);
    if (m) {
      timedTxt.push({
        time: parseTimestampToSec(m[1], m[2], m[3], m[4]),
        text: m[5].trim()
      });
    }
  }
  if (timedTxt.length >= 3) {
    timedTxt.sort((a, b) => a.time - b.time);
    return { lines: timedTxt, hasExactTimestamps: true };
  }

  // 4) Plain TXT script without timestamps -> estimate proportional timestamps across track duration
  if (rawLines.length === 0) {
    return { lines: [], hasExactTimestamps: false };
  }
  const totalDur = fallbackDurationSec > 0 ? fallbackDurationSec : Math.max(60, rawLines.length * 4);
  const weights = rawLines.map((l) => Math.max(4, l.length));
  const totalWeight = weights.reduce((a, b) => a + b, 0) || 1;
  let acc = 0;
  const estLines: LyricLine[] = rawLines.map((text, idx) => {
    const time = (acc / totalWeight) * totalDur;
    acc += weights[idx];
    return { time, text };
  });
  return { lines: estLines, hasExactTimestamps: false };
}

function isIgnoredReadmeFile(file: PlayTreeNode): boolean {
  const full = `${file.path} ${file.name}`;
  if (/(台本|剧本|劇本|脚本|台词|臺詞|セリフ|シナリオ|字幕|script|lyric|lyrics|subtitle|subtitles)/i.test(full)) {
    return false;
  }
  const lower = file.name.toLowerCase();
  return /(readme|read[\s_-]*me|notice|license|credit|changelog|history|about|info|guide|manual|how[\s_-]*to|download|bonus|password|url|link|twitter|fanbox|ci-?en|patreon|fantia|dlsite|お読み|はじめにお読み|はじめに|初めにお読み|初めに|注意|クレジット|利用規約|規約|販売サイト|販売ページ|ご案内|案内|おまけ|特典|ダウンロード|パスワード|リンク|お知らせ|更新履歴|説明書|説明|必読|スタッフ|キャスト|关于|關於|下载方法|下載方法|下载说明|下載說明|说明|說明|必读|必讀|阅读前|閱讀前|使用须知|使用須知|须知|須知|免责|免責|版权|版權|声明|聲明|更新日志|更新日誌|注意事项|注意事項|密码|密碼|解压|解壓|购买|購買|赞助|贊助|宣传|宣傳|推广|推廣|制作人员|製作人員|联系|聯繫|反馈|反饋|简介|簡介|目录|目錄)/i.test(
    lower
  );
}

function isNonScriptNoticeContent(text: string): boolean {
  const normalized = text.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n').trim();
  if (!normalized) return true;
  if (/\[\d{1,2}:\d{2}(?:[.:]\d{1,3})?\]/.test(normalized) || /-->/.test(normalized)) {
    return false;
  }
  const meaningfulLines = normalized
    .split('\n')
    .map((l) => l.trim())
    .filter((l) => l.length > 0 && !/^[\s=\-*#_~─━—…・•.+:|/\\]+$/.test(l));
  if (meaningfulLines.length <= 2) return true;
  const joined = meaningfulLines.join('\n');
  const hasDialogueQuotes = /[「」『』“”]/.test(joined);
  const hasNoticeSignals =
    /(https?:\/\/|www\.|twitter\.com|x\.com|ci-?en|fanbox|fantia|dlsite\.com|bilibili\.com|b23\.tv|©|\(c\)|copyright|特典|下载方法|下載方法|ダウンロード|パスワード|password|解压密码|解壓密碼|利用規約|クレジット|禁止転載|无断转载|無断転載|販売サイト)/i.test(
      joined
    );
  if (meaningfulLines.length <= 16 && hasNoticeSignals && !hasDialogueQuotes) {
    return true;
  }
  return false;
}

function isSubtitleVideoNode(file: PlayTreeNode): boolean {
  const target = `${file.path} ${file.name}`;
  return /(字幕|汉化|漢化|中文|简中|繁中|中字|音频视频|音頻視頻|sub(?:bed|title)?|caption)/i.test(
    target
  );
}

function matchBestVideoForTrack(
  track: PlayTreeNode | null,
  videos: PlayTreeNode[],
  seMode: SeMode
): number {
  if (videos.length === 0) return -1;
  if (!track) {
    const firstSubIdx = videos.findIndex(isSubtitleVideoNode);
    return firstSubIdx >= 0 ? firstSubIdx : 0;
  }

  const trackBase = normalizeTrackMatchKey(track.name);
  const trackNum = extractTrackNumber(track.name);
  const trackIsEx = /(?:^|[\s_-])(?:ex|bonus|おまけ|特典)/i.test(track.name);

  let bestIdx = 0;
  let bestScore = -Infinity;

  for (let i = 0; i < videos.length; i++) {
    const v = videos[i];
    let score = 0;
    if (isSubtitleVideoNode(v)) score += 60;

    const vBase = normalizeTrackMatchKey(v.name);
    if (trackBase && vBase === trackBase) {
      score += 120;
    } else if (trackBase.length >= 3 && (vBase.includes(trackBase) || trackBase.includes(vBase))) {
      score += 65;
    }

    const vNum = extractTrackNumber(v.name);
    if (trackNum !== null && vNum !== null && trackNum === vNum) {
      score += 55;
    }

    const vSe = inferSeMode(v);
    score += vSe === seMode ? 35 : -20;

    const vIsEx = /(?:^|[\s_-])(?:ex|bonus|おまけ|特典)/i.test(v.name);
    if (trackIsEx === vIsEx) score += 15;
    else score -= 15;

    if (score > bestScore) {
      bestScore = score;
      bestIdx = i;
    }
  }

  return bestIdx;
}

function isLikelyScriptFile(file: PlayTreeNode): boolean {
  const ext = getExtLabel(file.name).toLowerCase();
  if (['lrc', 'srt', 'vtt'].includes(ext)) return true;
  if (ext !== 'txt') return false;
  return !isIgnoredReadmeFile(file);
}

function matchBestScriptForTrack(
  track: PlayTreeNode | null,
  scripts: PlayTreeNode[],
  pref?: WorkScriptPreference,
  brokenPaths?: Set<string>
): PlayTreeNode | null {
  if (!track || scripts.length === 0) return null;
  const candidates =
    brokenPaths && brokenPaths.size > 0
      ? scripts.filter((s) => !brokenPaths.has(s.path))
      : scripts;
  if (candidates.length === 0) return null;

  const trackBase = normalizeTrackMatchKey(track.name);
  const trackNum = extractTrackNumber(track.name);

  let best: PlayTreeNode | null = null;
  let bestScore = -1;

  for (const s of candidates) {
    const ext = getExtLabel(s.name).toLowerCase();
    const isSub = ext === 'lrc' || ext === 'srt' || ext === 'vtt';
    const sBase = normalizeTrackMatchKey(s.name);
    const sPathLower = s.path.toLowerCase();
    let score = isSub ? 40 : 10;

    if (sBase === trackBase) {
      score += 100;
    } else if (trackBase.length >= 3 && (sBase.includes(trackBase) || trackBase.includes(sBase))) {
      score += 60;
    }

    const sNum = extractTrackNumber(s.name);
    if (trackNum !== null && sNum !== null && trackNum === sNum) {
      score += 50;
    }

    if (/(台本|シナリオ|脚本|セリフ|台词|script|lyric|字幕)/i.test(sPathLower)) {
      score += 25;
    }

    // Strongly respect user's manually chosen script folder & format for this work
    if (pref?.preferredDir !== undefined && getParentDirPath(s.path) === pref.preferredDir) {
      score += 180;
    }
    if (pref?.preferredExt && ext === pref.preferredExt) {
      score += 60;
    }

    if (score > bestScore) {
      bestScore = score;
      best = s;
    }
  }

  return best;
}

const QUALITY_ORDER = ['MP3', 'WAV', 'FLAC', 'M4A', 'OGG', 'AAC', 'OPUS', 'WMA', 'AUDIO'];
const SPEED_OPTIONS = [0.75, 1.0, 1.25, 1.5, 2.0];

interface PlayMediaBrowserProps {
  work: WorkRecord;
  onSelectWork?: (workId: string) => void;
  playPlaylists?: PlaySyncedPlaylist[];
  worksById?: Map<string, WorkRecord>;
}

export function PlayMediaBrowser({
  work,
  onSelectWork,
  playPlaylists = [],
  worksById
}: PlayMediaBrowserProps) {
  const globalAudio = useGlobalAudio();
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [tree, setTree] = useState<PlayTreeNode[]>([]);
  const [totalFiles, setTotalFiles] = useState(0);
  const [folderTrail, setFolderTrail] = useState<string[]>([]);
  const [reloadToken, setReloadToken] = useState(0);
  const forceRefreshRef = useRef(false);

  // Audio Studio local selection / preview state (actual playback runs persistently in globalAudio)
  const [selectedQuality, setSelectedQuality] = useState<string>('');
  const [selectedSeMode, setSelectedSeMode] = useState<SeMode>('se_on');
  const [previewTrack, setPreviewTrack] = useState<PlayTreeNode | null>(null);
  const [leftTab, setLeftTab] = useState<'tracks' | 'queue'>('tracks');
  // '__local_queue__' represents local workQueue; otherwise PlaySyncedPlaylist.id
  const [selectedQueueSource, setSelectedQueueSource] = useState<string>('');

  const resolvedQueueSource = useMemo(() => {
    if (selectedQueueSource === '__local_queue__') return '__local_queue__';
    if (selectedQueueSource && playPlaylists.some((p) => p.id === selectedQueueSource)) {
      return selectedQueueSource;
    }
    if (
      globalAudio.activeSyncedPlaylist &&
      playPlaylists.some((p) => p.id === globalAudio.activeSyncedPlaylist?.playlistId)
    ) {
      return globalAudio.activeSyncedPlaylist.playlistId;
    }
    const firstNonEmptyPl = playPlaylists.find((p) => p.tracks.length > 0);
    if (firstNonEmptyPl) return firstNonEmptyPl.id;
    if (globalAudio.workQueue.length > 0) return '__local_queue__';
    if (playPlaylists.length > 0) return playPlaylists[0].id;
    return '__local_queue__';
  }, [selectedQueueSource, playPlaylists, globalAudio.activeSyncedPlaylist, globalAudio.workQueue.length]);

  const activePlayPlaylist = useMemo(
    () =>
      resolvedQueueSource === '__local_queue__'
        ? null
        : playPlaylists.find((p) => p.id === resolvedQueueSource) || null,
    [resolvedQueueSource, playPlaylists]
  );

  const totalQueueCount = useMemo(() => {
    const syncedTotal = playPlaylists.reduce((acc, p) => acc + p.tracks.length, 0);
    return syncedTotal + globalAudio.workQueue.length;
  }, [playPlaylists, globalAudio.workQueue.length]);

  const isThisWorkPlaying = globalAudio.playingWork?.workId === work.workId;
  const activeAudio =
    isThisWorkPlaying && globalAudio.activeTrack ? globalAudio.activeTrack : previewTrack;
  const isPlaying = isThisWorkPlaying ? globalAudio.isPlaying : false;
  const audioTime = isThisWorkPlaying ? globalAudio.audioTime : 0;
  const audioDuration = isThisWorkPlaying
    ? globalAudio.audioDuration || activeAudio?.durationSec || 0
    : activeAudio?.durationSec || 0;
  const audioSpeed = globalAudio.audioSpeed;
  const audioVolume = globalAudio.audioVolume;

  // Synced Script / Lyric & Fine-tuning state
  const [rightViewMode, setRightViewMode] = useState<'auto' | 'cover' | 'script'>('auto');
  const [manualScriptPath, setManualScriptPath] = useState<string>('');
  const [workScriptPref, setWorkScriptPref] = useState<WorkScriptPreference>(() =>
    loadWorkScriptPreference(work.workId)
  );
  const [importedScripts, setImportedScripts] = useState<ImportedScriptRecord[]>(() =>
    loadImportedScripts(work.workId)
  );
  const scriptImportInputRef = useRef<HTMLInputElement | null>(null);
  const [brokenScriptPaths, setBrokenScriptPaths] = useState<string[]>([]);
  const [manualSectionId, setManualSectionId] = useState<string>('');
  const [scriptRawText, setScriptRawText] = useState<string>('');
  const [scriptLoading, setScriptLoading] = useState(false);
  const [tweakOpen, setTweakOpen] = useState(false);
  const [scriptMoreOpen, setScriptMoreOpen] = useState(false);
  const scriptMoreRef = useRef<HTMLDivElement | null>(null);
  const [syncOffsetSec, setSyncOffsetSec] = useState(0);
  const [syncRateScale, setSyncRateScale] = useState(1.0);
  const [syncSavedFlash, setSyncSavedFlash] = useState(false);

  const lyricScrollRef = useRef<HTMLDivElement | null>(null);
  const lyricLineRefs = useRef<(HTMLButtonElement | null)[]>([]);
  const dragStateRef = useRef<{
    pointerId: number;
    startY: number;
    startScrollTop: number;
    moved: boolean;
    pendingY: number;
  } | null>(null);
  const dragRafRef = useRef<number | null>(null);
  const wheelTimerRef = useRef<number | null>(null);
  const [isScrubbingLyrics, setIsScrubbingLyrics] = useState(false);
  const [scrubFocusIdx, setScrubFocusIdx] = useState<number>(-1);

  // Inline Text viewer state (PDF opens in dedicated MediaViewerWindow)
  const [activeTextFile, setActiveTextFile] = useState<PlayTreeNode | null>(null);
  const [textContent, setTextContent] = useState('');
  const [textLoading, setTextLoading] = useState(false);
  const [textFontSize, setTextFontSize] = useState(15);

  // Custom Script Section Editor & Right-click Context Menu
  const [sectionConfigVersion, setSectionConfigVersion] = useState(0);
  const [sectionEditorFile, setSectionEditorFile] = useState<PlayTreeNode | null>(null);
  const [fileContextMenu, setFileContextMenu] = useState<{
    x: number;
    y: number;
    file: PlayTreeNode;
  } | null>(null);

  useEffect(() => {
    if (!scriptMoreOpen) return;
    const onDown = (e: MouseEvent) => {
      if (scriptMoreRef.current && !scriptMoreRef.current.contains(e.target as Node)) {
        setScriptMoreOpen(false);
      }
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setScriptMoreOpen(false);
    };
    window.addEventListener('mousedown', onDown);
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('mousedown', onDown);
      window.removeEventListener('keydown', onKey);
    };
  }, [scriptMoreOpen]);

  useEffect(() => {
    if (!fileContextMenu) return;
    const dismiss = () => setFileContextMenu(null);
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setFileContextMenu(null);
    };
    window.addEventListener('click', dismiss);
    window.addEventListener('scroll', dismiss, true);
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('click', dismiss);
      window.removeEventListener('scroll', dismiss, true);
      window.removeEventListener('keydown', onKey);
    };
  }, [fileContextMenu]);

  useEffect(() => {
    return () => {
      if (dragRafRef.current !== null) {
        window.cancelAnimationFrame(dragRafRef.current);
        dragRafRef.current = null;
      }
      if (wheelTimerRef.current !== null) {
        window.clearTimeout(wheelTimerRef.current);
        wheelTimerRef.current = null;
      }
    };
  }, []);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setError('');
    setTree([]);
    setTotalFiles(0);
    setFolderTrail([]);
    setSelectedQuality('');
    setSelectedSeMode('se_on');
    setPreviewTrack(null);
    setLeftTab('tracks');
    setRightViewMode('auto');
    setManualScriptPath('');
    setWorkScriptPref(loadWorkScriptPreference(work.workId));
    setImportedScripts(loadImportedScripts(work.workId));
    setBrokenScriptPaths([]);
    setManualSectionId('');
    setScriptRawText('');
    setTweakOpen(false);
    setScriptMoreOpen(false);
    setActiveTextFile(null);
    setTextContent('');

    const shouldForceRefresh = forceRefreshRef.current;
    forceRefreshRef.current = false;
    window.dlsiteApi
      .fetchPlayWorkContent(work.workId, shouldForceRefresh)
      .then((res) => {
        if (cancelled) return;
        if (!res.ok) {
          setError(res.message || '无法加载在线内容目录');
          setTree([]);
          setTotalFiles(0);
        } else {
          setTree(res.tree);
          setTotalFiles(res.totalFiles);
          if (res.tree.length === 1 && res.tree[0].type === 'folder') {
            setFolderTrail([res.tree[0].name]);
          }
        }
      })
      .catch((err) => {
        if (cancelled) return;
        setError(err instanceof Error ? err.message : '加载目录失败');
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [work.workId, reloadToken]);

  // Group all audio tracks by quality (MP3 / WAV / FLAC) and SE variant (se_on / se_off)
  const audioGroups = useMemo(() => {
    const allAudios = collectFilesByKind(tree, 'audio');
    const byQuality = new Map<string, PlayTreeNode[]>();
    let hasSeOn = false;
    let hasSeOff = false;
    for (const f of allAudios) {
      if (inferSeMode(f) === 'se_off') hasSeOff = true;
      else hasSeOn = true;
      const q = inferAudioQualityKey(f);
      const list = byQuality.get(q) || [];
      list.push(f);
      byQuality.set(q, list);
    }
    const keys = [...byQuality.keys()].sort((a, b) => {
      const ia = QUALITY_ORDER.indexOf(a);
      const ib = QUALITY_ORDER.indexOf(b);
      return (ia === -1 ? 99 : ia) - (ib === -1 ? 99 : ib);
    });
    return { keys, byQuality, workHasBothSe: hasSeOn && hasSeOff };
  }, [tree]);

  const qualityTracks = useMemo(() => {
    if (!selectedQuality) return [];
    return audioGroups.byQuality.get(selectedQuality) || [];
  }, [audioGroups, selectedQuality]);

  const seSplit = useMemo(() => {
    const seOn: PlayTreeNode[] = [];
    const seOff: PlayTreeNode[] = [];
    for (const t of qualityTracks) {
      if (inferSeMode(t) === 'se_off') seOff.push(t);
      else seOn.push(t);
    }
    return {
      hasBoth: seOn.length > 0 && seOff.length > 0,
      seOn,
      seOff
    };
  }, [qualityTracks]);

  const activePlaylist = useMemo(() => {
    if (!seSplit.hasBoth) return qualityTracks;
    return selectedSeMode === 'se_off' ? seSplit.seOff : seSplit.seOn;
  }, [qualityTracks, seSplit, selectedSeMode]);

  const allVideos = useMemo(() => collectFilesByKind(tree, 'video'), [tree]);
  const playableVideos = useMemo(
    () => allVideos.filter((v) => Boolean(v.mediaUrl)),
    [allVideos]
  );
  const hasSubtitleVideos = useMemo(
    () => playableVideos.some(isSubtitleVideoNode),
    [playableVideos]
  );
  const allImages = useMemo(() => collectFilesByKind(tree, 'image'), [tree]);
  const allPdfs = useMemo(() => collectFilesByKind(tree, 'pdf'), [tree]);
  const allTextFiles = useMemo(() => collectFilesByKind(tree, 'text'), [tree]);
  const importedScriptMap = useMemo(() => {
    const map = new Map<string, ImportedScriptRecord>();
    for (const rec of importedScripts) {
      map.set(rec.path, rec);
    }
    return map;
  }, [importedScripts]);

  const scriptFiles = useMemo(() => {
    const importedNodes: PlayTreeNode[] = importedScripts
      .slice()
      .sort((a, b) => a.name.localeCompare(b.name, 'ja', { numeric: true }))
      .map((rec) => ({
        name: rec.name,
        path: rec.path,
        type: 'file',
        mediaKind: 'text'
      }));
    const remoteScripts = collectFilesByKind(tree, 'text').filter(isLikelyScriptFile);
    return [...importedNodes, ...remoteScripts];
  }, [tree, importedScripts]);

  // Initialize default audio quality & preview track once tree loads
  useEffect(() => {
    if (audioGroups.keys.length === 0) return;
    if (!selectedQuality || !audioGroups.byQuality.has(selectedQuality)) {
      if (isThisWorkPlaying && globalAudio.activeTrack) {
        const playingQ = inferAudioQualityKey(globalAudio.activeTrack);
        const targetQ = audioGroups.byQuality.has(playingQ) ? playingQ : audioGroups.keys[0];
        setSelectedQuality(targetQ);
        setSelectedSeMode(inferSeMode(globalAudio.activeTrack));
        setPreviewTrack(globalAudio.activeTrack);
        return;
      }
      const defaultQ = audioGroups.keys[0];
      setSelectedQuality(defaultQ);
      const list = audioGroups.byQuality.get(defaultQ) || [];
      const seOnList = list.filter((t) => inferSeMode(t) === 'se_on');
      const initialList = seOnList.length > 0 ? seOnList : list;
      if (initialList.length > 0 && !previewTrack) {
        setPreviewTrack(initialList[0]);
        setSelectedSeMode(inferSeMode(initialList[0]));
      }
    }
  }, [audioGroups, selectedQuality, previewTrack, isThisWorkPlaying, globalAudio.activeTrack]);

  // Keep global playlist updated when quality/SE changes on the playing work
  const updatePlaylistForPlayingWork = globalAudio.updatePlaylistForPlayingWork;
  const updateLyricsForPlayingWork = globalAudio.updateLyricsForPlayingWork;
  useEffect(() => {
    if (isThisWorkPlaying && activePlaylist.length > 0) {
      updatePlaylistForPlayingWork(work.workId, activePlaylist);
    }
  }, [isThisWorkPlaying, work.workId, activePlaylist, updatePlaylistForPlayingWork]);

  const brokenScriptSet = useMemo(() => new Set(brokenScriptPaths), [brokenScriptPaths]);

  const handleSelectManualScript = (targetPath: string) => {
    setManualScriptPath(targetPath);
    const chosen =
      scriptFiles.find((f) => f.path === targetPath) ||
      allTextFiles.find((f) => f.path === targetPath);
    if (!chosen) return;

    const dir = getParentDirPath(chosen.path);
    const ext = getExtLabel(chosen.name).toLowerCase();
    const sameDirCount = scriptFiles.filter(
      (f) => getParentDirPath(f.path) === dir && !brokenScriptSet.has(f.path)
    ).length;
    const savedCustom = loadCustomScriptSections(work.workId, chosen.path);
    const isCombinedCandidate =
      Boolean(savedCustom?.enabled && savedCustom.markers.length > 0) ||
      (activePlaylist.length >= 2 && sameDirCount === 1) ||
      (activePlaylist.length >= 2 && extractTrackNumber(chosen.name) === null && sameDirCount <= 1);

    setWorkScriptPref((prev) => {
      const nextPerTrack = { ...(prev.perTrackScript || {}) };
      if (activeAudio) {
        const trackKey = normalizeTrackMatchKey(activeAudio.name);
        if (trackKey) {
          nextPerTrack[trackKey] = chosen.path;
        }
      }
      const next: WorkScriptPreference = {
        preferredDir: dir,
        preferredExt: ext,
        pinnedCombinedPath: isCombinedCandidate ? chosen.path : undefined,
        perTrackScript: nextPerTrack
      };
      saveWorkScriptPreference(work.workId, next);
      return next;
    });
  };

  // Determine the active script file for the current track
  const activeScriptFile = useMemo(() => {
    if (manualScriptPath && !brokenScriptSet.has(manualScriptPath)) {
      const found =
        scriptFiles.find((f) => f.path === manualScriptPath) ||
        allTextFiles.find((f) => f.path === manualScriptPath);
      if (found) return found;
    }
    if (scriptFiles.length === 0) return null;
    if (activeAudio) {
      const trackKey = normalizeTrackMatchKey(activeAudio.name);
      const explicitPath = trackKey ? workScriptPref.perTrackScript?.[trackKey] : undefined;
      if (explicitPath && !brokenScriptSet.has(explicitPath)) {
        const found =
          scriptFiles.find((f) => f.path === explicitPath) ||
          allTextFiles.find((f) => f.path === explicitPath);
        if (found) return found;
      }
    }
    if (workScriptPref.pinnedCombinedPath && !brokenScriptSet.has(workScriptPref.pinnedCombinedPath)) {
      const found =
        scriptFiles.find((f) => f.path === workScriptPref.pinnedCombinedPath) ||
        allTextFiles.find((f) => f.path === workScriptPref.pinnedCombinedPath);
      if (found) return found;
    }
    return matchBestScriptForTrack(activeAudio, scriptFiles, workScriptPref, brokenScriptSet);
  }, [scriptFiles, allTextFiles, manualScriptPath, activeAudio, workScriptPref, brokenScriptSet]);

  // Load saved script fine-tuning config when active script changes
  useEffect(() => {
    if (!activeScriptFile) {
      setSyncOffsetSec(0);
      setSyncRateScale(1.0);
      return;
    }
    const cfg = loadScriptSyncConfig(work.workId, activeScriptFile.path);
    setSyncOffsetSec(cfg.offsetSec);
    setSyncRateScale(cfg.rateScale);
  }, [work.workId, activeScriptFile?.path]);

  const handleImportScriptFiles = async (fileList: FileList | null) => {
    if (!fileList || fileList.length === 0) return;
    const added: ImportedScriptRecord[] = [];
    for (const file of Array.from(fileList)) {
      const ext = getExtLabel(file.name).toLowerCase();
      if (!['txt', 'lrc', 'srt', 'vtt'].includes(ext)) continue;
      try {
        const buf = await file.arrayBuffer();
        const content = decodeTextBuffer(buf);
        if (!content.trim()) continue;
        added.push({
          path: `${IMPORTED_SCRIPT_PREFIX}${file.name}`,
          name: file.name,
          content,
          importedAt: Date.now()
        });
      } catch {
        // skip unreadable file
      }
    }
    if (added.length === 0) return;

    const mergedMap = new Map<string, ImportedScriptRecord>();
    for (const old of importedScripts) {
      mergedMap.set(old.path, old);
    }
    for (const rec of added) {
      mergedMap.set(rec.path, rec);
    }
    const nextList = Array.from(mergedMap.values());
    saveImportedScripts(work.workId, nextList);
    setImportedScripts(nextList);

    const addedNodes: PlayTreeNode[] = added.map((rec) => ({
      name: rec.name,
      path: rec.path,
      type: 'file',
      mediaKind: 'text'
    }));
    const matched = matchBestScriptForTrack(activeAudio, addedNodes) || addedNodes[0];
    const firstExt = getExtLabel(matched.name).toLowerCase();
    const isSingleCombined =
      nextList.length === 1 &&
      activePlaylist.length >= 2 &&
      firstExt === 'txt' &&
      extractTrackNumber(matched.name) === null;

    setManualScriptPath(matched.path);
    setRightViewMode('script');
    setWorkScriptPref((prev) => {
      const nextPerTrack = { ...(prev.perTrackScript || {}) };
      if (activeAudio && !isSingleCombined) {
        const tk = normalizeTrackMatchKey(activeAudio.name);
        if (tk) nextPerTrack[tk] = matched.path;
      }
      const nextPref: WorkScriptPreference = {
        preferredDir: '__imported__',
        preferredExt: firstExt,
        pinnedCombinedPath: isSingleCombined ? matched.path : undefined,
        perTrackScript: nextPerTrack
      };
      saveWorkScriptPreference(work.workId, nextPref);
      return nextPref;
    });
  };

  const handleRemoveImportedScript = (targetPath: string) => {
    const nextList = importedScripts.filter((rec) => rec.path !== targetPath);
    saveImportedScripts(work.workId, nextList);
    setImportedScripts(nextList);
    if (manualScriptPath === targetPath) {
      setManualScriptPath('');
    }
    setWorkScriptPref((prev) => {
      const nextPerTrack = { ...(prev.perTrackScript || {}) };
      for (const [k, v] of Object.entries(nextPerTrack)) {
        if (v === targetPath) delete nextPerTrack[k];
      }
      const nextPref: WorkScriptPreference = {
        ...prev,
        pinnedCombinedPath: prev.pinnedCombinedPath === targetPath ? undefined : prev.pinnedCombinedPath,
        perTrackScript: nextPerTrack
      };
      saveWorkScriptPreference(work.workId, nextPref);
      return nextPref;
    });
  };

  // Fetch active script file content when it changes (auto-skip 404 / S3 NoSuchKey XML files)
  useEffect(() => {
    if (!activeScriptFile) {
      setScriptRawText('');
      setScriptLoading(false);
      return;
    }
    const localRec = importedScriptMap.get(activeScriptFile.path);
    if (localRec) {
      setScriptRawText(localRec.content);
      setScriptLoading(false);
      return;
    }
    if (!activeScriptFile.mediaUrl) {
      setScriptRawText('');
      setScriptLoading(false);
      return;
    }
    const targetPath = activeScriptFile.path;
    const isAutoTxtCandidate =
      getExtLabel(activeScriptFile.name).toLowerCase() === 'txt' &&
      manualScriptPath !== targetPath &&
      !targetPath.startsWith(IMPORTED_SCRIPT_PREFIX);
    let cancelled = false;
    setScriptLoading(true);
    fetch(activeScriptFile.mediaUrl)
      .then(async (res) => {
        if (!res.ok) {
          throw new Error(`HTTP ${res.status}`);
        }
        const buf = await res.arrayBuffer();
        const decoded = decodeTextBuffer(buf);
        if (isBrokenErrorScriptText(decoded)) {
          throw new Error('Invalid/404 script payload');
        }
        if (isAutoTxtCandidate && isNonScriptNoticeContent(decoded)) {
          throw new Error('Non-script notice/readme text');
        }
        if (!cancelled) setScriptRawText(decoded);
      })
      .catch(() => {
        if (!cancelled) {
          setScriptRawText('');
          setBrokenScriptPaths((prev) => (prev.includes(targetPath) ? prev : [...prev, targetPath]));
        }
      })
      .finally(() => {
        if (!cancelled) setScriptLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [activeScriptFile?.mediaUrl, activeScriptFile?.path, importedScriptMap]);

  // Reset manual section override when script file changes
  useEffect(() => {
    setManualSectionId('');
  }, [work.workId, activeScriptFile?.path]);

  // Reset manual chapter selection (except explicit full-text mode) when active track changes
  useEffect(() => {
    setManualSectionId((prev) => (prev === '__full__' ? prev : ''));
  }, [activeAudio?.path]);

  const customSectionConfig = useMemo(() => {
    if (!activeScriptFile) return null;
    return loadCustomScriptSections(work.workId, activeScriptFile.path);
  }, [work.workId, activeScriptFile?.path, sectionConfigVersion]);

  const hasCustomSections = Boolean(
    customSectionConfig && customSectionConfig.enabled && customSectionConfig.markers.length > 0
  );

  const scriptSections = useMemo(() => {
    if (!activeScriptFile || !scriptRawText) return [] as ScriptSection[];
    if (customSectionConfig && customSectionConfig.enabled && customSectionConfig.markers.length > 0) {
      return buildSectionsFromCustomMarkers(scriptRawText, customSectionConfig.markers);
    }
    return splitScriptIntoSections(scriptRawText, activeScriptFile.name, activePlaylist);
  }, [activeScriptFile, scriptRawText, activePlaylist, customSectionConfig]);

  const activeScriptSection = useMemo(() => {
    const minSections = hasCustomSections ? 1 : 2;
    if (scriptSections.length < minSections || manualSectionId === '__full__') return null;
    if (manualSectionId) {
      const found = scriptSections.find((s) => s.id === manualSectionId);
      if (found) return found;
    }
    return matchBestScriptSectionForTrack(activeAudio, activePlaylist, scriptSections);
  }, [scriptSections, hasCustomSections, manualSectionId, activeAudio, activePlaylist]);

  const parsedScript = useMemo(() => {
    if (!activeScriptFile || !scriptRawText) {
      return { lines: [] as LyricLine[], hasExactTimestamps: false };
    }
    const textToParse = activeScriptSection ? activeScriptSection.content : scriptRawText;
    return parseScriptToLines(
      textToParse,
      activeScriptFile.name,
      audioDuration || activeAudio?.durationSec || 0
    );
  }, [activeScriptFile, scriptRawText, activeScriptSection, audioDuration, activeAudio?.durationSec]);

  // Apply user fine-tuning (offsetSec + rateScale) to lyric timestamps
  const lyricLines = useMemo<LyricLine[]>(() => {
    return parsedScript.lines.map((l) => ({
      text: l.text,
      time: Math.max(0, l.time * syncRateScale + syncOffsetSec)
    }));
  }, [parsedScript.lines, syncOffsetSec, syncRateScale]);

  const showScriptPanel =
    lyricLines.length > 0 && (rightViewMode === 'script' || rightViewMode === 'auto');

  // Compute active lyric line index from current audioTime
  const activeLyricIdx = useMemo(() => {
    if (lyricLines.length === 0) return -1;
    let idx = 0;
    for (let i = 0; i < lyricLines.length; i++) {
      if (lyricLines[i].time <= audioTime + 0.15) {
        idx = i;
      } else {
        break;
      }
    }
    return idx;
  }, [lyricLines, audioTime]);

  // Sync parsed lyrics to global audio engine so external KTV subtitle keeps sweeping across tabs/works
  useEffect(() => {
    if (!isThisWorkPlaying) return;
    updateLyricsForPlayingWork(work.workId, lyricLines);
  }, [isThisWorkPlaying, work.workId, lyricLines, updateLyricsForPlayingWork]);

  // Auto-scroll active lyric line into center when playback advances
  useEffect(() => {
    if (!showScriptPanel || isScrubbingLyrics || activeLyricIdx < 0) return;
    const container = lyricScrollRef.current;
    const el = lyricLineRefs.current[activeLyricIdx];
    if (!container || !el) return;
    const targetTop = el.offsetTop - container.clientHeight / 2 + el.clientHeight / 2;
    container.scrollTo({ top: Math.max(0, targetTop), behavior: 'smooth' });
  }, [activeLyricIdx, showScriptPanel, isScrubbingLyrics]);

  // O(log N) binary search over monotonically ordered lyric lines to avoid layout thrashing on large scripts
  const findCenterLyricIndex = (): number => {
    const container = lyricScrollRef.current;
    const len = lyricLines.length;
    if (!container || len === 0) return -1;
    const centerY = container.scrollTop + container.clientHeight / 2;
    let lo = 0;
    let hi = len - 1;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      const el = lyricLineRefs.current[mid];
      if (!el) break;
      const lineCenter = el.offsetTop + el.clientHeight / 2;
      if (lineCenter < centerY) {
        lo = mid + 1;
      } else {
        hi = mid;
      }
    }
    let bestIdx = lo;
    let bestDist = Infinity;
    for (let i = Math.max(0, lo - 1); i <= Math.min(len - 1, lo + 1); i++) {
      const el = lyricLineRefs.current[i];
      if (!el) continue;
      const dist = Math.abs(el.offsetTop + el.clientHeight / 2 - centerY);
      if (dist < bestDist) {
        bestDist = dist;
        bestIdx = i;
      }
    }
    return bestIdx;
  };

  const seekAudioTo = (targetSec: number) => {
    if (isThisWorkPlaying) {
      globalAudio.seekTo(targetSec);
    } else if (activeAudio) {
      globalAudio.playWorkTrack(work, activeAudio, activePlaylist, targetSec, true);
    }
  };

  // Resolve current folder's children based on folderTrail
  const currentNodes = useMemo(() => {
    let nodes = tree;
    for (const seg of folderTrail) {
      const next = nodes.find((n) => n.type === 'folder' && n.name === seg);
      if (next && next.children) {
        nodes = next.children;
      } else {
        break;
      }
    }
    const folders = nodes
      .filter((n) => n.type === 'folder')
      .sort((a, b) => a.name.localeCompare(b.name, 'ja', { numeric: true }));
    const files = nodes
      .filter((n) => n.type === 'file')
      .sort((a, b) => a.name.localeCompare(b.name, 'ja', { numeric: true }));
    return { folders, files };
  }, [tree, folderTrail]);

  const playAudioTrack = (
    track: PlayTreeNode,
    startSec = 0,
    autoPlay = true,
    overridePlaylist?: PlayTreeNode[]
  ) => {
    const q = inferAudioQualityKey(track);
    if (q !== selectedQuality && audioGroups.byQuality.has(q)) {
      setSelectedQuality(q);
    }
    setSelectedSeMode(inferSeMode(track));
    setManualScriptPath('');
    setManualSectionId((prev) => (prev === '__full__' ? prev : ''));
    setPreviewTrack(track);
    globalAudio.playWorkTrack(work, track, overridePlaylist || activePlaylist, startSec, autoPlay);
  };

  const matchTrackInList = (targetList: PlayTreeNode[]): PlayTreeNode => {
    if (activeAudio) {
      const curKey = normalizeTrackMatchKey(activeAudio.name);
      const exact = targetList.find((f) => normalizeTrackMatchKey(f.name) === curKey);
      if (exact) return exact;
      const curNum = extractTrackNumber(activeAudio.name);
      if (curNum !== null) {
        const byNum = targetList.find((f) => extractTrackNumber(f.name) === curNum);
        if (byNum) return byNum;
      }
      const curIdx = activePlaylist.findIndex((f) => f.path === activeAudio.path);
      if (curIdx >= 0 && curIdx < targetList.length) {
        return targetList[curIdx];
      }
    }
    return targetList[0];
  };

  const handleSwitchQuality = (targetQuality: string) => {
    if (targetQuality === selectedQuality) return;
    const allInTarget = audioGroups.byQuality.get(targetQuality) || [];
    if (allInTarget.length === 0) return;

    const sameSeList = allInTarget.filter((t) => inferSeMode(t) === selectedSeMode);
    const targetList = sameSeList.length > 0 ? sameSeList : allInTarget;
    const nextTrack = matchTrackInList(targetList);

    setSelectedQuality(targetQuality);
    setSelectedSeMode(inferSeMode(nextTrack));
    setPreviewTrack(nextTrack);
    if (isThisWorkPlaying) {
      playAudioTrack(nextTrack, globalAudio.audioTime, globalAudio.isPlaying, targetList);
    }
  };

  const handleSwitchSeMode = (targetSe: SeMode) => {
    if (targetSe === selectedSeMode || !audioGroups.workHasBothSe) return;

    // 1) Prefer tracks in the currently selected quality
    let targetQuality = selectedQuality;
    let targetList = targetSe === 'se_off' ? seSplit.seOff : seSplit.seOn;

    // 2) If current quality only has one SE variant, pick the best quality that has targetSe
    if (targetList.length === 0) {
      const preferredOrder = ['WAV', 'FLAC', 'MP3', ...audioGroups.keys];
      for (const q of preferredOrder) {
        const list = audioGroups.byQuality.get(q) || [];
        const matched = list.filter((t) => inferSeMode(t) === targetSe);
        if (matched.length > 0) {
          targetQuality = q;
          targetList = matched;
          break;
        }
      }
    }
    if (targetList.length === 0) return;

    const nextTrack = matchTrackInList(targetList);
    if (targetQuality !== selectedQuality) {
      setSelectedQuality(targetQuality);
    }
    setSelectedSeMode(targetSe);
    setPreviewTrack(nextTrack);
    if (isThisWorkPlaying) {
      playAudioTrack(nextTrack, globalAudio.audioTime, globalAudio.isPlaying, targetList);
    }
  };

  const handleSaveTweak = () => {
    if (!activeScriptFile) return;
    saveScriptSyncConfig(work.workId, activeScriptFile.path, {
      offsetSec: Number(syncOffsetSec.toFixed(2)),
      rateScale: Number(syncRateScale.toFixed(3))
    });
    setSyncSavedFlash(true);
    window.setTimeout(() => setSyncSavedFlash(false), 1800);
  };

  const handleAlignToCenterLine = () => {
    const idx = isScrubbingLyrics && scrubFocusIdx >= 0 ? scrubFocusIdx : findCenterLyricIndex();
    if (idx < 0 || idx >= parsedScript.lines.length) return;
    const rawTime = parsedScript.lines[idx].time;
    const neededOffset = Number((audioTime - rawTime * syncRateScale).toFixed(1));
    setSyncOffsetSec(neededOffset);
    setIsScrubbingLyrics(false);
    setScrubFocusIdx(-1);
  };

  const handleOpenDesktopSubtitle = () => {
    if (globalAudio.isSubtitleOpen) {
      globalAudio.toggleDesktopSubtitle();
      return;
    }
    if (!isThisWorkPlaying && activeAudio) {
      globalAudio.playWorkTrack(work, activeAudio, activePlaylist, 0, true);
    }
    globalAudio.openDesktopSubtitle();
  };

  const openMediaWindow = (
    kind: 'video' | 'image' | 'pdf',
    items: PlayTreeNode[],
    initialIndex: number,
    initialTimeSec?: number
  ) => {
    if (items.length === 0) return;
    if (kind === 'video') {
      globalAudio.pauseAudio();
    }
    void window.dlsiteApi.openMediaWindow({
      kind,
      workId: work.workId,
      workTitle: work.title,
      coverUrl: work.coverUrl,
      items,
      initialIndex: Math.max(0, Math.min(items.length - 1, initialIndex)),
      ...(typeof initialTimeSec === 'number' && initialTimeSec >= 1 ? { initialTimeSec } : {})
    });
  };

  const handleOpenSyncedVideo = () => {
    if (playableVideos.length === 0) return;
    const matchedIdx = matchBestVideoForTrack(activeAudio, playableVideos, selectedSeMode);
    const startSec = isThisWorkPlaying && audioTime >= 1 ? audioTime : 0;
    openMediaWindow('video', playableVideos, matchedIdx >= 0 ? matchedIdx : 0, startSec);
  };

  const handleOpenFile = (file: PlayTreeNode) => {
    if (!file.mediaUrl) {
      void window.dlsiteApi.openPlayViewer(work.workId, work.title);
      return;
    }

    if (file.mediaKind === 'audio') {
      playAudioTrack(file, 0, true);
      return;
    }

    if (file.mediaKind === 'video') {
      const playableAll = allVideos.filter((f) => Boolean(f.mediaUrl));
      const folderVideos = currentNodes.files.filter((f) => f.mediaKind === 'video' && f.mediaUrl);
      const list = playableAll.length > 0 ? playableAll : folderVideos;
      const idx = list.findIndex((f) => f.path === file.path);
      openMediaWindow('video', list, idx >= 0 ? idx : 0);
      return;
    }

    if (file.mediaKind === 'image') {
      const folderImages = currentNodes.files.filter((f) => f.mediaKind === 'image' && f.mediaUrl);
      const list = folderImages.length > 0 ? folderImages : allImages;
      const idx = list.findIndex((f) => f.path === file.path);
      openMediaWindow('image', list, idx >= 0 ? idx : 0);
      return;
    }

    if (file.mediaKind === 'pdf') {
      const folderPdfs = currentNodes.files.filter((f) => f.mediaKind === 'pdf' && f.mediaUrl);
      const list = folderPdfs.length > 0 ? folderPdfs : allPdfs;
      const idx = list.findIndex((f) => f.path === file.path);
      openMediaWindow('pdf', list, idx >= 0 ? idx : 0);
      return;
    }

    if (file.mediaKind === 'text') {
      setActiveTextFile(file);
      setTextLoading(true);
      setTextContent('');
      fetch(file.mediaUrl)
        .then((res) => res.arrayBuffer())
        .then((buf) => setTextContent(decodeTextBuffer(buf)))
        .catch(() => setTextContent('读取文本内容失败'))
        .finally(() => setTextLoading(false));
      return;
    }

    // Fallback for special formats (e.g. HTML5/DRM voiced comics)
    void window.dlsiteApi.openPlayViewer(work.workId, work.title);
  };

  const playAdjacentAudio = (delta: number) => {
    if (isThisWorkPlaying) {
      globalAudio.playAdjacentTrack(delta);
      return;
    }
    if (!activeAudio || activePlaylist.length === 0) return;
    const idx = activePlaylist.findIndex((f) => f.path === activeAudio.path);
    if (idx < 0) return;
    const nextIdx = idx + delta;
    if (nextIdx >= 0 && nextIdx < activePlaylist.length) {
      playAudioTrack(activePlaylist[nextIdx], 0, true);
    }
  };

  const togglePlayPause = () => {
    if (isThisWorkPlaying) {
      globalAudio.togglePlayPause();
    } else if (activeAudio) {
      playAudioTrack(activeAudio, 0, true);
    }
  };

  const seekAudioBy = (deltaSec: number) => {
    if (isThisWorkPlaying) {
      globalAudio.seekBy(deltaSec);
    } else {
      seekAudioTo(Math.max(0, deltaSec));
    }
  };

  const activeTrackIdx = activeAudio
    ? activePlaylist.findIndex((f) => f.path === activeAudio.path)
    : -1;
  const scrubTargetLine =
    scrubFocusIdx >= 0 && scrubFocusIdx < lyricLines.length ? lyricLines[scrubFocusIdx] : null;

  return (
    <div className="pm-root">
      {/* Square Split-Panel Audio Studio */}
      {!loading && !error && audioGroups.keys.length > 0 && activeAudio && (
        <div className="pm-audio-studio">
          {/* Left: Fixed-height Scrollable Track Selector + Separate Work Play Queue */}
          <div className="pm-studio-playlist">
            <div className="pm-studio-playlist-head">
              <div className="pm-left-tabs">
                <button
                  type="button"
                  className={`pm-left-tab ${leftTab === 'tracks' ? 'active' : ''}`}
                  onClick={() => setLeftTab('tracks')}
                >
                  选集 ({activePlaylist.length})
                </button>
                <button
                  type="button"
                  className={`pm-left-tab ${leftTab === 'queue' ? 'active' : ''}`}
                  onClick={() => setLeftTab('queue')}
                >
                  播单 ({totalQueueCount})
                </button>
              </div>
              {leftTab === 'tracks' ? (
                <span
                  className="pm-studio-playlist-count"
                  title={`${selectedQuality}${audioGroups.workHasBothSe ? (selectedSeMode === 'se_off' ? ' · 无音效' : ' · 有音效') : ''}`}
                >
                  {selectedQuality}
                  {audioGroups.workHasBothSe ? (selectedSeMode === 'se_off' ? ' · 无音效' : ' · 有音效') : ''}
                </span>
              ) : activePlayPlaylist ? (
                activePlayPlaylist.tracks.length > 0 ? (
                  <button
                    type="button"
                    className="pm-queue-clear-btn"
                    onClick={() => void globalAudio.playSyncedPlaylistTrack(activePlayPlaylist, 0, worksById)}
                  >
                    连播
                  </button>
                ) : null
              ) : globalAudio.workQueue.length > 0 ? (
                <button
                  type="button"
                  className="pm-queue-clear-btn"
                  onClick={() => globalAudio.clearWorkQueue()}
                >
                  清空
                </button>
              ) : null}
            </div>

            {leftTab === 'tracks' ? (
              <div className="pm-studio-track-list">
                {activePlaylist.map((track, idx) => {
                  const isCurrent = track.path === activeAudio.path;
                  return (
                    <button
                      key={track.path}
                      type="button"
                      className={`pm-studio-track-item ${isCurrent ? 'active' : ''}`}
                      onClick={() => playAudioTrack(track, 0, true)}
                    >
                      <span className="pm-studio-track-num">
                        {isCurrent && isPlaying ? <Volume2 size={13} /> : String(idx + 1).padStart(2, '0')}
                      </span>
                      <span className="pm-studio-track-name" title={track.name}>
                        {stripExt(track.name)}
                      </span>
                      {track.durationSec ? (
                        <span className="pm-studio-track-dur">{formatDuration(track.durationSec)}</span>
                      ) : null}
                    </button>
                  );
                })}
              </div>
            ) : (
              <div className="pm-play-pl-wrap">
                {playPlaylists.length > 0 && (
                  <select
                    className="pm-play-pl-select"
                    value={resolvedQueueSource}
                    onChange={(e) => setSelectedQueueSource(e.target.value)}
                  >
                    {playPlaylists.map((pl) => (
                      <option key={pl.id} value={pl.id}>
                        {pl.title} ({pl.tracks.length})
                      </option>
                    ))}
                    <option value="__local_queue__">
                      临时待播队列 ({globalAudio.workQueue.length})
                    </option>
                  </select>
                )}

                {activePlayPlaylist ? (
                  <div className="pm-studio-track-list">
                    {activePlayPlaylist.tracks.length === 0 ? (
                      <div className="pm-queue-empty">暂无曲目</div>
                    ) : (
                      activePlayPlaylist.tracks.map((tr, idx) => {
                        const trackWork = worksById?.get(tr.workId.toUpperCase());
                        const isCur =
                          globalAudio.activeSyncedPlaylist?.playlistId === activePlayPlaylist.id &&
                          globalAudio.activeSyncedPlaylist.currentIndex === idx;
                        return (
                          <div
                            key={`${activePlayPlaylist.id}-${idx}-${tr.workId}-${tr.src}`}
                            className={`pm-queue-work-item ${isCur ? 'active' : ''}`}
                            onClick={() => {
                              void globalAudio.playSyncedPlaylistTrack(activePlayPlaylist, idx, worksById);
                            }}
                          >
                            {trackWork?.coverUrl ? (
                              <img className="pm-queue-cover" src={trackWork.coverUrl} alt="" />
                            ) : (
                              <span className="pm-studio-track-num">
                                {isCur && globalAudio.isPlaying ? (
                                  <Volume2 size={13} />
                                ) : (
                                  String(idx + 1).padStart(2, '0')
                                )}
                              </span>
                            )}
                            <div className="pm-queue-meta">
                              <div className="pm-queue-title" title={tr.title}>
                                {tr.title}
                              </div>
                              <div className="pm-queue-sub" title={trackWork?.title || tr.workId}>
                                {isCur && globalAudio.isPlaying
                                  ? '正在播放'
                                  : trackWork?.title || tr.workId}
                              </div>
                            </div>
                          </div>
                        );
                      })
                    )}
                  </div>
                ) : (
                  <div className="pm-studio-track-list">
                    {globalAudio.workQueue.length === 0 ? (
                      <div className="pm-queue-empty">
                        播单为空
                        <br />
                        右键库中音声作品可添加到播放队列
                      </div>
                    ) : (
                      globalAudio.workQueue.map((qw, idx) => {
                        const isPlayingQueued = globalAudio.playingWork?.workId === qw.workId;
                        return (
                          <div
                            key={qw.workId}
                            className={`pm-queue-work-item ${isPlayingQueued ? 'active' : ''}`}
                            onClick={() => {
                              onSelectWork?.(qw.workId);
                              void globalAudio.playQueuedWork(qw);
                            }}
                          >
                            {qw.coverUrl ? (
                              <img className="pm-queue-cover" src={qw.coverUrl} alt="" />
                            ) : (
                              <span className="pm-studio-track-num">{String(idx + 1).padStart(2, '0')}</span>
                            )}
                            <div className="pm-queue-meta">
                              <div className="pm-queue-title" title={qw.title}>
                                {qw.title}
                              </div>
                              <div className="pm-queue-sub">
                                {isPlayingQueued ? '正在播放' : qw.circleName || qw.workId}
                              </div>
                            </div>
                            <button
                              type="button"
                              className="pm-queue-remove-btn"
                              title="从播单移除"
                              onClick={(e) => {
                                e.stopPropagation();
                                globalAudio.removeQueuedWork(qw.workId);
                              }}
                            >
                              <X size={12} />
                            </button>
                          </div>
                        );
                      })
                    )}
                  </div>
                )}
              </div>
            )}
          </div>

          {/* Right: Square Stage (Synced Script / Lyrics if present, otherwise Square Cover) */}
          <div className="pm-studio-stage">
            <input
              ref={scriptImportInputRef}
              type="file"
              multiple
              accept=".txt,.lrc,.srt,.vtt"
              style={{ display: 'none' }}
              onChange={(e) => {
                void handleImportScriptFiles(e.target.files);
                e.target.value = '';
              }}
            />
            {!showScriptPanel && (
              <div className="pm-stage-top-tools">
                <button
                  type="button"
                  className="pm-tweak-toggle-btn"
                  onClick={() => scriptImportInputRef.current?.click()}
                >
                  <Upload size={12} /> 导入台本
                </button>
                {scriptFiles.length > 0 && (
                  <div className="pm-mode-toggle">
                    <button
                      type="button"
                      className={`pm-mode-pill ${showScriptPanel ? 'active' : ''}`}
                      onClick={() => setRightViewMode('script')}
                    >
                      <FileText size={12} /> 台本
                    </button>
                    <button
                      type="button"
                      className={`pm-mode-pill ${!showScriptPanel ? 'active' : ''}`}
                      onClick={() => setRightViewMode('cover')}
                    >
                      <Disc3 size={12} /> 封面
                    </button>
                  </div>
                )}
              </div>
            )}

            {showScriptPanel ? (
              <div className="pm-lyric-panel">
                <div className="pm-lyric-header-mini">
                  <div className="pm-lyric-header-left">
                    {work.coverUrl ? (
                      <img
                        className="pm-lyric-mini-cover"
                        src={work.coverUrl}
                        alt=""
                      />
                    ) : null}
                    <div className="pm-lyric-mini-meta">
                      <div className="pm-lyric-mini-title">
                        {stripExt(activeAudio.name)}
                      </div>
                      <div className="pm-lyric-mini-sub">
                        {activeScriptFile?.name}
                        {activeScriptSection ? ` · ${activeScriptSection.title}` : ''}
                      </div>
                    </div>
                  </div>
                  <div className="pm-lyric-header-right">
                    <button
                      type="button"
                      className="pm-tweak-toggle-btn"
                      onClick={() => scriptImportInputRef.current?.click()}
                    >
                      <Upload size={12} /> 导入
                    </button>
                    <div className="pm-script-more-wrap" ref={scriptMoreRef}>
                      <button
                        type="button"
                        className={`pm-tweak-toggle-btn pm-script-more-btn ${scriptMoreOpen || tweakOpen ? 'active' : ''}`}
                        aria-label="更多"
                        onClick={() => setScriptMoreOpen((v) => !v)}
                      >
                        <MoreHorizontal size={14} />
                      </button>
                      {scriptMoreOpen && (
                        <div className="pm-script-more-menu">
                          {scriptFiles.filter((sf) => !brokenScriptSet.has(sf.path)).length > 1 && (
                            <div className="pm-script-more-field">
                              <span className="pm-script-more-label">切换台本</span>
                              <select
                                className="pm-script-select pm-script-more-select"
                                value={activeScriptFile?.path || ''}
                                onChange={(e) => {
                                  handleSelectManualScript(e.target.value);
                                  setScriptMoreOpen(false);
                                }}
                              >
                                {scriptFiles
                                  .filter((sf) => !brokenScriptSet.has(sf.path))
                                  .map((sf) => (
                                    <option key={sf.path} value={sf.path}>
                                      {sf.path.startsWith(IMPORTED_SCRIPT_PREFIX)
                                        ? `[外部] ${sf.name}`
                                        : sf.name}
                                    </option>
                                  ))}
                              </select>
                            </div>
                          )}
                          {(hasCustomSections
                            ? scriptSections.length >= 1
                            : scriptSections.length >= 2) && (
                            <div className="pm-script-more-field">
                              <span className="pm-script-more-label">合集章节</span>
                              <select
                                className="pm-script-select pm-script-more-select"
                                value={activeScriptSection ? activeScriptSection.id : '__full__'}
                                onChange={(e) => {
                                  setManualSectionId(e.target.value);
                                  setScriptMoreOpen(false);
                                }}
                              >
                                <option value="__full__">全文</option>
                                {scriptSections.map((sec) => (
                                  <option key={sec.id} value={sec.id}>
                                    {sec.title}
                                  </option>
                                ))}
                              </select>
                            </div>
                          )}
                          {activeScriptFile &&
                            getExtLabel(activeScriptFile.name).toLowerCase() === 'txt' && (
                              <button
                                type="button"
                                className="pm-script-more-item"
                                onClick={() => {
                                  setScriptMoreOpen(false);
                                  setSectionEditorFile(activeScriptFile);
                                }}
                              >
                                <Scissors size={13} />
                                <span>编辑章节分段</span>
                              </button>
                            )}
                          <button
                            type="button"
                            className={`pm-script-more-item ${tweakOpen ? 'active' : ''}`}
                            onClick={() => {
                              setTweakOpen((v) => !v);
                              setScriptMoreOpen(false);
                            }}
                          >
                            <SlidersHorizontal size={13} />
                            <span>时间轴微调</span>
                          </button>
                          {activeScriptFile?.path.startsWith(IMPORTED_SCRIPT_PREFIX) && (
                            <button
                              type="button"
                              className="pm-script-more-item danger"
                              onClick={() => {
                                setScriptMoreOpen(false);
                                handleRemoveImportedScript(activeScriptFile.path);
                              }}
                            >
                              <Trash2 size={13} />
                              <span>移除外部台本</span>
                            </button>
                          )}
                        </div>
                      )}
                    </div>
                    <div className="pm-mode-toggle">
                      <button
                        type="button"
                        className={`pm-mode-pill ${showScriptPanel ? 'active' : ''}`}
                        onClick={() => setRightViewMode('script')}
                      >
                        <FileText size={12} /> 台本
                      </button>
                      <button
                        type="button"
                        className={`pm-mode-pill ${!showScriptPanel ? 'active' : ''}`}
                        onClick={() => setRightViewMode('cover')}
                      >
                        <Disc3 size={12} /> 封面
                      </button>
                    </div>
                  </div>
                </div>

                {/* Script Sync Fine-Tuning Bar */}
                {tweakOpen && (
                  <div className="pm-tweak-bar">
                    <div className="pm-tweak-group">
                      <span className="pm-tweak-label">偏移</span>
                      <button type="button" className="pm-tweak-btn" onClick={() => setSyncOffsetSec((v) => Number((v - 5).toFixed(1)))}>-5s</button>
                      <button type="button" className="pm-tweak-btn" onClick={() => setSyncOffsetSec((v) => Number((v - 1).toFixed(1)))}>-1s</button>
                      <button type="button" className="pm-tweak-btn" onClick={() => setSyncOffsetSec((v) => Number((v - 0.5).toFixed(1)))}>-0.5</button>
                      <span className="pm-tweak-val">
                        {syncOffsetSec >= 0 ? '+' : ''}
                        {syncOffsetSec.toFixed(1)}s
                      </span>
                      <button type="button" className="pm-tweak-btn" onClick={() => setSyncOffsetSec((v) => Number((v + 0.5).toFixed(1)))}>+0.5</button>
                      <button type="button" className="pm-tweak-btn" onClick={() => setSyncOffsetSec((v) => Number((v + 1).toFixed(1)))}>+1s</button>
                      <button type="button" className="pm-tweak-btn" onClick={() => setSyncOffsetSec((v) => Number((v + 5).toFixed(1)))}>+5s</button>
                    </div>

                    <div className="pm-tweak-group">
                      <span className="pm-tweak-label">速度</span>
                      <button type="button" className="pm-tweak-btn" onClick={() => setSyncRateScale((v) => Math.max(0.5, Number((v - 0.05).toFixed(2))))}>-5%</button>
                      <span className="pm-tweak-val">{Math.round(syncRateScale * 100)}%</span>
                      <button type="button" className="pm-tweak-btn" onClick={() => setSyncRateScale((v) => Math.min(2.0, Number((v + 0.05).toFixed(2))))}>+5%</button>
                    </div>

                    <div className="pm-tweak-actions">
                      <button type="button" className="pm-tweak-btn" title="把当前居中的台词对齐到正在播放的秒数" onClick={handleAlignToCenterLine}>
                        对齐当前行
                      </button>
                      <button
                        type="button"
                        className="pm-tweak-btn"
                        onClick={() => {
                          setSyncOffsetSec(0);
                          setSyncRateScale(1.0);
                        }}
                      >
                        重置
                      </button>
                      <button type="button" className="pm-tweak-btn primary" onClick={handleSaveTweak}>
                        {syncSavedFlash ? <><Check size={12} /> 已保存</> : '保存'}
                      </button>
                    </div>
                  </div>
                )}

                <div className="pm-lyric-viewport-wrap">
                  {isScrubbingLyrics && scrubTargetLine && (
                    <div className="pm-lyric-seek-guide">
                      <span className="pm-lyric-seek-line" />
                      <button
                        type="button"
                        className="pm-lyric-seek-badge"
                        onClick={() => {
                          seekAudioTo(scrubTargetLine.time);
                          setIsScrubbingLyrics(false);
                        }}
                      >
                        {formatDuration(scrubTargetLine.time) || '00:00'}
                      </button>
                    </div>
                  )}

                  <div
                    ref={lyricScrollRef}
                    className={`pm-lyric-scroll ${isScrubbingLyrics ? 'scrubbing' : ''}`}
                    onPointerDown={(e) => {
                      const container = lyricScrollRef.current;
                      if (!container) return;
                      dragStateRef.current = {
                        pointerId: e.pointerId,
                        startY: e.clientY,
                        startScrollTop: container.scrollTop,
                        moved: false,
                        pendingY: e.clientY
                      };
                      try {
                        container.setPointerCapture(e.pointerId);
                      } catch {
                        // ignore
                      }
                    }}
                    onPointerMove={(e) => {
                      const ds = dragStateRef.current;
                      const container = lyricScrollRef.current;
                      if (!ds || !container) return;
                      ds.pendingY = e.clientY;
                      const dy = e.clientY - ds.startY;
                      if (!ds.moved && Math.abs(dy) > 4) {
                        ds.moved = true;
                        setIsScrubbingLyrics(true);
                      }
                      if (ds.moved && dragRafRef.current === null) {
                        dragRafRef.current = window.requestAnimationFrame(() => {
                          dragRafRef.current = null;
                          const curDs = dragStateRef.current;
                          const curContainer = lyricScrollRef.current;
                          if (!curDs || !curContainer || !curDs.moved) return;
                          curContainer.scrollTop = curDs.startScrollTop - (curDs.pendingY - curDs.startY);
                          const nextFocus = findCenterLyricIndex();
                          setScrubFocusIdx((prev) => (prev === nextFocus ? prev : nextFocus));
                        });
                      }
                    }}
                    onPointerUp={(e) => {
                      if (dragRafRef.current !== null) {
                        window.cancelAnimationFrame(dragRafRef.current);
                        dragRafRef.current = null;
                      }
                      const ds = dragStateRef.current;
                      const container = lyricScrollRef.current;
                      dragStateRef.current = null;
                      if (container && ds) {
                        try {
                          container.releasePointerCapture(ds.pointerId);
                        } catch {
                          // ignore
                        }
                      }
                      if (ds?.moved) {
                        if (container) {
                          container.scrollTop = ds.startScrollTop - (e.clientY - ds.startY);
                        }
                        const targetIdx = findCenterLyricIndex();
                        if (targetIdx >= 0 && targetIdx < lyricLines.length) {
                          seekAudioTo(lyricLines[targetIdx].time);
                        }
                        setIsScrubbingLyrics(false);
                        setScrubFocusIdx(-1);
                      }
                    }}
                    onPointerCancel={() => {
                      if (dragRafRef.current !== null) {
                        window.cancelAnimationFrame(dragRafRef.current);
                        dragRafRef.current = null;
                      }
                      dragStateRef.current = null;
                      setIsScrubbingLyrics(false);
                      setScrubFocusIdx(-1);
                    }}
                    onWheel={() => {
                      setIsScrubbingLyrics(true);
                      window.requestAnimationFrame(() => {
                        setScrubFocusIdx(findCenterLyricIndex());
                      });
                      if (wheelTimerRef.current) window.clearTimeout(wheelTimerRef.current);
                      wheelTimerRef.current = window.setTimeout(() => {
                        setIsScrubbingLyrics(false);
                        setScrubFocusIdx(-1);
                      }, 3200);
                    }}
                  >
                    {scriptLoading ? (
                      <div className="pm-lyric-empty">正在载入台本...</div>
                    ) : (
                      lyricLines.map((line, i) => {
                        const isCur = i === activeLyricIdx;
                        const isFocused = isScrubbingLyrics && i === scrubFocusIdx;
                        return (
                          <button
                            key={`${i}-${line.time}`}
                            ref={(el) => {
                              lyricLineRefs.current[i] = el;
                            }}
                            type="button"
                            data-no-i18n="true"
                            className={`pm-lyric-line ${isCur ? 'active' : ''} ${isFocused ? 'focused' : ''}`}
                            onClick={() => {
                              seekAudioTo(line.time);
                              setIsScrubbingLyrics(false);
                              setScrubFocusIdx(-1);
                            }}
                          >
                            {line.text}
                          </button>
                        );
                      })
                    )}
                  </div>
                </div>
              </div>
            ) : (
              <div className="pm-studio-cover-section">
                <div className="pm-studio-cover-box">
                  {work.coverUrl ? (
                    <img className="pm-studio-cover" src={work.coverUrl} alt="" />
                  ) : (
                    <div className="pm-studio-cover-placeholder">
                      <FileAudio size={42} />
                    </div>
                  )}
                </div>
                <div className="pm-studio-meta">
                  <div className="pm-studio-track-heading" title={activeAudio.name}>
                    {stripExt(activeAudio.name)}
                  </div>
                  <div className="pm-studio-work-sub">
                    {work.title}
                    {activePlaylist.length > 0 && activeTrackIdx >= 0
                      ? ` · 第 ${activeTrackIdx + 1} / ${activePlaylist.length} 轨`
                      : ''}
                  </div>
                </div>
              </div>
            )}

            <div className="pm-studio-bottom-dock">
              <div className="pm-studio-progress">
                <span className="pm-time-text">{formatDuration(audioTime) || '00:00'}</span>
                <input
                  type="range"
                  className="pm-seek-slider"
                  min={0}
                  max={Math.max(1, Math.floor(audioDuration || activeAudio.durationSec || 1))}
                  value={Math.floor(audioTime)}
                  onChange={(e) => seekAudioTo(Number(e.target.value))}
                />
                <span className="pm-time-text">
                  {formatDuration(audioDuration || activeAudio.durationSec) || '--:--'}
                </span>
              </div>

              <div className="pm-studio-controls">
                <button
                  type="button"
                  className="pm-icon-btn"
                  title="上一轨"
                  disabled={activeTrackIdx <= 0}
                  onClick={() => playAdjacentAudio(-1)}
                >
                  <SkipBack size={17} />
                </button>
                <button
                  type="button"
                  className="pm-icon-btn"
                  title="后退 10 秒"
                  onClick={() => seekAudioBy(-10)}
                >
                  <RotateCcw size={16} />
                </button>
                <button
                  type="button"
                  className="pm-play-btn pm-play-btn-lg"
                  title={isPlaying ? '暂停' : '播放'}
                  onClick={togglePlayPause}
                >
                  {isPlaying ? <Pause size={20} /> : <Play size={20} />}
                </button>
                <button
                  type="button"
                  className="pm-icon-btn"
                  title="前进 10 秒"
                  onClick={() => seekAudioBy(10)}
                >
                  <RotateCw size={16} />
                </button>
                <button
                  type="button"
                  className="pm-icon-btn"
                  title="下一轨"
                  disabled={activeTrackIdx < 0 || activeTrackIdx >= activePlaylist.length - 1}
                  onClick={() => playAdjacentAudio(1)}
                >
                  <SkipForward size={17} />
                </button>
              </div>

              {/* Bottom Utility Row: Speed, Volume & Desktop KTV Subtitle on left; SE Switcher + Quality Switcher on right */}
              <div className="pm-studio-footer">
                <div className="pm-studio-footer-left">
                  <button
                    type="button"
                    className="pm-speed-btn"
                    title="切换倍速"
                    onClick={() => {
                      const nextIdx = (SPEED_OPTIONS.indexOf(audioSpeed) + 1) % SPEED_OPTIONS.length;
                      globalAudio.setSpeed(SPEED_OPTIONS[nextIdx]);
                    }}
                  >
                    {audioSpeed.toFixed(audioSpeed % 1 === 0 ? 1 : 2)}x
                  </button>
                  <div className="pm-volume-box">
                    <Volume2 size={14} />
                    <input
                      type="range"
                      min={0}
                      max={3}
                      step={0.05}
                      value={audioVolume}
                      title={`音量 ${Math.round(audioVolume * 100)}%${audioVolume > 1 ? '（增益开启，带防破音限幅）' : ''}`}
                      onChange={(e) => globalAudio.setVolume(Number(e.target.value))}
                    />
                    <span
                      className={`pm-volume-pct ${audioVolume > 1 ? 'boosted' : ''}`}
                      title={audioVolume > 1 ? '已开启音量增益（双击恢复 100%）' : '双击恢复 100%'}
                      onDoubleClick={() => globalAudio.setVolume(1)}
                    >
                      {Math.round(audioVolume * 100)}%
                    </span>
                  </div>
                  <button
                    type="button"
                    className={`pm-ktv-btn ${globalAudio.isSubtitleOpen ? 'active' : ''}`}
                    onClick={handleOpenDesktopSubtitle}
                  >
                    <span className="pm-ktv-full">
                      <Subtitles size={14} />
                      <span>桌面字幕</span>
                    </span>
                    <span className="pm-ktv-compact">字</span>
                  </button>
                  {playableVideos.length > 0 && (
                    <button
                      type="button"
                      className="pm-ktv-btn pm-video-link-btn"
                      onClick={handleOpenSyncedVideo}
                    >
                      <span className="pm-ktv-full">
                        <FileVideo size={14} />
                        <span>{hasSubtitleVideos ? '字幕视频' : '视频'}</span>
                      </span>
                      <span className="pm-ktv-compact">
                        <FileVideo size={13} />
                      </span>
                    </button>
                  )}
                </div>

                <div className="pm-studio-footer-right">
                  {audioGroups.workHasBothSe && (
                    <>
                      <div
                        className="pm-quality-switcher pm-se-switcher-full"
                        title="切换有无音效 / SE 版本"
                      >
                        <button
                          type="button"
                          className={`pm-quality-pill ${selectedSeMode === 'se_on' ? 'active' : ''}`}
                          onClick={() => handleSwitchSeMode('se_on')}
                        >
                          有音效
                        </button>
                        <button
                          type="button"
                          className={`pm-quality-pill ${selectedSeMode === 'se_off' ? 'active' : ''}`}
                          onClick={() => handleSwitchSeMode('se_off')}
                        >
                          无音效
                        </button>
                      </div>
                      <button
                        type="button"
                        className={`pm-compact-icon-toggle pm-se-toggle-compact ${selectedSeMode === 'se_on' ? 'active' : ''}`}
                        title={
                          selectedSeMode === 'se_on'
                            ? '当前：有音效（点击切换无音效）'
                            : '当前：无音效（点击切换有音效）'
                        }
                        onClick={() =>
                          handleSwitchSeMode(selectedSeMode === 'se_on' ? 'se_off' : 'se_on')
                        }
                      >
                        {selectedSeMode === 'se_on' ? <Sparkles size={13} /> : <Mic size={13} />}
                      </button>
                    </>
                  )}

                  <div
                    className="pm-quality-switcher pm-quality-switcher-full"
                    title="切换音质格式"
                  >
                    {audioGroups.keys.map((q) => (
                      <button
                        key={q}
                        type="button"
                        className={`pm-quality-pill ${selectedQuality === q ? 'active' : ''}`}
                        onClick={() => handleSwitchQuality(q)}
                      >
                        {q}
                      </button>
                    ))}
                  </div>
                  <button
                    type="button"
                    className="pm-compact-icon-toggle pm-quality-toggle-compact active"
                    title={
                      audioGroups.keys.length > 1
                        ? `当前音质：${selectedQuality}（点击切换下一音质）`
                        : `当前音质：${selectedQuality}`
                    }
                    onClick={() => {
                      if (audioGroups.keys.length <= 1) return;
                      const curIdx = audioGroups.keys.indexOf(selectedQuality);
                      const nextQuality =
                        audioGroups.keys[(curIdx + 1) % audioGroups.keys.length];
                      handleSwitchQuality(nextQuality);
                    }}
                  >
                    <AudioLines size={13} />
                    <span className="pm-compact-q-label">{selectedQuality}</span>
                  </button>
                </div>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Native Novel / Text Reader Stage */}
      {activeTextFile && (
        <div className="pm-stage-card">
          <div className="pm-stage-header">
            <div className="pm-stage-title">
              <FileText size={15} />
              <span>{activeTextFile.name}</span>
            </div>
            <div className="pm-stage-controls">
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                onClick={() => setTextFontSize((s) => Math.max(12, s - 1))}
              >
                A-
              </button>
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                onClick={() => setTextFontSize((s) => Math.min(24, s + 1))}
              >
                A+
              </button>
              {getExtLabel(activeTextFile.name).toLowerCase() === 'txt' && (
                <button
                  type="button"
                  className="btn btn-secondary btn-sm"
                  onClick={() => setSectionEditorFile(activeTextFile)}
                  title="编辑此 TXT 台本的合集章节分段"
                >
                  <Scissors size={13} /> 编辑章节分段
                </button>
              )}
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                onClick={() => setActiveTextFile(null)}
              >
                <X size={13} /> 关闭阅读
              </button>
            </div>
          </div>
          <div className="pm-novel-body" style={{ fontSize: `${textFontSize}px` }}>
            {textLoading ? '正在加载文本...' : textContent}
          </div>
        </div>
      )}

      {/* Native Folder & File Tree Browser */}
      <div className="pm-browser-card">
        <div className="pm-browser-header">
          <div className="pm-breadcrumbs">
            <button
              type="button"
              className={`pm-crumb ${folderTrail.length === 0 ? 'active' : ''}`}
              onClick={() => setFolderTrail([])}
            >
              <Folder size={15} />
              <span>作品首页</span>
            </button>
            {folderTrail.map((seg, idx) => (
              <React.Fragment key={`${seg}-${idx}`}>
                <ChevronRight size={14} className="pm-crumb-sep" />
                <button
                  type="button"
                  className={`pm-crumb ${idx === folderTrail.length - 1 ? 'active' : ''}`}
                  onClick={() => setFolderTrail(folderTrail.slice(0, idx + 1))}
                >
                  {seg}
                </button>
              </React.Fragment>
            ))}
          </div>
          <div className="pm-browser-actions">
            {allVideos.length > 0 && (
              <button
                type="button"
                className="btn btn-primary btn-sm"
                onClick={() => openMediaWindow('video', allVideos, 0)}
              >
                <Maximize2 size={13} /> 播放动画 ({allVideos.length})
              </button>
            )}
            {allImages.length > 0 && (
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                onClick={() => openMediaWindow('image', allImages, 0)}
              >
                <ExternalLink size={13} /> 查看图集 ({allImages.length})
              </button>
            )}
            {allPdfs.length > 0 && (
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                onClick={() => openMediaWindow('pdf', allPdfs, 0)}
              >
                <FileText size={13} /> 阅读 PDF ({allPdfs.length})
              </button>
            )}
            {totalFiles > 0 && <span className="pm-file-count">共 {totalFiles} 个文件</span>}
            <button
              type="button"
              className="btn btn-secondary btn-sm"
              onClick={() => {
                forceRefreshRef.current = true;
                setReloadToken((t) => t + 1);
              }}
              disabled={loading}
            >
              <RotateCw size={13} /> 刷新目录
            </button>
          </div>
        </div>

        {loading ? (
          <div className="pm-state-box">正在从 DLsite Play 获取作品目录...</div>
        ) : error ? (
          <div className="pm-state-box pm-state-error">
            <div>{error}</div>
            <div style={{ display: 'flex', gap: 8, marginTop: 6 }}>
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                onClick={() => {
                  forceRefreshRef.current = true;
                  setReloadToken((t) => t + 1);
                }}
              >
                重试
              </button>
              <button
                type="button"
                className="btn btn-primary btn-sm"
                onClick={() => void window.dlsiteApi.openPlayViewer(work.workId, work.title)}
              >
                <ExternalLink size={13} /> 用官方在线阅读器打开
              </button>
            </div>
          </div>
        ) : currentNodes.folders.length === 0 && currentNodes.files.length === 0 ? (
          <div className="pm-state-box">当前目录为空</div>
        ) : (
          <div className="pm-list">
            {folderTrail.length > 0 && (
              <button
                type="button"
                className="pm-row pm-row-back"
                onClick={() => setFolderTrail((prev) => prev.slice(0, -1))}
              >
                <div className="pm-row-icon folder">
                  <ChevronLeft size={16} />
                </div>
                <div className="pm-row-main">
                  <div className="pm-row-title">返回上一级</div>
                </div>
              </button>
            )}

            {currentNodes.folders.map((folder) => {
              const subCount = countLeafFiles(folder.children || []);
              return (
                <button
                  key={folder.path}
                  type="button"
                  className="pm-row"
                  onClick={() => setFolderTrail((prev) => [...prev, folder.name])}
                >
                  <div className="pm-row-icon folder">
                    <Folder size={17} />
                  </div>
                  <div className="pm-row-main">
                    <div className="pm-row-title">{folder.name}</div>
                    <div className="pm-row-meta">文件夹 · {subCount} 个文件</div>
                  </div>
                  <ChevronRight size={16} className="pm-row-arrow" />
                </button>
              );
            })}

            {currentNodes.files.map((file) => {
              const isActive =
                activeAudio?.path === file.path ||
                activeTextFile?.path === file.path;
              const ext = getExtLabel(file.name);
              const dur = formatDuration(file.durationSec);
              const size = formatFileSize(file.fileSize);
              const metaParts: string[] = [];
              if (file.mediaKind === 'audio') metaParts.push(`${ext || '音频'}音频`);
              else if (file.mediaKind === 'video') metaParts.push(`${ext || '视频'}动画 · 独立窗口`);
              else if (file.mediaKind === 'image') metaParts.push(`${ext || '图片'}漫画/图集 · 独立窗口`);
              else if (file.mediaKind === 'text') {
                metaParts.push(`${ext || 'TXT'}文本/台本`);
                const savedSec =
                  sectionConfigVersion >= 0
                    ? loadCustomScriptSections(work.workId, file.path)
                    : null;
                if (savedSec?.enabled && savedSec.markers.length > 0) {
                  metaParts.push(`已自定义 ${savedSec.markers.length} 集分段`);
                }
              } else if (file.mediaKind === 'pdf') metaParts.push('PDF 文档 · 独立窗口');
              else metaParts.push(ext || '文件');
              if (dur) metaParts.push(dur);
              if (size) metaParts.push(size);

              const isTxtFile =
                file.mediaKind === 'text' || ext.toLowerCase() === 'txt';

              return (
                <button
                  key={file.path}
                  type="button"
                  className={`pm-row ${isActive ? 'active' : ''}`}
                  onClick={() => handleOpenFile(file)}
                  onContextMenu={
                    isTxtFile
                      ? (e) => {
                          e.preventDefault();
                          e.stopPropagation();
                          setFileContextMenu({
                            x: Math.min(e.clientX, window.innerWidth - 210),
                            y: Math.min(e.clientY, window.innerHeight - 130),
                            file
                          });
                        }
                      : undefined
                  }
                  title={isTxtFile ? '左键阅读 · 右键可编辑合集章节分段' : undefined}
                >
                  <div className={`pm-row-icon ${file.mediaKind || 'other'}`}>
                    {file.mediaKind === 'audio' ? (
                      isActive && isPlaying ? <Volume2 size={17} /> : <FileAudio size={17} />
                    ) : file.mediaKind === 'video' ? (
                      <FileVideo size={17} />
                    ) : file.mediaKind === 'image' ? (
                      <FileImage size={17} />
                    ) : (
                      <FileText size={17} />
                    )}
                  </div>
                  <div className="pm-row-main">
                    <div className="pm-row-title">{file.name}</div>
                    <div className="pm-row-meta">{metaParts.join(' · ')}</div>
                  </div>
                  {file.mediaKind === 'audio' && (
                    <span className="pm-row-action">
                      {isActive && isPlaying ? '播放中' : '播放'}
                    </span>
                  )}
                  {(file.mediaKind === 'video' || file.mediaKind === 'image') && (
                    <span className="pm-row-action">打开</span>
                  )}
                  {(file.mediaKind === 'text' || file.mediaKind === 'pdf') && (
                    <span className="pm-row-action">阅读</span>
                  )}
                </button>
              );
            })}
          </div>
        )}
      </div>

      {/* Right-click Context Menu for TXT / Script Files */}
      {fileContextMenu && (
        <div
          className="pm-file-ctx-menu"
          style={{ left: `${fileContextMenu.x}px`, top: `${fileContextMenu.y}px` }}
          onClick={(e) => e.stopPropagation()}
        >
          <button
            type="button"
            className="pm-file-ctx-item"
            onClick={() => {
              const target = fileContextMenu.file;
              setFileContextMenu(null);
              setSectionEditorFile(target);
            }}
          >
            <Scissors size={13} />
            <span>编辑合集章节分段...</span>
          </button>
          {audioGroups.keys.length > 0 && (
            <button
              type="button"
              className="pm-file-ctx-item"
              onClick={() => {
                const target = fileContextMenu.file;
                setFileContextMenu(null);
                handleSelectManualScript(target.path);
                setRightViewMode('script');
              }}
            >
              <FileText size={13} />
              <span>设为当前同步台本</span>
            </button>
          )}
          <button
            type="button"
            className="pm-file-ctx-item"
            onClick={() => {
              const target = fileContextMenu.file;
              setFileContextMenu(null);
              handleOpenFile(target);
            }}
          >
            <ExternalLink size={13} />
            <span>打开阅读全文</span>
          </button>
        </div>
      )}

      {/* Script Chapter / Section Editor Modal */}
      {sectionEditorFile && (
        <ScriptSectionEditorModal
          workId={work.workId}
          file={sectionEditorFile}
          playlist={activePlaylist}
          initialRawText={
            activeScriptFile?.path === sectionEditorFile.path
              ? scriptRawText
              : activeTextFile?.path === sectionEditorFile.path
                ? textContent
                : undefined
          }
          onClose={() => setSectionEditorFile(null)}
          onSaved={(savedPath) => {
            setSectionConfigVersion((v) => v + 1);
            setManualSectionId('');
            if (audioGroups.keys.length > 0 && scriptFiles.some((f) => f.path === savedPath)) {
              handleSelectManualScript(savedPath);
              setRightViewMode('script');
            }
          }}
        />
      )}
    </div>
  );
}
