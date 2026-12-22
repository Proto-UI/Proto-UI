import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import path from 'node:path';
import test from 'node:test';
import ts from 'typescript';
import { Window } from 'happy-dom';
import { analyzeProtoProgram, createProtoProgram } from '../src/frontend.ts';
import { produceComponentIR } from '../src/producer.ts';
import { ComponentIRDiagnostic } from '../src/targets/validate.ts';
import { emitReact } from '../src/targets/react.ts';
import { emitVue2 } from '../src/targets/vue2.ts';
import { emitVue3 } from '../src/targets/vue3.ts';
import { emitWebComponents } from '../src/targets/web-components.ts';
import { emitGpui } from '../src/targets/gpui.ts';
import { emitFlutter } from '../src/targets/flutter.ts';
import { typecheckNativeModule } from './fixtures/typecheck-native.mjs';

const require = createRequire(import.meta.url);
const repoRoot = path.resolve(import.meta.dirname, '../../..');

const WAVE4B_ENTRIES = [
  {
    id: 'shadcn/text/root.proto.ts',
    fileName: path.resolve(repoRoot, 'packages/prototypes/shadcn/src/text/root.proto.ts'),
    publicName: 'ShadcnTextRoot',
    wcSupported: true,
    hasStyleRule: true,
  },
  {
    id: 'shadcn/live-region/root.proto.ts',
    fileName: path.resolve(repoRoot, 'packages/prototypes/shadcn/src/live-region/root.proto.ts'),
    publicName: 'ShadcnLiveRegionRoot',
    wcSupported: true,
    hasStyleRule: true,
  },
  {
    id: 'shadcn/label/root.proto.ts',
    fileName: path.resolve(repoRoot, 'packages/prototypes/shadcn/src/label/root.proto.ts'),
    publicName: 'ShadcnLabelRoot',
    // Bare r.slot() preserves layout-profiles.test.ts:401 (label.firstChild === text);
    // control-label on slot-root is not yet admitted in compiler rootTrait.
    wcSupported: false,
    hasStyleRule: true,
  },
  {
    id: 'duostrap/text/root.proto.ts',
    fileName: path.resolve(repoRoot, 'packages/prototypes/duostrap/src/text/root.proto.ts'),
    publicName: 'DuostrapTextRoot',
    wcSupported: true,
    hasStyleRule: true,
  },
  {
    id: 'duostrap/live-region/root.proto.ts',
    fileName: path.resolve(repoRoot, 'packages/prototypes/duostrap/src/live-region/root.proto.ts'),
    publicName: 'DuostrapLiveRegionRoot',
    wcSupported: true,
    hasStyleRule: false,
  },
  {
    id: 'liquid-glass/text/root.proto.ts',
    fileName: path.resolve(repoRoot, 'packages/prototypes/liquid-glass/src/text/root.proto.ts'),
    publicName: 'LiquidGlassTextRoot',
    wcSupported: true,
    hasStyleRule: true,
  },
  {
    id: 'shadcn/card/root.proto.ts',
    fileName: path.resolve(repoRoot, 'packages/prototypes/shadcn/src/card/root.proto.ts'),
    publicName: 'ShadcnCardRoot',
    wcSupported: true,
    hasStyleRule: true,
  },
  {
    id: 'shadcn/input-shell/root.proto.ts',
    fileName: path.resolve(repoRoot, 'packages/prototypes/shadcn/src/input-shell/root.proto.ts'),
    publicName: 'ShadcnInputShell',
    wcSupported: true,
    hasStyleRule: true,
  },
];

const window = new Window({ url: 'http://localhost/' });
for (const name of [
  'window',
  'document',
  'HTMLElement',
  'Element',
  'SVGElement',
  'Event',
  'EventTarget',
  'MouseEvent',
  'PointerEvent',
  'KeyboardEvent',
  'FocusEvent',
  'CustomEvent',
  'Node',
  'navigator',
  'MutationObserver',
  'ResizeObserver',
  'DOMRect',
  'getComputedStyle',
  'customElements',
]) {
  if (name in window || name === 'window') {
    Object.defineProperty(globalThis, name, {
      configurable: true,
      value: name === 'window' ? window : window[name],
    });
  }
}
test.after(() => window.happyDOM.close());

