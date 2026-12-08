// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createHostSurfaceProjection } from '@proto.ui/adapter-base';
import { bindElementSurfaceProjection, setElementProps } from '../src';
import { createWebComponentFocusEntryObserver } from '../src/runtime/focus-entry-observer';
import { watchEntryStyleInvalidation } from '../src/runtime/focus-entry-window-watches';

afterEach(() => {
  document.body.replaceChildren();
  vi.restoreAllMocks();
});

describe('adapter-web-component CSSGroupingRule, surfaceStyle CSSOM normalization, and Shadow focus entry', () => {
  it('patches CSSGroupingRule.prototype.insertRule/deleteRule and invalidates subscribers', async () => {
    class FakeGroupingRule {
      rules: string[] = [];
      insertRule(rule: string, index = 0) {
        this.rules.splice(index, 0, rule);
        return index;
      }
      deleteRule(index: number) {
        this.rules.splice(index, 1);
      }
    }

    const origInsert = FakeGroupingRule.prototype.insertRule;
    const origDelete = FakeGroupingRule.prototype.deleteRule;
    const fakeView = {
      CSSStyleSheet: window.CSSStyleSheet,
      StyleSheet: window.StyleSheet,
      CSSStyleDeclaration: window.CSSStyleDeclaration,
      Document: window.Document,
      ShadowRoot: window.ShadowRoot,
      CSSGroupingRule: FakeGroupingRule,
      MutationObserver: window.MutationObserver,
      addEventListener: () => {},
      removeEventListener: () => {},
      document,
    } as unknown as Window & typeof globalThis;

    const notifications: boolean[] = [];
    const watch = watchEntryStyleInvalidation(fakeView, (inlineOnly) =>
      notifications.push(inlineOnly)
    );
    expect(watch).not.toBeNull();
    expect(FakeGroupingRule.prototype.insertRule).not.toBe(origInsert);
    expect(FakeGroupingRule.prototype.deleteRule).not.toBe(origDelete);

    const rule = new FakeGroupingRule();
    rule.insertRule('#btn { visibility: hidden; }', 0);
    await Promise.resolve();
    expect(notifications).toEqual([false]);

    rule.deleteRule(0);
    await Promise.resolve();
    expect(notifications).toEqual([false, false]);

    watch!.dispose();
    expect(FakeGroupingRule.prototype.insertRule).toBe(origInsert);
    expect(FakeGroupingRule.prototype.deleteRule).toBe(origDelete);
  });

  it('clears CSSOM-normalized surfaceStyle values and uppercase !IMPORTANT on removal', () => {
    const boundary = document.createElement('x-surface-norm');
    const target = document.createElement('div');
    document.body.append(boundary, target);

    // Simulate browser CSSOM normalization (#ff0000 -> rgb(255, 0, 0), 4px 4px -> 4px).
    const origSet = target.style.setProperty.bind(target.style);
    vi.spyOn(target.style, 'setProperty').mockImplementation((prop, val, priority) => {
      const normalized =
        val === '#ff0000'
          ? 'rgb(255, 0, 0)'
          : val === '#123456'
            ? 'rgb(18, 52, 86)'
            : val === '4px 4px'
              ? '4px'
              : val;
      origSet(prop, normalized, priority);
    });

    const projection = createHostSurfaceProjection<HTMLElement>(boundary, target);
    const unbind = bindElementSurfaceProjection(boundary, projection);

    setElementProps(boundary, {
      surfaceStyle: {
        color: '#ff0000',
        padding: '4px 4px',
        backgroundColor: '#123456 !IMPORTANT',
      },
    });
    expect(target.style.getPropertyValue('color')).toBe('rgb(255, 0, 0)');
    expect(target.style.getPropertyValue('padding')).toBe('4px');
    expect(target.style.getPropertyValue('background-color')).toBe('rgb(18, 52, 86)');
    expect(target.style.getPropertyPriority('background-color')).toBe('important');

    // Clearing surfaceStyle must restore/remove normalized properties cleanly.
    setElementProps(boundary, { surfaceStyle: {} });
    expect(target.style.getPropertyValue('color')).toBe('');
    expect(target.style.getPropertyValue('padding')).toBe('');
    expect(target.style.getPropertyValue('background-color')).toBe('');
    expect(target.style.getPropertyPriority('background-color')).toBe('');

    // Re-apply then simulate an external overwrite; unbind must preserve external write.
    setElementProps(boundary, { surfaceStyle: { color: '#ff0000' } });
    origSet('color', 'rgb(0, 128, 0)', '');
    unbind();
    expect(target.style.getPropertyValue('color')).toBe('rgb(0, 128, 0)');
  });

  it('retains substituted tabindex="0" while a Shadow DOM Focus Entry host holds focus', async () => {
    const outer = document.createElement('div');
    const shadow = outer.attachShadow({ mode: 'open' });
    const entryHost = document.createElement('div');
    shadow.append(entryHost);
    document.body.append(outer);

    const observer = createWebComponentFocusEntryObserver();
    observer.setEntryFocusable(
      entryHost,
      { strategy: 'descendant-first', fallback: 'self', disabled: false },
      true
    );
    expect(entryHost.getAttribute('tabindex')).toBe('0');

    // Focus the entry host inside the open ShadowRoot: shadow.activeElement === entryHost,
    // while document.activeElement === outer.
    entryHost.focus();
    expect(shadow.activeElement).toBe(entryHost);
    expect(document.activeElement).toBe(outer);

    // Appending a focusable descendant while entryHost holds substituted focus must NOT strip tabindex="0".
    const childBtn = document.createElement('button');
    childBtn.textContent = 'Child';
    entryHost.append(childBtn);
    await Promise.resolve();
    await new Promise((resolve) => setTimeout(resolve, 10));
    expect(entryHost.getAttribute('tabindex')).toBe('0');

    // Once focus leaves entryHost, descendant-first removes the substituted tabindex="0".
    childBtn.focus();
    entryHost.dispatchEvent(new FocusEvent('focusout', { bubbles: true, relatedTarget: childBtn }));
    await Promise.resolve();
    await new Promise((resolve) => setTimeout(resolve, 10));
    expect(entryHost.hasAttribute('tabindex')).toBe(false);

    observer.stop();
  });
});
