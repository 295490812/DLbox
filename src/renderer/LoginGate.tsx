import React, { useEffect, useRef } from 'react';
import { WifiOff, X } from 'lucide-react';

const DLSITE_LOGIN_URL = 'https://login.dlsite.com/login';

// Strip DLsite's outer header/footer/margins so only the clean login card fills the compact window
const CLEAN_DLSITE_LOGIN_CSS = `
  header, footer, .l-header, .l-footer, .globalHeader, .footer, #header, #footer,
  .p-header, .p-footer, .c-header, .c-footer, .breadcrumbs, .lang-switch {
    display: none !important;
  }
  html, body {
    margin: 0 !important;
    padding: 0 !important;
    background: #ffffff !important;
    overflow-x: hidden !important;
  }
  main, .l-main, .container, .wrapper, #container, #wrapper {
    margin: 0 auto !important;
    padding: 0 !important;
    max-width: 100% !important;
    width: 100% !important;
  }
`;

export default function LoginGate() {
  const webviewRef = useRef<any>(null);
  const enteredRef = useRef(false);

  const checkAndEnter = async () => {
    if (enteredRef.current) return;
    const status = await window.dlsiteApi.getLoginStatus();
    if (status.loggedIn && !enteredRef.current) {
      enteredRef.current = true;
      await window.dlsiteApi.enterMainApp(true);
    }
  };

  useEffect(() => {
    const el = webviewRef.current;
    if (!el) return;

    const injectCleanCss = () => {
      try {
        const url: string = el.getURL?.() || '';
        if (url.includes('login.dlsite.com')) {
          el.insertCSS?.(CLEAN_DLSITE_LOGIN_CSS).catch?.(() => {});
        }
      } catch {
        // Ignore
      }
    };

    const handleNavigation = (e: any) => {
      const url: string = e?.url || '';
      if (url && !url.includes('login.dlsite.com') && url.includes('dlsite.com')) {
        checkAndEnter();
      }
    };

    const handleDidFinishLoad = () => {
      injectCleanCss();
      try {
        const url: string = el.getURL?.() || '';
        if (url && !url.includes('login.dlsite.com') && url.includes('dlsite.com')) {
          checkAndEnter();
        }
      } catch {
        // Ignore
      }
    };

    el.addEventListener('dom-ready', injectCleanCss);
    el.addEventListener('did-navigate', handleNavigation);
    el.addEventListener('did-navigate-in-page', handleNavigation);
    el.addEventListener('did-finish-load', handleDidFinishLoad);

    return () => {
      el.removeEventListener('dom-ready', injectCleanCss);
      el.removeEventListener('did-navigate', handleNavigation);
      el.removeEventListener('did-navigate-in-page', handleNavigation);
      el.removeEventListener('did-finish-load', handleDidFinishLoad);
    };
  }, []);

  return (
    <div className="login-compact-shell">
      <div className="login-drag-bar">
        <div className="login-drag-title">
          <span className="brand-dot" />
          <span>DLsite 登录</span>
        </div>
        <div className="login-drag-actions">
          <button
            className="login-mini-btn"
            onClick={() => window.dlsiteApi.enterMainApp(false)}
            title="不登录直接管理本地游戏库"
          >
            <WifiOff size={13} /> 离线进入
          </button>
          <button
            className="login-mini-close"
            onClick={() => window.dlsiteApi.closeCurrentWindow()}
            title="关闭"
          >
            <X size={15} />
          </button>
        </div>
      </div>

      <webview ref={webviewRef} className="login-compact-webview" src={DLSITE_LOGIN_URL} />
    </div>
  );
}
