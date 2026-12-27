import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';
import { chromium } from 'playwright-core';
import ts from 'typescript';
import { createProtoProgram } from '@proto.ui/compiler/frontend';
import { analyzeComponent } from '@proto.ui/compiler/middle';
import { produceComponentIR } from '@proto.ui/compiler/producer';
import { emitGpui } from '@proto.ui/compiler/targets/gpui';
import { validateComponent } from '@proto.ui/compiler/targets/validate';
import { lowerLocalModule } from '../src/emit/typescript-local.ts';
import { reactLocalBinding } from '../src/hosts/react.ts';
const lowerLocalReact = (unit) => lowerLocalModule(unit, reactLocalBinding);
import { emitters } from './fixtures/input-consumer.mjs';

const fixture = new URL('./fixtures/authoring-feedback/feedback.proto.ts.txt', import.meta.url);
const file = fileURLToPath(fixture);
const project = fileURLToPath(new URL('tsconfig.json', fixture));
const original = readFileSync(file, 'utf8');
const explicitRootLayout = {
  kind: 'explicit',
  targets: {
    react: 'block',
    vue3: 'block',
    vue2: 'block',
    'web-components': 'block',
    gpui: 'box',
    flutter: 'box',
  },
};
const options = { rootNames: [file], project };
const program = createProtoProgram(options);
const changed = (text) => createProtoProgram({ ...options, sourceOverrides: { [file]: text } });
function produce(name, source = program) {
  return produceComponentIR(source, { fileName: file, publicName: name, exportName: name });
}
function checked(name, source) {
  const result = produce(name, source);
  assert.equal(result.status, 'produced', JSON.stringify(result.diagnostics));
  return JSON.parse(JSON.stringify(result.component));
}

test('each fixed export contains just its own geometry on all four Web targets', () => {
  const first = checked('Fixed');
  const second = checked('Other');
  const dynamic = checked('Dynamic');
  assert.notEqual(first.id, second.id);
  assert.deepEqual(
    first.view.children.map((node) => node.tag),
    ['path']
  );
  assert.deepEqual(
    second.view.children.map((node) => node.tag),
    ['g']
  );
  assert.deepEqual(dynamic.view.children[0].cases.map((arm) => arm.key).sort(), ['curve', 'ring']);
  for (const [name, emit] of Object.entries(emitters)) {
    const a = emit(first),
      b = emit(second),
      both = emit(dynamic);
    for (const [markup, included, excluded] of [
      [a, 'M1 2L9 10', 'M8 8L7 7'],
      [b, 'M8 8L7 7', 'M1 2L9 10'],
    ]) {
      assert.ok(markup.includes(included), name);
      assert.ok(!markup.includes(excluded), name);
    }
    assert.ok(both.includes('M1 2L9 10') && both.includes('M8 8L7 7'), name);
  }
});

test('real Lucide modules retain sibling order and exclude unused fixed geometry', () => {
  const base = '../../../../prototypes/lucide/src/shapes';
  const source = changed(`
    import { definePrototype } from '@proto.ui/core/authoring';
    import zoom from '${base}/zoom-out';
    import circle from '${base}/circle';
    const shapes = { zoom, circle };
    export const Zoom = definePrototype({ rootSurface: { resolution: { kind: 'host' }, layout: { kind: 'neutral' } }, name: 'fixed-zoom', setup() {
      return view => view.svg.root({ viewBox: '0 0 24 24' }, zoom(view.svg));
    }});
    export const Choice = definePrototype({ rootSurface: { resolution: { kind: 'host' }, layout: { kind: 'neutral' } }, name: 'choice', setup(def) {
      const p = def.props.define({ name: { type: 'enum', options: ['zoom', 'circle'], default: 'circle' } });
      return view => view.svg.root({ viewBox: '0 0 24 24' }, shapes[view.get(p.name)](view.svg));
    }});
  `);
  const fixed = checked('Zoom', source);
  const dynamic = checked('Choice', source);
  const tags = (items) => items.map((item) => item.tag);
  assert.deepEqual(tags(fixed.view.children), ['circle', 'line', 'line']);
  assert.deepEqual(
    dynamic.view.children[0].cases.map(({ key, children }) => [key, tags(children)]),
    [
      ['zoom', ['circle', 'line', 'line']],
      ['circle', ['circle']],
    ]
  );
  for (const emit of Object.values(emitters)) {
    emit(fixed);
    emit(dynamic);
  }
});

