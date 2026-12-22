import assert from 'node:assert/strict';
import path from 'node:path';
import test from 'node:test';
import { AUTHORING_DECLARATIONS, createProtoProgram } from '../src/frontend.ts';
import { produceComponentIR } from '../src/producer.ts';
import { ComponentIRDiagnostic, validateComponent } from '../src/targets/validate.ts';
import { emitReact } from '../src/targets/react.ts';
import { emitVue2 } from '../src/targets/vue2.ts';
import { emitVue3 } from '../src/targets/vue3.ts';
import { emitWebComponents } from '../src/targets/web-components.ts';
import { emitGpui } from '../src/targets/gpui.ts';
import { typecheckNativeModule } from './fixtures/typecheck-native.mjs';

const repoRoot = path.resolve(import.meta.dirname, '../../..');
const entries = [
  ['switch/root.proto.ts', 'BaseSwitchRoot'],
  ['switch/thumb.proto.ts', 'BaseSwitchThumb'],
  ['tabs/root.proto.ts', 'BaseTabsRoot'],
  ['tabs/list.proto.ts', 'BaseTabsList'],
  ['tabs/trigger.proto.ts', 'BaseTabsTrigger'],
  ['tabs/content.proto.ts', 'BaseTabsContent'],
  ['tabs/indicator.proto.ts', 'BaseTabsIndicator'],
  ['collapsible/root.proto.ts', 'BaseCollapsibleRoot'],
  ['collapsible/trigger.proto.ts', 'BaseCollapsibleTrigger'],
  ['collapsible/content.proto.ts', 'BaseCollapsibleContent'],
];
const emitters = {
  react: emitReact,
  vue3: emitVue3,
  vue2: emitVue2,
  'web-components': emitWebComponents,
};

function produceEntry(relative, publicName) {
  const fileName = path.resolve(repoRoot, 'packages/prototypes/base/src', relative);
  const program = createProtoProgram({
    rootNames: [fileName],
    currentDirectory: repoRoot,
    compilerOptions: { paths: { '@proto.ui/core/authoring': [AUTHORING_DECLARATIONS] } },
  });
  const result = produceComponentIR(program, { fileName, publicName, exportName: 'default' });
  assert.equal(result.status, 'produced', `${relative}: ${JSON.stringify(result.diagnostics)}`);
  assert.ok(result.component, `${relative}: producer omitted component`);
  return result.component;
}

test('PU-1 Slice 2: each Base Switch/Tabs/Collapsible proto has an independent IR and Web lowering', () => {
  const components = entries.map(([relative, publicName]) => produceEntry(relative, publicName));
  const family = components
    .flatMap((component) => component.families ?? [])
    .find((item) => item.debugName === 'base-tabs');
  assert.ok(family, 'Tabs family metadata must be present in the produced IR');
  assert.deepEqual(
    family.roles.find((role) => role.name === 'root')?.cardinality,
    {
      min: 1,
      max: 1,
      source: family.roles.find((role) => role.name === 'root').cardinality.source,
    },
    'Tabs root cardinality must survive production'
  );
  assert.ok(
    family.relations.some(
      (relation) =>
        relation.kind === 'contains' && relation.parent === 'root' && relation.child === 'list'
    ),
    'Tabs root/list relation must survive production'
  );

  // Web Components local lowering exposes inputs/projections as class accessors and rejects
  // HTMLElement IDL member collisions ("draggable" and "hidden") fail-closed. Those sources
  // must fail with a structured host-name diagnostic on WC while lowering on the other 3 Web targets.
  const wcMemberCollisions = new Map([
    ['switch/root.proto.ts', 'draggable'],
    ['tabs/content.proto.ts', 'hidden'],
    ['collapsible/content.proto.ts', 'hidden'],
  ]);
  for (const [target, emit] of Object.entries(emitters)) {
    if (target === 'web-components') {
      const lowered = [];
      for (let i = 0; i < components.length; i++) {
        const member = wcMemberCollisions.get(entries[i][0]);
        if (member) {
          assert.throws(
            () => emit(components[i]),
            (error) =>
              error instanceof ComponentIRDiagnostic &&
              error.code === 'host-name' &&
              error.category === 'backend-missing' &&
              error.message.includes(member)
          );
        } else {
          lowered.push(emit(components[i]));
        }
      }
      typecheckNativeModule(lowered, target);
    } else {
      const modules = components.map((component) => emit(component));
      typecheckNativeModule(modules, target);
      const drag = modules[entries.findIndex(([, name]) => name === 'BaseSwitchRoot')];
      for (const input of ['disabled', 'reverse', 'direction', 'epoch'])
        assert.match(drag, new RegExp(`bindAxis\\([^;]*\\b${input}:`), `${target} axis ${input}`);
    }
  }
});

test('PU-1 Slice 2: unsupported native lowering fails closed for each independent source', () => {
  for (const [relative, publicName] of entries) {
    const component = produceEntry(relative, publicName);
    assert.throws(
      () => emitGpui(component),
      (error) => {
        assert.ok(
          error instanceof ComponentIRDiagnostic,
          `${relative}: expected structured diagnostic`
        );
        assert.equal(error.category, 'backend-missing', `${relative}: expected backend-missing`);
        return true;
      },
      `${relative}: GPUI lowering must fail closed`
    );
  }
});

test('PU-1 Slice 2: anatomy metadata rejects malformed cardinality and relation endpoints', () => {
  const component = produceEntry('switch/root.proto.ts', 'BaseSwitchRoot');
  const family = component.families?.find((item) => item.debugName === 'base-switch');
  assert.ok(family, 'Switch family metadata must be present in the produced IR');
  const malformedCardinality = {
    ...component,
    families: [
      {
        ...family,
        roles: family.roles.map((role) =>
          role.name === 'root'
            ? { ...role, cardinality: { ...role.cardinality, min: 2, max: 1 } }
            : role
        ),
      },
    ],
  };
  assert.throws(
    () => validateComponent(malformedCardinality),
    (error) => error instanceof ComponentIRDiagnostic && /cardinality/i.test(error.message)
  );

  const malformedRelation = {
    ...component,
    families: [
      {
        ...family,
        relations: [
          ...family.relations,
          { kind: 'contains', parent: 'root', child: 'missing', source: family.source },
        ],
      },
    ],
  };
  assert.throws(
    () => validateComponent(malformedRelation),
    (error) => error instanceof ComponentIRDiagnostic && /relation/i.test(error.message)
  );
});
