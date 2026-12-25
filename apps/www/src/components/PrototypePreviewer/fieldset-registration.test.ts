import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

import { loadDemo } from './demo-modules';
import { loadPrototype } from './prototype-modules';
import { getPrototype } from './registry';
import { assertDemoSpec, type DemoChild } from './demo-types';

function prototypes(node: DemoChild): string[] {
  if (typeof node === 'string' || node.kind === 'text') return [];
  return [
    ...(node.kind === 'proto' ? [node.prototypeId] : []),
    ...(node.children ?? []).flatMap(prototypes),
  ];
}

// Fieldset is published for base, shadcn, brutalist, duostrap, and
// liquid-glass. Every family declares initialRuntime="wc" and a four-runtime
// selector (including vue2). None of the families has a projection manifest
// entry, so each demo's atom id set is asserted exactly against the published
// roles instead of being bound to a manifest.
const FIELDSET_FAMILIES = [
  {
    family: 'base',
    mdxPath: 'fieldset.mdx',
    slug: 'ui-libraries/base/fieldset',
  },
  {
    family: 'shadcn',
    mdxPath: 'fieldset.mdx',
    slug: 'ui-libraries/shadcn/fieldset',
  },
  {
    family: 'brutalist',
    mdxPath: 'fieldset.mdx',
    slug: 'ui-libraries/brutalist/fieldset',
  },
  {
    family: 'duostrap',
    mdxPath: 'fieldset.mdx',
    slug: 'ui-libraries/duostrap/fieldset',
  },
  {
    family: 'liquid-glass',
    mdxPath: 'fieldset.mdx',
    slug: 'ui-libraries/liquid-glass/fieldset',
  },
] as const;

const FIELDSET_ROLES = [
  'field-control',
  'field-error',
  'field-label',
  'field-root',
  'fieldset-description',
  'fieldset-legend',
  'fieldset-root',
] as const;

describe('Fieldset actual DemoSpec registration', () => {
  for (const { family, mdxPath, slug } of FIELDSET_FAMILIES) {
    it(`${family} loads only real family fieldset atoms`, async () => {
      const recipeId = `demo-${family}-fieldset`;
      const demo = await loadDemo(recipeId);
      expect(() => assertDemoSpec(demo)).not.toThrow();
      const ids = [...new Set(prototypes(demo.root))].sort();
      const expected = FIELDSET_ROLES.map((role) => `${family}-${role}`);
      if (family === 'liquid-glass') expected.push('liquid-glass-fieldset-rows');
      if (family === 'shadcn') expected.push('shadcn-style-scope');
      expect(ids).toEqual(expected.sort());
      for (const id of ids) {
        await loadPrototype(id);
        expect(getPrototype(id)?.name).toBe(id);
      }
    }, 30000);

    for (const locale of ['en', 'zh-cn'] as const) {
      it(`${locale}/${family} exposes the fieldset demo with its declared runtime`, () => {
        const source = readFileSync(
          `apps/www/src/content/docs/${locale}/ui-libraries/${family}/${mdxPath}`,
          'utf8'
        );
        expect(source).toContain(`demoId="demo-${family}-fieldset"`);
        expect(source).toContain('initialRuntime="wc"');
        expect(source).toContain("runtimes={['wc', 'react', 'vue', 'vue2']}");
      });
    }

    it(`lists ${family} fieldset in the sidebar`, () => {
      const config = readFileSync('apps/www/astro.config.mjs', 'utf8');
      expect(config).toContain(`slug: '${slug}'`);
    });
  }
});
