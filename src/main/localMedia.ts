import fs from 'node:fs';
import path from 'node:path';
import { app } from 'electron';
import type { WorkRecord, WorkVersionSlot } from '../shared/types';

const IMAGE_EXT_RE = /\.(jpe?g|png|webp|bmp)$/i;
const AUDIO_EXT_RE = /\.(mp3|wav|flac|m4a|ogg|aac|opus|wma)$/i;
const VIDEO_EXT_RE = /\.(mp4|webm|mkv|mov|m4v|avi|wmv|flv|ts|m2ts)$/i;
const EXE_IGNORE_RE = /unins|crash|redist|unitycrash|dxsetup|vc_redist|helper|notification/i;
const COVER_KEYWORD_RE =
  /(?:^|[\s_\-[（(])(cover|jacket|folder|front|main|img_main|package|title|banner|thumb|表紙|ジャケット|パッケージ)/i;
const NOISE_IMAGE_RE =
  /(?:^|[\s_\-/\\])(icon|favicon|sprite|chip|face|mask|button|btn|ui|cursor|tile|tileset|shadow|window|effect|system|font|cursor|bg_tile)(?:$|[\s_\-.\d])/i;

export function getCoversRootDir(): string {
  return path.join(app.getPath('userData'), 'DLsiteClientData', 'Covers');
}

function toSafeFileStem(workId: string): string {
  return workId.replace(/[^a-zA-Z0-9_-]/g, '_').toUpperCase() || 'UNKNOWN';
}

function cleanupOldCoversForWork(coversDir: string, safeId: string): void {
  try {
    const prefix = `${safeId}_`;
    for (const name of fs.readdirSync(coversDir)) {
      if (name.startsWith(prefix)) {
        try {
          fs.unlinkSync(path.join(coversDir, name));
        } catch {
          // ignore
        }
      }
    }
  } catch {
    // ignore
  }
}

export function saveCoverBufferToCache(workId: string, buf: Buffer, ext: string): string {
  const coversDir = getCoversRootDir();
  fs.mkdirSync(coversDir, { recursive: true });
  const safeId = toSafeFileStem(workId);
  cleanupOldCoversForWork(coversDir, safeId);
  const cleanExt = ext.replace(/^\./, '').toLowerCase() || 'jpg';
  const destPath = path.join(coversDir, `${safeId}_${Date.now()}.${cleanExt}`);
  fs.writeFileSync(destPath, buf);
  return `dlsite-play://local-cover?path=${encodeURIComponent(destPath)}`;
}

export function copyLocalImageToCoverCache(workId: string, sourcePath: string): string {
  if (!sourcePath || !fs.existsSync(sourcePath)) return '';
  const stat = fs.statSync(sourcePath);
  if (!stat.isFile() || stat.size === 0) return '';
  const ext = path.extname(sourcePath).toLowerCase() || '.jpg';
  const buf = fs.readFileSync(sourcePath);
  return saveCoverBufferToCache(workId, buf, ext);
}

/**
 * Extracts a DLsite RJ/VJ/BJ work ID from the folder name or top-level entries.
 */
export function extractDlsiteIdFromFolder(folderPath: string): string {
  const baseName = path.basename(folderPath || '');
  const baseMatch = baseName.match(/([RVB]J\d{6,8})/i);
  if (baseMatch?.[1]) return baseMatch[1].toUpperCase();

  try {
    if (fs.existsSync(folderPath) && fs.statSync(folderPath).isDirectory()) {
      const entries = fs.readdirSync(folderPath);
      for (const name of entries.slice(0, 40)) {
        const m = name.match(/([RVB]J\d{6,8})/i);
        if (m?.[1]) return m[1].toUpperCase();
      }
    }
  } catch {
    // ignore
  }
  return '';
}

/**
 * Infers WorkRecord['workType'] by scanning the local folder contents.
 */
export function detectLocalWorkType(installDir: string, exePath: string): WorkRecord['workType'] {
  if (exePath) return 'game';

  let audioCount = 0;
  let videoCount = 0;
  let imageCount = 0;
  let pdfCount = 0;
  let exeCount = 0;
  let scanned = 0;

  const walk = (dir: string, depth: number) => {
    if (depth > 3 || scanned >= 400) return;
    let entries: fs.Dirent[];
    try {
      entries = fs.readdirSync(dir, { withFileTypes: true });
    } catch {
      return;
    }
    for (const entry of entries) {
      if (scanned >= 400) break;
      if (entry.name.startsWith('.') || entry.name === '__MACOSX') continue;
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) {
        walk(full, depth + 1);
      } else if (entry.isFile()) {
        scanned += 1;
        const name = entry.name;
        if (/\.exe$/i.test(name) && !EXE_IGNORE_RE.test(name)) {
          exeCount += 1;
        } else if (AUDIO_EXT_RE.test(name)) {
          audioCount += 1;
        } else if (VIDEO_EXT_RE.test(name)) {
          videoCount += 1;
        } else if (/\.pdf$/i.test(name)) {
          pdfCount += 1;
        } else if (IMAGE_EXT_RE.test(name)) {
          imageCount += 1;
        }
      }
    }
  };

  walk(installDir, 0);

  if (exeCount > 0) return 'game';
  if (audioCount > 0 && audioCount >= videoCount) return 'voice';
  if (videoCount > 0) return 'video';
  if (pdfCount > 0 || imageCount >= 3) return 'comic';
  return 'other';
}

function readSynchsafeInt(buf: Buffer, offset: number): number {
  return (
    ((buf[offset] & 0x7f) << 21) |
    ((buf[offset + 1] & 0x7f) << 14) |
    ((buf[offset + 2] & 0x7f) << 7) |
    (buf[offset + 3] & 0x7f)
  );
}

function extFromMime(mime: string): string {
  const lower = mime.toLowerCase();
  if (lower.includes('png')) return 'png';
  if (lower.includes('webp')) return 'webp';
  if (lower.includes('gif')) return 'gif';
  if (lower.includes('bmp')) return 'bmp';
  return 'jpg';
}

function extractMp3EmbeddedCover(filePath: string): { buf: Buffer; ext: string } | null {
  let fd: number | null = null;
  try {
    fd = fs.openSync(filePath, 'r');
    const header = Buffer.alloc(10);
    if (fs.readSync(fd, header, 0, 10, 0) < 10) return null;
    if (header.toString('ascii', 0, 3) !== 'ID3') return null;

    const version = header[3];
    if (version !== 3 && version !== 4) return null;

    const tagSize = readSynchsafeInt(header, 6);
    const readLen = Math.min(tagSize, 4 * 1024 * 1024);
    if (readLen <= 0) return null;

    const tagBuf = Buffer.alloc(readLen);
    const got = fs.readSync(fd, tagBuf, 0, readLen, 10);
    let pos = 0;

    // Skip extended header if present
    if ((header[5] & 0x40) !== 0 && got >= 4) {
      const extSize = version === 4 ? readSynchsafeInt(tagBuf, 0) : tagBuf.readUInt32BE(0);
      pos += version === 4 ? extSize : extSize + 4;
    }

    while (pos + 10 <= got) {
      const frameId = tagBuf.toString('ascii', pos, pos + 4);
      if (frameId === '\0\0\0\0' || !/^[A-Z0-9]{4}$/.test(frameId)) break;

      const frameSize =
        version === 4 ? readSynchsafeInt(tagBuf, pos + 4) : tagBuf.readUInt32BE(pos + 4);
      pos += 10;
      if (frameSize <= 0 || pos + frameSize > got) break;

      if (frameId === 'APIC') {
        const frame = tagBuf.subarray(pos, pos + frameSize);
        const encoding = frame[0];
        const mimeEnd = frame.indexOf(0x00, 1);
        if (mimeEnd === -1) break;
        const mime = frame.toString('ascii', 1, mimeEnd);
        let descStart = mimeEnd + 2; // skip 0x00 + pictureType byte
        if (descStart >= frame.length) break;

        let imgStart = descStart;
        if (encoding === 1 || encoding === 2) {
          // UTF-16 null terminator (0x00 0x00)
          while (imgStart + 1 < frame.length) {
            if (frame[imgStart] === 0x00 && frame[imgStart + 1] === 0x00) {
              imgStart += 2;
              break;
            }
            imgStart += 2;
          }
        } else {
          const nul = frame.indexOf(0x00, descStart);
          if (nul === -1) break;
          imgStart = nul + 1;
        }

        if (imgStart < frame.length) {
          const imgBuf = Buffer.from(frame.subarray(imgStart));
          if (imgBuf.length >= 1024) {
            return { buf: imgBuf, ext: extFromMime(mime) };
          }
        }
      }

      pos += frameSize;
    }
  } catch {
    // ignore parse errors
  } finally {
    if (fd !== null) {
      try {
        fs.closeSync(fd);
      } catch {
        // ignore
      }
    }
  }
  return null;
}

function extractFlacEmbeddedCover(filePath: string): { buf: Buffer; ext: string } | null {
  let fd: number | null = null;
  try {
    fd = fs.openSync(filePath, 'r');
    const magic = Buffer.alloc(4);
    if (fs.readSync(fd, magic, 0, 4, 0) < 4 || magic.toString('ascii') !== 'fLaC') {
      return null;
    }
    let offset = 4;
    for (let i = 0; i < 64; i++) {
      const hdr = Buffer.alloc(4);
      if (fs.readSync(fd, hdr, 0, 4, offset) < 4) break;
      const isLast = (hdr[0] & 0x80) !== 0;
      const blockType = hdr[0] & 0x7f;
      const blockLen = (hdr[1] << 16) | (hdr[2] << 8) | hdr[3];
      offset += 4;

      if (blockType === 6 && blockLen > 32 && blockLen <= 8 * 1024 * 1024) {
        const block = Buffer.alloc(blockLen);
        if (fs.readSync(fd, block, 0, blockLen, offset) < blockLen) break;
        let p = 4; // picture type
        const mimeLen = block.readUInt32BE(p);
        p += 4;
        const mime = block.toString('ascii', p, p + mimeLen);
        p += mimeLen;
        const descLen = block.readUInt32BE(p);
        p += 4 + descLen;
        p += 16; // width, height, depth, colors
        const dataLen = block.readUInt32BE(p);
        p += 4;
        if (dataLen >= 1024 && p + dataLen <= block.length) {
          return { buf: Buffer.from(block.subarray(p, p + dataLen)), ext: extFromMime(mime) };
        }
      }
      offset += blockLen;
      if (isLast) break;
    }
  } catch {
    // ignore parse errors
  } finally {
    if (fd !== null) {
      try {
        fs.closeSync(fd);
      } catch {
        // ignore
      }
    }
  }
  return null;
}

/**
 * Automatically locates or extracts a cover image for a local work directory:
 * 1) Best cover image inside top 2 directory levels
 * 2) Embedded album art in the first .mp3 or .flac file
 * 3) Executable icon via Electron app.getFileIcon
 */
export async function detectLocalCoverForWork(
  workId: string,
  installDir: string,
  exePath: string
): Promise<string> {
  const candidates: { fullPath: string; score: number; size: number }[] = [];
  const audioFiles: string[] = [];

  const scan = (dir: string, depth: number) => {
    if (depth > 2) return;
    let entries: fs.Dirent[];
    try {
      entries = fs.readdirSync(dir, { withFileTypes: true });
    } catch {
      return;
    }
    entries.sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true, sensitivity: 'base' }));
    for (const entry of entries) {
      if (entry.name.startsWith('.') || entry.name === '__MACOSX') continue;
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) {
        if (!NOISE_IMAGE_RE.test(entry.name)) {
          scan(full, depth + 1);
        }
      } else if (entry.isFile()) {
        if (IMAGE_EXT_RE.test(entry.name)) {
          try {
            const stat = fs.statSync(full);
            if (stat.size >= 4096 && stat.size <= 30 * 1024 * 1024) {
              let score = 0;
              if (COVER_KEYWORD_RE.test(entry.name)) score += 100;
              if (depth === 0) score += 20;
              else if (depth === 1) score += 10;
              if (/^(?:00|01|1)\b/.test(entry.name)) score += 15;
              if (NOISE_IMAGE_RE.test(entry.name)) score -= 80;
              if (stat.size >= 50 * 1024) score += 15;
              else if (stat.size >= 15 * 1024) score += 5;
              candidates.push({ fullPath: full, score, size: stat.size });
            }
          } catch {
            // ignore
          }
        } else if (/\.(mp3|flac)$/i.test(entry.name) && audioFiles.length < 5) {
          audioFiles.push(full);
        }
      }
    }
  };

  if (installDir && fs.existsSync(installDir)) {
    scan(installDir, 0);
  }

  // 1) Best local image file
  if (candidates.length > 0) {
    candidates.sort((a, b) => b.score - a.score || b.size - a.size);
    if (candidates[0].score > -20) {
      const cached = copyLocalImageToCoverCache(workId, candidates[0].fullPath);
      if (cached) return cached;
    }
  }

  // 2) Embedded cover art from first MP3 / FLAC
  for (const audioPath of audioFiles) {
    const extracted = /\.flac$/i.test(audioPath)
      ? extractFlacEmbeddedCover(audioPath)
      : extractMp3EmbeddedCover(audioPath);
    if (extracted) {
      return saveCoverBufferToCache(workId, extracted.buf, extracted.ext);
    }
  }

  // 3) Fallback: game .exe icon
  if (exePath && fs.existsSync(exePath)) {
    try {
      const icon = await app.getFileIcon(exePath, { size: 'large' });
      const png = icon.toPNG();
      if (png && png.length > 0) {
        return saveCoverBufferToCache(workId, png, 'png');
      }
    } catch {
      // ignore
    }
  }

  return '';
}

