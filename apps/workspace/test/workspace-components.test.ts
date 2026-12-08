import { act, createElement, type ReactElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { validateSpecEntity } from '@proto.ui/spec-schema';

import { App } from '../src/App';
import { EntityInspector } from '../src/components/EntityInspector';
import { RelationList } from '../src/components/RelationList';
import { UI_TEXT } from '../src/i18n';
import type { SpecWorkspaceDataset } from '../src/types';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let root: Root | null = null;
let container: HTMLDivElement | null = null;

function mountElement(element: ReactElement): HTMLDivElement {
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
  act(() => {
    root?.render(element);
  });
  return container;
}

afterEach(() => {
  if (root) {
    act(() => {
      root?.unmount();
    });
    root = null;
  }
  container?.remove();
  container = null;
  window.history.replaceState(null, '', '/');
  vi.restoreAllMocks();
});

describe('workspace relation filtering and routing', () => {
  it('filters entity and criterion relations by snapshot version and disables missing targets', () => {
    const entity = validateSpecEntity({
      id: 'P-INSPECT',
      type: 'prototype',
      title: 'Inspectable prototype',
      status: 'draft',
      since: '0.1.0',
      dependsOn: {
        contracts: [
          { id: 'C-ACTIVE-0001', since: '0.2.0', until: '0.3.0' },
          { id: 'C-MISSING-0001', since: '0.2.0' },
          { id: 'C-EXPIRED-0001', since: '0.1.0', until: '0.2.0' },
          { id: 'C-FUTURE-0001', since: '0.3.0' },
        ],
      },
      criteria: [
        {
          id: 'P-INSPECT-C1',
          text: 'Criterion relation bounds.',
          dependsOn: {
            contracts: [
              { id: 'C-ACTIVE-0001', since: '0.2.0' },
              { id: 'C-FUTURE-0001', since: '0.3.0' },
            ],
          },
          references: {
            contracts: [
              { id: 'C-MISSING-0001', since: '0.2.0' },
              { id: 'C-EXPIRED-0001', until: '0.2.0' },
            ],
          },
        },
      ],
    });

    const onSelectEntity = vi.fn();
    const host = mountElement(
      createElement(EntityInspector, {
        entity,
        entityIdSet: new Set(['P-INSPECT', 'C-ACTIVE-0001']),
        version: '0.2.0',
        locale: 'en',
        t: UI_TEXT.en,
        onSelectEntity,
      })
    );

    const text = host.textContent ?? '';
    expect(text).toContain('C-ACTIVE-0001');
    expect(text).toContain('C-MISSING-0001');
    expect(text).not.toContain('C-EXPIRED-0001');
    expect(text).not.toContain('C-FUTURE-0001');

    const buttons = Array.from(host.querySelectorAll<HTMLButtonElement>('button.relation-button'));
    expect(buttons.map((button) => button.dataset.relationTarget)).toEqual([
      'C-ACTIVE-0001',
      'C-ACTIVE-0001',
    ]);

    const spans = Array.from(host.querySelectorAll<HTMLSpanElement>('span.relation-chip'));
    expect(spans.map((span) => span.querySelector('strong')?.textContent)).toEqual([
      'C-MISSING-0001',
      'C-MISSING-0001',
    ]);

    act(() => {
      buttons[0].click();
    });
    expect(onSelectEntity).toHaveBeenCalledWith('C-ACTIVE-0001');
  });

  it('uses distinct keys for repeated relation target IDs', () => {
    const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});

    mountElement(
      createElement(RelationList, {
        title: 'Depends On',
        relations: {
          contracts: [
            { id: 'C-SAME-0001', since: '0.1.0', until: '0.2.0', note: 'first' },
            { id: 'C-SAME-0001', since: '0.2.0', note: 'second' },
          ],
        },
        entityIdSet: new Set(['C-SAME-0001']),
        t: UI_TEXT.en,
        onSelectEntity: () => {},
      })
    );

    expect(errorSpy).not.toHaveBeenCalled();
  });

  it('resets selected entity to the default entity when navigating back to the root hash', async () => {
    const first = validateSpecEntity({
      id: 'C-FIRST-0001',
      type: 'contract',
      title: 'First contract',
      status: 'active',
      since: '0.2.0',
      activeSince: '0.2.0',
    });
    const second = validateSpecEntity({
      id: 'P-SECOND',
      type: 'prototype',
      title: 'Second prototype',
      status: 'draft',
      since: '0.2.0',
    });

    const dataset: SpecWorkspaceDataset = {
      generatedAt: '2026-07-18T00:00:00.000Z',
      versions: ['0.2.0'],
      latestVersion: '0.2.0',
      releases: [],
      entities: [first, second],
      issues: [],
      catalogValid: true,
      lifecyclePlans: { '0.2.0': null },
    };

    vi.stubGlobal(
      'fetch',
      vi.fn(async () => ({
        ok: true,
        status: 200,
        json: async () => dataset,
      }))
    );

    const host = mountElement(createElement(App));
    await act(async () => {
      await Promise.resolve();
      await Promise.resolve();
    });

    expect(host.querySelector('.entity-panel h2')?.textContent).toBe('First contract');

    act(() => {
      window.history.pushState(null, '', '#/entities/P-SECOND');
      window.dispatchEvent(new PopStateEvent('popstate'));
    });
    expect(host.querySelector('.entity-panel h2')?.textContent).toBe('Second prototype');

    act(() => {
      window.history.replaceState(null, '', '/');
      window.dispatchEvent(new PopStateEvent('popstate'));
    });
    expect(host.querySelector('.entity-panel h2')?.textContent).toBe('First contract');
  });
});
