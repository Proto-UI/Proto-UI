import { describe, expect, it } from 'vitest';
import { readdirSync } from 'node:fs';
import path from 'node:path';
import { normalizeRootSurfaceContract } from '../../../core/src/root-surface';
import { resolveRuntimeRootSurface } from '../../../adapters/base/src/host/root-surface';
import manifest from '../../../../scripts/prototypes/root-surface-brutalist.json';

const source = path.resolve('packages/prototypes/brutalist/src');
const modules = await Promise.all(
  readdirSync(source, { recursive: true })
    .filter((file) => String(file).endsWith('.proto.ts'))
    .map(
      async (file) =>
        [
          `packages/prototypes/brutalist/src/${String(file)}`,
          await import(path.join(source, String(file))),
        ] as const
    )
);
const modulesByFile = new Map<string, unknown>(modules);
const prototypes = new Map<string, { name: string; rootSurface: unknown }>();
for (const module of modulesByFile.values()) {
  for (const value of Object.values(module as Record<string, unknown>)) {
    if (value && typeof value === 'object' && 'name' in value && 'rootSurface' in value) {
      const prototype = value as { name: string; rootSurface: unknown };
      prototypes.set(prototype.name, prototype);
    }
  }
}

describe('Brutalist explicit Root Surface contracts', () => {
  it('publishes the reviewed carrier contract for every migrated standalone declaration', () => {
    expect([...prototypes.keys()].sort()).toEqual(
      manifest.entries.map((entry) => entry.name).sort()
    );
    for (const entry of manifest.entries) {
      const prototype = prototypes.get(entry.name)!;
      expect(prototype, entry.name).toBeDefined();
      expect(Object.values(modulesByFile.get(entry.file)!), entry.file).toContain(prototype);
      expect(prototype.rootSurface, entry.name).toEqual(entry.rootSurface);
      const rootSurface = normalizeRootSurfaceContract(prototype.rootSurface);
      for (const target of ['react', 'vue3', 'vue2', 'web-components'] as const) {
        const resolved = resolveRuntimeRootSurface({ rootSurface }, target)!;
        expect(resolved, `${entry.name}/${target}`).toBeDefined();
        expect(resolved.display === 'contents', entry.name).toBe(
          rootSurface.layout.kind === 'neutral'
        );
      }
    }
  });

  it('keeps native controls, navigation and table structure on their declared owners', () => {
    for (const [name, tag] of [
      ['input-root', 'input'],
      ['textarea-root', 'textarea'],
      ['image-root', 'img'],
      ['navigation-menu-link', 'a'],
      ['table-root', 'table'],
      ['table-caption', 'caption'],
      ['table-row', 'tr'],
      ['table-cell', 'td'],
      ['table-header-cell', 'th'],
    ]) {
      expect(prototypes.get(`brutalist-${name}`)?.rootSurface).toMatchObject({
        resolution: { kind: 'declared', tag },
        layout: { kind: 'explicit' },
      });
    }
  });

  it('keeps split-profile Switch carriers materialized and portal carriers on the host', () => {
    for (const name of ['switch-root', 'switch-thumb', 'field-switch']) {
      expect(prototypes.get(`brutalist-${name}`)?.rootSurface).toMatchObject({
        resolution: { kind: 'materialized' },
        layout: { kind: 'explicit' },
      });
    }
    for (const name of [
      'dialog-content',
      'popover-content',
      'tooltip-content',
      'hover-card-content',
    ]) {
      expect(prototypes.get(`brutalist-${name}`)?.rootSurface).toMatchObject({
        resolution: { kind: 'host' },
        layout: { kind: 'explicit' },
      });
    }
  });
});
