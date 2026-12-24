import { mkdirSync } from 'node:fs';
import { createRequire } from 'node:module';

const { chromium } = createRequire(new URL('../../apps/www/package.json', import.meta.url))(
  'playwright-core'
);
/** Where the probes save their screenshots; the .py files compare them. */
export const out = process.env.PROBE_OUT ?? '/tmp/glass-backdrop';
mkdirSync(out, { recursive: true });
export const launch = () =>
  chromium.launch({
    executablePath: process.env.PUI_CHROMIUM_EXECUTABLE ?? '/usr/bin/google-chrome',
    args: [
      '--no-sandbox',
      '--use-gl=angle',
      '--use-angle=swiftshader',
      '--enable-unsafe-swiftshader',
      '--ignore-gpu-blocklist',
      '--force-color-profile=srgb',
    ],
  });
