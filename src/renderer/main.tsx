import React from 'react';
import ReactDOM from 'react-dom/client';
import App from './App';
import { AudioPlayerProvider } from './AudioPlayerContext';
import { I18nProvider } from './i18n';
import { MediaViewerWindow } from './MediaViewerWindow';
import { SubtitleOverlayWindow } from './SubtitleOverlayWindow';
import './styles.css';
import './dark-theme.css';

function resolveTheme(pref: string | null): 'light' | 'dark' {
  if (pref === 'dark') return 'dark';
  if (pref === 'system') {
    return window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches
      ? 'dark'
      : 'light';
  }
  return 'light';
}

function syncThemeFromStorage(): void {
  try {
    const pref = localStorage.getItem('dlbox_theme_pref') || 'light';
    document.documentElement.dataset.theme = resolveTheme(pref);
  } catch {
    // ignore
  }
}

const hash = window.location.hash || '';
const isMediaViewer = hash.startsWith('#media-viewer');
const isSubtitleOverlay = hash.startsWith('#subtitle-overlay');

syncThemeFromStorage();
window.addEventListener('storage', (e) => {
  if (e.key === 'dlbox_theme_pref') {
    syncThemeFromStorage();
  }
});
// Only directly flip DOM on OS color-scheme change in secondary windows; main window animates via App.tsx
if ((isMediaViewer || isSubtitleOverlay) && window.matchMedia) {
  window.matchMedia('(prefers-color-scheme: dark)').addEventListener('change', () => {
    syncThemeFromStorage();
  });
}

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <I18nProvider>
      {isMediaViewer ? (
        <MediaViewerWindow />
      ) : isSubtitleOverlay ? (
        <SubtitleOverlayWindow />
      ) : (
        <AudioPlayerProvider>
          <App />
        </AudioPlayerProvider>
      )}
    </I18nProvider>
  </React.StrictMode>
);
