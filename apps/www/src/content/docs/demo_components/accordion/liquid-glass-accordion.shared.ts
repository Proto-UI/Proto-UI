import type { DemoNode, DemoSpec } from '@/components/PrototypePreviewer/demo-types';
import { groupedPage } from '../liquid-glass/grouped-page.shared';

type Section = { value: string; label: string; text: string; disabled?: boolean };

/** One card of disclosure rows. */
export function accordionCard(sections: Section[], props: Record<string, unknown> = {}): DemoNode {
  return {
    kind: 'proto',
    prototypeId: 'liquid-glass-accordion-root',
    props,
    children: sections.map(({ value, label, text, disabled = false }) => ({
      kind: 'proto',
      prototypeId: 'liquid-glass-accordion-item',
      props: { value, disabled },
      children: [
        {
          kind: 'proto',
          prototypeId: 'liquid-glass-accordion-heading',
          props: { level: 3 },
          children: [
            { kind: 'proto', prototypeId: 'liquid-glass-accordion-trigger', children: [label] },
          ],
        },
        { kind: 'proto', prototypeId: 'liquid-glass-accordion-content', children: [text] },
      ],
    })),
  };
}

export function accordionPage(...cards: DemoNode[]): DemoSpec {
  return { type: 'demo', root: groupedPage(cards) };
}