function normalizeTitleForFuzzy(raw: string, stripBrackets: boolean): string {
  let s = (raw || '').normalize('NFKC').toLowerCase();
  if (stripBrackets) {
    s = s.replace(/\[[^\]]*\]|【[^】]*】|\([^)]*\)|（[^）]*）|「[^」]*」|『[^』]*』/g, ' ');
  }
  s = s
    .replace(/\b(?:ver\.?|v)\s*\d+(?:\.\d+)*[a-z0-9_-]*/gi, ' ')
    .replace(
      /(?:体験版|体验版|製品版|正式版|完整版|完全版|中文版|汉化版|漢化版|简中|繁中|簡中|無修正|无修正|无修|步兵|歩兵|全cg|修正版|修正|dlc|windows版|win版|pc版|dlsite|steam版?)/gi,
      ' '
    )
    .replace(/[\s\-_~!！?？。、,.·・:：;；'"“”‘’/\\|()（）[\]【】「」『』<>《》+～〜]+/g, '');
  return s;
}

function diceBigramSimilarity(a: string, b: string): number {
  if (a.length < 2 || b.length < 2) return 0;
  const map = new Map<string, number>();
  for (let i = 0; i < a.length - 1; i++) {
    const bg = a.slice(i, i + 2);
    map.set(bg, (map.get(bg) || 0) + 1);
  }
  let intersection = 0;
  for (let i = 0; i < b.length - 1; i++) {
    const bg = b.slice(i, i + 2);
    const count = map.get(bg) || 0;
    if (count > 0) {
      intersection += 1;
      map.set(bg, count - 1);
    }
  }
  return (2 * intersection) / (a.length - 1 + (b.length - 1));
}

function longestCommonSubstringLen(a: string, b: string): number {
  if (!a || !b) return 0;
  const n = Math.min(a.length, 120);
  const m = Math.min(b.length, 120);
  const prev = new Uint16Array(m + 1);
  let best = 0;
  for (let i = 1; i <= n; i++) {
    let diag = 0;
    for (let j = 1; j <= m; j++) {
      const temp = prev[j];
      if (a.charCodeAt(i - 1) === b.charCodeAt(j - 1)) {
        const val = diag + 1;
        prev[j] = val;
        if (val > best) best = val;
      } else {
        prev[j] = 0;
      }
      diag = temp;
    }
  }
  return best;
}

function scoreTitlePair(a: string, b: string): number {
  if (!a || !b) return 0;
  if (a === b) return a.length >= 2 ? 100 : 0;

  const minLen = Math.min(a.length, b.length);
  const maxLen = Math.max(a.length, b.length);
  if (minLen < 3) return 0;

  let best = 0;
  if (minLen >= 4 && (a.includes(b) || b.includes(a))) {
    const ratio = minLen / maxLen;
    if (ratio >= 0.42) {
      best = Math.max(best, Math.round(55 + ratio * 40));
    }
  }

  const dice = diceBigramSimilarity(a, b);
  const lcs = longestCommonSubstringLen(a, b);
  const lcsRatio = lcs / minLen;
  if (lcs >= 3 && dice >= 0.45) {
    const combined = Math.round((dice * 0.65 + lcsRatio * 0.35) * 100);
    best = Math.max(best, combined);
  }
  return best;
}

/**
 * Checks whether a title or folder name looks like a DLC / append / expansion / patch.
 */
export function isDlcOrPatchTitle(title: string): boolean {
  return /\b(?:dlc|append|expansion|fandisc|patch|after\s*story)(?:\b|\d)|追加\s*dlc|追加コンテンツ|追加シナリオ|追加エピソード|追加データ|追加パック|追加衣装|追加キャラ|追加ストーリー|追加(?:h|ｈ|エッチ|エロ)?シーン|追加cg|追加ボイス|追加イベント|追加ルート|アペンド|拡張パック|拡張データ|ファンディスク|サイドストーリー|ミニシナリオ|アフター(?:ストーリー|シナリオ|エピソード)?(?:$|[\s!！?？~～\-_()（）[\]【】])|パッチ|翻译补丁|翻譯補丁|汉化补丁|漢化補丁|中文补丁|中文補丁|语言补丁|語言補丁|补丁|補丁/i.test(
    title || ''
  );
}

/**
 * Extracts the base-game title from a DLC title (handles both "Base DLC Sub" and "【DLC】Base").
 */
export function extractDlcBasePrefix(title: string): string {
  const raw = title || '';
  const m = raw.match(
    /^([\s\S]+?)(?:[\s_\-[（(【]+(?:\b(?:dlc|append|expansion|fandisc|patch|after\s*story)(?:\b|\d)|追加\s*dlc|追加コンテンツ|追加シナリオ|追加エピソード|追加データ|追加パック|追加衣装|追加キャラ|追加ストーリー|追加(?:h|ｈ|エッチ|エロ)?シーン|追加cg|追加ボイス|追加イベント|追加ルート|アペンド|拡張パック|拡張データ|ファンディスク|サイドストーリー|ミニシナリオ|アフター(?:ストーリー|シナリオ|エピソード)?|パッチ|翻译补丁|翻譯補丁|汉化补丁|漢化補丁|中文补丁|中文補丁|语言补丁|語言補丁|补丁|補丁)|(?:追加\s*dlc|追加コンテンツ|追加シナリオ|追加エピソード|追加データ|追加パック|追加衣装|追加キャラ|追加ストーリー|追加(?:h|ｈ|エッチ|エロ)?シーン|追加cg|追加ボイス|追加イベント|追加ルート|アペンド|拡張パック|拡張データ|ファンディスク|サイドストーリー|ミニシナリオ|アフター(?:ストーリー|シナリオ|エピソード)?|パッチ|翻译补丁|翻譯補丁|汉化补丁|漢化補丁|中文补丁|中文補丁|语言补丁|語言補丁|补丁|補丁))/i
  );
  if (m?.[1]?.trim()) return m[1].trim();
  const afterPrefix = raw
    .replace(
      /^\s*(?:[\s_\-[（(【]*(?:追加\s*|中国語|日本語|英語|簡体字|繁体字|中文)?(?:dlc|追加コンテンツ|追加シナリオ|追加エピソード|追加データ|追加パック|追加衣装|追加キャラ|追加ストーリー|追加(?:h|ｈ|エッチ|エロ)?シーン|追加cg|追加ボイス|追加イベント|追加ルート|アペンド|append|拡張パック|拡張データ|expansion|ファンディスク|fandisc|サイドストーリー|ミニシナリオ|アフター(?:ストーリー|シナリオ|エピソード)?|パッチ|翻译补丁|翻譯補丁|汉化补丁|漢化補丁|中文补丁|中文補丁|语言补丁|語言補丁|补丁|補丁|patch)(?:[.\s#＃-]?\d+)?[\s_\-\]）)】:：]*)+/i,
      ''
    )
    .trim();
  return afterPrefix && afterPrefix !== raw.trim() ? afterPrefix : '';
}

/**
 * Derives a short human-readable version label from a folder path.
 */
export function deriveVersionLabel(folderPath: string, fallbackIndex = 1): string {
  const base = path.basename(folderPath || '').trim();
  if (!base) return `版本 ${fallbackIndex}`;
  const verMatch = base.match(/(?:ver\.?|v)\s*\d+(?:\.\d+)*[a-z0-9_-]*/i);
  const tagMatch = base.match(/(?:汉化版?|中文版?|繁中|简中|原版|日文版?|无修(?:正)?版?|無修正|完整版|步兵|歩兵)/i);
  if (verMatch && tagMatch) return `${verMatch[0]} ${tagMatch[0]}`;
  if (verMatch) return verMatch[0];
  if (tagMatch) return tagMatch[0];
  return base.length > 26 ? `${base.slice(0, 24)}…` : base;
}

/**
 * Preserves any existing installDir as a version slot and appends/selects the new folder
 * without silently overwriting previous versions.
 */
export function mergeWorkVersionSlot(
  existing: WorkRecord,
  newInstallDir: string,
  newExePath: string,
  customLabel?: string
): { versions: WorkVersionSlot[]; installDir: string; exePath: string } {
  const now = new Date().toISOString();
  const norm = (p: string) => path.resolve(p).toLowerCase();
  const slots: WorkVersionSlot[] = Array.isArray(existing.versions) ? [...existing.versions] : [];

  // Ensure existing installDir is recorded as a version slot before adding another
  if (existing.installDir && fs.existsSync(existing.installDir)) {
    const existKey = norm(existing.installDir);
    if (!slots.some((s) => norm(s.installDir) === existKey)) {
      slots.push({
        id: `ver_${Date.now().toString(36)}_base`,
        label: deriveVersionLabel(existing.installDir, 1),
        installDir: existing.installDir,
        exePath: existing.exePath || '',
        addedAt: existing.installedAt || now
      });
    }
  }

  const newKey = norm(newInstallDir);
  const matchIdx = slots.findIndex((s) => norm(s.installDir) === newKey);
  if (matchIdx >= 0) {
    slots[matchIdx] = {
      ...slots[matchIdx],
      label: customLabel?.trim() || slots[matchIdx].label,
      exePath: newExePath || slots[matchIdx].exePath
    };
  } else {
    slots.push({
      id: `ver_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`,
      label: customLabel?.trim() || deriveVersionLabel(newInstallDir, slots.length + 1),
      installDir: newInstallDir,
      exePath: newExePath,
      addedAt: now
    });
  }

  return {
    versions: slots,
    installDir: newInstallDir,
    exePath: newExePath
  };
}

/**
 * Fuzzy-matches a local folder name against existing library works (prioritizing owned DLsite works).
 */
export function findFuzzyMatchingWork(
  folderName: string,
  allWorks: WorkRecord[],
  minScore = 70
): { work: WorkRecord; score: number } | null {
  const folderFull = normalizeTitleForFuzzy(folderName, false);
  const folderCore = normalizeTitleForFuzzy(folderName, true);
  if (folderFull.length < 2 && folderCore.length < 2) return null;
  const folderIsDlc = isDlcOrPatchTitle(folderName);

  let best: { work: WorkRecord; score: number; ownedBonus: number } | null = null;

  for (const w of allWorks) {
    if (w.workId.startsWith('LOCAL_')) continue;
    const targetIsDlc = isDlcOrPatchTitle(w.title || '');
    // Prevent a DLC/patch folder from mis-matching a base game (and vice versa)
    if (folderIsDlc !== targetIsDlc) continue;
    const tFull = normalizeTitleForFuzzy(w.title || '', false);
    const tCore = normalizeTitleForFuzzy(w.title || '', true);
    if (!tFull && !tCore) continue;

    let score = 0;
    if (folderFull && folderFull === tFull) {
      score = 100;
    } else if (folderCore.length >= 2 && folderCore === tCore) {
      score = 96;
    } else {
      score = Math.max(
        scoreTitlePair(folderCore, tCore),
        scoreTitlePair(folderFull, tFull),
        scoreTitlePair(folderCore, tFull),
        scoreTitlePair(folderFull, tCore)
      );
    }

    if (score >= minScore) {
      const ownedBonus = w.isOwned ? 1 : 0;
      if (
        !best ||
        score > best.score ||
        (score === best.score && ownedBonus > best.ownedBonus)
      ) {
        best = { work: w, score, ownedBonus };
      }
    }
  }

  return best ? { work: best.work, score: best.score } : null;
}
