// @vitest-environment node
import { describe, expect, it } from 'vitest';
import type { definePrototype, tw } from '@proto.ui/core';
import type { AdaptToWebComponent } from '../src';
import type { hasOwnedSplitZeroOpacity } from '../src/shadow-split-effects';
import {
  useShadowBrowserHarness,
  type SelectorOpacityWindow,
  type SelectorOpacityFixture,
} from './helpers/shadow-browser-harness';
import {
  renderProtoShadowSplitStyleArtifact,
  renderProtoStyleTokenCss,
} from '../../../cli/src/services/proto-style-css';
import { SHADCN_STYLE_TOKENS } from '../../../cli/src/generated/shadcn-style-tokens';
import { BRUTALIST_STYLE_TOKENS } from '../../../cli/src/generated/brutalist-style-tokens';

const harness = useShadowBrowserHarness();

describe('Shadow split surface native boundaries', () => {
  it('rejects external split surface transforms that collapse the caller', async () => {
    const page = await harness.browser.newPage();
    try {
      await page.addScriptTag({ content: harness.script });
      const result = await page.evaluate((artifact) => {
        const p = (window as any).Closeout;
        const C = p.adapt(
          p.define({
            name: 'closeout-split-transform',
            setup(def: any) {
              const leaf = def.feedback.style.declareDecoration();
              return (r: any) => [r.decoration(leaf), r.slot()];
            },
          }),
          { shadow: { mode: 'open', presentation: 'split', styleArtifact: artifact } }
        );
        const host = new C();
        const caller = document.createElement('button');
        caller.textContent = 'Caller';
        host.append(caller);
        document.body.append(host);
        const surface = host.shadowRoot.querySelector('[part="surface"]') as HTMLElement;
        const slot = surface.querySelector('slot')!;
        const update = () => {
          try {
            host.update();
            return null;
          } catch (error) {
            return String(error);
          }
        };
        surface.style.transform = 'translateX(4px) scale(.75)';
        const visible = { width: caller.getBoundingClientRect().width, error: update() };
        surface.style.transform = 'scale(0)';
        const inline = { width: caller.getBoundingClientRect().width, error: update() };
        surface.style.transform = 'translateZ(1px)';
        const visible3d = {
          width: caller.getBoundingClientRect().width,
          transform: getComputedStyle(surface).transform,
          error: update(),
        };
        surface.style.transform = 'scale3d(0,0,0)';
        const inline3d = {
          width: caller.getBoundingClientRect().width,
          transform: getComputedStyle(surface).transform,
          error: update(),
        };
        surface.style.removeProperty('transform');
        const sheet = new CSSStyleSheet();
        sheet.replaceSync('[part="surface"] { scale: 0 1; }');
        host.shadowRoot.adoptedStyleSheets = [...host.shadowRoot.adoptedStyleSheets, sheet];
        const sheetCollapse = { width: caller.getBoundingClientRect().width, error: update() };
        return {
          visible,
          inline,
          sheetCollapse,
          inline3d,
          visible3d,
          callerRetained: slot.assignedNodes()[0] === caller,
        };
      }, renderProtoShadowSplitStyleArtifact([]));
      expect(result.visible.width).toBeGreaterThan(0);
      expect(result.visible.error).toBeNull();
      expect(result.inline3d.transform).toMatch(/^matrix3d/);
      expect(result.visible3d.transform).toMatch(/^matrix3d/);
      expect(result.visible3d.width).toBeGreaterThan(0);
      expect(result.visible3d.error).toBeNull();
      for (const collapsed of [result.inline, result.sheetCollapse, result.inline3d]) {
        expect(collapsed.width).toBe(0);
        expect(collapsed.error).toMatch(/decoration physical blueprint changed/);
      }
      expect(result.callerRetained).toBe(true);
    } finally {
      await page.close();
    }
  });

  it('rejects external opacity filters hiding a split slot', async () => {
    const page = await harness.browser.newPage();
    try {
      await page.addScriptTag({ content: harness.script });
      const result = await page.evaluate((artifact) => {
        const p = (window as any).Closeout;
        const C = p.adapt(
          p.define({
            name: 'closeout-split-filter',
            setup(def: any) {
              const leaf = def.feedback.style.declareDecoration();
              return (r: any) => [r.decoration(leaf), r.slot()];
            },
          }),
          { shadow: { mode: 'open', presentation: 'split', styleArtifact: artifact } }
        );
        const host = new C();
        const caller = document.createElement('button');
        caller.textContent = 'Caller';
        host.append(caller);
        document.body.append(host);
        const surface = host.shadowRoot.querySelector('[part="surface"]') as HTMLElement;
        const sheet = new CSSStyleSheet();
        host.shadowRoot.adoptedStyleSheets = [...host.shadowRoot.adoptedStyleSheets, sheet];
        const inspect = (value: string) => {
          sheet.replaceSync(`[part="surface"] { filter: ${value}; }`);
          const { filter, opacity } = getComputedStyle(surface);
          let error: string | null = null;
          try {
            host.update();
          } catch (cause) {
            error = String(cause);
          }
          return { filter, opacity, error, callerWidth: caller.getBoundingClientRect().width };
        };
        return {
          visible: inspect('blur(0px) opacity(0.4)'),
          concealed: inspect('drop-shadow(1px 1px red) opacity(0%)'),
          callerRetained: surface.querySelector('slot')?.assignedNodes()[0] === caller,
        };
      }, renderProtoShadowSplitStyleArtifact([]));
      expect(result.visible.filter).toContain('opacity(0.4)');
      expect(result.visible.error).toBeNull();
      expect(result.concealed.opacity).toBe('1');
      expect(result.concealed.filter).toContain('opacity(0)');
      expect(result.concealed.callerWidth).toBeGreaterThan(0);
      expect(result.concealed.error).toMatch(/decoration physical blueprint changed/);
      expect(result.callerRetained).toBe(true);
    } finally {
      await page.close();
    }
  });

  it.each([
    { mutation: 'unchanged', nested: false },
    { mutation: 'reset state', nested: false },
    { mutation: 'unchanged', nested: true },
    { mutation: 'remove input', nested: true },
    { mutation: 'adopt input', nested: true },
  ] as const)(
    'validates caller focus through late split publication (mutation=$mutation, nested=$nested)',
    async ({ mutation, nested }) => {
      const page = await harness.browser.newPage();
      try {
        await page.addScriptTag({ content: harness.script });
        const result = await page.evaluate(
          ({ artifact, mutation, nested }) => {
            const p = (window as any).Closeout;
            const host = document.createElement('closeout-split-focused-upgrade');
            const caller = document.createElement('input');
            const frame = document.createElement('iframe');
            document.body.append(frame);
            const foreign = frame.contentDocument!;
            let foreignFocusCalls = 0;
            const focus = caller.focus.bind(caller);
            caller.focus = (options?: FocusOptions) => {
              if (caller.ownerDocument === foreign) foreignFocusCalls++;
              focus(options);
            };
            caller.value = 'Caller';
            caller.setSelectionRange(1, 4, 'backward');
            const wrapper = document.createElement('span');
            if (nested) wrapper.append(caller);
            host.append(nested ? wrapper : caller);
            document.body.append(host);
            caller.focus();
            const initial = document.activeElement === caller;
            let reaction = false;
            let activeAtReaction = false;
            customElements.define(
              'closeout-split-focus-reaction',
              class extends HTMLElement {
                connectedCallback() {
                  reaction = true;
                  activeAtReaction = document.activeElement === caller;
                  if (mutation !== 'unchanged') {
                    caller.value = 'Reset';
                    caller.setSelectionRange(0, 5, 'forward');
                    if (mutation === 'remove input') caller.remove();
                    else if (mutation === 'adopt input') {
                      foreign.body.append(foreign.adoptNode(caller));
                      caller.value = 'Foreign input';
                      caller.setSelectionRange(0, 7, 'forward');
                    } else {
                      caller.setAttribute('slot', 'claim');
                      caller.blur();
                    }
                  }
                }
              }
            );
            const errors: string[] = [];
            window.addEventListener('error', (event) => {
              errors.push(event.message);
              event.preventDefault();
            });
            p.adapt(
              p.define({
                name: 'closeout-split-focused-upgrade',
                setup(def: any) {
                  const leaf = def.feedback.style.declareDecoration();
                  return (r: any) => [
                    r.decoration(leaf),
                    r.slot(),
                    r.el('closeout-split-focus-reaction', {}),
                  ];
                },
              }),
              { shadow: { mode: 'open', presentation: 'split', styleArtifact: artifact } }
            );
            return {
              initial,
              reaction,
              activeAtReaction,
              errors,
              retained:
                host.firstChild === (nested ? wrapper : caller) && host.childNodes.length === 1,
              controlRetained:
                !nested || (wrapper.firstChild === caller && wrapper.childNodes.length === 1),
              callerOwned: caller.ownerDocument === document,
              foreignOwner: caller.ownerDocument === foreign,
              foreignParent: caller.parentNode === foreign.body,
              foreignChildren: foreign.body.childNodes.length,
              foreignFocusCalls,
              focused: document.activeElement === caller,
              value: caller.value,
              slot: caller.getAttribute('slot'),
              selection: [caller.selectionStart, caller.selectionEnd, caller.selectionDirection],
            };
          },
          { artifact: renderProtoShadowSplitStyleArtifact([]), mutation, nested }
        );
        expect(result.initial).toBe(true);
        expect(result.reaction).toBe(true);
        expect(result.activeAtReaction).toBe(true);
        expect(result.retained).toBe(true);
        expect(result.foreignFocusCalls).toBe(0);
        expect(result.slot).toBeNull();
        if (mutation === 'adopt input') {
          expect(result.controlRetained).toBe(false);
          expect(result.callerOwned).toBe(false);
          expect(result.foreignOwner).toBe(true);
          expect(result.foreignParent).toBe(true);
          expect(result.foreignChildren).toBe(1);
          expect(result.value).toBe('Foreign input');
          expect(result.selection).toEqual([0, 7, 'forward']);
          expect(result.focused).toBe(false);
        } else {
          expect(result.controlRetained).toBe(true);
          expect(result.callerOwned).toBe(true);
          expect(result.foreignChildren).toBe(0);
          expect(result.value).toBe('Caller');
          expect(result.selection).toEqual([1, 4, 'backward']);
          expect(result.focused).toBe(true);
        }
        if (mutation !== 'unchanged')
          expect(result.errors).toEqual([
            expect.stringContaining('decoration caller projection changed'),
          ]);
        else {
          expect(result.errors).toEqual([]);
        }
      } finally {
        await page.close();
      }
    }
  );

  it.each([
    { mutation: 'unchanged', nested: false, kind: 'text' },
    { mutation: 'text data', nested: false, kind: 'text' },
    { mutation: 'unchanged', nested: true, kind: 'text' },
    { mutation: 'text replacement', nested: true, kind: 'text' },
    { mutation: 'adopt text', nested: true, kind: 'text' },
    { mutation: 'unchanged', nested: true, kind: 'element' },
    { mutation: 'replace children', nested: true, kind: 'element' },
    { mutation: 'adopt child', nested: true, kind: 'element' },
  ] as const)(
    'validates caller text selection through late split publication (mutation=$mutation, nested=$nested, kind=$kind)',
    async ({ mutation, nested, kind }) => {
      const page = await harness.browser.newPage();
      try {
        await page.addScriptTag({ content: harness.script });
        const result = await page.evaluate(
          ({ artifact, mutation, nested, kind }) => {
            const p = (window as any).Closeout;
            const host = document.createElement('closeout-split-selected-upgrade');
            const text = document.createTextNode('Caller text');
            const wrapper = document.createElement('span');
            const firstBreak = document.createElement('br');
            const lastBreak = document.createElement('br');
            const frame = document.createElement('iframe');
            document.body.append(frame);
            const foreign = frame.contentDocument!;
            if (kind === 'element') wrapper.append(firstBreak, lastBreak);
            else if (nested) wrapper.append(text);
            const caller = kind === 'element' ? wrapper : text;
            host.append(nested ? wrapper : caller);
            document.body.append(host);
            const selection = document.getSelection()!;
            const anchorOffset = kind === 'element' ? 0 : 1;
            const focusOffset = kind === 'element' ? 2 : 6;
            selection.setBaseAndExtent(caller, anchorOffset, caller, focusOffset);
            const matches = () =>
              selection.rangeCount === 1 &&
              selection.anchorNode === caller &&
              selection.anchorOffset === anchorOffset &&
              selection.focusNode === caller &&
              selection.focusOffset === focusOffset;
            const selectedBefore = matches();
            let reaction = false;
            let selectedAtReaction = false;
            let adoptedSelection:
              | readonly [Node | null, number, Node | null, number, number]
              | undefined;
            customElements.define(
              'closeout-split-selection-reaction',
              class extends HTMLElement {
                connectedCallback() {
                  reaction = true;
                  selectedAtReaction = matches();
                  if (mutation === 'text replacement') wrapper.textContent = 'Reset';
                  else if (mutation === 'text data') {
                    text.data = 'Reset text';
                    selection.removeAllRanges();
                  } else if (mutation === 'replace children') {
                    wrapper.replaceChildren(document.createElement('br'));
                  } else if (mutation === 'adopt text' || mutation === 'adopt child') {
                    foreign.body.append(
                      foreign.adoptNode(mutation === 'adopt text' ? text : lastBreak)
                    );
                    if (mutation === 'adopt text') text.data = 'Foreign text';
                    adoptedSelection = [
                      selection.anchorNode,
                      selection.anchorOffset,
                      selection.focusNode,
                      selection.focusOffset,
                      selection.rangeCount,
                    ];
                  }
                }
              }
            );
            const errors: string[] = [];
            const errorNames: string[] = [];
            window.addEventListener('error', (event) => {
              errors.push(event.message);
              errorNames.push(event.error?.name ?? 'unknown');
              event.preventDefault();
            });
            p.adapt(
              p.define({
                name: 'closeout-split-selected-upgrade',
                setup(def: any) {
                  const leaf = def.feedback.style.declareDecoration();
                  return (r: any) => [
                    r.decoration(leaf),
                    r.slot(),
                    r.el('closeout-split-selection-reaction', {}),
                  ];
                },
              }),
              { shadow: { mode: 'open', presentation: 'split', styleArtifact: artifact } }
            );
            const adopted = mutation === 'adopt text' ? text : lastBreak;
            return {
              selectedBefore,
              reaction,
              selectedAtReaction,
              errors,
              errorNames,
              retained:
                host.firstChild === (nested ? wrapper : caller) && host.childNodes.length === 1,
              textRetained:
                kind !== 'text' ||
                !nested ||
                (wrapper.firstChild === text && wrapper.childNodes.length === 1),
              elementChildren: [
                wrapper.childNodes[0] === firstBreak,
                wrapper.childNodes[1] === lastBreak,
              ],
              childCount: wrapper.childNodes.length,
              hasTextOrControl:
                host.textContent !== '' || !!host.querySelector('input, textarea, select'),
              adoptedOwner: adopted.ownerDocument === foreign,
              adoptedParent: adopted.parentNode === foreign.body,
              foreignChildren: foreign.body.childNodes.length,
              adoptionSelectionRetained:
                !!adoptedSelection &&
                selection.anchorNode === adoptedSelection[0] &&
                selection.anchorOffset === adoptedSelection[1] &&
                selection.focusNode === adoptedSelection[2] &&
                selection.focusOffset === adoptedSelection[3] &&
                selection.rangeCount === adoptedSelection[4],
              selectionOwned:
                (!selection.anchorNode || selection.anchorNode.getRootNode() === document) &&
                (!selection.focusNode || selection.focusNode.getRootNode() === document),
              selectionOffsets: [selection.anchorOffset, selection.focusOffset],
              selectedAfter: matches(),
              text: kind === 'text' ? text.data : null,
              projectedText: host.textContent,
              selectedText: selection.toString(),
            };
          },
          { artifact: renderProtoShadowSplitStyleArtifact([]), mutation, nested, kind }
        );
        expect(result.selectedBefore).toBe(true);
        expect(result.reaction).toBe(true);
        expect(result.selectedAtReaction).toBe(true);
        expect(result.retained).toBe(true);
        expect(result.selectionOwned).toBe(true);
        if (mutation === 'adopt text' || mutation === 'adopt child') {
          expect(result.adoptedOwner).toBe(true);
          expect(result.adoptedParent).toBe(true);
          expect(result.foreignChildren).toBe(1);
          expect(result.adoptionSelectionRetained).toBe(true);
          expect(result.selectedAfter).toBe(false);
        } else {
          expect(result.foreignChildren).toBe(0);
          expect(result.selectedAfter).toBe(true);
        }
        if (kind === 'element') {
          expect(result.text).toBeNull();
          expect(result.hasTextOrControl).toBe(false);
          expect(result.projectedText).toBe('');
          if (mutation === 'adopt child') {
            expect(result.childCount).toBe(1);
            expect(result.elementChildren).toEqual([true, false]);
          } else {
            expect(result.childCount).toBe(2);
            expect(result.elementChildren).toEqual([true, true]);
            expect(result.selectionOffsets).toEqual([0, 2]);
          }
        } else if (mutation === 'adopt text') {
          expect(result.textRetained).toBe(false);
          expect(result.childCount).toBe(0);
          expect(result.text).toBe('Foreign text');
          expect(result.projectedText).toBe('');
        } else {
          expect(result.textRetained).toBe(true);
          expect(result.text).toBe('Caller text');
          expect(result.projectedText).toBe('Caller text');
          expect(result.selectionOffsets).toEqual([1, 6]);
          expect(result.selectedText).toBe('aller');
        }
        if (mutation !== 'unchanged') {
          expect(result.errors).toEqual([
            expect.stringContaining('decoration caller projection changed'),
          ]);
          expect(result.errorNames).toEqual(['Error']);
        } else {
          expect(result.errors).toEqual([]);
          expect(result.errorNames).toEqual([]);
        }
      } finally {
        await page.close();
      }
    }
  );

  it.each([
    'unchanged',
    'remove option',
    'reorder options',
    'remove optgroup',
    'adopt option',
  ] as const)(
    'validates caller select choices through late split publication (%s)',
    async (mutation) => {
      const page = await harness.browser.newPage();
      try {
        await page.addScriptTag({ content: harness.script });
        const result = await page.evaluate(
          ({ artifact, mutation }) => {
            // beforeAll injects these exact local exports before this callback runs.
            const fixture = window as unknown as {
              Closeout: {
                adapt: typeof AdaptToWebComponent;
                define: typeof definePrototype;
              };
            };
            const p = fixture.Closeout;
            const host = document.createElement('closeout-split-select-upgrade');
            const wrapper = document.createElement('div');
            const select = document.createElement('select');
            select.multiple = true;
            const first = document.createElement('option');
            first.label = 'First';
            first.value = 'first';
            first.selected = true;
            const second = document.createElement('option');
            second.label = 'Second';
            second.value = 'second';
            const third = document.createElement('option');
            third.label = 'Third';
            third.value = 'third';
            third.selected = true;
            const group = document.createElement('optgroup');
            group.label = 'Group';
            group.append(second, third);
            select.append(first, group);
            wrapper.append(select);
            host.append(wrapper);
            document.body.append(host);
            const frame = document.createElement('iframe');
            document.body.append(frame);
            const foreign = frame.contentDocument!;
            select.focus();
            const initiallyFocused = document.activeElement === select;
            let reaction = false;
            let activeAtReaction = false;
            customElements.define(
              'closeout-split-select-reaction',
              class extends HTMLElement {
                connectedCallback() {
                  reaction = true;
                  activeAtReaction = document.activeElement === select;
                  if (mutation === 'remove option') {
                    first.remove();
                    first.selected = false;
                  } else if (mutation === 'reorder options') group.prepend(third);
                  else if (mutation === 'remove optgroup') {
                    group.remove();
                    second.selected = true;
                    third.selected = false;
                  } else if (mutation === 'adopt option') {
                    foreign.body.append(foreign.adoptNode(second));
                    second.selected = true;
                  }
                }
              }
            );
            const errors: string[] = [];
            const errorNames: string[] = [];
            window.addEventListener('error', (event) => {
              errors.push(event.message);
              errorNames.push(event.error?.name ?? 'unknown');
              event.preventDefault();
            });
            const C = p.adapt(
              p.define({
                name: 'closeout-split-select-upgrade',
                setup(def) {
                  const leaf = def.feedback.style.declareDecoration();
                  return (r) => [
                    r.decoration(leaf),
                    r.slot(),
                    r.el('closeout-split-select-reaction', {}),
                  ];
                },
              }),
              { shadow: { mode: 'open', presentation: 'split', styleArtifact: artifact } }
            );
            const initial = {
              initiallyFocused,
              reaction,
              activeAtReaction,
              errors,
              errorNames,
              wrapperRetained: host.firstChild === wrapper && host.childNodes.length === 1,
              selectRetained: wrapper.firstChild === select && wrapper.childNodes.length === 1,
              groupRetained:
                select.firstChild === first &&
                select.lastChild === group &&
                select.childNodes.length === 2,
              choices: Array.from(select.options, (option) =>
                option === first
                  ? 'first'
                  : option === second
                    ? 'second'
                    : option === third
                      ? 'third'
                      : 'other'
              ),
              groupOrder: Array.from(group.children, (option) =>
                option === second ? 'second' : option === third ? 'third' : 'other'
              ),
              parents: [
                first.parentNode === select,
                group.parentNode === select,
                second.parentNode === group,
                third.parentNode === group,
              ],
              emptyOptionChildren: [
                first.childNodes.length,
                second.childNodes.length,
                third.childNodes.length,
              ],
              labels: [first.label, second.label, third.label],
              values: [first.value, second.value, third.value],
              selected: [first.selected, second.selected, third.selected],
              value: select.value,
              focused: document.activeElement === select,
              foreignOwner: second.ownerDocument === foreign,
              foreignParent: second.parentNode === foreign.body,
              foreignChildren: foreign.body.childNodes.length,
            };
            let later: Record<string, unknown> | null = null;
            if (mutation === 'unchanged') {
              group.prepend(third);
              first.remove();
              const laterOption = document.createElement('option');
              laterOption.label = 'Later';
              laterOption.value = 'later';
              laterOption.selected = true;
              second.replaceWith(laterOption);
              third.selected = false;
              let error: string | null = null;
              try {
                // Registration above upgrades this already-connected native host.
                const upgraded = host as InstanceType<typeof C>;
                upgraded.update();
              } catch (cause) {
                error = String(cause);
              }
              later = {
                error,
                groupRetained: select.firstChild === group && select.childNodes.length === 1,
                choices: Array.from(select.options, (option) =>
                  option === third ? 'third' : option === laterOption ? 'later' : 'other'
                ),
                firstDetached: first.parentNode === null,
                secondDetached: second.parentNode === null,
                emptyChoice: laterOption.childNodes.length === 0,
                selected: [third.selected, laterOption.selected],
                value: select.value,
                focused: document.activeElement === select,
              };
            }
            return { ...initial, later };
          },
          { artifact: renderProtoShadowSplitStyleArtifact([]), mutation }
        );
        expect(result.initiallyFocused).toBe(true);
        expect(result.reaction).toBe(true);
        expect(result.activeAtReaction).toBe(true);
        expect(result.wrapperRetained).toBe(true);
        expect(result.selectRetained).toBe(true);
        expect(result.groupRetained).toBe(true);
        expect(result.emptyOptionChildren).toEqual([0, 0, 0]);
        expect(result.labels).toEqual(['First', 'Second', 'Third']);
        expect(result.values).toEqual(['first', 'second', 'third']);
        expect(result.value).toBe('first');
        expect(result.focused).toBe(true);
        if (mutation === 'adopt option') {
          expect(result.choices).toEqual(['first', 'third']);
          expect(result.groupOrder).toEqual(['third']);
          expect(result.parents).toEqual([true, true, false, true]);
          expect(result.selected).toEqual([true, true, true]);
          expect(result.foreignOwner).toBe(true);
          expect(result.foreignParent).toBe(true);
          expect(result.foreignChildren).toBe(1);
        } else {
          expect(result.choices).toEqual(['first', 'second', 'third']);
          expect(result.groupOrder).toEqual(['second', 'third']);
          expect(result.parents).toEqual([true, true, true, true]);
          expect(result.selected).toEqual([true, false, true]);
          expect(result.foreignChildren).toBe(0);
        }
        if (mutation === 'unchanged') {
          expect(result.errors).toEqual([]);
          expect(result.errorNames).toEqual([]);
          expect(result.later).toEqual({
            error: null,
            groupRetained: true,
            choices: ['third', 'later'],
            firstDetached: true,
            secondDetached: true,
            emptyChoice: true,
            selected: [false, true],
            value: 'later',
            focused: true,
          });
        } else {
          expect(result.errors).toEqual([
            expect.stringContaining('decoration caller projection changed'),
          ]);
          expect(result.errorNames).toEqual(['Error']);
          expect(result.later).toBeNull();
        }
      } finally {
        await page.close();
      }
    }
  );

  it('keeps restored caller projection until a successful late split retry', async () => {
    const page = await harness.browser.newPage();
    try {
      await page.addScriptTag({ content: harness.script });
      const result = await page.evaluate(async (artifact) => {
        // beforeAll injects these exact local exports before this callback runs.
        const fixture = window as unknown as {
          Closeout: { adapt: typeof AdaptToWebComponent; define: typeof definePrototype };
        };
        const { adapt, define } = fixture.Closeout;
        const host = document.createElement('closeout-split-caller-retry');
        const caller = document.createTextNode('Caller text');
        host.append(caller);
        document.body.append(host);
        const errors: string[] = [];
        window.addEventListener('error', (event) => {
          errors.push(event.message);
          event.preventDefault();
        });
        let reactions = 0;
        customElements.define(
          'closeout-split-caller-retry-reaction',
          class extends HTMLElement {
            connectedCallback() {
              if (++reactions === 1) caller.data = 'Rejected text';
            }
          }
        );
        adapt(
          define({
            name: 'closeout-split-caller-retry',
            setup(def) {
              const target = def.feedback.style.declareDecoration();
              return (r) => [
                r.decoration(target),
                r.slot(),
                r.el('closeout-split-caller-retry-reaction', {}),
              ];
            },
          }),
          { shadow: { mode: 'open', presentation: 'split', styleArtifact: artifact } }
        );
        const rejectedSlot = host.shadowRoot?.querySelector('slot');
        const rejected = {
          text: caller.data,
          projectsCaller: rejectedSlot?.assignedNodes()[0] === caller,
          hasDecoration: !!host.shadowRoot?.querySelector('[data-pui-owned-decoration]'),
        };
        host.remove();
        await Promise.resolve();
        document.body.append(host);
        await new Promise((resolve) => requestAnimationFrame(() => resolve(undefined)));
        const published = host.shadowRoot?.querySelector(
          '[part="surface"] slot'
        ) as HTMLSlotElement | null;
        return {
          rejected,
          errors,
          reactions,
          retiredSlot: rejectedSlot?.parentNode === null,
          slots: host.shadowRoot?.querySelectorAll('slot').length,
          publishedCaller: published?.assignedNodes()[0] === caller,
          publishedDecoration: !!host.shadowRoot?.querySelector('[data-pui-owned-decoration]'),
        };
      }, renderProtoShadowSplitStyleArtifact([]));
      expect(result.rejected).toEqual({
        text: 'Caller text',
        projectsCaller: true,
        hasDecoration: false,
      });
      expect(result.errors).toEqual([
        expect.stringContaining('decoration caller projection changed'),
      ]);
      expect(result.reactions).toBe(2);
      expect(result.retiredSlot).toBe(true);
      expect(result.slots).toBe(1);
      expect(result.publishedCaller).toBe(true);
      expect(result.publishedDecoration).toBe(true);
    } finally {
      await page.close();
    }
  });

  it.each([
    'unchanged',
    'remove second',
    'mutate the assigned list',
    'replace second',
    'reverse',
    'clear',
  ] as const)(
    'validates caller file membership through late split publication (%s)',
    async (mutation) => {
      const page = await harness.browser.newPage();
      try {
        await page.addScriptTag({ content: harness.script });
        const result = await page.evaluate(
          ({ artifact, mutation }) => {
            const fixture = window as unknown as {
              Closeout: {
                adapt: typeof AdaptToWebComponent;
                define: typeof definePrototype;
              };
            };
            const p = fixture.Closeout;
            const host = document.createElement('closeout-split-files-upgrade');
            const wrapper = document.createElement('div');
            const input = document.createElement('input');
            input.type = 'file';
            input.multiple = true;
            const initial = new DataTransfer();
            initial.items.add(new File(['first'], 'first.txt', { type: 'text/plain' }));
            initial.items.add(new File(['second'], 'second.txt', { type: 'text/plain' }));
            input.files = initial.files;
            const original = Array.from(input.files);
            const beforeValue = input.value;
            wrapper.append(input);
            host.append(wrapper);
            document.body.append(host);
            let reaction = false;
            let reactionValue = '';
            let reactionFiles: number[] = [];
            customElements.define(
              'closeout-split-files-reaction',
              class extends HTMLElement {
                connectedCallback() {
                  reaction = true;
                  if (mutation === 'clear') input.value = '';
                  else if (mutation === 'mutate the assigned list') initial.items.remove(1);
                  else {
                    const changed = new DataTransfer();
                    changed.items.add(original[mutation === 'reverse' ? 1 : 0]);
                    if (mutation === 'unchanged') changed.items.add(original[1]);
                    else if (mutation === 'reverse') changed.items.add(original[0]);
                    else if (mutation === 'replace second') {
                      const second = original[1];
                      // Matching name and metadata must not substitute for File identity.
                      changed.items.add(
                        new File(['second'], second.name, {
                          type: second.type,
                          lastModified: second.lastModified,
                        })
                      );
                    }
                    input.files = changed.files;
                  }
                  reactionValue = input.value;
                  reactionFiles = Array.from(input.files!, (file) => original.indexOf(file));
                }
              }
            );
            const errors: string[] = [];
            const errorNames: string[] = [];
            window.addEventListener('error', (event) => {
              errors.push(event.message);
              errorNames.push(event.error?.name ?? 'unknown');
              event.preventDefault();
            });
            p.adapt(
              p.define({
                name: 'closeout-split-files-upgrade',
                setup(def) {
                  const leaf = def.feedback.style.declareDecoration();
                  return (r) => [
                    r.decoration(leaf),
                    r.slot(),
                    r.el('closeout-split-files-reaction', {}),
                  ];
                },
              }),
              { shadow: { mode: 'open', presentation: 'split', styleArtifact: artifact } }
            );
            return {
              initialCount: original.length,
              beforeValue,
              reaction,
              reactionValue,
              reactionFiles,
              errors,
              errorNames,
              wrapperRetained: host.firstChild === wrapper && host.childNodes.length === 1,
              inputRetained: wrapper.firstChild === input && wrapper.childNodes.length === 1,
              files: Array.from(input.files!, (file) => original.indexOf(file)),
              value: input.value,
              published: !!host.shadowRoot!.querySelector('[data-pui-owned-decoration]'),
              projected: host.shadowRoot!.querySelector('slot')!.assignedNodes()[0] === wrapper,
            };
          },
          { artifact: renderProtoShadowSplitStyleArtifact([]), mutation }
        );
        expect(result.initialCount).toBe(2);
        expect(result.beforeValue).toBe('C:\\fakepath\\first.txt');
        expect(result.reaction).toBe(true);
        const expectedReactionFiles = {
          unchanged: [0, 1],
          'remove second': [0],
          'mutate the assigned list': [0],
          'replace second': [0, -1],
          reverse: [1, 0],
          clear: [],
        };
        expect(result.reactionFiles).toEqual(expectedReactionFiles[mutation]);
        if (
          mutation === 'unchanged' ||
          mutation === 'remove second' ||
          mutation === 'mutate the assigned list' ||
          mutation === 'replace second'
        )
          expect(result.reactionValue).toBe(result.beforeValue);
        else if (mutation === 'clear') expect(result.reactionValue).toBe('');
        expect(result.wrapperRetained).toBe(true);
        expect(result.inputRetained).toBe(true);
        expect(result.files).toEqual([0, 1]);
        expect(result.value).toBe(result.beforeValue);
        expect(result.projected).toBe(true);
        expect(result.published).toBe(mutation === 'unchanged');
        if (mutation === 'unchanged') {
          expect(result.errors).toEqual([]);
          expect(result.errorNames).toEqual([]);
        } else {
          expect(result.errors).toEqual([
            expect.stringContaining('decoration caller projection changed'),
          ]);
          expect(result.errorNames).toEqual(['Error']);
        }
      } finally {
        await page.close();
      }
    }
  );

  it('accepts an admitted split exit animation at its retained zero opacity', async () => {
    const page = await harness.browser.newPage();
    try {
      await page.addScriptTag({ content: harness.script });
      const result = await page.evaluate(
        async (artifact) => {
          const p = (window as any).Closeout;
          const C = p.adapt(
            p.define({
              name: 'closeout-owned-split-exit',
              setup(def: any) {
                const leaf = def.feedback.style.declareDecoration();
                def.feedback.style.use(p.tw('animate-out fade-out-0 duration-150'));
                return (r: any) => [r.decoration(leaf), r.slot()];
              },
            }),
            { shadow: { mode: 'open', presentation: 'split', styleArtifact: artifact } }
          );
          const host = new C();
          const caller = document.createTextNode('Caller');
          host.append(caller);
          document.body.append(host);
          const surface = host.shadowRoot.querySelector('[part="surface"]') as HTMLElement;
          const slot = surface.querySelector('slot')!;
          const animation = surface
            .getAnimations()
            .find(
              (candidate) =>
                candidate instanceof CSSAnimation &&
                candidate.animationName === 'pui-split-paint-exit'
            );
          animation?.finish();
          const opacity = getComputedStyle(surface).opacity;
          let error: string | null = null;
          try {
            host.update();
          } catch (cause) {
            error = String(cause);
          }
          const retainedState = animation?.playState;
          const sheet = new CSSStyleSheet();
          sheet.replaceSync(
            '[part="surface"] { animation: none !important; opacity: 0 !important; }'
          );
          host.shadowRoot.adoptedStyleSheets = [...host.shadowRoot.adoptedStyleSheets, sheet];
          const replacementOpacity = getComputedStyle(surface).opacity;
          let replacementError: string | null = null;
          try {
            host.update();
          } catch (cause) {
            replacementError = String(cause);
          }
          return {
            animation: retainedState,
            opacity,
            error,
            replacementOpacity,
            replacementError,
            sameCaller: slot.assignedNodes()[0] === caller,
          };
        },
        renderProtoShadowSplitStyleArtifact(['animate-out', 'fade-out-0', 'duration-150'])
      );
      expect(result.animation).toBe('finished');
      expect(result.opacity).toBe('0');
      expect(result.sameCaller).toBe(true);
      expect(result.error).toBeNull();
      expect(result.replacementOpacity).toBe('0');
      expect(result.replacementError).toMatch(/decoration physical blueprint changed/);
    } finally {
      await page.close();
    }
  });

  it('rejects removed split surface paint after a legitimate Rule change', async () => {
    const page = await harness.browser.newPage();
    try {
      await page.addScriptTag({ content: harness.script });
      const result = await page.evaluate(
        async (artifact) => {
          const p = (window as any).Closeout;
          const C = p.adapt(
            p.define({
              name: 'closeout-split-surface-paint',
              setup(def: any) {
                const active = def.state.bool('active', false);
                def.feedback.style.use(p.tw('opacity-50'));
                def.rule({
                  when: (w: any) => w.state(active).eq(true),
                  intent: (i: any) => i.feedback.style.use(p.tw('opacity-100')),
                });
                def.event.on('host:click', () => active.set(true));
                const leaf = def.feedback.style.declareDecoration();
                return (r: any) => [r.decoration(leaf), r.slot()];
              },
            }),
            { shadow: { mode: 'open', presentation: 'split', styleArtifact: artifact } }
          );
          const host = new C();
          host.append(document.createTextNode('Caller'));
          document.body.append(host);
          const surface = host.shadowRoot.querySelector('[part="surface"]') as HTMLElement;
          const initial = surface.getAttribute('data-pui-style');
          host.click();
          await Promise.resolve();
          const rule = surface.getAttribute('data-pui-style');
          function update() {
            try {
              host.update();
              return null;
            } catch (error) {
              return String(error);
            }
          }
          const ruleError = update();
          surface.removeAttribute('data-pui-style');
          const removedError = update();
          surface.setAttribute('data-pui-style', rule!);
          host.removeAttribute('data-pui-split-root-style');
          return { initial, rule, ruleError, removedError, rootProjectionError: update() };
        },
        renderProtoShadowSplitStyleArtifact(['opacity-50', 'opacity-100'])
      );
      expect(result.initial).toContain('opacity-50');
      expect(result.rule).toContain('opacity-100');
      expect(result.ruleError).toBeNull();
      expect(result.removedError).toMatch(/decoration physical blueprint changed/);
      expect(result.rootProjectionError).toMatch(/decoration physical blueprint changed/);
    } finally {
      await page.close();
    }
  });

  it('accepts native zero opacity at the start of admitted split entry', async () => {
    const page = await harness.browser.newPage();
    try {
      await page.addScriptTag({ content: harness.script });
      const result = await page.evaluate(
        (artifact) => {
          const p = (window as any).Closeout;
          const C = p.adapt(
            p.define({
              name: 'closeout-split-owned-enter',
              setup(def: any) {
                def.feedback.style.use(p.tw('animate-in fade-in-0 duration-150'));
                const leaf = def.feedback.style.declareDecoration();
                return (r: any) => [r.decoration(leaf), r.slot()];
              },
            }),
            { shadow: { mode: 'open', presentation: 'split', styleArtifact: artifact } }
          );
          const errors: string[] = [];
          window.addEventListener('error', (event) => {
            errors.push(event.message);
            event.preventDefault();
          });
          const host = new C();
          const caller = document.createTextNode('Caller');
          host.append(caller);
          try {
            document.body.append(host);
          } catch (error) {
            errors.push(String(error));
          }
          const surface = host.shadowRoot?.querySelector('[part="surface"]') as HTMLElement | null;
          const animation = surface
            ?.getAnimations()
            .find(
              (entry) =>
                entry instanceof CSSAnimation && entry.animationName === 'pui-split-paint-enter'
            );
          if (animation) {
            animation.pause();
            animation.currentTime = 0;
          }
          const opacity = surface ? getComputedStyle(surface).opacity : null;
          let error: string | null = null;
          try {
            host.update();
          } catch (cause) {
            error = String(cause);
          }
          animation?.finish();
          const finishedOpacity = surface ? getComputedStyle(surface).opacity : null;
          const finishedProgress = animation?.effect?.getComputedTiming().progress;
          const stylesheet = new CSSStyleSheet();
          stylesheet.replaceSync('[part="surface"] { opacity: 0 !important; }');
          host.shadowRoot.adoptedStyleSheets = [...host.shadowRoot.adoptedStyleSheets, stylesheet];
          const concealedOpacity = surface ? getComputedStyle(surface).opacity : null;
          let concealedError: string | null = null;
          try {
            host.update();
          } catch (cause) {
            concealedError = String(cause);
          }
          return {
            errors,
            opacity,
            entry: !!animation,
            error,
            finishedOpacity,
            finishedProgress,
            concealedOpacity,
            concealedError,
            retainedAnimation: surface?.getAnimations().includes(animation!) ?? false,
            sameCaller: surface?.querySelector('slot')?.assignedNodes()[0] === caller,
          };
        },
        renderProtoShadowSplitStyleArtifact(['animate-in', 'fade-in-0', 'duration-150'])
      );
      expect(result.errors).toEqual([]);
      expect(result.entry).toBe(true);
      expect(result.opacity).toBe('0');
      expect(result.error).toBeNull();
      expect(result.finishedOpacity).toBe('1');
      expect(result.finishedProgress).toBe(1);
      expect(result.retainedAnimation).toBe(true);
      expect(result.concealedOpacity).toBe('0');
      expect(result.concealedError).toMatch(/decoration physical blueprint changed/);
      expect(result.sameCaller).toBe(true);
    } finally {
      await page.close();
    }
  });

  it.each(['native', 'external concealment', 'another animation', 'foreign withdrawal'] as const)(
    'retains selector-owned split opacity after native hover settles: %s',
    async (mode) => {
      const page = await harness.browser.newPage();
      const errors: string[] = [];
      page.on('pageerror', (error) => errors.push(error.message));
      try {
        // Native bare :hover matching must use the standards-mode semantics
        // of the application, rather than about:blank's BackCompat behavior.
        await page.setContent('<!doctype html><html><head></head><body></body></html>');
        await page.addScriptTag({ content: harness.script });
        await page.mouse.move(600, 400);
        await page.evaluate(
          ({ artifact, mode }) => {
            // beforeAll installs these exact local exports in this browser realm.
            const fixtureWindow = window as unknown as SelectorOpacityWindow;
            const p = fixtureWindow.Closeout;
            let setups = 0;
            const C = p.adapt(
              p.define({
                name: 'closeout-selector-owned-opacity',
                setup(def) {
                  setups++;
                  def.feedback.style.use(p.tw('transition-opacity'));
                  const hovered = def.state.fromInteraction('hovered');
                  def.expose('hovered', hovered);
                  def.rule({
                    when: (w) => w.state(hovered).eq(true),
                    intent: (i) => i.feedback.style.use(p.tw('opacity-0')),
                  });
                  const decoration = def.feedback.style.declareDecoration();
                  return (r) => [r.decoration(decoration), r.slot()];
                },
              }),
              { shadow: { mode: 'open', presentation: 'split', styleArtifact: artifact } }
            );
            const host = new C();
            host.style.cssText =
              'position:fixed;left:20px;top:20px;display:block;width:200px;height:80px';
            const caller = document.createTextNode('Original caller');
            host.append(caller);
            document.body.append(host);
            const root = host.shadowRoot!;
            const surface = root.querySelector('[part="surface"]') as HTMLElement;
            const slot = surface.querySelector('slot')!;
            const decoration = surface.querySelector('[data-pui-owned-decoration]');
            // Private fields belong to the exact Adapter bundled by beforeAll.
            const owner = host as unknown as {
              _controller: object | null;
              _runtimeGeneration: number;
              _splitResources: object | null;
            };
            const controller = owner._controller;
            const generation = owner._runtimeGeneration;
            const resources = owner._splitResources;
            const identity = () => ({
              caller: caller.parentNode === host && slot.assignedNodes()[0] === caller,
              surface: root.querySelector('[part="surface"]') === surface,
              slot: surface.querySelector('slot') === slot,
              decoration:
                !!decoration && surface.querySelector('[data-pui-owned-decoration]') === decoration,
              controller: !!controller && owner._controller === controller,
              generation: owner._runtimeGeneration === generation,
              resources: !!resources && owner._splitResources === resources,
              setups,
            });
            const observer = new MutationObserver(() => {});
            observer.observe(host, { attributes: true });
            observer.observe(surface, { attributes: true });
            const foreign = new CSSStyleSheet();
            if (mode === 'foreign withdrawal') {
              foreign.replaceSync('[part="surface"] { opacity: 0 !important; }');
              root.adoptedStyleSheets = [...root.adoptedStyleSheets, foreign];
            }
            const fixture: SelectorOpacityFixture = {
              snapshot: () => ({
                compatMode: document.compatMode,
                opacity: getComputedStyle(surface).opacity,
                delay: getComputedStyle(surface).transitionDelay,
                hovered: host.matches(':hover'),
                qualifiedHovered: host.matches(
                  '[data-pui-split-root-style~="hover:opacity-0"]:hover'
                ),
                transitions: surface.getAnimations().length,
                tokens: surface.getAttribute('data-pui-style'),
                identity: identity(),
              }),
              leave: null,
              withdrawForeign() {
                // Same task: the pointer never enters and no owned selector changes.
                foreign.replaceSync('');
                sampleExit();
              },
              async dispose() {
                observer.disconnect();
                host.remove();
                for (let frame = 0; frame < 10 && root.childNodes.length; frame++) {
                  const nextFrame = Promise.withResolvers<void>();
                  requestAnimationFrame(() => nextFrame.resolve());
                  await nextFrame.promise;
                }
                return {
                  owned: p.ownsSplitZeroOpacity(surface),
                  surfaceConnected: surface.isConnected,
                  nodes: root.childNodes.length,
                  caller: host.firstChild === caller,
                };
              },
            };
            function sampleExit(event?: PointerEvent) {
              // Sample in the native input turn: no delay, pause, synthetic event,
              // projection write or injected animation time holds the zero phase.
              const opacity = getComputedStyle(surface).opacity;
              const transition = surface
                .getAnimations()
                .find(
                  (animation) =>
                    animation instanceof CSSTransition && animation.transitionProperty === 'opacity'
                );
              const frames = (transition?.effect as KeyframeEffect | null)?.getKeyframes();
              const exactTarget = (transition?.effect as KeyframeEffect | null)?.target === surface;
              const progress = transition?.effect?.getComputedTiming().progress;
              const projectionWrites = observer.takeRecords().length;
              if (mode === 'external concealment') {
                const external = new CSSStyleSheet();
                external.replaceSync(
                  '[part="surface"] { opacity: 0 !important; transition: none !important; }'
                );
                root.adoptedStyleSheets = [...root.adoptedStyleSheets, external];
              } else if (mode === 'another animation') {
                surface.animate([{ opacity: 0 }, { opacity: 0 }], {
                  duration: 1000,
                  fill: 'both',
                });
              }
              const update = () => {
                try {
                  host.update();
                  return null;
                } catch (error) {
                  return String(error);
                }
              };
              const updates = [update(), update()];
              fixture.leave = {
                trusted: event?.isTrusted ?? false,
                hovered: host.matches(':hover'),
                opacity,
                delay: getComputedStyle(surface).transitionDelay,
                projectionWrites,
                transition: !!transition,
                exactTarget,
                endpoints: [frames?.[0]?.opacity, frames?.at(-1)?.opacity],
                progress,
                concealedOpacity: getComputedStyle(surface).opacity,
                owned: p.ownsSplitZeroOpacity(surface),
                retainedTransition: !!transition && surface.getAnimations().includes(transition),
                otherOpacityAnimation: surface
                  .getAnimations()
                  .some(
                    (animation) =>
                      !(animation instanceof CSSTransition) &&
                      animation.effect instanceof KeyframeEffect &&
                      animation.effect.target === surface &&
                      animation.effect.getKeyframes().some((frame) => frame.opacity !== undefined)
                  ),
                updates,
                identity: identity(),
              };
            }
            host.addEventListener('pointerleave', sampleExit, { once: true });
            fixtureWindow.selectorOpacity = fixture;
          },
          {
            artifact: renderProtoShadowSplitStyleArtifact([
              'transition-opacity',
              'hover:opacity-0',
            ]),
            mode,
          }
        );
        const identity = {
          caller: true,
          surface: true,
          slot: true,
          decoration: true,
          controller: true,
          generation: true,
          resources: true,
          setups: 1,
        };
        const expectSnapshot = async (expected: unknown) => {
          let lastSnapshot: unknown;
          try {
            await expect
              .poll(async () => {
                lastSnapshot = await page.evaluate(() =>
                  (window as unknown as SelectorOpacityWindow).selectorOpacity.snapshot()
                );
                return lastSnapshot;
              })
              .toEqual(expected);
          } catch (cause) {
            throw new Error(
              `Selector opacity ${mode}: last native snapshot ${JSON.stringify(lastSnapshot)}`,
              { cause }
            );
          }
        };
        if (mode !== 'foreign withdrawal') await page.mouse.move(30, 30);
        await expectSnapshot({
          compatMode: 'CSS1Compat',
          opacity: '0',
          delay: '0s',
          hovered: mode !== 'foreign withdrawal',
          transitions: 0,
          qualifiedHovered: mode !== 'foreign withdrawal',
          tokens: 'transition-opacity hover:opacity-0',
          identity,
        });
        if (mode === 'foreign withdrawal') {
          await page.evaluate(() =>
            (window as unknown as SelectorOpacityWindow).selectorOpacity.withdrawForeign()
          );
        } else await page.mouse.move(600, 400);
        const leave = await page.evaluate(
          () => (window as unknown as SelectorOpacityWindow).selectorOpacity.leave
        );
        expect(leave, `Native exit observation: ${JSON.stringify(leave)}`).toMatchObject({
          trusted: mode !== 'foreign withdrawal',
          hovered: false,
          opacity: '0',
          projectionWrites: 0,
          transition: true,
          exactTarget: true,
          endpoints: ['0', '1'],
          progress: 0,
          identity,
          owned: mode === 'native',
          retainedTransition: mode !== 'external concealment',
          otherOpacityAnimation: mode === 'another animation',
          concealedOpacity: '0',
          updates:
            mode === 'native'
              ? [null, null]
              : [
                  expect.stringMatching(/decoration physical blueprint changed/),
                  expect.stringMatching(/decoration physical blueprint changed/),
                ],
        });
        expect(leave?.delay).toBe('0s');
        if (mode === 'native') {
          await expectSnapshot({
            compatMode: 'CSS1Compat',
            qualifiedHovered: false,
            opacity: '1',
            delay: '0s',
            hovered: false,
            transitions: 0,
            tokens: 'transition-opacity hover:opacity-0',
            identity,
          });
        }
        expect(
          await page.evaluate(() =>
            (window as unknown as SelectorOpacityWindow).selectorOpacity.dispose()
          )
        ).toEqual({ owned: false, surfaceConnected: false, nodes: 0, caller: true });
        expect(errors).toEqual([]);
      } finally {
        await page.close();
      }
    }
  );

  it('retains owned split Root opacity during its CSS transition out of zero', async () => {
    const page = await harness.browser.newPage();
    try {
      await page.addScriptTag({ content: harness.script });
      const result = await page.evaluate(
        async (artifact) => {
          const p = (window as any).Closeout;
          const Prototype = p.define({
            name: 'closeout-owned-split-opacity',
            setup(def: any) {
              const visible = def.state.bool('visible', false);
              def.feedback.style.use(p.tw('opacity-0 transition-opacity'));
              def.rule({
                when: (w: any) => w.state(visible).eq(true),
                intent: (i: any) => i.feedback.style.use(p.tw('opacity-100')),
              });
              def.event.on('host:click', () => visible.set(true));
              const decoration = def.feedback.style.declareDecoration();
              return (r: any) => [r.decoration(decoration), r.slot()];
            },
          });
          const Component = p.adapt(Prototype, {
            shadow: { mode: 'open', presentation: 'split', styleArtifact: artifact },
          });
          const host = new Component();
          const caller = document.createTextNode('Caller');
          host.append(caller);
          document.body.append(host);
          const surface = host.shadowRoot.querySelector('[part="surface"]');
          const slot = surface.querySelector('slot');
          // Hold the real transition's zero phase for the synchronous update.
          surface.style.transitionDelay = '1s';
          const initialOpacity = getComputedStyle(surface).opacity;
          host.click();
          await Promise.resolve();
          const duringOpacity = getComputedStyle(surface).opacity;
          const transition = surface
            .getAnimations()
            .find(
              (animation: Animation) =>
                animation instanceof CSSTransition && animation.transitionProperty === 'opacity'
            );
          function update() {
            try {
              host.update();
              return null;
            } catch (error) {
              return String(error);
            }
          }
          const during = {
            opacity: duringOpacity,
            tokens: surface.getAttribute('data-pui-style'),
            transitioning: !!transition,
            error: update(),
            sameCaller: slot.assignedNodes()[0] === caller,
          };
          transition?.finish();
          const settledOpacity = getComputedStyle(surface).opacity;
          const settledError = update();
          const external = document.createElement('style');
          external.textContent =
            '[part="surface"] { opacity: 0 !important; transition: none !important; }';
          host.shadowRoot.append(external);
          const externalOpacity = getComputedStyle(surface).opacity;
          return {
            initialOpacity,
            during,
            settledOpacity,
            settledError,
            externalOpacity,
            externalError: update(),
          };
        },
        renderProtoShadowSplitStyleArtifact(['opacity-0', 'opacity-100', 'transition-opacity'])
      );
      expect(result.initialOpacity).toBe('0');
      expect(result.during).toEqual({
        opacity: '0',
        tokens: expect.stringContaining('opacity-100'),
        transitioning: true,
        error: null,
        sameCaller: true,
      });
      expect(result.settledOpacity).toBe('1');
      expect(result.settledError).toBeNull();
      expect(result.externalOpacity).toBe('0');
      expect(result.externalError).toMatch(/decoration physical blueprint changed/);
    } finally {
      await page.close();
    }
  });

  it.each(['finish', 'external replacement'] as const)(
    'retains owned split Root opacity when a Rule withdraws its last opacity token: %s',
    async (closeout) => {
      const page = await harness.browser.newPage();
      const errors: string[] = [];
      page.on('pageerror', (error) => errors.push(error.message));
      try {
        await page.addScriptTag({ content: harness.script });
        const result = await page.evaluate(
          async ({ artifact, closeout }) => {
            // beforeAll injects these exact local exports into this browser realm.
            const fixture = window as unknown as {
              Closeout: {
                adapt: typeof AdaptToWebComponent;
                define: typeof definePrototype;
                tw: typeof tw;
                ownsSplitZeroOpacity: typeof hasOwnedSplitZeroOpacity;
              };
            };
            const p = fixture.Closeout;
            let setups = 0;
            const Component = p.adapt(
              p.define({
                name: 'closeout-owned-split-opacity-withdrawal',
                setup(def) {
                  setups++;
                  const concealed = def.state.bool('concealed', false);
                  def.feedback.style.use(p.tw('transition-opacity'));
                  def.rule({
                    when: (w) => w.state(concealed).eq(true),
                    intent: (i) => i.feedback.style.use(p.tw('opacity-0')),
                  });
                  let nextConcealed = true;
                  def.event.on('host:click', () => {
                    concealed.set(nextConcealed);
                    nextConcealed = !nextConcealed;
                  });
                  const decoration = def.feedback.style.declareDecoration();
                  return (r) => [r.decoration(decoration), r.slot()];
                },
              }),
              { shadow: { mode: 'open', presentation: 'split', styleArtifact: artifact } }
            );
            const host = new Component();
            // These private owner fields come from the exact locally bundled Adapter.
            const owner = host as unknown as {
              _controller: object | null;
              _runtimeGeneration: number;
              _splitResources: object | null;
            };
            const caller = document.createTextNode('Original caller');
            host.append(caller);
            document.body.append(host);
            const root = host.shadowRoot!;
            const surface = root.querySelector<HTMLElement>('[part="surface"]')!;
            const slot = surface.querySelector('slot')!;
            const decoration = surface.querySelector('[data-pui-owned-decoration]');
            const controller = owner._controller;
            const generation = owner._runtimeGeneration;
            const resources = owner._splitResources;
            const identity = () => ({
              caller: caller.parentNode === host && slot.assignedNodes()[0] === caller,
              surface: root.querySelector('[part="surface"]') === surface,
              slot: surface.querySelector('slot') === slot,
              decoration: surface.querySelector('[data-pui-owned-decoration]') === decoration,
              controller: owner._controller === controller,
              generation: owner._runtimeGeneration === generation,
              resources: owner._splitResources === resources,
              setups,
            });
            function update() {
              try {
                host.update();
                return null;
              } catch (error) {
                return String(error);
              }
            }
            const acquired = !!controller && !!resources && !!decoration;
            // Apply the Rule on a live surface, then settle its native entry transition.
            const beforeRuleOpacity = getComputedStyle(surface).opacity;
            host.click();
            await Promise.resolve();
            const ruleTokens = surface.getAttribute('data-pui-style');
            const findOpacityTransition = () =>
              surface
                .getAnimations()
                .find(
                  (animation: Animation) =>
                    animation instanceof CSSTransition && animation.transitionProperty === 'opacity'
                );
            findOpacityTransition()?.finish();
            const initialOpacity = getComputedStyle(surface).opacity;
            // Native CSS delay holds the withdrawal's actual zero phase.
            surface.style.transitionDelay = '1s';
            host.click();
            await Promise.resolve();
            const duringOpacity = getComputedStyle(surface).opacity;
            const transition = findOpacityTransition();
            const during = {
              opacity: duringOpacity,
              tokens: surface.getAttribute('data-pui-style'),
              transitioning: !!transition,
              owned: p.ownsSplitZeroOpacity(surface),
              errors: [update(), update()],
              retainedTransition: !!transition && surface.getAnimations().includes(transition),
              identity: identity(),
            };
            let settled: { opacity: string; error: string | null; owned: boolean } | null = null;
            if (closeout === 'finish') {
              transition?.finish();
              settled = {
                opacity: getComputedStyle(surface).opacity,
                error: update(),
                owned: p.ownsSplitZeroOpacity(surface),
              };
            }
            const external = new CSSStyleSheet();
            external.replaceSync(
              '[part="surface"] { opacity: 0 !important; transition: none !important; }'
            );
            root.adoptedStyleSheets = [...root.adoptedStyleSheets, external];
            const replaced = {
              opacity: getComputedStyle(surface).opacity,
              owned: p.ownsSplitZeroOpacity(surface),
              error: update(),
              retainedTransition: !!transition && surface.getAnimations().includes(transition),
              identity: identity(),
            };
            host.remove();
            // Deliver the existing asynchronous terminal teardown, bounded by frames.
            for (let frame = 0; frame < 10 && root.childNodes.length; frame++) {
              const nextFrame = Promise.withResolvers<void>();
              requestAnimationFrame(() => nextFrame.resolve());
              await nextFrame.promise;
            }
            return {
              acquired,
              beforeRuleOpacity,
              ruleTokens,
              initialOpacity,
              during,
              settled,
              replaced,
              cleanup: {
                owned: p.ownsSplitZeroOpacity(surface),
                surfaceConnected: surface.isConnected,
                nodes: root.childNodes.length,
                rootTokens: host.hasAttribute('data-pui-split-root-style'),
                surfaceTokens: surface.hasAttribute('data-pui-style'),
                caller: host.firstChild === caller,
              },
            };
          },
          {
            artifact: renderProtoShadowSplitStyleArtifact(['opacity-0', 'transition-opacity']),
            closeout,
          }
        );
        const originalIdentity = {
          caller: true,
          surface: true,
          slot: true,
          decoration: true,
          controller: true,
          generation: true,
          resources: true,
          setups: 1,
        };
        expect(result.acquired).toBe(true);
        expect(result.beforeRuleOpacity).toBe('1');
        expect(result.ruleTokens?.split(/\s+/u)).toContain('opacity-0');
        expect(result.initialOpacity).toBe('0');
        expect(result.during).toEqual({
          opacity: '0',
          tokens: 'transition-opacity',
          transitioning: true,
          owned: true,
          errors: [null, null],
          retainedTransition: true,
          identity: originalIdentity,
        });
        expect(result.settled).toEqual(
          closeout === 'finish' ? { opacity: '1', error: null, owned: false } : null
        );
        expect(result.replaced).toEqual({
          opacity: '0',
          owned: false,
          error: expect.stringMatching(/decoration physical blueprint changed/),
          retainedTransition: false,
          identity: originalIdentity,
        });
        expect(result.cleanup).toEqual({
          owned: false,
          surfaceConnected: false,
          nodes: 0,
          rootTokens: false,
          surfaceTokens: false,
          caller: true,
        });
        expect(errors).toEqual([]);
      } finally {
        await page.close();
      }
    }
  );

  it.each([
    ['shadcn', SHADCN_STYLE_TOKENS],
    ['brutalist', BRUTALIST_STYLE_TOKENS],
  ] as const)(
    'styles a Template descendant from the %s preset Shadow closure',
    async (_name, tokens) => {
      const page = await harness.browser.newPage();
      try {
        const display = await page.evaluate((artifact) => {
          const host = document.createElement('div');
          const root = host.attachShadow({ mode: 'open' });
          const style = document.createElement('style');
          style.textContent = artifact.cssText;
          const descendant = document.createElement('span');
          descendant.setAttribute('data-pui-style', 'block');
          root.append(style, descendant);
          document.body.append(host);
          return getComputedStyle(descendant).display;
        }, renderProtoShadowSplitStyleArtifact(tokens));
        expect(display).toBe('block');
      } finally {
        await page.close();
      }
    }
  );

  it.each(['single', 'multiline'] as const)(
    'initially absent %s editor acquires no view lease',
    async (lineMode) => {
      const page = await harness.browser.newPage();
      try {
        await page.addScriptTag({ content: harness.script });
        const result = await page.evaluate(
          async ({ lineMode, artifact }) => {
            const p = (window as any).Closeout;
            let run: any;
            let mounts = 0;
            const C = p.adapt(
              p.define({
                name: 'closeout-absent-editor',
                modules: [
                  p.declareTextControl({ content: 'plain-text', engine: 'host', lineMode }),
                ],
                setup(def: any) {
                  const control = p.asTextControl();
                  def.lifecycle.onCreated((r: any) => {
                    run = r;
                    control.sync({ valueMode: 'uncontrolled', defaultValue: 'retained' });
                    r.lifecycle.setPresent(false);
                  });
                  def.lifecycle.onMounted(() => {
                    mounts++;
                  });
                  def.expose('show', () => run.lifecycle.setPresent(true));
                  return () => null;
                },
              }),
              { shadow: { mode: 'open', presentation: 'split', styleArtifact: artifact } }
            );
            const outer = document.createElement('div');
            const host = new C();
            outer.attachShadow({ mode: 'open' }).append(host);
            document.body.append(outer);
            const absent = {
              mounts,
              editors: host.shadowRoot.querySelectorAll('input,textarea').length,
            };
            host.getExposes().show();
            await new Promise((r) => setTimeout(r, 30));
            const editor = host.shadowRoot.querySelector('input,textarea');
            editor.focus();
            return {
              absent,
              mounts,
              value: editor.value,
              visible: editor.getBoundingClientRect().height > 0,
              focused: host.shadowRoot.activeElement === editor,
            };
          },
          { lineMode, artifact: renderProtoShadowSplitStyleArtifact([]) }
        );
        expect(result).toEqual({
          absent: { mounts: 0, editors: 0 },
          mounts: 1,
          value: 'retained',
          visible: true,
          focused: true,
        });
      } finally {
        await page.close();
      }
    }
  );

  it('preserves the caller transition across first split paint, rollback, and release', async () => {
    const page = await harness.browser.newPage();
    try {
      await page.addScriptTag({ content: harness.script });
      const results = await page.evaluate(
        (artifact) => {
          const p = (window as any).Closeout;
          class CallerTransitionHost extends HTMLElement {
            static observedAttributes = ['data-pui-split-root-style'];
            attributeChangedCallback(_name: string, before: string | null, next: string | null) {
              if (before === null && next !== null)
                this.shadowRoot!.querySelector('div')!.style.setProperty(
                  'transition-property',
                  'transform'
                );
            }
          }
          customElements.define('x-split-reentrant-transition', CallerTransitionHost);
          return ['normal', 'rollback', 'reentrant'].map((mode) => {
            const host = document.createElement(
              mode === 'reentrant' ? 'x-split-reentrant-transition' : 'x-split-caller-transition'
            );
            const root = host.attachShadow({ mode: 'open' });
            const sheet = document.createElement('style');
            sheet.textContent = artifact.cssText;
            const surface = document.createElement('div');
            surface.textContent = 'Caller';
            surface.style.setProperty('transition', 'opacity 10s linear', 'important');
            surface.setAttribute('data-pui-style', 'consumer');
            root.append(sheet, surface);
            document.body.append(host);
            const effects = p.createSplitEffects({
              host,
              surface,
              artifact,
              prototypeName: 'caller-transition',
            });
            const style = () => ({
              property: surface.style.getPropertyValue('transition-property'),
              priority: surface.style.getPropertyPriority('transition-property'),
              duration: surface.style.getPropertyValue('transition-duration'),
            });
            const markers = () => ({
              host: host.hasAttribute('data-pui-split-root-style'),
              surface: surface.hasAttribute('data-pui-split-surface'),
              tokens: surface.getAttribute('data-pui-style'),
            });
            const before = style();
            const paint = (tokens: string[]) => {
              effects.queueStyle(
                p.createRootStyleEffect(
                  tokens.map((token) => p.resolveRootStyleEntry(token, 'setup'))
                )
              );
              effects.requestFlush();
            };
            const hidden = ['block', 'opacity-0', 'transition-opacity'];
            let rollback: {
              original: boolean;
              style: ReturnType<typeof style>;
              markers: ReturnType<typeof markers>;
            } | null = null;
            if (mode === 'rollback') {
              const set = surface.setAttribute.bind(surface);
              const failure = new Error('injected first publication failure');
              let thrown = false;
              surface.setAttribute = (name, value) => {
                set(name, value);
                if (name === 'data-pui-style' && !thrown) {
                  thrown = true;
                  throw failure;
                }
              };
              try {
                paint(hidden);
              } catch (error) {
                rollback = { original: error === failure, style: style(), markers: markers() };
              } finally {
                surface.setAttribute = set;
              }
            }
            paint(hidden);
            const initial = {
              style: style(),
              opacity: getComputedStyle(surface).opacity,
              transitions: surface.getAnimations().length,
            };
            paint(['block', 'opacity-100', 'transition-opacity']);
            // Fetching the live opacity also starts the CSS transition if it
            // was generated by this publication, rather than fabricating it.
            void getComputedStyle(surface).opacity;
            const animated = surface
              .getAnimations()
              .some(
                (animation) =>
                  animation instanceof CSSTransition && animation.transitionProperty === 'opacity'
              );
            effects.dispose();
            const released = { style: style(), markers: markers() };
            host.remove();
            return { before, rollback, initial, animated, released };
          });
        },
        renderProtoShadowSplitStyleArtifact([
          'block',
          'opacity-0',
          'opacity-100',
          'transition-opacity',
        ])
      );
      for (const [index, result] of results.entries()) {
        expect(result.before).toEqual({
          property: 'opacity',
          priority: 'important',
          duration: '10s',
        });
        expect(result.rollback).toEqual(
          index === 1
            ? {
                original: true,
                style: result.before,
                markers: { host: false, surface: false, tokens: 'consumer' },
              }
            : null
        );
        const callerStyle =
          index === 2 ? { property: 'transform', priority: '', duration: '10s' } : result.before;
        expect(result.initial).toEqual({ style: callerStyle, opacity: '0', transitions: 0 });
        expect(result.animated).toBe(index !== 2);
        expect(result.released).toEqual({
          style: callerStyle,
          markers: { host: false, surface: false, tokens: 'consumer' },
        });
      }
    } finally {
      await page.close();
    }
  });

  it('rejects conditional composite display before native split targets diverge', async () => {
    const page = await harness.browser.newPage();
    try {
      await page.addScriptTag({ content: harness.script });
      const result = await page.evaluate(
        (artifact) => {
          const p = (window as any).Closeout;
          const host = document.createElement('x-conditional-composite-split');
          const root = host.attachShadow({ mode: 'open' });
          const style = document.createElement('style');
          style.textContent = artifact.cssText;
          const surface = document.createElement('div');
          root.append(style, surface);
          document.body.append(host);
          const effects = p.createSplitEffects({
            host,
            surface,
            artifact,
            prototypeName: 'conditional-composite',
          });
          effects.queueStyle(p.createRootStyleEffect([p.resolveRootStyleEntry('block', 'setup')]));
          effects.requestFlush();
          const snapshot = () => ({
            root: host.getAttribute('data-pui-split-root-style'),
            surface: surface.getAttribute('data-pui-style'),
            hostDisplay: getComputedStyle(host).display,
            surfaceDisplay: getComputedStyle(surface).display,
          });
          const before = snapshot();
          let error: string | null = null;
          try {
            effects.queueStyle(p.lowerRootStyleTokens(['inline-flex'], 'data-[open]'));
            effects.requestFlush();
          } catch (caught) {
            error = String(caught);
          }
          const after = snapshot();
          effects.dispose();
          return { before, after, error };
        },
        renderProtoShadowSplitStyleArtifact(['block', 'inline-flex', 'data-[open]:inline-flex'])
      );
      expect(result.error).toMatch(/conditional-composite/);
      expect(result.after).toEqual(result.before);
      expect(result.before).toEqual({
        root: 'block',
        surface: 'block',
        hostDisplay: 'grid',
        surfaceDisplay: 'block',
      });
    } finally {
      await page.close();
    }
  });

  it('preserves logical split padding axes in a vertical writing mode', async () => {
    const page = await harness.browser.newPage();
    try {
      await page.addScriptTag({ content: harness.script });
      const result = await page.evaluate(
        ({ artifact, documentCss }) => {
          const p = (window as any).Closeout;
          const documentStyle = document.createElement('style');
          documentStyle.textContent = documentCss;
          document.head.append(documentStyle);
          const carrier = document.createElement('div');
          carrier.style.writingMode = 'vertical-rl';
          const reference = document.createElement('div');
          reference.textContent = 'Logical';
          reference.setAttribute('data-pui-style', 'inline-flex border px-2 py-1');
          const host = document.createElement('x-writing-mode-split');
          const root = host.attachShadow({ mode: 'open' });
          const shadowStyle = document.createElement('style');
          shadowStyle.textContent = artifact.cssText;
          const surface = document.createElement('div');
          surface.textContent = 'Logical';
          root.append(shadowStyle, surface);
          carrier.append(reference, host);
          document.body.append(carrier);
          const effects = p.createSplitEffects({
            host,
            surface,
            artifact,
            prototypeName: 'writing',
          });
          const tokens = ['inline-flex', 'border', 'px-2', 'py-1'];
          effects.queueStyle(
            p.createRootStyleEffect(
              tokens.map((token: string) => p.resolveRootStyleEntry(token, 'setup'))
            )
          );
          effects.requestFlush();
          const rect = (element: Element) => {
            const box = element.getBoundingClientRect();
            return { width: box.width, height: box.height };
          };
          const hostStyle = getComputedStyle(host);
          const surfaceStyle = getComputedStyle(surface);
          const geometry = { reference: rect(reference), host: rect(host), surface: rect(surface) };
          const modes = [getComputedStyle(host).writingMode, getComputedStyle(surface).writingMode];
          const metrics = {
            host: [
              hostStyle.paddingTop,
              hostStyle.paddingRight,
              hostStyle.paddingBottom,
              hostStyle.paddingLeft,
            ],
            surface: [
              surfaceStyle.marginTop,
              surfaceStyle.marginRight,
              surfaceStyle.marginBottom,
              surfaceStyle.marginLeft,
            ],
          };
          effects.dispose();
          return { geometry, modes, metrics };
        },
        {
          artifact: renderProtoShadowSplitStyleArtifact(['inline-flex', 'border', 'px-2', 'py-1']),
          documentCss: renderProtoStyleTokenCss(['inline-flex', 'border', 'px-2', 'py-1']),
        }
      );
      expect(result.modes).toEqual(['vertical-rl', 'vertical-rl']);
      expect(result.metrics).toEqual({
        host: ['8px', '4px', '8px', '4px'],
        surface: ['-9px', '-5px', '-9px', '-5px'],
      });
      expect(result.geometry.host).toEqual(result.geometry.reference);
      expect(result.geometry.surface).toEqual(result.geometry.reference);
    } finally {
      await page.close();
    }
  });

  it('compensates logical padding with asymmetric physical side borders in LTR and RTL', async () => {
    const cases = [
      {
        name: 'ltr ps-2 + border-l-2',
        dir: 'ltr',
        dirOnHost: false,
        tokens: ['inline-flex', 'ps-2', 'border-l-2'],
        expectedMargins: ['0px', '0px', '0px', '-10px'],
      },
      {
        name: 'ltr pe-2 + border-r',
        dir: 'ltr',
        dirOnHost: false,
        tokens: ['inline-flex', 'pe-2', 'border-r'],
        expectedMargins: ['0px', '-9px', '0px', '0px'],
      },
      {
        name: 'rtl (ancestor) ps-2 + border-r',
        dir: 'rtl',
        dirOnHost: false,
        tokens: ['inline-flex', 'ps-2', 'border-r'],
        expectedMargins: ['0px', '-9px', '0px', '0px'],
      },
      {
        name: 'rtl (host) ps-2 + border-l-2',
        dir: 'rtl',
        dirOnHost: true,
        tokens: ['inline-flex', 'ps-2', 'border-l-2'],
        expectedMargins: ['0px', '-8px', '0px', '-2px'],
      },
      {
        name: 'rtl (ancestor) pe-2 + border-l-2',
        dir: 'rtl',
        dirOnHost: false,
        tokens: ['inline-flex', 'pe-2', 'border-l-2'],
        expectedMargins: ['0px', '0px', '0px', '-10px'],
      },
      {
        name: 'ltr px-2 + border-l-2',
        dir: 'ltr',
        dirOnHost: false,
        tokens: ['inline-flex', 'px-2', 'border-l-2'],
        expectedMargins: ['0px', '-8px', '0px', '-10px'],
      },
      {
        name: 'rtl px-2 + border-l-2',
        dir: 'rtl',
        dirOnHost: false,
        tokens: ['inline-flex', 'px-2', 'border-l-2'],
        expectedMargins: ['0px', '-8px', '0px', '-10px'],
      },
      {
        name: 'ltr py-2 + border-t-2',
        dir: 'ltr',
        dirOnHost: false,
        tokens: ['inline-flex', 'py-2', 'border-t-2'],
        expectedMargins: ['-10px', '0px', '-8px', '0px'],
      },
      {
        name: 'ltr border-2 + border-b-0 + py-2',
        dir: 'ltr',
        dirOnHost: false,
        tokens: ['inline-flex', 'border-2', 'border-b-0', 'py-2'],
        expectedMargins: ['-10px', '-2px', '-8px', '-2px'],
      },
    ] as const;

    const allTokens = [...new Set(cases.flatMap((entry) => entry.tokens))];
    const artifact = renderProtoShadowSplitStyleArtifact(allTokens);
    const documentCss = renderProtoStyleTokenCss(allTokens);

    const page = await harness.browser.newPage();
    try {
      await page.addScriptTag({ content: harness.script });
      const results = await page.evaluate(
        ({ artifact, documentCss, cases }) => {
          const p = (window as any).Closeout;
          const documentStyle = document.createElement('style');
          documentStyle.textContent = documentCss;
          document.head.append(documentStyle);
          return cases.map((entry, index) => {
            const carrier = document.createElement('div');
            if (!entry.dirOnHost) carrier.dir = entry.dir;
            const reference = document.createElement('div');
            if (entry.dirOnHost) reference.dir = entry.dir;
            reference.textContent = 'Box';
            reference.setAttribute('data-pui-style', entry.tokens.join(' '));
            const host = document.createElement(`x-logical-border-${index}`);
            if (entry.dirOnHost) host.dir = entry.dir;
            const root = host.attachShadow({ mode: 'open' });
            const shadowStyle = document.createElement('style');
            shadowStyle.textContent = artifact.cssText;
            const surface = document.createElement('div');
            surface.textContent = 'Box';
            root.append(shadowStyle, surface);
            carrier.append(reference, host);
            document.body.append(carrier);
            const effects = p.createSplitEffects({
              host,
              surface,
              artifact,
              prototypeName: `logical-border-${index}`,
            });
            effects.queueStyle(
              p.createRootStyleEffect(
                entry.tokens.map((token: string) => p.resolveRootStyleEntry(token, 'setup'))
              )
            );
            effects.requestFlush();
            const refBox = reference.getBoundingClientRect();
            const hostBox = host.getBoundingClientRect();
            const surfaceBox = surface.getBoundingClientRect();
            const surfaceStyle = getComputedStyle(surface);
            const output = {
              name: entry.name,
              insets: {
                top: Math.round((surfaceBox.top - hostBox.top) * 100) / 100,
                right: Math.round((hostBox.right - surfaceBox.right) * 100) / 100,
                bottom: Math.round((hostBox.bottom - surfaceBox.bottom) * 100) / 100,
                left: Math.round((surfaceBox.left - hostBox.left) * 100) / 100,
              },
              hostSize: { width: hostBox.width, height: hostBox.height },
              surfaceSize: { width: surfaceBox.width, height: surfaceBox.height },
              referenceSize: { width: refBox.width, height: refBox.height },
              margins: [
                surfaceStyle.marginTop,
                surfaceStyle.marginRight,
                surfaceStyle.marginBottom,
                surfaceStyle.marginLeft,
              ],
            };
            effects.dispose();
            carrier.remove();
            return output;
          });
        },
        { artifact, documentCss, cases }
      );

      for (let i = 0; i < cases.length; i++) {
        expect(results[i]!.insets, cases[i]!.name).toEqual({
          top: 0,
          right: 0,
          bottom: 0,
          left: 0,
        });
        expect(results[i]!.hostSize, cases[i]!.name).toEqual(results[i]!.referenceSize);
        expect(results[i]!.surfaceSize, cases[i]!.name).toEqual(results[i]!.referenceSize);
        expect(results[i]!.margins, cases[i]!.name).toEqual([...cases[i]!.expectedMargins]);
      }
    } finally {
      await page.close();
    }
  });

  it('applies conditional native text padding only to the editor surface', async () => {
    const page = await harness.browser.newPage();
    try {
      const result = await page.evaluate(
        (artifact) => {
          const host = document.createElement('x-native-padding-split');
          host.setAttribute('data-pui-split-root-style', 'data-[invalid]:p-4');
          host.setAttribute('data-pui-split-text-control', '');
          host.setAttribute('data-invalid', '');
          const root = host.attachShadow({ mode: 'open' });
          const style = document.createElement('style');
          style.textContent = artifact.cssText;
          const input = document.createElement('input');
          input.setAttribute('data-pui-split-surface', '');
          input.setAttribute('data-pui-style', 'data-[invalid]:p-4');
          root.append(style, input);
          document.body.append(host);
          const hostStyle = getComputedStyle(host);
          const inputStyle = getComputedStyle(input);
          return {
            hostPadding: [
              hostStyle.paddingTop,
              hostStyle.paddingRight,
              hostStyle.paddingBottom,
              hostStyle.paddingLeft,
            ],
            inputPadding: [
              inputStyle.paddingTop,
              inputStyle.paddingRight,
              inputStyle.paddingBottom,
              inputStyle.paddingLeft,
            ],
          };
        },
        renderProtoShadowSplitStyleArtifact(['data-[invalid]:p-4'])
      );
      expect(result).toEqual({
        hostPadding: ['0px', '0px', '0px', '0px'],
        inputPadding: ['16px', '16px', '16px', '16px'],
      });
    } finally {
      await page.close();
    }
  });
});
