import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { app, BrowserWindow, session } from 'electron';
import type {
  CartItem,
  CartPageData,
  CouponDetailBlock,
  CouponDetailLink,
  CouponDetailSection,
  CouponFeaturedWork,
  CouponFloorCategory,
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
  fetchSingleProduct,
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

  const htmls = await Promise.all(urls.map((url) => fetchAuthedHtml(url).catch(() => '')));
  const seen = new Set<string>();
  const ids: string[] = [];

  for (const html of htmls) {
    if (!html) continue;
    for (const id of extractProductIdsFromHtml(html, 60)) {
      if (!seen.has(id)) {
        seen.add(id);
        ids.push(id);
      }
    }
  }
  return ids;
}

async function fetchCartIds(): Promise<string[]> {
  const { entries } = await fetchParsedCartEntries();
  if (entries.length > 0) {
    return entries.map((e) => e.workId);
  }
  await ensureAdultCookie();
  const urls = [
    'https://www.dlsite.com/maniax/cart',
    'https://www.dlsite.com/home/cart'
  ];

  const htmls = await Promise.all(urls.map((url) => fetchAuthedHtml(url).catch(() => '')));
  const seen = new Set<string>();
  const ids: string[] = [];

  for (const html of htmls) {
    if (!html) continue;
    for (const id of extractCartIdsFromHtml(html)) {
      if (!seen.has(id)) {
        seen.add(id);
        ids.push(id);
      }
    }
  }
  return ids;
}

export async function getCartAndWishlistIds(): Promise<{
  cartIds: string[];
  wishlistIds: string[];
}> {
  const now = Date.now();
  const cachedCartIds =
    cartCache && now - cartCache.fetchedAt < ACCOUNT_MEM_CACHE_TTL_MS
      ? cartCache.data.items.map((it) => it.workId.toUpperCase())
      : null;
  const cachedWishlistIds =
    wishlistCache && now - wishlistCache.fetchedAt < ACCOUNT_MEM_CACHE_TTL_MS
      ? wishlistCache.data.items.map((it) => it.workId.toUpperCase())
      : null;

  const [cartIds, wishlistIds] = await Promise.all([
    cachedCartIds ? Promise.resolve(cachedCartIds) : fetchCartIds(),
    cachedWishlistIds ? Promise.resolve(cachedWishlistIds) : fetchWishlistIds()
  ]);
  return { cartIds, wishlistIds };
}

export async function fetchWishlist(): Promise<StoreWorkItem[]> {
  const ids = await fetchWishlistIds();
  return hydrateWorkIds(ids.slice(0, 50), 'maniax', 8);
}

const ALL_COUPON_CATEGORIES: CouponFloorCategory[] = [
  'doujin',
  'comic',
  'game',
  'app',
  'ai',
  'female'
];

const COUPON_CACHE_TTL_MS = 3 * 60 * 1000;
const COUPON_DISK_SWR_TTL_MS = 24 * 60 * 60 * 1000;
const ACCOUNT_MEM_CACHE_TTL_MS = 3 * 60 * 1000;
const ACCOUNT_DISK_SWR_TTL_MS = 24 * 60 * 60 * 1000;

const WISHLIST_CACHE_FILE = 'wishlist-cache.json';
const CART_CACHE_FILE = 'cart-cache.json';
const FOLLOWLIST_CACHE_FILE = 'followlist-cache.json';

let baseCouponsCache: { fetchedAt: number; items: OwnedCoupon[] } | null = null;
let enrichedCouponsCache: { fetchedAt: number; items: OwnedCoupon[] } | null = null;
let inFlightBaseCoupons: Promise<OwnedCoupon[]> | null = null;
let inFlightEnrichCoupons: Promise<OwnedCoupon[]> | null = null;

let wishlistCache: { fetchedAt: number; data: WishlistData } | null = null;
let inFlightWishlist: Promise<WishlistData | null> | null = null;
let wishlistMutationEpoch = 0;

let cartCache: { fetchedAt: number; data: CartPageData } | null = null;
let inFlightCart: Promise<CartPageData | null> | null = null;
let cartMutationEpoch = 0;

let followListCache: { fetchedAt: number; data: FollowListData } | null = null;
let inFlightFollowList: Promise<FollowListData | null> | null = null;
let followListMutationEpoch = 0;

let activeAccountHash = '';

function hashAccountId(loginId: string): string {
  const norm = loginId.trim().toLowerCase();
  if (!norm) return '';
  return crypto.createHash('sha256').update(norm).digest('hex').slice(0, 16);
}

function getAccountDiskCachePath(fileName: string): string {
  return path.join(app.getPath('userData'), 'DLsiteClientData', fileName);
}

function getCouponsDiskCachePath(): string {
  return getAccountDiskCachePath('coupons-cache.json');
}

function readAccountDiskCache<T>(
  fileName: string
): { accountHash?: string; fetchedAt: number; data: T } | null {
  try {
    const p = getAccountDiskCachePath(fileName);
    if (!fs.existsSync(p)) return null;
    const raw = JSON.parse(fs.readFileSync(p, 'utf8')) as {
      accountHash?: string;
      fetchedAt?: number;
      data?: T;
    };
    if (!raw || typeof raw.fetchedAt !== 'number' || raw.data === undefined || raw.data === null) {
      return null;
    }
    if (activeAccountHash && raw.accountHash && raw.accountHash !== activeAccountHash) {
      return null;
    }
    return { accountHash: raw.accountHash, fetchedAt: raw.fetchedAt, data: raw.data };
  } catch {
    return null;
  }
}

function writeAccountDiskCache<T>(fileName: string, data: T): void {
  try {
    const p = getAccountDiskCachePath(fileName);
    fs.mkdirSync(path.dirname(p), { recursive: true });
    fs.writeFileSync(
      p,
      JSON.stringify({
        accountHash: activeAccountHash || undefined,
        fetchedAt: Date.now(),
        data
      }),
      'utf8'
    );
  } catch {
    // Ignore disk cache write errors
  }
}

function deleteAccountDiskCache(fileName: string): void {
  try {
    const p = getAccountDiskCachePath(fileName);
    if (fs.existsSync(p)) fs.unlinkSync(p);
  } catch {
    // Ignore
  }
}

function readCouponsDiskCache(): { accountHash?: string; fetchedAt: number; items: OwnedCoupon[] } | null {
  try {
    const p = getCouponsDiskCachePath();
    if (!fs.existsSync(p)) return null;
    const raw = JSON.parse(fs.readFileSync(p, 'utf8')) as {
      accountHash?: string;
      fetchedAt?: number;
      items?: OwnedCoupon[];
    };
    if (!raw || typeof raw.fetchedAt !== 'number' || !Array.isArray(raw.items)) return null;
    if (activeAccountHash && raw.accountHash && raw.accountHash !== activeAccountHash) {
      return null;
    }
    return { accountHash: raw.accountHash, fetchedAt: raw.fetchedAt, items: raw.items };
  } catch {
    return null;
  }
}

function writeCouponsDiskCache(items: OwnedCoupon[]): void {
  try {
    const p = getCouponsDiskCachePath();
    fs.mkdirSync(path.dirname(p), { recursive: true });
    fs.writeFileSync(
      p,
      JSON.stringify({
        accountHash: activeAccountHash || undefined,
        fetchedAt: Date.now(),
        items
      }),
      'utf8'
    );
  } catch {
    // Ignore disk cache write errors
  }
}

export function setActiveCouponAccount(loginId?: string): void {
  const nextHash = loginId ? hashAccountId(loginId) : '';
  if (!nextHash) return;
  const existingHashes = [
    readCouponsDiskCache()?.accountHash,
    readAccountDiskCache<WishlistData>(WISHLIST_CACHE_FILE)?.accountHash,
    readAccountDiskCache<CartPageData>(CART_CACHE_FILE)?.accountHash,
    readAccountDiskCache<FollowListData>(FOLLOWLIST_CACHE_FILE)?.accountHash
  ].filter(Boolean) as string[];
  if (existingHashes.some((h) => h !== nextHash)) {
    clearAllAccountCaches();
  }
  activeAccountHash = nextHash;
}

export function clearOwnedCouponsCache(): void {
  baseCouponsCache = null;
  enrichedCouponsCache = null;
  inFlightBaseCoupons = null;
  inFlightEnrichCoupons = null;
  deleteAccountDiskCache('coupons-cache.json');
}

export function clearAllAccountCaches(): void {
  clearOwnedCouponsCache();
  wishlistMutationEpoch += 1;
  wishlistCache = null;
  inFlightWishlist = null;
  cartMutationEpoch += 1;
  cartCache = null;
  inFlightCart = null;
  followListMutationEpoch += 1;
  followListCache = null;
  inFlightFollowList = null;
  deleteAccountDiskCache(WISHLIST_CACHE_FILE);
  deleteAccountDiskCache(CART_CACHE_FILE);
  deleteAccountDiskCache(FOLLOWLIST_CACHE_FILE);
}

function decodeHtmlEntitiesBasic(s: string): string {
  return s
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/&#(\d+);/g, (_m, n) => {
      const code = Number(n);
      return Number.isFinite(code) && code > 0 ? String.fromCharCode(code) : '';
    });
}

function normalizeCouponText(s: string): string {
  return decodeHtmlEntitiesBasic(s).replace(/[\s\u3000]+/g, ' ').trim();
}

function extractDiscountInfo(
  text: string
): { discountText: string; discountKind: 'percent' | 'amount' | 'other'; discountValue: number } {
  const percentMatch =
    text.match(/(\d{1,2})\s*%\s*OFF/i) ||
    text.match(/(\d{1,2})\s*%\s*(?:割引|折扣|オフ)/i) ||
    text.match(/(?:^|\s)(\d{1,2})%(?:\s|$)/);
  if (percentMatch?.[1]) {
    const val = Number(percentMatch[1]);
    if (Number.isFinite(val) && val > 0 && val <= 99) {
      return {
        discountText: `${val}%OFF`,
        discountKind: 'percent',
        discountValue: val
      };
    }
  }

  const amountMatch =
    text.match(/([0-9,]+)\s*(円|日元|JPY|pt|ポイント)\s*(?:OFF|割引|引き|减|立减|オフ)/i) ||
    text.match(/(?:¥|￥)\s*([0-9,]+)\s*(?:OFF|割引|引き|减|立减|オフ)?/i);
  if (amountMatch?.[1]) {
    const rawNum = Number(amountMatch[1].replace(/,/g, ''));
    if (Number.isFinite(rawNum) && rawNum > 0) {
      const unit = amountMatch[2] || '円';
      const labelUnit = /pt|ポイント/i.test(unit) ? 'pt' : /日元/i.test(unit) ? '日元' : '円';
      return {
        discountText: `${rawNum.toLocaleString('en-US')}${labelUnit}OFF`,
        discountKind: 'amount',
        discountValue: rawNum
      };
    }
  }

  return {
    discountText: '优惠券',
    discountKind: 'other',
    discountValue: 0
  };
}

function parseCouponExpireMs(raw?: string): number | undefined {
  if (!raw) return undefined;
  const s = normalizeCouponText(raw);
  // Matches: 2027/1/7 23:59:59, 2027-01-07 23:59, 2027年1月7日 23時59分, 2027/1/7
  const m = s.match(
    /(\d{4})\s*[\/\-年]\s*(\d{1,2})\s*[\/\-月]\s*(\d{1,2})\s*日?(?:\s*(?:\([^)]*\))?\s*(\d{1,2})\s*[:：時时]\s*(\d{1,2})(?:\s*[:：分]\s*(\d{1,2}))?)?/
  );
  if (!m) return undefined;
  const year = Number(m[1]);
  const month = Number(m[2]);
  const day = Number(m[3]);
  const hour = m[4] !== undefined ? Number(m[4]) : 23;
  const minute = m[5] !== undefined ? Number(m[5]) : 59;
  const second = m[6] !== undefined ? Number(m[6]) : 59;
  if (month < 1 || month > 12 || day < 1 || day > 31) return undefined;
  // DLsite coupon deadlines are in JST (UTC+9)
  const utcMs = Date.UTC(year, month - 1, day, hour - 9, minute, second);
  return Number.isFinite(utcMs) ? utcMs : undefined;
}

function extractUsageLimitText(text: string): string | undefined {
  if (
    /不限使用次数|不限使用次數|可重复使用[，,、\s]*不限次数|可重複使用[，,、\s]*不限次數|回数制限なし|回数無制限|何度でも(?:利用|使用)|Unlimited(?:\s+uses?)?/i.test(
      text
    )
  ) {
    return '不限使用次数';
  }
  const m = text.match(
    /(仅限使用?\s*\d+\s*次|限定使用?\s*\d+\s*次|最多使用?\s*\d+\s*次|剩余\s*\d+\s*次|剩餘\s*\d+\s*次|残り\s*\d+\s*回|\d+\s*回限り|\d+\s*回まで(?:使用可)?|Use\s+up\s+to\s+\d+\s+times?)/i
  );
  return m?.[1] ? normalizeCouponText(m[1]) : undefined;
}

function extractExpiresText(text: string): string | undefined {
  const m =
    text.match(
      /(\d{4}\s*[\/\-年]\s*\d{1,2}\s*[\/\-月]\s*\d{1,2}日?(?:\s+\d{1,2}:\d{2}(?::\d{2})?)?(?:\s*\(JST\))?(?:\s*(?:截止|まで|有効|有效|迄))?)/i
    ) ||
    text.match(/(\d{4}[\/\-]\d{1,2}[\/\-]\d{1,2}[^\s]{0,20})/);
  return m?.[1] ? normalizeCouponText(m[1]) : undefined;
}

