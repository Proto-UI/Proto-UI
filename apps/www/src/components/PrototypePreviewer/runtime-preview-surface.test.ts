import { afterEach, describe, expect, it, vi } from 'vitest';
import { createRuntimePreviewSurface, runtimePreviewRecipe } from './runtime-preview-surface';
import { runtimePreviewFamily } from '../site-library-family';
import { collectPrototypeIds, type DemoSetupContext, type DemoSpec } from './demo-types';
import { assertProjectionRecipeClosure } from './projection-composition';
import { PROJECTION_FAMILY_MANIFESTS, type ProjectionFamilyManifest } from './projection-families';
import { registerPrototype } from './registry';
import { renderDemo } from './demo-renderer';
import { registerPreviewMaterialProvider } from './preview-material-provider';
import bootstrapDialog from '../../content/docs/demo-duostrap-dialog.demo';
import Toggle from '../../../../../packages/prototypes/shadcn/src/toggle/toggle.proto';

// Exercise the real adapters with the repository's installed framework versions.
// Only the CDN loader is replaced; hosted-browser coverage exercises the website URLs.
vi.mock('./runtimes/react-runtime', async () => {
  const { createRequire } = await import('node:module');
  const require = createRequire(process.cwd() + '/packages/adapters/react/package.json');
  return {
    loadReact: async () => ({
      React: require('react'),
      ReactDOM: { ...require('react-dom'), ...require('react-dom/client') },
    }),
  };
});
vi.mock('./runtimes/vue-runtime', async () => {
  const { createRequire } = await import('node:module');
  const require = createRequire(process.cwd() + '/apps/www/package.json');
  return { loadVue: async () => require('vue') };
});
vi.mock('./runtimes/vue2-runtime', async (original) => {
  const current = await original<typeof import('./runtimes/vue2-runtime')>();
  const { createRequire } = await import('node:module');
  const require = createRequire(process.cwd() + '/packages/adapters/vue2/package.json');
  return { ...current, loadVue2: async () => require('vue') };
});

afterEach(() => {
  document.body.replaceChildren();
  document.documentElement.removeAttribute('data-site-library-family');
});

