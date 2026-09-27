// Совместимость antd 5 с React 19 (статические message/modal/notification) — до antd.
import '@ant-design/v5-patch-for-react-19';
import '@refinedev/antd/dist/reset.css';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './App.tsx';
import { installCspShims, readCspNonce } from './csp.ts';
import { installStaleBuildReload } from './stale-build.ts';

// После деплоя старая вкладка не найдёт ленивые чанки прошлой сборки — перезагрузка.
installStaleBuildReload();

// Шимы CSP — до первого рендера: antd вставляет <style> уже при монтировании (src/csp.ts).
const cspNonce = readCspNonce();
if (cspNonce !== undefined) {
  installCspShims(document, cspNonce);
}

const container = document.getElementById('root');
if (!container) {
  throw new Error('index.html: нет #root');
}
createRoot(container).render(
  <StrictMode>
    <App cspNonce={cspNonce} />
  </StrictMode>,
);
