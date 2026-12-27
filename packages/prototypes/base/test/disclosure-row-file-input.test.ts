import { rootSurface } from './root-surface';
import { afterEach, describe, expect, it } from 'vitest';
import { AdaptToWebComponent, setElementProps } from '@proto.ui/adapter-web-component';
import {
  accordionContent,
  accordionHeading,
  accordionItem,
  accordionRoot,
  accordionTrigger,
} from '../src/accordion';
import { collapsibleContent, collapsibleRoot, collapsibleTrigger } from '../src/collapsible';
import { selectableRow } from '../src/selectable-row';
import { nativeFileInput } from '../src/native-file-input';

for (const proto of [
  accordionRoot,
  accordionItem,
  accordionHeading,
  accordionTrigger,
  accordionContent,
  collapsibleRoot,
  collapsibleTrigger,
  collapsibleContent,
  selectableRow,
  nativeFileInput,
]) {
  AdaptToWebComponent(proto as any);
}

async function flush(): Promise<void> {
  for (let i = 0; i < 6; i++) await Promise.resolve();
}

afterEach(async () => {
  document.body.replaceChildren();
  await flush();
});

describe('Accordion, collapsible, selectable row, and file input state', () => {
  it('accordionTrigger and collapsibleTrigger ignore repeated keys and modified shortcuts', async () => {
    // Accordion trigger
    const accRoot = document.createElement('base-accordion-root') as any;
    const accItem = document.createElement('base-accordion-item') as any;
    const accHeading = document.createElement('base-accordion-heading') as any;
    const accTrigger = document.createElement('base-accordion-trigger') as any;
    const accContent = document.createElement('base-accordion-content') as any;
    setElementProps(accItem, { value: 'a' });
    accHeading.append(accTrigger);
    accItem.append(accHeading, accContent);
    accRoot.append(accItem);

    // Collapsible trigger
    const colRoot = document.createElement('base-collapsible-root') as any;
    const colTrigger = document.createElement('base-collapsible-trigger') as any;
    const colContent = document.createElement('base-collapsible-content') as any;
    colRoot.append(colTrigger, colContent);

    document.body.append(accRoot, colRoot);
    await flush();

    let accChanges = 0;
    let colChanges = 0;
    accRoot.addEventListener('openChange', () => accChanges++);
    colRoot.addEventListener('openChange', () => colChanges++);

    for (const trigger of [accTrigger, colTrigger]) {
      trigger.focus();
      await flush();
      trigger.dispatchEvent(
        new KeyboardEvent('keydown', {
          key: 'Enter',
          repeat: true,
          bubbles: true,
          cancelable: true,
        })
      );
      trigger.dispatchEvent(
        new KeyboardEvent('keydown', { key: ' ', repeat: true, bubbles: true, cancelable: true })
      );
      const modSpace = new KeyboardEvent('keydown', {
        key: ' ',
        ctrlKey: true,
        bubbles: true,
        cancelable: true,
      });
      trigger.dispatchEvent(modSpace);
      expect(modSpace.defaultPrevented).toBe(false);
      trigger.dispatchEvent(
        new KeyboardEvent('keydown', {
          key: 'Enter',
          ctrlKey: true,
          bubbles: true,
          cancelable: true,
        })
      );
    }
    await flush();
    expect(accChanges).toBe(0);
    expect(colChanges).toBe(0);
  });

  it('selectableRow and nativeFileInput update disabled before focus.setDisabled', async () => {
    for (const tag of ['base-selectable-row', 'base-native-file-input'] as const) {
      const el = document.createElement(tag) as any;
      document.body.appendChild(el);
      await flush();

      rootSurface(el).focus();
      await flush();
      expect(el.getExposes().focused.get()).toBe(true);

      // Subcase 1: reentrant disabled observer rejects disable -> element must stay focused.
      let rejected = false;
      const unsubReject = el.getExposes().disabled.subscribe((e: any) => {
        if (e.type === 'next' && e.next === true && !rejected) {
          rejected = true;
          setElementProps(el, { disabled: false });
        }
      });
      setElementProps(el, { disabled: true });
      await flush();
      unsubReject?.();
      expect(el.getExposes().disabled.get()).toBe(false);
      expect(el.getExposes().focused.get()).toBe(true);
      expect(document.activeElement).toBe(rootSurface(el));

      // Subcase 2: accepted disable -> focused blur observer sees disabled === true.
      let disabledAtBlur: boolean | null = null;
      const unsubBlur = el.getExposes().focused.subscribe((e: any) => {
        if (e.type === 'next' && e.next === false) {
          disabledAtBlur = el.getExposes().disabled.get();
        }
      });
      setElementProps(el, { disabled: true });
      await flush();
      unsubBlur?.();
      expect(disabledAtBlur).toBe(true);
      el.remove();
    }
  });

  it('selectableRow ignores modified keyboard shortcuts while preserving Shift+Click selection', async () => {
    const row = document.createElement('base-selectable-row') as any;
    setElementProps(row, { itemKey: 'r1', activatable: true });
    document.body.appendChild(row);
    await flush();

    const events: string[] = [];
    row.addEventListener('activate', () => events.push('activate'));
    row.addEventListener('selectionChange', () => events.push('selectionChange'));

    row.focus();
    await flush();

    const ctrlEnter = new KeyboardEvent('keydown', {
      key: 'Enter',
      ctrlKey: true,
      bubbles: true,
      cancelable: true,
    });
    row.dispatchEvent(ctrlEnter);
    const altSpace = new KeyboardEvent('keydown', {
      key: ' ',
      altKey: true,
      bubbles: true,
      cancelable: true,
    });
    row.dispatchEvent(altSpace);
    await flush();

    expect(ctrlEnter.defaultPrevented).toBe(false);
    expect(altSpace.defaultPrevented).toBe(false);
    expect(events).toEqual([]);

    // Pointer Shift+Click must still emit selectionChange.
    row.dispatchEvent(new MouseEvent('pointerdown', { button: 0, shiftKey: true, bubbles: true }));
    row.dispatchEvent(new MouseEvent('pointerup', { button: 0, shiftKey: true, bubbles: true }));
    row.dispatchEvent(new MouseEvent('click', { button: 0, shiftKey: true, bubbles: true }));
    await flush();
    expect(events).toEqual(['selectionChange']);
  });
});
