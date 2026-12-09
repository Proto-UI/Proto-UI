import { afterEach, describe, expect, it } from 'vitest';
import { AdaptToWebComponent, setElementProps } from '@proto.ui/adapter-web-component';
import * as dialog from '../src/dialog';
import * as alertDialog from '../src/alert-dialog';
import * as drawer from '../src/drawer';
import * as dropdown from '../src/dropdown';
import * as contextMenu from '../src/context-menu';
import * as tooltip from '../src/tooltip';
import * as hoverCard from '../src/hover-card';
import * as menubar from '../src/menubar';
import * as navigationMenu from '../src/navigation-menu';
import * as select from '../src/select';

const prototypes = [
  dialog.dialogRoot,
  dialog.dialogMask,
  alertDialog.alertDialogRoot,
  alertDialog.alertDialogContent,
  alertDialog.alertDialogMask,
  drawer.drawerRoot,
  drawer.drawerContent,
  drawer.drawerMask,
  dropdown.dropdownRoot,
  dropdown.dropdownContent,
  dropdown.dropdownSub,
  dropdown.dropdownSubContent,
  contextMenu.contextMenuRoot,
  contextMenu.contextMenuContent,
  tooltip.tooltipRoot,
  tooltip.tooltipContent,
  hoverCard.hoverCardRoot,
  hoverCard.hoverCardContent,
  menubar.menubarRoot,
  menubar.menubarTrigger,
  menubar.menubarContent,
  navigationMenu.navigationMenuRoot,
  navigationMenu.navigationMenuTrigger,
  navigationMenu.navigationMenuContent,
  select.selectRoot,
  select.selectContent,
];

const owned = new Set<HTMLElement>();
const lives = new Map<string, { created: number; disposed: number }>();

for (const proto of prototypes) {
  AdaptToWebComponent(proto as any, {
    diagnostics: {
      onLifecycleEvent(event) {
        const count = lives.get(proto.name) ?? { created: 0, disposed: 0 };
        if (event.type === 'instance.created') count.created++;
        if (event.type === 'instance.dispose.done') count.disposed++;
        lives.set(proto.name, count);
      },
    },
  });
}

const flush = async () => {
  for (let i = 0; i < 16; i++) await Promise.resolve();
};
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const exposes = (el: HTMLElement) => (el as any).getExposes();

function track<T extends HTMLElement>(el: T): T {
  owned.add(el);
  return el;
}

function recordTransitionEvents(el: HTMLElement): string[] {
  const events: string[] = [];
  for (const name of ['beforeEnter', 'afterEnter', 'beforeLeave', 'afterLeave']) {
    el.addEventListener(name, () => events.push(name));
  }
  return events;
}

afterEach(async () => {
  for (const el of owned) el.remove();
  await expect.poll(() => [...lives.values()].every((x) => x.created === x.disposed)).toBe(true);
  owned.clear();
});

