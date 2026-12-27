import { mkdtemp, realpath, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { collectProtoStyleTokensFromFiles } from '../src/services/prototype-style-tokens';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
const selection = `
  const KEY = { id: 'private-style-probe' };
  export function select(def) {
    const selected = def.state.enum('choice', 'one', { options: ['one', 'two'] });
    const sync = run => selected.set(run.props.getRaw().choice ?? 'one');
    def.props.watchRaw(['choice'], sync);
    return selected;
  }
`;
const nativeRegistrations = `
  const KEY = { id: 'private-style-probe' };
  export function register(def) {
    const owner = def;
    owner.context.provide(KEY, { style: null });
    owner.context.trySubscribeAncestor(KEY, run => run.context.tryReadAncestor(KEY));
    owner.lifecycle.onBeforeDispose(run => run.props.getRaw());
  }
`;
const source = (prefix = '', when = "w => w.state(style).eq('two')", suffix = '') => `
  import { definePrototype, tw } from '@proto.ui/core';
  import { select } from './selection';
  import { register } from './registration';
  const KEY = { id: 'private-style-probe' };
  export default definePrototype({ name: 'native-style-proof', rootSurface: { resolution: { kind: 'host' }, layout: { kind: 'explicit', targets: { react: 'block', vue3: 'block', vue2: 'block', 'web-components': 'block', gpui: 'box', flutter: 'box' } } }, setup(def) {
    ${prefix}
    const style = select(def);
    def.rule({ when: ${when}, intent: i => i.feedback.style.use(tw('bg-primary')) });
    ${suffix}
  } });
`;
// A prop predicate can make its own Rule runtime-only. Keep an independent
// projectable read in the same owner so the complete State-use proof must
// account for every reference, including a rejected sibling callback.
const stateReadCanary = `def.rule({ when: w => w.state(style).eq('one'),
  intent: i => i.feedback.style.use(tw('text-primary')) });`;

describe('private returned State keeps exact native Def and WhenBuilder provenance', () => {
  let directory = '';
  beforeEach(async () => {
    directory = await realpath(await mkdtemp(path.join(tmpdir(), 'pui-native-style-state-')));
    await writeFile(
      path.join(directory, 'tsconfig.json'),
      JSON.stringify({ extends: path.join(ROOT, 'tsconfig.json') })
    );
  });
  afterEach(async () => {
    await rm(directory, { recursive: true, force: true });
  });

  const fixture = async (entry = source(), changes: Record<string, string> = {}) => {
    const texts = {
      'selection.ts': selection,
      'registration.ts': nativeRegistrations,
      'entry.proto.ts': entry,
      ...changes,
    };
    const files = await Promise.all(
      Object.entries(texts).map(async ([name, text]) => {
        const file = path.join(directory, name);
        await writeFile(file, text);
        return file;
      })
    );
    const tokens = await collectProtoStyleTokensFromFiles(files);
    return { tokens };
  };

  it.each([
    ['private direct State', ''],
    ['native context provide', 'def.context.provide(KEY, { style: null });'],
    [
      'native ancestor subscription',
      'def.context.trySubscribeAncestor(KEY, run => run.context.tryReadAncestor(KEY));',
    ],
    [
      'native before-dispose registration',
      'def.lifecycle.onBeforeDispose(run => run.props.getRaw());',
    ],
    ['imported registration helper and exact Def alias', 'register(def);'],
  ])('preserves the real State beside %s', async (_label, prefix) => {
    const result = await fixture(source(prefix));
    expect(result.tokens).toContain('bg-primary');
    expect(result.tokens.some((token) => token.includes('data-[choice'))).toBe(false);
  });

  it.each([
    ['ancestor subscription', 'def.context.trySubscribeAncestor(KEY, sync);'],
    ['before-dispose registration', 'def.lifecycle.onBeforeDispose(sync);'],
  ])('retains a private State written by its actual %s callback', async (_label, registration) => {
    const result = await fixture(source(), {
      'selection.ts': selection.replace("def.props.watchRaw(['choice'], sync);", registration),
    });
    expect(result.tokens).toContain('bg-primary');
  });

  it('keeps a native prop predicate beside the private State without inventing an exposure', async () => {
    const result = await fixture(
      source(
        'register(def);',
        "w => w.all(w.state(style).eq('two'), w.prop('active').eq(true))",
        stateReadCanary
      )
    );
    expect(result.tokens).toContain('bg-primary');
    expect(result.tokens).toContain('text-primary');
    expect(result.tokens.some((token) => token.includes('data-[choice'))).toBe(false);
  });

  it('keeps the exposed return pending while the production collector lacks its declared attribute identity', async () => {
    const result = await fixture(
      source('register(def);', undefined, "def.expose.state('publicStyle', style);")
    );
    expect(result.tokens.some((token) => token.endsWith('bg-primary'))).toBe(true);
    expect(result.tokens).not.toContain('data-[choice=two]:bg-primary');
  });

  it.each([
    ['direct renderer', 'return r => r.text(style.get());'],
    ['literal member', "return r => r.text(style['get']());"],
    ['private const alias', 'const alias = style; return r => r.text(alias.get());'],
    ['anonymous synchronous function', 'return function (r) { return r.text(style.get()); };'],
    ['parenthesized renderer', 'return ((r) => r.text((style).get()));'],
  ])('preserves private State identity through the %s scalar read', async (_label, suffix) => {
    const result = await fixture(source('', undefined, suffix));
    expect(result.tokens).toContain('bg-primary');
    expect(result.tokens.some((token) => token.includes('data-[choice'))).toBe(false);
  });

  it.each([
    ['unknown callback', 'opaque(() => style.get());'],
    ['nested render callback', 'return r => r.slot(() => style.get());'],
    ['State passed by the renderer', 'return r => r.text(opaque(style));'],
    ['State returned by the renderer', 'return r => style;'],
    ['State stored by the renderer', 'return r => ({ style });'],
    ['get member write', 'style.get = foreign; return r => r.text(style.get());'],
    [
      'alias member write',
      'const alias = style; alias.get = foreign; return r => r.text(style.get());',
    ],
    ['get method alias', 'const read = style.get; return r => r.text(read());'],
    ['dynamic get member', 'return r => r.text(style[unknown]());'],
    ['optional get call', 'return r => r.text(style.get?.());'],
    ['get argument', 'return r => r.text(style.get(unknown));'],
    ['borrowed get receiver', 'return r => r.text(style.get.call(foreign));'],
    ['async renderer', 'return async r => r.text(style.get());'],
    ['generator renderer', 'return function* (r) { yield style.get(); };'],
    ['named renderer', 'return function render(r) { return r.text(style.get()); };'],
    ['extra renderer parameter', 'return (r, extra) => r.text(style.get());'],
    ['default renderer parameter', 'return (r = foreign) => r.text(style.get());'],
    ['rest renderer parameter', 'return (...r) => style.get();'],
    ['renderer alias', 'const render = r => r.text(style.get()); return render;'],
    ['non-render setup read', 'const value = style.get();'],
  ])('does not extend the private read proof to %s', async (_label, suffix) => {
    const result = await fixture(source('', undefined, suffix));
    expect(result.tokens).not.toContain('data-[choice=two]:bg-primary');
  });

  const paint = `
    import { tw } from '@proto.ui/core';
    import { select } from './selection';
    export function paint(def) {
      const style = select(def);
      def.rule({ when: w => w.state(style).eq('two'), intent: i => i.feedback.style.use(tw('bg-primary')) });
      return style;
    }
  `;
  const paintedSource = (body: string, imports = "import { paint } from './visual';") => `
    import { definePrototype } from '@proto.ui/core';
    ${imports}
    export default definePrototype({ name: 'painted-state-use', rootSurface: { resolution: { kind: 'host' }, layout: { kind: 'explicit', targets: { react: 'block', vue3: 'block', vue2: 'block', 'web-components': 'block', gpui: 'box', flutter: 'box' } } }, setup(def) { ${body} } });
  `;

  it.each([
    ['direct call', 'paint(def);', "import { paint } from './visual';"],
    [
      'stable local alias',
      'const install = paint; install(def);',
      "import { paint } from './visual';",
    ],
    ['import alias', 'install(def);', "import { paint as install } from './visual';"],
    ['re-export alias', 'install(def);', "import { install } from './public';"],
  ])('binds discarded State return proof to the actual %s', async (_label, body, imports) => {
    const result = await fixture(paintedSource(body, imports), {
      'visual.ts': paint,
      'public.ts': "export { paint as install } from './visual';",
    });
    expect(result.tokens).toContain('bg-primary');
    expect(result.tokens).not.toContain('data-[choice=two]:bg-primary');
  });

  it.each([
    ['assigned result', 'const captured = paint(def);'],
    ['returned result', 'return paint(def);'],
    ['chained get result', 'paint(def).get();'],
    ['opaque result consumer', 'opaque(paint(def));'],
    ['exposed result', "const captured = paint(def); def.expose.state('publicStyle', captured);"],
    ['void expression', 'void paint(def);'],
    ['comma expression', 'paint(def), opaque();'],
  ])('retains the unsupported %s as unresolved', async (_label, body) => {
    const result = await fixture(paintedSource(body), { 'visual.ts': paint });
    expect(result.tokens).not.toContain('data-[choice=two]:bg-primary');
  });

  it.each([false, true])(
    'does not borrow a discarded activation proof across another caller (escape first: %s)',
    async (escapeFirst) => {
      const discarded = 'paint(def);';
      const escaped = "const captured = paint(def); def.expose.state('publicStyle', captured);";
      const result = await fixture(
        paintedSource(escapeFirst ? escaped + discarded : discarded + escaped),
        { 'visual.ts': paint }
      );
      expect(result.tokens).not.toContain('data-[choice=two]:bg-primary');
    }
  );
});
