/** Native target carrier planning for explicit Root Surface contracts. */
import { capabilityTag, isNativeControl } from './capabilities.ts';
import type { ComponentBody, HtmlView, ProtoTarget, ResolvedRootSurfaceIR } from './ir.ts';
import { reject } from './targets/validate.ts';

export function nativeRootView(
  body: ComponentBody,
  root: ResolvedRootSurfaceIR | undefined,
  target: ProtoTarget
): HtmlView | undefined {
  if (!root || (target !== 'gpui' && target !== 'flutter')) return undefined;
  const fail = (why: string): never =>
    reject(
      'host-lowering',
      body.rootSurface!.source,
      `${target}: Root Surface ${why}; no faithful native carrier mapping is implemented.`,
      [body.id]
    );
  const tag = root.resolution.kind === 'declared' ? root.resolution.tag : undefined;
  // Parent-dependent table, list and select mappings are not implemented by these
  // standalone native backends. Do not substitute a generic box or role alone.
  if (
    body.rootSurface?.contentModel ||
    (tag &&
      [
        'table',
        'tbody',
        'thead',
        'tfoot',
        'tr',
        'td',
        'th',
        'ul',
        'ol',
        'li',
        'select',
        'option',
      ].includes(tag))
  )
    fail(`content model ${JSON.stringify(body.rootSurface?.contentModel ?? tag)}`);
  if (!['boxless', 'carrier-neutral', 'box', 'row'].includes(root.layout))
    fail(`layout ${JSON.stringify(root.layout)}`);
  if (tag && !['div', 'section', 'span', 'i', 'button', 'input', 'textarea', 'img'].includes(tag))
    fail(`declared tag ${JSON.stringify(tag)}`);
  if (body.view.kind === 'fragment' && ['boxless', 'carrier-neutral'].includes(root.layout)) {
    const count = (nodes: readonly import('./ir.ts').ViewNode[]): number =>
      nodes.reduce(
        (sum, node) =>
          sum +
          (node.kind === 'view-choice'
            ? Math.max(count(node.whenTrue), count(node.whenFalse))
            : node.kind === 'empty'
              ? 0
              : 1),
        0
      );
    if (count(body.view.children) > 1) fail('multiple boxless children');
    if (
      target === 'gpui' &&
      body.view.children.some((node) => node.kind === 'view-choice' || node.kind === 'child')
    )
      fail('boxless conditional or composed children');
  }
  const control = body.capabilities.find(isNativeControl);
  const controlTag = control && capabilityTag(control);
  if (control && tag !== controlTag) fail(`native control tag ${JSON.stringify(tag)}`);
  if (tag && ['input', 'textarea', 'img'].includes(tag) && !control)
    fail(`declared ${tag} without a native-control capability`);
  const carrierTag = control ? 'native-control' : tag === 'button' ? 'button' : 'div';
  return {
    kind: 'element',
    tag: carrierTag,
    children:
      control || body.view.kind === 'empty'
        ? []
        : body.view.kind === 'fragment'
          ? body.view.children
          : [body.view],
    source: body.rootSurface!.source,
  };
}
