import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath, pathToFileURL } from 'node:url';

import { beforeAll, describe, expect, it } from 'vitest';

import { COMPONENT_REGISTRY } from '../src/registry/components';
import { renderHostIndex, renderRootIndex } from '../src/services/codegen';

const TEST_DIR = path.dirname(fileURLToPath(import.meta.url));
const CLI_DIR = path.resolve(TEST_DIR, '..');
const BIN_PATH = path.join(CLI_DIR, 'bin/proto-ui.js');
let cliVersion = '';

beforeAll(async () => {
  const manifest = JSON.parse(await fs.readFile(path.join(CLI_DIR, 'package.json'), 'utf8'));
  cliVersion = manifest.version;

  // bin/proto-ui.js imports ../dist/index.js, so the cli must be compiled
  // before any spawnSync call below. building unconditionally here keeps
  // the test hermetic — `pnpm -s test` from the repo root works even when
  // no one has run `pnpm --filter @proto.ui/cli build` first.
  const result = spawnSync('npm', ['run', 'build'], {
    cwd: CLI_DIR,
    encoding: 'utf8',
    stdio: 'pipe',
    shell: process.platform === 'win32',
  });
  if (result.status !== 0) {
    throw new Error(
      `Failed to build @proto.ui/cli before tests:\n${result.stdout}\n${result.stderr}`
    );
  }
}, 120_000);

function runCli(cwd: string, args: string[]) {
  return spawnSync('node', [BIN_PATH, ...args], {
    cwd,
    encoding: 'utf8',
  });
}

async function createTempProject(name: string, packageJson: Record<string, unknown>) {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), `${name}-`));
  await fs.writeFile(
    path.join(dir, 'package.json'),
    `${JSON.stringify(packageJson, null, 2)}\n`,
    'utf8'
  );
  return dir;
}

