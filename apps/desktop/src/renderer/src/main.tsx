import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './App';

// Sin hoja de estilos todavía: index.html solo trae tamaños para el dedo; colores y tipografía salen de @pos/ui (B2).

const root = document.getElementById('root');
if (!root) throw new Error('Falta #root en index.html');

createRoot(root).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
