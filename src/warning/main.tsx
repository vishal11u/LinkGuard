import { createRoot } from 'react-dom/client';
import '../index.css';
import { getSettings } from '../engine/storage';
import { applyDocumentTheme, LinkGuardTheme, subscribeSystemTheme } from '../engine/theme';
import { StandaloneWarningPage } from './WarningView';

let activeTheme: LinkGuardTheme = 'system';
applyDocumentTheme(activeTheme);

void getSettings().then((s) => {
  activeTheme = s.theme;
  applyDocumentTheme(activeTheme);
});

subscribeSystemTheme(() => {
  if (activeTheme === 'system') {
    applyDocumentTheme('system');
  }
});

if (typeof chrome !== 'undefined' && chrome.storage?.onChanged) {
  chrome.storage.onChanged.addListener((changes, area) => {
    if (area === 'local' && changes.lg_settings?.newValue) {
      const next = changes.lg_settings.newValue as { theme?: LinkGuardTheme };
      if (next.theme === 'light' || next.theme === 'dark' || next.theme === 'system') {
        activeTheme = next.theme;
        applyDocumentTheme(activeTheme);
      }
    }
  });
}

createRoot(document.getElementById('root')!).render(<StandaloneWarningPage />);
