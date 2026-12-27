import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import test from 'node:test';
import { createProtoProgram } from '@proto.ui/compiler/frontend';
import { capabilityTag } from '@proto.ui/compiler/capabilities';
import { analyzeComponent } from '@proto.ui/compiler/middle';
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
const NATIVE_KINDS = new Set(['text-control', 'image-view', 'file-picker']);
const nc = (u) => u.capabilities.find((c) => NATIVE_KINDS.has(c.kind));
const callback = (body) => body.behaviors.find((f) => f.binding.id === nc(body).callback);
const data = (u, t) => u.types[Number(t.slice(5))];
const task = (u) => u.behaviors.find((f) => f.phase === 'task');
const walkAll = (stmts, pred) => {
  for (const s of stmts) {
    if (pred(s)) return s;
    if (s.kind === 'if') {
      const h = walkAll(s.then, pred) ?? walkAll(s.else, pred);
      if (h) return h;
    }
    if (s.kind === 'match')
      for (const arm of s.cases) {
        const h = walkAll(arm.body, pred);
        if (h) return h;
      }
  }
  return undefined;
};
const wait = (u) => walkAll(task(u).body, (s) => s.kind === 'await');
const sample = (u) =>
  walkAll(
    task(u).body,
    (s) =>
      s.kind === 'set' &&
      s.target === u.fields.find((f) => f.binding.name === 'deadline')?.binding.id
  );
const cases = {
  Single: [
    (u) => {
      nc(u).mode = 'rows';
      return nc(u).source;
    },
    (u) => {
      nc(u).inputs[0].fn = 'foreign';
      return nc(u).inputs[0].source;
    },
    (u) => {
      const c = nc(u),
        x = c.inputs.find((i) => i.name === 'value');
      x.fn = c.inputs.find((i) => i.name === 'placeholder').fn;
      return x.source;
    },
    (u) => {
      const input = nc(u).inputs[0];
      nc(u).inputs.push(input);
      return input.source;
    },
    (u) => {
      nc(u).callback = nc(u).inputs[0].fn;
      return nc(u).source;
    },
    (u) => {
      const record = data(u, callback(u).params[0].type),
        opt = data(u, record.fields.find((f) => f.name === 'selection').type);
      opt.cases.find((c) => c.tag === 'none').tag = 'omitted';
      return nc(u).source;
    },
    (u) => {
      u.view = {
        kind: 'fragment',
        children: [{ kind: 'slot', source: u.view.source }],
        source: u.view.source,
      };
      return u.view.source;
    },
    (u) => {
      u.capabilities = u.capabilities.filter((c) => !NATIVE_KINDS.has(c.kind));
      // Without its native mechanism, the dynamic value has no controlled publisher.
      return u.props.find((prop) => prop.name === 'value').source;
    },
    (u) => {
      u.rootSurface.resolution = { kind: 'declared', tag: 'div' };
      return u.view.source;
    },
  ],
  Picture: [
    (u) => {
      nc(u).inputs = nc(u).inputs.filter((i) => i.name !== 'src');
      return nc(u).source;
    },
    (u) => {
      const fit = nc(u).inputs.find((i) => i.name === 'fit');
      fit.fn = nc(u).inputs.find((i) => i.name === 'decorative').fn;
      return fit.source;
    },
    (u) => {
      callback(u).params[0].type = 'bool';
      return nc(u).source;
    },
  ],
  Picker: [
    (u) => {
      nc(u).meta.reset = '';
      return nc(u).source;
    },
    (u) => {
      u.actions.push({ name: nc(u).meta.reset, fn: nc(u).callback });
      return nc(u).source;
    },
    (u) => {
      const field = data(u, callback(u).params[0].type).fields.find((f) => f.name === 'names');
      field.type = 'tokens';
      return nc(u).source;
    },
    (u) => {
      nc(u).callback = 'unknown';
      return nc(u).source;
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
      delete u.tasks[0].policy;
      return u.tasks[0].source;
    },
    (u) => {
      const end = wait(u);
      end.args = [{ kind: 'lit', value: { kind: 'bool', value: true } }];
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
      end.binding.type = 'text';
      return end.source;
    },
    (u) => {
      const start = u.behaviors
        .flatMap((f) => f.body)
        .find((i) => i.kind === 'call' && i.effect === 'start');
      start.args = [{ kind: 'lit', value: { kind: 'text', value: 'later' } }];
      return start.source;
    },
    (u) => {
      const stop = u.behaviors
        .flatMap((f) => f.body)
        .find((i) => i.kind === 'call' && i.effect === 'cancel');
      stop.fn = 'foreign';
      return stop.source;
    },
    (u) => {
      const s = sample(u);
      s.value = { kind: 'lit', value: { kind: 'bool', value: true } };
      return s.source;
    },
    (u) => {
      const p = u.behaviors.find((f) => f.phase === 'pure');
      const at = p.binding.source;
      p.body = [
        {
          kind: 'return',
          value: { kind: 'capOp', cap: 'clock', op: 'now', args: [], source: at },
          source: at,
        },
      ];
      return at;
    },
  ],
};

