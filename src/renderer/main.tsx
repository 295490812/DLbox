import React from 'react';
import ReactDOM from 'react-dom/client';
import App from './App';
import { AudioPlayerProvider } from './AudioPlayerContext';
import { MediaViewerWindow } from './MediaViewerWindow';
import { SubtitleOverlayWindow } from './SubtitleOverlayWindow';
import './styles.css';

const hash = window.location.hash || '';
const isMediaViewer = hash.startsWith('#media-viewer');
const isSubtitleOverlay = hash.startsWith('#subtitle-overlay');

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    {isMediaViewer ? (
      <MediaViewerWindow />
    ) : isSubtitleOverlay ? (
      <SubtitleOverlayWindow />
    ) : (
      <AudioPlayerProvider>
        <App />
      </AudioPlayerProvider>
    )}
  </React.StrictMode>
);