describe('@proto.ui/cli', () => {
  it.each(['duostrap', 'liquid-glass'])(
    'rejects private %s Surface before planning an install or writing a facade',
    async (family) => {
      const dir = await createTempProject('private-surface', {
        name: 'private-surface-consumer',
        dependencies: { react: '^19.0.0', 'react-dom': '^19.0.0' },
      });
      try {
        await fs.mkdir(path.join(dir, 'proto-ui'));
        const configPath = path.join(dir, 'proto-ui/config.json');
        const originalConfig = JSON.stringify({
          version: 1,
          rootDir: 'proto-ui',
          stylesDir: 'src/styles',
          styles: { enabled: false, preset: null },
          adapters: {},
          components: {},
        });
        await fs.writeFile(configPath, originalConfig);
        const result = runCli(dir, [
          'add',
          'react',
          `${family}-surface`,
          '--no-install',
          '--no-interactive',
        ]);
        expect(result.status).not.toBe(0);
        // Private family surfaces are workspace-source-only: the CLI must
        // refuse before registry planning, install or facade output.
        expect(result.stderr).toContain(
          `${family}-surface is workspace-source-only; installed-consumer add is unsupported`
        );
        expect(result.stdout).not.toContain('npm install');
        expect(result.stdout).not.toContain('generated');
        expect(await fs.readFile(configPath, 'utf8')).toBe(originalConfig);
        await expect(fs.access(path.join(dir, 'proto-ui/components'))).rejects.toThrow();
      } finally {
        await fs.rm(dir, { recursive: true, force: true });
      }
    }
  );

  it('keeps the deferred Brutalist Tooltip family out of proto-ui add', () => {
    expect(COMPONENT_REGISTRY).not.toHaveProperty('brutalist-tooltip');
  });

  it('keeps the public Brutalist Checkbox family out of proto-ui add', () => {
    expect(COMPONENT_REGISTRY).not.toHaveProperty('brutalist-checkbox');
  });

  it('pins official packages to the exact built CLI release train', () => {
    const moduleUrl = pathToFileURL(
      path.join(CLI_DIR, 'dist', 'services', 'package-manager.js')
    ).href;
    const script = `
      import {
        CLI_RELEASE_VERSION,
        formatInstallCommand,
        toExactProtoUiInstallSpec,
      } from ${JSON.stringify(moduleUrl)};
      console.log(JSON.stringify({
        version: CLI_RELEASE_VERSION,
        proto: toExactProtoUiInstallSpec('@proto.ui/adapter-react'),
        external: toExactProtoUiInstallSpec('react'),
        npm: formatInstallCommand('npm', ['@proto.ui/adapter-react@${cliVersion}'], { exact: true }),
        pnpm: formatInstallCommand('pnpm', ['@proto.ui/adapter-react@${cliVersion}'], { exact: true }),
        yarn: formatInstallCommand('yarn', ['@proto.ui/adapter-react@${cliVersion}'], { exact: true }),
      }));
    `;
    const result = spawnSync('node', ['--input-type=module', '--eval', script], {
      encoding: 'utf8',
    });

    expect(result.status).toBe(0);
    expect(JSON.parse(result.stdout)).toEqual({
      version: cliVersion,
      proto: `@proto.ui/adapter-react@${cliVersion}`,
      external: 'react',
      npm: `npm install --save --save-exact @proto.ui/adapter-react@${cliVersion}`,
      pnpm: `pnpm add --save-exact @proto.ui/adapter-react@${cliVersion}`,
      yarn: `yarn add --exact @proto.ui/adapter-react@${cliVersion}`,
    });
  });

  it('keeps installation packages separate from family import paths', () => {
    for (const entry of Object.values(COMPONENT_REGISTRY)) {
      expect(entry.importPath).toBe(
        `${entry.packageName}/${entry.id.replace(/^(?:base|shadcn|brutalist|duostrap|liquid-glass)-/, '')}`
      );
      expect(entry.importPath).not.toBe(entry.packageName);
    }
  });
  it('registers Shadcn Input as a direct package component on every Web adapter', () => {
    const input = COMPONENT_REGISTRY['shadcn-input'];
    expect(input).toMatchObject({
      packageName: '@proto.ui/prototypes-shadcn',
      importPath: '@proto.ui/prototypes-shadcn/input',
      stylePreset: 'shadcn',
      items: [
        {
          prototypeImport: 'shadcnInputRoot',
          reactExport: 'ShadcnInputRoot',
          elementName: 'proto-ui-shadcn-input',
        },
      ],
    });
    for (const adapter of ['react', 'vue', 'vue2', 'wc'] as const) {
      const source = renderHostIndex(adapter, ['shadcn-input']);
      expect(source).toContain('@proto.ui/prototypes-shadcn/input');
      expect(source).toContain('ShadcnInputRoot');
      if (adapter === 'wc') expect(source).toContain('proto-ui-shadcn-input');
    }
  });

  it('registers the promoted Brutalist families and both Textarea projections', () => {
    const brutalistIds = Object.keys(COMPONENT_REGISTRY)
      .filter((id) => id.startsWith('brutalist-'))
      .sort();
    expect(brutalistIds).toEqual([
      'brutalist-accordion',
      'brutalist-async-region',
      'brutalist-badge',
      'brutalist-button',
      'brutalist-card',
      'brutalist-collapsible',
      'brutalist-dialog',
      'brutalist-dropdown',
      'brutalist-hover-card',
      'brutalist-image',
      'brutalist-input',
      'brutalist-label',
      'brutalist-live-region',
      'brutalist-radio-group',
      'brutalist-scroll-area',
      'brutalist-select',
      'brutalist-separator',
      'brutalist-skeleton',
      'brutalist-spinner',
      'brutalist-surface',
      'brutalist-switch',
      'brutalist-table',
      'brutalist-tabs',
      'brutalist-text',
      'brutalist-textarea',
      'brutalist-toggle',
      'brutalist-transition',
    ]);
    expect(COMPONENT_REGISTRY['brutalist-badge']).toMatchObject({
      packageName: '@proto.ui/prototypes-brutalist',
      importPath: '@proto.ui/prototypes-brutalist/badge',
      stylePreset: 'brutalist',
      items: [
        {
          prototypeImport: 'brutalistBadgeRoot',
          reactExport: 'BrutalistBadgeRoot',
          elementName: 'proto-ui-brutalist-badge',
        },
      ],
    });
    expect(COMPONENT_REGISTRY['brutalist-card']).toMatchObject({
      packageName: '@proto.ui/prototypes-brutalist',
      importPath: '@proto.ui/prototypes-brutalist/card',
      stylePreset: 'brutalist',
      items: [
        {
          prototypeImport: 'brutalistCardRoot',
          reactExport: 'BrutalistCardRoot',
          elementName: 'proto-ui-brutalist-card-root',
        },
        {
          prototypeImport: 'brutalistCardHeader',
          reactExport: 'BrutalistCardHeader',
          elementName: 'proto-ui-brutalist-card-header',
        },
        {
          prototypeImport: 'brutalistCardContent',
          reactExport: 'BrutalistCardContent',
          elementName: 'proto-ui-brutalist-card-content',
        },
        {
          prototypeImport: 'brutalistCardFooter',
          reactExport: 'BrutalistCardFooter',
          elementName: 'proto-ui-brutalist-card-footer',
        },
      ],
    });
    expect(COMPONENT_REGISTRY['base-textarea']).toMatchObject({
      packageName: '@proto.ui/prototypes-base',
      importPath: '@proto.ui/prototypes-base/textarea',
      stylePreset: null,
      items: [
        {
          prototypeImport: 'textareaRoot',
          reactExport: 'BaseTextareaRoot',
          elementName: 'proto-ui-base-textarea',
        },
      ],
    });
    expect(COMPONENT_REGISTRY['brutalist-textarea']).toMatchObject({
      packageName: '@proto.ui/prototypes-brutalist',
      importPath: '@proto.ui/prototypes-brutalist/textarea',
      stylePreset: 'brutalist',
      items: [
        {
          prototypeImport: 'brutalistTextareaRoot',
          reactExport: 'BrutalistTextareaRoot',
          elementName: 'proto-ui-brutalist-textarea',
        },
      ],
    });

    const react = renderHostIndex('react', ['base-textarea', 'brutalist-textarea']);
    expect(react).toContain('import { textareaRoot } from "@proto.ui/prototypes-base/textarea";');
    expect(react).toContain(
      'import { brutalistTextareaRoot } from "@proto.ui/prototypes-brutalist/textarea";'
    );
    expect(react).toContain('export const BaseTextareaRoot = adapt(textareaRoot);');
    expect(react).toContain('export const BrutalistTextareaRoot = adapt(brutalistTextareaRoot);');

    for (const adapter of ['react', 'vue', 'vue2', 'wc'] as const) {
      const source = renderHostIndex(adapter, brutalistIds);
      for (const id of brutalistIds) {
        const entry = COMPONENT_REGISTRY[id];
        expect(source).toContain(entry.importPath);
        for (const item of entry.items) {
          expect(source).toContain(item.prototypeImport);
          const exportName =
            adapter === 'react'
              ? item.reactExport
              : adapter === 'vue' || adapter === 'vue2'
                ? item.vueExport
                : item.wcExport;
          expect(source).toContain(exportName);
        }
      }
    }
  });

  it('registers the exact Shadcn Radio Group parts without injecting an Indicator', () => {
    const entry = COMPONENT_REGISTRY['shadcn-radio-group'];
    expect(entry).toMatchObject({
      packageName: '@proto.ui/prototypes-shadcn',
      importPath: '@proto.ui/prototypes-shadcn/radio-group',
      stylePreset: 'shadcn',
      items: [
        { prototypeImport: 'shadcnRadioGroupRoot', reactExport: 'ShadcnRadioGroupRoot' },
        { prototypeImport: 'shadcnRadioGroupItem', reactExport: 'ShadcnRadioGroupItem' },
        {
          prototypeImport: 'shadcnRadioGroupIndicator',
          reactExport: 'ShadcnRadioGroupIndicator',
        },
      ],
    });
    expect(entry.items).toHaveLength(3);
    expect(entry.preset).toBeUndefined();

    for (const adapter of ['react', 'vue', 'vue2', 'wc'] as const) {
      const source = renderHostIndex(adapter, ['shadcn-radio-group']);
      expect(source).toContain('from "@proto.ui/prototypes-shadcn/radio-group"');
      for (const part of entry.items) expect(source).toContain(part.prototypeImport);
      expect(source).not.toContain('default-indicator');
    }
  });

  it('registers the exact shadcn Scroll Area family facade', () => {
    expect(COMPONENT_REGISTRY['shadcn-scroll-area']).toMatchObject({
      packageName: '@proto.ui/prototypes-shadcn',
      importPath: '@proto.ui/prototypes-shadcn/scroll-area',
      stylePreset: 'shadcn',
      items: [
        { prototypeImport: 'shadcnScrollAreaRoot', reactExport: 'ShadcnScrollAreaRoot' },
        {
          prototypeImport: 'shadcnScrollAreaViewport',
          reactExport: 'ShadcnScrollAreaViewport',
        },
        {
          prototypeImport: 'shadcnScrollAreaScrollbar',
          reactExport: 'ShadcnScrollAreaScrollbar',
        },
        { prototypeImport: 'shadcnScrollAreaThumb', reactExport: 'ShadcnScrollAreaThumb' },
      ],
    });

    for (const adapter of ['react', 'vue', 'wc'] as const) {
      const source = renderHostIndex(adapter, ['shadcn-scroll-area']);
      expect(source).toContain('from "@proto.ui/prototypes-shadcn/scroll-area"');
      for (const prototypeImport of [
        'shadcnScrollAreaRoot',
        'shadcnScrollAreaViewport',
        'shadcnScrollAreaScrollbar',
        'shadcnScrollAreaThumb',
      ]) {
        expect(source).toContain(prototypeImport);
      }
    }
  });

  it('materializes the Base Image facade for each supported Web adapter', () => {
    expect(COMPONENT_REGISTRY['base-image']).toMatchObject({
      packageName: '@proto.ui/prototypes-base',
      importPath: '@proto.ui/prototypes-base/image',
      stylePreset: null,
      items: [
        {
          prototypeImport: 'imageRoot',
          reactExport: 'BaseImageRoot',
          vueExport: 'BaseImageRoot',
          wcExport: 'BaseImageRootElement',
          elementName: 'proto-ui-base-image',
        },
      ],
    });

    for (const host of ['react', 'vue', 'vue2', 'wc'] as const) {
      const source = renderHostIndex(host, ['base-image']);
      expect(source).toContain('import { imageRoot } from "@proto.ui/prototypes-base/image";');
      expect(source).toContain(
        host === 'wc'
          ? 'export const BaseImageRootElement = AdaptToWebComponent(imageRoot, { registerAs: "proto-ui-base-image" });'
          : 'export const BaseImageRoot = adapt(imageRoot);'
      );
    }

    const root = renderRootIndex({
      react: ['base-image'],
      vue: ['base-image'],
      vue2: ['base-image'],
      wc: ['base-image'],
    });
    expect(root).toContain('export { BaseImageRoot as ReactBaseImageRoot } from "./react";');
    expect(root).toContain('export { BaseImageRoot as VueBaseImageRoot } from "./vue";');
    expect(root).toContain('export { BaseImageRoot as Vue2BaseImageRoot } from "./vue2";');
    expect(root).toContain('export { BaseImageRootElement } from "./wc";');
  });

  it('materializes the Base Table compound facade for each supported Web adapter', () => {
    expect(COMPONENT_REGISTRY['base-table']).toMatchObject({
      packageName: '@proto.ui/prototypes-base',
      importPath: '@proto.ui/prototypes-base/table',
      stylePreset: null,
      items: [
        {
          prototypeImport: 'tableRoot',
          reactExport: 'BaseTableRoot',
          vueExport: 'BaseTableRoot',
          wcExport: 'BaseTableRootElement',
          elementName: 'proto-ui-base-table-root',
        },
        {
          prototypeImport: 'tableCaption',
          reactExport: 'BaseTableCaption',
          vueExport: 'BaseTableCaption',
          wcExport: 'BaseTableCaptionElement',
          elementName: 'proto-ui-base-table-caption',
        },
        {
          prototypeImport: 'tableRow',
          reactExport: 'BaseTableRow',
          vueExport: 'BaseTableRow',
          wcExport: 'BaseTableRowElement',
          elementName: 'proto-ui-base-table-row',
        },
        {
          prototypeImport: 'tableHeaderCell',
          reactExport: 'BaseTableHeaderCell',
          vueExport: 'BaseTableHeaderCell',
          wcExport: 'BaseTableHeaderCellElement',
          elementName: 'proto-ui-base-table-header-cell',
        },
        {
          prototypeImport: 'tableCell',
          reactExport: 'BaseTableCell',
          vueExport: 'BaseTableCell',
          wcExport: 'BaseTableCellElement',
          elementName: 'proto-ui-base-table-cell',
        },
      ],
    });

    for (const host of ['react', 'vue', 'vue2', 'wc'] as const) {
      const source = renderHostIndex(host, ['base-table']);
      expect(source).toContain('from "@proto.ui/prototypes-base/table"');
      for (const prototypeImport of [
        'tableRoot',
        'tableCaption',
        'tableRow',
        'tableHeaderCell',
        'tableCell',
      ]) {
        expect(source).toContain(prototypeImport);
      }
    }
  });

  it('registers the exact shadcn Tooltip family facade', () => {
    expect(COMPONENT_REGISTRY['shadcn-tooltip']).toMatchObject({
      packageName: '@proto.ui/prototypes-shadcn',
      importPath: '@proto.ui/prototypes-shadcn/tooltip',
      stylePreset: 'shadcn',
      items: [
        { prototypeImport: 'shadcnTooltipGroup', reactExport: 'ShadcnTooltipGroup' },
        { prototypeImport: 'shadcnTooltipRoot', reactExport: 'ShadcnTooltipRoot' },
        { prototypeImport: 'shadcnTooltipTrigger', reactExport: 'ShadcnTooltipTrigger' },
        { prototypeImport: 'shadcnTooltipContent', reactExport: 'ShadcnTooltipContent' },
      ],
    });

    for (const adapter of ['react', 'vue', 'vue2', 'wc'] as const) {
      const source = renderHostIndex(adapter, ['shadcn-tooltip']);
      expect(source).toContain('from "@proto.ui/prototypes-shadcn/tooltip"');
      for (const prototypeImport of [
        'shadcnTooltipGroup',
        'shadcnTooltipRoot',
        'shadcnTooltipTrigger',
        'shadcnTooltipContent',
      ]) {
        expect(source).toContain(prototypeImport);
      }
    }
  });

  it('registers the Base Radio Group compound facade', () => {
    expect(COMPONENT_REGISTRY['base-radio-group']).toMatchObject({
      packageName: '@proto.ui/prototypes-base',
      importPath: '@proto.ui/prototypes-base/radio-group',
      stylePreset: null,
      items: [
        {
          prototypeImport: 'radioGroupRoot',
          reactExport: 'BaseRadioGroupRoot',
          vueExport: 'BaseRadioGroupRoot',
          wcExport: 'BaseRadioGroupRootElement',
          elementName: 'proto-ui-base-radio-group-root',
        },
        {
          prototypeImport: 'radioGroupItem',
          reactExport: 'BaseRadioGroupItem',
          vueExport: 'BaseRadioGroupItem',
          wcExport: 'BaseRadioGroupItemElement',
          elementName: 'proto-ui-base-radio-group-item',
        },
        {
          prototypeImport: 'radioGroupIndicator',
          reactExport: 'BaseRadioGroupIndicator',
          vueExport: 'BaseRadioGroupIndicator',
          wcExport: 'BaseRadioGroupIndicatorElement',
          elementName: 'proto-ui-base-radio-group-indicator',
        },
      ],
    });
  });

  it('registers Base Live Region and Async Region public facades', () => {
    expect(COMPONENT_REGISTRY['base-live-region']).toMatchObject({
      packageName: '@proto.ui/prototypes-base',
      importPath: '@proto.ui/prototypes-base/live-region',
      stylePreset: null,
      items: [
        {
          prototypeImport: 'liveRegionRoot',
          reactExport: 'BaseLiveRegionRoot',
          vueExport: 'BaseLiveRegionRoot',
          wcExport: 'BaseLiveRegionRootElement',
          elementName: 'proto-ui-base-live-region',
        },
      ],
    });
    expect(COMPONENT_REGISTRY['base-async-region']).toMatchObject({
      packageName: '@proto.ui/prototypes-base',
      importPath: '@proto.ui/prototypes-base/async-region',
      stylePreset: null,
      items: [
        {
          prototypeImport: 'asyncRegionRoot',
          reactExport: 'BaseAsyncRegionRoot',
          vueExport: 'BaseAsyncRegionRoot',
          wcExport: 'BaseAsyncRegionRootElement',
          elementName: 'proto-ui-base-async-region',
        },
      ],
    });
  });

  it('materializes Base Live Region and Async Region facades for every adapter', () => {
    const componentIds = ['base-live-region', 'base-async-region'];

    for (const host of ['react', 'vue', 'vue2'] as const) {
      const source = renderHostIndex(host, componentIds);
      expect(source).toContain(
        'import { liveRegionRoot } from "@proto.ui/prototypes-base/live-region";'
      );
      expect(source).toContain(
        'import { asyncRegionRoot } from "@proto.ui/prototypes-base/async-region";'
      );
      expect(source).toContain('export const BaseLiveRegionRoot = adapt(liveRegionRoot);');
      expect(source).toContain('export const BaseAsyncRegionRoot = adapt(asyncRegionRoot);');
    }

    const wc = renderHostIndex('wc', componentIds);
    expect(wc).toContain(
      'export const BaseLiveRegionRootElement = AdaptToWebComponent(liveRegionRoot, { registerAs: "proto-ui-base-live-region" });'
    );
    expect(wc).toContain(
      'export const BaseAsyncRegionRootElement = AdaptToWebComponent(asyncRegionRoot, { registerAs: "proto-ui-base-async-region" });'
    );

    const root = renderRootIndex({
      react: componentIds,
      vue: componentIds,
      vue2: componentIds,
      wc: componentIds,
    });
    expect(root).toContain(
      `export { BaseLiveRegionRoot as ReactBaseLiveRegionRoot } from "./react";`
    );
    expect(root).toContain(
      `export { BaseAsyncRegionRoot as ReactBaseAsyncRegionRoot } from "./react";`
    );
    expect(root).toContain(`export { BaseLiveRegionRoot as VueBaseLiveRegionRoot } from "./vue";`);
    expect(root).toContain(
      `export { BaseLiveRegionRoot as Vue2BaseLiveRegionRoot } from "./vue2";`
    );
    expect(root).toContain(
      `export { BaseAsyncRegionRoot as VueBaseAsyncRegionRoot } from "./vue";`
    );
    expect(root).toContain(
      `export { BaseAsyncRegionRoot as Vue2BaseAsyncRegionRoot } from "./vue2";`
    );
    expect(root).toContain(`export { BaseLiveRegionRootElement } from "./wc";`);
    expect(root).toContain(`export { BaseAsyncRegionRootElement } from "./wc";`);
  });

  it('materializes the replaceable shadcn Switch Thumb preset for every adapter', () => {
    const react = renderHostIndex('react', ['shadcn-switch']);
    expect(react).toContain('export const ShadcnSwitchRoot = adapt(shadcnSwitchRoot);');
    expect(react).toContain('export const ShadcnSwitchThumb = adapt(shadcnSwitchThumb);');
    expect(react).toContain('export const ShadcnSwitch = React.forwardRef');
    expect(react).toContain('thumb === null || hasDirectDefaultPart');
    expect(react).toContain('const rootProps = ref == null ? props : { ...props, ref };');

    const vue = renderHostIndex('vue', ['shadcn-switch']);
    expect(vue).toContain('export const ShadcnSwitch = Vue.defineComponent({');
    expect(vue).toContain('const resolvedDefaultPart = slots.thumb');
    expect(vue).toContain('child.type === ShadcnSwitchThumb');

    const vue2 = renderHostIndex('vue2', ['shadcn-switch']);
    expect(vue2).toContain('import { createVue2Adapter } from "@proto.ui/adapter-vue2";');
    expect(vue2).toContain('extend: Vue.extend.bind(Vue)');
    expect(vue2).toContain('export const ShadcnSwitch = {');
    expect(vue2).toContain('child.componentOptions?.Ctor === ShadcnSwitchThumb');
    expect(vue2).toContain('this.$scopedSlots?.thumb?.() ?? this.$slots.thumb');
    expect(vue2).toContain('return h(ShadcnSwitchRoot, {');

    const wc = renderHostIndex('wc', ['shadcn-switch']);
    expect(wc).toContain('export class ShadcnSwitchElement extends ShadcnSwitchRootElement');
    expect(wc).toContain('!this.hasAttribute("data-pui-no-default-thumb")');
    expect(wc).toContain('document.createElement("proto-ui-shadcn-switch-thumb")');
    expect(wc.indexOf('ShadcnSwitchRootElement.prototype as unknown')).toBeLessThan(
      wc.indexOf('document.createElement("proto-ui-shadcn-switch-thumb")')
    );

    const root = renderRootIndex({
      react: ['shadcn-switch'],
      vue: ['shadcn-switch'],
      vue2: ['shadcn-switch'],
      wc: ['shadcn-switch'],
    });
    expect(root).toContain('ShadcnSwitch as ReactShadcnSwitch');
    expect(root).toContain('ShadcnSwitch as VueShadcnSwitch');
    expect(root).toContain('ShadcnSwitch as Vue2ShadcnSwitch');
    expect(root).toContain('export { ShadcnSwitchElement }');
  });

  it('materializes the replaceable Dialog Content CloseIcon preset while keeping raw parts', () => {
    const react = renderHostIndex('react', ['shadcn-dialog']);
    expect(react).toContain('export const ShadcnDialogContentRaw = adapt(shadcnDialogContent);');
    expect(react).toContain('export const ShadcnDialogCloseIcon = adapt(shadcnDialogCloseIcon);');
    expect(react).toContain('export const ShadcnDialogHeader = adapt(shadcnDialogHeader);');
    expect(react).toContain('export const ShadcnDialogFooter = adapt(shadcnDialogFooter);');
    expect(react).toContain('export const ShadcnDialogContent = React.forwardRef');
    expect(react).toContain('close === null || hasDirectDefaultPart');

    const vue = renderHostIndex('vue', ['shadcn-dialog']);
    expect(vue).toContain('const resolvedDefaultPart = slots.close');

    const vue2 = renderHostIndex('vue2', ['shadcn-dialog']);
    expect(vue2).toContain('this.$scopedSlots?.close?.() ?? this.$slots.close');
    expect(vue2).toContain('child.componentOptions?.Ctor === ShadcnDialogCloseIcon');

    const wc = renderHostIndex('wc', ['shadcn-dialog']);
    expect(wc).toContain(
      'export class ShadcnDialogContentElement extends ShadcnDialogContentRawElement'
    );
    expect(wc).toContain('!this.hasAttribute("data-pui-no-default-close")');
    expect(wc.indexOf('ShadcnDialogContentRawElement.prototype as unknown')).toBeLessThan(
      wc.indexOf('document.createElement("proto-ui-shadcn-dialog-close-icon")')
    );
  });

  it('prints the new help text', () => {
    const result = runCli(process.cwd(), ['--help']);
    expect(result.status).toBe(0);
    expect(result.stdout).toContain('proto-ui init');
    expect(result.stdout).toContain('proto-ui add <host> <component>');
    expect(result.stdout).toContain('Style commands');
    expect(result.stdout).toContain('proto-ui style --out ./src/styles/proto-ui-style.css');

    const addHelp = runCli(process.cwd(), ['add', '--help']);
    expect(addHelp.status).toBe(0);
    expect(addHelp.stdout).toContain('proto-ui add <host> <component>');
    expect(addHelp.stdout).toContain('proto-ui add vue2 shadcn-button');
    expect(addHelp.stdout).toContain('generates .ts facade files for TypeScript projects');
    expect(addHelp.stdout).toContain(
      'use --language js or --language ts to override detection explicitly'
    );
  });

  it('initializes proto-ui workspace and default style files', async () => {
    const cwd = await createTempProject('pui-cli-init', {
      name: 'pui-cli-init',
      private: true,
    });

    const result = runCli(cwd, ['init', '--no-interactive']);
    expect(result.status).toBe(0);

    await expect(fs.stat(path.join(cwd, 'proto-ui/config.json'))).resolves.toBeTruthy();
    await expect(fs.stat(path.join(cwd, 'proto-ui/components'))).resolves.toBeTruthy();
    const tokensCss = await fs.readFile(
      path.join(cwd, 'src/styles/proto-ui-tokens.generated.css'),
      'utf8'
    );
    const styleCss = await fs.readFile(path.join(cwd, 'src/styles/proto-ui-style.css'), 'utf8');
    const themeCss = await fs.readFile(path.join(cwd, 'src/styles/shadcn-theme.css'), 'utf8');
    // T-WEB-STYLE-BASELINE-0001-CASE-PROTO-LAYER-PLACEMENT
    // T-PROTOTYPE-STYLE-CLOSURE-0001-CASE-GENERATED-LAYER-SLOT
    const baselineAt = tokensCss.indexOf(
      `  :where([data-pui-style]),\n  :where([data-pui-style])::before,\n  :where([data-pui-style])::after {`
    );
    const protoLayerAt = tokensCss.indexOf('@layer proto-ui {');
    const firstTokenAt = tokensCss.indexOf(':where([data-pui-style~="bg-primary"])');

    expect(tokensCss).toContain(`[data-pui-style~="bg-primary"]`);
    expect(tokensCss).toContain(
      `  :where([data-pui-style]),\n  :where([data-pui-style])::before,\n  :where([data-pui-style])::after {`
    );
    expect(baselineAt).toBeGreaterThan(protoLayerAt);
    expect(baselineAt).toBeLessThan(firstTokenAt);
    expect(tokensCss).toContain('box-sizing: border-box;');
    expect(tokensCss).toContain(`data-[checked]:bg-primary"])[data-checked]`);
    expect(tokensCss).toContain(`data-[checked]:opacity-100"])[data-checked]`);
    expect(tokensCss).toContain(`[data-pui-style~="animate-in"]`);
    expect(tokensCss).toContain(`[data-pui-style~="animate-out"]`);
    expect(tokensCss).toContain(`[data-pui-style~="fade-in-0"]`);
    expect(tokensCss).toContain(`[data-pui-style~="fade-out-0"]`);
    expect(tokensCss).toContain(`[data-pui-style~="zoom-in-95"]`);
    expect(tokensCss).toContain(`[data-pui-style~="zoom-out-95"]`);
    expect(tokensCss).toContain('@keyframes pui-enter');
    expect(tokensCss).toContain('@keyframes pui-exit');
    expect(tokensCss).not.toContain(`aria-checked:bg-primary"])[aria-checked='true']`);
    expect(tokensCss).not.toContain('@source');
    expect(tokensCss).not.toContain('Unsupported Proto UI style tokens');
    expect(styleCss).toContain('@layer theme, proto-ui;');
    expect(styleCss.indexOf('@layer theme, proto-ui;')).toBeLessThan(
      styleCss.indexOf(`@import './shadcn-theme.css' layer(theme);`)
    );
    expect(styleCss).toContain(`@import './shadcn-theme.css' layer(theme);`);
    expect(styleCss).not.toContain(`@import './shadcn-theme.css';`);
    expect(styleCss).toContain(`@import './proto-ui-tokens.generated.css';`);
    expect(themeCss).toContain('--pui-background');
    expect(themeCss).toContain('--pui-selection:');
    expect(themeCss).toContain('--pui-selection-foreground:');
    expect(themeCss).toContain('::selection {');
    expect(themeCss).toContain('background-color: var(--pui-selection);');
    expect(themeCss).toContain('color: var(--pui-selection-foreground);');
    expect(themeCss).toContain('@layer theme {');
    expect(themeCss.indexOf('::selection {')).toBeGreaterThan(themeCss.indexOf('@layer theme {'));
    expect(themeCss).not.toContain('--background:');
    expect(themeCss).not.toContain('var(--selection)');
    expect(themeCss).not.toContain('box-sizing: border-box;');
    expect(themeCss).toContain('@media (prefers-color-scheme: dark)');
    expect(themeCss).toContain(
      ":root:not(.dark):not(.light):not([data-theme='dark']):not([data-theme='light'])"
    );
    expect(tokensCss).toContain('@media (prefers-color-scheme: dark)');
    await expect(fs.stat(path.join(cwd, 'src/styles/shadcn-theme.css'))).resolves.toBeTruthy();
  });

  it('renders the official prototype token set without unsupported-token comments', async () => {
    const cwd = await fs.mkdtemp(path.join(os.tmpdir(), 'pui-cli-token-coverage-'));
    const outFile = path.join(cwd, 'proto-ui-tokens.generated.css');

    const result = runCli(process.cwd(), [
      'tokens',
      '--input',
      'packages/prototypes',
      '--out',
      outFile,
    ]);

    expect(result.status).toBe(0);

    const tokensCss = await fs.readFile(outFile, 'utf8');
    expect(tokensCss).toContain(`[data-pui-style~="bg-primary"]`);
    expect(tokensCss).toContain(`[data-pui-style~="rounded-md"]`);
    expect(tokensCss).not.toContain(`not-[data-open]:hidden`);
    expect(tokensCss).toContain(`[data-pui-style~="px-0.5"]`);
    // Switch Rules choose the current translation token at runtime.
    expect(tokensCss).toContain(
      `:where([data-pui-style~="translate-x-[calc(100%_-_2px)]"]) {\n    --pui-translate-x: calc(100% - 2px);`
    );
    expect(tokensCss).not.toContain(`data-[checked]:not-[data-draggable]:translate-x-`);
    expect(tokensCss).toContain(
      `:where([data-pui-style~="translate-x-[calc((100%_-_2px)*var(--pui-percentage)/100)]"]) {\n    --pui-translate-x: calc((100% - 2px)*var(--pui-percentage)/100);`
    );
    expect(tokensCss).toContain(`data-[checked]:bg-main"])[data-checked]`);
    expect(tokensCss).not.toContain(`data-[checked]:pl-[20px]"])[data-checked]`);
    expect(tokensCss).toContain(`data-[checked]:bg-primary"])[data-checked]`);
    // Tabs also guard these styles with the appearance prop. Runtime keeps the
    // complete Rule in its JavaScript plan and consumes the bare style tokens.
    expect(tokensCss).toContain(`[data-pui-style~="bg-background"]`);
    expect(tokensCss).not.toContain(`data-[selected]:bg-background"])[data-selected]`);
    expect(tokensCss).toContain(`data-[hidden]:hidden"])[data-hidden]`);
    expect(tokensCss).toContain(`data-[open]:animate-in"])[data-open]`);
    expect(tokensCss).toContain('@keyframes pui-enter');
    expect(tokensCss).toContain('@keyframes pui-exit');
    expect(tokensCss).toContain(
      `data-[focus-visible]:ring-3"])[data-focus-visible] {\n    --pui-ring-width: 3px;`
    );
    expect(tokensCss).toContain(
      `data-[focus-visible]:outline-1"])[data-focus-visible] {\n    outline-style: solid;\n    outline-width: 1px;`
    );
    expect(tokensCss).toContain(
      `:where([data-pui-style~="shadow-sm"]) {\n    --pui-shadow: 0 1px 3px 0 rgb(0 0 0 / 0.1), 0 1px 2px -1px rgb(0 0 0 / 0.1);`
    );
    expect(tokensCss).not.toContain(`data-[selected]:shadow-sm"])[data-selected]`);
    expect(tokensCss).toContain(`[data-pui-style~="w-fit"]`);
    expect(tokensCss).toContain('width: fit-content;');
    expect(tokensCss).toContain(
      'box-shadow: var(--pui-ring-offset-shadow, 0 0 #0000), var(--pui-ring-shadow, 0 0 #0000), var(--pui-shadow, 0 0 #0000);'
    );
    expect(tokensCss).not.toContain(`aria-checked:bg-muted"])[aria-checked='true']`);
    expect(tokensCss).not.toContain('Unsupported Proto UI style tokens');
    expect(tokensCss).toContain(`[data-pui-style~="rounded-sm"]`);
    expect(tokensCss).toContain(`[data-pui-style~="min-w-32"]`);
    expect(tokensCss).toContain(`[data-pui-style~="overflow-x-hidden"]`);
    expect(tokensCss).toContain(`[data-pui-style~="overflow-y-auto"]`);
    expect(tokensCss).toContain(`[data-pui-style~="max-h-[var(--proto-ui-available-height)]"]`);
    // Full source collection now covers the multi-profile family recipes too;
    // the measured scan is ~150s and exceeds 240s under a loaded suite host.
  }, 420_000);

  it('rejects the removed tailwindcss command with an explicit migration message', () => {
    const result = runCli(process.cwd(), ['tailwindcss', '--out', './unused.css']);

    expect(result.status).toBe(1);
    expect(result.stderr).toContain(
      'The tailwindcss command has been removed. Use `proto-ui style` instead.'
    );
  });

  it('adds a React facade without installing packages when --no-install is used', async () => {
    const cwd = await createTempProject('pui-cli-add', {
      name: 'pui-cli-add',
      private: true,
      dependencies: {
        react: '^19.0.0',
        'react-dom': '^19.0.0',
      },
    });

    expect(runCli(cwd, ['init', '--no-interactive', '--no-styles']).status).toBe(0);
    const result = runCli(cwd, ['add', 'react', 'shadcn-button', '--no-install']);

    expect(result.status).toBe(0);
    expect(result.stdout).toContain(`@proto.ui/adapter-react@${cliVersion}`);
    expect(result.stdout).toContain(`@proto.ui/prototypes-shadcn@${cliVersion}`);

    const reactIndex = await fs.readFile(
      path.join(cwd, 'proto-ui/components/react/index.js'),
      'utf8'
    );
    const rootIndex = await fs.readFile(path.join(cwd, 'proto-ui/components/index.js'), 'utf8');
    const config = JSON.parse(await fs.readFile(path.join(cwd, 'proto-ui/config.json'), 'utf8'));

    expect(reactIndex).toContain(`createReactAdapter`);
    expect(reactIndex).toContain('import { createPortal } from "react-dom";');
    expect(reactIndex).toContain(`createReactAdapter({ ...React, createPortal })`);
    expect(reactIndex).toContain(`shadcnButton`);
    expect(reactIndex).toContain(
      'import { shadcnButton } from "@proto.ui/prototypes-shadcn/button";'
    );
    expect(reactIndex).not.toContain('from "@proto.ui/prototypes-shadcn";');
    expect(reactIndex).toContain(`export const ShadcnButton = adapt(shadcnButton);`);
    expect(rootIndex).toContain(
      `export { ShadcnButton as ReactShadcnButton } from "./react/index.js";`
    );
    expect(config.components.react).toEqual(['shadcn-button']);
  });

  it.each(['npm', 'pnpm'])(
    'restores declared exact packages with %s',
    async (manager) => {
      const adapter = '@proto.ui/adapter-web-component';
      const prototype = '@proto.ui/prototypes-shadcn';
      const manifest = {
        name: 'pui-cli-add-exact',
        version: '0.0.0',
        private: true,
        type: 'module',
        ...(manager === 'pnpm' ? { packageManager: 'pnpm@10.32.1' } : {}),
        dependencies: { [adapter]: cliVersion },
        devDependencies: { [prototype]: cliVersion },
      };
      const cwd = await createTempProject(manifest.name, manifest);
      try {
        for (const [dir, name, exports, source] of [
          [
            'adapter',
            adapter,
            './index.js',
            'export const AdaptToWebComponent = (value) => value;',
          ],
          [
            'prototype',
            prototype,
            { './button': './index.js' },
            'export const shadcnButton = "Button";',
          ],
        ] as const) {
          await fs.mkdir(path.join(cwd, dir));
          await fs.writeFile(path.join(cwd, dir, 'index.js'), source);
          await fs.writeFile(
            path.join(cwd, dir, 'package.json'),
            JSON.stringify({ name, version: cliVersion, type: 'module', exports })
          );
        }
        await fs.writeFile(
          path.join(cwd, '.npmrc'),
          'offline=true\nignore-scripts=true\naudit=false\nfund=false\nfrozen-lockfile=true\n'
        );
        const packed = spawnSync('npm', ['pack', './adapter', './prototype', '--json'], {
          cwd,
          encoding: 'utf8',
          shell: process.platform === 'win32',
        });
        expect(packed.status, packed.stderr).toBe(0);
        const tarballs = JSON.parse(packed.stdout) as {
          name: string;
          filename: string;
          integrity: string;
        }[];
        if (manager === 'pnpm') {
          const version = { specifier: cliVersion, version: cliVersion };
          await fs.writeFile(
            path.join(cwd, 'pnpm-lock.yaml'),
            JSON.stringify({
              lockfileVersion: '9.0',
              settings: { autoInstallPeers: true, excludeLinksFromLockfile: false },
              importers: {
                '.': {
                  dependencies: { [adapter]: version },
                  devDependencies: { [prototype]: version },
                },
              },
              packages: Object.fromEntries(
                tarballs.map(({ name, filename, integrity }) => [
                  `${name}@${cliVersion}`,
                  { resolution: { integrity, tarball: `file:${filename}` } },
                ])
              ),
              snapshots: {
                [`${adapter}@${cliVersion}`]: {},
                [`${prototype}@${cliVersion}`]: {},
              },
            })
          );
        } else {
          const packages: Record<string, unknown> = { '': manifest };
          for (const { name, filename, integrity } of tarballs) {
            packages[`node_modules/${name}`] = {
              version: cliVersion,
              resolved: `file:${filename}`,
              integrity,
              ...(name === prototype ? { dev: true } : {}),
            };
          }
          await fs.writeFile(
            path.join(cwd, 'package-lock.json'),
            JSON.stringify({
              name: manifest.name,
              version: manifest.version,
              lockfileVersion: 3,
              packages,
            })
          );
        }
        const originalPackage = await fs.readFile(path.join(cwd, 'package.json'), 'utf8');
        expect(runCli(cwd, ['init', '--no-interactive', '--no-styles']).status).toBe(0);
        expect(runCli(cwd, ['add', 'wc', 'shadcn-button', '--no-install']).status).toBe(0);
        await expect(fs.access(path.join(cwd, 'node_modules'))).rejects.toThrow();

        const result = runCli(cwd, ['add', 'wc', 'shadcn-button']);
        expect(result.status, result.stderr).toBe(0);
        expect(await fs.readFile(path.join(cwd, 'package.json'), 'utf8')).toBe(originalPackage);
        const consumer = spawnSync(
          'node',
          [
            '--input-type=module',
            '--eval',
            "import { ShadcnButtonElement } from './proto-ui/components/index.js'; console.log(ShadcnButtonElement);",
          ],
          { cwd, encoding: 'utf8' }
        );
        expect(consumer.status, consumer.stderr).toBe(0);
        expect(consumer.stdout.trim()).toBe('Button');

        await fs.rm(path.join(cwd, 'node_modules'), { recursive: true });
        if (manager === 'pnpm') {
          await fs.appendFile(path.join(cwd, '.npmrc'), 'node-linker=pnp\nsymlink=false\n');
          const installed = spawnSync('pnpm', ['install'], {
            cwd,
            encoding: 'utf8',
            shell: process.platform === 'win32',
          });
          expect(installed.status, installed.stderr).toBe(0);
          await fs.access(path.join(cwd, '.pnp.cjs'));
          await expect(
            fs.access(path.join(cwd, 'node_modules', adapter, 'package.json'))
          ).rejects.toThrow();
          const result = runCli(cwd, ['add', 'wc', 'shadcn-button']);
          expect(result.status, result.stderr).toBe(0);
          expect(result.stdout).not.toContain('restored');
        } else {
          const configPath = path.join(cwd, 'proto-ui/config.json');
          const config = await fs.readFile(configPath, 'utf8');
          await fs.appendFile(path.join(cwd, '.npmrc'), 'omit=dev\n');
          const omitted = runCli(cwd, ['add', 'wc', 'shadcn-switch']);
          expect(omitted.status).toBe(1);
          expect(omitted.stderr).toContain(`still missing after npm install: ${prototype}`);
          expect(await fs.readFile(configPath, 'utf8')).toBe(config);
        }
      } finally {
        await fs.rm(cwd, { recursive: true, force: true });
      }
    },
    120_000
  );

  it.each([{ flags: [] }, { flags: ['--no-install'] }])(
    'rejects an existing conflicting release before any consumer mutation with flags $flags',
    async ({ flags }) => {
      const cwd = await createTempProject('pui-cli-release-mismatch', {
        name: 'pui-cli-release-mismatch',
        private: true,
        dependencies: {
          react: '^19.0.0',
          'react-dom': '^19.0.0',
          '@proto.ui/adapter-react': cliVersion,
          '@proto.ui/prototypes-shadcn': cliVersion,
        },
        devDependencies: { '@proto.ui/adapter-react': '0.2.0' },
      });
      try {
        expect(runCli(cwd, ['init', '--no-interactive', '--no-styles']).status).toBe(0);
        const configPath = path.join(cwd, 'proto-ui/config.json');
        const packagePath = path.join(cwd, 'package.json');
        const beforeConfig = await fs.readFile(configPath, 'utf8');
        const beforePackage = await fs.readFile(packagePath, 'utf8');
        const result = runCli(cwd, ['add', 'react', 'shadcn-button', '--no-interactive', ...flags]);
        expect(result.status).toBe(1);
        expect(result.stderr).toContain('Proto UI release mismatch');
        expect(result.stderr).toContain('devDependencies declares "0.2.0"');
        expect(result.stderr).toContain(`@proto.ui/adapter-react@${cliVersion}`);
        expect(result.stdout).not.toContain('installed');
        expect(result.stdout).not.toContain('generated');
        expect(await fs.readFile(configPath, 'utf8')).toBe(beforeConfig);
        expect(await fs.readFile(packagePath, 'utf8')).toBe(beforePackage);
        expect(await fs.readdir(path.join(cwd, 'proto-ui/components'))).toEqual([]);
        await expect(fs.access(path.join(cwd, 'package-lock.json'))).rejects.toThrow();
      } finally {
        await fs.rm(cwd, { recursive: true, force: true });
      }
    }
  );

  it('generates JavaScript Vue 2 facades without TypeScript syntax when the project has no TypeScript capability', async () => {
    const cwd = await createTempProject('pui-cli-add-vue2', {
      name: 'pui-cli-add-vue2',
      private: true,
      dependencies: {
        vue: '2.6.14',
      },
    });

    expect(runCli(cwd, ['init', '--no-interactive', '--no-styles']).status).toBe(0);
    const result = runCli(cwd, ['add', 'vue2', 'shadcn-button', '--no-install']);
    const switchResult = runCli(cwd, ['add', 'vue2', 'shadcn-switch', '--no-install']);

    expect(result.status).toBe(0);
    expect(switchResult.status).toBe(0);
    expect(result.stdout).toContain(`@proto.ui/adapter-vue2@${cliVersion}`);
    expect(result.stdout).toContain(`@proto.ui/prototypes-shadcn@${cliVersion}`);
    expect(result.stdout).toContain('no tsconfig.json or project TypeScript dependency was found');

    const vue2Index = await fs.readFile(
      path.join(cwd, 'proto-ui/components/vue2/index.js'),
      'utf8'
    );
    const rootIndex = await fs.readFile(path.join(cwd, 'proto-ui/components/index.js'), 'utf8');
    const config = JSON.parse(await fs.readFile(path.join(cwd, 'proto-ui/config.json'), 'utf8'));

    expect(vue2Index).toContain('import { createVue2Adapter } from "@proto.ui/adapter-vue2";');
    expect(vue2Index).toContain(`extend: Vue.extend.bind(Vue)`);
    expect(vue2Index).toContain(`export const ShadcnButton = adapt(shadcnButton);`);
    expect(vue2Index).toContain(`export const ShadcnSwitch = {`);
    expect(vue2Index).not.toMatch(/this: any|fn: \(\) => void|\(child: any\)/);
    expect(rootIndex).toContain(
      `export { ShadcnButton as Vue2ShadcnButton } from "./vue2/index.js";`
    );
    expect(rootIndex).toContain(
      `export { ShadcnSwitch as Vue2ShadcnSwitch } from "./vue2/index.js";`
    );
    expect(
      spawnSync('node', ['--check', path.join(cwd, 'proto-ui/components/vue2/index.js')], {
        encoding: 'utf8',
      }).status
    ).toBe(0);
    await expect(fs.stat(path.join(cwd, 'proto-ui/components/vue2/index.ts'))).rejects.toThrow();
    await expect(fs.stat(path.join(cwd, 'proto-ui/components/index.ts'))).rejects.toThrow();
    expect(config.components.vue2).toEqual(['shadcn-button', 'shadcn-switch']);
  });

  it('generates TypeScript facades for TypeScript projects and removes stale JavaScript indexes', async () => {
    const cwd = await createTempProject('pui-cli-add-vue2-typescript', {
      name: 'pui-cli-add-vue2-typescript',
      private: true,
      devDependencies: {
        typescript: '^5.0.0',
      },
      dependencies: {
        vue: '2.6.14',
      },
    });
    await fs.writeFile(path.join(cwd, 'tsconfig.json'), '{\n  "compilerOptions": {}\n}\n', 'utf8');

    expect(runCli(cwd, ['init', '--no-interactive', '--no-styles']).status).toBe(0);
    expect(runCli(cwd, ['add', 'vue2', 'shadcn-button', '--no-install']).status).toBe(0);

    await fs.writeFile(path.join(cwd, 'proto-ui/components/vue2/index.js'), '// stale\n', 'utf8');
    await fs.writeFile(path.join(cwd, 'proto-ui/components/index.js'), '// stale\n', 'utf8');
    expect(runCli(cwd, ['add', 'vue2', 'shadcn-switch', '--no-install']).status).toBe(0);

    const vue2Index = await fs.readFile(
      path.join(cwd, 'proto-ui/components/vue2/index.ts'),
      'utf8'
    );
    const rootIndex = await fs.readFile(path.join(cwd, 'proto-ui/components/index.ts'), 'utf8');

    expect(vue2Index).toContain('this: any');
    expect(vue2Index).toContain('fn: () => void');
    expect(vue2Index).toContain('(child: any)');
    expect(rootIndex).toContain(`export { ShadcnSwitch as Vue2ShadcnSwitch } from "./vue2";`);
    await expect(fs.stat(path.join(cwd, 'proto-ui/components/vue2/index.js'))).rejects.toThrow();
    await expect(fs.stat(path.join(cwd, 'proto-ui/components/index.js'))).rejects.toThrow();
  });

  it('allows --language to override automatic facade language detection', async () => {
    const cwd = await createTempProject('pui-cli-add-vue2-language-override', {
      name: 'pui-cli-add-vue2-language-override',
      private: true,
      dependencies: {
        vue: '2.6.14',
      },
    });

    expect(runCli(cwd, ['init', '--no-interactive', '--no-styles']).status).toBe(0);
    expect(
      runCli(cwd, ['add', 'vue2', 'shadcn-button', '--language', 'ts', '--no-install']).status
    ).toBe(0);

    await expect(
      fs.stat(path.join(cwd, 'proto-ui/components/vue2/index.ts'))
    ).resolves.toBeTruthy();
    await expect(fs.stat(path.join(cwd, 'proto-ui/components/index.ts'))).resolves.toBeTruthy();
    await expect(fs.stat(path.join(cwd, 'proto-ui/components/vue2/index.js'))).rejects.toThrow();
  });

  it('does not treat a TypeScript peer dependency as project TypeScript capability', async () => {
    const cwd = await createTempProject('pui-cli-add-vue2-typescript-peer', {
      name: 'pui-cli-add-vue2-typescript-peer',
      private: true,
      dependencies: {
        vue: '2.6.14',
      },
      peerDependencies: {
        typescript: '^5.0.0',
      },
    });

    expect(runCli(cwd, ['init', '--no-interactive', '--no-styles']).status).toBe(0);
    const result = runCli(cwd, ['add', 'vue2', 'shadcn-switch', '--no-install']);

    expect(result.status).toBe(0);
    expect(result.stdout).toContain('no tsconfig.json or project TypeScript dependency was found');
    await expect(
      fs.stat(path.join(cwd, 'proto-ui/components/vue2/index.js'))
    ).resolves.toBeTruthy();
    await expect(fs.stat(path.join(cwd, 'proto-ui/components/index.js'))).resolves.toBeTruthy();
    await expect(fs.stat(path.join(cwd, 'proto-ui/components/vue2/index.ts'))).rejects.toThrow();
  });

  it('rejects a Vue 3 dependency before generating a Vue 2 facade', async () => {
    const cwd = await createTempProject('pui-cli-add-vue2-incompatible-runtime', {
      name: 'pui-cli-add-vue2-incompatible-runtime',
      private: true,
      dependencies: {
        vue: '^3.5.0',
      },
    });

    expect(runCli(cwd, ['init', '--no-interactive', '--no-styles']).status).toBe(0);
    const result = runCli(cwd, ['add', 'vue2', 'shadcn-button', '--no-install']);

    expect(result.status).not.toBe(0);
    expect(result.stderr).toContain('Vue 2 runtime must satisfy >=2.6.0 <2.7');
    await expect(fs.stat(path.join(cwd, 'proto-ui/components/vue2/index.ts'))).rejects.toThrow();
  });

  it.each(['2.7.16', '^2.6.14', '2.6.14-beta.1', '~2.6.14-beta.1'])(
    'rejects Vue range %s before generating a Vue 2 facade',
    async (vue) => {
      const cwd = await createTempProject(
        `pui-cli-add-vue2-incompatible-${vue.replace(/[^A-Za-z0-9]/g, '-')}`,
        {
          name: 'pui-cli-add-vue2-trial-runtime',
          private: true,
          dependencies: {
            vue,
          },
        }
      );

      expect(runCli(cwd, ['init', '--no-interactive', '--no-styles']).status).toBe(0);
      const result = runCli(cwd, ['add', 'vue2', 'shadcn-button', '--no-install']);

      expect(result.status).not.toBe(0);
      expect(result.stderr).toContain('Vue 2 runtime must satisfy >=2.6.0 <2.7');
      await expect(fs.stat(path.join(cwd, 'proto-ui/components/vue2/index.js'))).rejects.toThrow();
    }
  );

  it('adds the complete shadcn Select React facade', async () => {
    const cwd = await createTempProject('pui-cli-add-shadcn-select', {
      name: 'pui-cli-add-shadcn-select',
      private: true,
      dependencies: {
        react: '^19.0.0',
        'react-dom': '^19.0.0',
      },
    });

    expect(runCli(cwd, ['init', '--no-interactive', '--no-styles']).status).toBe(0);
    const result = runCli(cwd, ['add', 'react', 'shadcn-select', '--no-install']);

    expect(result.status).toBe(0);
    const reactIndex = await fs.readFile(
      path.join(cwd, 'proto-ui/components/react/index.js'),
      'utf8'
    );
    const config = JSON.parse(await fs.readFile(path.join(cwd, 'proto-ui/config.json'), 'utf8'));

    expect(reactIndex).toContain('from "@proto.ui/prototypes-shadcn/select";');
    for (const part of ['Root', 'Trigger', 'Value', 'Content', 'Item']) {
      expect(reactIndex).toContain(
        `export const ShadcnSelect${part} = adapt(shadcnSelect${part});`
      );
    }
    expect(config.components.react).toEqual(['shadcn-select']);
  });

  it('adds a compound Web Component facade from base prototypes', async () => {
    const cwd = await createTempProject('pui-cli-add-wc', {
      name: 'pui-cli-add-wc',
      private: true,
    });

    expect(runCli(cwd, ['init', '--no-interactive', '--no-styles']).status).toBe(0);
    const result = runCli(cwd, ['add', 'wc', 'base-dialog', '--no-install']);

    expect(result.status).toBe(0);
    expect(result.stdout).toContain('@proto.ui/adapter-web-component');
    expect(result.stdout).toContain('@proto.ui/prototypes-base');

    const wcIndex = await fs.readFile(path.join(cwd, 'proto-ui/components/wc/index.js'), 'utf8');
    const rootIndex = await fs.readFile(path.join(cwd, 'proto-ui/components/index.js'), 'utf8');
    const config = JSON.parse(await fs.readFile(path.join(cwd, 'proto-ui/config.json'), 'utf8'));

    expect(wcIndex).toContain(`AdaptToWebComponent`);
    expect(wcIndex).toContain(`dialogRoot`);
    expect(wcIndex).toContain('from "@proto.ui/prototypes-base/dialog";');
    expect(wcIndex).toContain(`export const BaseDialogRootElement = AdaptToWebComponent`);
    expect(wcIndex).toContain('registerAs: "proto-ui-base-dialog-root"');
    expect(rootIndex).toContain(`export { BaseDialogRootElement } from "./wc/index.js";`);
    expect(config.components.wc).toEqual(['base-dialog']);
  });

  it('adds a namespaced Web Component facade from shadcn prototypes', async () => {
    const cwd = await createTempProject('pui-cli-add-wc-shadcn', {
      name: 'pui-cli-add-wc-shadcn',
      private: true,
    });

    expect(runCli(cwd, ['init', '--no-interactive', '--no-styles']).status).toBe(0);
    const result = runCli(cwd, ['add', 'wc', 'shadcn-button', '--no-install']);

    expect(result.status).toBe(0);
    expect(result.stdout).toContain('@proto.ui/adapter-web-component');
    expect(result.stdout).toContain('@proto.ui/prototypes-shadcn');

    const wcIndex = await fs.readFile(path.join(cwd, 'proto-ui/components/wc/index.js'), 'utf8');
    const rootIndex = await fs.readFile(path.join(cwd, 'proto-ui/components/index.js'), 'utf8');

    expect(wcIndex).toContain('from "@proto.ui/prototypes-shadcn/button";');
    expect(wcIndex).toContain(`export const ShadcnButtonElement = AdaptToWebComponent`);
    expect(rootIndex).toContain(`export { ShadcnButtonElement } from "./wc/index.js";`);
  });

  it('initializes with the Brutalist prototype and style preset when requested', async () => {
    const cwd = await createTempProject('pui-cli-init-brutalist', {
      name: 'pui-cli-init-brutalist',
      private: true,
    });

    const result = runCli(cwd, [
      'init',
      '--no-interactive',
      '--no-install',
      '--prototypes',
      'brutalist',
    ]);

    expect(result.status).toBe(0);
    const config = JSON.parse(await fs.readFile(path.join(cwd, 'proto-ui/config.json'), 'utf8'));
    const theme = await fs.readFile(path.join(cwd, 'src/styles/brutalist-theme.css'), 'utf8');
    const tokens = await fs.readFile(
      path.join(cwd, 'src/styles/proto-ui-tokens.generated.css'),
      'utf8'
    );

    expect(config.styles.preset).toBe('brutalist');
    expect(theme).toContain('--pui-background: #dcebfe');
    expect(theme).toContain(':root.dark');
    expect(theme).toContain('--pui-canary: #FACC00');
    expect(theme).toContain('--pui-mint: #05E17A');
    expect(theme).toContain('--pui-lavender: #7A83FF');
    expect(theme).toContain('--pui-coral: #FF4D50');
    expect(theme).toContain('--pui-sky: #5294FF');
    expect(theme).toContain('--pui-radius-sm: 3px');
  });

  it('preserves retained facades and style settings when reinitializing a project', async () => {
    const cwd = await createTempProject('pui-cli-reinit-preset', {
      name: 'pui-cli-reinit-preset',
      private: true,
    });
    try {
      const init = (...args: string[]) => runCli(cwd, ['init', '--no-interactive', ...args]);
      const stylesDir = 'custom/styles';
      const configPath = 'proto-ui/config.json';
      const styleFiles = [
        `${stylesDir}/brutalist-theme.css`,
        `${stylesDir}/proto-ui-tokens.generated.css`,
      ];
      const artifacts = [
        'package.json',
        configPath,
        'proto-ui/components/index.js',
        'proto-ui/components/wc/index.js',
        ...styleFiles,
      ];
      const readArtifacts = async () =>
        Object.fromEntries(
          await Promise.all(
            artifacts.map(async (file) => [file, await fs.readFile(path.join(cwd, file), 'utf8')])
          )
        );

      expect(init('--prototypes', 'brutalist', '--styles-dir', stylesDir).status).toBe(0);
      expect(runCli(cwd, ['add', 'wc', 'brutalist-button', '--no-install']).status).toBe(0);
      const before = await readArtifacts();

      const changed = init('--prototypes', 'shadcn', '--styles-dir', 'custom/other-styles');
      expect(changed.status).toBe(1);
      expect(changed.stderr).toContain('brutalist-button requires the brutalist style preset');
      expect(changed.stderr).toContain('--no-styles');
      await expect(readArtifacts()).resolves.toEqual(before);
      await expect(fs.stat(path.join(cwd, 'custom/other-styles'))).rejects.toMatchObject({
        code: 'ENOENT',
      });

      expect(init().status).toBe(0);
      await expect(readArtifacts()).resolves.toEqual(before);
      await expect(fs.stat(path.join(cwd, 'src/styles'))).rejects.toMatchObject({ code: 'ENOENT' });

      expect(init('--no-styles').status).toBe(0);
      const added = runCli(cwd, ['add', 'wc', 'shadcn-button', '--no-install']);
      expect(added.status).toBe(0);
      expect(added.stdout).toContain('styles are disabled');
      const disabled = await readArtifacts();
      expect(JSON.parse(disabled[configPath]!).styles).toEqual({ enabled: false, preset: null });
      for (const file of styleFiles) expect(disabled[file]).toBe(before[file]);

      expect(init().status).toBe(0);
      await expect(readArtifacts()).resolves.toEqual(disabled);
      const enabled = init('--styles', '--prototypes', 'shadcn');
      expect(enabled.status).toBe(1);
      expect(enabled.stderr).toContain('brutalist-button requires the brutalist style preset');
      await expect(readArtifacts()).resolves.toEqual(disabled);
    } finally {
      await fs.rm(cwd, { recursive: true, force: true });
    }
  });

  it('appends facades in the explicitly selected workspace after copying its config', async () => {
    const cwd = await createTempProject('pui-cli-copied-workspace', {
      name: 'pui-cli-copied-workspace',
      private: true,
    });
    try {
      const stylesDir = 'custom/styles';
      expect(
        runCli(cwd, ['init', '--no-interactive', '--no-styles', '--styles-dir', stylesDir]).status
      ).toBe(0);
      const add = (component: string, ...args: string[]) =>
        runCli(cwd, ['add', 'wc', component, '--no-install', ...args]);
      expect(add('shadcn-button').status).toBe(0);

      const originalRoot = path.join(cwd, 'proto-ui');
      const rootDir = './generated/../custom-kit';
      const selectedRoot = path.resolve(cwd, rootDir);
      await fs.cp(originalRoot, selectedRoot, { recursive: true });
      const original = ['config.json', 'components/index.js', 'components/wc/index.js'];
      const readOriginal = () =>
        Promise.all(original.map((file) => fs.readFile(path.join(originalRoot, file), 'utf8')));
      const before = await readOriginal();
      const stylePath = path.join(cwd, stylesDir, 'app.css');
      await fs.mkdir(path.dirname(stylePath), { recursive: true });
      await fs.writeFile(stylePath, '/* application stylesheet */\n');

      expect(add('shadcn-switch', '--root-dir', rootDir).status).toBe(0);
      expect(add('shadcn-card', '--root-dir', rootDir).status).toBe(0);

      await expect(readOriginal()).resolves.toEqual(before);
      const config = JSON.parse(await fs.readFile(path.join(selectedRoot, 'config.json'), 'utf8'));
      expect(config).toMatchObject({
        rootDir,
        stylesDir,
        styles: { enabled: false, preset: null },
        components: { wc: ['shadcn-button', 'shadcn-card', 'shadcn-switch'] },
      });
      const facade = await fs.readFile(path.join(selectedRoot, 'components/index.js'), 'utf8');
      expect(facade).toContain('ShadcnSwitchRootElement');
      expect(facade).toContain('ShadcnCardRootElement');
      await expect(fs.readFile(stylePath, 'utf8')).resolves.toBe('/* application stylesheet */\n');
      await expect(fs.stat(path.join(selectedRoot, stylesDir))).rejects.toMatchObject({
        code: 'ENOENT',
      });
    } finally {
      await fs.rm(cwd, { recursive: true, force: true });
    }
  });

  it.each([null, undefined])(
    'persists the default workspace when rootDir is %s',
    async (rootDir) => {
      const cwd = await createTempProject('pui-cli-default-workspace', {
        name: 'pui-cli-default-workspace',
        private: true,
      });
      try {
        expect(runCli(cwd, ['init', '--no-interactive', '--no-styles']).status).toBe(0);
        const configPath = path.join(cwd, 'proto-ui/config.json');
        const config = JSON.parse(await fs.readFile(configPath, 'utf8'));
        await fs.writeFile(configPath, JSON.stringify({ ...config, rootDir }));
        expect(runCli(cwd, ['add', 'wc', 'shadcn-button', '--no-install']).status).toBe(0);
        expect(JSON.parse(await fs.readFile(configPath, 'utf8'))).toMatchObject({
          rootDir: './proto-ui',
          components: { wc: ['shadcn-button'] },
        });
        await expect(fs.stat(path.join(cwd, 'config.json'))).rejects.toMatchObject({
          code: 'ENOENT',
        });
      } finally {
        await fs.rm(cwd, { recursive: true, force: true });
      }
    }
  );

  it.each(['directory', 'directory symlink'])(
    'rejects a preset CSS entry that is a %s before re-init writes',
    async (type) => {
      const cwd = await createTempProject('pui-cli-blocked-preset', {
        name: 'pui-cli-blocked-preset',
        private: true,
      });
      try {
        const init = (...args: string[]) =>
          runCli(cwd, ['init', '--root-dir', 'ui', '--no-interactive', ...args]);
        expect(init('--styles-dir', 'working/styles', '--no-styles').status).toBe(0);
        expect(
          runCli(cwd, ['add', 'wc', 'shadcn-button', '--root-dir', 'ui', '--no-install']).status
        ).toBe(0);

        const stylesDir = 'replacement/styles';
        await fs.mkdir(path.join(cwd, stylesDir), { recursive: true });
        const tokens = `${stylesDir}/proto-ui-tokens.generated.css`;
        const theme = `${stylesDir}/shadcn-theme.css`;
        await fs.writeFile(path.join(cwd, tokens), '/* existing tokens */\n');
        await fs.writeFile(path.join(cwd, theme), '/* existing theme */\n');
        const entry = path.join(cwd, stylesDir, 'proto-ui-style.css');
        if (type === 'directory') {
          await fs.mkdir(entry);
        } else {
          const target = path.join(cwd, 'owned-directory');
          await fs.mkdir(target);
          await fs.symlink(target, entry, 'junction');
        }
        const files = [
          'package.json',
          'ui/config.json',
          'ui/components/index.js',
          'ui/components/wc/index.js',
          tokens,
          theme,
        ];
        const snapshot = () => Promise.all(files.map((file) => fs.readFile(path.join(cwd, file))));
        const before = await snapshot();

        const result = init('--styles', '--styles-dir', stylesDir);
        expect(result.status).toBe(1);
        await expect(snapshot()).resolves.toEqual(before);
        expect(result.stderr).toContain('Preset style output must be a regular file');
      } finally {
        await fs.rm(cwd, { recursive: true, force: true });
      }
    }
  );

  it('rejects an unwritable parent of absent preset outputs before creating the workspace', async ({
    skip,
  }) => {
    const cwd = await createTempProject('pui-cli-missing-style-parent', {
      name: 'pui-cli-missing-style-parent',
      private: true,
    });
    const parent = path.join(cwd, 'src');
    await fs.mkdir(parent);
    try {
      await fs.chmod(parent, 0o555);
      const writable = await fs.access(parent, fs.constants.W_OK).then(
        () => true,
        () => false
      );
      if (writable) {
        skip();
        return;
      }

      const result = runCli(cwd, ['init', '--no-interactive']);
      expect(result.status).toBe(1);
      await expect(fs.stat(path.join(cwd, 'proto-ui'))).rejects.toMatchObject({ code: 'ENOENT' });
      await expect(fs.stat(path.join(parent, 'styles'))).rejects.toMatchObject({ code: 'ENOENT' });
      expect(result.stderr).toContain('EACCES');
    } finally {
      await fs.chmod(parent, 0o755);
      await fs.rm(cwd, { recursive: true, force: true });
    }
  });

  it.skipIf(process.platform === 'win32')(
    'keeps an existing dangling preset output link in an unwritable source directory',
    async () => {
      const cwd = await createTempProject('pui-cli-dangling-style-link', {
        name: 'pui-cli-dangling-style-link',
        private: true,
      });
      const stylesDir = path.join(cwd, 'src/styles');
      await fs.mkdir(stylesDir, { recursive: true });
      try {
        const targetDirectory = path.join(cwd, 'owned-css');
        await fs.mkdir(targetDirectory);
        const target = path.join(targetDirectory, 'preset.css');
        const entry = path.join(stylesDir, 'proto-ui-style.css');
        await fs.writeFile(path.join(stylesDir, 'proto-ui-tokens.generated.css'), '');
        await fs.writeFile(path.join(stylesDir, 'shadcn-theme.css'), '');
        await fs.symlink(target, entry);
        await fs.chmod(stylesDir, 0o555);

        const result = runCli(cwd, ['init', '--no-interactive']);
        expect(result.status, result.stderr).toBe(0);
        expect((await fs.lstat(entry)).isSymbolicLink()).toBe(true);
        expect(await fs.readFile(target, 'utf8')).toContain('shadcn-theme.css');
      } finally {
        await fs.chmod(stylesDir, 0o755);
        await fs.rm(cwd, { recursive: true, force: true });
      }
    }
  );

  it('allows Brutalist add with styles disabled and emits an actionable ownership note', async () => {
    const cwd = await createTempProject('pui-cli-brutalist-styles-disabled', {
      name: 'pui-cli-brutalist-styles-disabled',
      private: true,
      dependencies: {
        react: '^19.0.0',
        'react-dom': '^19.0.0',
      },
    });

    expect(runCli(cwd, ['init', '--no-interactive', '--no-styles']).status).toBe(0);
    const configPath = path.join(cwd, 'proto-ui/config.json');
    const packagePath = path.join(cwd, 'package.json');
    const configBefore = await fs.readFile(configPath, 'utf8');
    const packageBefore = await fs.readFile(packagePath, 'utf8');

    const result = runCli(cwd, ['add', 'react', 'brutalist-button', '--no-install']);

    expect(result.status).toBe(0);
    expect(result.stdout).toContain('styles are disabled');
    expect(result.stdout).toContain('complete brutalist --pui-* token set');
    await expect(fs.readFile(configPath, 'utf8')).resolves.not.toBe(configBefore);
    await expect(fs.readFile(packagePath, 'utf8')).resolves.toBe(packageBefore);
    await expect(
      fs.readFile(path.join(cwd, 'proto-ui/components/react/index.js'), 'utf8')
    ).resolves.toContain('brutalistButton');
  });

  it('rejects Brutalist add under the Shadcn preset without mutating project state', async () => {
    const cwd = await createTempProject('pui-cli-brutalist-preset-mismatch', {
      name: 'pui-cli-brutalist-preset-mismatch',
      private: true,
      dependencies: {
        react: '^19.0.0',
        'react-dom': '^19.0.0',
      },
    });

    expect(runCli(cwd, ['init', '--no-interactive', '--no-install']).status).toBe(0);
    const configPath = path.join(cwd, 'proto-ui/config.json');
    const packagePath = path.join(cwd, 'package.json');
    const configBefore = await fs.readFile(configPath, 'utf8');
    const packageBefore = await fs.readFile(packagePath, 'utf8');

    const result = runCli(cwd, ['add', 'react', 'brutalist-button', '--no-install']);

    expect(result.status).toBe(1);
    expect(result.stderr).toContain('brutalist-button');
    expect(result.stderr).toContain('requires the brutalist style preset');
    expect(result.stderr).toContain('shadcn');
    await expect(fs.readFile(configPath, 'utf8')).resolves.toBe(configBefore);
    await expect(fs.readFile(packagePath, 'utf8')).resolves.toBe(packageBefore);
    await expect(
      fs.stat(path.join(cwd, 'proto-ui/components/react/index.js'))
    ).rejects.toMatchObject({ code: 'ENOENT' });
  });

  it('adds Brutalist under the matching enabled preset', async () => {
    const cwd = await createTempProject('pui-cli-brutalist-preset-match', {
      name: 'pui-cli-brutalist-preset-match',
      private: true,
      dependencies: {
        react: '^19.0.0',
        'react-dom': '^19.0.0',
      },
    });

    expect(
      runCli(cwd, ['init', '--no-interactive', '--no-install', '--prototypes', 'brutalist']).status
    ).toBe(0);
    const result = runCli(cwd, ['add', 'react', 'brutalist-button', '--no-install']);

    expect(result.status).toBe(0);
    await expect(
      fs.readFile(path.join(cwd, 'proto-ui/components/react/index.js'), 'utf8')
    ).resolves.toContain('brutalistButton');
  });

  it('rejects a missing enabled preset before mutating project state', async () => {
    const cwd = await createTempProject('pui-cli-brutalist-preset-missing', {
      name: 'pui-cli-brutalist-preset-missing',
      private: true,
      dependencies: {
        react: '^19.0.0',
        'react-dom': '^19.0.0',
      },
    });

    expect(runCli(cwd, ['init', '--no-interactive', '--no-install']).status).toBe(0);
    const configPath = path.join(cwd, 'proto-ui/config.json');
    const config = JSON.parse(await fs.readFile(configPath, 'utf8'));
    config.styles.preset = null;
    await fs.writeFile(configPath, `${JSON.stringify(config, null, 2)}\n`, 'utf8');
    const configBefore = await fs.readFile(configPath, 'utf8');

    const result = runCli(cwd, ['add', 'react', 'brutalist-button', '--no-install']);

    expect(result.status).toBe(1);
    expect(result.stderr).toContain('requires the brutalist style preset');
    expect(result.stderr).toContain('enables no preset');
    await expect(fs.readFile(configPath, 'utf8')).resolves.toBe(configBefore);
    await expect(
      fs.stat(path.join(cwd, 'proto-ui/components/react/index.js'))
    ).rejects.toMatchObject({ code: 'ENOENT' });
  });

  it('fails fast when the required React runtime is missing', async () => {
    const cwd = await createTempProject('pui-cli-missing-runtime', {
      name: 'pui-cli-missing-runtime',
      private: true,
    });

    expect(runCli(cwd, ['init', '--no-interactive', '--no-styles']).status).toBe(0);
    const result = runCli(cwd, ['add', 'react', 'shadcn-button', '--no-install']);

    expect(result.status).toBe(1);
    expect(result.stderr).toContain('React runtime is required');
    expect(result.stderr).toContain('react-dom');
  });

  it('rejects a React-only project before writing a facade that requires react-dom portals', async () => {
    const cwd = await createTempProject('pui-cli-missing-react-dom', {
      name: 'pui-cli-missing-react-dom',
      private: true,
      dependencies: { react: '^19.0.0' },
    });
    try {
      expect(runCli(cwd, ['init', '--no-interactive', '--no-styles']).status).toBe(0);
      const configPath = path.join(cwd, 'proto-ui/config.json');
      const packagePath = path.join(cwd, 'package.json');
      const configBefore = await fs.readFile(configPath, 'utf8');
      const packageBefore = await fs.readFile(packagePath, 'utf8');
      const result = runCli(cwd, ['add', 'react', 'shadcn-tooltip', '--no-install']);

      expect(result.status).toBe(1);
      expect(result.stderr).toContain('React runtime is required');
      expect(result.stderr).toContain('react-dom');
      expect(result.stdout).not.toContain('generated');
      expect(await fs.readFile(configPath, 'utf8')).toBe(configBefore);
      expect(await fs.readFile(packagePath, 'utf8')).toBe(packageBefore);
      await expect(
        fs.stat(path.join(cwd, 'proto-ui/components/react/index.js'))
      ).rejects.toMatchObject({
        code: 'ENOENT',
      });
    } finally {
      await fs.rm(cwd, { recursive: true, force: true });
    }
  });
});
