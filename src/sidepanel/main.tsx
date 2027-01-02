import { createRoot } from 'react-dom/client';
import '../index.css';
import { loadStoredApiBaseUrl } from '../engine/aiClient';
import { getSettings } from '../engine/storage';
import { applyDocumentTheme } from '../engine/theme';
import { PopupApp } from '../popup/PopupApp';

void loadStoredApiBaseUrl();
void getSettings().then((s) => {
  applyDocumentTheme(s.theme);
});

createRoot(document.getElementById('root')!).render(
  <PopupApp isStandaloneExtension mode="sidepanel" />
);
