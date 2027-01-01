/** What a Flutter view tells its actions: its size, a double press and a focus that leaves it. */
import assert from 'node:assert/strict';
import path from 'node:path';
import test from 'node:test';
import { compile, official, project } from './fixtures/flutter-parts.mjs';

const probe = path.join(import.meta.dirname, '__flutter_facts_probe.proto.ts');
const source = `
  import { definePrototype, type GeometrySample } from '@proto.ui/core/authoring';
  export default definePrototype({ name: 'probe', setup(def) {
    const props = def.props.define({
      view: { type: 'number', default: 0 },
      wanted: { type: 'number', default: 0 },
    });
    const log = def.state.define<string>('log', { initialize: () => '' });
    def.view.geometry({
      revision: props.view,
      request: props.wanted,
      onSample: def.action<[GeometrySample], void>('measured', (run, sample) => {
        run.set(log, run.get(log) + (sample.requested === 1 ? '1:' : '0:') +
          (sample.width === 40 ? '40 ' : sample.width === 60 ? '60 ' : '? '));
      }),
    });
    def.view.boundary({
      onFocusOutside: def.action('left', (run) => { run.set(log, run.get(log) + 'left '); }),
    });
    def.expose.state('log', log);
    return (r) => r.el('div', {}, [r.slot()]);
  } });`;

test('Flutter tells a size, a double press and a focus that leaves', async (t) => {
  const dart = compile(
    [
      ['Probe', probe],
      ['PickRow', official('base/selectable-row/root')],
    ],
    { sources: { [probe]: source } }
  );
  const run = project(
    t,
    'facts',
    dart,
    `
void main() {
  testWidgets('a request waits for its view, and a new size is told again', (tester) async {
    Widget page(double view, double wanted, double width) => Directionality(
      textDirection: TextDirection.ltr,
      child: Align(
        child: Probe(view: view, wanted: wanted, child: SizedBox(width: width, height: 10)),
      ),
    );
    String log() => tester.state<ProbeState>(find.byType(Probe)).handle.log;
    await tester.pumpWidget(page(0, 0, 40));
    expect(log(), '0:40 ');
    await tester.pumpWidget(page(0, 0, 40));
    expect(log(), '0:40 ');
    await tester.pumpWidget(page(0, 0, 60));
    expect(log(), '0:40 0:60 ');
    await tester.pumpWidget(page(0, 1, 60));
    expect(log(), '0:40 0:60 ');
    await tester.pumpWidget(page(1, 1, 60));
    expect(log(), '0:40 0:60 1:60 ');
  });

  testWidgets('only a control outside is told', (tester) async {
    final inside = [FocusNode(), FocusNode()], outside = FocusNode();
    addTearDown(() {
      for (final node in [...inside, outside]) {
        node.dispose();
      }
    });
    await tester.pumpWidget(
      Directionality(
        textDirection: TextDirection.ltr,
        child: Column(
          children: [
            Probe(
              child: Column(
                children: [
                  for (final node in inside)
                    Focus(focusNode: node, child: const SizedBox(width: 40, height: 10)),
                ],
              ),
            ),
            Focus(focusNode: outside, child: const SizedBox()),
          ],
        ),
      ),
    );
    String log() => tester.state<ProbeState>(find.byType(Probe)).handle.log;
    for (final node in inside) {
      node.requestFocus();
      await tester.pump();
    }
    expect(log(), isNot(contains('left')));
    outside.requestFocus();
    await tester.pump();
    expect(log(), endsWith('left '));
  });

  testWidgets('a double press follows two presses and holds neither back', (tester) async {
    final told = <String>[];
    await tester.pumpWidget(
      Directionality(
        textDirection: TextDirection.ltr,
        child: Align(
          child: Semantics(
            role: SemanticsRole.table,
            explicitChildNodes: true,
            child: PickRow(
            itemKey: 'a',
            activatable: true,
            onSelectionChange: (event) => told.add('press'),
            onActivate: (event) => told.add('open'),
            child: const SizedBox(width: 40, height: 40),
          ),
          ),
        ),
      ),
    );
    await tester.tap(find.byType(PickRow));
    expect(told, ['press']);
    await tester.pump(const Duration(milliseconds: 80));
    await tester.tap(find.byType(PickRow));
    await tester.pump();
    expect(told, ['press', 'press', 'open']);
    await tester.pump(const Duration(milliseconds: 80));
    await tester.tap(find.byType(PickRow));
    await tester.pump(const Duration(seconds: 1));
    await tester.tap(find.byType(PickRow));
    await tester.pump();
    expect(told, ['press', 'press', 'open', 'press', 'press']);
  });
}
`
  );
  if (!run) return;
  for (const [from, to, file, name] of [
    [
      'if (request <= revision) request',
      'request',
      'proto_support.dart',
      'a request waits for its view, and a new size is told again',
    ],
    [
      '_holds([context, ...?widget.regions?.call()], at)',
      'false',
      'proto_overlay.dart',
      'only a control outside is told',
    ],
    [
      'Timer(kDoubleTapTimeout, _forget)',
      'null',
      'proto_support.dart',
      'a double press follows two presses and holds neither back',
    ],
  ])
    assert.deepEqual(run.mutant(from, to, file), [name]);
});
