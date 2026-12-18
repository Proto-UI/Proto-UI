import assert from 'node:assert/strict';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { createProtoProgram } from '../src/frontend.ts';
import { produceComponentIR } from '../src/producer.ts';
import { analyzeComponent } from '../src/middle.ts';
import { supportsLocalModule } from '../src/emit/typescript-local.ts';
import { emitReact } from '../src/targets/react.ts';
import { emitVue2 } from '../src/targets/vue2.ts';
import { emitVue3 } from '../src/targets/vue3.ts';
import { typecheckNativeModule } from './fixtures/typecheck-native.mjs';
import { authoredSource } from './fixtures/authoring-source.mjs';

const entry = fileURLToPath(
  new URL('./fixtures/authoring-traits/controls.proto.ts.txt', import.meta.url)
);
const project = fileURLToPath(
  new URL('./fixtures/authoring-traits/tsconfig.json', import.meta.url)
);

function overlayProgram({ portal = false, container = false, extra = '' } = {}) {
  const source = `import { definePrototype } from '@proto.ui/core/authoring';
    export default definePrototype({ name: 'overlay-probe', setup(def) {
      const open = def.state.define<boolean>('open', { initialize: () => false });
      const props = def.props.define({ destination: { type: 'string', default: '' } });
      const toggle = def.action('toggle', (run) => { run.set(open, !run.get(open)); });
      def.expose.state('open', open);
      def.expose.action('toggle', toggle);
      def.view.overlay({ open${portal ? ', portal: true' : ''}${container ? ', container: props.destination' : ''} });
      ${extra}
      return (view) => view.el('section', {}, [view.el('span', {}, [view.get(open) ? 'Open' : 'Closed'])]);
    } });`;
  const program = createProtoProgram({
    rootNames: [entry],
    project,
    sourceOverrides: { [entry]: source },
  });
  const result = produceComponentIR(program, { fileName: entry, publicName: 'OverlayProbe' });
  assert.equal(result.status, 'produced', JSON.stringify(result.diagnostics));
  return result.component;
}

test('a single root overlay lowers natively on React through the target realization', () => {
  const ir = overlayProgram({ portal: true, container: true });
  assert.deepEqual(
    ir.capabilities.map((cap) => cap.kind),
    ['overlay']
  );
  const unit = analyzeComponent(ir, 'react');
  assert.equal(supportsLocalModule(unit), false);
  assert.equal(supportsLocalModule(unit, { capabilities: ['overlay'] }), true);

  const generated = emitReact(ir);
  assert.match(
    generated,
    /import \{ ViewGeometry \} from "@proto\.ui\/compiler\/support\/view-geometry";/
  );
  assert.match(generated, /import \{ OverlaySurface \} from "@proto\.ui\/compiler\/support\/overlay";/);
  assert.match(generated, /import \{ createPortal \} from "react-dom";/);
  assert.match(generated, /const \[\$geometry\] = useState\(\(\) => new ViewGeometry\(\)\);/);
  assert.match(generated, /const \[\$overlay\] = useState\(\(\) => new OverlaySurface\(\)\);/);
  assert.match(
    generated,
    /const \[\$portalOwner, \$setPortalOwner\] = useState<HTMLElement \| null>\(null\);/
  );
  assert.match(generated, /\$geometry\.attach\(_root, \$signal, undefined\);/);
  assert.match(
    generated,
    /\$overlay\.attach\(\$geometry, _root, \$overlay\.owner as HTMLElement, \$signal, \(\) => \{/
  );
  assert.match(generated, /\$geometry\.publishInputs\(/);
  assert.match(generated, /\$overlay\.project\(\);/);
  assert.match(generated, /\$geometry\.commit\(\$revision\);/);
  assert.match(generated, /createElement\(Fragment, null, createElement\("span", \{/);
  assert.match(generated, /\$overlay\.target\(\$portalOwner\)/);
  assert.match(generated, /open:\s*([A-Za-z0-9_$]+),\s*shown:\s*\1/);
  assert.match(generated, /portal:\s*[A-Za-z0-9_$]+,\s*container:\s*[A-Za-z0-9_$]+/);
  assert.match(generated, /\? \[[\s\S]*: \[\]/);
  assert.doesNotMatch(generated, /\bbindInputView\b/);
  typecheckNativeModule(generated, 'react');
});

test('overlay readers include only the inputs declared on the capability', () => {
  const ir = overlayProgram();
  const generated = emitReact(ir);
  assert.match(generated, /open:\s*([A-Za-z0-9_$]+),\s*shown:\s*\1/);
  assert.doesNotMatch(generated, /\bportal:/);
  assert.doesNotMatch(generated, /\bcontainer:/);
});

test('overlay falls back when another capability, region family or non-React host is involved', () => {
  const sibling = overlayProgram({ extra: 'def.view.positioning({ x: 1, y: 2 });' });
  assert.deepEqual(
    sibling.capabilities.map((cap) => cap.kind),
    ['overlay', 'positioning']
  );
  assert.equal(
    supportsLocalModule(analyzeComponent(sibling, 'react'), { capabilities: ['overlay'] }),
    false
  );
  assert.match(emitReact(sibling), /\$bindInputs/);

  const panel = authoredSource(
    new URL('./fixtures/authoring-overlay/overlay.proto.ts.txt', import.meta.url),
    'Panel',
    'Panel'
  );
  assert.equal(panel.status, 'produced', JSON.stringify(panel.diagnostics));
  assert.equal(
    supportsLocalModule(analyzeComponent(panel.component, 'react'), { capabilities: ['overlay'] }),
    false
  );

  const ir = overlayProgram();
  for (const [target, emit] of [
    ['vue2', emitVue2],
    ['vue3', emitVue3],
  ]) {
    assert.equal(supportsLocalModule(analyzeComponent(ir, target)), false, target);
    assert.match(emit(ir), /OverlaySurface/, target);
  }
});
