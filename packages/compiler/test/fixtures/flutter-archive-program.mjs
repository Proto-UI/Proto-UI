import assert from 'node:assert/strict';

// These tests replay pre-Root-Surface archive inputs without rewriting golden artifacts.
// All ordinary bodies get an explicit box; their old template is retained as children.
// The archived native editor/image subjects have these explicitly declared control owners.
const nativeTags = new Map([
  ['Picker', 'input'],
  ['StateEditor', 'input'],
  ['GlassInput', 'input'],
  ['GlassTextarea', 'textarea'],
  ['Single', 'input'],
  ['Multi', 'textarea'],
  ['Picture', 'img'],
]);

export function flutterArchiveProgram(text) {
  const ir = JSON.parse(text);
  for (const body of [ir, ...ir.components]) {
    assert.equal(
      body.rootSurface,
      undefined,
      'Archive migration must not replace an authored surface'
    );
    const tag = nativeTags.get(body.id);
    assert.equal(
      Boolean(tag),
      body.capabilities.some(
        (cap) =>
          cap.kind === 'text-control' || cap.kind === 'image-view' || cap.kind === 'file-picker'
      ),
      `Declare the archived native control owner for ${body.id}`
    );
    if (tag) {
      assert.equal(body.view.kind, 'element');
      assert.equal(body.view.tag, 'native-control');
      assert.deepEqual(body.view.children, []);
      // nativeControl() was an owner placeholder, never authored TemplateChildren.
      body.view = { kind: 'empty', source: body.view.source };
    }
    body.rootSurface = {
      resolution: tag ? { kind: 'declared', tag } : { kind: 'materialized' },
      layout: {
        kind: 'explicit',
        targets: {
          react: 'block',
          vue3: 'block',
          vue2: 'block',
          'web-components': 'block',
          gpui: 'box',
          flutter: 'box',
        },
      },
      source: body.source,
    };
  }
  return ir;
}
