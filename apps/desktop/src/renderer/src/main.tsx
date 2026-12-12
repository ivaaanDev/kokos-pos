import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './App';

// Sin hoja de estilos todavía: los colores y la tipografía solo salen de los tokens de @pos/ui (B2).

const root = document.getElementById('root');
if (!root) throw new Error('Falta #root en index.html');

createRoot(root).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
