// @vitest-environment node
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { renderHostIndex } from '../src/services/codegen';
import { collectProtoStyleTokens } from '../src/services/prototype-style-tokens';
import { renderProtoStyleTokenCss } from '../src/services/proto-style-css';
import { listComponentChoices } from '../src/registry/components';

describe('Collapsible compiler consumption boundaries', () => {
  it.each(['base', 'shadcn', 'brutalist'])(
    'generates all four installed-consumer %s Collapsible facades',
    (family) => {
      for (const host of ['wc', 'react', 'vue', 'vue2'])
        expect(renderHostIndex(host, [`${family}-collapsible`])).toContain(
          `from "@proto.ui/prototypes-${family}/collapsible"`
        );
    }
  );
  it.each(['duostrap', 'liquid-glass'])(
    'requires explicit workspace generation for private-source %s Collapsible',
    (family) => {
      for (const host of ['wc', 'react', 'vue', 'vue2']) {
        expect(() => renderHostIndex(host, [`${family}-collapsible`])).toThrow(
          /workspace-source-only/
        );
        expect(
          renderHostIndex(host, [`${family}-collapsible`], { sourceMode: 'workspace' })
        ).toContain(`from "@proto.ui/prototypes-${family}/collapsible"`);
      }
      expect(listComponentChoices().some((item) => item.value === `${family}-collapsible`)).toBe(
        false
      );
    }
  );
  it.each(['shadcn', 'brutalist', 'duostrap', 'liquid-glass'])(
    'closes the actual %s Collapsible style source without global suppression',
    async (family) => {
      const tokens = await collectProtoStyleTokens(
        path.resolve(`packages/prototypes/${family}/src/collapsible`)
      );
      const stringTokens = tokens.filter((token): token is string => typeof token === 'string');
      expect(stringTokens).toHaveLength(tokens.length);
      const css = renderProtoStyleTokenCss(stringTokens);
      expect(css).not.toContain('Unsupported Proto UI style tokens');
      expect(css).toContain('color: var(--pui-foreground)');
      if (family === 'liquid-glass') {
        expect(stringTokens).toContain('wrap-anywhere');
        expect(css).toContain('overflow-wrap: anywhere;');
      } else {
        expect(stringTokens).toContain('whitespace-break-spaces');
        expect(css).toContain('white-space: break-spaces;');
      }
    }
  );
  it('diagnoses a host without facade lowering', () => {
    expect(() => renderHostIndex('gpui', ['base-collapsible'])).toThrow('unsupported host');
  });
});
