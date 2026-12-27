import { definePrototype, type TemplateChildren } from '../src/authoring';
const children: TemplateChildren = ['text', 7, null, [[], ['nested', 0]]];
definePrototype({
  name: 'typed-explicit-children',
  rootSurface: { resolution: { kind: 'host' }, layout: { kind: 'neutral' } },
  setup: () => (renderer) => [renderer.slot(), children],
});
// @ts-expect-error Boolean is not a child; an absent branch must return null or [].
const booleanChild: TemplateChildren = [true];
// @ts-expect-error Undefined is not a child, including inside a nested list.
const undefinedChild: TemplateChildren = [[undefined]];
void booleanChild;
void undefinedChild;
