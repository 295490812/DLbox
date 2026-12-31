import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import type { AppLocale } from '../shared/types';
import { t as translateWithLocale, translateUiString } from '../shared/i18n';

interface I18nContextValue {
  locale: AppLocale;
  setLocale: (next: AppLocale) => void;
  t: (text: string, vars?: Record<string, string | number>) => string;
}

const VALID_LOCALES: AppLocale[] = ['zh-cn', 'zh-tw', 'ja-jp', 'en-us'];

function readCachedLocale(): AppLocale {
  try {
    const saved = window.localStorage.getItem('dlsite_last_locale') as AppLocale | null;
    if (saved && VALID_LOCALES.includes(saved)) return saved;
  } catch {
    // ignore
  }
  return 'zh-cn';
}

const I18nContext = createContext<I18nContextValue>({
  locale: 'zh-cn',
  setLocale: () => {},
  t: (text, vars) => translateWithLocale('zh-cn', text, vars)
});

const TRANSLATABLE_ATTRS = ['title', 'placeholder', 'aria-label'] as const;
const SKIP_TAGS = new Set(['SCRIPT', 'STYLE', 'TEXTAREA', 'CODE', 'PRE']);

function isInsideNoI18n(node: Node | null): boolean {
  let el: Element | null = node instanceof Element ? node : node?.parentElement || null;
  while (el) {
    if (SKIP_TAGS.has(el.tagName)) return true;
    if (el.getAttribute('data-no-i18n') === 'true') return true;
    el = el.parentElement;
  }
  return false;
}