test('fixed and selected factories preserve ordered SVG siblings and prune unused shapes', async (t) => {
  const source = changed(
    original
      .replace('=> SvgNode;', '=> SvgNode | readonly (SvgNode | readonly SvgNode[])[];')
      .replace(
        "svg.path({ d: 'M1 2L9 10' });",
        `{
        const pair = [svg.line({ x1: 21, x2: 16.65, y1: 21, y2: 16.65 }),
          svg.line({ x1: 8, x2: 14, y1: 11, y2: 11 })] as const;
        return [svg.circle({ cx: 11, cy: 11, r: 8 }), pair];
      };`
      )
      .replace('shape: curve', "shape: shapes['curve']")
  );
  const fixed = checked('Fixed', source);
  const dynamic = checked('Dynamic', source);
  const tags = (nodes) => nodes.map((node) => node.tag);
  assert.deepEqual(tags(fixed.view.children), ['circle', 'line', 'line']);
  assert.deepEqual(
    dynamic.view.children[0].cases.map(({ key, children }) => [key, tags(children)]),
    [
      ['curve', ['circle', 'line', 'line']],
      ['ring', ['g']],
    ]
  );
  for (const emit of Object.values(emitters)) {
    emit(fixed);
    emit(dynamic);
  }
  const bundle = await build({
    stdin: {
      contents: `${emitters.react(dynamic)}
        import { createElement } from 'react';
        import { createRoot } from 'react-dom/client';
        import { flushSync } from 'react-dom';
        const root = createRoot(document.getElementById('app')!);
        window.selectShape = name => flushSync(() => root.render(createElement(Dynamic, { name })));
      `,
      resolveDir: fileURLToPath(new URL('../', import.meta.url)),
      loader: 'ts',
    },
    bundle: true,
    write: false,
    define: { 'process.env.NODE_ENV': '"development"' },
  });
  const browser = await chromium.launch({ executablePath: process.env.PUI_CHROMIUM_EXECUTABLE });
  t.after(() => browser.close());
  const page = await browser.newPage();
  await page.setContent('<main id="app"></main>');
  await page.addScriptTag({ content: bundle.outputFiles[0].text });
  const snapshots = await page.evaluate(() =>
    ['curve', 'ring', 'curve'].map((name) => {
      window.selectShape(name);
      return Array.from(document.querySelector('svg').children, (node) => [
        node.localName,
        node.getAttribute('x2'),
        node.getAttribute('r'),
      ]);
    })
  );
  const siblings = [
    ['circle', null, '8'],
    ['line', '16.65', null],
    ['line', '14', null],
  ];
  assert.deepEqual(snapshots, [siblings, [['g', null, null]], siblings]);
});

test('a nested SVG root in a later factory result fails both fixed and dynamic admission', () => {
  const source = changed(
    original.replace('=> SvgNode;', '=> SvgNode | readonly SvgNode[];').replace(
      "svg.path({ d: 'M1 2L9 10' });",
      `[
        svg.path({ d: 'M1 2L9 10' }), svg.root({ viewBox: '0 0 1 1' }),
      ];`
    )
  );
  for (const name of ['Fixed', 'Dynamic']) {
    const result = produce(name, source);
    assert.equal(result.status, 'unavailable');
    assert.ok(
      result.diagnostics.some((d) => d.code === 'PUI_SVG_NESTED' && d.location?.file === file),
      JSON.stringify(result.diagnostics)
    );
  }
});

test('a shape helper cannot discard an effect before returning siblings', () => {
  const source = changed(
    original.replace('=> SvgNode;', '=> SvgNode | readonly SvgNode[];').replace(
      "const curve: Shape = svg => svg.path({ d: 'M1 2L9 10' });",
      `declare function traceShape(): void;
      const curve: Shape = svg => {
        traceShape();
        return [svg.path({ d: 'M1 2L9 10' }), svg.circle({ cx: 1, cy: 1, r: 1 })];
      };`
    )
  );
  for (const name of ['Fixed', 'Dynamic']) {
    const result = produce(name, source);
    assert.equal(result.status, 'unavailable', name);
    assert.ok(
      result.diagnostics.some((d) => d.location?.file === file && d.location.length > 0),
      JSON.stringify(result.diagnostics)
    );
  }
});

