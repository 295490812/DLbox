import React, { useState } from 'react';
import { Eye, EyeOff, Loader2, X } from 'lucide-react';
import type { OAuthProvider } from '../shared/types';

const OAUTH_PROVIDERS: { id: OAuthProvider; label: string; badge: string; accent: string }[] = [
  { id: 'google', label: '用 Google 登录', badge: 'G', accent: '#ea4335' },
  { id: 'twitter', label: '用 X 登录', badge: 'X', accent: '#111827' },
  { id: 'amazon', label: '用 Amazon 登录', badge: 'a', accent: '#ff9900' },
  { id: 'line-v2', label: '用 LINE 登录', badge: 'L', accent: '#06c755' },
  { id: 'yahoo', label: '用 Yahoo! JAPAN ID 登录', badge: 'Y!', accent: '#ff0033' },
  { id: 'facebook', label: '用 Facebook 登录', badge: 'f', accent: '#1877f2' },
  { id: 'mixi', label: '用 mixi 登录', badge: 'm', accent: '#d1ad5a' }
];

export default function LoginGate() {
  const [loginId, setLoginId] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [rememberMe, setRememberMe] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!loginId.trim() || !password) {
      setErrorMsg('请输入登录 ID 和密码');
      return;
    }
    setErrorMsg('');
    setSubmitting(true);
    try {
      const res = await window.dlsiteApi.loginWithPassword(loginId.trim(), password);
      if (!res.ok) {
        setErrorMsg(res.message);
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : String(err));
    } finally {
      setSubmitting(false);
    }
  };

  const handleOAuth = async (provider: OAuthProvider) => {
    setErrorMsg('');
    setSubmitting(true);
    try {
      const res = await window.dlsiteApi.loginWithProvider(provider);
      if (!res.ok && res.message) {
        setErrorMsg(res.message);
      }
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="native-login-window">
      {/* Minimal frameless drag header */}
      <div className="native-login-topbar">
        <div className="native-login-logo">
          <span className="native-login-mark" />
          <span>DLsite</span>
        </div>
        <button
          className="native-login-close"
          onClick={() => window.dlsiteApi.closeCurrentWindow()}
          title="关闭"
        >
          <X size={16} />
        </button>
      </div>

      {/* Main Steam-style two-column native login form */}
      <div className="native-login-grid">
        <form className="native-login-left" onSubmit={handleSubmit}>
          <div className="native-field">
            <label className="native-label" htmlFor="dlsite-login-id">
              登录 ID
            </label>
            <input
              id="dlsite-login-id"
              className="native-input"
              type="text"
              autoFocus
              autoComplete="username"
              value={loginId}
              onChange={(e) => setLoginId(e.target.value)}
              disabled={submitting}
            />
          </div>

          <div className="native-field">
            <label className="native-label" htmlFor="dlsite-password">
              密码
            </label>
            <div className="native-password-wrap">
              <input
                id="dlsite-password"
                className="native-input native-password-input"
                type={showPassword ? 'text' : 'password'}
                autoComplete="current-password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                disabled={submitting}
              />
              <button
                type="button"
                className="native-eye-btn"
                onClick={() => setShowPassword((v) => !v)}
                tabIndex={-1}
                title={showPassword ? '隐藏密码' : '显示密码'}
              >
                {showPassword ? <EyeOff size={16} /> : <Eye size={16} />}
              </button>
            </div>
          </div>

          <label className="native-remember">
            <input
              type="checkbox"
              checked={rememberMe}
              onChange={(e) => setRememberMe(e.target.checked)}
              disabled={submitting}
            />
            <span>记住我</span>
          </label>

          <button type="submit" className="native-submit-btn" disabled={submitting}>
            {submitting ? (
              <>
                <Loader2 size={16} className="spin" /> 正在登录...
              </>
            ) : (
              '登录'
            )}
          </button>

          {errorMsg && <div className="native-login-error">{errorMsg}</div>}

          <div className="native-login-links">
            <button
              type="button"
              className="native-link-btn"
              onClick={() => window.dlsiteApi.openExternal('https://login.dlsite.com/password/forgot')}
            >
              忘记登录 ID 或密码？
            </button>
            <button
              type="button"
              className="native-link-btn"
              onClick={() => window.dlsiteApi.openExternal('https://login.dlsite.com/register')}
            >
              注册账号
            </button>
            <button
              type="button"
              className="native-link-btn accent"
              onClick={() => window.dlsiteApi.enterMainApp(false)}
            >
              离线进入
            </button>
          </div>
        </form>

        <div className="native-login-right">
          <div className="native-oauth-heading">通过其他服务登录</div>
          <div className="native-oauth-list">
            {OAUTH_PROVIDERS.map((p) => (
              <button
                key={p.id}
                type="button"
                className="native-oauth-btn"
                disabled={submitting}
                onClick={() => handleOAuth(p.id)}
              >
                <span className="native-oauth-badge" style={{ color: p.accent }}>
                  {p.badge}
                </span>
                <span>{p.label}</span>
              </button>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}