function inferCouponCategories(
  title: string,
  detailText: string,
  targetUrls: string[] = [],
  metaHint = '',
  siteScopes: string[] = []
): CouponFloorCategory[] {
  const cats = new Set<CouponFloorCategory>();
  const hintLower = `${metaHint} ${siteScopes.join(' ')}`.toLowerCase();
  const urlLower = targetUrls.join(' ').toLowerCase();
  const textCombined = `${title} ${detailText}`;

  const addFromSiteCode = (code: string) => {
    const c = code.trim().toLowerCase();
    if (!c) return;
    if (c === 'maniax' || c === 'home' || c === 'doujin' || c === 'maniax-touch' || c === 'home-touch') {
      cats.add('doujin');
    } else if (c === 'books' || c === 'comic' || c === 'comipo' || c === 'manga') {
      cats.add('comic');
    } else if (c === 'pro' || c === 'soft' || c === 'pc' || c === 'game' || c === 'bishoujo') {
      cats.add('game');
    } else if (c === 'appx' || c === 'app' || c === 'mobile' || c === 'smartphone') {
      cats.add('app');
    } else if (c === 'ai' || c === 'aix') {
      cats.add('ai');
    } else if (c === 'girls' || c === 'bl' || c === 'garumani' || c === 'otome' || c === 'female' || c === 'girls-pro') {
      cats.add('female');
    }
  };

  for (const s of siteScopes) addFromSiteCode(s);

  // Explicit metadata tokens (from JSON floor/site fields or DOM dataset/classes)
  if (/\b(?:maniax|home|doujin)\b/i.test(hintLower) || /\/(?:maniax|home)\/(?!mypage)/i.test(urlLower)) {
    cats.add('doujin');
  }
  if (/\b(?:books|comic|comipo|manga)\b/i.test(hintLower) || /\/(?:books|comic)\/(?!mypage)|comipo/i.test(urlLower)) {
    cats.add('comic');
  }
  if (/\b(?:pro|soft|bishoujo|pcgame)\b/i.test(hintLower) || /\/(?:pro|soft)\/(?!mypage)/i.test(urlLower)) {
    cats.add('game');
  }
  if (/\b(?:appx|app|smartphone|mobile)\b/i.test(hintLower) || /\/(?:appx|app)\/(?!mypage)/i.test(urlLower)) {
    cats.add('app');
  }
  if (/\b(?:ai|aix)\b/i.test(hintLower) || /\/ai\/(?!mypage)/i.test(urlLower)) {
    cats.add('ai');
  }
  if (/\b(?:girls|bl|garumani|otome|female)\b/i.test(hintLower) || /\/(?:girls|bl|garumani)\/(?!mypage)/i.test(urlLower)) {
    cats.add('female');
  }

  // Keyword checks on title + detail text
  const isBroad =
    /全站|全フロア|すべての作品|全作品|対象フロア全|全商品|全品类|all\s*floors|all\s*works|翻译作品|翻訳作品|公式翻訳/i.test(
      textCombined
    );

  if (cats.size === 0 || !isBroad) {
    if (/同人|doujin/i.test(textCombined)) cats.add('doujin');
    if (/成人漫画|电子书|電子書籍|comipo|コミポ|コミックフロア|漫画フロア|(?<![A-Za-z])漫画(?![A-Za-z])/i.test(textCombined)) {
      cats.add('comic');
    }
    if (/美少女游戏|美少女ゲーム|PC\s*软件|PC\s*ソフト|PC\s*游戏|PC\s*ゲーム/i.test(textCombined)) {
      cats.add('game');
    }
    if (/手机游戏|スマホゲーム|スマートフォン|アプリ|Android\s*ゲーム/i.test(textCombined)) {
      cats.add('app');
    }
    if (/AI\s*生成|AI\s*作品|AI\s*フロア/i.test(textCombined)) {
      cats.add('ai');
    }
    if (/女性向|乙女|がるまに|(?<![A-Za-z])BL(?![A-Za-z])|(?<![A-Za-z])TL(?![A-Za-z])/i.test(textCombined)) {
      cats.add('female');
    }
  }

  // Broad coupons (or coupons without explicit floor restriction) apply across all 6 floors
  if (cats.size === 0 || (isBroad && cats.size <= 1 && !/仅限|限定|のみ|only/i.test(title))) {
    return [...ALL_COUPON_CATEGORIES];
  }

  return ALL_COUPON_CATEGORIES.filter((c) => cats.has(c));
}

function collectCleanDetailLinks(links: { href: string; text: string }[]): CouponDetailLink[] {
  const seen = new Set<string>();
  const out: CouponDetailLink[] = [];
  for (const l of links) {
    const rawHref = (l.href || '').trim();
    if (!rawHref || /^javascript:/i.test(rawHref) || rawHref === '#') continue;
    const url = rawHref.startsWith('//')
      ? `https:${rawHref}`
      : rawHref.startsWith('/')
        ? `https://www.dlsite.com${rawHref}`
        : rawHref;
    if (!/^https?:\/\//i.test(url)) continue;
    if (/\/mypage\/coupon(?:\/|$|\?)/i.test(url)) continue;
    if (seen.has(url)) continue;
    seen.add(url);
    const label = normalizeCouponText(l.text || '') || '查看适用作品';
    out.push({ label, url });
  }
  return out;
}

function cleanDetailLines(
  rawLines: string[],
  title: string,
  expiresAt?: string,
  discountText?: string,
  usageLimitText?: string
): string[] {
  const skipSet = new Set<string>([
    'new',
    '详细内容',
    '詳細内容',
    '詳細',
    '詳細を見る',
    '詳しく見る',
    '閉じる',
    '收起',
    'details',
    'close'
  ]);
  const normTitle = normalizeCouponText(title).toLowerCase();
  const normExpire = expiresAt ? normalizeCouponText(expiresAt).toLowerCase() : '';
  const normDiscount = discountText ? normalizeCouponText(discountText).toLowerCase() : '';
  const normUsage = usageLimitText ? normalizeCouponText(usageLimitText).toLowerCase() : '';

  const seen = new Set<string>();
  const result: string[] = [];
  for (const raw of rawLines) {
    const line = normalizeCouponText(raw);
    if (!line || line.length < 2) continue;
    const lower = line.toLowerCase();
    if (skipSet.has(lower)) continue;
    if (lower === normTitle || lower === normExpire || lower === normDiscount || lower === normUsage) continue;
    if (/^\d{1,2}%\s*off(?:\s*coupon)?$/i.test(line) || /^coupon$/i.test(line)) continue;
    if (seen.has(lower)) continue;
    seen.add(lower);
    result.push(line);
  }
  return result.slice(0, 20);
}

function pickBestCouponTargetUrl(links: { href: string; text: string }[]): string | undefined {
  const valid = links
    .map((l) => ({
      href: l.href.startsWith('//')
        ? `https:${l.href}`
        : l.href.startsWith('/')
          ? `https://www.dlsite.com${l.href}`
          : l.href,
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
    (l) => /查看对象作品|対象作品|适用作品|作品詳細|詳細ページ/i.test(l.text),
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
    combined.match(/满\s*([0-9,]+)\s*(?:円|日元|JPY)/i);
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
    if (/PC\s*软件|PC\s*ソフト|美少女ゲーム|美少女游戏/i.test(combined)) {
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
    if (/女性向|乙女|がるまに|\bBL\b|\bTL\b/i.test(combined)) {
      scopes.add('girls');
      scopes.add('bl');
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

function parseCouponsFromJson(payload: unknown, sourceSite: StoreSite): OwnedCoupon[] {
  const candidates: Record<string, unknown>[] = [];
  const visit = (node: unknown, depth = 0) => {
    if (!node || depth > 4) return;
    if (Array.isArray(node)) {
      for (const item of node) {
        if (item && typeof item === 'object' && !Array.isArray(item)) {
          const obj = item as Record<string, unknown>;
          const hasTitle =
            typeof obj.coupon_name === 'string' ||
            typeof obj.name === 'string' ||
            typeof obj.title === 'string' ||
            typeof obj.coupon_title === 'string';
          const hasCouponHint =
            'coupon_id' in obj ||
            'discount_rate' in obj ||
            'discount_price' in obj ||
            'discount_amount' in obj ||
            'discount_value' in obj ||
            'limit_date' in obj ||
            'expire_date' in obj ||
            'valid_end_date' in obj ||
            'end_date' in obj;
          if (hasTitle && hasCouponHint) {
            candidates.push(obj);
            continue;
          }
        }
        visit(item, depth + 1);
      }
      return;
    }
    if (typeof node === 'object') {
      const obj = node as Record<string, unknown>;
      for (const val of Object.values(obj)) {
        if (val && typeof val === 'object') {
          visit(val, depth + 1);
        }
      }
    }
  };
  visit(payload);

  const coupons: OwnedCoupon[] = [];
  const seen = new Set<string>();
  for (let i = 0; i < candidates.length; i++) {
    const obj = candidates[i];
    const title = normalizeCouponText(
      String(obj.coupon_name || obj.coupon_title || obj.title || obj.name || '')
    );
    if (!title) continue;

    const rawId = String(obj.coupon_id || obj.id || obj.code || `json-${sourceSite}-${i}`).trim();
    const dedupKey = `${rawId}|${title}`;
    if (seen.has(dedupKey)) continue;
    seen.add(dedupKey);

    const rawDescParts: string[] = [];
    for (const k of ['description', 'detail', 'details', 'note', 'notice', 'comment', 'summary', 'conditions', 'condition', 'usage_condition']) {
      const v = obj[k];
      if (typeof v === 'string' && v.trim()) {
        rawDescParts.push(...v.replace(/<br\s*\/?>/gi, '\n').replace(/<[^>]+>/g, '\n').split(/\r?\n/));
      } else if (Array.isArray(v)) {
        for (const sub of v) {
          if (typeof sub === 'string' && sub.trim()) rawDescParts.push(sub);
        }
      }
    }

    const rawLinks: { href: string; text: string }[] = [];
    for (const k of ['url', 'target_url', 'link', 'campaign_url', 'work_url', 'list_url', 'search_url']) {
      const v = obj[k];
      if (typeof v === 'string' && v.trim()) {
        rawLinks.push({ href: v.trim(), text: '查看适用作品' });
      }
    }
    if (Array.isArray(obj.links)) {
      for (const l of obj.links) {
        if (l && typeof l === 'object') {
          const lo = l as Record<string, unknown>;
          const href = String(lo.href || lo.url || '');
          const text = String(lo.text || lo.label || lo.title || '');
          if (href) rawLinks.push({ href, text });
        }
      }
    }

    // Discount info from structured fields first, then fallback to text parsing
    let discountInfo = extractDiscountInfo(`${title} ${rawDescParts.join(' ')}`);
    const rawRate = Number(obj.discount_rate ?? obj.rate ?? obj.discount_percent ?? 0);
    const rawAmount = Number(obj.discount_price ?? obj.discount_amount ?? obj.discount_yen ?? 0);
    const rawType = String(obj.discount_type || '').toLowerCase();
    const rawVal = Number(obj.discount_value ?? obj.value ?? 0);
    if (Number.isFinite(rawRate) && rawRate > 0 && rawRate <= 99) {
      discountInfo = { discountText: `${rawRate}%OFF`, discountKind: 'percent', discountValue: rawRate };
    } else if (Number.isFinite(rawAmount) && rawAmount > 0) {
      discountInfo = {
        discountText: `${rawAmount.toLocaleString('en-US')}円OFF`,
        discountKind: 'amount',
        discountValue: rawAmount
      };
    } else if (Number.isFinite(rawVal) && rawVal > 0) {
      if (rawType.includes('percent') || rawType.includes('rate') || (rawVal <= 95 && discountInfo.discountKind !== 'amount')) {
        discountInfo = { discountText: `${rawVal}%OFF`, discountKind: 'percent', discountValue: rawVal };
      } else {
        discountInfo = {
          discountText: `${rawVal.toLocaleString('en-US')}円OFF`,
          discountKind: 'amount',
          discountValue: rawVal
        };
      }
    }

    const rawExpire = String(
      obj.limit_date ||
        obj.expire_date ||
        obj.expired_at ||
        obj.valid_end_date ||
        obj.end_date ||
        obj.expires_at ||
        ''
    ).trim();
    const expiresAt = rawExpire
      ? /截止|まで|JST/i.test(rawExpire)
        ? normalizeCouponText(rawExpire)
        : `${normalizeCouponText(rawExpire)} (JST)截止`
      : extractExpiresText(`${title} ${rawDescParts.join(' ')}`);
    const expiresAtMs = parseCouponExpireMs(expiresAt || rawExpire);

    const isNew = Boolean(
      obj.is_new ||
        obj.new_flag ||
        obj.isNew ||
        Number(obj.new_flg) === 1 ||
        String(obj.badge || '').toUpperCase() === 'NEW'
    );

    let usageLimitText: string | undefined;
    if (obj.is_unlimited === true || Number(obj.is_unlimited) === 1 || Number(obj.max_use_count) === 0 || Number(obj.use_limit) === 0) {
      usageLimitText = '不限使用次数';
    } else if (typeof obj.usage_limit_text === 'string' && obj.usage_limit_text.trim()) {
      usageLimitText = normalizeCouponText(obj.usage_limit_text);
    } else if (Number(obj.remaining_count ?? obj.usable_count ?? 0) > 0) {
      usageLimitText = `剩余 ${Number(obj.remaining_count ?? obj.usable_count)} 次`;
    } else if (Number(obj.max_use_count ?? obj.limit_count ?? 0) > 0) {
      const cnt = Number(obj.max_use_count ?? obj.limit_count);
      usageLimitText = cnt === 1 ? '仅限使用1次' : `最多使用${cnt}次`;
    } else {
      usageLimitText = extractUsageLimitText(`${title} ${rawDescParts.join(' ')}`);
    }

    const floorTokens: string[] = [];
    for (const k of ['site_id', 'site_ids', 'floor', 'floors', 'target_floors', 'target_sites', 'categories', 'category', 'site']) {
      const v = obj[k];
      if (typeof v === 'string' && v.trim()) {
        floorTokens.push(v.trim());
      } else if (Array.isArray(v)) {
        for (const item of v) {
          if (typeof item === 'string' && item.trim()) floorTokens.push(item.trim());
          else if (item && typeof item === 'object') {
            const io = item as Record<string, unknown>;
            const s = String(io.site_id || io.id || io.code || io.name || '');
            if (s) floorTokens.push(s);
          }
        }
      }
    }

    const detailLinks = collectCleanDetailLinks(rawLinks);
    const targetUrl = pickBestCouponTargetUrl(rawLinks);
    const allUrls = detailLinks.map((l) => l.url);
    const plainJoined = normalizeCouponText(rawDescParts.join(' '));
    const parsedCond = parseCouponConditions(title, plainJoined, allUrls);
    const detailLines = cleanDetailLines(
      rawDescParts,
      title,
      expiresAt,
      discountInfo.discountText,
      usageLimitText
    );
    const categories = inferCouponCategories(
      title,
      plainJoined,
      allUrls,
      floorTokens.join(' '),
      parsedCond.siteScopes || []
    );

    let badgeImageUrl = typeof obj.image_url === 'string'
      ? obj.image_url
      : typeof obj.icon_url === 'string'
        ? obj.icon_url
        : typeof obj.img_url === 'string'
          ? obj.img_url
          : undefined;
    if (badgeImageUrl?.startsWith('//')) badgeImageUrl = `https:${badgeImageUrl}`;
    else if (badgeImageUrl?.startsWith('/')) badgeImageUrl = `https://www.dlsite.com${badgeImageUrl}`;

    const isAdult = Boolean(
      obj.is_adult ||
        obj.is_r18 ||
        Number(obj.adult_flg) === 1 ||
        sourceSite === 'maniax' ||
        parsedCond.r18Only ||
        floorTokens.some((t) => /^(?:maniax|books|pro|appx|girls|bl)$/i.test(t))
    );

    coupons.push({
      id: rawId,
      title,
      discountText: discountInfo.discountText,
      discountKind: discountInfo.discountKind,
      discountValue: discountInfo.discountValue,
      isNew,
      usageLimitText,
      expiresAt,
      expiresAtMs,
      isAdult,
      categories,
      badgeImageUrl,
      conditionText: plainJoined.slice(0, 260),
      detailLines,
      detailLinks,
      targetUrl,
      ...parsedCond
    });
  }

  return coupons;
}

function extractEmbeddedCouponsJsonFromHtml(html: string, sourceSite: StoreSite): OwnedCoupon[] {
  const patterns = [
    /(?:window\.__INITIAL_STATE__|window\.__NUXT__|couponList|couponsData|initialCoupons)\s*=\s*(\{[\s\S]{20,200000}?\}|\[[\s\S]{20,200000}?\])\s*;/i,
    /data-coupons="([^"]{20,200000})"/i,
    /:coupons="([^"]{20,200000})"/i
  ];
  for (const re of patterns) {
    const m = html.match(re);
    if (!m?.[1]) continue;
    try {
      const raw = decodeHtmlEntitiesBasic(m[1]);
      const parsed = JSON.parse(raw);
      const list = parseCouponsFromJson(parsed, sourceSite);
      if (list.length > 0) return list;
    } catch {
      // Ignore malformed JSON snippet
    }
  }
  return [];
}

function parseCouponsFromHtml(html: string, sourceSite: StoreSite = 'home'): OwnedCoupon[] {
  const embedded = extractEmbeddedCouponsJsonFromHtml(html, sourceSite);
  if (embedded.length > 0) return embedded;

  const coupons: OwnedCoupon[] = [];
  const seen = new Set<string>();
  const cardBlocks = html
    .split(/class="[^"]*(?:coupon_item|coupon_box|coupon_card|couponList__item|coupon_list_item)[^"]*"/i)
    .slice(1);

  for (let i = 0; i < cardBlocks.length; i++) {
    const block = cardBlocks[i].slice(0, 12000);
    const metaHint = block.slice(0, 300);
    const cleanedHtml = block
      .replace(/<script[\s\S]*?<\/script>/gi, ' ')
      .replace(/<style[\s\S]*?<\/style>/gi, ' ');
    const lineSplitText = cleanedHtml
      .replace(/<(?:br\s*\/?|\/(?:p|div|li|dt|dd|tr|h[1-6]|section|article))>/gi, '\n')
      .replace(/<[^>]+>/g, ' ');
    const rawLines = lineSplitText
      .split(/\r?\n/)
      .map((s) => normalizeCouponText(s))
      .filter(Boolean);
    const plain = normalizeCouponText(lineSplitText);
    if (!plain || plain.length < 4) continue;

    const titleMatch =
      block.match(/class="[^"]*(?:coupon_name|coupon_title|item_title|title)[^"]*"[^>]*>([\s\S]*?)<\/(?:div|p|h[1-6]|span|a)>/i) ||
      block.match(/<(?:h3|h4|strong)[^>]*>([\s\S]*?)<\/(?:h3|h4|strong)>/i);
    const title = titleMatch
      ? normalizeCouponText(titleMatch[1].replace(/<[^>]+>/g, ' '))
      : rawLines.find((l) => l.length >= 6 && !/^(?:NEW|\d+%OFF|不限使用次数|詳細|详细内容)$/i.test(l)) ||
        plain.slice(0, 60);
    if (!title || seen.has(title)) continue;
    seen.add(title);

    const discountInfo = extractDiscountInfo(`${title} ${plain}`);
    const expiresAt = extractExpiresText(plain);
    const expiresAtMs = parseCouponExpireMs(expiresAt);
    const usageLimitText = extractUsageLimitText(plain);
    const isNew =
      /class="[^"]*(?:badge_new|icon_new|coupon_new|is_new|label_new)[^"]*"/i.test(block) ||
      /(?:^|[\s>])NEW(?:[\s<]|$)/.test(plain);

    const imgMatch =
      block.match(/<img[^>]+(?:data-src|data-original|src)="([^"]+)"/i);
    let badgeImageUrl = imgMatch?.[1]?.trim();
    if (badgeImageUrl) {
      if (badgeImageUrl.startsWith('//')) badgeImageUrl = `https:${badgeImageUrl}`;
      else if (badgeImageUrl.startsWith('/')) badgeImageUrl = `https://www.dlsite.com${badgeImageUrl}`;
      if (/spacer|blank|1x1|loading/i.test(badgeImageUrl)) badgeImageUrl = undefined;
    }

    const links: { href: string; text: string }[] = [];
    for (const m of block.matchAll(/<a[^>]+href="([^"]+)"[^>]*>([\s\S]*?)<\/a>/gi)) {
      const href = m[1];
      const text = normalizeCouponText(m[2].replace(/<[^>]+>/g, ' '));
      links.push({ href, text });
    }
    const detailLinks = collectCleanDetailLinks(links);
    const targetUrl = pickBestCouponTargetUrl(links);
    const allUrls = detailLinks.map((l) => l.url);

    const parsedCond = parseCouponConditions(title, plain, allUrls);
    const detailLines = cleanDetailLines(
      rawLines,
      title,
      expiresAt,
      discountInfo.discountText,
      usageLimitText
    );
    const categories = inferCouponCategories(
      title,
      plain,
      allUrls,
      metaHint,
      parsedCond.siteScopes || []
    );

    const couponIdMatch = block.match(/data-coupon[-_]?id="([^"]+)"/i);
    coupons.push({
      id: couponIdMatch?.[1] || `coupon-${sourceSite}-${i}-${title.slice(0, 16)}`,
      title,
      discountText: discountInfo.discountText,
      discountKind: discountInfo.discountKind,
      discountValue: discountInfo.discountValue,
      isNew,
      usageLimitText,
      expiresAt,
      expiresAtMs,
      isAdult: sourceSite === 'maniax' || Boolean(parsedCond.r18Only),
      categories,
      badgeImageUrl,
      conditionText: plain.slice(0, 260),
      detailLines,
      detailLinks,
      targetUrl,
      ...parsedCond
    });
  }
  return coupons;
}

