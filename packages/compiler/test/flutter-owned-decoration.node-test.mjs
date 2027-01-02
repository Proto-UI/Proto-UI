/** Native owned targets: real layout, paint, physical input and identity. */
import assert from 'node:assert/strict';
import path from 'node:path';
import test from 'node:test';
import { compile, official, project } from './fixtures/flutter-parts.mjs';

const probe = path.resolve(import.meta.dirname, '__owned_decoration_flutter.proto.ts');
const source = `
  import { definePrototype, tw } from '@proto.ui/core/authoring';
  export default definePrototype({
    name: 'flutter-owned-decoration-probe',
    setup(def) {
      const props = def.props.define({ active: { type: 'boolean', default: false } });
      const first = def.declareDecoration();
      const second = def.declareDecoration();
      def.rule({ target: first, when: () => true, style: tw('absolute left-0 right-0 top-0 bottom-0 bg-red-500') });
      def.rule({ target: first, when: read => read.get(props.active), style: tw('bg-blue-500') });
      def.rule({ target: second, when: () => true, style: tw('absolute left-0 top-0 w-4 h-4 bg-green-500') });
      return r => r.el('div', {}, [r.decoration(first), r.slot(), r.decoration(second)]);
    }
  });
`;

let files;
function ownedFiles() {
  return (files ??= compile(
    [
      ['OwnedProbe', probe],
      ['SliderRoot', official('base/slider/root')],
      ['GlassSliderTrack', official('liquid-glass/slider/track')],
    ],
    { sources: { [probe]: source } }
  ));
}

