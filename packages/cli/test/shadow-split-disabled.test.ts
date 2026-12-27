import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import type { ParserOptions } from 'prettier';
import { parsers } from 'prettier/plugins/postcss';
import { definePrototype, tw } from '@proto.ui/core';
import { asInputRoot } from '@proto.ui/prototypes-base/input';
import { asTextareaRoot } from '@proto.ui/prototypes-base/textarea';
import { AdaptToWebComponent, setElementProps } from '../../adapters/web-component/src';
import {
  collectProtoShadowStyleTokenUsage,
  collectProtoStyleTokens,
} from '../src/services/prototype-style-tokens';
import {
  renderProtoShadowSplitStyleArtifact,
  renderProtoStyleTokenCss,
} from '../src/services/proto-style-css';
import { toggle as bootstrapToggle } from '../../prototypes/duostrap/src/toggle';
import { ShadcnTextareaRoot } from '../../prototypes/shadcn/src/textarea';
import {
  drawerRoot as bootstrapDrawerRoot,
  drawerTrigger as bootstrapDrawerTrigger,
} from '../../prototypes/duostrap/src/drawer';

let serial = 0;
const name = () => `cli-disabled-${++serial}`;
const flush = async () => {
  await Promise.resolve();
  await (
    window as unknown as { happyDOM: { waitUntilComplete(): Promise<void> } }
  ).happyDOM.waitUntilComplete();
};
afterEach(async () => {
  document.body.replaceChildren();
  await flush();
});

