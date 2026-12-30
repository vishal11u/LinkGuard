import { createRoot } from 'react-dom/client';
import '../index.css';
import { getSettings } from '../engine/storage';
import { applyDocumentTheme } from '../engine/theme';
import { PopupApp } from './PopupApp';

void getSettings().then((s) => {
  applyDocumentTheme(s.theme);
});

createRoot(document.getElementById('root')!).render(
  <PopupApp isStandaloneExtension />
);
