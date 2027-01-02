import type { AppLocale } from '../shared/types';

interface CollectedBatchItem {
  key: string;
  ids: number[];
}

interface CollectResult {
  items: CollectedBatchItem[];
  hasMore: boolean;
}

const COLLECT_SCRIPT = (targetLocale: AppLocale, maxUniquePerBatch: number) => `
(() => {
  const TARGET_LOCALE = ${JSON.stringify(targetLocale)};
  const MAX_UNIQUE = ${maxUniquePerBatch};
  if (!document.body) return { items: [], hasMore: false };

  let st = window.__dlboxWebTranslate;
  if (!st) {
    st = {
      nextId: 1,
      entries: new Map(),
      nodeToId: new WeakMap(),
      attrToId: new WeakMap(),
      translatedTextCache: new Map(),
      locale: TARGET_LOCALE,
      dirty: false,
      mutating: false,
      observer: null
    };
    window.__dlboxWebTranslate = st;
  }

  // If target language changed, restore originals first so we re-translate cleanly
  if (st.locale !== TARGET_LOCALE) {
    st.mutating = true;
    try {
      for (const entry of st.entries.values()) {
        if (entry.kind === 'text' && entry.node && entry.node.isConnected) {
          entry.node.nodeValue = entry.orig;
        } else if (entry.kind === 'placeholder' && entry.el && entry.el.isConnected) {
          entry.el.setAttribute('placeholder', entry.orig);
        }
      }
    } finally {
      st.mutating = false;
    }
    st.entries.clear();
    st.nodeToId = new WeakMap();
    st.attrToId = new WeakMap();
    st.translatedTextCache.clear();
    st.locale = TARGET_LOCALE;
  }

  // Install lightweight MutationObserver once to mark newly loaded content (infinite scroll, comments, SPA)
  if (!st.observer && typeof MutationObserver !== 'undefined') {
    const obs = new MutationObserver((mutations) => {
      if (st.mutating) return;
      for (const m of mutations) {
        if (m.type === 'childList' && m.addedNodes && m.addedNodes.length > 0) {
          st.dirty = true;
          return;
        }
      }
    });
    obs.observe(document.body, { childList: true, subtree: true });
    st.observer = obs;
  }

  st.dirty = false;

  const SKIP_TAGS = new Set([
    'SCRIPT', 'STYLE', 'NOSCRIPT', 'CODE', 'PRE', 'SVG', 'PATH',
    'TEXTAREA', 'INPUT', 'SELECT', 'OPTION', 'IFRAME', 'CANVAS', 'VIDEO', 'AUDIO'
  ]);
  const CJK_OR_KANA_RE = /[\\u3040-\\u30ff\\u31f0-\\u31ff\\u3400-\\u4dbf\\u4e00-\\u9fff\\uff66-\\uff9f]/;
  const PURE_META_RE = /^[\\s\\d.,:;!?()\\[\\]{}<>\\/\\\\|+\\-*=_%@#&~^'"\`¥￥$€£・･…—–－−]+$/;
  const BRAND_OR_CODE_RE = /^(?:Ci-en|DLsite|DLbox|YouTube|Twitter|Pixiv|FANBOX|Patreon|Discord|FAQ|SNS|R18|R-18|NEW|PR|URL|HTML|PDF|MP3|MP4|WAV|FLAC|ZIP|PNG|JPG|JPEG|GIF|[RVB]J\\d{6,9}|RG\\d{4,10}|\\d+[.,\\d]*\\s*(?:円|pt|PT|JPY|USD|RMB|KB|MB|GB|回|件|人|日|時間|分|秒))$/i;

  const shouldTranslate = (trimmed) => {
    if (!trimmed || trimmed.length > 1500) return false;
    if (PURE_META_RE.test(trimmed)) return false;
    if (BRAND_OR_CODE_RE.test(trimmed)) return false;
    if (/^https?:\\/\\//i.test(trimmed) || /^[\\w.+-]+@[\\w.-]+\\.[a-z]{2,}$/i.test(trimmed)) return false;
    if (TARGET_LOCALE === 'ja-jp') return false;
    if (TARGET_LOCALE === 'en-us') {
      return CJK_OR_KANA_RE.test(trimmed);
    }
    // For zh-cn / zh-tw: translate any text with Japanese/CJK characters, or multi-word English sentences
    if (CJK_OR_KANA_RE.test(trimmed)) return true;
    const words = trimmed.match(/[A-Za-z]{2,}/g);
    return Boolean(words && words.length >= 3);
  };

  const vh = window.innerHeight || 900;
  const pending = [];

  const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  let node;
  while ((node = walker.nextNode())) {
    if (st.nodeToId.has(node)) continue;
    const parent = node.parentElement;
    if (!parent) continue;
    if (SKIP_TAGS.has(parent.tagName)) continue;
    if (parent.closest('script, style, noscript, code, pre, svg, [contenteditable="true"], .notranslate, [translate="no"]')) {
      continue;
    }
    const raw = node.nodeValue || '';
    const m = /^([\\s\\u3000]*)([\\s\\S]*?)([\\s\\u3000]*)$/.exec(raw);
    if (!m) continue;
    const lead = m[1];
    const trimmed = m[2];
    const trail = m[3];
    if (!shouldTranslate(trimmed)) continue;

    // Immediately apply cached translation if we already translated this exact string on this page
    const cached = st.translatedTextCache.get(trimmed);
    if (cached !== undefined) {
      const id = st.nextId++;
      st.nodeToId.set(node, id);
      st.entries.set(id, { kind: 'text', node, orig: raw, lead, trail, trimmed });
      st.mutating = true;
      try {
        node.nodeValue = lead + cached + trail;
      } finally {
        st.mutating = false;
      }
      continue;
    }

    const rect = parent.getBoundingClientRect();
    const inViewport = rect.height > 0 && rect.bottom >= -150 && rect.top <= vh + 450;
    const priority = inViewport ? 0 : Math.max(1, Math.abs(rect.top));

    const id = st.nextId++;
    st.nodeToId.set(node, id);
    st.entries.set(id, { kind: 'text', node, orig: raw, lead, trail, trimmed });
    pending.push({ id, key: trimmed, priority });
  }

  // Also collect search / input placeholders
  for (const el of Array.from(document.querySelectorAll('input[placeholder], textarea[placeholder]'))) {
    if (st.attrToId.has(el)) continue;
    const raw = el.getAttribute('placeholder') || '';
    const trimmed = raw.trim();
    if (!shouldTranslate(trimmed)) continue;

    const cached = st.translatedTextCache.get(trimmed);
    if (cached !== undefined) {
      const id = st.nextId++;
      st.attrToId.set(el, id);
      st.entries.set(id, { kind: 'placeholder', el, orig: raw, lead: '', trail: '', trimmed });
      st.mutating = true;
      try {
        el.setAttribute('placeholder', cached);
      } finally {
        st.mutating = false;
      }
      continue;
    }

    const id = st.nextId++;
    st.attrToId.set(el, id);
    st.entries.set(id, { kind: 'placeholder', el, orig: raw, lead: '', trail: '', trimmed });
    pending.push({ id, key: trimmed, priority: 0 });
  }

  if (pending.length === 0) {
    return { items: [], hasMore: false };
  }

  pending.sort((a, b) => a.priority - b.priority);

  const grouped = new Map();
  const orderedKeys = [];
  for (const p of pending) {
    const arr = grouped.get(p.key);
    if (arr) {
      arr.push(p.id);
    } else {
      grouped.set(p.key, [p.id]);
      orderedKeys.push(p.key);
    }
  }

  const batchKeys = orderedKeys.slice(0, MAX_UNIQUE);
  const deferredKeys = orderedKeys.slice(MAX_UNIQUE);

  // Release deferred nodes from WeakMap so the next batch call can pick them up
  for (const dk of deferredKeys) {
    for (const id of grouped.get(dk) || []) {
      const entry = st.entries.get(id);
      if (entry) {
        if (entry.kind === 'text' && entry.node) st.nodeToId.delete(entry.node);
        if (entry.kind === 'placeholder' && entry.el) st.attrToId.delete(entry.el);
        st.entries.delete(id);
      }
    }
  }

  return {
    items: batchKeys.map((key) => ({ key, ids: grouped.get(key) || [] })),
    hasMore: deferredKeys.length > 0
  };
})()
`;

