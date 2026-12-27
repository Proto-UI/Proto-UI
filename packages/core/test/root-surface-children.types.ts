import { definePrototype, tw, type Renderer, type TemplateChildren } from '../src/authoring';
import type {
  AUTHORING_HOST_ONLY_INTERFACE_MEMBERS,
  AUTHORING_INTERFACE_MEMBERS,
} from '../src/authoring-contract';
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

// The staged host-only member is retained in public types, not portable metadata.
type PortableRendererMembers = (typeof AUTHORING_INTERFACE_MEMBERS)['Renderer'][number];
type HostRendererMembers = (typeof AUTHORING_HOST_ONLY_INTERFACE_MEMBERS)['Renderer'][number];
const rendererMembersAreExact: Exclude<
  keyof Renderer,
  PortableRendererMembers | HostRendererMembers
> extends never
  ? Exclude<PortableRendererMembers | HostRendererMembers, keyof Renderer> extends never
    ? true
    : false
  : false = true;
const hostOnlyNativeControl: HostRendererMembers = 'nativeControl';
// @ts-expect-error Legacy nativeControl is not a portable compiler member.
const portableNativeControl: PortableRendererMembers = 'nativeControl';
void rendererMembersAreExact;
void hostOnlyNativeControl;
void portableNativeControl;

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