async function fetchCouponsAjaxForSite(site: StoreSite): Promise<OwnedCoupon[]> {
  try {
    const res = await session.defaultSession.fetch(
      `https://www.dlsite.com/${site}/mypage/coupon/list/ajax`,
      {
        credentials: 'include',
        headers: {
          'User-Agent': BROWSER_UA,
          'Accept-Language': 'zh-CN,zh;q=0.9,ja;q=0.8',
          'X-Requested-With': 'XMLHttpRequest',
          Referer: `https://www.dlsite.com/${site}/mypage/coupon/list`
        }
      }
    );
    if (!res.ok) return [];
    const text = (await res.text()).trim();
    if (!text) return [];
    if (text.startsWith('{') || text.startsWith('[')) {
      try {
        const json = JSON.parse(text);
        const fromJson = parseCouponsFromJson(json, site);
        if (fromJson.length > 0) return fromJson;
        if (json && typeof json === 'object') {
          for (const val of Object.values(json as Record<string, unknown>)) {
            if (typeof val === 'string' && val.includes('<')) {
              const fromHtml = parseCouponsFromHtml(val, site);
              if (fromHtml.length > 0) return fromHtml;
            }
          }
        }
      } catch {
        // Fallback to HTML parser
      }
    }
    if (text.includes('<')) {
      return parseCouponsFromHtml(text, site);
    }
    return [];
  } catch {
    return [];
  }
}

