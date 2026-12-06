import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import test from 'node:test';
import { createProtoProgram } from '@proto.ui/compiler/frontend';
import { produceComponentIR } from '@proto.ui/compiler/producer';
import { emitGpui } from '@proto.ui/compiler/targets/gpui';
import { emitWebComponents } from '@proto.ui/compiler/targets/web-components';
import { validateComponent } from '@proto.ui/compiler/targets/validate';
import { authoredSource } from './fixtures/authoring-source.mjs';

const fixture = new URL(
  './fixtures/authoring-native-controls/controls.proto.ts.txt',
  import.meta.url
);
const file = fileURLToPath(fixture),
  source = readFileSync(file, 'utf8');
function authored(name) {
  const result = authoredSource(fixture, name, name);
  assert.equal(result.status, 'produced', JSON.stringify(result.diagnostics));
  return result.component;
}
function edited(text, name) {
  const program = createProtoProgram({
    rootNames: [file],
    project: fileURLToPath(new URL('tsconfig.json', fixture)),
    sourceOverrides: { [file]: text },
  });
  return produceComponentIR(program, { fileName: file, publicName: name, exportName: name });
}
const callback = (body) => body.behaviors.find((f) => f.binding.id === body.nativeControl.callback);
const data = (u, t) => u.types[Number(t.slice(5))];
const task = (u) => u.behaviors.find((f) => f.phase === 'task');
const wait = (u) => task(u).blocks.find((b) => b.end.kind === 'await').end;
const sample = (u) =>
  task(u)
    .blocks.flatMap((b) => b.instructions)
    .find((op) => op.value?.kind === 'clock-now');
const cases = {
  Single: [
    (u) => {
      u.nativeControl.lineMode = 'rows';
      return u.nativeControl.source;
    },
    (u) => {
      u.nativeControl.inputs[0].fn = 'foreign';
      return u.nativeControl.inputs[0].source;
    },
    (u) => {
      const c = u.nativeControl,
        x = c.inputs.find((i) => i.name === 'value');
      x.fn = c.inputs.find((i) => i.name === 'placeholder').fn;
      return x.source;
    },
    (u) => {
      const input = u.nativeControl.inputs[0];
      u.nativeControl.inputs.push(input);
      return input.source;
    },
    (u) => {
      u.nativeControl.callback = u.nativeControl.inputs[0].fn;
      return u.nativeControl.source;
    },
    (u) => {
      const record = data(u, callback(u).params[0].type),
        opt = data(u, record.fields.find((f) => f.name === 'selection').type);
      opt.cases.find((c) => c.tag === 'none').tag = 'omitted';
      return u.nativeControl.source;
    },
    (u) => {
      u.view.children.push({ kind: 'slot', source: u.view.source });
      return u.view.source;
    },
    (u) => {
      delete u.nativeControl;
      return u.view.source;
    },
    (u) => {
      u.view.tag = 'div';
      return u.nativeControl.source;
    },
  ],
  Picture: [
    (u) => {
      u.nativeControl.inputs = u.nativeControl.inputs.filter((i) => i.name !== 'src');
      return u.nativeControl.source;
    },
    (u) => {
      const fit = u.nativeControl.inputs.find((i) => i.name === 'fit');
      fit.fn = u.nativeControl.inputs.find((i) => i.name === 'decorative').fn;
      return fit.source;
    },
    (u) => {
      callback(u).params[0].type = 'bool';
      return u.nativeControl.source;
    },
  ],
  Picker: [
    (u) => {
      u.nativeControl.reset = '';
      return u.nativeControl.source;
    },
    (u) => {
      u.actions.push({ name: u.nativeControl.reset, fn: u.nativeControl.callback });
      return u.nativeControl.source;
    },
    (u) => {
      const field = data(u, callback(u).params[0].type).fields.find((f) => f.name === 'names');
      field.type = 'tokens';
      return u.nativeControl.source;
    },
    (u) => {
      u.nativeControl.callback = 'unknown';
      return u.nativeControl.source;
    },
  ],
  Countdown: [
    (u) => {
      const e = u.externs[0];
      e.params[0].type = 'text';
      return e.binding.source;
    },
    (u) => {
      const e = u.externs[0];
      e.binding.type = 'number';
      return e.binding.source;
    },
    (u) => {
      const e = u.externs[0];
      e.targets = ['gpui'];
      return e.binding.source;
    },
    (u) => {
      const e = u.externs[0];
      e.intrinsic = 'external-delay';
      return e.binding.source;
    },
    (u) => {
      const e = u.externs[0];
      const err = data(u, data(u, e.binding.type).cases.find((c) => c.tag === 'err').payload);
      data(u, err.fields[0].type).value = 'cancel';
      return e.binding.source;
    },
    (u) => {
      delete u.tasks[0].lifetime;
      return u.tasks[0].source;
    },
    (u) => {
      const end = wait(u);
      end.args = [{ kind: 'bool', value: true }];
      return end.source;
    },
    (u) => {
      const end = wait(u);
      end.args = [];
      return end.source;
    },
    (u) => {
      const end = wait(u);
      end.extern = 'unknown';
      return end.source;
    },
    (u) => {
      const end = wait(u);
      task(u).blocks.find((b) => b.id === end.resume.block).params[0].type = 'text';
      return end.source;
    },
    (u) => {
      const start = u.behaviors
        .flatMap((f) => f.blocks.flatMap((b) => b.instructions))
        .find((i) => i.kind === 'start');
      start.args = [{ kind: 'text', value: 'later' }];
      return start.source;
    },
    (u) => {
      const stop = u.behaviors
        .flatMap((f) => f.blocks.flatMap((b) => b.instructions))
        .find((i) => i.kind === 'cancel');
      stop.task = 'foreign';
      return stop.source;
    },
    (u) => {
      const s = sample(u);
      s.binding.type = 'bool';
      return s.source;
    },
    (u) => {
      const p = u.behaviors.find((f) => f.phase === 'pure');
      const at = p.binding.source;
      p.blocks[0].end = { kind: 'return', value: { kind: 'clock-now', source: at }, source: at };
      return at;
    },
  ],
};

