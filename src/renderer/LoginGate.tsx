import React, { useEffect, useRef, useState } from 'react';
import { Globe, LogIn, RotateCw, ShieldCheck, WifiOff } from 'lucide-react';
import type { AppSettings } from '../shared/types';

interface LoginGateProps {
  settings: AppSettings | null;
  onUpdateSettings: (patch: Partial<AppSettings>) => Promise<void>;
  onLoginSuccess: () => void;
  onEnterOffline: () => void;
}

const DLSITE_LOGIN_URL = 'https://login.dlsite.com/login';

export default function LoginGate({
  settings,
  onUpdateSettings,
  onLoginSuccess,
  onEnterOffline
}: LoginGateProps) {
  const webviewRef = useRef<any>(null);
  const checkingRef = useRef(false);
  const [proxyDraft, setProxyDraft] = useState(settings?.proxyUrl || 'http://127.0.0.1:7890');
  const [statusHint, setStatusHint] = useState('请在下方登录你的 DLsite 账号，登录完成后将自动进入客户端');
  const [verifying, setVerifying] = useState(false);

  useEffect(() => {
    if (settings?.proxyUrl) {
      setProxyDraft(settings.proxyUrl);
    }
  }, [settings?.proxyUrl]);

  const verifyLogin = async (silent = false) => {
    if (checkingRef.current) return;
    checkingRef.current = true;
    if (!silent) setVerifying(true);
    try {
      const status = await window.dlsiteApi.getLoginStatus();
      if (status.loggedIn) {
        setStatusHint('登录成功，正在进入客户端...');
        onLoginSuccess();
      } else if (!silent) {
        setStatusHint('暂未检测到有效登录态，请先完成页面上的登录验证');
      }
    } finally {
      checkingRef.current = false;
      if (!silent) setVerifying(false);
    }
  };

  useEffect(() => {
    const el = webviewRef.current;
    if (!el) return;

    const handleNavigation = (e: any) => {
      const url: string = e?.url || '';
      // Once DLsite redirects away from login.dlsite.com after login, verify session automatically
      if (url && !url.includes('login.dlsite.com') && url.includes('dlsite.com')) {
        verifyLogin(true);
      }
    };

    const handleDidFinishLoad = () => {
      try {
        const currentUrl: string = el.getURL?.() || '';
        if (currentUrl && !currentUrl.includes('login.dlsite.com') && currentUrl.includes('dlsite.com')) {
          verifyLogin(true);
        }
      } catch {
        // Ignore
      }
    };

    el.addEventListener('did-navigate', handleNavigation);
    el.addEventListener('did-navigate-in-page', handleNavigation);
    el.addEventListener('did-finish-load', handleDidFinishLoad);

    return () => {
      el.removeEventListener('did-navigate', handleNavigation);
      el.removeEventListener('did-navigate-in-page', handleNavigation);
      el.removeEventListener('did-finish-load', handleDidFinishLoad);
    };
  }, []);

  const handleApplyProxy = async () => {
    await onUpdateSettings({ proxyEnabled: true, proxyUrl: proxyDraft.trim() });
    setStatusHint('代理已更新，正在重新加载登录页...');
    webviewRef.current?.loadURL(DLSITE_LOGIN_URL);
  };

  return (
    <div className="login-gate">
      <div className="login-header">
        <div className="login-brand">
          <span className="brand-dot" />
          <div>
            <div className="login-title">DLsite Client 登录</div>
            <div className="login-subtitle">{statusHint}</div>
          </div>
        </div>

        <div className="login-header-actions">
          <div className="login-proxy-bar">
            <Globe size={14} color="#66c0f4" />
            <label className="toggle-label" style={{ fontSize: 12 }}>
              <input
                type="checkbox"
                checked={Boolean(settings?.proxyEnabled)}
                onChange={async (e) => {
                  await onUpdateSettings({ proxyEnabled: e.target.checked });
                  webviewRef.current?.reload();
                }}
              />
              <span>代理</span>
            </label>
            <input
              className="login-proxy-input"
              value={proxyDraft}
              onChange={(e) => setProxyDraft(e.target.value)}
              onKeyDown={(e) => e.key === 'Enter' && handleApplyProxy()}
              placeholder="http://127.0.0.1:7890"
            />
            <button className="btn btn-secondary btn-sm" onClick={handleApplyProxy}>
              应用
            </button>
          </div>

          <button
            className="btn btn-secondary btn-sm"
            onClick={() => webviewRef.current?.loadURL(DLSITE_LOGIN_URL)}
            title="重新加载登录页"
          >
            <RotateCw size={14} /> 刷新
          </button>

          <button
            className="btn btn-primary btn-sm"
            disabled={verifying}
            onClick={() => verifyLogin(false)}
          >
            <LogIn size={14} /> {verifying ? '验证中...' : '已登录，进入客户端'}
          </button>

          <button
            className="btn btn-secondary btn-sm"
            onClick={onEnterOffline}
            title="不登录直接管理本地已下载的游戏"
          >
            <WifiOff size={14} /> 离线进入
          </button>
        </div>
      </div>

      <div className="login-body">
        <webview ref={webviewRef} className="login-webview" src={DLSITE_LOGIN_URL} />
      </div>

      <div className="login-footer">
        <ShieldCheck size={14} color="#66c0f4" />
        <span>登录凭证仅保存在本机 Electron 会话中，下次启动会自动保持登录状态（与 Steam 相同）。</span>
      </div>
    </div>
  );
}