async function fetchCouponsViaHiddenWindow(): Promise<OwnedCoupon[]> {
  return new Promise((resolve) => {
    let settled = false;
    let triedManiaxFallback = false;
    let loadCount = 0;
    let isNavigating = false;
    const visitedPageUrls = new Set<string>();
    const collectedAllPages: OwnedCoupon[] = [];
    const seenRealCouponIds = new Set<string>();

    const win = new BrowserWindow({
      show: false,
      width: 1280,
      height: 920,
      webPreferences: {
        contextIsolation: true,
        nodeIntegration: false,
        backgroundThrottling: false
      }
    });

    const finish = (list: OwnedCoupon[]) => {
      if (settled) return;
      settled = true;
      if (!win.isDestroyed()) win.destroy();
      resolve(list);
    };

    const timer = setTimeout(() => finish(collectedAllPages), 20000);
    let activeLoadSeq = 0;

    win.webContents.on('did-start-navigation', (_e, _url, isInPlace, isMainFrame) => {
      if (isMainFrame && !isInPlace) {
        isNavigating = true;
      }
    });

    // Trigger on dom-ready instead of did-finish-load so we don't block waiting for
    // dozens of badge/cover images, fonts, and analytics scripts to download.
    win.webContents.on('dom-ready', async () => {
      isNavigating = false;
      const mySeq = ++activeLoadSeq;
      try {
        loadCount += 1;
        if (loadCount > 12) {
          clearTimeout(timer);
          finish(collectedAllPages);
          return;
        }
        const currentUrl = win.webContents.getURL();
        if (/\/login(?:\/|$|\?)/i.test(currentUrl)) {
          clearTimeout(timer);
          finish(collectedAllPages);
          return;
        }
        visitedPageUrls.add(currentUrl.split('#')[0]);

        const pageIndex = visitedPageUrls.size;

        // Run in-page stabilization, R18/floor toggle activation, "show more" expansion, and full extraction
        const extractResult = (await win.webContents.executeJavaScript(`
          (async () => {
            const wait = (ms) => new Promise((r) => setTimeout(r, ms));
            const norm = (s) => String(s || '').replace(/[\\s\\u3000]+/g, ' ').trim();
            const absUrl = (u) => {
              const raw = String(u || '').trim();
              if (!raw || /^javascript:/i.test(raw) || raw === '#') return '';
              if (raw.startsWith('//')) return 'https:' + raw;
              if (raw.startsWith('/')) return 'https://www.dlsite.com' + raw;
              return /^https?:\\/\\//i.test(raw) ? raw : '';
            };
            const isNotHidden = (el) => {
              if (!el) return false;
              let cur = el;
              for (let d = 0; d < 6 && cur && cur !== document.body; d++) {
                const st = window.getComputedStyle(cur);
                if (st.display === 'none' || st.visibility === 'hidden') return false;
                cur = cur.parentElement;
              }
              return true;
            };
            const dedupeOutermost = (els) => {
              const arr = Array.from(new Set(els));
              return arr.filter((el) => !arr.some((other) => other !== el && other.contains(el)));
            };

            const detailTriggerRe = /^(?:详细内容|詳細内容|詳細|詳細を見る|詳しく見る|Details?)(?:\\s*[▾▼⌄▴▲⌃vV^])?$/i;

            const findCouponCards = () => {
              const candidateSets = [];
              const cardSelectors = [
                '.coupon_list > li',
                '[class*="coupon_list"] > li',
                '[class*="couponList"] > li',
                '[class*="coupon_item"]',
                '[class*="coupon_card"]',
                '[class*="couponList__item"]',
                '.coupon_list_item',
                'tr.coupon',
                '[data-coupon-id]'
              ];

              const looksLikeCouponCard = (el) => {
                if (el.closest('header, nav, footer')) return false;
                if (!isNotHidden(el)) return false;
                const t = norm(el.textContent);
                if (t.length < 8) return false;
                return (
                  /20\\d{2}[\\/\\-年]\\d{1,2}[\\/\\-月]\\d{1,2}/.test(t) ||
                  /OFF|割引|折扣|引き|优惠券|優惠券|クーポン|coupon|详细内容|詳細内容|Details/i.test(t)
                );
              };

              for (const sel of cardSelectors) {
                const raw = Array.from(document.querySelectorAll(sel)).filter(looksLikeCouponCard);
                const outer = dedupeOutermost(raw);
                if (outer.length > 0) candidateSets.push(outer);
              }

              // Anchor strategy: find every "详细内容 / 詳細内容 / Details" toggle and climb to its card container
              const triggers = Array.from(document.querySelectorAll('a, button, summary, span, div, p')).filter((el) => {
                if (el.children.length > 2) return false;
                if (!isNotHidden(el)) return false;
                const t = norm(el.textContent);
                return t.length >= 2 && t.length <= 16 && detailTriggerRe.test(t);
              });
              if (triggers.length > 0) {
                const cards = [];
                for (const trig of triggers) {
                  let cur = trig.parentElement;
                  let picked = null;
                  for (let depth = 0; depth < 8 && cur && cur !== document.body; depth++) {
                    const trigCount = triggers.filter((x) => cur.contains(x)).length;
                    if (trigCount > 1) break;
                    const txt = norm(cur.textContent);
                    const hasCouponSignals =
                      Boolean(cur.querySelector('img')) ||
                      /OFF|割引|折扣|优惠券|優惠券|クーポン|20\\d{2}[\\/\\-年]/i.test(txt);
                    if (hasCouponSignals && isNotHidden(cur)) {
                      picked = cur;
                      if (cur.tagName === 'LI' || cur.tagName === 'ARTICLE' || cur.tagName === 'TR') break;
                    }
                    cur = cur.parentElement;
                  }
                  if (picked) cards.push(picked);
                }
                const outerAnchor = dedupeOutermost(cards);
                if (outerAnchor.length > 0) candidateSets.push(outerAnchor);
              }

              if (candidateSets.length === 0) return [];
              // Pick the strategy that finds the largest valid non-nested set of coupon cards
              candidateSets.sort((a, b) => b.length - a.length);
              return candidateSets[0];
            };

            const isGreenishBg = (el) => {
              let cur = el;
              for (let d = 0; d < 3 && cur && cur !== document.body; d++) {
                const bg = window.getComputedStyle(cur).backgroundColor || '';
                const m = bg.match(/rgba?\\(\\s*(\\d+)\\s*,\\s*(\\d+)\\s*,\\s*(\\d+)/i);
                if (m) {
                  const r = Number(m[1]), g = Number(m[2]), b = Number(m[3]);
                  if (g > 110 && g > r + 20 && g > b + 20) return true;
                }
                cur = cur.parentElement;
              }
              return false;
            };

            const ensureR18AndAllFloorsEnabled = async () => {
              let toggled = false;
              const isR18Text = (s) => /R18|成人/i.test(s || '');

              // 1) Standard <input type="checkbox"> controls (R18 + 6 floor categories)
              const checkboxes = Array.from(document.querySelectorAll('input[type="checkbox"]'));
              for (const cb of checkboxes) {
                const label = cb.closest('label') || (cb.id ? document.querySelector('label[for="' + cb.id + '"]') : null) || cb.parentElement;
                const txt = norm(label?.textContent || cb.name || cb.value || '');
                const shouldCheck =
                  isR18Text(txt) ||
                  /同人|漫画|漫畫|マンガ|コミック|游戏|遊戲|ゲーム|手机|手機|スマホ|AI|女性|乙女|BL|doujin|comic|game|app|female/i.test(txt);
                if (shouldCheck && !cb.checked) {
                  cb.click();
                  toggled = true;
                }
              }

              // 2) Custom button/label/link R18 toggle (if DLsite renders "显示R18优惠券" without an <input>)
              const hasR18Checkbox = checkboxes.some((cb) => {
                const label = cb.closest('label') || (cb.id ? document.querySelector('label[for="' + cb.id + '"]') : null) || cb.parentElement;
                return isR18Text(norm(label?.textContent || cb.name || cb.value || ''));
              });
              if (!hasR18Checkbox) {
                const r18Btn = Array.from(document.querySelectorAll('button, a, label, [role="switch"], [role="checkbox"], div, span')).find((el) => {
                  if (el.children.length > 3 || !isNotHidden(el)) return false;
                  const txt = norm(el.textContent);
                  return txt.length >= 4 && txt.length <= 24 && /(?:显示R18|顯示R18|R18クーポン|Show R18|成人.*优惠券)/i.test(txt);
                });
                if (r18Btn) {
                  const cls = String(r18Btn.className || '').toLowerCase();
                  const ariaChecked = r18Btn.getAttribute('aria-checked') || r18Btn.getAttribute('aria-pressed');
                  const alreadyOn =
                    ariaChecked === 'true' ||
                    isGreenishBg(r18Btn) ||
                    /(?:^|\\s|_|-)(?:active|checked|selected|on)(?:$|\\s|_|-)/i.test(cls);
                  if (!alreadyOn) {
                    const beforeCount = findCouponCards().length;
                    r18Btn.click();
                    toggled = true;
                    await wait(300);
                    const afterCount = findCouponCards().length;
                    // Safety rollback if clicking accidentally turned R18 OFF (fewer cards)
                    if (beforeCount > 0 && afterCount < beforeCount) {
                      r18Btn.click();
                      await wait(220);
                    }
                  }
                }
              }
              return toggled;
            };

            // Wait for SPA / coupon list & filters to mount and stabilize
            let stableRounds = 0;
            let lastCount = -1;
            let everEnabledToggles = false;
            const explicitlyEmptyRe = /没有持有的优惠券|没有可用的优惠券|お持ちのクーポンはありません|利用可能なクーポンはありません|You have no coupons|No coupons available/i;

            for (let round = 0; round < 24; round++) {
              const didToggle = await ensureR18AndAllFloorsEnabled();
              if (didToggle) {
                everEnabledToggles = true;
                stableRounds = 0;
                lastCount = -1;
                await wait(220);
                continue;
              }

              const curCount = findCouponCards().length;
              if (curCount > 0) {
                const loadMoreBtn = Array.from(document.querySelectorAll('button, a')).find((el) => {
                  if (!isNotHidden(el)) return false;
                  const txt = norm(el.textContent);
                  return txt.length >= 2 && txt.length <= 20 && /^(?:查看更多|显示更多|加载更多|もっと見る|さらに表示|Show more|Load more)$/i.test(txt);
                });
                if (loadMoreBtn) {
                  try {
                    loadMoreBtn.click();
                    stableRounds = 0;
                    lastCount = -1;
                    await wait(220);
                    continue;
                  } catch {}
                }
              }

              if (curCount > 0 && curCount === lastCount) {
                stableRounds += 1;
                if (stableRounds >= (everEnabledToggles ? 2 : 1)) break;
              } else {
                stableRounds = 0;
                lastCount = curCount;
              }

              if (curCount === 0 && round >= 6 && explicitlyEmptyRe.test(norm(document.body?.innerText || ''))) {
                break;
              }
              await wait(90);
            }

            let items = findCouponCards();
            const bodyText = norm(document.body?.innerText || '');
            const explicitlyEmpty = explicitlyEmptyRe.test(bodyText);
            if (items.length === 0) {
              return { out: [], explicitlyEmpty, nextPageUrl: '' };
            }

            // Expand every collapsed "详细内容 / 詳細内容 / Details" section
            const detailHeadingRe = /(?:优惠券内容|優惠券內容|クーポン内容|使用条件|使用條件|利用条件|Coupon Details|Conditions)/i;
            let expandedAny = false;
            for (const el of items) {
              const alreadyHasVisibleDetail = Array.from(el.querySelectorAll('dt, th, div, span, p')).some((n) => {
                const t = norm(n.textContent);
                return t.length <= 20 && detailHeadingRe.test(t) && isNotHidden(n);
              });
              if (alreadyHasVisibleDetail) continue;
              const triggers = Array.from(el.querySelectorAll('button, a, summary, [role="button"], [class*="detail"], [class*="accordion"], [class*="toggle"], span, div')).filter((n) => {
                if (n.children.length > 3) return false;
                const t = norm(n.textContent);
                return t.length >= 2 && t.length <= 16 && detailTriggerRe.test(t) && isNotHidden(n);
              });
              if (triggers.length > 0) {
                try {
                  triggers[0].click();
                  expandedAny = true;
                } catch {}
              }
            }
            if (expandedAny) {
              await wait(60);
              items = findCouponCards();
            }

            const extractRichBlocks = (container) => {
              const blocks = [];
              let buf = '';
              let bufBold = false;
              let prevWasBreak = false;

              const flushBuf = () => {
                const clean = buf.replace(/[\\t\\u3000 ]+/g, ' ').trim();
                buf = '';
                if (!clean) return;
                if (blocks.length === 0) {
                  const stripped = clean.replace(/^[：:]\\s*/, '').trim();
                  if (!stripped) return;
                  blocks.push({ kind: bufBold ? 'bold' : 'text', text: stripped });
                } else {
                  blocks.push({ kind: bufBold ? 'bold' : 'text', text: clean });
                }
                prevWasBreak = false;
              };

              const pushSpacer = () => {
                if (blocks.length > 0 && blocks[blocks.length - 1].kind !== 'spacer') {
                  blocks.push({ kind: 'spacer' });
                }
              };

              const BLOCK_TAGS = new Set(['DIV', 'P', 'LI', 'UL', 'OL', 'SECTION', 'ARTICLE', 'TR', 'H1', 'H2', 'H3', 'H4', 'H5', 'H6']);

              const walk = (node, inBold) => {
                if (!node) return;
                if (node.nodeType === 3) {
                  const raw = String(node.nodeValue || '');
                  const lines = raw.split(/\\r?\\n/);
                  for (let i = 0; i < lines.length; i++) {
                    const part = lines[i];
                    const hasChars = part.trim().length > 0;
                    if (hasChars) {
                      if (buf && bufBold !== inBold) flushBuf();
                      bufBold = inBold;
                      buf += (buf ? ' ' : '') + part.trim();
                      prevWasBreak = false;
                    }
                    if (i < lines.length - 1) {
                      if (buf.trim()) {
                        flushBuf();
                        prevWasBreak = true;
                      } else if (prevWasBreak) {
                        pushSpacer();
                        prevWasBreak = false;
                      }
                    }
                  }
                  return;
                }
                if (node.nodeType !== 1) return;
                const tag = node.tagName;
                if (tag === 'SCRIPT' || tag === 'STYLE' || tag === 'NOSCRIPT') return;
                const st = window.getComputedStyle(node);
                if (st.display === 'none' || st.visibility === 'hidden') return;

                if (tag === 'BR') {
                  if (buf.trim()) {
                    flushBuf();
                    prevWasBreak = true;
                  } else if (prevWasBreak) {
                    pushSpacer();
                    prevWasBreak = false;
                  } else {
                    prevWasBreak = true;
                  }
                  return;
                }

                if (tag === 'A') {
                  const href = absUrl(node.href || node.getAttribute('href') || '');
                  const linkText = norm(node.textContent);
                  if (href && linkText) {
                    flushBuf();
                    blocks.push({ kind: 'link', text: linkText, url: href });
                    prevWasBreak = false;
                    return;
                  }
                }

                const fw = Number(st.fontWeight) || 400;
                const nextBold = inBold || tag === 'STRONG' || tag === 'B' || fw >= 600;
                const isBlock = BLOCK_TAGS.has(tag) || st.display === 'block' || st.display === 'list-item';

                if (isBlock && buf.trim()) {
                  flushBuf();
                }

                const beforeCount = blocks.length;
                for (const child of Array.from(node.childNodes)) {
                  walk(child, nextBold);
                }
                if (isBlock) {
                  if (buf.trim()) flushBuf();
                  const marginBottom = parseFloat(st.marginBottom || '0') || 0;
                  if (blocks.length > beforeCount && marginBottom >= 10) {
                    pushSpacer();
                  }
                }
              };

              walk(container, false);
              flushBuf();

              while (blocks.length > 0 && blocks[blocks.length - 1].kind === 'spacer') {
                blocks.pop();
              }
              if (blocks.length > 0 && (blocks[0].kind === 'text' || blocks[0].kind === 'bold')) {
                blocks[0].text = String(blocks[0].text || '').replace(/^[：:]\\s*/, '').trim();
                if (!blocks[0].text) blocks.shift();
              }
              return blocks;
            };

            const extractDetailSections = (cardEl) => {
              const sections = [];
              const sectionLabelRe = /^(?:优惠券内容|優惠券內容|クーポン内容|使用条件|使用條件|利用条件|对象作品|對象作品|対象作品|注意事项|注意事項|适用范围|適用範圍|対象フロア|Coupon Details|Conditions|Notes?)[：:]?$/i;

              const dts = Array.from(cardEl.querySelectorAll('dt'));
              for (const dt of dts) {
                const label = norm(dt.textContent).replace(/[：:]\\s*$/, '');
                if (!label || label.length > 24 || !sectionLabelRe.test(label)) continue;
                let dd = dt.nextElementSibling;
                while (dd && dd.tagName !== 'DD') dd = dd.nextElementSibling;
                if (!dd) continue;
                const blocks = extractRichBlocks(dd);
                if (blocks.length > 0) {
                  sections.push({ label, blocks, container: dd });
                }
              }
              if (sections.length > 0) return sections;

              const rows = Array.from(cardEl.querySelectorAll('tr'));
              for (const tr of rows) {
                const cells = Array.from(tr.children).filter((c) => c.tagName === 'TH' || c.tagName === 'TD');
                if (cells.length < 2) continue;
                const label = norm(cells[0].textContent).replace(/[：:]\\s*$/, '');
                if (!label || label.length > 24 || !sectionLabelRe.test(label)) continue;
                const blocks = extractRichBlocks(cells[1]);
                if (blocks.length > 0) {
                  sections.push({ label, blocks, container: cells[1] });
                }
              }
              if (sections.length > 0) return sections;

              const labelNodes = Array.from(cardEl.querySelectorAll('div, span, p, th, dt, h4, h5, label')).filter((n) => {
                if (n.children.length > 1) return false;
                const t = norm(n.textContent);
                return t.length >= 2 && t.length <= 20 && sectionLabelRe.test(t);
              });
              for (const ln of labelNodes) {
                const label = norm(ln.textContent).replace(/[：:]\\s*$/, '');
                let sibling = ln.nextElementSibling;
                if (!sibling && ln.parentElement && ln.parentElement.children.length === 1) {
                  sibling = ln.parentElement.nextElementSibling;
                }
                if (!sibling) continue;
                const blocks = extractRichBlocks(sibling);
                if (blocks.length > 0) {
                  sections.push({ label, blocks, container: sibling });
                }
              }
              return sections;
            };

            const extractFeaturedWorks = (cardEl, detailContainers) => {
              const results = [];
              const seenUrls = new Set();
              const featuredImgNodes = new Set();
              const cardRect = cardEl.getBoundingClientRect();

              const pushWorkLink = (a, img) => {
                const href = absUrl(a.href || a.getAttribute('href') || '');
                const coverUrl = absUrl(
                  img.currentSrc ||
                    img.getAttribute('src') ||
                    img.getAttribute('data-src') ||
                    img.getAttribute('data-original') ||
                    img.src ||
                    ''
                );
                if (!href || !coverUrl || /spacer|blank|1x1|loading|arrow|icon_close/i.test(coverUrl)) return;
                if (seenUrls.has(coverUrl)) return;
                seenUrls.add(coverUrl);
                featuredImgNodes.add(img);
                const workIdMatch = href.match(/product_id\\/([RVB]J\\d{6,9})/i) || coverUrl.match(/([RVB]J\\d{6,9})/i);
                const title = norm(img.getAttribute('alt') || a.getAttribute('title') || a.textContent || '');
                results.push({
                  workId: workIdMatch ? workIdMatch[1].toUpperCase() : undefined,
                  coverUrl,
                  url: href,
                  title: title && title.length <= 120 ? title : undefined
                });
              };

              const anchors = Array.from(cardEl.querySelectorAll('a[href]')).filter(
                (a) => !detailContainers.some((dc) => dc.contains(a))
              );
              for (const a of anchors) {
                const href = absUrl(a.href || a.getAttribute('href') || '');
                if (!href) continue;
                const img = a.querySelector('img');
                if (!img) continue;
                const imgRect = img.getBoundingClientRect();
                const isWorkLink = /\\/work\\/=|product_id\\/[RVB]J\\d{6,9}|dlsite\\.com\\/[^/]+\\/work/i.test(href);
                const isPickupArea = Boolean(
                  a.closest('[class*="pickup"], [class*="recommend"], [class*="featured"], [class*="work_list"], [class*="thumb_list"], [class*="target_work"]')
                );
                const isOnRightHalf = cardRect.width > 240 && imgRect.width >= 40 && imgRect.left - cardRect.left > cardRect.width * 0.35;
                if (isWorkLink || isPickupArea || isOnRightHalf) {
                  pushWorkLink(a, img);
                }
              }

              if (results.length === 0) {
                const pickupImgs = Array.from(cardEl.querySelectorAll('img')).filter((img) => {
                  if (detailContainers.some((dc) => dc.contains(img))) return false;
                  const rect = img.getBoundingClientRect();
                  return cardRect.width > 240 && rect.width >= 48 && rect.left - cardRect.left > cardRect.width * 0.4;
                });
                for (const img of pickupImgs) {
                  const a = img.closest('a[href]');
                  if (a) pushWorkLink(a, img);
                }
              }

              return {
                featuredWorks: results.slice(0, 4),
                featuredImgNodes
              };
            };

            const pickBestBadgeImage = (cardEl, detailContainers, featuredImgNodes) => {
              const cardRect = cardEl.getBoundingClientRect();
              const imgs = Array.from(cardEl.querySelectorAll('img')).filter((img) => {
                if (detailContainers.some((dc) => dc.contains(img))) return false;
                if (featuredImgNodes && featuredImgNodes.has(img)) return false;
                const parentA = img.closest('a[href]');
                if (parentA && /\\/work\\/=|product_id\\/[RVB]J\\d{6,9}/i.test(parentA.href || parentA.getAttribute('href') || '')) {
                  return false;
                }
                const src = absUrl(img.currentSrc || img.getAttribute('src') || img.getAttribute('data-src') || img.getAttribute('data-original') || img.src || '');
                if (!src || /spacer|blank|1x1|loading|arrow|chevron|icon_close/i.test(src)) return false;
                const rect = img.getBoundingClientRect();
                if (rect.width > 0 && rect.width < 32 && rect.height > 0 && rect.height < 32) return false;
                return true;
              });
              if (imgs.length > 0) {
                imgs.sort((a, b) => {
                  const ra = a.getBoundingClientRect();
                  const rb = b.getBoundingClientRect();
                  const leftA = ra.width > 0 ? ra.left - cardRect.left : 9999;
                  const leftB = rb.width > 0 ? rb.left - cardRect.left : 9999;
                  if (Math.abs(leftA - leftB) > 24) return leftA - leftB;
                  const areaA = Math.max(ra.width * ra.height, (a.naturalWidth || 0) * (a.naturalHeight || 0));
                  const areaB = Math.max(rb.width * rb.height, (b.naturalWidth || 0) * (b.naturalHeight || 0));
                  return areaB - areaA;
                });
                const best = imgs[0];
                return absUrl(best.currentSrc || best.getAttribute('src') || best.getAttribute('data-src') || best.getAttribute('data-original') || best.src || '');
              }
              const nodes = Array.from(cardEl.querySelectorAll('div, span, figure')).filter((n) => !detailContainers.some((dc) => dc.contains(n)));
              for (const n of nodes) {
                const rect = n.getBoundingClientRect();
                if (rect.width < 48 || rect.height < 48) continue;
                if (cardRect.width > 240 && rect.left - cardRect.left > cardRect.width * 0.4) continue;
                const bg = window.getComputedStyle(n).backgroundImage || '';
                const m = bg.match(/url\\(["']?([^"')]+)["']?\\)/i);
                if (m && m[1]) {
                  const u = absUrl(m[1]);
                  if (u && !/spacer|blank|1x1|arrow/i.test(u)) return u;
                }
              }
              return '';
            };

            const getCardSignature = (cardEl, fallbackIdx) => {
              const cid = cardEl.getAttribute('data-coupon-id') || cardEl.getAttribute('data-id') || '';
              if (cid) return 'id:' + cid;
              return 'idx:' + fallbackIdx + ':' + norm(cardEl.textContent).slice(0, 100);
            };

            const out = [];
            for (let idx = 0; idx < items.length; idx++) {
              const el = items[idx];
              const rawText = (el.innerText || el.textContent || '').trim();
              const text = norm(rawText);
              if (!text || text.length < 4) continue;

              const sectionObjs = extractDetailSections(el);
              const detailContainers = sectionObjs.map((s) => s.container).filter(Boolean);
              const detailSections = sectionObjs.map((s) => ({ label: s.label, blocks: s.blocks }));

              const inDetail = (node) => detailContainers.some((dc) => dc === node || dc.contains(node));

              const { featuredWorks, featuredImgNodes } = extractFeaturedWorks(el, detailContainers);
              const imageUrl = pickBestBadgeImage(el, detailContainers, featuredImgNodes);

              const headerShortTexts = Array.from(el.querySelectorAll('span, li, div, p, em, i, strong')).filter((n) => {
                if (inDetail(n) || n.children.length > 0) return false;
                const t = norm(n.textContent);
                return t.length >= 2 && t.length <= 24;
              }).map((n) => norm(n.textContent));

              const isNew = headerShortTexts.some((t) => /^NEW$/i.test(t));
              const isExpiringSoon = headerShortTexts.some((t) =>
                /^(?:有效期即将结束|有效期即將結束|もうすぐ終了|期限間近|間もなく終了|Expiring\\s+soon)$/i.test(t)
              );
              const discountBadge = headerShortTexts.find((t) =>
                /^\\d{1,2}%\\s*OFF$/i.test(t) || /^[0-9,]+\\s*(?:円|日元|JPY|pt)\\s*(?:OFF|割引|减)$/i.test(t)
              ) || '';
              const usageBadge = headerShortTexts.find((t) =>
                /^(?:不限使用次数|不限使用次數|回数制限なし|回数無制限|無制限|Unlimited(?:\\s+uses?)?|仅限使用?\\s*\\d+\\s*次|最多使用?\\s*\\d+\\s*次|剩余\\s*\\d+\\s*次|残り\\s*\\d+\\s*回|\\d+\\s*回限り|\\d+\\s*回まで)$/i.test(t)
              ) || '';

              let primaryAction = null;
              const headerLinks = Array.from(el.querySelectorAll('a[href]')).filter((a) => !inDetail(a) && !a.querySelector('img'));
              for (const a of headerLinks) {
                const href = absUrl(a.href || a.getAttribute('href') || '');
                const label = norm(a.textContent).replace(/[>›»]+$/, '').trim();
                if (!href || !label || /\\/mypage\\/coupon(?:\\/|$|\\?)/i.test(href)) continue;
                if (detailTriggerRe.test(label)) continue;
                if (/查看对象作品|查看對象作品|対象作品|适用作品|対象商品|View eligible|作品/i.test(label)) {
                  primaryAction = { label, url: href };
                  break;
                }
              }

              const headerLines = [];
              const titleCandidates = Array.from(el.querySelectorAll('[class*="coupon_name"], [class*="coupon_title"], [class*="item_title"], [class*="name"], [class*="title"], h2, h3, h4, p, div')).filter((n) => {
                if (inDetail(n)) return false;
                if (n.closest('a') && primaryAction && norm(n.textContent).includes(primaryAction.label)) return false;
                const t = norm(n.textContent);
                if (!t || t.length < 4 || t.length > 180) return false;
                if (/^(?:NEW|有效期即将结束|有效期即將結束|もうすぐ終了|对象作品精选[！!]?|対象作品ピックアップ[！!]?|\\d{1,2}%\\s*OFF|COUPON|不限使用次数|不限使用次數|回数制限なし|详细内容|詳細内容|詳細|查看对象作品|対象作品)$/i.test(t)) return false;
                if (/^20\\d{2}[\\/\\-年]\\d{1,2}[\\/\\-月]\\d{1,2}/.test(t)) return false;
                if (detailTriggerRe.test(t)) return false;
                return true;
              });

              let title = '';
              const namedTitle = titleCandidates.find((n) =>
                /coupon_name|coupon_title|item_title|title|name/i.test(String(n.className || '')) &&
                !n.querySelector('[class*="detail"], dl, table')
              );
              if (namedTitle) {
                title = norm(namedTitle.textContent);
              } else {
                const rawTopLines = rawText.split(/\\r?\\n/).map(norm).filter(Boolean);
                for (const l of rawTopLines) {
                  if (/^(?:优惠券内容|優惠券內容|クーポン内容|使用条件|使用條件|利用条件)/i.test(l)) break;
                  if (detailTriggerRe.test(l)) break;
                  headerLines.push(l);
                }
                title = headerLines.find((l) =>
                  l.length >= 6 &&
                  !/^(?:NEW|有效期即将结束|有效期即將結束|もうすぐ終了|对象作品精选|対象作品ピックアップ|\\d{1,2}%\\s*OFF|COUPON|不限使用次数|不限使用次數|回数制限なし|查看对象作品|対象作品)/i.test(l) &&
                  !/^20\\d{2}[\\/\\-年]\\d{1,2}[\\/\\-月]\\d{1,2}/.test(l)
                ) || text.slice(0, 80);
              }

              const expireLine = (
                rawText.split(/\\r?\\n/).map(norm).find((l) =>
                  /20\\d{2}[\\/\\-年]\\d{1,2}[\\/\\-月]\\d{1,2}/.test(l) &&
                  l.length <= 48
                ) || ''
              );

              const links = Array.from(el.querySelectorAll('a[href]')).map((a) => ({
                href: absUrl(a.href || a.getAttribute('href') || ''),
                text: norm(a.textContent).replace(/[>›»]+$/, '').trim()
              })).filter((l) => l.href);

              const dataAttrs = Object.entries(el.dataset || {})
                .map(([k, v]) => k + '=' + v)
                .join(' ');
              const metaHint = String(el.className || '') + ' ' + dataAttrs;
              const couponId = el.getAttribute('data-coupon-id') || el.getAttribute('data-id') || '';

              el.setAttribute('data-dlbox-card-idx', String(idx));
              const sig = getCardSignature(el, idx);
              out.push({
                domIdx: idx,
                sig,
                couponId,
                title,
                discountBadge,
                usageBadge,
                isNew,
                isExpiringSoon,
                expireLine,
                primaryAction,
                featuredWorks,
                detailSections,
                text: text.slice(0, 2000),
                lines: rawText.split(/\\r?\\n/).map(norm).filter(Boolean).slice(0, 40),
                links,
                imageUrl,
                metaHint,
                probedCategories: []
              });
            }

            // Probe official 6 floor checkboxes for exact category classification
            const floorCheckboxes = [];
            for (const cb of Array.from(document.querySelectorAll('input[type="checkbox"]'))) {
              const labelEl = cb.closest('label') || (cb.id ? document.querySelector('label[for="' + cb.id + '"]') : null) || cb.parentElement;
              const txt = norm(labelEl?.textContent || cb.name || cb.value || '');
              if (!txt || /R18|成人/i.test(txt)) continue;
              let cat = '';
              if (/手机游戏|手機遊戲|スマホ|mobile|app/i.test(txt)) cat = 'app';
              else if (/AI/i.test(txt)) cat = 'ai';
              else if (/女性向|女性向け|female|women/i.test(txt)) cat = 'female';
              else if (/同人|doujin/i.test(txt)) cat = 'doujin';
              else if (/漫画|漫畫|マンガ|コミック|comic/i.test(txt)) cat = 'comic';
              else if (/游戏|遊戲|ゲーム|game|PC/i.test(txt)) cat = 'game';
              if (cat && !floorCheckboxes.some((x) => x.cat === cat)) {
                floorCheckboxes.push({ cat, cb });
              }
            }

            if (floorCheckboxes.length >= 2 && out.length > 0) {
              try {
                for (const f of floorCheckboxes) {
                  if (f.cb.checked) f.cb.click();
                }
                await wait(15);

                const catMap = new Map();
                for (const f of floorCheckboxes) {
                  if (!f.cb.checked) f.cb.click();
                  await wait(15);
                  const visibleCards = findCouponCards();
                  for (const vc of visibleCards) {
                    const attrIdx = vc.getAttribute('data-dlbox-card-idx');
                    if (attrIdx !== null && attrIdx !== '') {
                      const k = Number(attrIdx);
                      if (!catMap.has(k)) catMap.set(k, new Set());
                      catMap.get(k).add(f.cat);
                      continue;
                    }
                    const vt = norm(vc.textContent);
                    for (const rec of out) {
                      if (vt.includes(rec.title)) {
                        if (!catMap.has(rec.domIdx)) catMap.set(rec.domIdx, new Set());
                        catMap.get(rec.domIdx).add(f.cat);
                      }
                    }
                  }
                  if (f.cb.checked) f.cb.click();
                }

                for (const f of floorCheckboxes) {
                  if (!f.cb.checked) f.cb.click();
                }

                const matchedCount = out.filter((r) => (catMap.get(r.domIdx)?.size || 0) > 0).length;
                if (matchedCount >= Math.ceil(out.length * 0.5)) {
                  for (const rec of out) {
                    const set = catMap.get(rec.domIdx);
                    if (set && set.size > 0) {
                      rec.probedCategories = Array.from(set);
                    }
                  }
                }
              } catch {
                for (const f of floorCheckboxes) {
                  try { if (!f.cb.checked) f.cb.click(); } catch {}
                }
              }
            }

            // Detect pagination next page link (e.g. /page/2, ?page=2, or Next / 下一页 / 次へ)
            let nextPageUrl = '';
            const curPageMatch = window.location.href.match(/(?:\\/page\\/|[?&]page=)(\\d+)/i);
            const curPageNum = curPageMatch ? Number(curPageMatch[1]) : 1;
            const pagerLinks = Array.from(document.querySelectorAll('a[rel="next"], [class*="page"] a[href], [class*="pager"] a[href], [class*="pagination"] a[href]'));
            for (const a of pagerLinks) {
              if (!isNotHidden(a)) continue;
              const href = absUrl(a.href || a.getAttribute('href') || '');
              if (!href || !/\\/mypage\\/coupon\\/list/i.test(href)) continue;
              const txt = norm(a.textContent);
              const pm = href.match(/(?:\\/page\\/|[?&]page=)(\\d+)/i);
              const targetPageNum = pm ? Number(pm[1]) : 0;
              if (
                a.getAttribute('rel') === 'next' ||
                /^(?:下一页|下一頁|次へ|次のページ|Next|>|›|»)$/i.test(txt) ||
                targetPageNum === curPageNum + 1
              ) {
                nextPageUrl = href.split('#')[0];
                break;
              }
            }

            return { out, explicitlyEmpty, nextPageUrl };
          })()
        `)) as {
          out: {
            domIdx?: number;
            sig?: string;
            couponId?: string;
            title: string;
            discountBadge?: string;
            usageBadge?: string;
            isNew?: boolean;
            isExpiringSoon?: boolean;
            expireLine?: string;
            primaryAction?: CouponDetailLink | null;
            featuredWorks?: CouponFeaturedWork[];
            detailSections?: CouponDetailSection[];
            text: string;
            lines: string[];
            links: { href: string; text: string }[];
            imageUrl?: string;
            metaHint?: string;
            probedCategories?: CouponFloorCategory[];
          }[];
          explicitlyEmpty: boolean;
          nextPageUrl?: string;
        };

        if (mySeq !== activeLoadSeq) return;
        const rawCoupons = extractResult?.out || [];
        if (Array.isArray(rawCoupons) && rawCoupons.length > 0) {
          for (let i = 0; i < rawCoupons.length; i++) {
            const r = rawCoupons[i];
            if (!r.title) continue;
            // Only deduplicate across pages when a real official couponId exists;
            // keep multiple identical-title coupons on the same page intact.
            if (r.couponId) {
              if (seenRealCouponIds.has(r.couponId)) continue;
              seenRealCouponIds.add(r.couponId);
            }

            const discountInfo = extractDiscountInfo(
              `${r.discountBadge || ''} ${r.title} ${r.text}`
            );
            const expiresAt = r.expireLine || extractExpiresText(r.text);
            const expiresAtMs = parseCouponExpireMs(expiresAt);
            const detailTextJoined = (r.detailSections || [])
              .flatMap((sec) => sec.blocks.map((b) => b.text || ''))
              .join(' ');
            const usageLimitText =
              (r.usageBadge ? normalizeCouponText(r.usageBadge) : undefined) ||
              extractUsageLimitText(`${r.title} ${detailTextJoined} ${r.text}`);
            const isNew = Boolean(r.isNew);

            const detailLinks = collectCleanDetailLinks(r.links || []);
            const targetUrl =
              r.primaryAction?.url || pickBestCouponTargetUrl(r.links || []);
            const allUrls = detailLinks.map((l) => l.url);
            const cond = parseCouponConditions(
              r.title,
              detailTextJoined || r.text,
              allUrls
            );

            const detailLines =
              r.detailSections && r.detailSections.length > 0
                ? r.detailSections.flatMap((sec) =>
                    sec.blocks
                      .filter((b) => b.kind !== 'spacer' && b.text)
                      .map((b) => b.text!)
                  )
                : cleanDetailLines(
                    r.lines || [],
                    r.title,
                    expiresAt,
                    discountInfo.discountText,
                    usageLimitText
                  );

            const categories =
              r.probedCategories && r.probedCategories.length > 0
                ? ALL_COUPON_CATEGORIES.filter((c) => r.probedCategories!.includes(c))
                : inferCouponCategories(
                    r.title,
                    detailTextJoined || r.text,
                    allUrls,
                    r.metaHint || '',
                    cond.siteScopes || []
                  );

            let badgeImageUrl = r.imageUrl || undefined;
            if (badgeImageUrl && /spacer|blank|1x1|loading/i.test(badgeImageUrl)) {
              badgeImageUrl = undefined;
            }

            collectedAllPages.push({
              id: r.couponId || `dom-coupon-p${pageIndex}-${i}-${r.title.slice(0, 12)}`,
              title: r.title,
              discountText: r.discountBadge || discountInfo.discountText,
              discountKind: discountInfo.discountKind,
              discountValue: discountInfo.discountValue,
              isNew,
              isExpiringSoon: Boolean(r.isExpiringSoon),
              usageLimitText,
              expiresAt,
              expiresAtMs,
              isAdult: Boolean(cond.r18Only || /maniax|adult|r18/i.test(r.metaHint || '')),
              categories,
              badgeImageUrl,
              primaryAction: r.primaryAction || undefined,
              featuredWorks:
                r.featuredWorks && r.featuredWorks.length > 0 ? r.featuredWorks : undefined,
              conditionText: (detailTextJoined || r.text).slice(0, 260),
              detailSections:
                r.detailSections && r.detailSections.length > 0 ? r.detailSections : undefined,
              detailLines,
              detailLinks,
              targetUrl,
              ...cond
            });
          }

          // Follow pagination if another page exists
          const nextUrl = extractResult?.nextPageUrl || '';
          if (nextUrl && !visitedPageUrls.has(nextUrl) && visitedPageUrls.size < 10) {
            void win.loadURL(nextUrl);
            return;
          }

          clearTimeout(timer);
          finish(collectedAllPages);
          return;
        }

        if (collectedAllPages.length === 0 && !triedManiaxFallback && /\/home\//i.test(currentUrl)) {
          triedManiaxFallback = true;
          void win.loadURL('https://www.dlsite.com/maniax/mypage/coupon/list');
          return;
        }
        clearTimeout(timer);
        finish(collectedAllPages);
      } catch {
        // If clicking the R18 toggle or pager triggered a navigation reload, let the next did-finish-load finish it
        if (!win.isDestroyed() && (isNavigating || win.webContents.isLoading())) {
          return;
        }
        clearTimeout(timer);
        finish(collectedAllPages);
      }
    });

    win.webContents.on('did-fail-load', () => {
      if (collectedAllPages.length === 0 && !triedManiaxFallback) {
        triedManiaxFallback = true;
        void win.loadURL('https://www.dlsite.com/maniax/mypage/coupon/list');
        return;
      }
      clearTimeout(timer);
      finish(collectedAllPages);
    });

    void win.loadURL('https://www.dlsite.com/home/mypage/coupon/list');
  });
}

