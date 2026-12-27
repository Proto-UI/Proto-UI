import { build } from 'esbuild';
import { afterAll, beforeAll } from 'vitest';
import type { definePrototype, tw } from '@proto.ui/core';
import type { AdaptToWebComponent } from '../../src';
import type { hasOwnedSplitZeroOpacity } from '../../src/shadow-split-effects';
import { launchBrowser } from '../../../../../apps/www/test/helpers/browser-harness';

export type SelectorOpacityFixture = {
  snapshot(): unknown;
  leave: ({ delay: string } & Record<string, unknown>) | null;
  withdrawForeign(): void;
  dispose(): Promise<unknown>;
};

export type SelectorOpacityWindow = Window & {
  Closeout: {
    adapt: typeof AdaptToWebComponent;
    define: typeof definePrototype;
    tw: typeof tw;
    ownsSplitZeroOpacity: typeof hasOwnedSplitZeroOpacity;
  };
  selectorOpacity: SelectorOpacityFixture;
};

export function useShadowBrowserHarness(extraExports = '') {
  let browser!: Awaited<ReturnType<typeof launchBrowser>>;
  let script = '';

  beforeAll(async () => {
    const result = await build({
      stdin: {
        contents: `
          ${extraExports}
          export { sampleWebComponentScopeTargets as sample } from './packages/adapters/web-component/src/focus-scope-targets';
          export { createShadowColorSchemeEnvironmentOwner as createEnvironment } from './packages/adapters/web-component/src/shadow-color-scheme-environment';
          export { createWebComponentPortalMount as createPortal } from './packages/adapters/web-component/src/portal-mount';
          export { registerWebPortalDestination } from '@proto.ui/adapter-base';
          export { createShadowSplitEffectsPort as createSplitEffects, hasOwnedSplitZeroOpacity as ownsSplitZeroOpacity } from './packages/adapters/web-component/src/shadow-split-effects';
          export { AdaptToWebComponent as adapt } from './packages/adapters/web-component/src/adapt';
          export { getLogicalParent, getProtoParent } from './packages/adapters/web-component/src/platform/instance-tree';
          export { definePrototype as define, tw } from '@proto.ui/core';
          export { definePrototype as author, asAccessible as authorAccessible, asFocusable as authorFocusable, asTrigger as authorTrigger } from '@proto.ui/core/authoring';
          export { createRootStyleEffect, lowerRootStyleTokens, resolveRootStyleEntry } from '@proto.ui/core/internal';
          export { asTextControl, asFocusEntry, asFocusScope, asFocusable, asOverlay } from '@proto.ui/hooks';
          export { declareTextControl } from '@proto.ui/module-text-control';
        `,
        resolveDir: process.cwd(),
        loader: 'ts',
      },
      bundle: true,
      write: false,
      format: 'iife',
      globalName: 'Closeout',
      platform: 'browser',
      tsconfig: 'tsconfig.json',
    });
    script = result.outputFiles[0].text;
    browser = await launchBrowser();
  }, 30_000);

  afterAll(async () => {
    await browser?.close();
  });

  return {
    get browser() {
      return browser;
    },
    get script() {
      return script;
    },
  };
}