export function I18nProvider({ children }: { children: React.ReactNode }) {
  const [locale, setLocaleState] = useState<AppLocale>(() => readCachedLocale());

  // Store original zh-cn source text per DOM node/element so switching between any locales is lossless
  const origTextMapRef = useRef<WeakMap<Text, string>>(new WeakMap());
  const origAttrMapRef = useRef<WeakMap<Element, Map<string, string>>>(new WeakMap());
  const applyingRef = useRef(false);
  const localeRef = useRef<AppLocale>(locale);
  localeRef.current = locale;

  const setLocale = useCallback((next: AppLocale) => {
    if (!VALID_LOCALES.includes(next)) return;
    setLocaleState(next);
    try {
      window.localStorage.setItem('dlsite_last_locale', next);
    } catch {
      // ignore
    }
  }, []);

  // Load persisted locale from main process settings & subscribe to live locale broadcasts across windows
  useEffect(() => {
    let active = true;
    window.dlsiteApi
      ?.getSettings?.()
      .then((s) => {
        if (active && s?.locale && VALID_LOCALES.includes(s.locale)) {
          setLocale(s.locale);
        }
      })
      .catch(() => {});

    const off = window.dlsiteApi?.onLocaleChanged?.((next) => {
      if (active && VALID_LOCALES.includes(next)) {
        setLocale(next);
      }
    });

    return () => {
      active = false;
      off?.();
    };
  }, [setLocale]);

  // Apply DOM translation & observe dynamic updates
  useEffect(() => {
    document.documentElement.lang = locale;
    const root = document.getElementById('root') || document.body;
    if (!root) return;

    const origTextMap = origTextMapRef.current;
    const origAttrMap = origAttrMapRef.current;

    const applyTextNode = (node: Text, targetLocale: AppLocale) => {
      if (isInsideNoI18n(node)) return;
      const current = node.nodeValue ?? '';
      if (targetLocale === 'zh-cn') {
        const savedSource = origTextMap.get(node);
        if (savedSource !== undefined) {
          if (savedSource !== current) {
            node.nodeValue = savedSource;
          }
          origTextMap.delete(node);
        }
        return;
      }
      let source = origTextMap.get(node);
      if (source === undefined) {
        source = current;
        origTextMap.set(node, source);
      }
      const next = translateUiString(source, targetLocale);
      if (next !== current) {
        node.nodeValue = next;
      }
    };

    const applyElementAttrs = (el: Element, targetLocale: AppLocale) => {
      if (isInsideNoI18n(el)) return;
      let attrStore = origAttrMap.get(el);
      for (const attr of TRANSLATABLE_ATTRS) {
        const current = el.getAttribute(attr);
        if (current === null) continue;
        if (targetLocale === 'zh-cn') {
          const savedSource = attrStore?.get(attr);
          if (savedSource !== undefined) {
            if (savedSource !== current) {
              el.setAttribute(attr, savedSource);
            }
            attrStore?.delete(attr);
          }
          continue;
        }
        if (!attrStore) {
          attrStore = new Map<string, string>();
          origAttrMap.set(el, attrStore);
        }
        let source = attrStore.get(attr);
        if (source === undefined) {
          source = current;
          attrStore.set(attr, source);
        }
        const next = translateUiString(source, targetLocale);
        if (next !== current) {
          el.setAttribute(attr, next);
        }
      }
    };

    const walkSubtree = (node: Node, targetLocale: AppLocale) => {
      if (node.nodeType === Node.TEXT_NODE) {
        applyTextNode(node as Text, targetLocale);
        return;
      }
      if (node.nodeType !== Node.ELEMENT_NODE) return;
      const el = node as Element;
      if (SKIP_TAGS.has(el.tagName) || el.getAttribute('data-no-i18n') === 'true') return;
      applyElementAttrs(el, targetLocale);
      const walker = document.createTreeWalker(el, NodeFilter.SHOW_ELEMENT | NodeFilter.SHOW_TEXT);
      let cur: Node | null = walker.nextNode();
      while (cur) {
        if (cur.nodeType === Node.TEXT_NODE) {
          applyTextNode(cur as Text, targetLocale);
        } else if (cur.nodeType === Node.ELEMENT_NODE) {
          applyElementAttrs(cur as Element, targetLocale);
        }
        cur = walker.nextNode();
      }
    };

    // Initial full pass for current locale (also restores zh-cn if switched back to zh-cn)
    applyingRef.current = true;
    try {
      walkSubtree(root, locale);
    } finally {
      applyingRef.current = false;
    }

    if (locale === 'zh-cn') {
      return;
    }

    const observer = new MutationObserver((mutations) => {
      if (applyingRef.current) return;
      const curLocale = localeRef.current;
      if (curLocale === 'zh-cn') return;

      applyingRef.current = true;
      try {
        for (const m of mutations) {
          if (m.type === 'characterData' && m.target.nodeType === Node.TEXT_NODE) {
            const textNode = m.target as Text;
            // React or app code updated the text node to a new value -> treat new value as source
            // Ignore self-triggered / already-translated values so origTextMap is never overwritten with translated text
            const latest = textNode.nodeValue ?? '';
            const savedSource = origTextMap.get(textNode);
            if (savedSource !== undefined && translateUiString(savedSource, curLocale) === latest) {
              continue;
            }
            origTextMap.set(textNode, latest);
            applyTextNode(textNode, curLocale);
          } else if (m.type === 'attributes' && m.target instanceof Element && m.attributeName) {
            const el = m.target;
            const latest = el.getAttribute(m.attributeName);
            if (latest !== null) {
              let store = origAttrMap.get(el);
              const savedSource = store?.get(m.attributeName);
              if (savedSource !== undefined && translateUiString(savedSource, curLocale) === latest) {
                continue;
              }
              if (!store) {
                store = new Map();
                origAttrMap.set(el, store);
              }
              store.set(m.attributeName, latest);
              applyElementAttrs(el, curLocale);
            }
          } else if (m.type === 'childList') {
            for (const added of Array.from(m.addedNodes)) {
              walkSubtree(added, curLocale);
            }
          }
        }
      } finally {
        // Drain mutations queued by our own DOM writes before resetting applyingRef
        observer.takeRecords();
        applyingRef.current = false;
      }
    });

    observer.observe(root, {
      childList: true,
      subtree: true,
      characterData: true,
      attributes: true,
      attributeFilter: [...TRANSLATABLE_ATTRS]
    });

    return () => {
      observer.disconnect();
    };
  }, [locale]);

  const t = useCallback(
    (text: string, vars?: Record<string, string | number>) => translateWithLocale(locale, text, vars),
    [locale]
  );

  const value = useMemo(() => ({ locale, setLocale, t }), [locale, setLocale, t]);

  return <I18nContext.Provider value={value}>{children}</I18nContext.Provider>;
}

export function useI18n(): I18nContextValue {
  return useContext(I18nContext);
}
