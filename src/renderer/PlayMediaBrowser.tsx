import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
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
  Pause,
  Play,
  RotateCcw,
  RotateCw,
  SkipBack,
  SkipForward,
  SlidersHorizontal,
  Subtitles,
  Volume2,
  X
} from 'lucide-react';
import type { PlayTreeNode, WorkRecord } from '../shared/types';
import { useGlobalAudio } from './AudioPlayerContext';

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

function getExtLabel(name: string): string {
  const m = name.match(/\.([a-z0-9]{2,5})$/i);
  return m ? m[1].toUpperCase() : '';
}

function stripExt(name: string): string {
  return name.replace(/\.[a-z0-9]{2,5}$/i, '').trim();
}

function inferSeMode(file: PlayTreeNode): SeMode {
  const target = `${file.path} ${file.name}`;
  if (
    /(?:se\s*(?:なし|無し|無|无|off|cut|カット|ぬき|抜き)|(?:无|無|なし|無し)\s*se|no[\s_-]*se|without[\s_-]*se|(?:効果音|效果音|音效|bgm|環境音|环境音|背景音)\s*(?:なし|無し|無|无|off|cut|カット|ぬき|抜き)|(?:无|無|没有|不含|去)\s*(?:効果音|效果音|音效|bgm|環境音|环境音|背景音)|声のみ|音声のみ|ボイスのみ|纯人声|純人聲|纯语音|純語音|仅人声|僅人聲|voice[\s_-]*only)/i.test(
      target
    )
  ) {
    return 'se_off';
  }
  return 'se_on';
}