describe('RuntimeBox canvas composition', () => {
  it('preserves original recipe identity and forwards only child refs with one cleanup', async () => {
    const cleanup = vi.fn();
    const setup = vi.fn((_context: DemoSetupContext) => cleanup);
    const child: DemoSpec = {
      type: 'demo',
      root: { kind: 'box', ref: 'original', children: ['Content'] },
      setup,
    };
    const surface = createRuntimePreviewSurface(child, 'brutalist');
    if (surface.demo.root.kind !== 'box') throw new Error('Expected composition');
    const content = surface.demo.root.children![1];
    if (typeof content === 'string' || content.kind !== 'box')
      throw new Error('Expected source container');
    expect(content.children![0]).toBe(child.root);
    const host = document.createElement('div');
    document.body.append(host);
    const result = await renderDemo({ runtime: 'wc', host, demo: surface.demo });
    await surface.ready;
    expect(Object.keys(setup.mock.calls[0]![0].refs)).toEqual(['original']);
    await result.destroy();
    await result.destroy();
    await surface.setAppearance('shadcn', { '--pui-background': '#fff' });
    expect(cleanup).toHaveBeenCalledTimes(1);
  });

  it('keeps content and independent shell recipe closures separate', () => {
    for (const family of ['shadcn', 'brutalist'] as const) {
      for (const component of ['button', 'select', 'dialog', 'tooltip', 'scroll-area'] as const) {
        const original = (PROJECTION_FAMILY_MANIFESTS[family] as ProjectionFamilyManifest).families[
          component
        ]!;
        if (!original) {
          expect(() => runtimePreviewRecipe(family, component)).toThrow(/unavailable/);
          continue;
        }
        const recipe = runtimePreviewRecipe(family, component);
        expect(recipe.prototypeIds).toEqual([...original.recipePrototypeIds]);
        expect(recipe.rootPrototypeId).not.toBe(`${family}-surface-root`);
      }
    }
    const child: DemoSpec = {
      type: 'demo',
      root: { kind: 'proto', prototypeId: 'original-component' },
    };
    const ids = new Set<string>();
    collectPrototypeIds(createRuntimePreviewSurface(child, 'shadcn').demo.root, ids);
    expect([...ids]).toEqual(['original-component']);
  });

  it('admits the authored Bootstrap Dialog with its complete runtime recipe', () => {
    const family = 'duostrap';
    const surface = createRuntimePreviewSurface(bootstrapDialog, family);
    const recipe = runtimePreviewRecipe(family, 'dialog');
    assertProjectionRecipeClosure(surface.demo.root, recipe.prototypeIds, recipe.id);
  });

  it('retains the Liquid Glass passive frame when a provider has no visible scene canvas', async () => {
    const host = document.createElement('div');
    document.body.append(host);
    const unregister = registerPreviewMaterialProvider(host, () => null);
    const surface = createRuntimePreviewSurface(
      { type: 'demo', root: { kind: 'box', children: ['Plain content'] } },
      'liquid-glass'
    );
    try {
      const result = await renderDemo({ runtime: 'wc', host, demo: surface.demo });
      try {
        await surface.ready;
        const frame = host.querySelector('.pui-runtime-preview-surface')!;
        expect(frame.closest('[data-material-scene]')).toBeNull();
        const tokens = (frame.getAttribute('data-pui-style') || frame.className).split(/\s+/);
        expect(tokens).toContain('border');
        expect(tokens).not.toContain('border-0');
        expect(tokens).toContain('rounded-xl');
        expect(tokens).not.toContain('rounded-none');
      } finally {
        await result.destroy();
      }
    } finally {
      unregister();
    }
  });

  for (const family of ['duostrap', 'liquid-glass'] as const) {
    for (const runtime of ['wc', 'react', 'vue', 'vue2'] as const) {
      it(`${family}/${runtime}: owns a neutral partial-family canvas without aliasing Shadcn or the demonstrated Button`, async () => {
        const prototype =
          family === 'liquid-glass'
            ? (
                await import('../../../../../packages/prototypes/liquid-glass/src/button/button.proto')
              ).default
            : (await import('../../../../../packages/prototypes/duostrap/src/button/button.proto'))
                .default;
        registerPrototype(`${family}-button`, prototype);
        let context!: DemoSetupContext;
        const onClick = vi.fn();
        const cleanup = vi.fn();
        const child: DemoSpec = {
          type: 'demo',
          root: {
            kind: 'proto',
            prototypeId: `${family}-button`,
            ref: 'actual-button',
            children: ['Actual partial-family Button'],
          },
          setup(next) {
            context = next;
            // The outward signal is delivered per profile: a Web Component
            // listener prop, a React handler prop or a Vue listener.
            // M-EXPOSE-EVENT-0001 states that these are profile-specific
            // translations with no cross-host equivalence yet, so the
            // activation is delivered through the sanctioned runtime channel
            // rather than through a Web Component CustomEvent.
            next.api.setProps('actual-button', { onClick });
            return () => {
              cleanup();
            };
          },
        };
        const surface = createRuntimePreviewSurface(
          child,
          family,
          {
            '--pui-background': '#123456',
          },
          runtime
        );
        expect(surface.demo.root.kind).toBe('box');
        expect(runtimePreviewRecipe(family, 'button').prototypeIds).toEqual([`${family}-button`]);
        // The closed Select recipe declares the family's own Select parts,
        // including the structural Surface, Viewport, ItemText, Group, Label
        // and Separator parts this family projects.
        expect(runtimePreviewRecipe(family, 'select').prototypeIds).toEqual([
          `${family}-select-root`,
          `${family}-select-trigger`,
          `${family}-select-value`,
          `${family}-select-content`,
          `${family}-select-item`,
          `${family}-select-surface`,
          `${family}-select-viewport`,
          `${family}-select-item-text`,
          `${family}-select-group`,
          `${family}-select-label`,
          `${family}-select-separator`,
          `${family}-button`,
        ]);
        expect(() =>
          runtimePreviewRecipe(
            family,
            '__unregistered_component__' as Parameters<typeof runtimePreviewRecipe>[1]
          )
        ).toThrow(/unavailable/);
        const host = document.createElement('div');
        document.body.append(host);
        const result = await renderDemo({ runtime, host, demo: surface.demo });
        await surface.ready;
        try {
          let frame = host.querySelector<HTMLElement>('.pui-runtime-preview-surface')!;
          const button = context.refs['actual-button'];
          await vi.waitFor(() => expect(button.getAttribute('role')).toBe('button'));
          const tokens = frame.getAttribute('data-pui-style') || frame.className;
          const paintTokens = tokens.split(/\s+/);
          if (family === 'duostrap') {
            expect(paintTokens).toContain('border');
            expect(paintTokens).toContain('rounded-[4px]');
            expect(paintTokens).not.toContain('rounded-xl');
          } else {
            expect(paintTokens).toContain('rounded-xl');
          }
          expect(paintTokens).not.toContain('rounded-none');
          expect(tokens).not.toContain('backdrop-blur');
          expect(frame.style.getPropertyValue('--pui-background')).toBe('#123456');
          expect(frame.getAttribute('role')).toBeNull();
          expect(frame.getAttribute('tabindex')).toBeNull();
          expect(frame.contains(button)).toBe(true);
          expect(Object.keys(context.refs)).toEqual(['actual-button']);
          button.click();
          expect(onClick).toHaveBeenCalledTimes(1);
          button.focus();
          await surface.setAppearance(family, { '--pui-background': '#654321' });
          expect(context.refs['actual-button']).toBe(button);
          expect(document.activeElement).toBe(button);
          expect(frame.style.getPropertyValue('--pui-background')).toBe('#654321');
          button.click();
          expect(onClick).toHaveBeenCalledTimes(2);
        } finally {
          await result.destroy();
        }
        expect(cleanup).toHaveBeenCalledTimes(1);
      }, 15000);
    }
  }

  it('rejects unknown canvas families instead of falling back to another family', () => {
    const child: DemoSpec = { type: 'demo', root: { kind: 'box', children: ['Actual source'] } };
    const unknown = 'unknown-family' as Parameters<typeof createRuntimePreviewSurface>[1];
    expect(() => createRuntimePreviewSurface(child, unknown)).toThrow(/unsupported canvas family/);
    const surface = createRuntimePreviewSurface(child, 'brutalist');
    expect(() => surface.setAppearance(unknown, {})).toThrow(/unsupported canvas family/);
    expect(runtimePreviewRecipe('brutalist', 'button').prototypeIds).toEqual(['brutalist-button']);
  });

  it('rejects a child ref collision instead of taking over the demonstrated instance', () => {
    expect(() =>
      createRuntimePreviewSurface(
        { type: 'demo', root: { kind: 'box', ref: '__website_runtime_preview_surface__' } },
        'shadcn'
      )
    ).toThrow(/reserved surface ref/);
  });

  it('honors a fixed family before document presentation and resolves current generic ancestry', () => {
    const root = document.createElement('section');
    document.body.append(root);
    document.documentElement.dataset.siteLibraryFamily = 'brutalist';
    expect(runtimePreviewFamily(root)).toBe('brutalist');
    root.dataset.projectionFamily = 'shadcn';
    expect(runtimePreviewFamily(root)).toBe('shadcn');
    delete root.dataset.projectionFamily;
    document.documentElement.dataset.siteLibraryFamily = 'shadcn';
    expect(runtimePreviewFamily(root)).toBe('shadcn');
  });

  for (const runtime of ['wc', 'react', 'vue', 'vue2'] as const) {
    it(`${runtime}: keeps the demonstrated uncontrolled state and activation after a surface family change`, async () => {
      registerPrototype('shadcn-toggle', Toggle);
      let context!: DemoSetupContext;
      const cleanup = vi.fn();
      const child: DemoSpec = {
        type: 'demo',
        root: {
          kind: 'proto',
          prototypeId: 'shadcn-toggle',
          ref: 'toggle',
          children: ['Keep my state'],
        },
        setup(next) {
          context = next;
          return cleanup;
        },
      };
      const surface = createRuntimePreviewSurface(child, 'shadcn', {}, runtime);
      const host = document.createElement('div');
      document.body.append(host);
      const result = await renderDemo({ runtime, host, demo: surface.demo });
      await surface.ready;
      try {
        const toggle = context.refs.toggle!;
        const toggleControl = toggle.matches('[role="button"]')
          ? toggle
          : (toggle.querySelector<HTMLElement>('[role="button"]') ?? toggle);
        const active = () => (context.api.getExposes('toggle')?.active as { get(): boolean }).get();
        toggleControl.click();
        await vi.waitFor(() => expect(active()).toBe(true));
        toggleControl.focus();
        await surface.setAppearance('brutalist', {
          '--pui-background': '#fff',
          '--pui-foreground': '#000',
        });
        await vi.waitFor(() => {
          const el = host.querySelector('.pui-runtime-preview-surface');
          expect(el?.getAttribute('data-pui-style') || el?.className).toContain('rounded-base');
        });
        expect(context.refs.toggle).toBe(toggle);
        expect(active()).toBe(true);
        expect(document.activeElement).toBe(toggleControl);
        toggleControl.click();
        await vi.waitFor(() => expect(active()).toBe(false));
      } finally {
        await result.destroy();
      }
      expect(cleanup).toHaveBeenCalledTimes(1);
    }, 15000);
    it(`${runtime}: projects the real slot, keeps native node/focus identity on family/theme update and revokes cleanup`, async () => {
      let context!: DemoSetupContext;
      const cleanup = vi.fn();
      const setup = vi.fn((next: DemoSetupContext) => {
        context = next;
        return cleanup;
      });
      const child: DemoSpec = {
        type: 'demo',
        root: {
          kind: 'box',
          tag: 'a',
          ref: 'original-link',
          attrs: { href: '#destination', 'aria-label': 'Original link' },
          children: ['Selectable original content'],
        },
        setup,
      };
      const surface = createRuntimePreviewSurface(
        child,
        'shadcn',
        { '--pui-background': '#fff' },
        runtime
      );
      const host = document.createElement('div');
      document.body.append(host);
      const result = await renderDemo({ runtime, host, demo: surface.demo });
      await surface.ready;
      try {
        const link = host.querySelector('a')!;
        let frame = host.querySelector<HTMLElement>('.pui-runtime-preview-surface')!;
        expect(context.refs['original-link']).toBe(link);
        expect(frame.contains(link)).toBe(true);
        expect(frame.getAttribute('role')).toBeNull();
        expect(frame.getAttribute('tabindex')).toBeNull();
        const surfaceTokens = (el: Element) => el.getAttribute('data-pui-style') || el.className;
        expect(surfaceTokens(frame)).toContain('rounded-xl');
        expect(surfaceTokens(frame)).not.toContain('shadow-');
        link.focus();
        expect(document.activeElement).toBe(link);
        await surface.setAppearance('brutalist', {
          '--pui-background': '#111',
          '--pui-foreground': '#fff',
        });
        frame = host.querySelector<HTMLElement>('.pui-runtime-preview-surface')!;
        expect(surfaceTokens(frame)).toContain('rounded-base');
        expect(surfaceTokens(frame)).not.toContain('shadow-');
        expect(host.querySelector('a')).toBe(link);
        expect(document.activeElement).toBe(link);
        expect(link.getAttribute('href')).toBe('#destination');
        expect(link.getAttribute('aria-label')).toBe('Original link');
        await surface.setAppearance('brutalist', { '--pui-background': '#000' });
        expect(frame.style.getPropertyValue('--pui-foreground')).toBe('');
        expect(surfaceTokens(frame)).not.toContain('shadow-');
        expect(host.querySelector('a')).toBe(link);
        expect(setup).toHaveBeenCalledTimes(1);
        await result.destroy();
        expect(cleanup).toHaveBeenCalledTimes(1);
        expect(link.isConnected).toBe(false);
        await surface.setAppearance('shadcn', { '--pui-background': '#ccc' });
        expect(link.isConnected).toBe(false);
      } finally {
        await result.destroy();
      }
    }, 15000);
  }
});

