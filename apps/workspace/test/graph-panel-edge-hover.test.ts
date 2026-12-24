import * as React from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { validateSpecEntity } from '@proto.ui/spec-schema';
import type { SpecGraph } from '@proto.ui/spec-graph';

import { UI_TEXT } from '../src/i18n';
import { getClippedEdge } from '../src/lib/graph-layout';
import { GraphPanel } from '../src/components/GraphPanel';

(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;

afterEach(() => {
  document.body.replaceChildren();
});

describe('workspace graph edge and hover behavior', () => {
  it('never inverts clipped edge direction when adjacent nodes are closer than fromRadius + toRadius + 8', () => {
    const vertical = getClippedEdge({ x: 140, y: 110 }, { x: 140, y: 150 }, 22, 22);
    expect(vertical.y1).toBeGreaterThan(110);
    expect(vertical.y2).toBeLessThan(150);
    expect(vertical.y2).toBeGreaterThan(vertical.y1);

    const horizontal = getClippedEdge({ x: 200, y: 84 }, { x: 230, y: 84 }, 22, 22);
    expect(horizontal.x1).toBeGreaterThan(200);
    expect(horizontal.x2).toBeLessThan(230);
    expect(horizontal.x2).toBeGreaterThan(horizontal.x1);
  });

  it('clears GraphHoverCard when clicking a hovered neighbor node', async () => {
    const entities = [
      validateSpecEntity({
        id: 'C-ALPHA-0001',
        type: 'contract',
        title: 'Alpha',
        status: 'active',
        since: '0.1.0',
      }),
      validateSpecEntity({
        id: 'C-BETA-0001',
        type: 'contract',
        title: 'Beta',
        status: 'active',
        since: '0.1.0',
      }),
    ];
    const graph: SpecGraph = {
      nodes: [
        { id: 'C-ALPHA-0001', type: 'contract', title: 'Alpha', status: 'active' },
        { id: 'C-BETA-0001', type: 'contract', title: 'Beta', status: 'active' },
      ],
      edges: [
        {
          id: 'C-ALPHA-0001:dependsOn:contracts:C-BETA-0001',
          from: 'C-ALPHA-0001',
          to: 'C-BETA-0001',
          kind: 'dependsOn',
          relation: 'contracts',
          anchors: [],
        },
      ],
    };

    const host = document.createElement('div');
    document.body.append(host);
    const root = createRoot(host);
    const onSelect = vi.fn();

    try {
      await React.act(async () => {
        root.render(
          React.createElement(GraphPanel, {
            entities,
            graph,
            locale: 'en',
            selectedId: 'C-ALPHA-0001',
            t: UI_TEXT.en,
            onSelectEntity: onSelect,
          })
        );
      });

      const nodes = host.querySelectorAll<SVGGElement>('.graph-node');
      expect(nodes).toHaveLength(2);
      const betaNode = nodes[1]!;

      await React.act(async () => {
        betaNode.dispatchEvent(new MouseEvent('mouseover', { bubbles: true }));
      });
      expect(host.querySelector('.graph-hover-card')?.textContent).toContain('C-BETA-0001');

      await React.act(async () => {
        betaNode.dispatchEvent(new MouseEvent('click', { bubbles: true }));
      });
      expect(onSelect).toHaveBeenCalledWith('C-BETA-0001');
      expect(host.querySelector('.graph-hover-card')).toBeNull();
    } finally {
      await React.act(async () => {
        root.unmount();
      });
    }
  });
});
