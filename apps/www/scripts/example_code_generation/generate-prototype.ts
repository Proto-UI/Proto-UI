import {
  collectPrototypeIds,
  type DemoChild,
} from '../../src/components/PrototypePreviewer/demo-types.js';

/** 将 kebab-case 转为 PascalCase，如 shadcn-tabs-root → ShadcnTabsRoot */
function toPascalCase(s: string): string {
  return s
    .split('-')
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1).toLowerCase())
    .join('');
}

/** 从 prototypeId 取前缀，如 shadcn-tabs-root → shadcn，liquid-glass-toggle → liquid-glass */
export function getPrefix(prototypeId: string): string {
  if (prototypeId === 'liquid-glass' || prototypeId.startsWith('liquid-glass-')) {
    return 'liquid-glass';
  }
  const idx = prototypeId.indexOf('-');
  return idx >= 0 ? prototypeId.slice(0, idx) : prototypeId;
}

export function resolveImportPath(prefix: string): string {
  return '@proto.ui/prototypes-' + prefix;
}

/** Static nodes and declared dynamic dependencies belong to this demo alone. */
export function generatePrototypeMapping(root: DemoChild): ReadonlyMap<string, string> {
  const ids = new Set<string>();
  collectPrototypeIds(root, ids);
  const components = new Map<string, string>();
  for (const id of ids) {
    const name = toPascalCase(id);
    if (!/^[A-Z_$][\w$]*$/.test(name)) {
      throw new Error(`[generate-code] Invalid component identifier for ${id}.`);
    }
    components.set(id, name);
  }
  return components;
}