describe('passive public shell lease interruption', () => {
  for (const runtime of ['wc', 'react', 'vue', 'vue2'] as const) {
    it(`${runtime}: latest family wins while the original focused content and state survive`, async () => {
      registerPrototype('shadcn-toggle', Toggle);
      let context!: DemoSetupContext;
      const cleanup = vi.fn();
      const child: DemoSpec = {
        type: 'demo',
        root: {
          kind: 'proto',
          prototypeId: 'shadcn-toggle',
          ref: 'retained',
          children: ['Retained toggle'],
        },
        setup(next) {
          context = next;
          return cleanup;
        },
      };
      const shell = createRuntimePreviewSurface(child, 'shadcn', {}, runtime);
      const host = document.createElement('div');
      document.body.append(host);
      const rendered = await renderDemo({ runtime, host, demo: shell.demo });
      await shell.ready;
      const toggle = context.refs.retained!;
      const toggleControl = toggle.matches('[role="button"]')
        ? toggle
        : (toggle.querySelector<HTMLElement>('[role="button"]') ?? toggle);
      toggleControl.click();
      toggleControl.focus();
      const first = shell.setAppearance('brutalist', { '--pui-background': '#111' });
      const second = shell.setAppearance('shadcn', { '--pui-background': '#222' });
      const third = shell.setAppearance('brutalist', { '--pui-background': '#333' });
      await Promise.all([first, second, third]);
      expect(context.refs.retained).toBe(toggle);
      expect((context.api.getExposes('retained')!.active as { get(): boolean }).get()).toBe(true);
      expect(document.activeElement).toBe(toggleControl);
      expect(host.querySelectorAll('.pui-runtime-preview-surface')).toHaveLength(1);
      const finalSurface = host.querySelector('.pui-runtime-preview-surface')!;
      expect(finalSurface.getAttribute('data-pui-style') || finalSurface.className).toContain(
        'rounded-base'
      );
      await rendered.destroy();
      expect(cleanup).toHaveBeenCalledTimes(1);
      expect(host.querySelectorAll('.pui-runtime-preview-surface')).toHaveLength(0);
    });
    it(`${runtime}: restores a removed borrowed source before teardown and rejects late publication`, async () => {
      const cleanup = vi.fn();
      const shell = createRuntimePreviewSurface(
        {
          type: 'demo',
          root: { kind: 'box', ref: 'source', children: ['Source text'] },
          setup: () => cleanup,
        },
        'shadcn',
        {},
        runtime
      );
      const host = document.createElement('div');
      document.body.append(host);
      const rendered = await renderDemo({ runtime, host, demo: shell.demo });
      await shell.ready;
      const borrowed = host.querySelector<HTMLElement>(
        '[data-passive-shell-slot]'
      )!.firstElementChild!;
      borrowed.remove();
      const pending = shell.setAppearance('brutalist', {});
      await rendered.destroy();
      await pending;
      await shell.setAppearance('shadcn', {});
      expect(cleanup).toHaveBeenCalledTimes(1);
      expect(host.textContent).toBe('');
      expect(host.querySelector('[data-passive-shell-slot]')).toBeNull();
    });
  }
  it('reserves both shell and borrowed-content refs recursively', () => {
    for (const ref of [
      '__website_runtime_preview_surface__',
      '__website_runtime_preview_surface__-content',
    ])
      expect(() =>
        createRuntimePreviewSurface(
          { type: 'demo', root: { kind: 'box', children: [{ kind: 'box', ref }] } },
          'shadcn'
        )
      ).toThrow('reserved surface ref');
  });

  it('invokes child.setup cleanup if createPassiveShellComposition throws synchronously', async () => {
    const cleanup = vi.fn();
    const shell = createRuntimePreviewSurface(
      {
        type: 'demo',
        root: { kind: 'box', ref: 'inner', children: ['Hello'] },
        setup: ({ refs }) => {
          // Detach the borrowed content carrier so createPassiveShellComposition throws on parentNode.style.
          refs.inner?.parentElement?.remove();
          return cleanup;
        },
      },
      'shadcn',
      {},
      'wc'
    );
    const host = document.createElement('div');
    document.body.append(host);
    try {
      await expect(renderDemo({ runtime: 'wc', host, demo: shell.demo })).rejects.toThrow();
      expect(cleanup).toHaveBeenCalledTimes(1);
    } finally {
      host.remove();
    }
  });
});

