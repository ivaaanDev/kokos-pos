import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

// Galería para revisar los componentes contra Figma: `npm run gallery -w @pos/ui`. No sale en la caja ni en el monitor.
export default defineConfig({
  root: 'src/gallery',
  plugins: [react()],
});
