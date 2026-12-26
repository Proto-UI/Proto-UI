import { describe, expect, it, vi } from 'vitest';
import {
  createRootStyleEffect,
  resolveRootStyleEntry,
  lowerRootStyleTokens,
} from '@proto.ui/core/internal';
import { renderProtoShadowSplitStyleArtifact } from '../../../cli/src/services/proto-style-css';
import {
  createShadowSplitEffectsPort,
  hasVerifiedShadowSplitBaseRecipe,
  SHADOW_SPLIT_ROOT_STYLE_ATTR as ROOT,
  SHADOW_SPLIT_SURFACE_ATTR as SURFACE,
} from '../src/shadow-split-effects';
import {
  rewriteSplitBaseDeclarations,
  rewriteSplitRuleDeclarations,
} from './shadow-split-test-utils';

function setup(
  tokens = ['flex', 'w-full', 'p-2', 'border-2', 'bg-primary', 'bg-black', 'dark:p-4'],
  surfaceTag: 'div' | 'input' = 'div'
) {
  const host = document.createElement('x-split-test');
  const root = host.attachShadow({ mode: 'open' });
  const surface = document.createElement(surfaceTag);
  root.append(surface);
  surface.setAttribute('data-pui-style', 'consumer');
  const options = {
    host,
    surface,
    prototypeName: 'pilot',
    artifact: renderProtoShadowSplitStyleArtifact(tokens),
  };
  const effects = createShadowSplitEffectsPort(options);
  return { host, surface, effects, options };
}
const effect = (tokens: string[], origin: 'setup' | 'runtime' = 'setup') =>
  createRootStyleEffect(tokens.map((t) => resolveRootStyleEntry(t, origin)));

function wrapMatchingRulesInFalseSupports(cssText: string, selector: string): string {
  let cursor = 0;
  let result = '';
  while (true) {
    const start = cssText.indexOf(selector, cursor);
    if (start < 0) return result + cssText.slice(cursor);
    const open = cssText.indexOf('{', start);
    let depth = 1;
    let close = open + 1;
    for (; close < cssText.length && depth; close += 1) {
      if (cssText[close] === '{') depth += 1;
      else if (cssText[close] === '}') depth -= 1;
    }
    result += `${cssText.slice(cursor, start)}@supports (display: definitely-not-a-value) {${cssText.slice(start, close)}}`;
    cursor = close;
  }
}

function withCommentScanCount(cssText: string, run: (count: () => number) => void) {
  const replace = String.prototype.replace;
  let scans = 0;
  const spy = vi.spyOn(String.prototype, 'replace').mockImplementation(function (
    this: string,
    ...args: Parameters<typeof replace>
  ) {
    // Observe the full input's literal/comment pass. Later structural string
    // replacements and scans of other CSS snapshots do not count as reuse.
    if (this === cssText && typeof args[1] === 'function') scans += 1;
    return replace.apply(this, args);
  });
  try {
    run(() => scans);
  } finally {
    spy.mockRestore();
  }
}

