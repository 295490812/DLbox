import { BrowserWindow, session } from 'electron';
import type {
  CartItem,
  CartPageData,
  FollowListData,
  FollowListFolder,
  FollowListItem,
  OwnedCoupon,
  StoreSite,
  StoreWorkItem,
  UpgradeNotification,
  UserProfile,
  WishlistData,
  WorkType
} from '../shared/types';
import { getWork } from './db';
import { getLoginStatus } from './dlsite';
import {
  ensureAdultCookie,
  extractProductIdsFromHtml,
  fetchBatchInfoAjax,
  hydrateWorkIds
} from './store';

const BROWSER_UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Safari/537.36';

async function fetchAuthedHtml(url: string): Promise<string> {
  const res = await session.defaultSession.fetch(url, {
    credentials: 'include',
    headers: {
      'User-Agent': BROWSER_UA,
      'Accept-Language': 'zh-CN,zh;q=0.9,ja;q=0.8'
    }
  });
  if (!res.ok) return '';
  return res.text();
}

function parsePointsFromText(text: string, allowLoosePt = false): number | undefined {
  if (!text) return undefined;
  const patterns = [
    /"(?:available_point|current_point|user_point|total_point|hold_point|point_balance)"\s*:\s*"?(\d{1,10})"?/i,
    /(?:持有|保有|所持|拥有|可用|当前|剩余)(?:点数|ポイント|DLポイント|Points?)\s*[:：]?\s*(?:<[^>]+>\s*)*([0-9][0-9,]{0,9})\s*(?:<[^>]+>\s*)*pt\b/i,
    /class="[^"]*(?:point_num|point_total|user_point|dl_point|mypage_point|header_point)[^"]*"[^>]*>\s*(?:<[^>]+>\s*)*([0-9][0-9,]{0,9})\s*(?:<[^>]+>\s*)*(?:pt|円)?/i,
    /data-(?:point|user-point)="([0-9,]{1,10})"/i
  ];
  if (allowLoosePt) {
    patterns.push(/(?:点数|ポイント|Points?)\s*[:：]?\s*(?:<[^>]+>\s*)*([0-9][0-9,]{0,9})\s*(?:<[^>]+>\s*)*pt\b/i);
    patterns.push(/\b([1-9][0-9,]{0,8})\s*pt\b/i);
  }
  for (const re of patterns) {
    const m = text.match(re);
    if (m?.[1]) {
      const n = Number(m[1].replace(/,/g, ''));
      if (!Number.isNaN(n) && n >= 0) return n;
    }
  }
  return undefined;
}

function parseDisplayNameFromHtml(html: string): string {
  if (!html) return '';
  const patterns = [
    /"(?:nickname|user_name|member_name|display_name|account_name)"\s*:\s*"([^"\\]{1,40})"/i,
    /class="[^"]*(?:account_name|user_name|mypage_name|nickname|member_name|header_user_name)[^"]*"[^>]*>\s*([^<]{1,40})\s*</i,
    /data-(?:user-name|nickname|login-id)="([^"]{1,40})"/i,
    /"(?:login_id|customer_id)"\s*:\s*"([^"\\]{1,40})"/i,
    /(?:你好|欢迎)[，,、\s]*([^<\r\n]{1,30})(?:先生|小姐|さん|！|!)?/,
    /([^\s<>「」『』]{1,30})\s*さん/
  ];
  for (const re of patterns) {
    const m = html.match(re);
    if (m?.[1]) {
      const cleaned = m[1].replace(/\s+/g, ' ').trim();
      if (cleaned && !/^(?:guest|ゲスト|游客|未登录|login|null|undefined)$/i.test(cleaned)) {
        return cleaned;
      }
    }
  }
  return '';
}

async function fetchProfileViaHiddenWindow(): Promise<{
  displayName?: string;
  avatarUrl?: string;
  points?: number;
}> {
  return new Promise((resolve) => {
    let settled = false;
    let triedPointPage = false;
    const win = new BrowserWindow({
      show: false,
      width: 1100,
      height: 800,
      webPreferences: {
        contextIsolation: true,
        nodeIntegration: false
      }
    });

    const partial: { displayName?: string; avatarUrl?: string; points?: number } = {};

    const finish = (res: { displayName?: string; avatarUrl?: string; points?: number }) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      if (!win.isDestroyed()) win.destroy();
      resolve(res);
    };

    const timer = setTimeout(() => finish(partial), 12000);

    win.webContents.on('did-finish-load', async () => {
      try {
        for (let attempt = 0; attempt < 6; attempt++) {
          if (settled || win.isDestroyed()) return;
          const result = (await win.webContents.executeJavaScript(`
            (() => {
              const text = (document.body && document.body.innerText) || '';
              let points = null;
              const m1 = text.match(/(?:持有|保有|所持|拥有|可用|当前|剩余)?(?:点数|ポイント|DLポイント|Points?)\\s*[:：]?\\s*([0-9,]+)\\s*pt/i);
              const m2 = text.match(/([0-9,]+)\\s*pt\\b/i);
              const raw = (m1 && m1[1]) || (m2 && m2[1]);
              if (raw) points = Number(raw.replace(/,/g, ''));

              let displayName = '';
              const nameEl = document.querySelector('[class*="account_name"], [class*="user_name"], [class*="nickname"], [class*="member_name"], .user_name, .mypage_name, .user_id');
              if (nameEl) displayName = (nameEl.textContent || '').trim();
              if (!displayName) {
                const gm = text.match(/(?:你好|欢迎)[，,、\\s]*([^\\r\\n]{1,24})(?:先生|小姐|さん|！|!)?/) || text.match(/([^\\s「」『』]{1,24})\\s*さん/);
                if (gm && gm[1]) displayName = gm[1].trim();
              }
              if (/^(?:guest|ゲスト|游客|未登录)$/i.test(displayName)) displayName = '';

              const avatarEl = document.querySelector('img[class*="avatar"], img[class*="user_icon"], img[class*="account_icon"]');
              const avatarUrl = avatarEl ? (avatarEl.getAttribute('src') || '') : '';
              return { points, displayName, avatarUrl, url: location.href };
            })()
          `)) as { points: number | null; displayName: string; avatarUrl: string; url: string };

          if (result) {
            if (result.points !== null && partial.points === undefined) {
              partial.points = result.points;
            }
            if (result.displayName && !partial.displayName) {
              partial.displayName = result.displayName;
            }
            if (result.avatarUrl && !partial.avatarUrl) {
              partial.avatarUrl = result.avatarUrl.startsWith('//')
                ? `https:${result.avatarUrl}`
                : result.avatarUrl;
            }
            if (partial.points !== undefined && partial.displayName) {
              finish(partial);
              return;
            }
          }
          await new Promise((r) => setTimeout(r, 400));
        }

        if (partial.points === undefined && !triedPointPage && !settled && !win.isDestroyed()) {
          triedPointPage = true;
          void win.loadURL('https://www.dlsite.com/home/mypage/point');
          return;
        }
        finish(partial);
      } catch {
        finish(partial);
      }
    });

    win.webContents.on('did-fail-load', () => {
      if (!triedPointPage) {
        triedPointPage = true;
        void win.loadURL('https://www.dlsite.com/home/mypage/point');
        return;
      }
      finish(partial);
    });

    void win.loadURL('https://www.dlsite.com/home/mypage');
  });
}

export async function getUserProfile(): Promise<UserProfile> {
  const status = await getLoginStatus();
  if (!status.loggedIn) {
    return { loggedIn: false, displayName: '未登录', avatarUrl: '', points: undefined };
  }

  let displayName = 'DLsite 用户';
  let avatarUrl = '';
  let points: number | undefined;

  try {
    // 1. Fast JSON check via member status API
    const memberStatusEndpoints = [
      { url: 'https://www.dlsite.com/maniax/load/member/status', referer: 'https://www.dlsite.com/maniax/' },
      { url: 'https://www.dlsite.com/home/load/member/status', referer: 'https://www.dlsite.com/home/' }
    ];
    for (const { url: msUrl, referer } of memberStatusEndpoints) {
      try {
        const res = await session.defaultSession.fetch(msUrl, {
          credentials: 'include',
          headers: {
            'User-Agent': BROWSER_UA,
            'Accept-Language': 'zh-CN,zh;q=0.9,ja;q=0.8',
            'X-Requested-With': 'XMLHttpRequest',
            Referer: referer
          }
        });
        if (!res.ok) continue;
        const json = (await res.json()) as Record<string, any>;
        // Never abort to "未登录" here since getLoginStatus() already confirmed login;
        // one floor endpoint may return null fields while the other or mypage HTML succeeds.
        if (json.login_id === null && json.customer_id === null) {
          continue;
        }
        if (points === undefined) {
          for (const k of ['available_point', 'user_point', 'total_point', 'hold_point', 'point']) {
            if (json[k] !== undefined && json[k] !== null && !Number.isNaN(Number(json[k]))) {
              points = Number(json[k]);
              break;
            }
          }
        }
        if (displayName === 'DLsite 用户') {
          for (const k of ['nickname', 'user_name', 'member_name', 'display_name', 'login_id', 'customer_id']) {
            const v = json[k];
            if (typeof v === 'string' && v.trim()) {
              displayName = v.trim();
              break;
            }
          }
        }
        if (!avatarUrl && typeof json.avatar_url === 'string' && json.avatar_url) {
          avatarUrl = json.avatar_url.startsWith('//') ? `https:${json.avatar_url}` : json.avatar_url;
        }
      } catch {
        // Continue to HTML fallback
      }
    }

    // 2. HTML fetch fallback from mypage & point pages
    if (points === undefined || displayName === 'DLsite 用户') {
      const [mypageHtml, pointHtml] = await Promise.all([
        fetchAuthedHtml('https://www.dlsite.com/maniax/mypage').then((h) => h || fetchAuthedHtml('https://www.dlsite.com/home/mypage')),
        fetchAuthedHtml('https://www.dlsite.com/maniax/mypage/point').then((h) => h || fetchAuthedHtml('https://www.dlsite.com/home/mypage/point'))
      ]);

      if (points === undefined && pointHtml) {
        points = parsePointsFromText(pointHtml, true);
      }

      if (mypageHtml) {
        if (displayName === 'DLsite 用户') {
          const parsedName = parseDisplayNameFromHtml(mypageHtml);
          if (parsedName) displayName = parsedName;
        }

        if (!avatarUrl) {
          const avatarMatch = mypageHtml.match(
            /class="[^"]*(?:avatar|user_icon|account_icon)[^"]*"[^>]*src="([^"]+)"/i
          );
          if (avatarMatch?.[1]) {
            avatarUrl = avatarMatch[1].startsWith('//') ? `https:${avatarMatch[1]}` : avatarMatch[1];
          }
        }

        if (points === undefined) {
          points = parsePointsFromText(mypageHtml);
        }
      }
    }

    // 3. Hidden Chromium window fallback when pages require JS/Cloudflare
    if (points === undefined || displayName === 'DLsite 用户') {
      const domProfile = await fetchProfileViaHiddenWindow();
      if (points === undefined && domProfile.points !== undefined) points = domProfile.points;
      if (displayName === 'DLsite 用户' && domProfile.displayName) {
        displayName = domProfile.displayName;
      }
      if (!avatarUrl && domProfile.avatarUrl) {
        avatarUrl = domProfile.avatarUrl;
      }
    }
  } catch {
    // Keep fallback profile
  }

  return { loggedIn: true, displayName, avatarUrl, points };
}