describe('Wave 11D-4: Initially open Base overlays bind presence after onCreated without spurious leave', () => {
  it.each([
    ['DialogMask', dialog.dialogRoot.name, dialog.dialogMask.name],
    ['AlertDialogContent', alertDialog.alertDialogRoot.name, alertDialog.alertDialogContent.name],
    ['AlertDialogMask', alertDialog.alertDialogRoot.name, alertDialog.alertDialogMask.name],
    ['DrawerContent', drawer.drawerRoot.name, drawer.drawerContent.name],
    ['DropdownContent', dropdown.dropdownRoot.name, dropdown.dropdownContent.name],
    ['ContextMenuContent', contextMenu.contextMenuRoot.name, contextMenu.contextMenuContent.name],
    ['TooltipContent', tooltip.tooltipRoot.name, tooltip.tooltipContent.name],
    ['HoverCardContent', hoverCard.hoverCardRoot.name, hoverCard.hoverCardContent.name],
    ['SelectContent', select.selectRoot.name, select.selectContent.name],
  ] as const)(
    '%s stays entered with defaultOpen=true and appear=false across leaveDuration',
    async (_label, rootTag, partTag) => {
      const root = track(document.createElement(rootTag));
      const part = track(document.createElement(partTag));
      setElementProps(root, { defaultOpen: true });
      setElementProps(part, {
        defaultOpen: true,
        appear: false,
        enterDuration: 40,
        leaveDuration: 40,
      });
      const events = recordTransitionEvents(part);
      root.append(part);
      document.body.append(root);
      await flush();
      await sleep(75);

      expect(exposes(part).isPresent.get()).toBe(true);
      expect(exposes(part).transitionState.get()).toBe('entered');
      expect(events).toEqual([]);
    }
  );

  it.each([
    [
      'MenubarContent',
      menubar.menubarRoot.name,
      menubar.menubarTrigger.name,
      menubar.menubarContent.name,
    ],
    [
      'NavigationMenuContent',
      navigationMenu.navigationMenuRoot.name,
      navigationMenu.navigationMenuTrigger.name,
      navigationMenu.navigationMenuContent.name,
    ],
  ] as const)(
    '%s stays entered when root starts open with defaultValue and appear=false',
    async (_label, rootTag, triggerTag, contentTag) => {
      const root = track(document.createElement(rootTag));
      const trigger = track(document.createElement(triggerTag));
      const content = track(document.createElement(contentTag));
      setElementProps(root, { defaultValue: 'file' });
      setElementProps(trigger, { value: 'file' });
      setElementProps(content, {
        value: 'file',
        defaultOpen: true,
        appear: false,
        enterDuration: 40,
        leaveDuration: 40,
      });
      const events = recordTransitionEvents(content);
      root.append(trigger, content);
      document.body.append(root);
      await flush();
      await sleep(75);

      expect(exposes(content).isPresent.get()).toBe(true);
      expect(exposes(content).transitionState.get()).toBe('entered');
      expect(events).toEqual([]);
    }
  );

  it('DrawerMask stays entered alongside DrawerContent with defaultOpen=true and appear=false', async () => {
    const root = track(document.createElement(drawer.drawerRoot.name));
    const content = track(document.createElement(drawer.drawerContent.name));
    const mask = track(document.createElement(drawer.drawerMask.name));
    setElementProps(root, { defaultOpen: true });
    setElementProps(content, { defaultOpen: true, appear: false });
    setElementProps(mask, {
      defaultOpen: true,
      appear: false,
      enterDuration: 40,
      leaveDuration: 40,
    });
    const events = recordTransitionEvents(mask);
    root.append(content, mask);
    document.body.append(root);
    await flush();
    await sleep(75);

    expect(exposes(mask).isPresent.get()).toBe(true);
    expect(exposes(mask).transitionState.get()).toBe('entered');
    expect(events).toEqual([]);
  });

  it('DropdownSubContent stays entered when sub starts open with defaultOpen=true and appear=false', async () => {
    const root = track(document.createElement(dropdown.dropdownRoot.name));
    const content = track(document.createElement(dropdown.dropdownContent.name));
    const sub = track(document.createElement(dropdown.dropdownSub.name));
    const subContent = track(document.createElement(dropdown.dropdownSubContent.name));
    setElementProps(root, { defaultOpen: true });
    setElementProps(content, { defaultOpen: true, appear: false });
    setElementProps(sub, { defaultOpen: true });
    setElementProps(subContent, {
      defaultOpen: true,
      appear: false,
      enterDuration: 40,
      leaveDuration: 40,
    });
    const events = recordTransitionEvents(subContent);
    sub.append(subContent);
    content.append(sub);
    root.append(content);
    document.body.append(root);
    await flush();
    await sleep(75);

    expect(exposes(subContent).isPresent.get()).toBe(true);
    expect(exposes(subContent).transitionState.get()).toBe('entered');
    expect(events).toEqual([]);
  });
});