const flush = () =>
  new Promise((resolve) => setTimeout(resolve, 0)).then(
    () => new Promise((resolve) => setImmediate(resolve))
  );

function produceSingleFile(fileName, publicName, exportName = 'default') {
  const program = createProtoProgram({
    rootNames: [fileName],
    currentDirectory: repoRoot,
  });
  const analysis = analyzeProtoProgram(program);
  const resolvedEntry = path.resolve(fileName);
  const entryDiagnostics = analysis.diagnostics.filter(
    (d) => !d.location?.file || path.resolve(d.location.file) === resolvedEntry
  );
  assert.deepEqual(
    entryDiagnostics,
    [],
    `${publicName}: entry diagnostics ${JSON.stringify(entryDiagnostics)}`
  );
  const produced = produceComponentIR(program, { fileName, publicName, exportName });
  assert.equal(
    produced.status,
    'produced',
    `${publicName}: ${JSON.stringify(produced.diagnostics)}`
  );
  assert.deepEqual(produced.diagnostics, [], `${publicName}: producer diagnostics`);
  return produced.component;
}

function assertFailsClosed(emitFn, targetName, component, label) {
  assert.throws(
    () => emitFn(component),
    (err) => {
      assert.ok(
        err instanceof ComponentIRDiagnostic,
        `[${label}:${targetName}] Expected ComponentIRDiagnostic, got ${err}`
      );
      assert.equal(err.category, 'backend-missing', `[${label}:${targetName}] category`);
      return true;
    }
  );
}

function loadGenerated(text, dependencies = {}) {
  const { outputText } = ts.transpileModule(text, {
    compilerOptions: {
      target: ts.ScriptTarget.ES2022,
      module: ts.ModuleKind.CommonJS,
      esModuleInterop: true,
    },
  });
  const mod = { exports: {} };
  new Function('require', 'module', 'exports', outputText)(
    (name) => (Object.hasOwn(dependencies, name) ? dependencies[name] : require(name)),
    mod,
    mod.exports
  );
  return mod.exports;
}

function createManualPreferenceSource(initial = {}) {
  const values = { ...initial };
  const listeners = new Set();
  return {
    get(key) {
      return Object.hasOwn(values, key) ? values[key] : 'unknown';
    },
    subscribe(_keys, invalidate, signal) {
      if (signal?.aborted) return () => {};
      listeners.add(invalidate);
      const off = () => {
        listeners.delete(invalidate);
        signal?.removeEventListener('abort', off);
      };
      signal?.addEventListener('abort', off, { once: true });
      return off;
    },
    set(key, value) {
      values[key] = value;
      for (const listener of [...listeners]) listener();
    },
  };
}

const classTokens = (el) => new Set((el?.getAttribute('class') ?? '').split(/\s+/).filter(Boolean));

test('Styled Wave 4B + Primitives: per-file independent IR & lowering across all 8 migrated prototypes', () => {
  const wcModules = [];

  for (const entry of WAVE4B_ENTRIES) {
    const component = produceSingleFile(entry.fileName, entry.publicName);

    if (entry.wcSupported) {
      const wcCode = emitWebComponents(component);
      assert.ok(wcCode.length > 0, `${entry.id}: web-components emitted code`);
      if (entry.hasStyleRule) {
        assert.match(wcCode, /syncHostClasses/, `${entry.id}: WC uses bare-slot host class sync`);
      }
      wcModules.push(wcCode);
    } else {
      assertFailsClosed(emitWebComponents, 'web-components', component, entry.id);
    }

    assertFailsClosed(emitReact, 'react', component, entry.id);
    assertFailsClosed(emitVue3, 'vue3', component, entry.id);
    assertFailsClosed(emitVue2, 'vue2', component, entry.id);
    assertFailsClosed(emitGpui, 'gpui', component, entry.id);
    assertFailsClosed(emitFlutter, 'flutter', component, entry.id);
  }

  assert.equal(wcModules.length, 7, '7/8 bare-slot prototypes lower cleanly on Web Components');
  typecheckNativeModule(wcModules, 'web-components');
});

