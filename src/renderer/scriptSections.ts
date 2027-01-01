import type { PlayTreeNode } from '../shared/types';

export interface ScriptSection {
  id: string;
  index: number;
  trackNum: number | null;
  title: string;
  content: string;
  boundTrackKey?: string | null;
  startLine?: number;
  endLine?: number;
}

export interface CustomScriptMarker {
  id: string;
  /** 0-based line index in normalized (\n) rawText */
  lineIndex: number;
  /** Display title for this section/chapter */
  title: string;
  /** Optional explicit binding to normalizeTrackMatchKey(track.name) */
  boundTrackKey?: string | null;
  /** Optional extracted track number */
  trackNum?: number | null;
}

export interface CustomScriptSectionConfig {
  enabled: boolean;
  customRegex?: string;
  markers: CustomScriptMarker[];
  updatedAt: number;
}

export interface RegexPreset {
  id: string;
  label: string;
  pattern: string;
  description: string;
}

export const SCRIPT_REGEX_PRESETS: RegexPreset[] = [
  {
    id: 'track',
    label: 'Track / Tr.',
    pattern: '^(?:[■◆●◇★☆▼▽◎○※#＃=＝\\-－—~～*\\s]*)?(?:track|tr\\.?|トラック|scene|chapter|part|episode|ep\\.?|チャプター|シーン)\\s*0*\\d{1,3}',
    description: '匹配 Track 01 / Tr.1 / トラック1 / Scene 1 等'
  },
  {
    id: 'episode',
    label: '第N话/集/章',
    pattern: '^(?:[■◆●◇★☆▼▽◎○※#＃=＝\\-－—~～*\\s]*)?第\\s*(?:0*\\d{1,3}|[一二三四五六七八九十百]+)\\s*(?:話|话|集|章|幕|トラック|回|編|编|部)',
    description: '匹配 第1話 / 第二章 / 第03集 等'
  },
  {
    id: 'bracket',
    label: '【01】/[01]',
    pattern: '^[【\\[［]\\s*(?:(?:track|tr\\.?|トラック|第)?\\s*0*\\d{1,3}\\s*(?:話|话|集|章)?|[一二三四五六七八九十百]+)\\s*[】\\]］]',
    description: '匹配 【01】 / [1] / 【Track 01】 等'
  },
  {
    id: 'symbol',
    label: '■ / ◆ / ● 标题',
    pattern: '^[■◆●◇★☆▼▽◎○]\\s*\\S+',
    description: '匹配以 ■ ◆ ● ★ 等符号开头的标题行'
  },
  {
    id: 'numdot',
    label: '01. / 1、 编号',
    pattern: '^0*\\d{1,3}\\s*[.．、:：\\-－—]\\s*\\S+',
    description: '匹配 01. 标题 / 1、标题 / 02: 标题 等'
  }
];

export function getExtLabel(name: string): string {
  const m = name.match(/\.([a-z0-9]{2,5})$/i);
  return m ? m[1].toUpperCase() : '';
}

export function stripExt(name: string): string {
  return name.replace(/\.[a-z0-9]{2,5}$/i, '').trim();
}

