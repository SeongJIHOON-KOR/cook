import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './App';
import { startSync } from './sync/service';
import './styles.css';

// 브라우저가 저장 공간을 임의로 비우지 않도록 요청한다(지원하는 경우).
navigator.storage?.persist?.().catch(() => undefined);
startSync();

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