test('Styled Wave 4B: compiled Web Components Text & LiveRegion preserve direct light-DOM identity and dynamic rules', async () => {
  // 1. ShadcnTextRoot: actionProfile precedence + fallback
  {
    const ir = produceSingleFile(WAVE4B_ENTRIES[0].fileName, 'ShadcnTextRoot');
    const { ShadcnTextRoot } = loadGenerated(emitWebComponents(ir));
    const tag = 'pui-wave4b-shadcn-text';
    window.customElements.define(tag, ShadcnTextRoot);
    const host = window.document.body.appendChild(window.document.createElement('main'));
    const el = window.document.createElement(tag);
    const inner = window.document.createElement('strong');
    inner.textContent = 'Hello';
    el.append(inner);
    host.append(el);
    await flush();
    try {
      assert.equal(inner.parentNode, el, 'shadcn-text preserves direct light-DOM child');
      assert.ok(classTokens(el).has('text-base'), 'shadcn-text default size');
      assert.ok(classTokens(el).has('text-foreground'), 'shadcn-text default tone');
      el.actionProfile = 'sera';
      el.size = 'lg';
      await flush();
      assert.ok(classTokens(el).has('uppercase'), 'shadcn-text sera uppercase');
      assert.ok(classTokens(el).has('tracking-widest'), 'shadcn-text sera tracking-widest');
      assert.ok(classTokens(el).has('leading-4'), 'shadcn-text sera leading-4');
      assert.ok(classTokens(el).has('text-lg'), 'shadcn-text size=lg');
    } finally {
      host.remove();
      await flush();
    }
  }

  // 2. DuostrapTextRoot: 2xl rem exception + 2xl relaxed leading
  {
    const ir = produceSingleFile(WAVE4B_ENTRIES[3].fileName, 'DuostrapTextRoot');
    const { DuostrapTextRoot } = loadGenerated(emitWebComponents(ir));
    const tag = 'pui-wave4b-duostrap-text';
    window.customElements.define(tag, DuostrapTextRoot);
    const host = window.document.body.appendChild(window.document.createElement('main'));
    const el = window.document.createElement(tag);
    const inner = window.document.createElement('span');
    el.append(inner);
    host.append(el);
    await flush();
    try {
      assert.equal(inner.parentNode, el, 'duostrap-text preserves direct light-DOM child');
      assert.ok(classTokens(el).has('leading-[1.4285714285714286]'), 'duostrap default leading');
      el.size = '2xl';
      el.leading = 'relaxed';
      await flush();
      assert.ok(classTokens(el).has('text-[1.53125rem]'), 'duostrap 2xl size');
      assert.ok(classTokens(el).has('leading-[2.5rem]'), 'duostrap 2xl relaxed leading');
    } finally {
      host.remove();
      await flush();
    }
  }

  // 3. LiquidGlassTextRoot: direct light-DOM child + dynamic tokens
  {
    const ir = produceSingleFile(WAVE4B_ENTRIES[5].fileName, 'LiquidGlassTextRoot');
    const { LiquidGlassTextRoot } = loadGenerated(emitWebComponents(ir));
    const tag = 'pui-wave4b-liquid-text';
    window.customElements.define(tag, LiquidGlassTextRoot);
    const host = window.document.body.appendChild(window.document.createElement('main'));
    const el = window.document.createElement(tag);
    const inner = window.document.createElement('span');
    el.append(inner);
    host.append(el);
    await flush();
    try {
      assert.equal(inner.parentNode, el, 'liquid-glass-text preserves direct light-DOM child');
      el.size = 'xl';
      el.font = 'mono';
      el.emphasis = 'italic';
      await flush();
      assert.ok(classTokens(el).has('text-xl'), 'liquid-glass-text xl');
      assert.ok(classTokens(el).has('font-mono'), 'liquid-glass-text mono');
      assert.ok(classTokens(el).has('italic'), 'liquid-glass-text italic');
    } finally {
      host.remove();
      await flush();
    }
  }

  // 4. ShadcnLiveRegionRoot & DuostrapLiveRegionRoot: live ARIA projection + direct child
  for (const [entry, tag, expectTokens] of [
    [WAVE4B_ENTRIES[1], 'pui-wave4b-shadcn-live', true],
    [WAVE4B_ENTRIES[4], 'pui-wave4b-duostrap-live', false],
  ]) {
    const ir = produceSingleFile(entry.fileName, entry.publicName);
    const Ctor = loadGenerated(emitWebComponents(ir))[entry.publicName];
    window.customElements.define(tag, Ctor);
    const host = window.document.body.appendChild(window.document.createElement('main'));
    const el = window.document.createElement(tag);
    const payload = window.document.createElement('span');
    payload.textContent = 'Announcement';
    el.append(payload);
    host.append(el);
    await flush();
    try {
      assert.equal(payload.parentNode, el, `${entry.id}: direct light-DOM payload`);
      assert.equal(el.getAttribute('role'), 'status', `${entry.id}: default status`);
      assert.equal(el.getAttribute('aria-live'), 'polite', `${entry.id}: default polite`);
      assert.equal(el.getAttribute('aria-atomic'), 'true', `${entry.id}: default atomic`);
      if (expectTokens) {
        assert.ok(classTokens(el).has('text-foreground'), `${entry.id}: surface token`);
      }
      el.politeness = 'assertive';
      el.atomic = false;
      await flush();
      assert.equal(el.getAttribute('role'), 'alert', `${entry.id}: assertive -> alert`);
      assert.equal(el.getAttribute('aria-live'), 'assertive', `${entry.id}: aria-live assertive`);
      assert.equal(el.getAttribute('aria-atomic'), 'false', `${entry.id}: aria-atomic false`);
    } finally {
      host.remove();
      await flush();
    }
  }
});

