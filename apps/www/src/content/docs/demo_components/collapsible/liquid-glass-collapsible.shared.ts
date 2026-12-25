import type { DemoChild, DemoNode } from '@/components/PrototypePreviewer/demo-types';

type Options = { ref?: string; props?: Record<string, unknown>; keepMounted?: boolean };

/** One card with one disclosure row. */
export function disclosure(
  label: string,
  body: DemoChild[],
  { ref, props = {}, keepMounted = false }: Options = {}
): DemoNode {
  return {
    kind: 'proto',
    prototypeId: 'liquid-glass-collapsible-root',
    ...(ref ? { ref } : {}),
    props,
    children: [
      { kind: 'proto', prototypeId: 'liquid-glass-collapsible-trigger', children: [label] },
      {
        kind: 'proto',
        prototypeId: 'liquid-glass-collapsible-content',
        props: { keepMounted },
        children: body,
      },
    ],
  };
}
