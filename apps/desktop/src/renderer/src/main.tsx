import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './App';
import '@pos/ui/styles.css';
import './caja.css';

// Colores y tipografía salen de @pos/ui. index.html conserva los tamaños para el dedo de las pantallas en HTML simple.

const root = document.getElementById('root');
if (!root) throw new Error('Falta #root en index.html');

createRoot(root).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