describe('RuntimeBox explicit child material stages versus the independent shell', () => {
  const stagedChild = (): DemoSpec => ({
    type: 'demo',
    root: {
      kind: 'box',
      children: ['one', 'two', 'three', 'four'].map((ref) => ({
        kind: 'box' as const,
        ref,
        materialStage: { mountRef: `${ref}Flow`, overlayRef: `${ref}Overlay` },
        children: [
          { kind: 'box' as const, ref: `${ref}Flow`, children: [ref] },
          { kind: 'box' as const, ref: `${ref}Overlay` },
        ],
      })),
    },
  });
  it('keeps four explicit stages with a real Liquid shell and through family replacements', async () => {
    const child = stagedChild();
    const surface = createRuntimePreviewSurface(child, 'liquid-glass');
    const host = document.createElement('div');
    document.body.append(host);
    // The automatic opt-out cannot disable explicit stage attachment.
    const result = await renderDemo({
      runtime: 'wc',
      host,
      demo: surface.demo,
      automaticMaterialScene: false,
    });
    try {
      await surface.ready;
      const scenes = [...host.querySelectorAll<HTMLElement>('[data-material-scene]')];
      expect(scenes).toHaveLength(4);
      expect(scenes.map((scope) => scope.dataset.demoRef).sort()).toEqual([
        'four',
        'one',
        'three',
        'two',
      ]);
      expect(host.querySelectorAll('[data-material-backdrop]')).toHaveLength(4);
      for (const family of ['shadcn', 'liquid-glass', 'brutalist', 'liquid-glass'] as const) {
        await surface.setAppearance(family, {});
        expect([...host.querySelectorAll('[data-material-scene]')]).toEqual(scenes);
        expect(host.querySelectorAll('[data-material-backdrop]')).toHaveLength(4);
        for (const scope of scenes)
          expect(scope.parentElement?.closest('[data-material-scene]')).toBeNull();
      }
    } finally {
      await result.destroy();
    }
    expect(host.querySelectorAll('[data-material-backdrop]')).toHaveLength(0);
    // A new content lifetime computes its own plan, not the old stage decision.
    const replacement = createRuntimePreviewSurface(
      { type: 'demo', root: { kind: 'box', children: ['Ordinary content'] } },
      'liquid-glass'
    );
    const next = await renderDemo({ runtime: 'wc', host, demo: replacement.demo });
    try {
      await replacement.ready;
      expect(host.querySelectorAll('[data-material-scene]')).toHaveLength(1);
    } finally {
      await next.destroy();
    }
    expect(host.querySelectorAll('[data-material-scene]')).toHaveLength(0);
  });
});