test('Styled Wave 4B Primitives: compiled Web Components ShadcnCardRoot & ShadcnInputShell execute live with preferences', async () => {
  // ShadcnCardRoot (completes 4/4 Shadcn Card)
  {
    const ir = produceSingleFile(WAVE4B_ENTRIES[6].fileName, 'ShadcnCardRoot');
    const { ShadcnCardRoot } = loadGenerated(emitWebComponents(ir));
    const tag = 'pui-wave4b-shadcn-card-root';
    window.customElements.define(tag, ShadcnCardRoot);
    const host = window.document.body.appendChild(window.document.createElement('main'));
    const prefSource = createManualPreferenceSource({ 'preference.colorScheme': 'light' });
    const el = window.document.createElement(tag);
    el.preferenceSource = prefSource;
    const heading = window.document.createElement('h2');
    el.append(heading);
    host.append(el);
    await flush();
    try {
      assert.equal(heading.parentNode, el, 'shadcn-card-root preserves direct light-DOM child');
      assert.ok(classTokens(el).has('py-6'), 'shadcn-card-root default new-york-v4 py-6');
      assert.ok(classTokens(el).has('border-border'), 'shadcn-card-root default border-border');

      el.styleProfile = 'rhea';
      el.size = 'sm';
      await flush();
      assert.ok(classTokens(el).has('py-4'), 'shadcn-card-root rhea sm py-4');
      assert.ok(classTokens(el).has('ring-foreground/5'), 'shadcn-card-root rhea light ring');

      prefSource.set('preference.colorScheme', 'dark');
      await flush();
      assert.ok(classTokens(el).has('ring-foreground/10'), 'shadcn-card-root rhea dark ring');
    } finally {
      host.remove();
      await flush();
    }
  }

  // ShadcnInputShell
  {
    const ir = produceSingleFile(WAVE4B_ENTRIES[7].fileName, 'ShadcnInputShell');
    const { ShadcnInputShell } = loadGenerated(emitWebComponents(ir));
    const tag = 'pui-wave4b-shadcn-input-shell';
    window.customElements.define(tag, ShadcnInputShell);
    const host = window.document.body.appendChild(window.document.createElement('main'));
    const prefSource = createManualPreferenceSource({ 'preference.colorScheme': 'dark' });
    const el = window.document.createElement(tag);
    el.preferenceSource = prefSource;
    const input = window.document.createElement('input');
    el.append(input);
    host.append(el);
    await flush();
    try {
      assert.equal(input.parentNode, el, 'shadcn-input-shell preserves direct light-DOM input');
      assert.ok(classTokens(el).has('bg-input/30'), 'shadcn-input-shell dark bg-input/30');
      el.invalid = true;
      el.focusVisible = true;
      await flush();
      assert.ok(classTokens(el).has('border-destructive'), 'shadcn-input-shell invalid border');
      assert.ok(classTokens(el).has('ring-destructive/40'), 'shadcn-input-shell dark invalid ring');
      assert.ok(
        classTokens(el).has('ring-3'),
        'shadcn-input-shell new-york-v4 focus invalid ring-3'
      );
    } finally {
      host.remove();
      await flush();
    }
  }
});