// D-FEEDBACK-STYLE-ROLE-RESOLUTION-0001 K: preflight is atomic; cleanup is owned.
describe('private Shadow split effects', () => {
  it('shares only CSS analysis between registration and independent effects owners', () => {
    const { host, surface, effects, options } = setup(['block', 'w-full']);
    effects.dispose();
    const cssText = `/* shared compiled rules */${options.artifact.cssText}`;
    let reads = 0;
    const input = {
      ...options.artifact,
      get cssText() {
        reads += 1;
        return cssText;
      },
    };
    const before = [host.outerHTML, surface.outerHTML];
    withCommentScanCount(cssText, (scans) => {
      expect(hasVerifiedShadowSplitBaseRecipe(input, 'motion', 'h1')).toBe(true);
      expect(hasVerifiedShadowSplitBaseRecipe(input, 'motion', 'h2')).toBe(false);
      expect(hasVerifiedShadowSplitBaseRecipe(input, 'missing', 'h1')).toBe(false);
      expect([host.outerHTML, surface.outerHTML]).toEqual(before);
      for (let index = 0; index < 2; index += 1) {
        const next = createShadowSplitEffectsPort({ ...options, artifact: input });
        expect(() => createShadowSplitEffectsPort({ ...options, artifact: input })).toThrow(
          'projection-owned'
        );
        surface.remove();
        expect(() => createShadowSplitEffectsPort({ ...options, artifact: input })).toThrow(
          'surface-parent'
        );
        host.shadowRoot!.append(surface);
        next.queueStyle(effect(['block', 'w-full']));
        next.requestFlush();
        expect(host.getAttribute(ROOT)).toBe('block w-full');
        next.dispose();
        expect(host.hasAttribute(ROOT)).toBe(false);
        expect(surface.hasAttribute(SURFACE)).toBe(false);
        expect(surface.getAttribute('data-pui-style')).toBe('consumer');
        expect(surface.style.cssText).toBe('');
        expect(() => next.queueStyle(effect([]))).toThrow('disposed');
      }
      expect(reads).toBe(5);
      expect(scans()).toBe(1);
    });
  });

  it('keeps conditional receipts and current diagnostics separate from cached rules', () => {
    const { host, surface, effects, options } = setup(['block', 'w-full']);
    effects.dispose();
    const before = [host.outerHTML, surface.outerHTML];
    let cssText = wrapMatchingRulesInFalseSupports(
      options.artifact.cssText,
      `:host([${ROOT}~="w-full"])`
    );
    const input = Object.freeze({
      ...options.artifact,
      get cssText() {
        return cssText;
      },
    });
    expect(hasVerifiedShadowSplitBaseRecipe(input, 'motion', 'h1')).toBe(true);
    for (const prototypeName of ['first-owner', 'next-owner']) {
      const next = createShadowSplitEffectsPort({ ...options, prototypeName, artifact: input });
      expect(() => next.queueStyle(effect(['block', 'w-full']))).toThrow(
        new RegExp(`\\[${prototypeName}\\].*w-full.*missing token`)
      );
      expect([host.outerHTML, surface.outerHTML]).toEqual(before);
      next.dispose();
    }
    cssText = options.artifact.cssText;
    const restored = createShadowSplitEffectsPort({ ...options, artifact: input });
    restored.queueStyle(effect(['block', 'w-full']));
    restored.requestFlush();
    expect(host.getAttribute(ROOT)).toBe('block w-full');
    restored.dispose();
    expect(host.hasAttribute(ROOT)).toBe(false);
    expect(surface.hasAttribute(SURFACE)).toBe(false);
    expect(surface.getAttribute('data-pui-style')).toBe('consumer');
  });

  it('bounds compiled rule reuse by entry count', () => {
    const generated = renderProtoShadowSplitStyleArtifact(['block']);
    const cssText = `/* compiled entry budget first */${generated.cssText}`;
    withCommentScanCount(cssText, (scans) => {
      const check = (text: string) =>
        expect(
          hasVerifiedShadowSplitBaseRecipe({ ...generated, cssText: text }, 'motion', 'h1')
        ).toBe(true);
      check(cssText);
      for (let index = 0; index < 32; index += 1)
        check(`/* compiled entry budget ${index} */${generated.cssText}`);
      check(cssText);
      expect(scans()).toBe(2);
    });
  });

  it('counts retained declaration strings as well as source toward the character budget', () => {
    const generated = renderProtoShadowSplitStyleArtifact(['block']);
    const declaration = `--unused: ${'x'.repeat(900000)};`;
    const cssText = `/* compiled character budget first */${generated.cssText}.first {${declaration}}`;
    withCommentScanCount(cssText, (scans) => {
      const check = (text: string) =>
        expect(
          hasVerifiedShadowSplitBaseRecipe({ ...generated, cssText: text }, 'motion', 'h1')
        ).toBe(true);
      check(cssText);
      check(`/* compiled character budget next */${generated.cssText}.next {${declaration}}`);
      check(cssText);
      expect(scans()).toBe(2);
    });
  });

  it('analyzes oversized rule inputs without retaining or rejecting them', () => {
    const generated = renderProtoShadowSplitStyleArtifact(['block']);
    const cssText = `/* oversized compiled rules ${'x'.repeat(4 * 1024 * 1024)} */${generated.cssText}`;
    withCommentScanCount(cssText, (scans) => {
      for (let index = 0; index < 2; index += 1)
        expect(hasVerifiedShadowSplitBaseRecipe({ ...generated, cssText }, 'motion', 'h1')).toBe(
          true
        );
      expect(scans()).toBe(2);
    });
  });

  it('keeps the exact vertical scrollport inside the max-height boundary', () => {
    const tokens = ['max-h-[calc(100%_-_2rem)]', 'overflow-y-auto'];
    const { host, surface, effects, options } = setup(tokens);
    const hostSelector = `:host([${ROOT}~="overflow-y-auto"])`;
    const surfaceSelector = `${hostSelector} > [${SURFACE}][data-pui-style~="overflow-y-auto"]`;
    expect(options.artifact.cssText).toContain(`${surfaceSelector} {\n    overflow-y: auto;`);
    expect(options.artifact.cssText).not.toContain(`${hostSelector} {`);
    effects.queueStyle(effect(tokens));
    effects.requestFlush();
    expect(host.getAttribute(ROOT)).toBe(tokens.join(' '));
    expect(surface.getAttribute('data-pui-style')).toBe('consumer overflow-y-auto');
    effects.dispose();

    const moved = rewriteSplitRuleDeclarations(
      options.artifact.cssText.replace(surfaceSelector, hostSelector),
      hostSelector,
      (declarations) => declarations
    );
    const wrongValue = rewriteSplitRuleDeclarations(
      options.artifact.cssText,
      surfaceSelector,
      (declarations) => declarations.replace('overflow-y: auto;', 'overflow-y: hidden;')
    );
    const missing = renderProtoShadowSplitStyleArtifact([tokens[0]!]).cssText;
    for (const cssText of [moved, wrongValue, missing]) {
      const target = createShadowSplitEffectsPort({
        ...options,
        artifact: { ...options.artifact, cssText },
      });
      const before = [host.outerHTML, surface.outerHTML];
      expect(() => target.queueStyle(effect(tokens))).toThrow(/overflow-y-auto.*missing token/);
      expect([host.outerHTML, surface.outerHTML]).toEqual(before);
      target.dispose();
    }
    const native = setup(['overflow-y-auto'], 'input');
    expect(() => native.effects.queueStyle(effect(['overflow-y-auto']))).toThrow(
      /native scrollport/
    );
    native.effects.dispose();
  });

  it('requires the exact surface ::before receipt and host condition for hit envelopes', () => {
    const token = 'hit-envelope-translate-1';
    const pressed = `data-[pressed]:${token}`;
    const { host, surface, effects, options } = setup([token, pressed, 'bg-black']);
    const conditional = lowerRootStyleTokens([token], 'data-[pressed]');
    effects.queueStyle(effect([token]));
    effects.requestFlush();
    expect(surface.getAttribute('data-pui-style')).toBe(`consumer ${token}`);
    effects.queueStyle(conditional);
    effects.requestFlush();
    expect(host.getAttribute(ROOT)).toBe(pressed);
    expect(surface.getAttribute('data-pui-style')).toBe(`consumer ${pressed}`);
    effects.dispose();

    const selector = `:host([${ROOT}~="${pressed}"][data-pressed]) > [${SURFACE}][data-pui-style~="${pressed}"]::before`;
    const paint = `:host([${ROOT}~="bg-black"]) > [${SURFACE}][data-pui-style~="bg-black"]`;
    const css = options.artifact.cssText;
    const reject = (cssText: string, input = conditional) => {
      const rejected = createShadowSplitEffectsPort({
        ...options,
        artifact: { ...options.artifact, cssText },
      });
      const before = [host.outerHTML, surface.outerHTML];
      expect(() => rejected.queueStyle(input)).toThrow(/missing token/);
      expect([host.outerHTML, surface.outerHTML]).toEqual(before);
      rejected.dispose();
    };
    reject(css.replace(`${selector} {`, `${selector} { color: red;`));
    const retarget = (from: string, to: string) =>
      rewriteSplitRuleDeclarations(css.replace(from, to), to, (declarations) => declarations);
    reject(retarget(selector, selector.replace('[data-pressed]', '')));
    reject(retarget(selector, selector.replace('::before', '::after')));
    reject(retarget(selector, selector.replace('::before', '')));
    reject(retarget(paint, `${paint}::before`), effect(['bg-black']));
  });

  it('admits native static selection but atomically rejects invalid receipts and variant combinations', () => {
    const tokens = ['bg-black', 'selection:bg-primary', 'selection:text-primary-foreground'];
    const { host, surface, effects, options } = setup(tokens, 'input');
    effects.queueStyle(effect(tokens));
    effects.requestFlush();
    expect(surface.getAttribute('data-pui-style')).toBe(`consumer ${tokens.join(' ')}`);
    const before = [host.outerHTML, surface.outerHTML];
    expect(() =>
      effects.queueStyle(lowerRootStyleTokens(['selection:bg-primary'], 'dark'))
    ).toThrow(/selection:bg-primary.*missing token/);
    effects.requestFlush();
    expect([host.outerHTML, surface.outerHTML]).toEqual(before);
    effects.dispose();

    const selector = `:host([${ROOT}~="selection:bg-primary"]) > [${SURFACE}][data-pui-style~="selection:bg-primary"]::selection`;
    const invalidReceipt = createShadowSplitEffectsPort({
      ...options,
      artifact: {
        ...options.artifact,
        cssText: rewriteSplitRuleDeclarations(
          options.artifact.cssText,
          selector,
          (declarations) => `${declarations}--pui-split-compiled-receipt: stale;`
        ),
      },
    });
    invalidReceipt.queueStyle(effect(['bg-black']));
    invalidReceipt.requestFlush();
    const previous = [host.outerHTML, surface.outerHTML];
    expect(() => invalidReceipt.queueStyle(effect(tokens))).toThrow(
      /selection:bg-primary.*missing token/
    );
    invalidReceipt.requestFlush();
    expect([host.outerHTML, surface.outerHTML]).toEqual(previous);
    invalidReceipt.dispose();
  });

  it.each(['foreground', 'muted-foreground', 'primary', 'destructive'])(
    'admits placeholder:text-%s only on the actual surfaced editor',
    (color) => {
      const token = `placeholder:text-${color}`;
      const tokens = ['bg-black', token];
      const { host, surface, effects, options } = setup(tokens, 'input');
      effects.queueStyle(effect(tokens));
      effects.requestFlush();
      expect(host.getAttribute(ROOT)).toBe(tokens.join(' '));
      expect(surface.getAttribute('data-pui-style')).toBe(`consumer ${tokens.join(' ')}`);
      effects.queueStyle(effect(['bg-black']));
      effects.requestFlush();
      expect(host.getAttribute(ROOT)).toBe('bg-black');
      expect(surface.getAttribute('data-pui-style')).toBe('consumer bg-black');
      effects.dispose();

      const selector = `:host([${ROOT}~="${token}"]) > [${SURFACE}][data-pui-style~="${token}"]::placeholder`;
      expect(options.artifact.cssText).toContain(`${selector} {`);
      expect(options.artifact.cssText).not.toContain(`:host([${ROOT}~="${token}"]) {`);

      const rejectAtomically = (cssText: string) => {
        const rejected = createShadowSplitEffectsPort({
          ...options,
          artifact: { ...options.artifact, cssText },
        });
        rejected.queueStyle(effect(['bg-black']));
        rejected.requestFlush();
        const previous = [host.outerHTML, surface.outerHTML];
        expect(() => rejected.queueStyle(effect(tokens))).toThrow(/missing token/);
        rejected.requestFlush();
        expect([host.outerHTML, surface.outerHTML]).toEqual(previous);
        rejected.dispose();
      };
      // Stale receipt on the exact inner-editor rule.
      rejectAtomically(
        rewriteSplitRuleDeclarations(
          options.artifact.cssText,
          selector,
          (declarations) => `${declarations}--pui-split-compiled-receipt: stale;`
        )
      );
      // Self-consistent but wrong target: a host pseudo paint is never admitted.
      const hostSelector = `:host([${ROOT}~="${token}"])::placeholder`;
      rejectAtomically(
        rewriteSplitRuleDeclarations(
          options.artifact.cssText.replace(selector, hostSelector),
          hostSelector,
          (declarations) => declarations
        )
      );
      // A companion that never compiled this token cannot be silently widened.
      rejectAtomically(renderProtoShadowSplitStyleArtifact(['bg-black']).cssText);
    }
  );

  it.each(['placeholder:p-4', 'placeholder:text-primary/50', 'placeholder:text-[#fff]'])(
    'rejects unsupported placeholder spelling %s before any split DOM write',
    (token) => {
      const { host, surface, effects } = setup(['bg-black'], 'input');
      const before = [host.outerHTML, surface.outerHTML];
      expect(() => effects.queueStyle(effect(['bg-black', token]))).toThrow(/author-origin/);
      effects.requestFlush();
      expect([host.outerHTML, surface.outerHTML]).toEqual(before);
      effects.dispose();
    }
  );

  it('preserves the complete projection after animated border rejection and permits fixed-border sizing', () => {
    const { host, surface, effects } = setup([
      'block',
      'border',
      'border-2',
      'data-[checked]:border-2',
      'transition-all',
      'w-32',
      'w-64',
    ]);
    effects.queueStyle(effect(['block', 'border', 'w-32', 'transition-all']));
    effects.requestFlush();
    const previous = [host.outerHTML, surface.outerHTML];
    expect(() =>
      effects.queueStyle(effect(['block', 'border-2', 'w-64', 'transition-all'], 'runtime'))
    ).toThrow();
    expect([host.outerHTML, surface.outerHTML]).toEqual(previous);
    effects.requestFlush();
    expect([host.outerHTML, surface.outerHTML]).toEqual(previous);
    expect(() =>
      effects.queueStyle(
        createRootStyleEffect([
          ...effect(['block', 'border', 'transition-all']).entries,
          ...lowerRootStyleTokens(['border-2'], 'data-[checked]').entries,
        ])
      )
    ).toThrow();
    expect([host.outerHTML, surface.outerHTML]).toEqual(previous);
    effects.requestFlush();
    expect([host.outerHTML, surface.outerHTML]).toEqual(previous);
    effects.queueStyle(effect(['block', 'border', 'w-64', 'transition-all']));
    effects.requestFlush();
    expect(host.getAttribute(ROOT)).toContain('w-64');
    expect(surface.getAttribute('data-pui-style')).toContain('border');
    expect(surface.getAttribute('data-pui-style')).not.toContain('border-2');
    effects.dispose();
  });
  it.each([
    ['block', 'border-b', 'border-2', 'transition-all'],
    ['block', 'border-2', 'border-b', 'transition-all'],
  ])('rejects overlapping animated borders before first projection: %s %s %s %s', (...tokens) => {
    const { host, surface, effects } = setup(['block', 'border-2', 'border-b', 'transition-all']);
    const before = [host.outerHTML, surface.outerHTML];
    expect(() => effects.queueStyle(effect(tokens))).toThrow();
    expect([host.outerHTML, surface.outerHTML]).toEqual(before);
    effects.requestFlush();
    expect([host.outerHTML, surface.outerHTML]).toEqual(before);
    effects.dispose();
  });
  it('admits logical padding without reading writing mode during atomic preflight', () => {
    const { host, surface, effects } = setup(['block', 'px-2']);
    host.style.writingMode = 'vertical-rl';
    document.body.append(host);
    try {
      expect(host.style.writingMode).toBe('vertical-rl');
      expect(() => effects.queueStyle(effect(['block', 'px-2']))).not.toThrow();
      effects.requestFlush();
      expect(host.getAttribute(ROOT)).toBe('block px-2');
      expect(surface.getAttribute('data-pui-style')).toBe('consumer block px-2');
    } finally {
      effects.dispose();
      host.remove();
    }
  });
  it('admits logical padding with directional physical borders only for the verified logical-border recipe and rejects physical padding collisions', () => {
    const tokens = [
      'block',
      'inline-flex',
      'px-2',
      'py-2',
      'ps-2',
      'pe-2',
      'pl-2',
      'border-2',
      'border-b',
      'border-b-0',
      'border-l-2',
      'border-r',
      'border-t-2',
      'border-y',
    ];
    const { host, surface, effects, options } = setup(tokens);
    for (const admitted of [
      ['block', 'px-2', 'border-b'],
      ['inline-flex', 'px-2', 'border-l-2'],
      ['inline-flex', 'py-2', 'border-t-2'],
      ['inline-flex', 'border-2', 'border-b-0', 'py-2'],
      ['inline-flex', 'ps-2', 'border-l-2'],
      ['inline-flex', 'pe-2', 'border-r'],
      ['block', 'px-2', 'border-y'],
    ]) {
      expect(() => effects.queueStyle(effect(admitted))).not.toThrow();
      effects.requestFlush();
      expect(host.getAttribute(ROOT)).toBe(admitted.join(' '));
    }
    const beforeRejected = [host.outerHTML, surface.outerHTML];
    for (const rejected of [
      ['block', 'px-2', 'pl-2'],
      ['block', 'ps-2', 'pl-2'],
    ]) {
      expect(() => effects.queueStyle(effect(rejected))).toThrow(/directional:"pl-2"/);
      expect([host.outerHTML, surface.outerHTML]).toEqual(beforeRejected);
    }
    effects.dispose();

    const stale = createShadowSplitEffectsPort({
      ...options,
      artifact: {
        ...options.artifact,
        cssText: rewriteSplitBaseDeclarations(options.artifact.cssText, (declarations) =>
          declarations.replace('--pui-split-logical-border-recipe: v1;', '')
        ),
      },
    });
    const beforeStale = [host.outerHTML, surface.outerHTML];
    for (const [combo, expected] of [
      [['block', 'px-2', 'border-b'], /directional:"border-b"/],
      [['inline-flex', 'px-2', 'border-l-2'], /directional:"border-l-2"/],
      [['inline-flex', 'py-2', 'border-t-2'], /directional:"border-t-2"/],
      [['inline-flex', 'ps-2', 'border-l-2'], /directional:"border-l-2"/],
      [['block', 'px-2', 'border-y'], /directional:"border-y"/],
    ] as const) {
      expect(() => stale.queueStyle(effect([...combo]))).toThrow(expected);
      expect([host.outerHTML, surface.outerHTML]).toEqual(beforeStale);
      stale.requestFlush();
      expect([host.outerHTML, surface.outerHTML]).toEqual(beforeStale);
    }
    expect(() => stale.queueStyle(effect(['block', 'px-2']))).not.toThrow();
    stale.dispose();
  });
  it('keeps geometry and hit tokens off the surface and rejects old recipes atomically', () => {
    const tokens = [
      'block',
      'translate-y-px',
      'pointer-events-none',
      'will-change-transform',
      'transition-all',
    ];
    const { host, surface, effects, options } = setup(tokens);
    effects.queueStyle(effect(tokens));
    effects.requestFlush();
    expect(surface.getAttribute('data-pui-style')).toBe('consumer block transition-all');
    expect(host.getAttribute(ROOT)).toBe(tokens.join(' '));
    effects.dispose();
    const old = createShadowSplitEffectsPort({
      ...options,
      artifact: {
        ...options.artifact,
        cssText: rewriteSplitBaseDeclarations(options.artifact.cssText, (declarations) =>
          declarations.replace('--pui-split-motion-recipe: h1;', '')
        ),
      },
    });
    expect(() => old.queueStyle(effect(tokens))).toThrow(/H1 recipe.*fix:/);
    expect(host.hasAttribute(ROOT)).toBe(false);
    expect(surface.getAttribute('data-pui-style')).toBe('consumer');
    old.dispose();
  });
  it('routes placement only to host membership and surface/composite to inner membership', () => {
    const { host, surface, effects } = setup();
    effects.queueStyle(effect(['flex', 'w-full', 'p-2', 'border-2', 'bg-primary']));
    expect(host.hasAttribute(ROOT)).toBe(false);
    effects.requestFlush();
    expect(host.getAttribute(ROOT)).toBe('flex w-full p-2 border-2 bg-primary');
    expect(host.hasAttribute('data-pui-style')).toBe(false);
    expect(surface.getAttribute('data-pui-style')).toBe('consumer flex p-2 border-2 bg-primary');
    effects.dispose();
    effects.dispose();
    expect(host.hasAttribute(ROOT)).toBe(false);
    expect(surface.hasAttribute(SURFACE)).toBe(false);
    expect(surface.getAttribute('data-pui-style')).toBe('consumer');
  });

  it('rejects a conditionally lowered composite before changing either target', () => {
    const { host, surface, effects } = setup(['block', 'inline-flex', 'data-[open]:inline-flex']);
    effects.queueStyle(effect(['block']));
    effects.requestFlush();
    const before = [host.outerHTML, surface.outerHTML];
    const conditional = lowerRootStyleTokens(['inline-flex'], 'data-[open]');

    expect(() => effects.queueStyle(conditional)).toThrow(/inline-flex.*conditional-composite/);
    expect([host.outerHTML, surface.outerHTML]).toEqual(before);
    effects.requestFlush();
    expect([host.outerHTML, surface.outerHTML]).toEqual(before);
    effects.dispose();
  });

  it.each(['translate-x-2', 'inline-grid', 'w-96', 'transition-all'])(
    'rejects %s before either target changes, including runtime origin in diagnostics',
    (token) => {
      const { host, surface, effects } = setup();
      effects.queueStyle(effect(['bg-primary']));
      effects.requestFlush();
      const before = [host.outerHTML, surface.outerHTML];
      let diagnostic = '';
      try {
        effects.queueStyle(effect(['bg-black', token], 'runtime'));
      } catch (error) {
        diagnostic = String(error);
      }
      expect(diagnostic).toMatch(/pilot.*runtime token/);
      expect(diagnostic).toMatch(/fix: .+/);
      expect([host.outerHTML, surface.outerHTML]).toEqual(before);
      effects.requestFlush();
      expect([host.outerHTML, surface.outerHTML]).toEqual(before);
      effects.dispose();
    }
  );

  it('rejects initial unresolved effects with no marker or token residue', () => {
    const { host, surface, effects } = setup();
    expect(() => effects.queueStyle(effect(['bg-primary', 'invisible']))).toThrow(/unresolved/);
    expect(host.hasAttribute(ROOT)).toBe(false);
    expect(surface.hasAttribute(SURFACE)).toBe(false);
    expect(surface.getAttribute('data-pui-style')).toBe('consumer');
    effects.dispose();
  });

  it('rejects fallback tokens absent from the artifact before changing either target', () => {
    const { host, surface, effects } = setup();
    effects.queueStyle(effect(['bg-primary']));
    effects.requestFlush();
    const before = [host.outerHTML, surface.outerHTML];
    const lowered = lowerRootStyleTokens(['p-4'], 'dark');
    let diagnostic = '';
    try {
      effects.queueStyle(
        createRootStyleEffect([
          ...lowered.entries,
          resolveRootStyleEntry('extension-token', 'setup'),
        ])
      );
    } catch (error) {
      diagnostic = String(error);
    }
    expect(diagnostic).toMatch(/extension-token.*missing token/);
    expect(diagnostic).toMatch(/fix: companion or change\/remove token/);
    effects.requestFlush();
    expect([host.outerHTML, surface.outerHTML]).toEqual(before);
    effects.dispose();
  });

  it('rejects recipe and token receipts that exist only in comments or unrelated selectors', () => {
    const { host, surface, effects, options } = setup();
    effects.dispose();
    const before = [host.outerHTML, surface.outerHTML];
    const oldBase = rewriteSplitBaseDeclarations(options.artifact.cssText, (declarations) =>
      declarations.replace('--pui-split-motion-recipe: h1;', '')
    );
    const commentOnlyRecipe = createShadowSplitEffectsPort({
      ...options,
      artifact: {
        ...options.artifact,
        cssText: oldBase.replace(
          '@layer proto-ui {',
          '@layer proto-ui {\n/* --pui-split-motion-recipe: h1; */'
        ),
      },
    });
    expect(() => commentOnlyRecipe.queueStyle(effect(['transition-all']))).toThrow(/H1 recipe/);
    commentOnlyRecipe.dispose();

    const receipt = `:host([${ROOT}~="bg-primary"])`;
    const unrelatedReceipt = createShadowSplitEffectsPort({
      ...options,
      artifact: {
        ...options.artifact,
        cssText: options.artifact.cssText.replace(
          receipt,
          `[data-proof='${receipt}'] /* ${receipt} */`
        ),
      },
    });
    expect(() => unrelatedReceipt.queueStyle(effect(['bg-primary']))).toThrow(/missing token/);
    expect([host.outerHTML, surface.outerHTML]).toEqual(before);
    unrelatedReceipt.dispose();
  });

  it('rejects a compiled token receipt with an unrelated required host gate', () => {
    const { host, surface, effects, options } = setup(['block', 'w-full']);
    effects.dispose();
    const before = [host.outerHTML, surface.outerHTML];
    const gated = createShadowSplitEffectsPort({
      ...options,
      artifact: {
        ...options.artifact,
        cssText: options.artifact.cssText.replaceAll(
          `[${ROOT}~="w-full"]`,
          `[${ROOT}~="w-full"][data-never]`
        ),
      },
    });

    expect(() => gated.queueStyle(effect(['block', 'w-full']))).toThrow(/w-full.*missing token/);
    expect([host.outerHTML, surface.outerHTML]).toEqual(before);
    gated.dispose();
  });

  it('rejects the sizing recipe when the artifact is behind an unrelated conditional gate', () => {
    const { host, surface, effects, options } = setup(['block', 'w-full']);
    effects.dispose();
    const before = [host.outerHTML, surface.outerHTML];

    expect(() =>
      createShadowSplitEffectsPort({
        ...options,
        artifact: {
          ...options.artifact,
          cssText: `@supports (display: definitely-not-a-value) {${options.artifact.cssText}}`,
        },
      })
    ).toThrow(/sizing-recipe/);
    expect([host.outerHTML, surface.outerHTML]).toEqual(before);
  });

  it.each([
    'display: grid;',
    '--pui-split-padding-top: 0px;',
    'padding-top: var(--pui-split-padding-top);',
    'border-top-width: var(--pui-split-border-top);',
  ])('rejects a sizing recipe missing the base declaration %s', (declaration) => {
    const { host, surface, effects, options } = setup(['block', 'w-full']);
    effects.dispose();
    const before = [host.outerHTML, surface.outerHTML];
    const cssText = options.artifact.cssText.replace(declaration, '');
    expect(cssText).not.toBe(options.artifact.cssText);

    expect(() =>
      createShadowSplitEffectsPort({
        ...options,
        artifact: { ...options.artifact, cssText },
      })
    ).toThrow(/sizing-recipe/);
    expect([host.outerHTML, surface.outerHTML]).toEqual(before);
  });

  it('rejects a compiled token receipt behind an unrelated conditional gate', () => {
    const { host, surface, effects, options } = setup(['block', 'w-full']);
    effects.dispose();
    const before = [host.outerHTML, surface.outerHTML];
    const gated = createShadowSplitEffectsPort({
      ...options,
      artifact: {
        ...options.artifact,
        cssText: wrapMatchingRulesInFalseSupports(
          options.artifact.cssText,
          `:host([${ROOT}~="w-full"])`
        ),
      },
    });

    expect(() => gated.queueStyle(effect(['block', 'w-full']))).toThrow(/w-full.*missing token/);
    expect([host.outerHTML, surface.outerHTML]).toEqual(before);
    gated.dispose();
  });

  it('rejects a self-consistent receipt whose declarations differ from the canonical recipe', () => {
    const { host, surface, effects, options } = setup(['block', 'w-full']);
    effects.dispose();
    const before = [host.outerHTML, surface.outerHTML];
    const selector = `:host([${ROOT}~="w-full"])`;
    const altered = createShadowSplitEffectsPort({
      ...options,
      artifact: {
        ...options.artifact,
        cssText: rewriteSplitRuleDeclarations(options.artifact.cssText, selector, (declarations) =>
          declarations.replace('width: 100%;', 'color: red;')
        ),
      },
    });

    expect(() => altered.queueStyle(effect(['block', 'w-full']))).toThrow(/w-full.*missing token/);
    expect([host.outerHTML, surface.outerHTML]).toEqual(before);
    altered.dispose();
  });

  it('treats recomputed non-sizing receipts as companion integrity, not canonical authentication', () => {
    const { host, surface, effects, options } = setup(['block', 'bg-primary']);
    effects.dispose();
    const selector = `:host([${ROOT}~="bg-primary"]) > [${SURFACE}][data-pui-style~="bg-primary"]`;
    const cssText = rewriteSplitRuleDeclarations(
      options.artifact.cssText,
      selector,
      (declarations) => declarations.replace('background-color: var(--pui-primary);', 'color: red;')
    );
    expect(cssText).not.toBe(options.artifact.cssText);
    const selfConsistent = createShadowSplitEffectsPort({
      ...options,
      artifact: { ...options.artifact, cssText },
    });

    expect(() => selfConsistent.queueStyle(effect(['block', 'bg-primary']))).not.toThrow();
    selfConsistent.requestFlush();
    expect(host.getAttribute(ROOT)).toBe('block bg-primary');
    expect(surface.getAttribute('data-pui-style')).toContain('bg-primary');
    selfConsistent.dispose();
  });

  it('rejects receipts nested in an invalid list-form layer block', () => {
    const { host, surface, effects, options } = setup(['block', 'w-full']);
    effects.dispose();
    const before = [host.outerHTML, surface.outerHTML];
    const cssText = options.artifact.cssText.replaceAll(
      '@layer proto-ui {',
      '@layer proto-ui, extra {'
    );

    expect(() =>
      createShadowSplitEffectsPort({
        ...options,
        artifact: { ...options.artifact, cssText },
      })
    ).toThrow(/sizing-recipe/);
    expect([host.outerHTML, surface.outerHTML]).toEqual(before);
  });

  it('accepts the generated unconditional layer wrapper case-insensitively', () => {
    const { host, effects, options } = setup(['block', 'w-full']);
    effects.dispose();
    const layered = createShadowSplitEffectsPort({
      ...options,
      artifact: {
        ...options.artifact,
        cssText: options.artifact.cssText.replaceAll('@layer proto-ui', '@LAYER proto-ui'),
      },
    });

    layered.queueStyle(effect(['block', 'w-full']));
    layered.requestFlush();
    expect(host.getAttribute(ROOT)).toBe('block w-full');
    layered.dispose();
  });

  it('rejects a compiled token receipt embedded in an invalid selector list', () => {
    const { host, surface, effects, options } = setup(['block', 'w-full']);
    effects.dispose();
    const before = [host.outerHTML, surface.outerHTML];
    const receipt = `:host([${ROOT}~="w-full"])`;
    const invalidList = createShadowSplitEffectsPort({
      ...options,
      artifact: {
        ...options.artifact,
        cssText: options.artifact.cssText.replaceAll(receipt, `${receipt}, :pui-nonexistent`),
      },
    });

    expect(() => invalidList.queueStyle(effect(['block', 'w-full']))).toThrow(
      /w-full.*missing token/
    );
    expect([host.outerHTML, surface.outerHTML]).toEqual(before);
    invalidList.dispose();
  });

  it('rejects a compiled token receipt whose declaration recipe was altered', () => {
    const { host, surface, effects, options } = setup(['block', 'w-full']);
    effects.dispose();
    const before = [host.outerHTML, surface.outerHTML];
    const receipt = `:host([${ROOT}~="w-full"])`;
    const cssText = options.artifact.cssText.replace(
      `${receipt} {\n    width: 100%;`,
      `${receipt} {\n    color: red;`
    );
    expect(cssText).not.toBe(options.artifact.cssText);
    const altered = createShadowSplitEffectsPort({
      ...options,
      artifact: { ...options.artifact, cssText },
    });

    expect(() => altered.queueStyle(effect(['block', 'w-full']))).toThrow(/w-full.*missing token/);
    expect([host.outerHTML, surface.outerHTML]).toEqual(before);
    altered.dispose();
  });

  it('retains punctuation inside the compiled token selector value', () => {
    const token = 'transition-[color,box-shadow]';
    const { host, effects } = setup(['block', token]);
    effects.queueStyle(effect(['block', token]));
    effects.requestFlush();
    expect(host.getAttribute(ROOT)).toBe(`block ${token}`);
    effects.dispose();
  });

  it('preserves fallback provenance when the exact physical token belongs to the artifact', () => {
    const { host, surface, effects, options } = setup();
    effects.dispose();
    const admitted = createShadowSplitEffectsPort({
      ...options,
      artifact: {
        ...options.artifact,
        cssText: `${options.artifact.cssText}\n:host([${ROOT}~="extension-token"]) {}`,
      },
    });
    const lowered = lowerRootStyleTokens(['p-4'], 'dark');
    admitted.queueStyle(
      createRootStyleEffect([...lowered.entries, resolveRootStyleEntry('extension-token', 'setup')])
    );
    admitted.requestFlush();
    expect(host.getAttribute(ROOT)).toBe('dark:p-4 extension-token');
    expect(surface.getAttribute('data-pui-style')).toBe('consumer dark:p-4 extension-token');
    admitted.dispose();
  });

  it('rolls back both targets after an injected DOM write failure', () => {
    const { host, surface, effects } = setup();
    effects.queueStyle(effect(['bg-primary']));
    effects.requestFlush();
    const before = [host.outerHTML, surface.outerHTML];
    const set = surface.setAttribute.bind(surface);
    let failOnce = true;
    vi.spyOn(surface, 'setAttribute').mockImplementation((name, value) => {
      set(name, value);
      if (name === 'data-pui-style' && failOnce) {
        failOnce = false;
        throw new Error('injected host failure');
      }
    });
    effects.queueStyle(effect(['bg-black']));
    expect(() => effects.requestFlush()).toThrow('injected host failure');
    expect([host.outerHTML, surface.outerHTML]).toEqual(before);
    effects.queueStyle(effect(['bg-black']));
    effects.requestFlush();
    expect(surface.getAttribute('data-pui-style')).toBe('consumer bg-black');
    effects.dispose();
  });

  it('enforces exclusive ownership and can rebind after disposal', () => {
    const { effects, options } = setup();
    expect(() => createShadowSplitEffectsPort(options)).toThrow(/projection-owned/);
    effects.dispose();
    const next = createShadowSplitEffectsPort(options);
    expect(() => effects.queueStyle(effect([]))).toThrow(/disposed/);
    next.dispose();
  });

  it('keeps each flush snapshot coherent when another effect is queued during a write', () => {
    const { host, surface, effects } = setup();
    const set = host.setAttribute.bind(host);
    let queued = false;
    vi.spyOn(host, 'setAttribute').mockImplementation((name, value) => {
      set(name, value);
      if (name === ROOT && !queued) {
        queued = true;
        effects.queueStyle(effect(['bg-black']));
      }
    });
    effects.queueStyle(effect(['bg-primary']));
    effects.requestFlush();
    expect(host.getAttribute(ROOT)).toBe('bg-primary');
    expect(surface.getAttribute('data-pui-style')).toBe('consumer bg-primary');
    effects.requestFlush();
    expect(host.getAttribute(ROOT)).toBe('bg-black');
    expect(surface.getAttribute('data-pui-style')).toBe('consumer bg-black');
    effects.dispose();
  });

  it('attempts all owned cleanup even if clearing surface tokens throws', () => {
    const { host, surface, effects, options } = setup();
    effects.queueStyle(effect(['p-2']));
    effects.requestFlush();
    const set = surface.setAttribute.bind(surface);
    const spy = vi.spyOn(surface, 'setAttribute').mockImplementation((name, value) => {
      set(name, value);
      if (name === 'data-pui-style') throw new Error('cleanup failure');
    });
    expect(() => effects.dispose()).toThrow('cleanup failure');
    expect(host.hasAttribute(ROOT)).toBe(false);
    expect(surface.hasAttribute(SURFACE)).toBe(false);
    spy.mockRestore();
    createShadowSplitEffectsPort(options).dispose();
  });

  it('drains a reentrant flush request after completing the current coherent projection', () => {
    const { host, surface, effects } = setup();
    const set = host.setAttribute.bind(host);
    let queued = false;
    vi.spyOn(host, 'setAttribute').mockImplementation((name, value) => {
      set(name, value);
      if (name === ROOT && !queued) {
        queued = true;
        effects.queueStyle(effect(['bg-black']));
        effects.requestFlush();
      }
    });
    effects.queueStyle(effect(['bg-primary']));
    effects.requestFlush();
    expect(host.getAttribute(ROOT)).toBe('bg-black');
    expect(surface.getAttribute('data-pui-style')).toBe('consumer bg-black');
    effects.dispose();
  });

  it('rejects border-y with logical padding on stale companions and border-[3px] / border-y animated width transitions', () => {
    const { effects: logicalEffects, options: logicalOptions } = setup(['py-2', 'border-y']);
    logicalEffects.dispose();
    const staleLogicalEffects = createShadowSplitEffectsPort({
      ...logicalOptions,
      artifact: {
        ...logicalOptions.artifact,
        cssText: rewriteSplitBaseDeclarations(logicalOptions.artifact.cssText, (declarations) =>
          declarations.replace('--pui-split-logical-border-recipe: v1;', '')
        ),
      },
    });
    expect(() => staleLogicalEffects.queueStyle(effect(['py-2', 'border-y']))).toThrow(
      /directional:"border-y"/
    );
    staleLogicalEffects.dispose();

    const { effects: arbitraryWidthEffects } = setup([
      'transition-all',
      'border-2',
      'hover:border-[3px]',
    ]);
    expect(() =>
      arbitraryWidthEffects.queueStyle(
        createRootStyleEffect([
          ...effect(['transition-all', 'border-2']).entries,
          ...lowerRootStyleTokens(['border-[3px]'], 'hover').entries,
        ])
      )
    ).toThrow(/used-value-rounding/);
    arbitraryWidthEffects.dispose();

    const { effects: axisWidthEffects } = setup(['transition-all', 'border-0', 'hover:border-y']);
    expect(() =>
      axisWidthEffects.queueStyle(
        createRootStyleEffect([
          ...effect(['transition-all', 'border-0']).entries,
          ...lowerRootStyleTokens(['border-y'], 'hover').entries,
        ])
      )
    ).toThrow(/used-value-rounding/);
    axisWidthEffects.dispose();
  });
});
