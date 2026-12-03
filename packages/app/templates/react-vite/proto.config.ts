import { defineConfig } from '@proto.ui/app';

export default defineConfig({
  target: 'react',
  // The options file of the application's source, so that a Prototype resolves an import
  // the way the editor does.
  project: 'tsconfig.app.json',
  host: { dev: 'vite' },
});