function normalizeTrackMatchKey(name: string): string {
  return stripExt(name)
    .replace(
      /[【\[（(]\s*(?:se\s*(?:あり|有り|有|なし|無し|無|无|on|off|cut|カット)|(?:有|无|無)\s*se|(?:効果音|效果音|音效|bgm|環境音|环境音)\s*(?:あり|有り|有|なし|無し|無|无)|(?:有|无|無|纯|純|仅|僅)\s*(?:効果音|效果音|音效|bgm|人声|人聲|语音|語音)|声のみ|音声のみ|no[\s_-]*se|with[\s_-]*se|voice[\s_-]*only)\s*[】\]）)]/gi,
      ''
    )
    .replace(
      /(?:^|[\s_-])(?:se\s*(?:あり|有り|有|なし|無し|無|无|on|off)|(?:有|无|無)\s*(?:se|音效|效果音|効果音|bgm)|no[\s_-]*se|声のみ|纯人声)(?:$|[\s_-])/gi,
      ' '
    )
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase();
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

function decodeTextBuffer(buf: ArrayBuffer): string {
  let decoded = new TextDecoder('utf-8', { fatal: false }).decode(buf);
  if (decoded.includes('\uFFFD')) {
    try {
      decoded = new TextDecoder('shift_jis').decode(buf);
    } catch {
      // keep utf-8
    }
  }
  return decoded.replace(/^\uFEFF/, '');
}

function parseTimestampToSec(h: string | undefined, m: string, s: string, ms?: string): number {
  const hh = h ? Number(h) : 0;
  const mm = Number(m) || 0;
  const ss = Number(s) || 0;
  const frac = ms ? Number(`0.${ms}`) : 0;
  return hh * 3600 + mm * 60 + ss + frac;
}

interface ScriptSection {
  id: string;
  index: number;
  trackNum: number | null;
  title: string;
  content: string;
}

function parseKanjiOrDigitNumber(raw: string): number | null {
  const trimmed = raw.trim();
  if (/^\d+$/.test(trimmed)) {
    const n = Number(trimmed);
    return Number.isFinite(n) ? n : null;
  }
  const map: Record<string, number> = {
    '〇': 0,
    '零': 0,
    '一': 1,
    '二': 2,
    '三': 3,
    '四': 4,
    '五': 5,
    '六': 6,
    '七': 7,
    '八': 8,
    '九': 9
  };
  if (trimmed === '十') return 10;
  let total = 0;
  let current = 0;
  for (const ch of trimmed) {
    if (ch === '十') {
      total += (current || 1) * 10;
      current = 0;
    } else if (ch === '百') {
      total += (current || 1) * 100;
      current = 0;
    } else if (ch in map) {
      current = map[ch];
    } else {
      return null;
    }
  }
  const res = total + current;
  return res > 0 ? res : null;
}

function normalizeSectionMatchCore(text: string): string {
  return normalizeTrackMatchKey(text)
    .replace(
      /^(?:[■◆●◇★☆▼▽◎○※#＃=＝\-－—~～*\s]+)?(?:(?:track|tr\.?|トラック|scene|chapter|part|episode|ep\.?|チャプター|シーン)\s*0*\d{1,3}|第\s*(?:0*\d{1,3}|[一二三四五六七八九十百]+)\s*(?:話|话|集|章|幕|トラック|回|編|编|部)|[【\[［]\s*(?:(?:track|tr\.?|トラック|第)?\s*0*\d{1,3}\s*(?:話|话|集|章)?)\s*[】\]］]|0*\d{1,3})(?:[\s.:：\-－—・、_]+|$)/i,
      ''
    )
    .replace(/[\s　「」『』【】\[\]［］（）()\-－—_.:：・、,，。!?！？~～■◆●◇★☆▼▽◎○※#＃=＝*]+/g, '')
    .trim()
    .toLowerCase();
}

function hasExactTimestampsInText(normalized: string, fileName: string): boolean {
  const ext = getExtLabel(fileName).toLowerCase();
  if (ext === 'lrc' || ext === 'srt' || ext === 'vtt') return true;
  if (/\[\d{1,2}:\d{2}(?:[.:]\d{1,3})?\]/.test(normalized)) return true;
  if (/-->/.test(normalized)) return true;
  let timedCount = 0;
  for (const raw of normalized.split('\n')) {
    const l = raw.trim();
    if (/^(?:(\d{1,2}):)?(\d{1,2}):(\d{2})(?:[.,](\d{1,3}))?\s+(.+)$/.test(l)) {
      timedCount += 1;
      if (timedCount >= 3) return true;
    }
  }
  return false;
}

function detectSectionHeading(
  line: string,
  trackCores: Array<{ core: string; num: number | null }>
): { trackNum: number | null; title: string } | null {
  const trimmed = line.trim();
  if (!trimmed || trimmed.length > 72) return null;
  // Ignore pure divider lines like "======", "------", "******"
  if (/^[=＝\-－—_~～*＊・.。·#＃■◆●◇★☆▼▽◎○\s]+$/.test(trimmed)) return null;

  // 1) Explicit Track / Tr. / トラック / Scene / Chapter / Part / Episode
  const mTrack = trimmed.match(
    /^(?:[■◆●◇★☆▼▽◎○※#＃=＝\-－—~～*\s]*)?(?:track|tr\.?|トラック|scene|chapter|part|episode|ep\.?|チャプター|シーン)\s*0*(\d{1,3})(?:[\s.:：\-－—・、)\]】」』]|$)/i
  );
  if (mTrack) {
    return { trackNum: Number(mTrack[1]), title: trimmed };
  }

  // 2) 第N話 / 第N集 / 第N章 / 第N幕 / 第一話
  const mEpisode = trimmed.match(
    /^(?:[■◆●◇★☆▼▽◎○※#＃=＝\-－—~～*\s]*)?第\s*(0*\d{1,3}|[一二三四五六七八九十百]+)\s*(?:話|话|集|章|幕|トラック|回|編|编|部)(?:[\s.:：\-－—・、)\]】」』]|$)/
  );
  if (mEpisode) {
    return { trackNum: parseKanjiOrDigitNumber(mEpisode[1]), title: trimmed };
  }

  // 3) 【01】 / [01] / 【Track 01】 / 【第1話】
  const mBracket = trimmed.match(
    /^(?:【|\[|［)\s*(?:(?:track|tr\.?|トラック)\s*0*(\d{1,3})|第\s*(0*\d{1,3}|[一二三四五六七八九十百]+)\s*(?:話|话|集|章|幕)?|0*(\d{1,3}))\s*(?:】|\]|］)/i
  );
  if (mBracket) {
    const rawNum = mBracket[1] || mBracket[2] || mBracket[3] || '';
    return { trackNum: parseKanjiOrDigitNumber(rawNum), title: trimmed };
  }

  // 4) ■ 01 / ◆ 01 / ● 01 / ★ 01 or ■ プロローグ / おまけ / 特典 / Bonus
  const mBulletNum = trimmed.match(/^[■◆●◇★☆▼▽◎○]\s*0*(\d{1,3})(?:[\s.:：\-－—・、]|$)/);
  if (mBulletNum) {
    return { trackNum: Number(mBulletNum[1]), title: trimmed };
  }
  const mBulletSpecial = trimmed.match(
    /^[■◆●◇★☆▼▽◎○【\[［]\s*(?:プロローグ|エピローグ|おまけ|特典|ボーナストラック|bonus(?:\s*track)?|prologue|epilogue|intro|outro)/i
  );
  if (mBulletSpecial) {
    return { trackNum: null, title: trimmed };
  }

  // 5) Short title line closely matching one of the current audio tracks
  if (trimmed.length <= 64 && !/^[「『“"]/.test(trimmed)) {
    const lineCore = normalizeSectionMatchCore(trimmed);
    if (lineCore.length >= 2) {
      const endsWithSentencePunct = /[。！？!?…]$/.test(trimmed);
      for (const tc of trackCores) {
        if (tc.core.length < 2) continue;
        if (lineCore === tc.core) {
          return { trackNum: extractTrackNumber(trimmed) ?? tc.num, title: trimmed };
        }
        if (!endsWithSentencePunct) {
          const shorter = Math.min(lineCore.length, tc.core.length);
          const longer = Math.max(lineCore.length, tc.core.length);
          if (
            shorter >= 3 &&
            shorter / longer >= 0.72 &&
            (lineCore.includes(tc.core) || tc.core.includes(lineCore))
          ) {
            return { trackNum: extractTrackNumber(trimmed) ?? tc.num, title: trimmed };
          }
        }
      }
    }
  }

  return null;
}

function splitScriptIntoSections(
  rawText: string,
  fileName: string,
  playlist: PlayTreeNode[]
): ScriptSection[] {
  const normalized = rawText.replace(/\r\n/g, '\n').replace(/\r/g, '\n');
  if (!normalized.trim() || hasExactTimestampsInText(normalized, fileName)) {
    return [];
  }

  const trackCores = playlist.map((t) => ({
    core: normalizeSectionMatchCore(t.name),
    num: extractTrackNumber(t.name)
  }));

  const rawSections: Array<{ trackNum: number | null; title: string; bodyLines: string[] }> = [];
  let current: { trackNum: number | null; title: string; bodyLines: string[] } | null = null;

  for (const rawLine of normalized.split('\n')) {
    const trimmed = rawLine.trim();
    if (!trimmed) continue;

    const heading = detectSectionHeading(trimmed, trackCores);
    if (heading) {
      if (current && current.bodyLines.length === 0) {
        // Merge consecutive heading/subtitle lines into the pending section instead of creating empty sections
        if (current.trackNum === null && heading.trackNum !== null) {
          current.trackNum = heading.trackNum;
        }
        if (current.title.length < 48) {
          current.title = `${current.title} ${heading.title}`.trim();
        }
      } else {
        if (current && current.bodyLines.length > 0) {
          rawSections.push(current);
        }
        current = {
          trackNum: heading.trackNum,
          title: heading.title,
          bodyLines: []
        };
      }
      continue;
    }

    if (current) {
      current.bodyLines.push(trimmed);
    }
  }

  if (current && current.bodyLines.length > 0) {
    rawSections.push(current);
  }

  const valid = rawSections.filter((s) => s.bodyLines.length > 0);
  if (valid.length < 2) return [];

  return valid.map((s, idx) => ({
    id: `sec-${idx}`,
    index: idx,
    trackNum: s.trackNum,
    title: s.title.replace(/^[■◆●◇★☆▼▽◎○※#＃=＝\-－—\s]+/, '').trim() || s.title,
    content: s.bodyLines.join('\n')
  }));
}

function matchBestScriptSectionForTrack(
  track: PlayTreeNode | null,
  playlist: PlayTreeNode[],
  sections: ScriptSection[]
): ScriptSection | null {
  if (sections.length === 0) return null;
  if (!track) return sections[0];

  const trackNum = extractTrackNumber(track.name);
  const trackCore = normalizeSectionMatchCore(track.name);
  const trackIdx = playlist.findIndex((t) => t.path === track.path);

  let best: ScriptSection = sections[0];
  let bestScore = -1;

  for (const sec of sections) {
    let score = 0;
    const secCore = normalizeSectionMatchCore(sec.title);

    if (trackCore.length >= 2 && secCore.length >= 2) {
      if (secCore === trackCore) {
        score += 120;
      } else if (secCore.includes(trackCore) || trackCore.includes(secCore)) {
        score += 75;
      }
    }

    if (trackNum !== null && sec.trackNum !== null && trackNum === sec.trackNum) {
      score += 100;
    }

    if (trackIdx >= 0 && trackIdx === sec.index) {
      score += 25;
    }

    if (score > bestScore) {
      bestScore = score;
      best = sec;
    }
  }

  return best;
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

function extractTrackNumber(name: string): number | null {
  const base = normalizeTrackMatchKey(name);
  const m =
    base.match(/(?:^|[\s_\-[【（(])(?:tr|track|第)?\s*0*(\d{1,3})(?:[\s._\-】）)話话]|$)/i) ||
    base.match(/^0*(\d{1,3})/);
  if (!m) return null;
  const n = Number(m[1]);
  return Number.isFinite(n) ? n : null;
}

function isIgnoredReadmeFile(file: PlayTreeNode): boolean {
  const lower = file.name.toLowerCase();
  return /(readme|お読み|はじめにお読み|注意|license|credit|クレジット|利用規約)/i.test(lower);
}

function isLikelyScriptFile(file: PlayTreeNode): boolean {
  const ext = getExtLabel(file.name).toLowerCase();
  if (['lrc', 'srt', 'vtt'].includes(ext)) return true;
  if (ext !== 'txt') return false;
  return !isIgnoredReadmeFile(file);
}

function matchBestScriptForTrack(track: PlayTreeNode | null, scripts: PlayTreeNode[]): PlayTreeNode | null {
  if (!track || scripts.length === 0) return null;
  const trackBase = normalizeTrackMatchKey(track.name);
  const trackNum = extractTrackNumber(track.name);

  let best: PlayTreeNode | null = null;
  let bestScore = -1;

  for (const s of scripts) {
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
}

export function PlayMediaBrowser({ work, onSelectWork }: PlayMediaBrowserProps) {
  const globalAudio = useGlobalAudio();
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [tree, setTree] = useState<PlayTreeNode[]>([]);
  const [totalFiles, setTotalFiles] = useState(0);
  const [folderTrail, setFolderTrail] = useState<string[]>([]);
  const [reloadToken, setReloadToken] = useState(0);

  // Audio Studio local selection / preview state (actual playback runs persistently in globalAudio)
  const [selectedQuality, setSelectedQuality] = useState<string>('');
  const [selectedSeMode, setSelectedSeMode] = useState<SeMode>('se_on');
  const [previewTrack, setPreviewTrack] = useState<PlayTreeNode | null>(null);
  const [leftTab, setLeftTab] = useState<'tracks' | 'queue'>('tracks');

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
  const [manualSectionId, setManualSectionId] = useState<string>('');
  const [scriptRawText, setScriptRawText] = useState<string>('');
  const [scriptLoading, setScriptLoading] = useState(false);
  const [tweakOpen, setTweakOpen] = useState(false);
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
  } | null>(null);
  const wheelTimerRef = useRef<number | null>(null);
  const [isScrubbingLyrics, setIsScrubbingLyrics] = useState(false);
  const [scrubFocusIdx, setScrubFocusIdx] = useState<number>(-1);

  // Inline Text viewer state (PDF opens in dedicated MediaViewerWindow)
  const [activeTextFile, setActiveTextFile] = useState<PlayTreeNode | null>(null);
  const [textContent, setTextContent] = useState('');
  const [textLoading, setTextLoading] = useState(false);
  const [textFontSize, setTextFontSize] = useState(15);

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
    setManualSectionId('');
    setScriptRawText('');
    setTweakOpen(false);
    setActiveTextFile(null);
    setTextContent('');

    window.dlsiteApi
      .fetchPlayWorkContent(work.workId)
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
  const allImages = useMemo(() => collectFilesByKind(tree, 'image'), [tree]);
  const allPdfs = useMemo(() => collectFilesByKind(tree, 'pdf'), [tree]);
  const scriptFiles = useMemo(
    () => collectFilesByKind(tree, 'text').filter(isLikelyScriptFile),
    [tree]
  );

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
  useEffect(() => {
    if (isThisWorkPlaying && activePlaylist.length > 0) {
      globalAudio.updatePlaylistForPlayingWork(work.workId, activePlaylist);
    }
  }, [isThisWorkPlaying, work.workId, activePlaylist, globalAudio]);

  // Determine the active script file for the current track
  const activeScriptFile = useMemo(() => {
    if (scriptFiles.length === 0) return null;
    if (manualScriptPath) {
      const found = scriptFiles.find((f) => f.path === manualScriptPath);
      if (found) return found;
    }
    return matchBestScriptForTrack(activeAudio, scriptFiles);
  }, [scriptFiles, manualScriptPath, activeAudio]);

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

  // Fetch active script file content when it changes
  useEffect(() => {
    if (!activeScriptFile?.mediaUrl) {
      setScriptRawText('');
      setScriptLoading(false);
      return;
    }
    let cancelled = false;
    setScriptLoading(true);
    fetch(activeScriptFile.mediaUrl)
      .then((res) => res.arrayBuffer())
      .then((buf) => {
        if (!cancelled) setScriptRawText(decodeTextBuffer(buf));
      })
      .catch(() => {
        if (!cancelled) setScriptRawText('');
      })
      .finally(() => {
        if (!cancelled) setScriptLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [activeScriptFile?.mediaUrl]);

  // Reset manual section override when script file changes
  useEffect(() => {
    setManualSectionId('');
  }, [work.workId, activeScriptFile?.path]);

  // Reset manual chapter selection (except explicit full-text mode) when active track changes
  useEffect(() => {
    setManualSectionId((prev) => (prev === '__full__' ? prev : ''));
  }, [activeAudio?.path]);

  const scriptSections = useMemo(() => {
    if (!activeScriptFile || !scriptRawText) return [] as ScriptSection[];
    return splitScriptIntoSections(scriptRawText, activeScriptFile.name, activePlaylist);
  }, [activeScriptFile, scriptRawText, activePlaylist]);

  const activeScriptSection = useMemo(() => {
    if (scriptSections.length < 2 || manualSectionId === '__full__') return null;
    if (manualSectionId) {
      const found = scriptSections.find((s) => s.id === manualSectionId);
      if (found) return found;
    }
    return matchBestScriptSectionForTrack(activeAudio, activePlaylist, scriptSections);
  }, [scriptSections, manualSectionId, activeAudio, activePlaylist]);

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
  const lyricLines = useMemo(() => {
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
    globalAudio.updateLyricsForPlayingWork(work.workId, lyricLines);
  }, [isThisWorkPlaying, work.workId, lyricLines, globalAudio]);

  // Auto-scroll active lyric line into center when playback advances
  useEffect(() => {
    if (!showScriptPanel || isScrubbingLyrics || activeLyricIdx < 0) return;
    const container = lyricScrollRef.current;
    const el = lyricLineRefs.current[activeLyricIdx];
    if (!container || !el) return;
    const targetTop = el.offsetTop - container.clientHeight / 2 + el.clientHeight / 2;
    container.scrollTo({ top: Math.max(0, targetTop), behavior: 'smooth' });
  }, [activeLyricIdx, showScriptPanel, isScrubbingLyrics]);

  const findCenterLyricIndex = (): number => {
    const container = lyricScrollRef.current;
    if (!container || lyricLines.length === 0) return -1;
    const centerY = container.scrollTop + container.clientHeight / 2;
    let bestIdx = 0;
    let bestDist = Infinity;
    for (let i = 0; i < lyricLines.length; i++) {
      const el = lyricLineRefs.current[i];
      if (!el) continue;
      const lineCenter = el.offsetTop + el.clientHeight / 2;
      const dist = Math.abs(lineCenter - centerY);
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
    if (!isThisWorkPlaying && activeAudio) {
      globalAudio.playWorkTrack(work, activeAudio, activePlaylist, 0, true);
    }
    globalAudio.openDesktopSubtitle();
  };

  const openMediaWindow = (kind: 'video' | 'image' | 'pdf', items: PlayTreeNode[], initialIndex: number) => {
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
      initialIndex: Math.max(0, Math.min(items.length - 1, initialIndex))
    });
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
      const folderVideos = currentNodes.files.filter((f) => f.mediaKind === 'video' && f.mediaUrl);
      const list = folderVideos.length > 0 ? folderVideos : allVideos;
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
                  播单 ({globalAudio.workQueue.length})
                </button>
              </div>
              {leftTab === 'tracks' ? (
                <span className="pm-studio-playlist-count">
                  {selectedQuality}
                  {audioGroups.workHasBothSe ? (selectedSeMode === 'se_off' ? ' · 无音效' : ' · 有音效') : ''}
                </span>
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

          {/* Right: Square Stage (Synced Script / Lyrics if present, otherwise Square Cover) */}
          <div className="pm-studio-stage">
            {scriptFiles.length > 0 && (
              <div className="pm-stage-top-tools">
                {showScriptPanel && scriptFiles.length > 1 && (
                  <select
                    className="pm-script-select"
                    value={activeScriptFile?.path || ''}
                    onChange={(e) => setManualScriptPath(e.target.value)}
                    title="切换台本文件"
                  >
                    {scriptFiles.map((sf) => (
                      <option key={sf.path} value={sf.path}>
                        {sf.name}
                      </option>
                    ))}
                  </select>
                )}
                {showScriptPanel && scriptSections.length >= 2 && (
                  <select
                    className="pm-script-select pm-section-select"
                    value={activeScriptSection ? activeScriptSection.id : '__full__'}
                    onChange={(e) => setManualSectionId(e.target.value)}
                    title="切换合集台本分集或查看全文"
                  >
                    <option value="__full__">全文</option>
                    {scriptSections.map((sec) => (
                      <option key={sec.id} value={sec.id}>
                        {sec.title}
                      </option>
                    ))}
                  </select>
                )}
                {showScriptPanel && (
                  <button
                    type="button"
                    className={`pm-tweak-toggle-btn ${tweakOpen ? 'active' : ''}`}
                    onClick={() => setTweakOpen((v) => !v)}
                    title="微调台本时间偏移与滚动速度"
                  >
                    <SlidersHorizontal size={12} /> 微调
                  </button>
                )}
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
            )}

            {showScriptPanel ? (
              <div className="pm-lyric-panel">
                <div className="pm-lyric-header-mini">
                  {work.coverUrl ? (
                    <img className="pm-lyric-mini-cover" src={work.coverUrl} alt="" />
                  ) : null}
                  <div className="pm-lyric-mini-meta">
                    <div className="pm-lyric-mini-title" title={activeAudio.name}>
                      {stripExt(activeAudio.name)}
                    </div>
                    <div className="pm-lyric-mini-sub">
                      {activeScriptFile?.name}
                      {activeScriptSection ? ` · ${activeScriptSection.title}` : ''}
                      {syncOffsetSec !== 0 || syncRateScale !== 1
                        ? ` · 偏移 ${syncOffsetSec >= 0 ? '+' : ''}${syncOffsetSec.toFixed(1)}s / 速度 ${Math.round(syncRateScale * 100)}%`
                        : parsedScript.hasExactTimestamps
                          ? ' · 精确时间轴'
                          : ' · 按进度自动滚动（拖动可定位）'}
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
                        moved: false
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
                      const dy = e.clientY - ds.startY;
                      if (!ds.moved && Math.abs(dy) > 4) {
                        ds.moved = true;
                        setIsScrubbingLyrics(true);
                      }
                      if (ds.moved) {
                        container.scrollTop = ds.startScrollTop - dy;
                        setScrubFocusIdx(findCenterLyricIndex());
                      }
                    }}
                    onPointerUp={(e) => {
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
                        const targetIdx = findCenterLyricIndex();
                        if (targetIdx >= 0 && targetIdx < lyricLines.length) {
                          seekAudioTo(lyricLines[targetIdx].time);
                        }
                        setIsScrubbingLyrics(false);
                        setScrubFocusIdx(-1);
                      }
                    }}
                    onPointerCancel={() => {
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
                      max={1}
                      step={0.05}
                      value={audioVolume}
                      onChange={(e) => globalAudio.setVolume(Number(e.target.value))}
                    />
                  </div>
                  <button
                    type="button"
                    className="pm-ktv-btn"
                    title="呼出 KTV 悬浮桌面字幕窗"
                    onClick={handleOpenDesktopSubtitle}
                  >
                    <Subtitles size={14} />
                    <span>桌面字幕</span>
                  </button>
                </div>

                <div className="pm-studio-footer-right">
                  {audioGroups.workHasBothSe && (
                    <div className="pm-quality-switcher" title="切换有无音效 / SE 版本">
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
                  )}

                  <div className="pm-quality-switcher" title="切换音质格式">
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
              onClick={() => setReloadToken((t) => t + 1)}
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
                onClick={() => setReloadToken((t) => t + 1)}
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
              else if (file.mediaKind === 'text') metaParts.push(`${ext || 'TXT'}文本/台本`);
              else if (file.mediaKind === 'pdf') metaParts.push('PDF 文档 · 独立窗口');
              else metaParts.push(ext || '文件');
              if (dur) metaParts.push(dur);
              if (size) metaParts.push(size);

              return (
                <button
                  key={file.path}
                  type="button"
                  className={`pm-row ${isActive ? 'active' : ''}`}
                  onClick={() => handleOpenFile(file)}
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
    </div>
  );
}