test('作者声明按绑定解析，原生控件要求自己的渲染根', () => {
  const nonempty = source.replace(
    'return (renderer) => null;',
    "return (renderer) => renderer.el('div');"
  );
  assert.notEqual(nonempty, source, 'the reviewed native editor fixture has empty children');
  const result = edited(nonempty, 'Single');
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

test('authored controls select the declared DOM element and reject missing native mechanisms', () => {
  for (const [name, tag] of [
    ['Single', 'input'],
    ['Multi', 'textarea'],
    ['Picture', 'img'],
    ['Picker', 'input'],
  ]) {
    const ir = authored(name);
    for (const target of ['react', 'vue2', 'vue3', 'web-components']) {
      const unit = analyzeComponent(ir, target);
      const control = nc(unit.ir);
      assert.equal(capabilityTag(control), tag, `${target}/${name}`);
      assert.equal(unit.bodies.get(ir.id).realizations.get(control.kind).role, 'translated');
    }
    if (name === 'Picker') {
      for (const target of ['gpui', 'flutter'])
        assert.throws(
          () => analyzeComponent(ir, target),
          (error) => {
            assert.equal(error.category, 'backend-missing');
            assert.deepEqual(error.source, nc(ir).source);
            assert.match(error.message, /file-picker.*file selection/);
            return true;
          }
        );
    }
  }
});

test('one native control owns the empty root even without inputs or callbacks', () => {
  const ir = authored('Picker');
  ir.capabilities = [{ kind: 'file-picker', inputs: [], source: ir.source }];
  const root = ir.view;
  const { ir: checked } = analyzeComponent(ir, 'react');
  assert.equal(capabilityTag(nc(checked)), 'input');
  for (const children of [[], [root]]) {
    const view = { kind: 'element', tag: 'div', children, source: root.source };
    assert.throws(
      () => analyzeComponent({ ...ir, view }, 'gpui'),
      (error) => {
        assert.equal(error.category, 'invalid-ir');
        assert.deepEqual(error.source, root.source);
        assert.match(error.message, /null TemplateChildren/);
        return true;
      }
    );
  }
  ir.capabilities.push({ kind: 'text-control', inputs: [], source: ir.source });
  assert.throws(
    () => validateComponent(ir),
    (error) => {
      assert.equal(error.category, 'invalid-ir');
      assert.match(error.message, /exactly one native control/);
      return true;
    }
  );
  const duplicate = edited(
    source.replace(
      'def.native.textControl({',
      'def.native.filePicker({}); def.native.textControl({'
    ),
    'Single'
  );
  assert.equal(duplicate.status, 'unavailable');
  assert.ok(
    duplicate.diagnostics.some(
      (d) =>
        d.code === 'PUI_NATIVE_ROOT' &&
        d.category === 'source-invalid' &&
        /exactly one native control/.test(d.message)
    ),
    JSON.stringify(duplicate.diagnostics)
  );
});

test('文件选择器的 reset 不能覆盖自定义元素的生命周期或输入属性', () => {
  for (const name of ['connectedCallback', 'accept']) {
    const result = edited(source.replace("'resetSelection'", JSON.stringify(name)), 'Picker');
    assert.equal(result.status, 'produced');
    assert.throws(
      () => emitWebComponents(result.component),
      (error) => {
        assert.equal(error.code, 'host-name');
        assert.deepEqual(error.source, nc(result.component).source);
        return true;
      }
    );
  }
});

test('TypeScript 校验错误声明并验证 GPUI 原生控制诊断与任务/时钟降低', async (t) => {
  for (const [name, mutations] of Object.entries(cases))
    await t.test(name, () => {
      const unit = JSON.parse(JSON.stringify(authored(name)));
      validateComponent(unit);
      if (name === 'Countdown') {
        const observer = unit.observers[0];
        assert.ok(observer);
        const rust = emitGpui(unit);
        assert.match(rust, /observer_value_/);
        assert.match(rust, /OwnedTaskGroup/);
        assert.match(rust, /UNIX_EPOCH/);
      } else if (nc(unit).kind === 'text-control') {
        assert.match(emitGpui(unit), /ProtoTextControl::new/);
      } else {
        assert.throws(
          () => emitGpui(unit),
          (e) => {
            assert.equal(e.code, 'host-lowering', e.message);
            assert.ok(e.bindings.includes(unit.id));
            return true;
          }
        );
      }
      for (const [i, mutate] of mutations.entries()) {
        const copy = structuredClone(unit),
          expected = mutate(copy),
          label = `${name} #${i + 1}`;
        assert.throws(
          () => validateComponent(copy),
          (e) => {
            assert.deepEqual(e.source, expected, `${label} ${e.message}`);
            return true;
          },
          label
        );
      }
    });
  const clock = edited(
    "import { definePrototype } from '@proto.ui/core/authoring'; export const Clock=definePrototype({rootSurface: {resolution:{kind:'host'},layout:{kind:'neutral'}}, name: 'clock',setup(def){const value=def.state.define<number>('sample',{initialize:()=>0}); def.expose.action('sample',def.action('sample',run=>run.set(value,run.now())));return view=>view.el('span');}});",
    'Clock'
  );
  assert.equal(clock.status, 'produced');
  assert.match(emitGpui(clock.component), /UNIX_EPOCH/);
});