const APPLY_SCRIPT = (updates: { key: string; ids: number[]; translated: string }[]) => `
(() => {
  const st = window.__dlboxWebTranslate;
  if (!st) return;
  const updates = ${JSON.stringify(updates)};
  st.mutating = true;
  try {
    for (const u of updates) {
      if (typeof u.translated !== 'string') continue;
      st.translatedTextCache.set(u.key, u.translated);
      for (const id of u.ids) {
        const entry = st.entries.get(id);
        if (!entry) continue;
        if (entry.kind === 'text' && entry.node && entry.node.isConnected) {
          entry.node.nodeValue = entry.lead + u.translated + entry.trail;
        } else if (entry.kind === 'placeholder' && entry.el && entry.el.isConnected) {
          entry.el.setAttribute('placeholder', u.translated);
        }
      }
    }
  } finally {
    st.mutating = false;
  }
})()
`;

const RESTORE_SCRIPT = `
(() => {
  const st = window.__dlboxWebTranslate;
  if (!st) return;
  if (st.observer) {
    try { st.observer.disconnect(); } catch {}
    st.observer = null;
  }
  st.mutating = true;
  try {
    for (const entry of st.entries.values()) {
      if (entry.kind === 'text' && entry.node && entry.node.isConnected) {
        entry.node.nodeValue = entry.orig;
      } else if (entry.kind === 'placeholder' && entry.el && entry.el.isConnected) {
        entry.el.setAttribute('placeholder', entry.orig);
      }
    }
  } finally {
    st.mutating = false;
  }
  st.entries.clear();
  st.nodeToId = new WeakMap();
  st.attrToId = new WeakMap();
  st.translatedTextCache.clear();
  st.dirty = false;
})()
`;