function decodeBasicHtmlEntities(text: string): string {
  return text
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#0*39;|&apos;/gi, "'")
    .replace(/&#x([0-9a-f]+);/gi, (_, hex) => {
      const code = parseInt(hex, 16);
      return Number.isNaN(code) ? '' : String.fromCodePoint(code);
    })
    .replace(/&#(\d+);/g, (_, dec) => {
      const code = parseInt(dec, 10);
      return Number.isNaN(code) ? '' : String.fromCodePoint(code);
    });
}

function htmlToPlainLines(fragment: string): string {
  const cleaned = fragment
    .replace(/<script[\s\S]*?<\/script>/gi, '')
    .replace(/<style[\s\S]*?<\/style>/gi, '')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/(?:p|div|li|tr|dd|dt|h[1-6])>/gi, '\n')
    .replace(/<[^>]+>/g, '');
  return decodeBasicHtmlEntities(cleaned)
    .split(/\r?\n/)
    .map((line) => line.replace(/\s+/g, ' ').trim())
    .filter(Boolean)
    .join('\n');
}

interface ParsedUpgradeExtra {
  updatedAt?: string;
  updateTags: string[];
  updateComment?: string;
}

function parseUpgradeDetailsFromHtml(html: string): Map<string, ParsedUpgradeExtra> {
  const map = new Map<string, ParsedUpgradeExtra>();
  if (!html) return map;

  // Locate each unique work ID's first appearance in the upgrade list
  const idRegex = /product_id\/([A-Z]{2}\d{5,9})/gi;
  const occurrences: { id: string; index: number }[] = [];
  const seenPos = new Set<string>();
  let m: RegExpExecArray | null;
  while ((m = idRegex.exec(html)) !== null) {
    const id = m[1].toUpperCase();
    if (!seenPos.has(id)) {
      seenPos.add(id);
      occurrences.push({ id, index: m.index });
    }
  }

  const knownTagRe =
    /(修改错字|BUG修复|内容添加|新增内容|图像修正|画像修正|音声修正|声音修正|文本修正|功能添加|其他修正|誤字修正|バグ修正|内容追加|高画質化|音声追加|機能追加|仕様変更|テキスト修正|不具合修正|その他)/g;

  const ignoreUiWords = new Set([
    '下载',
    'ダウンロード',
    'download',
    '更新履历',
    '更新履歴',
    '版本信息',
    'バージョンアップ情報',
    '作品信息',
    '作品情報',
    'dlsite',
    '已购买',
    '購入済み',
    'play',
    '查看',
    '详细',
    '詳細'
  ]);

  for (let i = 0; i < occurrences.length; i++) {
    const { id, index } = occurrences[i];
    const nextIndex = i + 1 < occurrences.length ? occurrences[i + 1].index : html.length;
    const chunk = html.slice(index, Math.min(nextIndex, index + 6000));

    // 1. Extract update date (e.g. 2026年12月21日 or 2026/12/21)
    let updatedAt: string | undefined;
    const dateMatch = chunk.match(/(\d{4})\s*[年/-]\s*(\d{1,2})\s*[月/-]\s*(\d{1,2})\s*日?/);
    if (dateMatch) {
      const y = dateMatch[1];
      const mo = dateMatch[2].padStart(2, '0');
      const d = dateMatch[3].padStart(2, '0');
      updatedAt = `${y}-${mo}-${d}`;
    }

    // 2. Extract update category tags
    const tags: string[] = [];
    const addTag = (raw: string) => {
      const t = raw.replace(/\s+/g, ' ').trim();
      if (!t || t.length > 18) return;
      if (ignoreUiWords.has(t.toLowerCase())) return;
      if (/^[A-Z]{2}\d{5,9}$/i.test(t)) return;
      if (/^\d{4}[年/-]\d{1,2}[月/-]\d{1,2}/.test(t)) return;
      if (!tags.includes(t)) tags.push(t);
    };

    const tagElRe =
      /<(?:span|li|dd|div)[^>]*class="[^"]*(?:update_type|upgrade_type|work_update_type|icon_update|update_icon|update_tag|badge|label)[^"]*"[^>]*>([\s\S]*?)<\/(?:span|li|dd|div)>/gi;
    let tm: RegExpExecArray | null;
    while ((tm = tagElRe.exec(chunk)) !== null) {
      const text = htmlToPlainLines(tm[1]);
      for (const line of text.split('\n')) {
        addTag(line);
      }
    }

    // Also match known DLsite update tag labels inside short elements
    const shortElRe = /<(?:span|li|dd|p|div)[^>]*>([^<]{2,18})<\/(?:span|li|dd|p|div)>/gi;
    while ((tm = shortElRe.exec(chunk)) !== null) {
      const text = decodeBasicHtmlEntities(tm[1]).trim();
      if (knownTagRe.test(text)) {
        knownTagRe.lastIndex = 0;
        addTag(text);
      }
      knownTagRe.lastIndex = 0;
    }

    // 3. Extract update comment / changelog body
    let updateComment = '';
    const commentPatterns = [
      /<(?:div|p|td|dd)[^>]*class="[^"]*(?:update_comment|work_update_comment|upgrade_comment|update_text|upgrade_text|work_update_text|update_body|update_detail|comment_text|comment)[^"]*"[^>]*>([\s\S]*?)<\/(?:div|p|td|dd)>/i,
      /<td[^>]*class="[^"]*(?:info|note|message|desc)[^"]*"[^>]*>([\s\S]*?)<\/td>/i
    ];
    for (const re of commentPatterns) {
      const cm = chunk.match(re);
      if (cm?.[1]) {
        const parsed = htmlToPlainLines(cm[1]);
        if (parsed && parsed.length >= 2) {
          updateComment = parsed;
          break;
        }
      }
    }

    // Fallback: take text right after the update date up to end of row/block
    if (!updateComment && dateMatch && dateMatch.index !== undefined) {
      let afterDate = chunk.slice(dateMatch.index + dateMatch[0].length);
      // Stop before footer/pagination/sidebar markers if this is the last item
      const stopIdx = afterDate.search(/<(?:footer|nav|aside)|class="[^"]*(?:page_no|pagination|footer|pager|guide_box|mypage_menu)[^"]*"/i);
      if (stopIdx > 0) afterDate = afterDate.slice(0, stopIdx);
      // Strip buttons/links that are just "下载" / "Download"
      afterDate = afterDate
        .replace(/<a[^>]*>\s*(?:下载|ダウンロード|Download)\s*<\/a>/gi, '')
        .replace(/<button[\s\S]*?<\/button>/gi, '');
      const rawLines = htmlToPlainLines(afterDate)
        .split('\n')
        .filter((line) => {
          const low = line.toLowerCase();
          if (ignoreUiWords.has(low)) return false;
          if (tags.includes(line)) return false;
          if (/^[A-Z]{2}\d{5,9}$/i.test(line)) return false;
          if (/^\d{4}\s*[年/-]\s*\d{1,2}\s*[月/-]\s*\d{1,2}\s*日?$/.test(line)) return false;
          return true;
        });
      if (rawLines.length > 0) {
        updateComment = rawLines.slice(0, 12).join('\n');
      }
    }

    map.set(id, {
      updatedAt,
      updateTags: tags,
      updateComment: updateComment || undefined
    });
  }

  return map;
}

export async function fetchUpgradeNotifications(): Promise<UpgradeNotification[]> {
  await ensureAdultCookie();
  const urls = [
    'https://www.dlsite.com/home/mypage/upgrade',
    'https://www.dlsite.com/maniax/mypage/upgrade'
  ];

  const seen = new Set<string>();
  const orderedIds: string[] = [];
  const detailMap = new Map<string, ParsedUpgradeExtra>();

  for (const url of urls) {
    try {
      const html = await fetchAuthedHtml(url);
      if (!html) continue;
      const parsedMap = parseUpgradeDetailsFromHtml(html);
      for (const [id, extra] of parsedMap.entries()) {
        const existing = detailMap.get(id);
        if (!existing || (!existing.updateComment && extra.updateComment)) {
          detailMap.set(id, extra);
        }
      }
      for (const id of extractProductIdsFromHtml(html, 50)) {
        if (!seen.has(id)) {
          seen.add(id);
          orderedIds.push(id);
        }
      }
    } catch {
      // Ignore
    }
  }

  if (orderedIds.length === 0) return [];
  const hydrated = await hydrateWorkIds(orderedIds.slice(0, 40), 'maniax', 8);

  return hydrated.map((item) => {
    const local = getWork(item.workId);
    const extra = detailMap.get(item.workId.toUpperCase());
    return {
      workId: item.workId,
      title: item.title,
      circleName: item.circleName,
      coverUrl: item.coverUrl,
      productUrl: item.productUrl,
      updatedAt: extra?.updatedAt || item.remoteUpdatedAt,
      isInstalled: Boolean(local?.status === 'installed'),
      updateTags: extra?.updateTags && extra.updateTags.length > 0 ? extra.updateTags : undefined,
      updateComment: extra?.updateComment
    };
  });
}

function extractCartIdsFromHtml(html: string): string[] {
  const seen = new Set<string>();
  const ids: string[] = [];
  const patterns = [
    /data-component="cart-now-item"[^>]*data-(?:workno|product-id)="([A-Z]{2}\d{5,9})"/gi,
    /id="buy_now_([A-Z]{2}\d{5,9})"/gi
  ];
  for (const re of patterns) {
    let m: RegExpExecArray | null;
    while ((m = re.exec(html)) !== null) {
      const id = m[1].toUpperCase();
      if (!seen.has(id)) {
        seen.add(id);
        ids.push(id);
      }
    }
  }
  return ids;
}

async function getDlsiteCsrfToken(site: StoreSite = 'maniax'): Promise<string | null> {
  try {
    const res = await session.defaultSession.fetch(
      `https://www.dlsite.com/${site}/load/member/status`,
      {
        credentials: 'include',
        headers: {
          'User-Agent': BROWSER_UA,
          'Accept-Language': 'zh-CN,zh;q=0.9,ja;q=0.8',
          'X-Requested-With': 'XMLHttpRequest',
          Referer: `https://www.dlsite.com/${site}/`
        }
      }
    );
    if (!res.ok) return null;
    const data = (await res.json()) as { csrf_token?: string | null };
    return typeof data?.csrf_token === 'string' && data.csrf_token ? data.csrf_token : null;
  } catch {
    return null;
  }
}

