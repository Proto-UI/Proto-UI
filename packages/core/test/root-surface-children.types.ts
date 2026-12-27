import { definePrototype, tw, type Renderer, type TemplateChildren } from '../src/authoring';
import type { AUTHORING_INTERFACE_MEMBERS } from '../src/authoring-contract';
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

// Public Renderer now exactly matches the portable member contract.
type PortableRendererMembers = (typeof AUTHORING_INTERFACE_MEMBERS)['Renderer'][number];
const rendererMembersAreExact: Exclude<keyof Renderer, PortableRendererMembers> extends never
  ? Exclude<PortableRendererMembers, keyof Renderer> extends never
    ? true
    : false
  : false = true;
void rendererMembersAreExact;

// Legacy renderer.nativeControl is not part of either public authoring surface.
// @ts-expect-error The retired nativeControl sentinel is absent from authoring Renderer.
const retiredNativeControl: keyof Renderer = 'nativeControl';
void retiredNativeControl;

// Dynamic Root styles use ordinary derived reads, not an inferred Template root.
definePrototype({
  name: 'typed-dynamic-root-style',
  rootSurface: {
    resolution: { kind: 'host' },
    layout: { kind: 'explicit', targets: { 'web-components': 'block' } },
  },
  setup(def) {
    const style = def.derive('style', () => tw('p-2'));
    const readonlyStyle = def.derive('readonlyStyle', (read) => read.get(style));
    def.rule({ when: () => true, style: readonlyStyle });
    const text = def.derive('text', () => 'p-2');
    // @ts-expect-error A text read is not a StyleTokens read.
    def.rule({ when: () => true, style: text });
    // @ts-expect-error Dynamic style computations must be declared as reads.
    def.rule({ when: () => true, style: () => tw('p-2') });
    return () => null;
  },
});

// Standalone authoring cannot infer a carrier from a null or element template.
// @ts-expect-error An explicit Root Surface is required even for empty children.
definePrototype({ name: 'missing-root', setup: () => () => null });