// C-HOST-SURFACE-PROJECTION-0001 G; D-WEB-COMPONENT-SHADOW-PROFILE-0001 J/L.
// Both live 0.4 paint and attribute-lowered Rules must reach the split surface.
describe('public split disabled token boundary', () => {
  it('delivers official Textarea disabled paint to the same split editor', async () => {
    const usage = (await collectProtoShadowStyleTokenUsage(
      'packages/prototypes/shadcn/src/textarea'
    )) as { tokens: string[]; rootTokens: string[]; templateTokens: string[] };
    expect(usage.rootTokens).toContain('opacity-50');
    expect(usage.rootTokens).toContain('cursor-not-allowed');
    expect(usage.rootTokens).not.toContain('disabled:opacity-50');
    const artifact = renderProtoShadowSplitStyleArtifact(usage.tokens, usage);
    const disabledPaint = ['opacity-50', 'cursor-not-allowed'];
    for (const token of disabledPaint)
      expect(artifact.cssText).toContain(
        `:host([data-pui-split-root-style~="${token}"]) > [data-pui-split-surface][data-pui-style~="${token}"]`
      );
    const Textarea = AdaptToWebComponent(ShadcnTextareaRoot, {
      registerAs: name(),
      shadow: { mode: 'open', presentation: 'split', styleArtifact: artifact },
    });
    const host = new Textarea();
    document.body.append(host);
    await flush();
    const editor = host.shadowRoot!.querySelector('textarea')!;
    for (const disabled of [false, true, false]) {
      setElementProps(host, { disabled });
      host.update();
      await flush();
      expect(host.shadowRoot!.querySelector('textarea')).toBe(editor);
      expect(editor.disabled).toBe(disabled);
      for (const token of disabledPaint) {
        expect(host.getAttribute('data-pui-split-root-style')!.split(' ').includes(token)).toBe(
          disabled
        );
        expect(editor.getAttribute('data-pui-style')!.split(' ').includes(token)).toBe(disabled);
      }
    }
  });

  it('rejects an authored native disabled variant before applying Root styles', () => {
    const proto = definePrototype({
      rootSurface: {
        resolution: { kind: 'materialized' },
        layout: {
          kind: 'explicit',
          targets: {
            react: 'block',
            vue3: 'block',
            vue2: 'block',
            'web-components': 'block',
            gpui: 'box',
            flutter: 'box',
          },
        },
      },
      name: name(),
      setup(def) {
        def.feedback.style.use(tw('disabled:opacity-50'));
        return () => null;
      },
    });
    const C = AdaptToWebComponent(proto, {
      shadow: {
        mode: 'open',
        presentation: 'split',
        styleArtifact: renderProtoShadowSplitStyleArtifact(['disabled:opacity-50']),
      },
    });
    const host = new C();
    // DOM custom-element reactions report callback errors globally; direct
    // invocation on a detached host is a guarded no-op, so connect it for real
    // and observe the same public adapter's fail-fast boundary.
    expect(() => document.body.append(host)).toThrow(
      /invalid tw token.*forbidden character.*disabled:opacity-50/
    );
    expect(host.hasAttribute('data-pui-split-root-style')).toBe(false);
  });

  it.each(['input', 'textarea'] as const)(
    'keeps %s native disabled and condition-matched Root paint/sizing in sync',
    async (tag) => {
      const hook = tag === 'input' ? asInputRoot : asTextareaRoot;
      const proto = definePrototype({
        rootSurface: {
          resolution: { kind: 'declared', tag },
          layout: {
            kind: 'explicit',
            targets: {
              react: 'inline-block',
              vue3: 'inline-block',
              vue2: 'inline-block',
              'web-components': 'inline-block',
              gpui: 'box',
              flutter: 'box',
            },
          },
        },
        name: name(),
        modules: hook.modules,
        setup(def) {
          const state = hook().stateHandles!;
          def.rule({
            when: (w) => w.state(state.disabled).eq(true),
            intent: (i) => i.feedback.style.use(tw('opacity-50 p-4')),
          });
          return () => null;
        },
      });
      const tokens = ['data-[disabled]:opacity-50', 'data-[disabled]:p-4'];
      const artifact = renderProtoShadowSplitStyleArtifact(tokens, {
        rootTokens: tokens,
        templateTokens: [],
      });
      const selector = ':host([data-pui-split-root-style~="data-[disabled]:p-4"][data-disabled])';
      expect(artifact.cssText).toContain(`${selector} {\n    padding: 1rem;`);
      expect(artifact.cssText).toContain(
        `${selector}:host([data-pui-split-text-control]) {\n    padding: 0;`
      );
      expect(artifact.cssText).toContain(
        `${selector} > [data-pui-split-surface][data-pui-style~="data-[disabled]:p-4"]`
      );
      const C = AdaptToWebComponent(proto, {
        shadow: { mode: 'open', presentation: 'split', styleArtifact: artifact },
      });
      const host = new C();
      document.body.append(host);
      await flush();
      const editor = host.shadowRoot!.querySelector(tag)!;
      for (const disabled of [false, true, false]) {
        setElementProps(host, { disabled });
        host.update();
        await flush();
        expect(editor.disabled).toBe(disabled);
        expect(host.hasAttribute('data-disabled')).toBe(disabled);
        expect(host.getAttribute('data-pui-split-root-style')?.split(' ')).toEqual(tokens);
        expect(editor.getAttribute('data-pui-style')?.split(' ')).toEqual(tokens);
        expect(host.shadowRoot!.querySelector(tag)).toBe(editor);
      }
    }
  );
});