async function postCartAjax(
  site: StoreSite,
  params: Record<string, string>,
  needCsrf: boolean
): Promise<{ ok: boolean; code: string; msg: string }> {
  const csrfToken = needCsrf
    ? (await getDlsiteCsrfToken(site)) || (await getDlsiteCsrfToken(site === 'maniax' ? 'home' : 'maniax'))
    : null;
  const body = new URLSearchParams(params).toString();
  const res = await session.defaultSession.fetch(`https://www.dlsite.com/${site}/cart/ajax`, {
    method: 'POST',
    credentials: 'include',
    headers: {
      'User-Agent': BROWSER_UA,
      'Accept-Language': 'zh-CN,zh;q=0.9,ja;q=0.8',
      'Content-Type': 'application/x-www-form-urlencoded',
      'X-Requested-With': 'XMLHttpRequest',
      Origin: 'https://www.dlsite.com',
      Referer: `https://www.dlsite.com/${site}/`,
      ...(csrfToken ? { 'X-CSRF-Token': csrfToken } : {})
    },
    body
  });
  if (!res.ok) {
    return { ok: false, code: '-1', msg: `HTTP ${res.status}` };
  }
  const raw = await res.text();
  const trimmed = raw.trim();
  if (trimmed.startsWith('{')) {
    try {
      const json = JSON.parse(trimmed) as {
        result_code?: string | number;
        code?: string | number;
        res_msg?: string;
        msg?: string;
        message?: string;
        status?: string;
      };
      const code = String(json.result_code ?? json.code ?? (json.status === 'ok' ? '0' : '-1'));
      const msg = json.res_msg || json.msg || json.message || '';
      return { ok: code !== '-1' && json.status !== 'error', code, msg };
    } catch {
      // Fall through to XML parsing
    }
  }
  const codeMatch = raw.match(/<result_code>([^<]*)<\/result_code>/i);
  const msgMatch = raw.match(/<res_msg>([^<]*)<\/res_msg>/i);
  const code = codeMatch?.[1]?.trim() ?? '-1';
  const msg = msgMatch?.[1]?.trim() ?? '';
  return { ok: code !== '-1', code, msg };
}

async function fetchWishlistIds(): Promise<string[]> {
  await ensureAdultCookie();
  const urls = [
    'https://www.dlsite.com/maniax/mypage/wishlist',
    'https://www.dlsite.com/home/mypage/wishlist'
  ];

  const seen = new Set<string>();
  const ids: string[] = [];

  for (const url of urls) {
    try {
      const html = await fetchAuthedHtml(url);
      if (!html) continue;
      for (const id of extractProductIdsFromHtml(html, 60)) {
        if (!seen.has(id)) {
          seen.add(id);
          ids.push(id);
        }
      }
    } catch {
      // Ignore
    }
  }
  return ids;
}

async function fetchCartIds(): Promise<string[]> {
  const entries = await fetchParsedCartEntries();
  if (entries.length > 0) {
    return entries.map((e) => e.workId);
  }
  await ensureAdultCookie();
  const urls = [
    'https://www.dlsite.com/maniax/cart',
    'https://www.dlsite.com/home/cart'
  ];

  const seen = new Set<string>();
  const ids: string[] = [];

  for (const url of urls) {
    try {
      const html = await fetchAuthedHtml(url);
      if (!html) continue;
      for (const id of extractCartIdsFromHtml(html)) {
        if (!seen.has(id)) {
          seen.add(id);
          ids.push(id);
        }
      }
    } catch {
      // Ignore
    }
  }
  return ids;
}

export async function getCartAndWishlistIds(): Promise<{
  cartIds: string[];
  wishlistIds: string[];
}> {
  const [cartIds, wishlistIds] = await Promise.all([fetchCartIds(), fetchWishlistIds()]);
  return { cartIds, wishlistIds };
}

export async function fetchWishlist(): Promise<StoreWorkItem[]> {
  const ids = await fetchWishlistIds();
  return hydrateWorkIds(ids.slice(0, 50), 'maniax', 8);
}

function normalizeCouponText(s: string): string {
  return s.replace(/[\s\u3000]+/g, ' ').trim();
}

function pickBestCouponTargetUrl(links: { href: string; text: string }[]): string | undefined {
  const valid = links
    .map((l) => ({
      href: l.href.startsWith('/') ? `https://www.dlsite.com${l.href}` : l.href,
      text: normalizeCouponText(l.text)
    }))
    .filter(
      (l) =>
        /^https?:\/\//i.test(l.href) &&
        !/\/mypage\/coupon(?:\/|$|\?)/i.test(l.href) &&
        !/javascript:/i.test(l.href)
    );
  if (valid.length === 0) return undefined;

  const priorityMatchers: ((l: { href: string; text: string }) => boolean)[] = [
    (l) => /\/work\/=\/product_id\/[RVB]J\d+/i.test(l.href),
    (l) => /\/circle\/profile\//i.test(l.href),
    (l) => /查看对象作品|対象作品|作品詳細|詳細ページ/i.test(l.text),
    (l) => /\/(?:fsr|campaign|coupon)\//i.test(l.href) || /coupon_id|series_id|maker_id/i.test(l.href),
    (l) => /dlsite\.com|comipo/i.test(l.href)
  ];
  for (const matcher of priorityMatchers) {
    const hit = valid.find(matcher);
    if (hit) return hit.href;
  }
  return valid[0]?.href;
}