function mergeCouponLists(lists: OwnedCoupon[][]): OwnedCoupon[] {
  const byKey = new Map<string, OwnedCoupon>();
  const order: string[] = [];

  for (const list of lists) {
    for (const c of list) {
      const key = `${normalizeCouponText(c.title).toLowerCase()}|${(c.discountText || '').toLowerCase()}|${c.expiresAtMs || c.expiresAt || ''}`;
      const existing = byKey.get(key);
      if (!existing) {
        byKey.set(key, { ...c });
        order.push(key);
      } else {
        const mergedCats = new Set<CouponFloorCategory>([
          ...(existing.categories || []),
          ...(c.categories || [])
        ]);
        const mergedScopes = new Set<string>([
          ...(existing.siteScopes || []),
          ...(c.siteScopes || [])
        ]);
        const mergedLinksMap = new Map<string, CouponDetailLink>();
        for (const l of [...(existing.detailLinks || []), ...(c.detailLinks || [])]) {
          if (!mergedLinksMap.has(l.url)) mergedLinksMap.set(l.url, l);
        }
        const bestDetailLines =
          (c.detailLines?.length || 0) > (existing.detailLines?.length || 0)
            ? c.detailLines
            : existing.detailLines;
        const bestDetailSections =
          (c.detailSections?.length || 0) > (existing.detailSections?.length || 0)
            ? c.detailSections
            : existing.detailSections;

        byKey.set(key, {
          ...existing,
          id: existing.id.startsWith('coupon-') && !c.id.startsWith('coupon-') ? c.id : existing.id,
          isNew: existing.isNew || c.isNew,
          isExpiringSoon: existing.isExpiringSoon || c.isExpiringSoon,
          usageLimitText: existing.usageLimitText || c.usageLimitText,
          expiresAt:
            (c.expiresAt?.length || 0) > (existing.expiresAt?.length || 0)
              ? c.expiresAt
              : existing.expiresAt,
          expiresAtMs: existing.expiresAtMs || c.expiresAtMs,
          isAdult: existing.isAdult || c.isAdult,
          badgeImageUrl: existing.badgeImageUrl || c.badgeImageUrl,
          primaryAction: existing.primaryAction || c.primaryAction,
          featuredWorks:
            (c.featuredWorks?.length || 0) > (existing.featuredWorks?.length || 0)
              ? c.featuredWorks
              : existing.featuredWorks,
          targetUrl: existing.targetUrl || c.targetUrl,
          conditionText:
            (c.conditionText?.length || 0) > (existing.conditionText?.length || 0)
              ? c.conditionText
              : existing.conditionText,
          detailSections: bestDetailSections,
          detailLines: bestDetailLines,
          detailLinks: [...mergedLinksMap.values()],
          categories: mergedCats.size > 0 ? ALL_COUPON_CATEGORIES.filter((x) => mergedCats.has(x)) : existing.categories,
          siteScopes: mergedScopes.size > 0 ? [...mergedScopes] : existing.siteScopes
        });
      }
    }
  }

  return order.map((k) => byKey.get(k)!);
}

