export interface RuntimePackage {
  name: string;
  versionRange?: string;
}

export interface Adapter {
  id: string;
  label: string;
  aliases: string[];
  packageName: string;
  runtimePackages: RuntimePackage[];
  rootAliasPrefix: string | null;
}

export const ADAPTER_REGISTRY: Record<string, Adapter> = {
  react: {
    id: 'react',
    label: 'React',
    aliases: ['react'],
    packageName: '@proto.ui/adapter-react',
    runtimePackages: [{ name: 'react' }, { name: 'react-dom' }],
    rootAliasPrefix: 'React',
  },
  vue: {
    id: 'vue',
    label: 'Vue',
    aliases: ['vue'],
    packageName: '@proto.ui/adapter-vue',
    runtimePackages: [{ name: 'vue', versionRange: '>=3.4.0 <4' }],
    rootAliasPrefix: 'Vue',
  },
  vue2: {
    id: 'vue2',
    label: 'Vue 2',
    aliases: ['vue2', 'vue-2'],
    packageName: '@proto.ui/adapter-vue2',
    runtimePackages: [{ name: 'vue', versionRange: '>=2.6.0 <2.7' }],
    rootAliasPrefix: 'Vue2',
  },
  wc: {
    id: 'wc',
    label: 'Web Components',
    aliases: ['wc', 'web-component', 'web-components'],
    packageName: '@proto.ui/adapter-web-component',
    runtimePackages: [],
    rootAliasPrefix: null,
  },
};

const ALIAS_TO_ADAPTER = new Map<string, Adapter>();
for (const adapter of Object.values(ADAPTER_REGISTRY)) {
  for (const alias of adapter.aliases) {
    ALIAS_TO_ADAPTER.set(alias, adapter);
  }
}

export function normalizeHost(input: string | undefined): string | null {
  if (!input) return null;
  return ALIAS_TO_ADAPTER.get(String(input).toLowerCase())?.id ?? null;
}

export function getAdapter(host: string): Adapter | null {
  return Object.hasOwn(ADAPTER_REGISTRY, host) ? ADAPTER_REGISTRY[host] : null;
}

export function listAdapterChoices(): { title: string; value: string }[] {
  return Object.values(ADAPTER_REGISTRY).map((adapter) => ({
    title: adapter.label,
    value: adapter.id,
  }));
}