const CHECK_DIRTY_SCRIPT = `
(() => {
  const st = window.__dlboxWebTranslate;
  if (!st) return true;
  return Boolean(st.dirty);
})()
`;

export async function isWebviewTranslationDirty(webview: any): Promise<boolean> {
  if (!webview?.executeJavaScript) return false;
  try {
    return Boolean(await webview.executeJavaScript(CHECK_DIRTY_SCRIPT));
  } catch {
    return false;
  }
}

export async function restoreWebviewTranslation(webview: any): Promise<void> {
  if (!webview?.executeJavaScript) return;
  try {
    await webview.executeJavaScript(RESTORE_SCRIPT);
  } catch {
    // Webview not ready or destroyed
  }
}

export async function translateWebviewPage(
  webview: any,
  targetLocale: AppLocale,
  isCancelled: () => boolean
): Promise<boolean> {
  if (!webview?.executeJavaScript || targetLocale === 'ja-jp' || isCancelled()) {
    return false;
  }

  let translatedAny = false;
  for (let round = 0; round < 16; round++) {
    if (isCancelled()) return translatedAny;
    let batch: CollectResult | null = null;
    try {
      batch = (await webview.executeJavaScript(COLLECT_SCRIPT(targetLocale, 75))) as CollectResult;
    } catch {
      return translatedAny;
    }
    if (!batch || !Array.isArray(batch.items) || batch.items.length === 0) {
      return translatedAny;
    }
    if (isCancelled()) return translatedAny;

    const sourceTexts = batch.items.map((it) => it.key);
    let translatedList: string[];
    try {
      translatedList = await window.dlsiteApi.translateTexts(sourceTexts, targetLocale);
    } catch {
      return translatedAny;
    }
    if (isCancelled()) return translatedAny;

    const updates = batch.items.map((it, idx) => ({
      key: it.key,
      ids: it.ids,
      translated: translatedList[idx] || it.key
    }));

    try {
      await webview.executeJavaScript(APPLY_SCRIPT(updates));
      translatedAny = true;
    } catch {
      return translatedAny;
    }

    if (!batch.hasMore) break;
  }

  return translatedAny;
}