test('a renderer local can hold a shape and a module-built function can capture constant geometry', () => {
  const withLocal = changed(
    original.replace(
      /return view => draw\(view, options\.shape,[^\n]+/,
      `return view => { const svg = view.svg; const shape = options.shape(svg); const root = svg.root({ viewBox: '0 0 24 24' }, shape); return root; };`
    )
  );
  const local = checked('Fixed', withLocal);
  assert.match(emitters.react(local), /M1 2L9 10/);
  const withClosure = changed(
    original.replace(
      "const curve: Shape = svg => svg.path({ d: 'M1 2L9 10' });",
      "function path(d: string): Shape { return svg => svg.path({ d }); } const curve = path('M1 2L9 10');"
    )
  );
  const captured = checked('Fixed', withClosure);
  assert.match(emitters.react(captured), /M1 2L9 10/);
  const siblings = changed(
    original
      .replace(
        /const curve: Shape[\s\S]*?const shapes:/,
        `function path(d: string): Shape { return svg => svg.path({ d }); }
    const curve = path('M1 2L9 10'); const ring = path('M8 8L7 7'); const shapes:`
      )
      .replace(
        'function drawSelected',
        `function both(svg: SvgFactories, a: Shape, b: Shape) { return svg.g({}, [a(svg), b(svg)]); }
    function drawSelected`
      )
      .replace('draw(view, options.shape,', 'draw(view, svg => both(svg, curve, ring),')
  );
  const pair = emitters.react(checked('Fixed', siblings));
  assert.ok(pair.includes('M1 2L9 10') && pair.includes('M8 8L7 7'));
});

test('TemplateChildren aliases lower like inline SVG without reinterpreting scalar identifiers', async (t) => {
  for (const [name, declaration, value] of [
    [
      'svg',
      "const svg = view.svg; const value = svg.root({ viewBox: '0 0 24 24' }, options.shape(svg));",
      "view.svg.root({ viewBox: '0 0 24 24' }, options.shape(view.svg))",
    ],
    ['text', "const value = 'ordinary text';", "'ordinary text'"],
    ['number', 'const value = 7;', '7'],
    ['reactive text', 'const value = view.get(props.stroke);', 'view.get(props.stroke)'],
    ['reactive number', 'const value = view.get(props.size);', 'view.get(props.size)'],
  ]) {
    await t.test(name, () => {
      const render = /return view => draw\(view, options\.shape,[^\n]+/;
      const alias = checked(
        'Fixed',
        changed(original.replace(render, `return view => { ${declaration} return value; };`))
      );
      const inline = checked(
        'Fixed',
        changed(original.replace(render, `return view => ${value};`))
      );
      assert.equal(alias.view.kind, name === 'svg' ? 'svg' : 'fragment');
      if (name !== 'svg') assert.equal(alias.view.children[0].kind, 'text');
      for (const [target, emit] of Object.entries(emitters)) {
        assert.equal(emit(alias), emit(inline), `${name}: ${target}`);
      }
    });
  }
});

test('factory hooks retain their own callback captures and install once per allocation', () => {
  const source = changed(`import { defineAsHook, definePrototype } from '@proto.ui/core/authoring';
    function hook(name: string, initial: boolean) { return defineAsHook({ name, setup(def) {
      const value = def.state.define<boolean>(name, { initialize: () => initial });
      const read = def.derive(name, ctx => ctx.get(value));
      def.expose.state(name, read);
      return value;
    } }); }
    const left = hook('left', false); const right = hook('right', true); const alias = left;
    export const Pair = definePrototype({ rootSurface: { resolution: { kind: 'host' }, layout: { kind: 'neutral' } }, name: 'pair', setup() { left(); right(); alias(); return view => view.el('div'); } });`);
  const unit = checked('Pair', source);
  const behavior = (id) => unit.behaviors.find((fn) => fn.binding.id === id);
  assert.deepEqual(
    unit.fields.map((field) => [
      field.binding.name,
      behavior(field.init).body[0].value.value.value,
    ]),
    [
      ['left', false],
      ['right', true],
    ]
  );
  for (const [field, projection] of unit.fields.map((f, i) => [f, unit.projections[i]])) {
    assert.deepEqual(behavior(projection.fn).dependencies, [field.binding.id]);
  }
});

test('registry keys keep their finite domain through renderer locals and pure conditionals', () => {
  const source = changed(
    original.replace(
      'return view => drawSelected(view, view.get(props.name));',
      `return view => { const key = view.get(props.name); return drawSelected(view, key === 'curve' ? 'ring' : 'curve'); };`
    )
  );
  const ir = checked('Dynamic', source);
  const choice = ir.view.children[0];
  assert.deepEqual(choice.cases.map((arm) => arm.key).sort(), ['curve', 'ring']);
  for (const emit of Object.values(emitters)) assert.ok(emit(ir).includes('M1 2L9 10'));
});

test('SVG attributes lower string-literal unions and statically indexed spread arrays', async (t) => {
  const source = changed(`import { definePrototype } from '@proto.ui/core/authoring';
    const strokeLinecap = 'round' as 'round' | 'butt';
    const first = [8] as const;
    const sizes = [...first, 12, 16] as const;
    export const StaticSvg = definePrototype({ rootSurface: { resolution: { kind: 'host' }, layout: { kind: 'neutral' } }, name: 'static-svg', setup(def) {
      return view => view.svg.root({ viewBox: '0 0 16 16', width: sizes[1], height: sizes[2], strokeLinecap }, [
        view.svg.path({ d: 'M0 0L12 12' }),
      ]);
    } });`);
  const ir = checked('StaticSvg', source);
  const ast = lowerLocalReact(analyzeComponent(ir, 'react'));
  assert.ok(ast);
  assert.deepEqual(
    ast.statements.filter(ts.isFunctionDeclaration).map((fn) => fn.name.text),
    ['StaticSvg'],
    'Static attributes need no generated helper functions.'
  );
  const markup = emitters.react(ir);
  const bundle = await build({
    stdin: {
      contents: `${markup}
        import * as React from 'react';
        import { createRoot } from 'react-dom/client';
        import { flushSync } from 'react-dom';
        flushSync(() => createRoot(document.getElementById('app')!).render(React.createElement(StaticSvg)));
      `,
      resolveDir: fileURLToPath(new URL('../', import.meta.url)),
      loader: 'ts',
    },
    bundle: true,
    write: false,
    define: { 'process.env.NODE_ENV': '"development"' },
  });
  const browser = await chromium.launch({ executablePath: process.env.PUI_CHROMIUM_EXECUTABLE });
  t.after(() => browser.close());
  const page = await browser.newPage();
  const errors = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await page.setContent('<main id="app"></main>');
  await page.addScriptTag({ content: bundle.outputFiles[0].text });
  assert.deepEqual(
    await page.evaluate(() => {
      const svg = document.querySelector('svg');
      return {
        nativeSvg: svg instanceof SVGSVGElement,
        namespace: svg.namespaceURI,
        viewBox: svg.getAttribute('viewBox'),
        width: svg.width.baseVal.value,
        height: svg.height.baseVal.value,
        strokeLinecap: svg.getAttribute('stroke-linecap'),
        path: svg.querySelector('path').getAttribute('d'),
      };
    }),
    {
      nativeSvg: true,
      namespace: 'http://www.w3.org/2000/svg',
      viewBox: '0 0 16 16',
      width: 12,
      height: 16,
      strokeLinecap: 'round',
      path: 'M0 0L12 12',
    }
  );
  assert.deepEqual(errors, []);
});

test('all portable shape tags retain typed geometry and compound pure reads', () => {
  const source = changed(
    original
      .replace(
        "svg.path({ d: 'M1 2L9 10' })",
        `svg.g({ opacity: 0.5 }, [
    svg.rect({ x: 1, y: '2', width: 3, height: 4, rx: 1 }), svg.line({ x1: 0, y1: 1, x2: 2, y2: 3 }),
    svg.polyline({ points: '0,1 2,3' }), svg.ellipse({ cx: 1, cy: 2, rx: 3, ry: 4 }), svg.polygon({ points: '1,2 3,4 5,6' })])`
      )
      .replace('width: paint.size', 'width: paint.size * 2')
  );
  const ir = checked('Fixed', source);
  assert.deepEqual(
    ir.view.children[0].children.map((node) => node.tag),
    ['rect', 'line', 'polyline', 'ellipse', 'polygon']
  );
  const width = ir.view.attributes.find((attr) => attr.name === 'width');
  assert.deepEqual(ir.behaviors.find((fn) => fn.binding.id === width.fn).dependencies, [
    ir.props.find((prop) => prop.name === 'size').id,
  ]);
  for (const emit of Object.values(emitters)) assert.match(emit(ir), /ellipse/);
});

test('invalid slots, geometry and unproved factory inputs have source locations', () => {
  for (const [name, before, after, site] of [
    ['Wrapper', '[view.slot()]', "[view.slot('named')]", "view.slot('named')"],
    ['Wrapper', '[view.slot()]', '[view.slot(), view.slot()]', 'view.slot()'],
    ['Fixed', "svg.path({ d: 'M1 2L9 10' })", "svg.unknown({ d: 'M1 2L9 10' })", 'svg.unknown'],
    ['Fixed', "{ d: 'M1 2L9 10' }", "{ d: 'M1 2L9 10', width: 1 }", 'width'],
    ['Fixed', 'build(view.svg)', "view.el('div')", "view.el('div')"],
    ['Fixed', 'build(view.svg)', "view.svg.root({ viewBox: '0 0 1 1' })", 'view.svg.root'],
    [
      'Fixed',
      "const first = fixed({ name: 'fixed-curve', shape: curve });",
      'declare function liveName(): string; const first = fixed({ name: liveName(), shape: curve });',
      'liveName',
    ],
    [
      'Dynamic',
      "type: 'enum', options: ['curve', 'ring'], default: 'curve'",
      "type: 'string', default: 'curve'",
      'view.get(props.name)',
    ],
    [
      'Dynamic',
      'const shape = shapes[key];',
      'const shape = shapes[key]; const ignored = drawSelected(view, key);',
      'drawSelected(view, key)',
    ],
  ]) {
    const text = original.replace(before, after);
    const result = produce(name, changed(text));
    assert.equal(result.status, 'unavailable', after);
    assert.ok(
      result.diagnostics.some((d) => {
        if (d.location?.file !== file || !d.location.length) return false;
        const { line, column, length } = d.location;
        const row = text.split('\n')[line - 1];
        const start = row.indexOf(site, Math.max(0, column - site.length));
        return start >= 0 && column - 1 < start + site.length && column - 1 + length > start;
      }),
      JSON.stringify({ after, diagnostics: result.diagnostics })
    );
  }
});

test('GPUI draws caller content with Root facts and rejects unreadable slot-derived names', () => {
  for (const name of ['Wrapper', 'OnlyContent'])
    assert.match(emitGpui(checked(name)), /with_content/);
  const rejected = (unit, source, message) =>
    assert.throws(
      () => emitGpui(unit),
      (error) => {
        assert.equal(error.code, 'host-lowering', error.message);
        assert.deepEqual(error.source, source);
        assert.ok(error.bindings.includes(unit.id));
        assert.match(error.message, message);
        return true;
      }
    );
  const button = checked('Wrapper');
  button.view.children[1].tag = 'button';
  // AccessKit names a button without a label by the text nodes that the caller puts inside.
  assert.match(emitGpui(button), /Role::Button/);
  assert.doesNotMatch(emitGpui(button), /aria_label/);
  const tab = checked('Wrapper');
  tab.capabilities.push({
    kind: 'accessible',
    inputs: [],
    meta: { role: 'tab', nameFromContent: true },
    source: tab.source,
  });
  rejected(tab, tab.view.children[1].children[0].source, /name of its element/);
  const root = checked('OnlyContent');
  root.rootSurface.layout = explicitRootLayout;
  root.capabilities = [
    { kind: 'accessible', inputs: [], meta: { role: 'group' }, source: root.source },
  ];
  // Root facts attach to the embodied carrier, not to the caller's slot.
  assert.match(emitGpui(root), /Role::Group/);
  root.capabilities[0].meta.nameFromContent = true;
  rejected(root, root.view.source, /slot/);
});

test('GPUI lowers static and dynamic SVG feedback views', () => {
  for (const name of ['Fixed', 'Dynamic']) {
    assert.doesNotThrow(() => emitGpui(checked(name)), name);
  }
});

test('GPUI structurally lowers nested geometry-choice and preserves SVG root wiring', () => {
  const nested = checked('Dynamic');
  nested.view = {
    kind: 'element',
    tag: 'div',
    source: nested.view.source,
    children: [nested.view.children[0]],
  };
  assert.doesNotThrow(() => emitGpui(nested), 'nested geometry-choice');

  const addPress = (unit) => {
    unit.rootSurface.layout = explicitRootLayout;
    const id = 'onPress';
    unit.behaviors.push({
      binding: { id, name: id, type: 'unit', source: unit.source },
      phase: 'action',
      dependencies: [],
      params: [],
      body: [{ kind: 'return', source: unit.source }],
    });
    unit.connections = [{ event: 'press.commit', fn: id, source: unit.source }];
    return unit;
  };

  const root = addPress(checked('Fixed'));
  const rust = emitGpui(root);
  assert.match(rust, /on_click/);
  assert.match(rust, /\.child\(/);
  assert.doesNotMatch(rust, /text_color\(g::black\)/);

  const choiceRoot = addPress(checked('Dynamic'));
  assert.match(emitGpui(choiceRoot), /on_click/);
});

test('GPUI rejects unsupported SVG clipRule before Rust lowering', () => {
  const unit = checked('Fixed');
  const source = unit.view.source;
  const fill = unit.view.attributes.find((attribute) => attribute.name === 'fill');
  unit.view.attributes.push({ name: 'clipRule', fn: fill.fn, source });
  assert.throws(
    () => emitGpui(unit),
    (error) => {
      assert.equal(error.code, 'host-lowering');
      assert.match(error.message, /clipRule/);
      assert.deepEqual(error.source, source);
      return true;
    }
  );
});

test('TypeScript rejects malformed view data across Fixed, Wrapper, and Dynamic components', async () => {
  const irs = new Map();
  for (const name of ['Fixed', 'Wrapper', 'Dynamic']) {
    irs.set(name, checked(name));
  }
  for (const [name, mutate] of [
    [
      'Wrapper',
      (ir) => {
        const slot = ir.view.children[1].children[0];
        ir.view.children.push(slot);
        return slot;
      },
    ],
    [
      'Wrapper',
      (ir) => {
        const slot = ir.view.children[1].children[0];
        ir.view.children.push(structuredClone(slot));
        return slot;
      },
    ],
    [
      'Fixed',
      (ir) => {
        const shape = ir.view.children[0];
        shape.tag = 'unknown';
        return shape;
      },
    ],
    [
      'Fixed',
      (ir) => {
        const shape = ir.view.children[0];
        shape.children.push(structuredClone(shape));
        return shape;
      },
    ],
    [
      'Fixed',
      (ir) => {
        const shape = ir.view.children[0];
        shape.attributes.length = 0;
        return shape;
      },
    ],
    [
      'Fixed',
      (ir) => {
        const attr = ir.view.attributes[0];
        attr.fn = ir.view.attributes.find((a) => a.name === 'width').fn;
        return attr;
      },
    ],
    [
      'Fixed',
      (ir) => {
        const node = { kind: 'slot', source: ir.view.children[0].source };
        ir.view.children.push(node);
        return node;
      },
    ],
    [
      'Dynamic',
      (ir) => {
        const choice = ir.view.children[0];
        choice.cases.push(choice.cases[0]);
        return choice;
      },
    ],
    [
      'Dynamic',
      (ir) => {
        const choice = ir.view.children[0];
        choice.cases.pop();
        return choice;
      },
    ],
    [
      'Dynamic',
      (ir) => {
        delete ir.props[0].options;
        return ir.view.children[0];
      },
    ],
    [
      'Dynamic',
      (ir) => {
        const p = ir.props[0];
        p.default.value = 'unknown';
        return p;
      },
    ],
  ]) {
    const ir = structuredClone(irs.get(name));
    const { source } = mutate(ir);
    assert.throws(
      () => validateComponent(ir),
      (err) => {
        assert.deepEqual(err.source, source, err.message);
        return true;
      }
    );
  }
});
