import { getAdapter } from '../../../../../../../packages/cli/src/registry/adapters';
import { getComponentEntry } from '../../../../../../../packages/cli/src/registry/components';
import { renderHostIndex } from '../../../../../../../packages/cli/src/services/codegen';
import baseButtonProto from '../../../../../../../packages/prototypes/base/src/button/button.proto.ts?raw';
import shadcnButtonProto from '../../../../../../../packages/prototypes/shadcn/src/button/button.proto.ts?raw';
import brutalistButtonProto from '../../../../../../../packages/prototypes/brutalist/src/button/button.proto.ts?raw';
import type { PublicRuntimeId } from '@/components/PrototypePreviewer/runtimes/ids';
import type {
  CodeExampleFile,
  PrototypeUsageDefinition,
  PrototypeUsageHostSource,
} from '@/components/code-example-types';
import { baseButtonFiles } from './baseButtonCode';

const HOSTS = ['wc', 'react', 'vue', 'vue2'] as const satisfies readonly PublicRuntimeId[];

const ADAPTER_FACTORIES: Record<PublicRuntimeId, string> = {
  wc: 'AdaptToWebComponent',
  react: 'createReactAdapter',
  vue: 'createVueAdapter',
  vue2: 'createVue2Adapter',
};

const TARGET_LABELS: Record<PublicRuntimeId, string> = {
  wc: 'Web Components',
  react: 'React',
  vue: 'Vue 3',
  vue2: 'Vue 2.6',
};

type ButtonLibrary = 'base' | 'shadcn' | 'brutalist';

function appFilesFor(
  library: ButtonLibrary,
  host: PublicRuntimeId,
  componentName: string,
  elementTag: string,
  facadeImport: string
): readonly CodeExampleFile[] {
  if (library === 'base') {
    return baseButtonFiles[host] ?? [];
  }

  const variantAttr = library === 'shadcn' ? ' variant="outline"' : '';
  const variantJsx = library === 'shadcn' ? ' variant="outline"' : '';

  if (host === 'wc') {
    return [
      {
        name: 'src/main.ts',
        lang: 'typescript',
        code: `import './styles/proto-ui-style.css';\nimport '${facadeImport}';`,
      },
      {
        name: 'index.html',
        lang: 'html',
        code: `<${elementTag}${variantAttr}>Button</${elementTag}>\n<script type="module" src="/src/main.ts"></script>`,
      },
    ];
  }

  if (host === 'react') {
    return [
      {
        name: 'src/App.tsx',
        lang: 'tsx',
        code: `import './styles/proto-ui-style.css';\nimport { ${componentName} } from '${facadeImport}';\n\nexport default function App() {\n  return <${componentName}${variantJsx}>Button</${componentName}>;\n}`,
      },
    ];
  }

  if (host === 'vue') {
    return [
      {
        name: 'src/App.vue',
        lang: 'vue',
        code: `<script setup lang="ts">\nimport './styles/proto-ui-style.css';\nimport { ${componentName} } from '${facadeImport}';\n</script>\n\n<template>\n  <${componentName}${variantAttr}>Button</${componentName}>\n</template>`,
      },
    ];
  }

  return [
    {
      name: 'src/App.vue',
      lang: 'vue',
      code: `<script lang="ts">\nimport './styles/proto-ui-style.css';\nimport { ${componentName} } from '${facadeImport}';\n\nexport default {\n  components: { ${componentName} },\n};\n</script>\n\n<template>\n  <${componentName}${variantAttr}>Button</${componentName}>\n</template>`,
    },
  ];
}

function createButtonUsage(options: {
  library: ButtonLibrary;
  cliComponent: string;
  stylePreset: 'shadcn' | 'brutalist' | null;
  prototypeSourcePath: string;
  prototypeCode: string;
  packageImport: string;
}): PrototypeUsageDefinition {
  const entry = getComponentEntry(options.cliComponent);
  if (!entry || entry.sourceOnly)
    throw new Error(`Missing installed CLI component entry: ${options.cliComponent}`);
  const item = entry.items[0];
  if (!item) throw new Error(`Missing component item for ${options.cliComponent}`);

  const hosts: PrototypeUsageHostSource[] = HOSTS.map((host) => {
    const adapter = getAdapter(host);
    if (!adapter) throw new Error(`Missing CLI adapter for ${host}`);
    const targetExport =
      host === 'react' ? item.reactExport : host === 'wc' ? item.wcExport : item.vueExport;
    const facadeImport = `../proto-ui/components/${host}`;
    return {
      host,
      targetLabel: TARGET_LABELS[host],
      facadeImport,
      facadePath: `proto-ui/components/${host}/index.ts`,
      facadeCode: renderHostIndex(host, [options.cliComponent], 'ts'),
      adapterPackage: adapter.packageName,
      adapterFactory: ADAPTER_FACTORIES[host],
      targetExport,
      elementTag: host === 'wc' ? item.elementName : undefined,
      appFiles: appFilesFor(options.library, host, targetExport, item.elementName, facadeImport),
    };
  });

  return {
    cliComponent: options.cliComponent,
    cliVersion: '0.3.0',
    prototypeFileName: 'button.proto.ts',
    prototypeSourcePath: options.prototypeSourcePath,
    prototypeSourceHref: `https://github.com/Proto-UI/Proto-UI/blob/main/${options.prototypeSourcePath}`,
    prototypeCode: options.prototypeCode,
    packageImport: options.packageImport,
    prototypeExport: item.prototypeImport,
    stylePreset: options.stylePreset,
    hosts,
  };
}

export const shadcnButtonPrototypeUsage = createButtonUsage({
  library: 'shadcn',
  cliComponent: 'shadcn-button',
  stylePreset: 'shadcn',
  prototypeSourcePath: 'packages/prototypes/shadcn/src/button/button.proto.ts',
  prototypeCode: shadcnButtonProto,
  packageImport: '@proto.ui/prototypes-shadcn/button',
});

export const baseButtonPrototypeUsage = createButtonUsage({
  library: 'base',
  cliComponent: 'base-button',
  stylePreset: null,
  prototypeSourcePath: 'packages/prototypes/base/src/button/button.proto.ts',
  prototypeCode: baseButtonProto,
  packageImport: '@proto.ui/prototypes-base/button',
});

export const brutalistButtonPrototypeUsage = createButtonUsage({
  library: 'brutalist',
  cliComponent: 'brutalist-button',
  stylePreset: 'brutalist',
  prototypeSourcePath: 'packages/prototypes/brutalist/src/button/button.proto.ts',
  prototypeCode: brutalistButtonProto,
  packageImport: '@proto.ui/prototypes-brutalist/button',
});
