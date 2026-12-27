import { definePrototype, type Renderer, type TemplateChildren } from '../src/authoring';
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
