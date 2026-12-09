import { defineConfig } from '@proto.ui/app';

export default defineConfig({
  target: 'react',
  // The React this template installs. From 19.2 on, generated components use React's own
  // retained-instance hooks instead of the 18.3–19.1 shims.
  minimumReact: '19.2',
  // The options file of the application's source, so that a Prototype resolves an import
  // the way the editor does.
  project: 'tsconfig.app.json',
  host: { dev: 'vite' },
});
