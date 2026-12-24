import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import path from 'node:path';
import test from 'node:test';
import { createProtoProgram, analyzeProtoProgram } from '../src/frontend.ts';
import { produceComponentIR } from '../src/producer.ts';
import { emitGpui } from '../src/targets/gpui.ts';
import { emitFlutter } from '../src/targets/flutter.ts';
import { typecheckNativeModule } from './fixtures/typecheck-native.mjs';
import { webEmitters } from './fixtures/web-hosts.mjs';
import { discoverFamilies, planEntries } from './benchmarks/official-library-inventory.mjs';

const repoRoot = path.resolve(import.meta.dirname, '../../..');
const lucideRequire = createRequire(
  path.resolve(repoRoot, 'packages/prototypes/lucide/package.json')
);
const upstreamIconNodes = lucideRequire('lucide-static/icon-nodes.json');

function irSvgNodeGeometry(ir, node) {
  const behaviorById = new Map(ir.behaviors.map((behavior) => [behavior.binding.id, behavior]));
  const attrs = {};
  for (const attr of node.attributes) {
    const beh = behaviorById.get(attr.fn);
    assert.ok(beh && beh.body.length === 1 && beh.body[0].kind === 'return');
    const ret = beh.body[0].value;
    assert.equal(ret.kind, 'lit');
    const kebab = attr.name.replace(/[A-Z]/g, (ch) => `-${ch.toLowerCase()}`);
    if (ret.value.kind === 'text') {
      attrs[kebab] = ret.value.value;
    } else if (ret.value.kind === 'number') {
      const buf = Buffer.from(ret.value.bits, 'hex');
      attrs[kebab] = String(buf.readDoubleBE(0));
    } else {
      throw new Error(`Unexpected SVG attribute literal kind: ${ret.value.kind}`);
    }
  }
  return [node.tag, attrs];
}

function lucidePublicName(prototypeName) {
  return prototypeName
    .split(/[^A-Za-z0-9]+/)
    .filter(Boolean)
    .map((part) => part[0].toUpperCase() + part.slice(1))
    .join('');
}

function expectedUpstreamGeometry(iconName) {
  return upstreamIconNodes[iconName].map(([tag, attributes]) => [
    tag,
    Object.fromEntries(
      Object.entries(attributes).map(([key, value]) => [
        key,
        typeof value === 'string' && /^-?\d+(\.\d+)?$/.test(value.trim())
          ? String(Number(value.trim()))
          : String(value).trim(),
      ])
    ),
  ]);
}

test('every Lucide icon has the geometry of its upstream source, and prints on all six targets', () => {
  const lucide = discoverFamilies().families.find(({ family }) => family === 'lucide');
  assert.equal(lucide.asHooks, 1696);
  assert.equal(lucide.prototypeFiles, 1);
  const { entries } = planEntries([lucide]);
  assert.equal(entries.length, 1696);

  const fileOf = ({ entry }) => path.resolve(repoRoot, entry);
  const program = createProtoProgram({
    rootNames: [...new Set(entries.map(fileOf))],
    currentDirectory: repoRoot,
  });
  const analysis = analyzeProtoProgram(program);
  assert.deepEqual(analysis.diagnostics.slice(0, 5), []);
  assert.ok(analysis.sourceValid && analysis.analysisComplete);

  // Fixed icons share one factory. The printers see only the tags and attribute names that differ,
  // so each combination prints once, and the dynamic icon prints the geometry of every icon.
  const printed = new Set();
  const fixed = [];
  let dynamic;
  for (const entry of entries) {
    const { status, diagnostics, component } = produceComponentIR(program, {
      fileName: fileOf(entry),
      exportName: entry.exportName,
      publicName: lucidePublicName(entry.name),
    });
    assert.equal(status, 'produced', `${entry.id}: ${JSON.stringify(diagnostics.slice(0, 3))}`);
    const { kind, children } = component.view;
    assert.equal(kind, 'svg');
    const geometry = (nodes) => nodes.map((node) => irSvgNodeGeometry(component, node));
    if (entry.subpath.startsWith('./icons/')) {
      const icon = entry.subpath.slice('./icons/'.length);
      const nodes = geometry(children);
      assert.deepEqual(nodes, expectedUpstreamGeometry(icon), icon);
      const shapes = nodes.map(([tag, attributes]) => [tag, ...Object.keys(attributes)].join(' '));
      if (shapes.some((shape) => !printed.has(shape))) fixed.push(component);
      shapes.forEach((shape) => printed.add(shape));
    } else {
      assert.equal(entry.exportName, 'lucideIcon');
      const [{ kind: choice, cases }] = children;
      assert.equal(choice, 'geometry-choice');
      assert.equal(cases.length, 1695);
      for (const { key, children } of cases)
        assert.deepEqual(geometry(children), expectedUpstreamGeometry(key), key);
      dynamic = component;
    }
  }
  assert.deepEqual([...new Set([...printed].map((shape) => shape.split(' ')[0]))].sort(), [
    'circle',
    'ellipse',
    'line',
    'path',
    'polygon',
    'polyline',
    'rect',
  ]);

  for (const [target, emit] of Object.entries(webEmitters)) {
    typecheckNativeModule(
      fixed.map((component) => emit(component)),
      target
    );
    assert.ok(emit(dynamic));
  }
  for (const component of [...fixed, dynamic]) {
    assert.ok(emitGpui(component));
    assert.match(emitFlutter(component), /extends CustomPainter/);
  }
});