export function decodeTextBuffer(buf: ArrayBuffer): string {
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

export function normalizeTrackMatchKey(name: string): string {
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

export function toHalfWidthAlnum(str: string): string {
  return str
    .replace(/[\uFF10-\uFF19\uFF21-\uFF3A\uFF41-\uFF5A]/g, (ch) =>
      String.fromCharCode(ch.charCodeAt(0) - 0xfee0)
    )
    .replace(/\u3000/g, ' ');
}

const CIRCLED_NUM_BASE = 0x2460; // ①..⑳ => 1..20

export function parseCircledNumber(ch: string): number | null {
  if (!ch || ch.length !== 1) return null;
  const code = ch.charCodeAt(0);
  if (code >= CIRCLED_NUM_BASE && code <= CIRCLED_NUM_BASE + 19) {
    return code - CIRCLED_NUM_BASE + 1;
  }
  return null;
}

export function extractTrackNumber(name: string): number | null {
  const base = toHalfWidthAlnum(normalizeTrackMatchKey(name));
  const m =
    base.match(/(?:^|[\s_\-[【（(■◆●◇★☆▼▽◎○])(?:tr|track|第)?\s*0*(\d{1,3})(?:[\s._\-】）)話话集章]|$)/i) ||
    base.match(/^0*(\d{1,3})/);
  if (m) {
    const n = Number(m[1]);
    return Number.isFinite(n) ? n : null;
  }
  const mc = base.match(/[\u2460-\u2473]/);
  if (mc) return parseCircledNumber(mc[0]);
  return null;
}

export function parseKanjiOrDigitNumber(raw: string): number | null {
  const trimmed = toHalfWidthAlnum(raw).trim();
  if (/^\d+$/.test(trimmed)) {
    const n = Number(trimmed);
    return Number.isFinite(n) ? n : null;
  }
  if (trimmed.length === 1) {
    const circled = parseCircledNumber(trimmed);
    if (circled !== null) return circled;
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

export function normalizeSectionMatchCore(text: string): string {
  return toHalfWidthAlnum(normalizeTrackMatchKey(text))
    .replace(
      /^(?:[■◆●◇★☆▼▽◎○※#＃=＝\-－—~～*\s]+)?(?:(?:track|tr\.?|トラック|scene|chapter|part|episode|ep\.?|チャプター|シーン)\s*0*\d{1,3}|第\s*(?:0*\d{1,3}|[一二三四五六七八九十百]+)\s*(?:話|话|集|章|幕|トラック|回|編|编|部)|[【\[［]\s*(?:(?:track|tr\.?|トラック|第)?\s*0*\d{1,3}\s*(?:話|话|集|章)?)\s*[】\]］]|0*\d{1,3}|[\u2460-\u2473])(?:[\s.:：\-－—・、_]+|$)/i,
      ''
    )
    .replace(/[\s　「」『』【】\[\]［］（）()\-－—_.:：・、,，。!?！？~～■◆●◇★☆▼▽◎○※#＃=＝*]+/g, '')
    .trim()
    .toLowerCase();
}

export function hasExactTimestampsInText(normalized: string, fileName: string): boolean {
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

export function detectSectionHeading(
  line: string,
  trackCores: Array<{ core: string; num: number | null }>
): { trackNum: number | null; title: string } | null {
  const trimmed = line.trim();
  if (!trimmed || trimmed.length > 72) return null;
  if (/^[=＝\-－—_~～*＊・.。·#＃■◆●◇★☆▼▽◎○\s]+$/.test(trimmed)) return null;
  const hw = toHalfWidthAlnum(trimmed);

  // 1) Explicit Track / Tr. / トラック / Scene / Chapter / Part / Episode (handles full-width digits/letters)
  const mTrack = hw.match(
    /^(?:[■◆●◇★☆▼▽◎○※#＃=＝\-－—~～*\s]*)?(?:track|tr\.?|トラック|scene|chapter|part|episode|ep\.?|チャプター|シーン)\s*0*(\d{1,3})(?:[\s.:：\-－—・、)\]】」』]|$)/i
  );
  if (mTrack) {
    return { trackNum: Number(mTrack[1]), title: trimmed };
  }

  // 2) 第N話 / 第N集 / 第N章 / 第N幕 / 第一話
  const mEpisode = hw.match(
    /^(?:[■◆●◇★☆▼▽◎○※#＃=＝\-－—~～*\s]*)?第\s*(0*\d{1,3}|[一二三四五六七八九十百]+)\s*(?:話|话|集|章|幕|トラック|回|編|编|部)(?:[\s.:：\-－—・、)\]】」』]|$)/
  );
  if (mEpisode) {
    return { trackNum: parseKanjiOrDigitNumber(mEpisode[1]), title: trimmed };
  }

  // 3) 【01】 / [01] / 【Track 01】 / 【第1話】 / （１）
  const mBracket = hw.match(
    /^(?:【|\[|［|（|\()\s*(?:(?:track|tr\.?|トラック)\s*0*(\d{1,3})|第\s*(0*\d{1,3}|[一二三四五六七八九十百]+)\s*(?:話|话|集|章|幕)?|0*(\d{1,3})|([\u2460-\u2473]))\s*(?:】|\]|］|）|\))/i
  );
  if (mBracket) {
    const rawNum = mBracket[1] || mBracket[2] || mBracket[3] || mBracket[4] || '';
    return { trackNum: parseKanjiOrDigitNumber(rawNum), title: trimmed };
  }

  // 4) ■ 01 / ◆ 01 / ● 01 / ☆１ / ★ 01 / ① 标题 or ☆プロローグ / ☆おまけ / ■特典 / Bonus
  const mBulletNum = hw.match(
    /^[■◆●◇★☆▼▽◎○※#＃]\s*(?:0*(\d{1,3})|([\u2460-\u2473]))(?:[\s.:：\-－—・、]|$)/
  );
  if (mBulletNum) {
    const rawNum = mBulletNum[1] || mBulletNum[2] || '';
    return { trackNum: parseKanjiOrDigitNumber(rawNum), title: trimmed };
  }
  const mCircledHead = hw.match(/^([\u2460-\u2473])(?:\s+\S+|$)/);
  if (mCircledHead && trimmed.length <= 40 && !/[。！？!?…]$/.test(trimmed)) {
    return { trackNum: parseCircledNumber(mCircledHead[1]), title: trimmed };
  }
  const mBulletSpecial = hw.match(
    /^[■◆●◇★☆▼▽◎○※#＃【\[［]\s*(?:プロローグ|エピローグ|おまけ|特典|ボーナストラック|bonus(?:\s*track)?|prologue|epilogue|intro|outro|序章|终章|終章|尾声|尾聲|番外|附赠|附贈)/i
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

export function cleanSectionTitle(raw: string): string {
  return raw.replace(/^[■◆●◇★☆▼▽◎○※#＃=＝\-－—\s]+/, '').trim() || raw.trim();
}

export function splitScriptIntoSections(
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
    title: cleanSectionTitle(s.title),
    content: s.bodyLines.join('\n')
  }));
}

export function findMarkersByAutoDetect(
  rawText: string,
  playlist: PlayTreeNode[]
): CustomScriptMarker[] {
  const lines = rawText.replace(/\r\n/g, '\n').replace(/\r/g, '\n').split('\n');
  const trackCores = playlist.map((t) => ({
    core: normalizeSectionMatchCore(t.name),
    num: extractTrackNumber(t.name)
  }));

  const markers: CustomScriptMarker[] = [];
  for (let i = 0; i < lines.length; i++) {
    const trimmed = lines[i].trim();
    if (!trimmed) continue;
    const heading = detectSectionHeading(trimmed, trackCores);
    if (!heading) continue;
    // Avoid creating duplicate adjacent markers on consecutive subtitle lines
    const prev = markers[markers.length - 1];
    if (prev && i - prev.lineIndex === 1) {
      if (prev.trackNum == null && heading.trackNum != null) {
        prev.trackNum = heading.trackNum;
      }
      if (prev.title.length < 48) {
        prev.title = `${prev.title} ${cleanSectionTitle(heading.title)}`.trim();
      }
      continue;
    }
    markers.push({
      id: `m-${i}-${Date.now().toString(36)}`,
      lineIndex: i,
      title: cleanSectionTitle(heading.title),
      trackNum: heading.trackNum,
      boundTrackKey: null
    });
  }
  return markers;
}

export function findMarkersByRegex(
  rawText: string,
  pattern: string,
  ignoreCase = true
): { markers: CustomScriptMarker[]; error: string | null } {
  const trimmedPattern = pattern.trim();
  if (!trimmedPattern) {
    return { markers: [], error: '请输入正则表达式' };
  }
  let re: RegExp;
  try {
    re = new RegExp(trimmedPattern, ignoreCase ? 'i' : '');
  } catch (err) {
    return {
      markers: [],
      error: `正则语法错误：${err instanceof Error ? err.message : String(err)}`
    };
  }

  const lines = rawText.replace(/\r\n/g, '\n').replace(/\r/g, '\n').split('\n');
  const markers: CustomScriptMarker[] = [];
  for (let i = 0; i < lines.length; i++) {
    const trimmed = lines[i].trim();
    if (!trimmed) continue;
    if (re.test(trimmed)) {
      markers.push({
        id: `m-${i}-${markers.length}`,
        lineIndex: i,
        title: cleanSectionTitle(trimmed),
        trackNum: extractTrackNumber(trimmed),
        boundTrackKey: null
      });
    }
  }
  return { markers, error: null };
}

function escapeRegExpLiteral(str: string): string {
  return str.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/**
 * Infer a general chapter-heading regex from a user-selected sample title string.
 * E.g. "【01】出会い" -> "^【\\s*\\d+\\s*】"
 *      "Track 02 - xxx" -> "^Track\\s*\\d+"
 *      "第1話 タイトル" -> "^第\\s*(?:\\d+|[一二三四五六七八九十百]+)\\s*話"
 */
export function inferRegexFromSample(sample: string): string {
  const s = sample.trim();
  if (!s) return '';

  // 1) Track / Tr. / トラック / Scene / Chapter / Part / Episode + number
  const mTrack = s.match(
    /^([■◆●◇★☆▼▽◎○※#＃=＝\-－—~～*\s]*)(track|tr\.?|トラック|scene|chapter|part|episode|ep\.?|チャプター|シーン)(\s*)(\d+)/i
  );
  if (mTrack) {
    const prefix = mTrack[1].trim() ? `${escapeRegExpLiteral(mTrack[1].trim())}\\s*` : '';
    return `^${prefix}${escapeRegExpLiteral(mTrack[2])}\\s*\\d+`;
  }

  // 2) 第N話 / 第N章 / 第N集 ...
  const mEp = s.match(
    /^([■◆●◇★☆▼▽◎○※#＃=＝\-－—~～*\s]*)第(\s*)(?:\d+|[一二三四五六七八九十百]+)(\s*)(話|话|集|章|幕|トラック|回|編|编|部)/
  );
  if (mEp) {
    const prefix = mEp[1].trim() ? `${escapeRegExpLiteral(mEp[1].trim())}\\s*` : '';
    return `^${prefix}第\\s*(?:\\d+|[一二三四五六七八九十百]+)\\s*${escapeRegExpLiteral(mEp[4])}`;
  }

  // 3) Bracketed prefix like 【01】 / [Track 1] / 【タイトル】
  const mBracket = s.match(/^([【\[［（(])([^】\]］）)]+)([】\]］）)])/);
  if (mBracket) {
    const open = escapeRegExpLiteral(mBracket[1]);
    const inner = mBracket[2].trim();
    const close = escapeRegExpLiteral(mBracket[3]);
    if (/\d/.test(inner)) {
      const generalized = escapeRegExpLiteral(inner).replace(/\d+/g, '\\d+');
      return `^${open}\\s*${generalized}\\s*${close}`;
    }
    return `^${open}[^${close}]+${close}`;
  }

  // 4) Leading decorative symbol: ■ / ◆ / ● / ★ / #
  const mSym = s.match(/^([■◆●◇★☆▼▽◎○※#＃]+)\s*(\d+)?/);
  if (mSym) {
    const sym = escapeRegExpLiteral(mSym[1]);
    return mSym[2] ? `^${sym}\\s*\\d+` : `^${sym}\\s*\\S+`;
  }

  // 5) Leading number with separator: 01. / 1、 / 01: / 01 -
  const mNum = s.match(/^\d+(\s*[.．、:：\-－—_]\s*)/);
  if (mNum) {
    const sep = mNum[1].trim();
    return sep ? `^\\d+\\s*${escapeRegExpLiteral(sep)}` : '^\\d+\\s+\\S+';
  }

  // 6) Fallback: replace digits with \d+ and match prefix
  if (/\d+/.test(s)) {
    return `^${escapeRegExpLiteral(s).replace(/\d+/g, '\\d+')}`;
  }
  return escapeRegExpLiteral(s);
}

export function buildSectionsFromCustomMarkers(
  rawText: string,
  markers: CustomScriptMarker[]
): ScriptSection[] {
  const lines = rawText.replace(/\r\n/g, '\n').replace(/\r/g, '\n').split('\n');
  if (lines.length === 0 || markers.length === 0) return [];

  const sorted = [...markers]
    .filter((m) => m.lineIndex >= 0 && m.lineIndex < lines.length)
    .sort((a, b) => a.lineIndex - b.lineIndex);

  // Deduplicate identical lineIndex
  const unique: CustomScriptMarker[] = [];
  for (const m of sorted) {
    if (unique.length === 0 || unique[unique.length - 1].lineIndex !== m.lineIndex) {
      unique.push(m);
    }
  }

  return unique.map((m, idx) => {
    const nextLineIndex = idx + 1 < unique.length ? unique[idx + 1].lineIndex : lines.length;
    const bodySlice = lines
      .slice(m.lineIndex + 1, nextLineIndex)
      .map((l) => l.trim())
      .filter(Boolean);
    const contentLines =
      bodySlice.length > 0
        ? bodySlice
        : [lines[m.lineIndex]?.trim() || m.title].filter(Boolean);

    return {
      id: `custom-${idx}-${m.lineIndex}`,
      index: idx,
      trackNum: m.trackNum ?? extractTrackNumber(m.title),
      title: m.title.trim() || `第 ${idx + 1} 节`,
      content: contentLines.join('\n'),
      boundTrackKey: m.boundTrackKey || null,
      startLine: m.lineIndex,
      endLine: Math.max(m.lineIndex, nextLineIndex - 1)
    };
  });
}

export function matchBestScriptSectionForTrack(
  track: PlayTreeNode | null,
  playlist: PlayTreeNode[],
  sections: ScriptSection[]
): ScriptSection | null {
  if (sections.length === 0) return null;
  if (!track) return sections[0];

  const trackKey = normalizeTrackMatchKey(track.name);

  // 1) Explicit user track binding has absolute priority
  const bound = sections.find((s) => s.boundTrackKey && s.boundTrackKey === trackKey);
  if (bound) return bound;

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

function getCustomSectionsStorageKey(workId: string, scriptPath: string): string {
  return `dlsite_script_sections_v1:${workId}:${scriptPath}`;
}

export function loadCustomScriptSections(
  workId: string,
  scriptPath: string
): CustomScriptSectionConfig | null {
  try {
    const raw = localStorage.getItem(getCustomSectionsStorageKey(workId, scriptPath));
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<CustomScriptSectionConfig>;
    if (!parsed || !Array.isArray(parsed.markers)) return null;
    return {
      enabled: Boolean(parsed.enabled),
      customRegex: typeof parsed.customRegex === 'string' ? parsed.customRegex : '',
      markers: parsed.markers
        .filter(
          (m): m is CustomScriptMarker =>
            Boolean(m) && typeof m.lineIndex === 'number' && Number.isFinite(m.lineIndex)
        )
        .map((m, i) => ({
          id: typeof m.id === 'string' && m.id ? m.id : `m-${m.lineIndex}-${i}`,
          lineIndex: Math.max(0, Math.floor(m.lineIndex)),
          title: typeof m.title === 'string' ? m.title : `第 ${i + 1} 节`,
          boundTrackKey: typeof m.boundTrackKey === 'string' ? m.boundTrackKey : null,
          trackNum: typeof m.trackNum === 'number' && Number.isFinite(m.trackNum) ? m.trackNum : null
        })),
      updatedAt: typeof parsed.updatedAt === 'number' ? parsed.updatedAt : Date.now()
    };
  } catch {
    return null;
  }
}

export function saveCustomScriptSections(
  workId: string,
  scriptPath: string,
  config: CustomScriptSectionConfig
): void {
  try {
    localStorage.setItem(getCustomSectionsStorageKey(workId, scriptPath), JSON.stringify(config));
  } catch {
    // ignore storage quota errors
  }
}

export function clearCustomScriptSections(workId: string, scriptPath: string): void {
  try {
    localStorage.removeItem(getCustomSectionsStorageKey(workId, scriptPath));
  } catch {
    // ignore
  }
}