test('Flutter emits independently placed owned decoration widgets and the official Glass track', () => {
  const compiled = ownedFiles();
  assert.match(compiled['ownedprobe.dart'], /Stack\(/);
  assert.equal((compiled['ownedprobe.dart'].match(/ProtoOwnedDecoration\(/g) ?? []).length, 2);
  assert.match(compiled['glassslidertrack.dart'], /Stack\(/);
  assert.equal(
    (compiled['glassslidertrack.dart'].match(/ProtoOwnedDecoration\(/g) ?? []).length,
    1
  );
});

test('Flutter native absolute decoration retains its paint and caller, including a real Glass rail', (t) => {
  const compiled = ownedFiles();
  project(
    t,
    'owned_decoration',
    compiled,
    `
const firstKey = ValueKey('first-ink');
const secondKey = ValueKey('second-ink');
const slotKey = ValueKey('caller-slot');
const railKey = ValueKey('glass-rail');
const imageKey = ValueKey('glass-image');

Positioned place(List<String> tokens, Widget child) {
  if (tokens.contains('left-[-18.5px]')) {
    return Positioned(left: -18.5, right: -18.5, top: 0, bottom: 0, child: child);
  }
  if (tokens.contains('w-4')) {
    return Positioned(left: 0, top: 0, width: 16, height: 16, child: child);
  }
  return Positioned.fill(child: child);
}

Widget app(Widget child) => WidgetsApp(
  color: const Color(0xFF000000),
  builder: (_, __) => Align(alignment: Alignment.topLeft, child: child),
);

void main() {
  testWidgets('impervious decoration leaves update without rebinding or taking input', (tester) async {
    final slotFocus = FocusNode(), inkFocus = FocusNode();
    addTearDown(slotFocus.dispose);
    addTearDown(inkFocus.dispose);
    final semantics = tester.ensureSemantics();
    addTearDown(semantics.dispose);
    var hits = 0, decorationHits = 0;
    final slot = GestureDetector(
      key: slotKey,
      behavior: HitTestBehavior.opaque,
      onTap: () => hits++,
      child: Focus(
        focusNode: slotFocus,
        child: const Semantics(label: 'caller', child: SizedBox(width: 100, height: 40)),
      ),
    );
    Widget scene(bool active) => app(TokenTheme(
      ownedDecoration: place,
      style: (tokens, child) {
        if (tokens.contains('bg-green-500')) {
          return Semantics(
            label: 'decorative green',
            child: Focus(
              focusNode: inkFocus,
              child: GestureDetector(
                behavior: HitTestBehavior.opaque,
                onTap: () => decorationHits++,
                child: ColoredBox(key: secondKey, color: const Color(0xFF00FF00), child: child),
              ),
            ),
          );
        }
        if (tokens.contains('bg-red-500') || tokens.contains('bg-blue-500')) {
          return ColoredBox(
            key: firstKey,
            color: tokens.indexOf('bg-blue-500') > tokens.indexOf('bg-red-500')
              ? const Color(0xFF0000FF) : const Color(0xFFFF0000),
            child: child,
          );
        }
        return child;
      },
      child: OwnedProbe(active: active, child: slot),
    ));
    await tester.pumpWidget(scene(false));
    final first = tester.element(find.byKey(firstKey));
    final second = tester.element(find.byKey(secondKey));
    final caller = tester.element(find.byKey(slotKey));
    final rect = tester.getRect(find.byKey(slotKey));
    expect(tester.getRect(find.byKey(firstKey)), rect);
    expect(tester.getSize(find.byKey(secondKey)), const Size(16, 16));
    expect(tester.getSize(find.byKey(slotKey)), const Size(100, 40));
    expect(tester.widget<ColoredBox>(find.byKey(firstKey)).color, const Color(0xFFFF0000));
    expect(find.bySemanticsLabel('decorative green'), findsNothing);
    expect(find.bySemanticsLabel('caller'), findsOneWidget);
    slotFocus.requestFocus();
    await tester.pump();
    inkFocus.requestFocus();
    await tester.pump();
    expect(slotFocus.hasFocus, true);
    expect(inkFocus.hasFocus, false);
    await tester.tapAt(rect.topLeft + const Offset(8, 8));
    expect((hits, decorationHits), (1, 0));
    await tester.pumpWidget(scene(true));
    expect(tester.widget<ColoredBox>(find.byKey(firstKey)).color, const Color(0xFF0000FF));
    expect(identical(first, tester.element(find.byKey(firstKey))), true);
    expect(identical(second, tester.element(find.byKey(secondKey))), true);
    expect(identical(caller, tester.element(find.byKey(slotKey))), true);
    expect(tester.getRect(find.byKey(slotKey)), rect);
    expect(slotFocus.hasFocus, true);
    await tester.pumpWidget(scene(false));
    expect(tester.widget<ColoredBox>(find.byKey(firstKey)).color, const Color(0xFFFF0000));
    expect(identical(first, tester.element(find.byKey(firstKey))), true);
  });

  testWidgets('the actual Glass Slider rail overflows its track without resizing the caller', (tester) async {
    await tester.pumpWidget(app(RepaintBoundary(
      key: imageKey,
      child: SizedBox(width: 300, height: 60, child: Center(child: TokenTheme(
        ownedDecoration: place,
        style: (tokens, child) => tokens.contains('bg-slider-track')
          ? ColoredBox(key: railKey, color: const Color(0xFF123456), child: child) : child,
        child: const SliderRoot(child: GlassSliderTrack(
          child: SizedBox(key: slotKey, width: 200, height: 6),
        )),
      ))),
    )));
    final caller = tester.getRect(find.byKey(slotKey));
    final rail = tester.getRect(find.byKey(railKey));
    expect(caller.size, const Size(200, 6));
    expect(rail.size, const Size(237, 6));
    expect(rail.left, caller.left - 18.5);
    expect(rail.top, caller.top);
    final origin = tester.getTopLeft(find.byKey(imageKey));
    final boundary = tester.renderObject<RenderRepaintBoundary>(find.byKey(imageKey));
    final image = await tester.runAsync(() => boundary.toImage(pixelRatio: 1));
    final pixels = await tester.runAsync(() => image!.toByteData(format: ui.ImageByteFormat.rawRgba));
    final inset = rail.topLeft - origin + const Offset(3, 3);
    final index = (inset.dy.floor() * image!.width + inset.dx.floor()) * 4;
    expect([for (var i = 0; i < 4; i++) pixels!.getUint8(index + i)], [0x12, 0x34, 0x56, 0xFF]);
    image.dispose();
  });
}
`,
    {},
    [
      "import 'dart:ui' as ui;",
      "import 'package:flutter/rendering.dart';",
      "import 'package:ledger_probe/proto_support.dart';",
    ]
  );
});