test('作者声明按绑定解析，原生控件要求自己的渲染根', () => {
  const result = edited(source.replace('renderer.nativeControl()', "renderer.el('div')"), 'Single');
  assert.equal(result.status, 'unavailable');
  assert.ok(
    result.diagnostics.some((d) => d.code === 'PUI_NATIVE_ROOT' && d.location.file === file)
  );
  const timer = edited(
    source
      .replace('delay as waitFor,', '')
      .replace(
        'function editor(',
        "import * as api from '@proto.ui/core/authoring';\nconst waitFor = api.delay;\nfunction editor("
      ),
    'Countdown'
  );
  assert.equal(timer.status, 'produced', JSON.stringify(timer.diagnostics));
  assert.equal(timer.component.externs[0].intrinsic, 'delay');
});

test('文件选择器的 reset 不能覆盖自定义元素的生命周期或输入属性', () => {
  for (const name of ['connectedCallback', 'accept']) {
    const result = edited(source.replace("'resetSelection'", JSON.stringify(name)), 'Picker');
    assert.equal(result.status, 'produced');
    assert.throws(
      () => emitWebComponents(result.component),
      (error) => {
        assert.equal(error.code, 'host-name');
        assert.deepEqual(error.source, result.component.nativeControl.source);
        return true;
      }
    );
  }
});

test('TypeScript 和独立 Rust 接收端在作者位置拒绝错误声明、句柄与操作数', async (t) => {
  const generator = process.env.PROTO_UI_GPUI_GENERATOR,
    manifest = fileURLToPath(new URL('../targets/gpui/Cargo.toml', import.meta.url));
  for (const [name, mutations] of Object.entries(cases))
    await t.test(name, async () => {
      const unit = authored(name);
      validateComponent(unit);
      const at = unit.nativeControl?.source ?? wait(unit).source;
      await assert.rejects(emitGpui(unit, { generator }), (e) => {
        assert.equal(e.code, 'host-lowering', e.message);
        assert.deepEqual(e.source, at);
        assert.ok(e.bindings.includes(unit.id));
        return true;
      });
      const wire = JSON.parse(await emitGpui(unit, { generator: '/usr/bin/tee' }));
      for (const [i, mutate] of mutations.entries()) {
        const copy = structuredClone(wire),
          expected = mutate(copy.ir),
          label = `${name} #${i + 1}`;
        assert.throws(
          () => validateComponent(copy.ir),
          (e) => {
            assert.deepEqual(e.source, expected, `${label} ${e.message}`);
            return true;
          },
          label
        );
        const run = spawnSync(
          generator ?? 'cargo',
          generator ? [] : ['run', '--quiet', '--locked', '--manifest-path', manifest],
          { encoding: 'utf8', input: JSON.stringify(copy) }
        );
        assert.equal(run.status, 1, label);
        assert.equal(run.stdout, '', label);
        assert.match(run.stderr, /invalid-ir/, label);
        assert.ok(
          run.stderr.includes(`${expected.file}:${expected.start}-${expected.end}`),
          `${label} ${run.stderr}`
        );
      }
    });
  const clock = edited(
    "import { definePrototype } from '@proto.ui/core/authoring'; export const Clock=definePrototype({name:'clock',setup(def){const value=def.state.define<number>('sample',{initialize:()=>0}); def.expose.action('sample',def.action('sample',run=>run.set(value,run.now())));return view=>view.el('span');}});",
    'Clock'
  );
  assert.equal(clock.status, 'produced');
  const site = clock.component.behaviors
    .flatMap((f) => f.blocks.flatMap((b) => b.instructions))
    .find((i) => i.value?.kind === 'clock-now').value.source;
  await assert.rejects(emitGpui(clock.component, { generator }), (e) => {
    assert.equal(e.code, 'host-lowering');
    assert.deepEqual(e.source, site);
    return true;
  });
});
