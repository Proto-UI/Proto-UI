import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

export default defineConfig({
  plugins: [react()],
  // The generated source imports support files from the linked compiler, which would
  // otherwise bring that checkout's own React into the bundle next to this project's.
  resolve: { dedupe: ['react', 'react-dom'] },
});
