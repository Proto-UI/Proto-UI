import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import path from 'node:path';
import test from 'node:test';
import { createProtoProgram, analyzeProtoProgram } from '../src/frontend.ts';
import { produceComponentIR } from '../src/producer.ts';
import { emitReact } from '../src/targets/react.ts';
import { emitVue2 } from '../src/targets/vue2.ts';
import { emitVue3 } from '../src/targets/vue3.ts';
import { emitWebComponents } from '../src/targets/web-components.ts';
import { emitGpui } from '../src/targets/gpui.ts';
import { emitFlutter } from '../src/targets/flutter.ts';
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

test('PU-2 full export inventory: all 1,696 Lucide identities pass source analysis, IR production, upstream geometry parity, and all five official host lowerings (with Flutter fail-closed)', () => {
  const inventory = discoverFamilies();
  const lucide = inventory.families.find((family) => family.family === 'lucide');
  assert.ok(lucide, 'lucide family discovered');
  assert.equal(lucide.prototypeCount, 1696);
  assert.equal(lucide.asHooks, 1696);
  assert.equal(lucide.prototypeFiles, 1);

  const plan = planEntries([lucide]);
  assert.equal(plan.totalEntries, 1696);

  const rootFiles = [...new Set(plan.entries.map((entry) => path.resolve(repoRoot, entry.entry)))];
  const program = createProtoProgram({ rootNames: rootFiles, currentDirectory: repoRoot });
  const analysis = analyzeProtoProgram(program);
  assert.equal(analysis.sourceValid, true, JSON.stringify(analysis.diagnostics.slice(0, 5)));
  assert.equal(analysis.analysisComplete, true, JSON.stringify(analysis.diagnostics.slice(0, 5)));
  assert.equal(analysis.diagnostics.length, 0);

  const counts = {
    produced: 0,
    react: 0,
    vue3: 0,
    vue2: 0,
    'web-components': 0,
    gpui: 0,
    flutterFailClosed: 0,
  };

  for (const entry of plan.entries) {
    const fileName = path.resolve(repoRoot, entry.entry);
    const result = produceComponentIR(program, {
      fileName,
      exportName: entry.exportName,
      publicName: lucidePublicName(entry.name),
    });
    assert.equal(
      result.status,
      'produced',
      `${entry.id}: ${JSON.stringify(result.diagnostics.slice(0, 3))}`
    );
    counts.produced += 1;

    // Verify IR geometry matches upstream lucide-static/icon-nodes.json for every single icon.
    if (entry.subpath.startsWith('./icons/')) {
      const iconName = entry.subpath.slice('./icons/'.length);
      assert.equal(result.component.view.kind, 'svg');
      assert.equal(result.component.view.tag, 'svg');
      const actual = result.component.view.children.map((child) =>
        irSvgNodeGeometry(result.component, child)
      );
      assert.deepEqual(actual, expectedUpstreamGeometry(iconName), `IR geometry for ${iconName}`);
    } else {
      assert.equal(entry.exportName, 'lucideIcon');
      assert.equal(result.component.view.kind, 'svg');
      assert.equal(result.component.view.children.length, 1);
      const choice = result.component.view.children[0];
      assert.equal(choice.kind, 'geometry-choice');
      assert.equal(choice.cases.length, 1695);
      for (const arm of choice.cases) {
        const actual = arm.children.map((child) => irSvgNodeGeometry(result.component, child));
        assert.deepEqual(
          actual,
          expectedUpstreamGeometry(arm.key),
          `dynamic IR geometry for ${arm.key}`
        );
      }
    }

    for (const [target, emit] of [
      ['react', emitReact],
      ['vue3', emitVue3],
      ['vue2', emitVue2],
      ['web-components', emitWebComponents],
    ]) {
      const output = emit(result.component);
      assert.ok(typeof output === 'string' && output.length > 0, `${entry.id}:${target}`);
      counts[target] += 1;
    }

    const gpui = emitGpui(result.component);
    assert.ok(typeof gpui === 'string' && gpui.length > 0, `${entry.id}:gpui`);
    counts.gpui += 1;

    assert.throws(
      () => emitFlutter(result.component),
      (error) =>
        (error.code === 'host-lowering' && /Inline SVG/.test(error.message)) ||
        (error.code === 'host-name' && /Reserved Dart name/.test(error.message)),
      `${entry.id}:flutter`
    );
    counts.flutterFailClosed += 1;
  }

  assert.deepEqual(counts, {
    produced: 1696,
    react: 1696,
    vue3: 1696,
    vue2: 1696,
    'web-components': 1696,
    gpui: 1696,
    flutterFailClosed: 1696,
  });
});
