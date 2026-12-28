import { createRoot } from 'react-dom/client';
import '../index.css';
import { StandaloneWarningPage } from './WarningView';

createRoot(document.getElementById('root')!).render(<StandaloneWarningPage />);