describe('helper-carried Rule stylesheet equivalence', () => {
  let drawerTokens: string[];
  beforeAll(async () => {
    drawerTokens = await collectProtoStyleTokens('packages/prototypes/duostrap/src/drawer');
  }, 30_000);

  it('provides distinct active background and shadow rules for the actual Toggle recipe', async () => {
    const tokens = (await collectProtoStyleTokens(
      'packages/prototypes/duostrap/src/toggle'
    )) as string[];
    const C = AdaptToWebComponent(bootstrapToggle, { registerAs: name() });
    const host = new C();
    setElementProps(host, { active: false });
    document.body.append(host);
    await flush();

    const restTokens = host.getAttribute('data-pui-style')!.split(' ');
    const restShadowToken = restTokens.find((token) => token.startsWith('shadow-'));
    const restBackgroundToken = restTokens.find((token) => token.startsWith('bg-'));
    setElementProps(host, { active: true });
    host.update();
    await flush();
    // The current source combines active/pressed, availability, variant and
    // hover conditions. Runtime resolves those branches before emitting these
    // paint tokens; a data-[active] prefix alone cannot express that recipe.
    const activeTokens = host.getAttribute('data-pui-style')!.split(' ');
    const shadowToken = activeTokens.find((token) => token.startsWith('shadow-'));
    const backgroundToken = activeTokens.find((token) => token.startsWith('bg-'));
    expect(shadowToken, JSON.stringify(activeTokens)).toBeDefined();
    expect(backgroundToken, JSON.stringify(activeTokens)).toBeDefined();
    expect(restShadowToken).toBeDefined();
    expect(restBackgroundToken).toBeDefined();
    expect(shadowToken).not.toBe(restShadowToken);
    expect(backgroundToken).not.toBe(restBackgroundToken);
    expect(tokens).toContain(shadowToken);
    expect(tokens).toContain(backgroundToken);
    expect(tokens).toContain(restShadowToken);
    expect(tokens).toContain(restBackgroundToken);

    const css = renderProtoStyleTokenCss(tokens);
    const parser = parsers.css;
    type SelectorNode = {
      type: string;
      nodes?: SelectorNode[];
      value?: string;
      attribute?: string;
      operator?: string;
      namespace?: string | true;
      insensitive?: boolean;
      raws?: { unquoted?: string };
    };
    type CssNode = { type: string; name?: string; selector?: SelectorNode; nodes?: CssNode[] };
    const stylesheet: CssNode = await parser.parse(css, {
      parser: 'css',
      originalText: css,
      locStart: parser.locStart,
      locEnd: parser.locEnd,
    } as ParserOptions);
    expect(stylesheet.type).toBe('css-root');
    const rules: { selector: SelectorNode; style: CSSStyleDeclaration }[] = [];
    const visit = (node: CssNode) => {
      if (node.type === 'css-rule') {
        expect(node.selector).toBeDefined();
        const style = document.createElement('div').style;
        style.cssText = (node.nodes ?? [])
          .filter((child) => child.type === 'css-decl')
          .map((child) => css.slice(parser.locStart(child), parser.locEnd(child)))
          .join(';');
        rules.push({ selector: node.selector!, style });
      } else if (
        node.type === 'css-root' ||
        (node.type === 'css-atrule' && node.name === 'layer')
      ) {
        for (const child of node.nodes ?? []) visit(child);
      }
    };
    visit(stylesheet);

    // Happy DOM 15 discards @layer and treats ~= values as regular expressions.
    // Match parsed compound attribute selectors against raw DOM attributes;
    // the CSS parser, rather than string serialization, owns escapes/nesting.
    // Its lossless attribute.value includes source quotes; raws.unquoted is
    // the operand observed in the parser's projection of this generated CSS.
    // Reject unsupported selector shapes instead of ignoring their conditions.
    const matches = (selector: SelectorNode, element: Element): boolean => {
      const children = selector.nodes ?? [];
      switch (selector.type) {
        case 'selector-root':
          return children.some((child) => matches(child, element));
        case 'selector-selector':
          return children.every((child) => matches(child, element));
        case 'selector-pseudo':
          if (selector.value === ':where' || selector.value === ':is')
            return children.some((child) => matches(child, element));
          if (selector.value === ':not') return !children.some((child) => matches(child, element));
          break;
        case 'selector-attribute': {
          if (!selector.attribute || selector.namespace || selector.insensitive)
            throw new Error('Unsupported namespace or case flag in attribute-state regression');
          const value = element.getAttribute(selector.attribute!);
          if (!selector.operator) return value !== null;
          if (selector.operator === '=') return value === selector.raws?.unquoted;
          if (selector.operator === '~=')
            return value !== null && value.split(/[\t\n\f\r ]+/).includes(selector.raws?.unquoted!);
          break;
        }
      }
      throw new Error(`Unsupported selector in attribute-state regression: ${selector.type}`);
    };
    const containsToken = (selector: SelectorNode, token: string): boolean =>
      (selector.type === 'selector-attribute' &&
        selector.attribute === 'data-pui-style' &&
        selector.operator === '~=' &&
        selector.raws?.unquoted === token) ||
      (selector.nodes ?? []).some((child) => containsToken(child, token));

    const forToken = (token: string, property: string, active: boolean) => {
      const probe = document.createElement('div');
      const empty = document.createElement('div');
      probe.setAttribute('data-pui-style', token);
      empty.setAttribute('data-pui-style', '');
      probe.toggleAttribute('data-active', active);
      empty.toggleAttribute('data-active', active);
      const matching = rules.filter(
        (rule) =>
          containsToken(rule.selector, token) &&
          rule.style.getPropertyValue(property) !== '' &&
          matches(rule.selector, probe) &&
          !matches(rule.selector, empty)
      );
      expect(
        matching.length,
        `${token} must select its own ${property} declaration`
      ).toBeGreaterThan(0);
      return matching.at(-1)!;
    };
    const shadow = forToken(shadowToken!, '--pui-shadow', true);
    const background = forToken(backgroundToken!, 'background-color', true);
    const resting = forToken(restShadowToken!, '--pui-shadow', false);
    expect(shadow.style.getPropertyValue('--pui-shadow')).not.toBe(
      resting.style.getPropertyValue('--pui-shadow')
    );
    // The actual host must match both independent declarations only while
    // active. Native cascade and paint remain the eight Bootstrap journeys.
    for (const active of [false, true, false]) {
      setElementProps(host, { active });
      host.update();
      await flush();
      expect(host.hasAttribute('data-active')).toBe(active);
      expect(matches(shadow.selector, host)).toBe(active);
      expect(matches(background.selector, host)).toBe(active);
    }
  });

  it('provides distinct pressed background and shadow rules for helper-carried button lowering', async () => {
    const Root = AdaptToWebComponent(bootstrapDrawerRoot, { registerAs: name() });
    const Trigger = AdaptToWebComponent(bootstrapDrawerTrigger, { registerAs: name() });
    const root = new Root();
    const host = new Trigger();
    root.append(host);
    document.body.append(root);
    await flush();

    const paint = (prefix: string) => {
      const selected = host
        .getAttribute('data-pui-style')!
        .split(' ')
        .filter((t) => t.startsWith(prefix));
      expect(selected).toHaveLength(1);
      expect(drawerTokens).toContain(selected[0]);
      return selected[0]!;
    };
    const pointer = async (type: 'pointerdown' | 'pointerup') => {
      host.dispatchEvent(
        new PointerEvent(type, { bubbles: true, pointerId: 1, isPrimary: true, button: 0 })
      );
      await flush();
    };
    expect(host.hasAttribute('data-pressed')).toBe(false);
    const restShadowToken = paint('shadow-');
    const restBackgroundToken = paint('bg-');
    await pointer('pointerdown');
    expect(host.hasAttribute('data-pressed')).toBe(true);
    const shadowToken = paint('shadow-');
    const backgroundToken = paint('bg-');

    const css = renderProtoStyleTokenCss(drawerTokens);
    const parser = parsers.css;
    type SelectorNode = {
      type: string;
      nodes?: SelectorNode[];
      value?: string;
      attribute?: string;
      operator?: string;
      namespace?: string | true;
      insensitive?: boolean;
      raws?: { unquoted?: string };
    };
    type CssNode = { type: string; name?: string; selector?: SelectorNode; nodes?: CssNode[] };
    const stylesheet: CssNode = await parser.parse(css, {
      parser: 'css',
      originalText: css,
      locStart: parser.locStart,
      locEnd: parser.locEnd,
    } as ParserOptions);
    expect(stylesheet.type).toBe('css-root');
    const rules: { selector: SelectorNode; style: CSSStyleDeclaration }[] = [];
    const visit = (node: CssNode) => {
      if (node.type === 'css-rule') {
        expect(node.selector).toBeDefined();
        const style = document.createElement('div').style;
        style.cssText = (node.nodes ?? [])
          .filter((child) => child.type === 'css-decl')
          .map((child) => css.slice(parser.locStart(child), parser.locEnd(child)))
          .join(';');
        rules.push({ selector: node.selector!, style });
      } else if (
        node.type === 'css-root' ||
        (node.type === 'css-atrule' && node.name === 'layer')
      ) {
        for (const child of node.nodes ?? []) visit(child);
      }
    };
    visit(stylesheet);

    // Happy DOM 15 discards @layer and treats ~= values as regular expressions.
    // Match parsed compound attribute selectors against raw DOM attributes;
    // the CSS parser, rather than string serialization, owns escapes/nesting.
    // Its lossless attribute.value includes source quotes; raws.unquoted is
    // the operand observed in the parser's projection of this generated CSS.
    // Reject unsupported selector shapes instead of ignoring their conditions.
    const matches = (selector: SelectorNode, element: Element): boolean => {
      const children = selector.nodes ?? [];
      switch (selector.type) {
        case 'selector-root':
          return children.some((child) => matches(child, element));
        case 'selector-selector':
          return children.every((child) => matches(child, element));
        case 'selector-pseudo':
          if (selector.value === ':where' || selector.value === ':is')
            return children.some((child) => matches(child, element));
          if (selector.value === ':not') return !children.some((child) => matches(child, element));
          break;
        case 'selector-attribute': {
          if (!selector.attribute || selector.namespace || selector.insensitive)
            throw new Error('Unsupported namespace or case flag in attribute-state regression');
          const value = element.getAttribute(selector.attribute!);
          if (!selector.operator) return value !== null;
          if (selector.operator === '=') return value === selector.raws?.unquoted;
          if (selector.operator === '~=')
            return value !== null && value.split(/[\t\n\f\r ]+/).includes(selector.raws?.unquoted!);
          break;
        }
      }
      throw new Error(`Unsupported selector in attribute-state regression: ${selector.type}`);
    };
    const containsToken = (selector: SelectorNode, token: string): boolean =>
      (selector.type === 'selector-attribute' &&
        selector.attribute === 'data-pui-style' &&
        selector.operator === '~=' &&
        selector.raws?.unquoted === token) ||
      (selector.nodes ?? []).some((child) => containsToken(child, token));

    const forToken = (token: string, property: string, pressed: boolean) => {
      const probe = document.createElement('div');
      const empty = document.createElement('div');
      probe.setAttribute('data-pui-style', token);
      empty.setAttribute('data-pui-style', '');
      probe.toggleAttribute('data-pressed', pressed);
      empty.toggleAttribute('data-pressed', pressed);
      const matching = rules.filter(
        (rule) =>
          containsToken(rule.selector, token) &&
          rule.style.getPropertyValue(property) !== '' &&
          matches(rule.selector, probe) &&
          !matches(rule.selector, empty)
      );
      expect(
        matching.length,
        `${token} must select its own ${property} declaration`
      ).toBeGreaterThan(0);
      return matching.at(-1)!;
    };
    const shadow = forToken(shadowToken, '--pui-shadow', true);
    const background = forToken(backgroundToken, 'background-color', true);
    const resting = forToken(restShadowToken, '--pui-shadow', false);
    const restBackground = forToken(restBackgroundToken, 'background-color', false);
    expect(shadow.style.getPropertyValue('--pui-shadow')).not.toBe(
      resting.style.getPropertyValue('--pui-shadow')
    );
    expect(background.style.backgroundColor).not.toBe(restBackground.style.backgroundColor);
    expect(matches(shadow.selector, host)).toBe(true);
    expect(matches(background.selector, host)).toBe(true);
    expect(matches(resting.selector, host)).toBe(false);
    expect(matches(restBackground.selector, host)).toBe(false);

    await pointer('pointerup');
    expect(host.hasAttribute('data-pressed')).toBe(false);
    expect(matches(shadow.selector, host)).toBe(false);
    expect(matches(background.selector, host)).toBe(false);
    expect(matches(resting.selector, host)).toBe(true);
    expect(matches(restBackground.selector, host)).toBe(true);
  });
});
