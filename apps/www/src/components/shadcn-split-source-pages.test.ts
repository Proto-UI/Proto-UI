import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import { getPrototypeUsage } from './prototype-usage-catalog';
import { buildPrototypeUsage } from './prototype-usage-model';

const cases = [
  ['carousel', ['root', 'viewport', 'slide', 'previous', 'next']],
  ['resizable', ['root', 'panel', 'handle']],
] as const;

it.each(cases)(
  'shows every split %s source in both locales and all four Web tabs',
  (family, parts) => {
    const definition = getPrototypeUsage(`shadcn/${family}`);
    for (const locale of ['en', 'zh-cn'] as const) {
      const { files } = buildPrototypeUsage(definition, locale);
      for (const host of ['wc', 'react', 'vue', 'vue2'] as const) {
        for (const part of parts) {
          const path = `packages/prototypes/shadcn/src/${family}/${part}.proto.ts`;
          const source = files[host]?.find((file) => file.sourceHref?.endsWith(`/${path}`));
          expect(source?.code).toBe(readFileSync(path, 'utf8'));
        }
      }
    }
  }
);
