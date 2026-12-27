import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { createProtoProgram } from '../src/frontend.ts';
import { produceComponentIR } from '../src/producer.ts';
import { analyzeComponent } from '../src/middle.ts';
import { emitGpui } from '../src/targets/gpui.ts';
import { supportsRustModule } from '../src/emit/rust-local.ts';
import { emitTargetComponent } from '../src/target-dispatch.ts';

const entry = fileURLToPath(
  new URL('./fixtures/authoring-input/input.proto.ts.txt', import.meta.url)
);
function program(children = '[r.get(active)?r.get(on):r.get(off)]') {
  const source = `import {definePrototype} from '@proto.ui/core/authoring';
    export default definePrototype({name:'conditional-label',
      rootSurface:{resolution:{kind:'declared',tag:'button'},layout:{kind:'explicit',targets:{gpui:'box'}}},
      setup(def){
        const active=def.state.define<boolean>('active',{initialize:()=>false});
        const props=def.props.define({on:{type:'string',default:'On'},off:{type:'string',default:'Off'}});
        const on=def.derive('on',r=>r.get(props.on));
        const off=def.derive('off',r=>r.get(props.off));
        const flip=def.action('flip',run=>run.set(active,!run.get(active)));
        def.event.on('press.commit',flip);
        return r=>${children};
      }});`;
  const result = produceComponentIR(
    createProtoProgram({ rootNames: [entry], sourceOverrides: { [entry]: source } }),
    { fileName: entry, publicName: 'ConditionalLabel' }
  );
  assert.equal(result.status, 'produced', JSON.stringify(result.diagnostics));
  return result.component;
}
function nativeTool(name) {
  return [name, path.join(homedir(), '.cargo', 'bin', name)].find(
    (bin) => spawnSync(bin, ['--version'], { encoding: 'utf8' }).status === 0
  );
}

test('conditional text uses one reactive value and one declared GPUI button owner', async () => {
  const ir = program();
  assert.equal(ir.rootSurface.resolution.tag, 'button');
  assert.equal(ir.view.kind, 'fragment');
  assert.equal(ir.view.children[0].kind, 'view-choice');
  assert.equal(supportsRustModule(analyzeComponent(ir, 'gpui')), true);
  const code = emitGpui(ir);
  assert.equal(await emitTargetComponent('gpui', ir, { bindings: {} }), code);
  assert.equal((code.match(/\.role\(g::Role::Button\)/g) ?? []).length, 1);
  assert.equal((code.match(/\.on_click\(/g) ?? []).length, 1);
  assert.equal((code.match(/let text_\d+ =/g) ?? []).length, 1);
  assert.match(
    code,
    /let text_1 = if self\.field_0 \{\s*Str::from\(String::from\(self\.props\.on\.as_str\(\)\)\)\s*\} else \{\s*Str::from\(String::from\(self\.props\.off\.as_str\(\)\)\)\s*\};/
  );
  assert.match(code, /node = node\.aria_label\(text_1\.clone\(\)\);/);
  assert.match(code, /node = node\.child\(text_1\);/);
  assert.match(code, /self\.field_0 = !self\.field_0;/);
  assert.match(code, /cx\.notify\(\)/);
});

test('mixed, multiple, absent and nested conditional text arms remain fail-closed', () => {
  for (const children of [
    "[r.get(active)?r.get(on):r.el('span',{},[r.get(off)])]",
    '[r.get(active)?[r.get(on),r.get(off)]:r.get(off)]',
    '[r.get(active)?r.get(on):null]',
    '[r.get(active)?(r.get(active)?r.get(on):r.get(off)):r.get(off)]',
  ]) {
    const ir = program(children);
    assert.equal(supportsRustModule(analyzeComponent(ir, 'gpui')), false, children);
    assert.throws(
      () => emitGpui(ir),
      (e) => e.code === 'host-lowering' && /exactly one text node/.test(e.message),
      children
    );
  }
});

test('generated text selection compiles and follows state and current props in native Rust', (t) => {
  const rustc = nativeTool('rustc');
  if (!rustc) {
    t.skip('Rust compiler unavailable');
    return;
  }
  const code = emitGpui(program());
  const selection = code.match(/let text_1 = if self\.field_0 \{[\s\S]*?\n\s*\};/)?.[0];
  assert.ok(selection);
  const dir = mkdtempSync(path.join(tmpdir(), 'pui-gpui-conditional-text-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const source = path.join(dir, 'main.rs');
  writeFileSync(
    source,
    `type Str=String; struct Props {on:String,off:String} struct Label {field_0:bool,props:Props}
    impl Label {fn text(&self)->String {${selection} text_1}}
    fn main(){let mut label=Label{field_0:false,props:Props{on:"On".into(),off:"Off".into()}};
      assert_eq!(label.text(),"Off");label.field_0=true;assert_eq!(label.text(),"On");
      label.props.on="Updated".into();assert_eq!(label.text(),"Updated");
      label.field_0=false;label.props.off="Current off".into();assert_eq!(label.text(),"Current off");}`
  );
  const bin = path.join(dir, 'proof');
  const compile = spawnSync(rustc, ['--edition=2021', source, '-o', bin], { encoding: 'utf8' });
  assert.equal(compile.status, 0, compile.stderr);
  const run = spawnSync(bin, [], { encoding: 'utf8' });
  assert.equal(run.status, 0, run.stderr);
  const rustfmt = nativeTool('rustfmt');
  if (rustfmt) {
    const formatted = spawnSync(rustfmt, ['--edition', '2021', '--emit', 'stdout'], {
      input: code,
      encoding: 'utf8',
    });
    assert.equal(formatted.status, 0, formatted.stderr);
  }
});

test('preserved Controlled Toggle children-array source emits through GPUI dispatch unchanged', async () => {
  const source = readFileSync(
    new URL('../../../internal/compiler/examples/controlled-toggle.proto.ts.txt', import.meta.url),
    'utf8'
  );
  const result = produceComponentIR(
    createProtoProgram({ rootNames: [entry], sourceOverrides: { [entry]: source } }),
    { fileName: entry, publicName: 'Toggle' }
  );
  assert.equal(result.status, 'produced', JSON.stringify(result.diagnostics));
  assert.equal(result.component.view.kind, 'fragment');
  const code = emitGpui(result.component);
  assert.equal(await emitTargetComponent('gpui', result.component, { bindings: {} }), code);
  assert.equal((code.match(/\.role\(g::Role::Button\)/g) ?? []).length, 1);
});