function parseCouponConditions(
  title: string,
  conditionText: string,
  targetUrls: string[] = []
): Partial<OwnedCoupon> {
  const urlsText = targetUrls.join(' ');
  const combined = `${title} ${conditionText} ${urlsText}`;
  const out: Partial<OwnedCoupon> = {};

  // Specific circle IDs (RG...)
  const makerMatches = [...combined.matchAll(/\b(RG\d{4,10})\b/gi)].map((m) => m[1].toUpperCase());
  if (makerMatches.length > 0) {
    out.makerIds = [...new Set(makerMatches)];
  }

  // Specific work IDs (RJ.../VJ.../BJ...)
  const workMatches = [...combined.matchAll(/\b([RVB]J\d{6,9})\b/gi)].map((m) => m[1].toUpperCase());
  if (workMatches.length > 0) {
    out.workIds = [...new Set(workMatches)];
  }

  // Minimum price (e.g. 500円以上 / 满500日元 / 1,000円以上)
  const minPriceMatch =
    combined.match(/([0-9,]+)\s*(?:円|日元|JPY)\s*(?:以上|起)/i) ||
    combined.match(/满\s*([0-9,]+)\s*(?:円|日元|JPY)?/i);
  if (minPriceMatch?.[1]) {
    const n = Number(minPriceMatch[1].replace(/,/g, ''));
    if (!Number.isNaN(n) && n > 0) out.minPriceJpy = n;
  }

  // Maximum price cap (e.g. 最高1,099日元 / 1,099円以下 / 上限1,099円)
  const maxPriceMatch =
    combined.match(/(?:最高|上限|最多)\s*([0-9,]+)\s*(?:円|日元|JPY)/i) ||
    combined.match(/([0-9,]+)\s*(?:円|日元|JPY)\s*(?:以下|以内|まで|上限)/i);
  if (maxPriceMatch?.[1]) {
    const n = Number(maxPriceMatch[1].replace(/,/g, ''));
    if (!Number.isNaN(n) && n > 0) out.maxPriceJpy = n;
  }

  // Official translation works only
  if (/翻译作品|翻訳作品|公式翻訳|translated\s*work/i.test(combined)) {
    out.translatedOnly = true;
  }

  // Exclude already-discounted works
  if (
    /割引.*(?:対象外|不可|併用不可)|セール.*(?:対象外|不可)|不可与.*折扣|打折.*不可用|不能.*折扣.*并用/i.test(
      combined
    )
  ) {
    out.excludeSale = true;
  }

  // Site / floor scopes
  const scopes = new Set<string>();
  const isComipo = /comipo|コミポ|\/books\/|\/comic\//i.test(combined);
  if (isComipo) {
    scopes.add('books');
    scopes.add('comic');
  }
  for (const url of targetUrls) {
    if (/\/mypage\//i.test(url)) continue;
    if (/\/maniax\//i.test(url)) scopes.add('maniax');
    if (/\/home\//i.test(url)) scopes.add('home');
    if (/\/pro\/|\/soft\//i.test(url)) {
      scopes.add('pro');
      scopes.add('soft');
    }
    if (/\/appx\/|\/app\//i.test(url)) {
      scopes.add('appx');
      scopes.add('app');
    }
    if (/\/ai\//i.test(url)) scopes.add('ai');
    if (/\/books\/|\/comic\//i.test(url)) {
      scopes.add('books');
      scopes.add('comic');
    }
    if (/\/girls\//i.test(url)) scopes.add('girls');
    if (/\/bl\//i.test(url)) scopes.add('bl');
  }

  const isBroadCoupon = /全站|全フロア|すべての作品|全作品|対象フロア全|全商品/i.test(combined);
  if (scopes.size === 0 && !isBroadCoupon) {
    if (/同人|doujin/i.test(combined)) {
      scopes.add('maniax');
      scopes.add('home');
    }
    if (/PC\s*软件|PC\s*ソフト|美少女ゲーム/i.test(combined)) {
      scopes.add('pro');
      scopes.add('soft');
    }
    if (/手机游戏|スマホゲーム|アプリ/i.test(combined)) {
      scopes.add('appx');
      scopes.add('app');
    }
    if (/AI\s*生成|AI作品/i.test(combined)) {
      scopes.add('ai');
    }
  }
  if (scopes.size > 0) out.siteScopes = [...scopes];

  // Work type restrictions
  const types = new Set<WorkType>();
  for (const url of targetUrls) {
    if (/work_type_category[^/]*\/game/i.test(url)) types.add('game');
    if (/work_type_category[^/]*\/audio/i.test(url)) types.add('voice');
    if (/work_type_category[^/]*\/manga/i.test(url)) types.add('comic');
    if (/work_type_category[^/]*\/illust/i.test(url)) types.add('comic');
    if (/work_type_category[^/]*\/movie/i.test(url)) types.add('video');
  }
  if (types.size === 0) {
    if (/(?:仅限|限定|対象).*(?:音声|ASMR|ボイス)/i.test(combined) || /ASMR.*(?:券|クーポン)|音声.*(?:券|クーポン)/i.test(title)) {
      types.add('voice');
    }
    if (/(?:仅限|限定|対象).*(?:动画|動画|アニメ)/i.test(combined) || /動画.*(?:券|クーポン)/i.test(title)) {
      types.add('video');
    }
    if (/(?:仅限|限定|対象).*(?:漫画|マンガ|コミック)/i.test(combined) || /漫画.*(?:券|クーポン)|コミック.*(?:券|クーポン)/i.test(title)) {
      types.add('comic');
    }
    if (/(?:仅限|限定|対象).*(?:游戏|ゲーム)/i.test(combined) || /游戏.*(?:券|クーポン)|ゲーム.*(?:券|クーポン)/i.test(title)) {
      types.add('game');
    }
    if (/(?:仅限|限定|対象).*(?:CG|插画|イラスト)/i.test(combined) || /CG.*(?:券|クーポン)/i.test(title)) {
      types.add('comic');
    }
  }
  if (types.size > 0) out.workTypes = [...types];

  // Single-work or specific-series quoted titles like 『FX戦士くるみちゃん 1』
  if (!isBroadCoupon && (!out.workIds || out.workIds.length === 0) && (!out.makerIds || out.makerIds.length === 0)) {
    const quoted = [
      ...title.matchAll(/[『「]([^』」]{2,60})[』」]/g),
      ...conditionText.matchAll(/『([^』]{2,60})』/g)
    ]
      .map((m) => normalizeCouponText(m[1]))
      .filter(
        (kw) =>
          kw.length >= 2 &&
          !/^(?:クーポン|割引|キャンペーン|限定|対象|先着|DLsite|comipo|PR|OFF|詳細|全作品)$/i.test(kw)
      );
    if (quoted.length > 0) {
      out.titleKeywords = [...new Set(quoted)];
    }
  }

  if (/R18\s*(?:限定|专用|のみ)|成人向/i.test(combined)) out.r18Only = true;
  if (/全年龄\s*(?:限定|专用|のみ)|全年齢のみ/i.test(combined)) out.allAgesOnly = true;

  return out;
}

function parseCouponsFromHtml(html: string): OwnedCoupon[] {
  const coupons: OwnedCoupon[] = [];
  const seen = new Set<string>();
  const cardBlocks = html.split(/class="[^"]*(?:coupon_item|coupon_box|coupon_card|couponList__item)[^"]*"/i).slice(1);

  for (let i = 0; i < cardBlocks.length; i++) {
    const block = cardBlocks[i].slice(0, 6000);
    const plain = normalizeCouponText(
      block
        .replace(/<script[\s\S]*?<\/script>/gi, ' ')
        .replace(/<style[\s\S]*?<\/style>/gi, ' ')
        .replace(/<[^>]+>/g, ' ')
    );
    if (!plain || plain.length < 4) continue;

    const titleMatch =
      block.match(/class="[^"]*(?:coupon_name|coupon_title|title)[^"]*"[^>]*>([\s\S]*?)<\/(?:div|p|h[1-6]|span|a)>/i) ||
      block.match(/<(?:h3|h4|strong)[^>]*>([\s\S]*?)<\/(?:h3|h4|strong)>/i);
    const title = titleMatch
      ? normalizeCouponText(titleMatch[1].replace(/<[^>]+>/g, ' '))
      : plain.slice(0, 60);
    if (!title || seen.has(title)) continue;
    seen.add(title);

    const discountMatch = plain.match(/(\d+%\s*OFF|\d+\s*(?:円|日元|pt)\s*(?:OFF|割引|减))/i);
    const expireMatch = plain.match(/(\d{4}[\/\-年]\d{1,2}[\/\-月]\d{1,2}[^\s]*)/);

    const links: { href: string; text: string }[] = [];
    for (const m of block.matchAll(/<a[^>]+href="([^"]+)"[^>]*>([\s\S]*?)<\/a>/gi)) {
      const href = m[1];
      const text = m[2].replace(/<[^>]+>/g, ' ').trim();
      links.push({ href, text });
    }
    const targetUrl = pickBestCouponTargetUrl(links);
    const allUrls = links
      .map((l) => (l.href.startsWith('/') ? `https://www.dlsite.com${l.href}` : l.href))
      .filter((u) => /^https?:\/\//i.test(u));

    const parsedCond = parseCouponConditions(title, plain, allUrls);
    coupons.push({
      id: `coupon-${i}-${title.slice(0, 16)}`,
      title,
      discountText: discountMatch?.[1] || '优惠券',
      expiresAt: expireMatch?.[1],
      conditionText: plain.slice(0, 220),
      targetUrl,
      ...parsedCond
    });
  }
  return coupons;
}

async function fetchCouponsViaHiddenWindow(): Promise<OwnedCoupon[]> {
  return new Promise((resolve) => {
    let settled = false;
    const win = new BrowserWindow({
      show: false,
      width: 1100,
      height: 800,
      webPreferences: {
        contextIsolation: true,
        nodeIntegration: false
      }
    });

    const finish = (list: OwnedCoupon[]) => {
      if (settled) return;
      settled = true;
      if (!win.isDestroyed()) win.destroy();
      resolve(list);
    };

    const timer = setTimeout(() => finish([]), 8500);

    win.webContents.on('did-finish-load', async () => {
      try {
        for (let attempt = 0; attempt < 6; attempt++) {
          if (settled || win.isDestroyed()) return;
          const rawCoupons = (await win.webContents.executeJavaScript(`
            (() => {
              const items = Array.from(document.querySelectorAll(
                '[class*="coupon_item"], [class*="coupon_box"], [class*="coupon_card"], .coupon_list > li, .coupon_list_item, tr.coupon'
              ));
              const out = [];
              for (const el of items) {
                const text = (el.textContent || el.innerText || '').replace(/[\\s\\u3000]+/g, ' ').trim();
                if (!text || text.length < 4) continue;
                const titleEl = el.querySelector('[class*="name"], [class*="title"], h3, h4, strong');
                const title = titleEl ? (titleEl.textContent || '').replace(/[\\s\\u3000]+/g, ' ').trim() : text.slice(0, 60);
                const links = Array.from(el.querySelectorAll('a[href]')).map((a) => ({
                  href: a.href || a.getAttribute('href') || '',
                  text: (a.textContent || '').replace(/[\\s\\u3000]+/g, ' ').trim()
                }));
                out.push({ title, text: text.slice(0, 360), links });
              }
              return out;
            })()
          `)) as { title: string; text: string; links: { href: string; text: string }[] }[];

          if (Array.isArray(rawCoupons) && rawCoupons.length > 0) {
            clearTimeout(timer);
            const seen = new Set<string>();
            const mapped: OwnedCoupon[] = [];
            for (let i = 0; i < rawCoupons.length; i++) {
              const r = rawCoupons[i];
              if (!r.title || seen.has(r.title)) continue;
              seen.add(r.title);
              const discountMatch = r.text.match(/(\d+%\s*OFF|\d+\s*(?:円|日元|pt)\s*(?:OFF|割引|减))/i);
              const expireMatch = r.text.match(/(\d{4}[\/\-年]\d{1,2}[\/\-月]\d{1,2}[^\s]*)/);
              const targetUrl = pickBestCouponTargetUrl(r.links || []);
              const allUrls = (r.links || []).map((l) => l.href).filter((u) => /^https?:\/\//i.test(u));
              const cond = parseCouponConditions(r.title, r.text, allUrls);
              mapped.push({
                id: `dom-coupon-${i}`,
                title: r.title,
                discountText: discountMatch?.[1] || '优惠券',
                expiresAt: expireMatch?.[1],
                conditionText: r.text.slice(0, 220),
                targetUrl,
                ...cond
              });
            }
            finish(mapped);
            return;
          }
          await new Promise((r) => setTimeout(r, 450));
        }
        clearTimeout(timer);
        finish([]);
      } catch {
        clearTimeout(timer);
        finish([]);
      }
    });

    win.webContents.on('did-fail-load', () => {
      clearTimeout(timer);
      finish([]);
    });

    void win.loadURL('https://www.dlsite.com/home/mypage/coupon/list');
  });
}

async function enrichCouponsWithTargetWorkIds(coupons: OwnedCoupon[]): Promise<OwnedCoupon[]> {
  const targetsToFetch = coupons
    .filter(
      (c) =>
        (!c.workIds || c.workIds.length === 0) &&
        (!c.makerIds || c.makerIds.length === 0) &&
        c.targetUrl &&
        /dlsite\.com/i.test(c.targetUrl) &&
        /\/(?:work|fsr|circle|campaign|coupon)\/|coupon_id|series_id|maker_id|product_id|keyword/i.test(
          c.targetUrl
        )
    )
    .slice(0, 10);

  await Promise.all(
    targetsToFetch.map(async (coupon) => {
      try {
        const html = await fetchAuthedHtml(coupon.targetUrl!);
        if (!html) return;

        // If targetUrl is a circle page, extract RG maker IDs
        if (/\/circle\//i.test(coupon.targetUrl!)) {
          const rgMatches = [...html.matchAll(/maker_id\/(RG\d{4,10})/gi)].map((m) => m[1].toUpperCase());
          if (rgMatches.length > 0) {
            coupon.makerIds = [...new Set(rgMatches)];
            return;
          }
        }

        // Extract product_ids from search/campaign/work page
        const found = new Set<string>();
        for (const m of html.matchAll(/(?:product_id[=/]|data-product_id=")\s*([RVB]J\d{6,9})/gi)) {
          found.add(m[1].toUpperCase());
          if (found.size >= 120) break;
        }
        if (found.size > 0 && found.size < 120) {
          coupon.workIds = [...found];
        }
      } catch {
        // Ignore individual coupon target fetch failures
      }
    })
  );

  // Guard restricted/PR/campaign coupons that still have no extractable constraints
  // so they don't falsely match every unrelated work in the wishlist
  for (const c of coupons) {
    const combined = `${c.title} ${c.conditionText}`;
    const isBroad = /全站|全フロア|すべての作品|全作品|対象フロア全|全商品/i.test(combined);
    const hasAnyConstraint =
      (c.workIds && c.workIds.length > 0) ||
      (c.makerIds && c.makerIds.length > 0) ||
      (c.titleKeywords && c.titleKeywords.length > 0) ||
      (c.siteScopes && c.siteScopes.length > 0) ||
      (c.workTypes && c.workTypes.length > 0) ||
      Boolean(c.minPriceJpy) ||
      Boolean(c.r18Only) ||
      Boolean(c.allAgesOnly);
    const looksRestricted =
      /【PR】|先着[\d,]+名|対象作品限定|指定作品|一部作品|comipo|コミポ/i.test(combined);
    if (!isBroad && !hasAnyConstraint && looksRestricted) {
      c.strictNoMatch = true;
    }
  }

  return coupons;
}

export async function fetchOwnedCoupons(): Promise<OwnedCoupon[]> {
  const status = await getLoginStatus();
  if (!status.loggedIn) return [];
  await ensureAdultCookie();

  const html = await fetchAuthedHtml('https://www.dlsite.com/home/mypage/coupon/list');
  let parsed = html ? parseCouponsFromHtml(html) : [];
  if (parsed.length === 0) {
    parsed = await fetchCouponsViaHiddenWindow();
  }
  return enrichCouponsWithTargetWorkIds(parsed);
}

interface WishlistHtmlEntry {
  workId: string;
  siteId: StoreSite;
  title?: string;
  circleName?: string;
  makerId?: string;
  coverUrl?: string;
  productUrl?: string;
  price?: number;
  officialPrice?: number;
  discountRate?: number;
  releaseNote?: string;
  isBought: boolean;
}

function mapWishlistWorkType(code?: string): WorkType {
  const c = (code || '').toUpperCase();
  if (c === 'SOU' || c === 'MUS') return 'voice';
  if (c === 'MOV') return 'video';
  if (c === 'MNG' || c === 'SCM' || c === 'WBT' || c === 'KSV' || c === 'NRE' || c === 'ICG') return 'comic';
  if (['RPG', 'ACN', 'SLN', 'ADV', 'STG', 'PZL', 'QIZ', 'TBL', 'DNV', 'TYP', 'RPY'].includes(c)) {
    return 'game';
  }
  return 'other';
}

function buildAnnounceCoverUrl(workId: string): string {
  const m = workId.match(/^([RVB]J)(\d+)$/i);
  if (!m) return '';
  const prefix = m[1].toUpperCase();
  const numStr = m[2];
  const bucketNum = Math.ceil(Number(numStr) / 1000) * 1000;
  const bucket = `${prefix}${String(bucketNum).padStart(numStr.length, '0')}`;
  const category = prefix === 'VJ' ? 'professional' : prefix === 'BJ' ? 'books' : 'doujin';
  return `https://img.dlsite.jp/modpub/images2/ana/${category}/${bucket}/${workId}_ana_img_main.jpg`;
}

function parseWishlistEntriesFromHtml(html: string, site: StoreSite): WishlistHtmlEntry[] {
  const entries: WishlistHtmlEntry[] = [];
  const seen = new Set<string>();

  // Locate each unique workId occurrence in document order, then slice its enclosing card cleanly
  // without breaking on nested <li> tags inside a single work card.
  const idMatches: { workId: string; index: number; isAnnounce: boolean }[] = [];
  const idRe = /(?:(work|announce)\/=\/product_id\/|data-product_id=["'])([RVB]J\d{6,9})/gi;
  let m: RegExpExecArray | null;
  while ((m = idRe.exec(html)) !== null) {
    const workId = m[2].toUpperCase();
    const isAnnounce = (m[1] || '').toLowerCase() === 'announce';
    if (!seen.has(workId)) {
      seen.add(workId);
      idMatches.push({ workId, index: m.index, isAnnounce });
    } else if (isAnnounce) {
      const existing = idMatches.find((x) => x.workId === workId);
      if (existing) existing.isAnnounce = true;
    }
  }

  for (let i = 0; i < idMatches.length; i++) {
    const cur = idMatches[i];
    const prevEnd = i > 0 ? idMatches[i - 1].index + 40 : 0;
    const nextStart = i + 1 < idMatches.length ? idMatches[i + 1].index : html.length;
    const sliceStart = Math.max(prevEnd, cur.index - 600);
    const sliceEnd = Math.min(nextStart, cur.index + 3200);
    const block = html.slice(sliceStart, sliceEnd);

    const isAnnounce = cur.isAnnounce || /\/announce\/=\/product_id\//i.test(block);
    // Only treat explicit bought markers as already purchased (NEVER btn_dl, which is also used for free trials)
    const isBought =
      /class="[^"]*(?:icon_bought|already_bought|type_bought|work_bought)[^"]*"/i.test(block) ||
      (/(?:已购买|購入済み)/.test(block) && !/(?:隐藏已购买|購入済みを非表示)/.test(block));

    const titleMatch =
      block.match(/class="[^"]*work_name[^"]*"[^>]*>[\s\S]*?<a[^>]*>([\s\S]*?)<\/a>/i) ||
      block.match(/class="[^"]*work_name[^"]*"[^>]*title="([^"]{2,180})"/i) ||
      block.match(/title="([^"]{2,180})"[^>]*>[\s\S]*?product_id\/[RVB]J/i);
    const circleMatch = block.match(/class="[^"]*maker_name[^"]*"[^>]*>[\s\S]*?<a[^>]*>([\s\S]*?)<\/a>/i);
    const makerIdMatch = block.match(/maker_id\/([RVB]G\d{4,7})/i);
    const imgMatch =
      block.match(/(?:data-src|src)="((?:https?:)?\/\/img\.dlsite\.jp\/(?:modpub|resize)\/images2\/[^"]+)"/i);
    const releaseMatch = block.match(/(\d{4}年\d{1,2}月(?:上旬|中旬|下旬|\d{1,2}日)?\s*(?:发售预定|発売予定))/);
    const priceMatch =
      block.match(/class="[^"]*work_price[^"]*"[^>]*>[\s\S]{0,120}?([\d,]+)\s*(?:円|日元)/i) ||
      block.match(/class="[^"]*work_price[^"]*"[^>]*>[\s\S]{0,80}?[¥￥]\s*([\d,]+)/i);
    const oldPriceMatch =
      block.match(/class="[^"]*work_price_base[^"]*"[^>]*>[\s\S]{0,120}?([\d,]+)/i) ||
      block.match(/<del[^>]*>[\s\S]{0,60}?([\d,]+)/i);
    const discountMatch = block.match(/(\d{1,2})\s*%\s*OFF/i);

    const parsedPrice = priceMatch?.[1] ? Number(priceMatch[1].replace(/,/g, '')) : undefined;
    const parsedOldPrice = oldPriceMatch?.[1] ? Number(oldPriceMatch[1].replace(/,/g, '')) : undefined;
    const parsedDiscount = discountMatch?.[1] ? Number(discountMatch[1]) : undefined;

    let coverUrl = imgMatch?.[1] || '';
    if (coverUrl.startsWith('//')) coverUrl = `https:${coverUrl}`;
    if (!coverUrl && isAnnounce) {
      coverUrl = buildAnnounceCoverUrl(cur.workId);
    }

    entries.push({
      workId: cur.workId,
      siteId: site,
      title: titleMatch?.[1] ? normalizeCouponText(titleMatch[1].replace(/<[^>]+>/g, ' ')) : undefined,
      circleName: circleMatch?.[1] ? normalizeCouponText(circleMatch[1].replace(/<[^>]+>/g, ' ')) : undefined,
      makerId: makerIdMatch?.[1]?.toUpperCase(),
      coverUrl: coverUrl || undefined,
      productUrl: isAnnounce
        ? `https://www.dlsite.com/${site}/announce/=/product_id/${cur.workId}.html`
        : `https://www.dlsite.com/${site}/work/=/product_id/${cur.workId}.html`,
      price: parsedPrice,
      officialPrice: parsedOldPrice,
      discountRate: parsedDiscount,
      releaseNote: releaseMatch?.[1] || (isAnnounce ? '发售预定' : undefined),
      isBought
    });
  }

  return entries;
}

const bulkbuyTitleCache = new Map<string, string>();

function parseBulkbuyTitlesFromWishlistHtml(html: string): Record<string, string> {
  const result: Record<string, string> = {};
  if (!html) return result;

  // Match radio/checkbox labels for bulkbuy campaigns on DLsite wishlist page
  const labelWrapRe =
    /<label[^>]*>([\s\S]*?<input[^>]*name="[^"]*bulkbuy[^"]*"[^>]*value="([^"]+)"[^>]*>[\s\S]*?)<\/label>/gi;
  let m: RegExpExecArray | null;
  while ((m = labelWrapRe.exec(html)) !== null) {
    const key = m[2].trim();
    const title = m[1]
      .replace(/<[^>]+>/g, ' ')
      .replace(/&amp;/g, '&')
      .replace(/&lt;/g, '<')
      .replace(/&gt;/g, '>')
      .replace(/&quot;/g, '"')
      .replace(/&#39;/g, "'")
      .replace(/\s+/g, ' ')
      .trim();
    if (key && title) result[key] = title;
  }

  // Fallback: <input id="bulkbuy_..." name="...bulkbuy..." value="KEY"> ... <label for="...">TITLE</label>
  const inputLabelRe =
    /<input[^>]*name="[^"]*bulkbuy[^"]*"[^>]*value="([^"]+)"[^>]*>[\s\S]{0,80}?<label[^>]*>([\s\S]*?)<\/label>/gi;
  while ((m = inputLabelRe.exec(html)) !== null) {
    const key = m[1].trim();
    const title = m[2]
      .replace(/<[^>]+>/g, ' ')
      .replace(/&amp;/g, '&')
      .replace(/&lt;/g, '<')
      .replace(/&gt;/g, '>')
      .replace(/&quot;/g, '"')
      .replace(/&#39;/g, "'")
      .replace(/\s+/g, ' ')
      .trim();
    if (key && title && !result[key]) result[key] = title;
  }

  // Fallback: <a href=".../campaign/bulkbuy/=/key/KEY...">TITLE</a>
  const linkRe = /<a[^>]+href="[^"]*campaign\/bulkbuy\/=\/key\/([^/"'?#]+)[^"]*"[^>]*>([\s\S]*?)<\/a>/gi;
  while ((m = linkRe.exec(html)) !== null) {
    const key = m[1].trim();
    const title = m[2].replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
    if (key && title && !result[key]) result[key] = title;
  }

  return result;
}

async function fetchAllWishlistEntriesForSite(
  site: StoreSite,
  maxPages = 30
): Promise<{
  entries: WishlistHtmlEntry[];
  reportedTotal: number;
  bulkbuyTitles: Record<string, string>;
}> {
  const buildUrl = (page: number) =>
    `https://www.dlsite.com/${site}/mypage/wishlist/=/per_page/100/page/${page}`;

  const firstHtml = await fetchAuthedHtml(buildUrl(1)).catch(() => '');
  if (!firstHtml) return { entries: [], reportedTotal: 0, bulkbuyTitles: {} };
  const bulkbuyTitles = parseBulkbuyTitlesFromWishlistHtml(firstHtml);

  const totalMatch =
    firstHtml.match(/<strong[^>]*>(\d+)<\/strong>\s*(?:件|作品)/i) ||
    firstHtml.match(/(\d+)\s*件中/);
  const reportedTotal = totalMatch?.[1] ? Number(totalMatch[1]) : 0;

  const firstEntries = parseWishlistEntriesFromHtml(firstHtml, site);
  const perPage = Math.max(firstEntries.length, 30);
  const totalPages =
    reportedTotal > firstEntries.length
      ? Math.min(Math.ceil(reportedTotal / perPage), maxPages)
      : 1;

  const allEntries: WishlistHtmlEntry[] = [...firstEntries];
  const seen = new Set(firstEntries.map((e) => e.workId));

  // Fetch remaining pages in gentle batches of 2 to avoid DLsite HTTP 429 rate-limiting
  const batchSize = 2;
  for (let start = 2; start <= totalPages; start += batchSize) {
    const pages: number[] = [];
    for (let p = start; p < start + batchSize && p <= totalPages; p++) {
      pages.push(p);
    }
    const htmlBatch = await Promise.all(
      pages.map((p) => fetchAuthedHtml(buildUrl(p)).catch(() => ''))
    );
    let addedAny = false;
    for (const html of htmlBatch) {
      if (!html) continue;
      for (const entry of parseWishlistEntriesFromHtml(html, site)) {
        if (!seen.has(entry.workId)) {
          seen.add(entry.workId);
          allEntries.push(entry);
          addedAny = true;
        }
      }
    }
    if (!addedAny) break;
  }

  return { entries: allEntries, reportedTotal, bulkbuyTitles };
}

export async function fetchWishlistData(_limit = 0): Promise<WishlistData> {
  await ensureAdultCookie();

  const [coupons, maniaxRes, homeFirstHtml] = await Promise.all([
    fetchOwnedCoupons().catch(() => [] as OwnedCoupon[]),
    fetchAllWishlistEntriesForSite('maniax', 30),
    fetchAuthedHtml('https://www.dlsite.com/home/mypage/wishlist/=/per_page/100/page/1').catch(() => '')
  ]);

  const entryMap = new Map<string, WishlistHtmlEntry>();
  const orderedIds: string[] = [];
  const bulkbuyTitles: Record<string, string> = { ...maniaxRes.bulkbuyTitles };
  if (homeFirstHtml) {
    Object.assign(bulkbuyTitles, parseBulkbuyTitlesFromWishlistHtml(homeFirstHtml));
  }
  for (const [k, v] of Object.entries(bulkbuyTitles)) {
    bulkbuyTitleCache.set(k, v);
  }

  for (const e of maniaxRes.entries) {
    if (!entryMap.has(e.workId)) {
      entryMap.set(e.workId, e);
      orderedIds.push(e.workId);
    }
  }

  // Merge any home-only wishlist entries not already covered by maniax
  if (homeFirstHtml) {
    for (const e of parseWishlistEntriesFromHtml(homeFirstHtml, 'home')) {
      if (!entryMap.has(e.workId)) {
        entryMap.set(e.workId, e);
        orderedIds.push(e.workId);
      }
    }
  }

  // Pre-filter already-purchased works before hydration (both local library DB & HTML markers)
  const unpurchasedIds = orderedIds.filter((id) => {
    const entry = entryMap.get(id);
    if (entry?.isBought) return false;
    const local = getWork(id);
    if (local?.isOwned || local?.status === 'installed') return false;
    return true;
  });

  // Use batch info/ajax (50 works per request, max 2 concurrent) instead of per-work product.json
  // so large wishlists (500+ works) only make ~10 requests instead of 500-2000 and never trigger HTTP 429.
  const statsMap = await fetchBatchInfoAjax(unpurchasedIds, 'maniax');

  // Resolve any missing bulkbuy_title via 1 representative product.json per unique bulkbuy_key
  const missingBulkbuySamples = new Map<string, { id: string; siteId: StoreSite }>();
  for (const id of unpurchasedIds) {
    const st = statsMap[id];
    const bKey = typeof st?.bulkbuy_key === 'string' && st.bulkbuy_key ? st.bulkbuy_key : '';
    if (!bKey || bulkbuyTitles[bKey] || bulkbuyTitleCache.has(bKey) || missingBulkbuySamples.has(bKey)) {
      continue;
    }
    const entry = entryMap.get(id);
    const sId: StoreSite = st?.site_id === 'home' || entry?.siteId === 'home' ? 'home' : 'maniax';
    missingBulkbuySamples.set(bKey, { id, siteId: sId });
  }
  if (missingBulkbuySamples.size > 0) {
    await Promise.all(
      [...missingBulkbuySamples.entries()].slice(0, 12).map(async ([bKey, sample]) => {
        try {
          const res = await session.defaultSession.fetch(
            `https://www.dlsite.com/${sample.siteId}/api/=/product.json?workno=${sample.id}`,
            { credentials: 'include', headers: { 'User-Agent': BROWSER_UA } }
          );
          if (!res.ok) return;
          const arr = (await res.json()) as Array<{ bulkbuy_title?: string | null }>;
          const title = arr?.[0]?.bulkbuy_title?.trim();
          if (title) {
            bulkbuyTitles[bKey] = title;
            bulkbuyTitleCache.set(bKey, title);
          }
        } catch {
          // Ignore lookup errors
        }
      })
    );
  }

  const finalItems: StoreWorkItem[] = [];
  for (const id of unpurchasedIds) {
    const entry = entryMap.get(id);
    const stat = statsMap[id];
    const siteId: StoreSite =
      stat?.site_id === 'home' || entry?.siteId === 'home' ? 'home' : 'maniax';
    const bulkbuyKey =
      typeof stat?.bulkbuy_key === 'string' && stat.bulkbuy_key ? stat.bulkbuy_key : undefined;
    const bulkbuyTitle = bulkbuyKey
      ? bulkbuyTitles[bulkbuyKey] || bulkbuyTitleCache.get(bulkbuyKey)
      : undefined;

    let coverUrl = stat?.work_image || entry?.coverUrl || '';
    if (coverUrl.startsWith('//')) coverUrl = `https:${coverUrl}`;

    const price =
      typeof stat?.price === 'number' && stat.price >= 0 ? stat.price : entry?.price || 0;
    const officialPrice =
      typeof stat?.official_price === 'number' && stat.official_price > 0
        ? stat.official_price
        : entry?.officialPrice || price;
    const priceCny = Number(stat?.locale_price?.zh_CN || 0) || undefined;
    const officialPriceCny = Number(stat?.locale_official_price?.zh_CN || 0) || undefined;
    const discountRate =
      typeof stat?.discount_rate === 'number' && stat.discount_rate > 0
        ? stat.discount_rate
        : entry?.discountRate ||
          (officialPrice > price && officialPrice > 0
            ? Math.round(((officialPrice - price) / officialPrice) * 100)
            : 0);
    const isTranslated = Boolean(
      stat?.translation_info?.is_child ||
        stat?.translation_info?.original_workno ||
        (stat?.translation_info?.lang && stat.translation_info.lang.toUpperCase() !== 'JPN')
    );

    finalItems.push({
      workId: id,
      title: stat?.work_name || entry?.title || id,
      circleName: entry?.circleName || '',
      makerId: stat?.maker_id || entry?.makerId,
      siteId,
      bulkbuyKey,
      bulkbuyTitle,
      workType: mapWishlistWorkType(stat?.work_type),
      dlsiteTypeCode: stat?.work_type || '',
      coverUrl,
      sampleImages: [],
      productUrl:
        entry?.productUrl || `https://www.dlsite.com/${siteId}/work/=/product_id/${id}.html`,
      price,
      officialPrice,
      priceCny,
      officialPriceCny,
      discountRate,
      dlCount: typeof stat?.dl_count === 'number' ? stat.dl_count : undefined,
      rateAverage: typeof stat?.rate_average_2dp === 'number' ? stat.rate_average_2dp : undefined,
      rateCount: typeof stat?.rate_count === 'number' ? stat.rate_count : undefined,
      reviewCount: typeof stat?.review_count === 'number' ? stat.review_count : undefined,
      tags: [],
      summary: '',
      remoteUpdatedAt: '',
      isOwned: false,
      isTranslated,
      releaseNote: !price && entry?.releaseNote ? entry.releaseNote : undefined
    });
  }

  return {
    items: finalItems,
    totalCount: finalItems.length,
    coupons
  };
}

interface ParsedCartEntry {
  workId: string;
  selectedForCheckout: boolean;
  moveLaterUrl?: string;
  moveCartUrl?: string;
  deleteUrl?: string;
}

let cachedMoveLaterTemplate = '';
let cachedMoveCartTemplate = '';

function extractHrefByClass(chunk: string, cls: string): string | undefined {
  const re1 = new RegExp(`<a[^>]*class="[^"]*\\b${cls}\\b[^"]*"[^>]*href="([^"]+)"`, 'i');
  const re2 = new RegExp(`<a[^>]*href="([^"]+)"[^>]*class="[^"]*\\b${cls}\\b[^"]*"`, 'i');
  const m = chunk.match(re1) || chunk.match(re2);
  if (!m) return undefined;
  const raw = m[1].replace(/&amp;/g, '&').trim();
  if (!raw || raw.startsWith('#') || raw.startsWith('javascript:')) return undefined;
  return raw.startsWith('http') ? raw : `https://www.dlsite.com${raw.startsWith('/') ? '' : '/'}${raw}`;
}

function parseCartEntriesFromHtml(html: string): ParsedCartEntry[] {
  const liRe = /<li[^>]*id="(buy_now|buy_later)_([RVB]J\d{6,8})"[^>]*>/gi;
  const matches: { index: number; tag: string; section: 'buy_now' | 'buy_later'; workId: string }[] = [];
  let m: RegExpExecArray | null;
  while ((m = liRe.exec(html)) !== null) {
    matches.push({
      index: m.index,
      tag: m[0],
      section: m[1].toLowerCase() === 'buy_now' ? 'buy_now' : 'buy_later',
      workId: m[2].toUpperCase()
    });
  }

  const results: ParsedCartEntry[] = [];
  for (let i = 0; i < matches.length; i++) {
    const cur = matches[i];
    const nextIdx = i + 1 < matches.length ? matches[i + 1].index : Math.min(html.length, cur.index + 8000);
    const chunk = html.slice(cur.index, Math.min(nextIdx, cur.index + 8000));

    const moveLaterUrl = extractHrefByClass(chunk, 'link_move_later');
    const moveCartUrl = extractHrefByClass(chunk, 'link_move_cart');
    const deleteUrl = extractHrefByClass(chunk, 'link_delete');

    if (moveLaterUrl && moveLaterUrl.toUpperCase().includes(cur.workId)) {
      cachedMoveLaterTemplate = moveLaterUrl.replace(new RegExp(cur.workId, 'gi'), '{WORK_ID}');
    }
    if (moveCartUrl && moveCartUrl.toUpperCase().includes(cur.workId)) {
      cachedMoveCartTemplate = moveCartUrl.replace(new RegExp(cur.workId, 'gi'), '{WORK_ID}');
    }

    // DLsite puts both #buy_now_ID and #buy_later_ID in DOM and hides the inactive one
    if (/_removed|display\s*:\s*none/i.test(cur.tag)) {
      continue;
    }

    results.push({
      workId: cur.workId,
      selectedForCheckout: cur.section === 'buy_now',
      moveLaterUrl,
      moveCartUrl,
      deleteUrl
    });
  }

  return results;
}

async function fetchParsedCartEntries(): Promise<ParsedCartEntry[]> {
  await ensureAdultCookie();
  const urls = ['https://www.dlsite.com/maniax/cart', 'https://www.dlsite.com/home/cart'];
  const byId = new Map<string, ParsedCartEntry>();

  for (const url of urls) {
    try {
      const html = await fetchAuthedHtml(url);
      if (!html) continue;
      for (const entry of parseCartEntriesFromHtml(html)) {
        const existing = byId.get(entry.workId);
        if (!existing) {
          byId.set(entry.workId, entry);
        } else if (!existing.selectedForCheckout && entry.selectedForCheckout) {
          byId.set(entry.workId, entry);
        } else {
          byId.set(entry.workId, {
            ...existing,
            moveLaterUrl: existing.moveLaterUrl || entry.moveLaterUrl,
            moveCartUrl: existing.moveCartUrl || entry.moveCartUrl,
            deleteUrl: existing.deleteUrl || entry.deleteUrl
          });
        }
      }
    } catch {
      // Ignore
    }
  }

  return Array.from(byId.values());
}

async function execCartActionGet(url: string, site: StoreSite = 'maniax'): Promise<boolean> {
  const res = await session.defaultSession.fetch(url, {
    method: 'GET',
    credentials: 'include',
    headers: {
      'User-Agent': BROWSER_UA,
      'Accept-Language': 'zh-CN,zh;q=0.9,ja;q=0.8',
      'X-Requested-With': 'XMLHttpRequest',
      Referer: `https://www.dlsite.com/${site}/cart`
    }
  });
  return res.ok;
}

export async function fetchCartData(): Promise<CartPageData> {
  const [entries, coupons] = await Promise.all([
    fetchParsedCartEntries(),
    fetchOwnedCoupons().catch(() => [] as OwnedCoupon[])
  ]);

  if (entries.length === 0) {
    return { items: [], coupons };
  }

  const ids = entries.map((e) => e.workId);
  const hydrated = await hydrateWorkIds(ids.slice(0, 60), 'maniax', 10);
  const entryMap = new Map(entries.map((e) => [e.workId, e]));

  const items: CartItem[] = hydrated.map((w) => {
    const e = entryMap.get(w.workId.toUpperCase());
    return {
      ...w,
      selectedForCheckout: e ? e.selectedForCheckout : false,
      moveLaterUrl: e?.moveLaterUrl,
      moveCartUrl: e?.moveCartUrl,
      deleteUrl: e?.deleteUrl
    };
  });

  return { items, coupons };
}

export async function fetchCart(): Promise<StoreWorkItem[]> {
  const data = await fetchCartData();
  return data.items;
}

export async function setCartItemSelected(
  workId: string,
  selected: boolean,
  site: StoreSite = 'maniax',
  actionUrl?: string
): Promise<{ ok: boolean; message: string }> {
  await ensureAdultCookie();
  const id = workId.toUpperCase();
  try {
    let targetUrl = actionUrl;
    if (!targetUrl) {
      const tpl = selected ? cachedMoveCartTemplate : cachedMoveLaterTemplate;
      if (tpl) {
        targetUrl = tpl.replace(/\{WORK_ID\}/g, id);
      }
    }
    if (!targetUrl) {
      const entries = await fetchParsedCartEntries();
      const found = entries.find((e) => e.workId === id);
      targetUrl = selected ? found?.moveCartUrl : found?.moveLaterUrl;
    }

    if (targetUrl) {
      const ok = await execCartActionGet(targetUrl, site);
      if (ok) {
        return {
          ok: true,
          message: selected ? `已勾选 ${id} 加入本次结算` : `已取消勾选 ${id}`
        };
      }
    }

    if (selected) {
      // Fallback for moving to active checkout cart
      const res = await postCartAjax(site, { mode: 'cart', obj_nocheck: '1', product_id: id }, false);
      if (res.ok) {
        return { ok: true, message: `已勾选 ${id} 加入本次结算` };
      }
    }

    return {
      ok: false,
      message: selected ? `勾选 ${id} 失败，请确认已登录 DLsite` : `取消勾选 ${id} 失败，请确认已登录 DLsite`
    };
  } catch (err) {
    return {
      ok: false,
      message: `更新勾选状态失败：${err instanceof Error ? err.message : String(err)}`
    };
  }
}

export async function addToCart(
  workId: string,
  site: StoreSite = 'maniax'
): Promise<{ ok: boolean; message: string }> {
  await ensureAdultCookie();
  const id = workId.toUpperCase();
  try {
    const res = await postCartAjax(
      site,
      { mode: 'cart', obj_nocheck: '1', product_id: id },
      false
    );
    if (res.ok) {
      // Automatically park newly added items into DLsite's "buy later" so they appear unchecked in our cart
      await setCartItemSelected(id, false, site).catch(() => {});
      return { ok: true, message: `已将 ${id} 加入购物车（默认未勾选结算）` };
    }
    return { ok: false, message: res.msg || `加入购物车失败 (${id})` };
  } catch (err) {
    return {
      ok: false,
      message: `加入购物车失败：${err instanceof Error ? err.message : String(err)}`
    };
  }
}

export async function removeFromCart(
  workId: string,
  site: StoreSite = 'maniax',
  deleteUrl?: string
): Promise<{ ok: boolean; message: string }> {
  await ensureAdultCookie();
  const id = workId.toUpperCase();
  try {
    if (deleteUrl) {
      const ok = await execCartActionGet(deleteUrl, site);
      if (ok) {
        return { ok: true, message: `已将 ${id} 移出购物车` };
      }
    }

    const res = await postCartAjax(
      site,
      { mode: 'cart_remove', obj_nocheck: '1', product_id: id },
      false
    );

    // Also check if the item lives in "buy later" and remove via its live deleteUrl
    const entries = await fetchParsedCartEntries().catch(() => []);
    const remaining = entries.find((e) => e.workId === id);
    if (remaining?.deleteUrl) {
      const ok = await execCartActionGet(remaining.deleteUrl, site);
      if (ok) {
        return { ok: true, message: `已将 ${id} 移出购物车` };
      }
    }

    if (res.ok) {
      return { ok: true, message: `已将 ${id} 移出购物车` };
    }
    return { ok: false, message: res.msg || `移出购物车失败 (${id})` };
  } catch (err) {
    return {
      ok: false,
      message: `移出购物车失败：${err instanceof Error ? err.message : String(err)}`
    };
  }
}

export async function addToWishlist(
  workId: string,
  site: StoreSite = 'maniax'
): Promise<{ ok: boolean; message: string }> {
  const status = await getLoginStatus();
  if (!status.loggedIn) {
    return { ok: false, message: '请先登录 DLsite 账号后再收藏作品' };
  }
  await ensureAdultCookie();
  const id = workId.toUpperCase();
  try {
    const res = await postCartAjax(
      site,
      { mode: 'wishlist', obj_nocheck: '1', product_id: id },
      true
    );
    if (res.ok) {
      return { ok: true, message: `已收藏 ${id}` };
    }
    return { ok: false, message: res.msg || '收藏失败，请确认登录状态有效' };
  } catch (err) {
    return {
      ok: false,
      message: `收藏失败：${err instanceof Error ? err.message : String(err)}`
    };
  }
}

export async function removeFromWishlist(
  workId: string,
  site: StoreSite = 'maniax'
): Promise<{ ok: boolean; message: string }> {
  const status = await getLoginStatus();
  if (!status.loggedIn) {
    return { ok: false, message: '请先登录 DLsite 账号后再操作收藏' };
  }
  await ensureAdultCookie();
  const id = workId.toUpperCase();
  try {
    const res = await postCartAjax(
      site,
      { mode: 'wishlist_remove', obj_nocheck: '1', product_id: id },
      true
    );
    if (res.ok) {
      return { ok: true, message: `已取消收藏 ${id}` };
    }
    return { ok: false, message: res.msg || '取消收藏失败，请确认登录状态有效' };
  } catch (err) {
    return {
      ok: false,
      message: `取消收藏失败：${err instanceof Error ? err.message : String(err)}`
    };
  }
}

function decodeHtmlEntitiesSimple(input: string): string {
  return (input || '')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#0*39;|&apos;/g, "'")
    .replace(/&#x([0-9a-f]+);/gi, (_, hex) => {
      const code = parseInt(hex, 16);
      return Number.isFinite(code) ? String.fromCodePoint(code) : '';
    })
    .replace(/&#(\d+);/g, (_, dec) => {
      const code = parseInt(dec, 10);
      return Number.isFinite(code) ? String.fromCodePoint(code) : '';
    });
}

function stripHtmlTags(input: string): string {
  return decodeHtmlEntitiesSimple((input || '').replace(/<[^>]+>/g, ' '))
    .replace(/\s+/g, ' ')
    .trim();
}

function parseFollowListHtml(html: string, defaultSite: StoreSite): {
  items: FollowListItem[];
  folders: FollowListFolder[];
  totalCount: number;
} {
  const items: FollowListItem[] = [];
  const folders: FollowListFolder[] = [];
  const seenKeys = new Set<string>();

  let totalCount = 0;
  const totalMatch =
    html.match(/<strong[^>]*>\s*([0-9,]+)\s*<\/strong>\s*(?:件|items?)/i) ||
    html.match(/([0-9,]+)\s*件(?:中|の)/i);
  if (totalMatch?.[1]) {
    const parsedTotal = Number(totalMatch[1].replace(/,/g, ''));
    if (Number.isFinite(parsedTotal) && parsedTotal > 0) totalCount = parsedTotal;
  }

  const folderRe =
    /<a[^>]+href="[^"]*followlist[^"]*(?:folder_id[=/](\d+)|folder=(\d+))[^"]*"[^>]*>([\s\S]*?)<\/a>/gi;
  let fm: RegExpExecArray | null;
  const seenFolderIds = new Set<string>();
  while ((fm = folderRe.exec(html)) !== null) {
    const fid = fm[1] || fm[2] || '';
    const rawLabel = stripHtmlTags(fm[3] || '');
    if (!rawLabel) continue;
    const countM = rawLabel.match(/\((\d+)\)\s*$/);
    const name = rawLabel.replace(/\s*\(\d+\)\s*$/, '').trim() || '未分类';
    const count = countM ? Number(countM[1]) : 0;
    if (!seenFolderIds.has(fid || name)) {
      seenFolderIds.add(fid || name);
      folders.push({ id: fid || name, name, count });
    }
  }

  const trRe = /<tr\b[^>]*>([\s\S]*?)<\/tr>/gi;
  let trMatch: RegExpExecArray | null;
  while ((trMatch = trRe.exec(html)) !== null) {
    const row = trMatch[1];

    // Parse folder name first so we never mistake it for creatorName
    const folderM = row.match(
      /class="[^"]*(?:folder_name|follow_folder|icon_folder|folder)[^"]*"[^>]*>([\s\S]*?)<\/(?:span|div|a|p|li)>/i
    );
    const folderName = stripHtmlTags(folderM?.[1] || '') || '未分类';
    const isFolderLabel = (txt: string): boolean => {
      const t = txt.trim();
      if (!t) return true;
      if (/^(?:未分类|未分類|Uncategorized|フォルダ|文件夹)$/i.test(t)) return true;
      if (folderName && t === folderName) return true;
      return false;
    };

    // Inspect all <a> tags in the row to find the real creator/circle profile link & display name
    // (skipping cover image links <a><img/></a> and folder links)
    const anchorRe = /<a\b([^>]+)>([\s\S]*?)<\/a>/gi;
    let am: RegExpExecArray | null;
    let profileUrl = '';
    let siteRaw = defaultSite as string;
    let creatorName = '';
    let fallbackProfileUrl = '';
    let fallbackTitleAttr = '';

    while ((am = anchorRe.exec(row)) !== null) {
      const attrs = am[1] || '';
      const inner = am[2] || '';
      const hrefM = attrs.match(/\bhref="([^"]+)"/i);
      const rawHref = (hrefM?.[1] || '').replace(/&amp;/g, '&').trim();
      if (!rawHref || rawHref.startsWith('#') || rawHref.startsWith('javascript:')) continue;
      if (/followlist|folder_id|product_id|follow\/remove/i.test(rawHref)) continue;

      const isProfileHref =
        /\/(maniax|home|pro|books|girls|bl|ai|soft|appx)\/(?:circle\/profile|author\/|brand\/|fsr\/=)/i.test(
          rawHref
        ) || /(?:maker_id|author|brand|circle\/profile)/i.test(rawHref);
      if (!isProfileHref) continue;

      const fullUrl = rawHref.startsWith('/') ? `https://www.dlsite.com${rawHref}` : rawHref;
      const siteM = fullUrl.match(/dlsite\.com\/(maniax|home|pro|books|girls|bl|ai|soft|appx)\//i);
      if (!fallbackProfileUrl) {
        fallbackProfileUrl = fullUrl;
        if (siteM?.[1]) siteRaw = siteM[1].toLowerCase();
      }

      const titleAttrM = attrs.match(/\btitle="([^"]+)"/i);
      const titleAttr = decodeHtmlEntitiesSimple(titleAttrM?.[1] || '').trim();
      if (!fallbackTitleAttr && titleAttr && !isFolderLabel(titleAttr)) {
        fallbackTitleAttr = titleAttr;
      }

      const text = stripHtmlTags(inner);
      if (text && !isFolderLabel(text)) {
        profileUrl = fullUrl;
        if (siteM?.[1]) siteRaw = siteM[1].toLowerCase();
        creatorName = text;
        break;
      }
    }

    if (!profileUrl) profileUrl = fallbackProfileUrl;

    // Fallback: look for explicit maker/author name element that contains text (not folder)
    if (!creatorName) {
      const explicitNameM =
        row.match(
          /class="[^"]*(?:maker_name|author_name|creator_name|work_maker|follow_target_name)[^"]*"[^>]*>([\s\S]*?)<\/(?:a|span|div|p|dd|dt)>/i
        ) ||
        row.match(/<strong[^>]*>([\s\S]*?)<\/strong>/i);
      const candidate = stripHtmlTags(explicitNameM?.[1] || '');
      if (candidate && !isFolderLabel(candidate)) {
        creatorName = candidate;
      }
    }
    if (!creatorName && fallbackTitleAttr) {
      creatorName = fallbackTitleAttr;
    }
    if (!creatorName) {
      const imgAltM = row.match(/<img[^>]+alt="([^"]+)"/i);
      const altText = decodeHtmlEntitiesSimple(imgAltM?.[1] || '').trim();
      if (altText && !isFolderLabel(altText)) {
        creatorName = altText;
      }
    }

    const followKeyM =
      row.match(/data-follow[_-]key="([^"]+)"/i) ||
      row.match(/name="follow_key[^"]*"[^>]*value="([^"]+)"/i) ||
      row.match(/value="([A-Z]{2}\d{4,9}|[A-Za-z0-9_]+)"[^>]*name="follow_key/i) ||
      row.match(/maker_id[=/]([A-Z]{2}\d{4,9})/i);

    if (!profileUrl && !followKeyM) continue;

    const siteId: StoreSite = siteRaw === 'home' ? 'home' : 'maniax';

    const makerIdM =
      profileUrl.match(/maker_id[=/]([A-Z]{2}\d{4,9})/i) ||
      row.match(/maker_id[=/]([A-Z]{2}\d{4,9})/i);
    const makerId = makerIdM?.[1]?.toUpperCase();

    const followKey = (followKeyM?.[1] || makerId || profileUrl).trim();
    if (!followKey || seenKeys.has(followKey.toUpperCase())) continue;

    if (!creatorName && makerId) creatorName = makerId;
    if (!creatorName || creatorName.length < 1) continue;

    let roleLabel = makerId ? '社团' : '作者';
    const roleM = row.match(
      /class="[^"]*(?:icon_maker|icon_author|icon_brand|follow_type|type_label|label_type)[^"]*"[^>]*>([\s\S]*?)<\/(?:span|div|p)>/i
    );
    const rawRole = stripHtmlTags(roleM?.[1] || '');
    if (rawRole) {
      roleLabel = rawRole;
    } else if (/作者|author/i.test(row) && !makerId) {
      roleLabel = '作者';
    } else if (/品牌|ブランド|brand/i.test(row)) {
      roleLabel = '品牌';
    } else if (/出版社|publisher/i.test(row)) {
      roleLabel = '出版社';
    }

    const imgM = row.match(
      /(?:data-src|src)="((?:https?:)?\/\/img\.dlsite\.jp\/(?:modpub|resize)\/images2\/[^"]+)"/i
    );
    let coverUrl = imgM?.[1] || '';
    if (coverUrl.startsWith('//')) coverUrl = `https:${coverUrl}`;
    if (/no_?img|noimage|spacer|blank\./i.test(coverUrl)) coverUrl = '';

    const hasSale =
      /有正在打折的作品|割引作品あり|セール中|正在打折|discount|on_sale|sale_badge|icon_sale/i.test(
        row
      );

    const workM = row.match(
      /<a[^>]+href="[^"]*product_id[=/]([RVB]J\d{6,9})[^"]*"[^>]*>([\s\S]*?)<\/a>/i
    );
    const latestWorkId = workM?.[1]?.toUpperCase();
    const latestWorkTitle = stripHtmlTags(workM?.[2] || '') || undefined;

    seenKeys.add(followKey.toUpperCase());
    items.push({
      followKey,
      makerId,
      creatorName,
      roleLabel,
      siteId,
      profileUrl:
        profileUrl ||
        (makerId
          ? `https://www.dlsite.com/${siteId}/circle/profile/=/maker_id/${makerId}.html`
          : `https://www.dlsite.com/${siteId}/mypage/followlist`),
      coverUrl: coverUrl || undefined,
      folderName,
      hasSale,
      latestWorkId,
      latestWorkTitle
    });
  }

  if (folders.length === 0 && items.length > 0) {
    const counts = new Map<string, number>();
    for (const it of items) {
      counts.set(it.folderName, (counts.get(it.folderName) || 0) + 1);
    }
    for (const [name, count] of counts.entries()) {
      folders.push({ id: name, name, count });
    }
  }

  return {
    items,
    folders,
    totalCount: Math.max(totalCount, items.length)
  };
}

export async function fetchFollowList(): Promise<FollowListData> {
  const status = await getLoginStatus();
  if (!status.loggedIn) {
    return { items: [], folders: [], totalCount: 0 };
  }
  await ensureAdultCookie();

  const allItems: FollowListItem[] = [];
  const seen = new Set<string>();
  let folders: FollowListFolder[] = [];
  let reportedTotal = 0;

  for (let page = 1; page <= 5; page += 1) {
    const url =
      page === 1
        ? 'https://www.dlsite.com/maniax/mypage/followlist/=/per_page/100/page/1'
        : `https://www.dlsite.com/maniax/mypage/followlist/=/per_page/100/page/${page}`;
    const html = await fetchAuthedHtml(url).catch(() => '');
    if (!html) break;

    const parsed = parseFollowListHtml(html, 'maniax');
    if (page === 1) {
      folders = parsed.folders;
      reportedTotal = parsed.totalCount;
    }
    let addedOnPage = 0;
    for (const it of parsed.items) {
      const k = it.followKey.toUpperCase();
      if (!seen.has(k)) {
        seen.add(k);
        allItems.push(it);
        addedOnPage += 1;
      }
    }
    if (addedOnPage === 0 || allItems.length >= reportedTotal || parsed.items.length < 30) {
      break;
    }
  }

  if (allItems.length === 0) {
    const homeHtml = await fetchAuthedHtml(
      'https://www.dlsite.com/home/mypage/followlist/=/per_page/100/page/1'
    ).catch(() => '');
    if (homeHtml) {
      const parsed = parseFollowListHtml(homeHtml, 'home');
      folders = parsed.folders;
      reportedTotal = parsed.totalCount;
      for (const it of parsed.items) {
        const k = it.followKey.toUpperCase();
        if (!seen.has(k)) {
          seen.add(k);
          allItems.push(it);
        }
      }
    }
  }

  return {
    items: allItems,
    folders,
    totalCount: Math.max(reportedTotal, allItems.length)
  };
}

export async function unfollowCreator(
  followKey: string,
  site: StoreSite = 'maniax'
): Promise<{ ok: boolean; message: string }> {
  const status = await getLoginStatus();
  if (!status.loggedIn) {
    return { ok: false, message: '请先登录 DLsite 账号后再取消关注' };
  }
  await ensureAdultCookie();
  try {
    const res = await session.defaultSession.fetch(`https://www.dlsite.com/${site}/follow/remove`, {
      method: 'POST',
      credentials: 'include',
      headers: {
        'User-Agent': BROWSER_UA,
        'Accept-Language': 'zh-CN,zh;q=0.9,ja;q=0.8',
        'Content-Type': 'application/x-www-form-urlencoded',
        'X-Requested-With': 'XMLHttpRequest',
        Origin: 'https://www.dlsite.com',
        Referer: `https://www.dlsite.com/${site}/mypage/followlist`
      },
      body: new URLSearchParams({ follow_key: followKey }).toString()
    });
    if (res.ok) {
      const text = await res.text().catch(() => '');
      try {
        const json = JSON.parse(text) as { result?: boolean; msg?: string };
        if (json.result === false) {
          return { ok: false, message: json.msg || '取消关注失败' };
        }
      } catch {
        // Non-JSON 200 OK response
      }
      return { ok: true, message: '已取消关注' };
    }
    return { ok: false, message: `取消关注失败 (HTTP ${res.status})` };
  } catch (err) {
    return {
      ok: false,
      message: `取消关注失败：${err instanceof Error ? err.message : String(err)}`
    };
  }
}
