import { afterEach, describe, expect, it } from 'vitest';
import { createFocusRovingMember, createRegisteredFocusRovingProvider } from '../src/web/roving';
import type { RovingConfig, RovingMemberStatus } from '../src/web/roving';

function mountRoving(
  config: RovingConfig,
  items: Array<{ disabled?: boolean; ariaDisabled?: boolean; status?: RovingMemberStatus }>
) {
  const root = document.createElement('div');
  const controller = new AbortController();
  let currentConfig = { ...config };
  const provider = createRegisteredFocusRovingProvider();
  const statuses = items.map((item) => ({ ...(item.status ?? {}) }));
  const elements = items.map((item, index) => {
    const btn = document.createElement('button');
    btn.textContent = `Item ${index}`;
    if (item.disabled) btn.disabled = true;
    if (item.ariaDisabled) btn.setAttribute('aria-disabled', 'true');
    root.appendChild(btn);
    return btn;
  });
  document.body.appendChild(root);
  provider.attach(root, controller.signal, () => currentConfig);
  elements.forEach((el, index) => {
    createFocusRovingMember().attach(el, controller.signal, () => statuses[index]!);
  });
  return {
    root,
    elements,
    statuses,
    provider,
    setConfig(next: RovingConfig) {
      currentConfig = { ...currentConfig, ...next };
      provider.configure(currentConfig);
    },
    cleanup() {
      controller.abort();
      root.remove();
    },
  };
}

