/// <reference types="vite/client" />
import type { DlsiteClientApi } from '../shared/types';

declare global {
  interface Window {
    dlsiteApi: DlsiteClientApi;
  }

  namespace JSX {
    interface IntrinsicElements {
      webview: React.DetailedHTMLProps<React.HTMLAttributes<HTMLElement>, HTMLElement> & {
        src?: string;
        partition?: string;
        allowpopups?: string;
      };
    }
  }
}

export {};