async function enrichCouponsWithTargetWorkIds(coupons: OwnedCoupon[]): Promise<OwnedCoupon[]> {
  const cloned = coupons.map((c) => ({ ...c }));
  const targetsToFetch = cloned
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
  for (const c of cloned) {
    const combined = `${c.title} ${c.conditionText || ''}`;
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

  return cloned;
}

async function fetchBaseOwnedCoupons(forceRefresh = false): Promise<OwnedCoupon[]> {
  const now = Date.now();
  if (!forceRefresh && baseCouponsCache && now - baseCouponsCache.fetchedAt < COUPON_CACHE_TTL_MS) {
    return baseCouponsCache.items;
  }
  if (!forceRefresh && inFlightBaseCoupons) {
    return inFlightBaseCoupons;
  }

  const run = (async (): Promise<OwnedCoupon[]> => {
    const status = await getLoginStatus();
    if (!status.loggedIn) return [];
    await ensureAdultCookie();

    // Primary channel: rendered DOM via hidden window (preserves official badge images,
    // exact "不限使用次数" badges, expanded "优惠券内容 / 使用条件" rich text & 6-floor mapping)
    let merged = await fetchCouponsViaHiddenWindow().catch(() => [] as OwnedCoupon[]);

    // Fallback channels if hidden window yielded empty
    if (merged.length === 0) {
      const [maniaxAjax, homeAjax] = await Promise.all([
        fetchCouponsAjaxForSite('maniax'),
        fetchCouponsAjaxForSite('home')
      ]);
      merged = mergeCouponLists([maniaxAjax, homeAjax]);
    }

    if (merged.length === 0) {
      const [maniaxHtml, homeHtml] = await Promise.all([
        fetchAuthedHtml('https://www.dlsite.com/maniax/mypage/coupon/list').catch(() => ''),
        fetchAuthedHtml('https://www.dlsite.com/home/mypage/coupon/list').catch(() => '')
      ]);
      const maniaxParsed = maniaxHtml ? parseCouponsFromHtml(maniaxHtml, 'maniax') : [];
      const homeParsed = homeHtml ? parseCouponsFromHtml(homeHtml, 'home') : [];
      merged = mergeCouponLists([maniaxParsed, homeParsed]);
    }

    baseCouponsCache = { fetchedAt: Date.now(), items: merged };
    if (merged.length > 0) {
      writeCouponsDiskCache(merged);
    }
    return merged;
  })();

  inFlightBaseCoupons = run;
  try {
    return await run;
  } finally {
    if (inFlightBaseCoupons === run) {
      inFlightBaseCoupons = null;
    }
  }
}

export async function fetchOwnedCoupons(options?: {
  forceRefresh?: boolean;
  enrichTargets?: boolean;
  onBackgroundUpdate?: (items: OwnedCoupon[]) => void;
}): Promise<OwnedCoupon[]> {
  const forceRefresh = Boolean(options?.forceRefresh);
  const enrichTargets = options?.enrichTargets ?? true;

  if (forceRefresh) {
    enrichedCouponsCache = null;
  }

  const now = Date.now();
  if (
    enrichTargets &&
    !forceRefresh &&
    enrichedCouponsCache &&
    now - enrichedCouponsCache.fetchedAt < COUPON_CACHE_TTL_MS
  ) {
    return enrichedCouponsCache.items;
  }

  // Instant SWR return from disk cache when opening the Coupons view (non-forced)
  if (!forceRefresh && !enrichTargets) {
    if (baseCouponsCache && now - baseCouponsCache.fetchedAt < COUPON_CACHE_TTL_MS) {
      return baseCouponsCache.items;
    }
    const disk = readCouponsDiskCache();
    if (disk && disk.items.length > 0 && now - disk.fetchedAt < COUPON_DISK_SWR_TTL_MS) {
      baseCouponsCache = { fetchedAt: now, items: disk.items };
      const bgPromise = inFlightBaseCoupons || fetchBaseOwnedCoupons(true);
      void bgPromise
        .then((fresh) => {
          if (fresh.length > 0) {
            options?.onBackgroundUpdate?.(fresh);
          }
        })
        .catch(() => {});
      return disk.items;
    }
  }

  const base = await fetchBaseOwnedCoupons(forceRefresh);
  if (!enrichTargets || base.length === 0) {
    return base;
  }

  if (!forceRefresh && inFlightEnrichCoupons) {
    return inFlightEnrichCoupons;
  }
  const enrichRun = (async (): Promise<OwnedCoupon[]> => {
    const enriched = await enrichCouponsWithTargetWorkIds(base);
    enrichedCouponsCache = { fetchedAt: Date.now(), items: enriched };
    if (enriched.length > 0) {
      writeCouponsDiskCache(enriched);
    }
    return enriched;
  })();
  inFlightEnrichCoupons = enrichRun;
  try {
    return await enrichRun;
  } finally {
    if (inFlightEnrichCoupons === enrichRun) {
      inFlightEnrichCoupons = null;
    }
  }
}

function getFastCouponsForCollection(onEnriched?: (items: OwnedCoupon[]) => void): OwnedCoupon[] {
  const now = Date.now();
  if (enrichedCouponsCache && now - enrichedCouponsCache.fetchedAt < COUPON_CACHE_TTL_MS) {
    return enrichedCouponsCache.items;
  }
  let immediate: OwnedCoupon[] = [];
  if (baseCouponsCache && now - baseCouponsCache.fetchedAt < COUPON_CACHE_TTL_MS) {
    immediate = baseCouponsCache.items;
  } else {
    const disk = readCouponsDiskCache();
    if (disk && disk.items.length > 0 && now - disk.fetchedAt < COUPON_DISK_SWR_TTL_MS) {
      immediate = disk.items;
    }
  }
  // Warm/enrich coupons strictly in the background so Wishlist & Cart never block on hidden window + 10 HTML pages
  if (!inFlightEnrichCoupons) {
    void fetchOwnedCoupons({ forceRefresh: false, enrichTargets: true })
      .then((enriched) => {
        if (enriched.length > 0) {
          if (wishlistCache) {
            wishlistCache = {
              fetchedAt: wishlistCache.fetchedAt,
              data: { ...wishlistCache.data, coupons: enriched }
            };
          }
          if (cartCache) {
            cartCache = {
              fetchedAt: cartCache.fetchedAt,
              data: { ...cartCache.data, coupons: enriched }
            };
          }
          onEnriched?.(enriched);
        }
      })
      .catch(() => {});
  }
  return immediate;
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

function filterOutLocallyOwnedWishlist(data: WishlistData): WishlistData {
  const filtered = (data.items || []).filter((it) => {
    if (it.isOwned) return false;
    const local = getWork(it.workId);
    if (local?.isOwned || local?.status === 'installed') return false;
    return true;
  });
  const latestCoupons =
    enrichedCouponsCache?.items ||
    baseCouponsCache?.items ||
    data.coupons ||
    [];
  return {
    items: filtered,
    totalCount: filtered.length,
    coupons: latestCoupons.length > 0 ? latestCoupons : data.coupons || []
  };
}

async function fetchWishlistDataFresh(_limit = 0): Promise<WishlistData | null> {
  const startEpoch = wishlistMutationEpoch;
  await ensureAdultCookie();

  const [maniaxRes, homeFirstHtml] = await Promise.all([
    fetchAllWishlistEntriesForSite('maniax', 30),
    fetchAuthedHtml('https://www.dlsite.com/home/mypage/wishlist/=/per_page/100/page/1').catch(() => '')
  ]);

  if (startEpoch !== wishlistMutationEpoch) {
    return null;
  }

  // If both endpoints failed completely (offline / session expired), avoid clobbering disk cache
  if (maniaxRes.entries.length === 0 && maniaxRes.reportedTotal === 0 && !homeFirstHtml) {
    const status = await getLoginStatus().catch(() => ({ loggedIn: false }));
    if (!status.loggedIn) return null;
  }

  const coupons = getFastCouponsForCollection();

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

  if (startEpoch !== wishlistMutationEpoch) {
    return null;
  }

  const data: WishlistData = {
    items: finalItems,
    totalCount: finalItems.length,
    coupons
  };
  wishlistCache = { fetchedAt: Date.now(), data };
  writeAccountDiskCache(WISHLIST_CACHE_FILE, data);
  return data;
}

function runInFlightWishlistFetch(limit = 0, forceNew = false): Promise<WishlistData | null> {
  if (!forceNew && inFlightWishlist) {
    return inFlightWishlist;
  }
  const run = fetchWishlistDataFresh(limit);
  inFlightWishlist = run;
  void run.finally(() => {
    if (inFlightWishlist === run) {
      inFlightWishlist = null;
    }
  });
  return run;
}

export async function fetchWishlistData(
  options?:
    | number
    | {
        limit?: number;
        forceRefresh?: boolean;
        onBackgroundUpdate?: (data: WishlistData) => void;
      }
): Promise<WishlistData> {
  const limit = typeof options === 'number' ? options : options?.limit ?? 0;
  const forceRefresh = typeof options === 'object' ? Boolean(options?.forceRefresh) : false;
  const onBackgroundUpdate = typeof options === 'object' ? options?.onBackgroundUpdate : undefined;

  const now = Date.now();
  if (!forceRefresh) {
    if (wishlistCache && now - wishlistCache.fetchedAt < ACCOUNT_MEM_CACHE_TTL_MS) {
      return filterOutLocallyOwnedWishlist(wishlistCache.data);
    }
    const disk = readAccountDiskCache<WishlistData>(WISHLIST_CACHE_FILE);
    if (disk && disk.data && Array.isArray(disk.data.items) && now - disk.fetchedAt < ACCOUNT_DISK_SWR_TTL_MS) {
      const immediate = filterOutLocallyOwnedWishlist(disk.data);
      wishlistCache = { fetchedAt: now, data: immediate };
      void runInFlightWishlistFetch(limit, false)
        .then((fresh) => {
          if (fresh) {
            onBackgroundUpdate?.(fresh);
          }
        })
        .catch(() => {});
      return immediate;
    }
  }

  const fresh = await runInFlightWishlistFetch(limit, forceRefresh);
  if (fresh) {
    return fresh;
  }
  if (wishlistCache) {
    return filterOutLocallyOwnedWishlist(wishlistCache.data);
  }
  const fallbackDisk = readAccountDiskCache<WishlistData>(WISHLIST_CACHE_FILE);
  if (fallbackDisk?.data) {
    return filterOutLocallyOwnedWishlist(fallbackDisk.data);
  }
  return { items: [], totalCount: 0, coupons: getFastCouponsForCollection() };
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

async function fetchParsedCartEntries(): Promise<{
  entries: ParsedCartEntry[];
  fetchedAny: boolean;
}> {
  await ensureAdultCookie();
  const urls = ['https://www.dlsite.com/maniax/cart', 'https://www.dlsite.com/home/cart'];
  const htmls = await Promise.all(urls.map((url) => fetchAuthedHtml(url).catch(() => '')));
  const byId = new Map<string, ParsedCartEntry>();
  let fetchedAny = false;

  for (const html of htmls) {
    if (!html) continue;
    fetchedAny = true;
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
  }

  return { entries: Array.from(byId.values()), fetchedAny };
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

function hydrateCartCouponsFromCache(data: CartPageData): CartPageData {
  const latestCoupons =
    enrichedCouponsCache?.items ||
    baseCouponsCache?.items ||
    data.coupons ||
    [];
  return {
    items: data.items || [],
    coupons: latestCoupons.length > 0 ? latestCoupons : data.coupons || []
  };
}

async function hydrateSingleAccountItem(
  workId: string,
  site: StoreSite = 'maniax'
): Promise<StoreWorkItem> {
  const id = workId.toUpperCase();
  const [single, statsMap] = await Promise.all([
    fetchSingleProduct(site, id).catch(() => null),
    fetchBatchInfoAjax([id], site).catch(() => ({} as Record<string, any>))
  ]);
  const stat = statsMap?.[id];
  const siteId: StoreSite =
    stat?.site_id === 'home' || single?.siteId === 'home' ? 'home' : 'maniax';
  let coverUrl = stat?.work_image || single?.coverUrl || '';
  if (coverUrl.startsWith('//')) coverUrl = `https:${coverUrl}`;

  const price =
    typeof stat?.price === 'number' && stat.price >= 0 ? stat.price : single?.price || 0;
  const officialPrice =
    typeof stat?.official_price === 'number' && stat.official_price > 0
      ? stat.official_price
      : single?.officialPrice || price;
  const priceCny = Number(stat?.locale_price?.zh_CN || 0) || single?.priceCny || undefined;
  const officialPriceCny =
    Number(stat?.locale_official_price?.zh_CN || 0) || single?.officialPriceCny || undefined;
  const discountRate =
    typeof stat?.discount_rate === 'number' && stat.discount_rate > 0
      ? stat.discount_rate
      : single?.discountRate ||
        (officialPrice > price && officialPrice > 0
          ? Math.round(((officialPrice - price) / officialPrice) * 100)
          : 0);
  const isTranslated = Boolean(
    single?.isTranslated ||
      stat?.translation_info?.is_child ||
      stat?.translation_info?.original_workno ||
      (stat?.translation_info?.lang && stat.translation_info.lang.toUpperCase() !== 'JPN')
  );
  const bulkbuyKey =
    (typeof stat?.bulkbuy_key === 'string' && stat.bulkbuy_key) || single?.bulkbuyKey || undefined;
  const bulkbuyTitle =
    single?.bulkbuyTitle || (bulkbuyKey ? bulkbuyTitleCache.get(bulkbuyKey) : undefined);

  return {
    workId: id,
    title: stat?.work_name || single?.title || id,
    circleName: single?.circleName || '',
    makerId: stat?.maker_id || single?.makerId,
    siteId,
    bulkbuyKey,
    bulkbuyTitle,
    workType: stat?.work_type
      ? mapWishlistWorkType(stat.work_type)
      : single?.workType || 'other',
    dlsiteTypeCode: stat?.work_type || single?.dlsiteTypeCode || '',
    coverUrl,
    sampleImages: single?.sampleImages || [],
    productUrl:
      single?.productUrl || `https://www.dlsite.com/${siteId}/work/=/product_id/${id}.html`,
    price,
    officialPrice,
    priceCny,
    officialPriceCny,
    discountRate,
    dlCount: typeof stat?.dl_count === 'number' ? stat.dl_count : single?.dlCount,
    rateAverage:
      typeof stat?.rate_average_2dp === 'number' ? stat.rate_average_2dp : single?.rateAverage,
    rateCount: typeof stat?.rate_count === 'number' ? stat.rate_count : single?.rateCount,
    reviewCount: typeof stat?.review_count === 'number' ? stat.review_count : single?.reviewCount,
    tags: single?.tags || [],
    summary: single?.summary || '',
    remoteUpdatedAt: single?.remoteUpdatedAt || '',
    isOwned: false,
    isTranslated
  };
}

export function getCachedWishlistSnapshot(): WishlistData | null {
  const raw =
    wishlistCache?.data ||
    readAccountDiskCache<WishlistData>(WISHLIST_CACHE_FILE)?.data;
  return raw ? filterOutLocallyOwnedWishlist(raw) : null;
}

export function getCachedCartSnapshot(): CartPageData | null {
  const raw =
    cartCache?.data ||
    readAccountDiskCache<CartPageData>(CART_CACHE_FILE)?.data;
  return raw ? hydrateCartCouponsFromCache(raw) : null;
}

export function getCachedFollowListSnapshot(): FollowListData | null {
  return (
    followListCache?.data ||
    readAccountDiskCache<FollowListData>(FOLLOWLIST_CACHE_FILE)?.data ||
    null
  );
}

function patchCartCacheInPlace(updater: (items: CartItem[]) => CartItem[]): CartPageData | null {
  cartMutationEpoch += 1;
  inFlightCart = null;
  const current =
    cartCache?.data ||
    readAccountDiskCache<CartPageData>(CART_CACHE_FILE)?.data;
  if (!current) return null;
  const nextData: CartPageData = hydrateCartCouponsFromCache({
    items: updater(current.items || []),
    coupons: current.coupons || []
  });
  cartCache = { fetchedAt: Date.now(), data: nextData };
  writeAccountDiskCache(CART_CACHE_FILE, nextData);
  return nextData;
}

function patchCartCachePrepend(item: CartItem): CartPageData {
  cartMutationEpoch += 1;
  inFlightCart = null;
  const current =
    cartCache?.data ||
    readAccountDiskCache<CartPageData>(CART_CACHE_FILE)?.data;
  const hadBase = Boolean(current);
  const id = item.workId.toUpperCase();
  const baseItems = (current?.items || []).filter((it) => it.workId.toUpperCase() !== id);
  const nextData: CartPageData = hydrateCartCouponsFromCache({
    items: [item, ...baseItems],
    coupons: current?.coupons || getFastCouponsForCollection()
  });
  cartCache = { fetchedAt: Date.now(), data: nextData };
  if (hadBase) {
    writeAccountDiskCache(CART_CACHE_FILE, nextData);
  }
  return nextData;
}

function patchWishlistCachePrepend(item: StoreWorkItem): WishlistData {
  wishlistMutationEpoch += 1;
  inFlightWishlist = null;
  const current =
    wishlistCache?.data ||
    readAccountDiskCache<WishlistData>(WISHLIST_CACHE_FILE)?.data;
  const hadBase = Boolean(current);
  const id = item.workId.toUpperCase();
  const baseItems = (current?.items || []).filter((it) => it.workId.toUpperCase() !== id);
  const nextItems = [item, ...baseItems];
  const nextData: WishlistData = filterOutLocallyOwnedWishlist({
    items: nextItems,
    totalCount: nextItems.length,
    coupons: current?.coupons || getFastCouponsForCollection()
  });
  wishlistCache = { fetchedAt: Date.now(), data: nextData };
  if (hadBase) {
    writeAccountDiskCache(WISHLIST_CACHE_FILE, nextData);
  }
  return nextData;
}

function patchWishlistCacheRemove(workId: string): WishlistData | null {
  wishlistMutationEpoch += 1;
  inFlightWishlist = null;
  const id = workId.toUpperCase();
  const current =
    wishlistCache?.data ||
    readAccountDiskCache<WishlistData>(WISHLIST_CACHE_FILE)?.data;
  if (!current) return null;
  const nextItems = (current.items || []).filter((it) => it.workId.toUpperCase() !== id);
  const nextData: WishlistData = filterOutLocallyOwnedWishlist({
    items: nextItems,
    totalCount: nextItems.length,
    coupons: current.coupons || []
  });
  wishlistCache = { fetchedAt: Date.now(), data: nextData };
  writeAccountDiskCache(WISHLIST_CACHE_FILE, nextData);
  return nextData;
}

function patchFollowListCacheRemove(followKey: string): FollowListData | null {
  followListMutationEpoch += 1;
  inFlightFollowList = null;
  const keyUpper = followKey.toUpperCase();
  const current =
    followListCache?.data ||
    readAccountDiskCache<FollowListData>(FOLLOWLIST_CACHE_FILE)?.data;
  if (!current) return null;
  const removed = (current.items || []).find((x) => x.followKey.toUpperCase() === keyUpper);
  const nextItems = (current.items || []).filter((x) => x.followKey.toUpperCase() !== keyUpper);
  const nextFolders = (current.folders || []).map((f) =>
    removed && f.name === removed.folderName ? { ...f, count: Math.max(0, f.count - 1) } : f
  );
  const nextData: FollowListData = {
    items: nextItems,
    folders: nextFolders,
    totalCount: Math.max(0, (current.totalCount || current.items.length) - (removed ? 1 : 0))
  };
  followListCache = { fetchedAt: Date.now(), data: nextData };
  writeAccountDiskCache(FOLLOWLIST_CACHE_FILE, nextData);
  return nextData;
}

async function fetchCartDataFresh(): Promise<CartPageData | null> {
  const startEpoch = cartMutationEpoch;
  const { entries, fetchedAny } = await fetchParsedCartEntries();
  if (!fetchedAny || startEpoch !== cartMutationEpoch) {
    return null;
  }

  const coupons = getFastCouponsForCollection();

  if (entries.length === 0) {
    if (startEpoch !== cartMutationEpoch) return null;
    const emptyData: CartPageData = { items: [], coupons };
    cartCache = { fetchedAt: Date.now(), data: emptyData };
    writeAccountDiskCache(CART_CACHE_FILE, emptyData);
    return emptyData;
  }

  const ids = entries.map((e) => e.workId);
  const hydrated = await hydrateWorkIds(ids.slice(0, 60), 'maniax', 10);
  if (startEpoch !== cartMutationEpoch) {
    return null;
  }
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

  const data: CartPageData = { items, coupons };
  cartCache = { fetchedAt: Date.now(), data };
  writeAccountDiskCache(CART_CACHE_FILE, data);
  return data;
}

function runInFlightCartFetch(forceNew = false): Promise<CartPageData | null> {
  if (!forceNew && inFlightCart) {
    return inFlightCart;
  }
  const run = fetchCartDataFresh();
  inFlightCart = run;
  void run.finally(() => {
    if (inFlightCart === run) {
      inFlightCart = null;
    }
  });
  return run;
}

export async function fetchCartData(options?: {
  forceRefresh?: boolean;
  onBackgroundUpdate?: (data: CartPageData) => void;
}): Promise<CartPageData> {
  const forceRefresh = Boolean(options?.forceRefresh);
  const now = Date.now();

  if (!forceRefresh) {
    if (cartCache && now - cartCache.fetchedAt < ACCOUNT_MEM_CACHE_TTL_MS) {
      return hydrateCartCouponsFromCache(cartCache.data);
    }
    const disk = readAccountDiskCache<CartPageData>(CART_CACHE_FILE);
    if (disk && disk.data && Array.isArray(disk.data.items) && now - disk.fetchedAt < ACCOUNT_DISK_SWR_TTL_MS) {
      const immediate = hydrateCartCouponsFromCache(disk.data);
      cartCache = { fetchedAt: now, data: immediate };
      void runInFlightCartFetch(false)
        .then((fresh) => {
          if (fresh) {
            options?.onBackgroundUpdate?.(fresh);
          }
        })
        .catch(() => {});
      return immediate;
    }
  }

  const fresh = await runInFlightCartFetch(forceRefresh);
  if (fresh) {
    return fresh;
  }
  if (cartCache) {
    return hydrateCartCouponsFromCache(cartCache.data);
  }
  const fallbackDisk = readAccountDiskCache<CartPageData>(CART_CACHE_FILE);
  if (fallbackDisk?.data) {
    return hydrateCartCouponsFromCache(fallbackDisk.data);
  }
  return { items: [], coupons: getFastCouponsForCollection() };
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
      const { entries } = await fetchParsedCartEntries();
      const found = entries.find((e) => e.workId === id);
      targetUrl = selected ? found?.moveCartUrl : found?.moveLaterUrl;
    }

    if (targetUrl) {
      const ok = await execCartActionGet(targetUrl, site);
      if (ok) {
        patchCartCacheInPlace((items) =>
          items.map((it) =>
            it.workId.toUpperCase() === id ? { ...it, selectedForCheckout: selected } : it
          )
        );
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
        patchCartCacheInPlace((items) =>
          items.map((it) =>
            it.workId.toUpperCase() === id ? { ...it, selectedForCheckout: selected } : it
          )
        );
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
      const hydratedItem = await hydrateSingleAccountItem(id, site);
      patchCartCachePrepend({
        ...hydratedItem,
        selectedForCheckout: false
      });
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
        patchCartCacheInPlace((items) => items.filter((it) => it.workId.toUpperCase() !== id));
        return { ok: true, message: `已将 ${id} 移出购物车` };
      }
    }

    const res = await postCartAjax(
      site,
      { mode: 'cart_remove', obj_nocheck: '1', product_id: id },
      false
    );

    // Also check if the item lives in "buy later" and remove via its live deleteUrl
    const { entries } = await fetchParsedCartEntries().catch(() => ({ entries: [] as ParsedCartEntry[], fetchedAny: false }));
    const remaining = entries.find((e) => e.workId === id);
    if (remaining?.deleteUrl) {
      const ok = await execCartActionGet(remaining.deleteUrl, site);
      if (ok) {
        patchCartCacheInPlace((items) => items.filter((it) => it.workId.toUpperCase() !== id));
        return { ok: true, message: `已将 ${id} 移出购物车` };
      }
    }

    if (res.ok) {
      patchCartCacheInPlace((items) => items.filter((it) => it.workId.toUpperCase() !== id));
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
      const hydratedItem = await hydrateSingleAccountItem(id, site);
      patchWishlistCachePrepend(hydratedItem);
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
      patchWishlistCacheRemove(id);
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

async function fetchFollowListFresh(): Promise<FollowListData | null> {
  const startEpoch = followListMutationEpoch;
  const status = await getLoginStatus();
  if (!status.loggedIn || startEpoch !== followListMutationEpoch) {
    return null;
  }
  await ensureAdultCookie();

  const allItems: FollowListItem[] = [];
  const seen = new Set<string>();
  let folders: FollowListFolder[] = [];
  let reportedTotal = 0;
  let fetchedAny = false;

  for (let page = 1; page <= 5; page += 1) {
    const url =
      page === 1
        ? 'https://www.dlsite.com/maniax/mypage/followlist/=/per_page/100/page/1'
        : `https://www.dlsite.com/maniax/mypage/followlist/=/per_page/100/page/${page}`;
    const html = await fetchAuthedHtml(url).catch(() => '');
    if (!html) break;
    fetchedAny = true;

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
      fetchedAny = true;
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

  if (!fetchedAny || startEpoch !== followListMutationEpoch) return null;

  const data: FollowListData = {
    items: allItems,
    folders,
    totalCount: Math.max(reportedTotal, allItems.length)
  };
  followListCache = { fetchedAt: Date.now(), data };
  writeAccountDiskCache(FOLLOWLIST_CACHE_FILE, data);
  return data;
}

function runInFlightFollowListFetch(forceNew = false): Promise<FollowListData | null> {
  if (!forceNew && inFlightFollowList) {
    return inFlightFollowList;
  }
  const run = fetchFollowListFresh();
  inFlightFollowList = run;
  void run.finally(() => {
    if (inFlightFollowList === run) {
      inFlightFollowList = null;
    }
  });
  return run;
}

export async function fetchFollowList(options?: {
  forceRefresh?: boolean;
  onBackgroundUpdate?: (data: FollowListData) => void;
}): Promise<FollowListData> {
  const forceRefresh = Boolean(options?.forceRefresh);
  const now = Date.now();

  if (!forceRefresh) {
    if (followListCache && now - followListCache.fetchedAt < ACCOUNT_MEM_CACHE_TTL_MS) {
      return followListCache.data;
    }
    const disk = readAccountDiskCache<FollowListData>(FOLLOWLIST_CACHE_FILE);
    if (disk && disk.data && Array.isArray(disk.data.items) && now - disk.fetchedAt < ACCOUNT_DISK_SWR_TTL_MS) {
      followListCache = { fetchedAt: now, data: disk.data };
      void runInFlightFollowListFetch(false)
        .then((fresh) => {
          if (fresh) {
            options?.onBackgroundUpdate?.(fresh);
          }
        })
        .catch(() => {});
      return disk.data;
    }
  }

  const fresh = await runInFlightFollowListFetch(forceRefresh);
  if (fresh) {
    return fresh;
  }
  if (followListCache) {
    return followListCache.data;
  }
  const fallbackDisk = readAccountDiskCache<FollowListData>(FOLLOWLIST_CACHE_FILE);
  if (fallbackDisk?.data) {
    return fallbackDisk.data;
  }
  return { items: [], folders: [], totalCount: 0 };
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
      patchFollowListCacheRemove(followKey);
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