describe('module-focus/web: roving eligibility and options', () => {
  afterEach(() => {
    document.body.replaceChildren();
  });

  it('registers initial child refs with the nearest provider and ignores retired views', async () => {
    const outer = document.createElement('div');
    const group = document.createElement('div');
    const first = document.createElement('button');
    const retired = document.createElement('button');
    const last = document.createElement('button');
    group.append(first, retired, last);
    outer.append(group);
    document.body.append(outer);
    const lifetime = new AbortController();
    const removed = new AbortController();
    const inner = createRegisteredFocusRovingProvider();
    const parent = createRegisteredFocusRovingProvider();
    try {
      createFocusRovingMember().attach(first, lifetime.signal, () => ({}));
      createFocusRovingMember().attach(retired, removed.signal, () => ({ selected: true }));
      createFocusRovingMember().attach(last, lifetime.signal, () => ({ selected: true }));
      removed.abort();
      inner.attach(group, lifetime.signal, () => ({ navigation: 'arrow', entry: 'selected' }));
      parent.attach(outer, lifetime.signal, () => ({ navigation: 'arrow' }));
      await Promise.resolve();
      expect(parent.focusFirst()).toBe(false);
      expect([first.tabIndex, last.tabIndex]).toEqual([-1, 0]);
      expect(inner.focusFirst()).toBe(true);
      expect(document.activeElement).toBe(first);
      first.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true }));
      expect(document.activeElement).toBe(last);
      last.dispatchEvent(new KeyboardEvent('keydown', { key: 'Home', bubbles: true }));
      expect(document.activeElement).toBe(first);
    } finally {
      lifetime.abort();
    }
  });

  it('assigns tabIndex=0 to at most one eligible tabStop even when multiple status flags are true', () => {
    const f = mountRoving({ navigation: 'arrow', orientation: 'horizontal', entry: 'selected' }, [
      { disabled: true, status: { selected: true, active: true } },
      { status: { selected: true, active: false } },
      { status: { selected: true, active: true } },
      { status: { active: true } },
    ]);
    try {
      expect(f.elements.map((el) => el.tabIndex)).toEqual([-1, 0, -1, -1]);
      expect(f.elements.filter((el) => el.tabIndex === 0)).toHaveLength(1);
    } finally {
      f.cleanup();
    }
  });

  it('skips disabled and aria-disabled members in focusFirst, focusLast, focusSelected, and arrow navigation', () => {
    const f = mountRoving(
      { navigation: 'arrow', orientation: 'horizontal', entry: 'first', loop: true },
      [
        { disabled: true, status: { selected: true } },
        { status: {} },
        { ariaDisabled: true, status: {} },
        { status: { selected: true } },
        { disabled: true, status: {} },
      ]
    );
    try {
      expect(f.elements.map((el) => el.tabIndex)).toEqual([-1, 0, -1, -1, -1]);

      expect(f.provider.focusFirst()).toBe(true);
      expect(document.activeElement).toBe(f.elements[1]);

      const right = new KeyboardEvent('keydown', {
        key: 'ArrowRight',
        bubbles: true,
        cancelable: true,
      });
      f.elements[1]!.dispatchEvent(right);
      expect(right.defaultPrevented).toBe(true);
      expect(document.activeElement).toBe(f.elements[3]);
      expect(f.elements.map((el) => el.tabIndex)).toEqual([-1, -1, -1, 0, -1]);

      // Loop wraps around disabled tail and disabled head back to index 1
      f.elements[3]!.dispatchEvent(
        new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true, cancelable: true })
      );
      expect(document.activeElement).toBe(f.elements[1]);

      // End lands on last eligible member (index 3), not disabled index 4
      f.elements[1]!.dispatchEvent(
        new KeyboardEvent('keydown', { key: 'End', bubbles: true, cancelable: true })
      );
      expect(document.activeElement).toBe(f.elements[3]);

      // Home lands on first eligible member (index 1), not disabled index 0
      f.elements[3]!.dispatchEvent(
        new KeyboardEvent('keydown', { key: 'Home', bubbles: true, cancelable: true })
      );
      expect(document.activeElement).toBe(f.elements[1]);

      // focusSelected picks eligible selected member (index 3), skipping disabled selected (index 0)
      expect(f.provider.focusSelected()).toBe(true);
      expect(document.activeElement).toBe(f.elements[3]);
    } finally {
      f.cleanup();
    }
  });

  it('honors entry="manual" without falling through to the first eligible member', () => {
    const f = mountRoving({ navigation: 'arrow', orientation: 'horizontal', entry: 'manual' }, [
      { status: {} },
      { status: {} },
      { status: {} },
    ]);
    try {
      expect(f.elements.map((el) => el.tabIndex)).toEqual([-1, -1, -1]);
      expect(f.provider.focusSelected()).toBe(false);

      // Once a member is explicitly marked active, only that member enters natural Tab order
      f.statuses[1]!.active = true;
      f.provider.refresh();
      expect(f.elements.map((el) => el.tabIndex)).toEqual([-1, 0, -1]);

      // Focusing another member moves the single tab stop to it
      f.elements[2]!.focus();
      expect(f.elements.map((el) => el.tabIndex)).toEqual([-1, -1, 0]);
    } finally {
      f.cleanup();
    }
  });

  it('honors selectOnFocus by activating newly focused unselected eligible members', () => {
    const f = mountRoving(
      {
        navigation: 'arrow',
        orientation: 'horizontal',
        entry: 'selected',
        selectOnFocus: true,
      },
      [{ status: { selected: true } }, { disabled: true, status: {} }, { status: {} }]
    );
    const clicks: number[] = [];
    f.elements.forEach((el, index) => {
      el.addEventListener('click', () => {
        clicks.push(index);
        f.statuses.forEach((s, i) => {
          s.selected = i === index;
        });
        f.provider.refresh();
      });
    });
    try {
      expect(f.provider.focusFirst()).toBe(true);
      // Already selected -> no redundant click
      expect(clicks).toEqual([]);

      // ArrowRight skips disabled index 1, focuses index 2, and selects it
      f.elements[0]!.dispatchEvent(
        new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true, cancelable: true })
      );
      expect(document.activeElement).toBe(f.elements[2]);
      expect(clicks).toEqual([2]);
      expect(f.elements.map((el) => el.tabIndex)).toEqual([-1, -1, 0]);
    } finally {
      f.cleanup();
    }
  });
});

it('navigation participation does not remove roving or explicit focus eligibility', () => {
  const f = mountRoving({ navigation: 'arrow', orientation: 'horizontal', entry: 'active' }, [
    { status: { active: true, navParticipation: 'none' } },
    { status: { navParticipation: 'auto' } },
  ]);
  try {
    expect(f.elements.map((e) => e.tabIndex)).toEqual([-1, -1]);
    expect(f.provider.focusFirst()).toBe(true);
    expect(document.activeElement).toBe(f.elements[0]);
    f.elements[0]!.dispatchEvent(
      new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true })
    );
    expect(document.activeElement).toBe(f.elements[1]);
    f.elements[1]!.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowLeft', bubbles: true }));
    expect(document.activeElement).toBe(f.elements[0]);
    expect(f.elements[0]!.tabIndex).toBe(-1);
    f.statuses[0]!.navParticipation = 'auto';
    f.setConfig({});
    expect(f.elements[0]!.tabIndex).toBe(0);
  } finally {
    f.cleanup();
  }
});
