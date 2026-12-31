// Official parts run on every Web target and in the React Adapter. After each step the DOM, the
// exposed state and the events of a compiled part must equal those of the Adapter. `has`, `lacks`
// and `is` name what a step changes, so a step that changes nothing cannot pass.
import assert from 'node:assert/strict';
import path from 'node:path';
import test from 'node:test';
import { createControlLabelRef, createLabelParticipant } from '../src/support/control-label.ts';
import { dispatchPointer, dispatchPressCommit } from './fixtures/dom-gestures.mjs';
import {
  adaptParts,
  createParts,
  loadCompiled,
  mount,
  openDom,
  partFile,
  webEmitters,
} from './fixtures/web-hosts.mjs';

const { window, prefer, resetPreferences } = openDom();
test.after(() => window.happyDOM.close());

const all = ['react', 'vue3', 'vue2', 'web-components'];
const frameworks = ['react', 'vue3', 'vue2'];
const decodes = [];
window.HTMLImageElement.prototype.decode = () =>
  new Promise((resolve, reject) => decodes.push({ resolve, reject }));

// Steps. `on` is the root element of the part that acts. `assign` sets the props of a Web
// Component as properties of its element.
const hover = { act: (on) => dispatchPointer(on, 'pointerenter') };
const down = { act: (on) => dispatchPointer(on, 'pointerdown') };
const press = { act: dispatchPressCommit };
const leave = { act: (on) => dispatchPointer(on, 'pointerleave') };
const decoded = { act: () => decodes.splice(0).forEach((request) => request.resolve()) };
const failed = { act: () => decodes.splice(0).forEach((r) => r.reject(new Error('decode'))) };
/** Focuses the part, then sends a Space key that the part has to keep from the page. */
const space = {
  act(on) {
    on.focus();
    const init = { key: ' ', code: 'Space', bubbles: true, cancelable: true };
    const event = new window.KeyboardEvent('keydown', init);
    on.dispatchEvent(event);
    assert.equal(event.defaultPrevented, true, 'Space does not scroll the page');
    on.dispatchEvent(new window.KeyboardEvent('keyup', init));
  },
};
/** Focuses the part, as the Tab key that reaches its tab stop does. */
const focus = { act: (on) => on.focus() };
/** A pointer press that moves focus to the part first, as a browser does. */
const click = {
  act(on) {
    on.focus();
    dispatchPressCommit(on);
  },
};
/** Sends a key to the focused part. A browser composes a key event, so it crosses a shadow root. */
const key = (name) => ({
  act(on) {
    const init = { key: name, bubbles: true, cancelable: true, composed: true };
    on.dispatchEvent(new window.KeyboardEvent('keydown', init));
    on.dispatchEvent(new window.KeyboardEvent('keyup', init));
  },
});
const { classList } = window.document.documentElement;
const darkClass = { act: () => classList.add('dark') };
const noDarkClass = { act: () => classList.remove('dark') };
const preferring = (values) => ({ act: () => prefer(values) });
const noPreference = {
  'prefers-reduced-motion': 'no-preference',
  'prefers-reduced-transparency': 'no-preference',
  'prefers-contrast': 'no-preference',
  'forced-colors': 'none',
};

const text = (extra = {}) => ({ children: ['Text'], ...extra });
const liveRegion = [
  { is: { role: 'status', 'aria-live': 'polite', 'aria-atomic': 'true', tabindex: null } },
  {
    props: { politeness: 'assertive', atomic: false },
    assign: true,
    is: { role: 'alert', 'aria-live': 'assertive', 'aria-atomic': 'false' },
  },
  { props: { politeness: 'polite', atomic: true }, is: { role: 'status' } },
  { props: { politeness: 'assertive' }, is: { role: 'alert', 'aria-atomic': 'true' } },
  { props: {}, is: { role: 'status', 'aria-live': 'polite', 'aria-atomic': 'true' } },
];
/** For a part whose root is an element, with the tokens of its library. */
const elementLiveRegion = (has) => [
  { ...liveRegion[0], has, is: { ...liveRegion[0].is, tag: 'div' } },
  ...liveRegion.slice(1),
];
const separator = (horizontal, vertical) => [
  {
    has: [horizontal],
    is: { role: null, 'aria-hidden': 'true', 'aria-orientation': null, hidden: null },
  },
  {
    props: { decorative: false, orientation: 'vertical' },
    has: [vertical],
    lacks: [horizontal],
    is: { role: 'separator', 'aria-hidden': 'false', 'aria-orientation': 'vertical' },
  },
  { props: { decorative: false, orientation: 'horizontal' }, has: [horizontal] },
  { props: { decorative: true, orientation: 'horizontal' }, is: { role: null } },
];
const scrollbar = (vertical, horizontal, { has = [], ...corner } = {}) =>
  text({
    steps: [
      {
        props: { orientation: 'vertical' },
        has: [...has, ...vertical],
        lacks: horizontal,
        is: corner.vertical,
      },
      {
        props: { orientation: 'horizontal' },
        has: horizontal,
        lacks: vertical,
        is: corner.horizontal,
      },
    ],
  });
const slotRoot = (steps) => ({ targets: ['web-components'], steps });
const image = (props) => ({ source: 'image:a', alternativeText: 'Photo', ...props });

/** @type {Record<string, { targets?: string[], events?: string[], children?: string[], steps: object[] }>} */
const parts = {
  'base/button/button': text({
    events: ['click'],
    steps: [
      {
        props: { disabled: false },
        has: ['select-none'],
        is: { role: 'button', 'aria-disabled': 'false' },
      },
      { ...hover, state: { hovered: true } },
      { ...down, state: { pressed: true } },
      { ...press, state: { pressed: false }, events: 1 },
      { ...space, state: { focused: true }, events: 1 },
      { props: { disabled: true }, is: { 'aria-disabled': 'true' }, state: { hovered: false } },
      { ...press, events: 0 },
      { props: { disabled: false }, is: { 'aria-disabled': 'false' }, state: { focused: false } },
    ],
  }),
  'base/button/focus-retained-visibility': text({
    events: ['click'],
    steps: [
      { has: ['hidden'], state: { focused: false }, is: { role: 'button' } },
      { props: { requestedVisible: true }, lacks: ['hidden'], state: { focused: false } },
      { ...space, state: { focused: true }, events: 1 },
      { props: { requestedVisible: false }, lacks: ['hidden'], state: { focused: true } },
      { act: (on) => on.blur(), has: ['hidden'], state: { focused: false } },
      { props: { requestedVisible: true }, lacks: ['hidden'] },
      { act: (on) => on.focus(), state: { focused: true } },
      { act: (on) => on.blur(), lacks: ['hidden'], state: { focused: false } },
      { props: { requestedVisible: true, disabled: true }, is: { 'aria-disabled': 'true' } },
      { ...press, events: 0 },
      { props: {}, has: ['hidden'] },
    ],
  }),
  'base/toggle/toggle': text({
    events: ['activeChange'],
    steps: [
      { props: { defaultActive: true }, is: { role: 'button', 'aria-pressed': 'true' } },
      {
        ...press,
        is: { 'aria-pressed': 'false' },
        state: { active: false },
        events: [{ active: false }],
      },
      { ...press, is: { 'aria-pressed': 'true' }, events: [{ active: true }] },
      { props: { defaultActive: true, disabled: true }, is: { 'aria-disabled': 'true' } },
      { ...press, is: { 'aria-pressed': 'true' }, events: 0 },
      // The owner controls the value from here on.
      { props: { active: false }, is: { 'aria-pressed': 'false' } },
      { ...press, is: { 'aria-pressed': 'false' }, events: 1 },
      { props: { active: true }, is: { 'aria-pressed': 'true' }, state: { active: true } },
    ],
  }),
  'base/checkbox/root': text({
    events: ['checkedChange', 'indeterminateChange'],
    steps: [
      {
        props: { defaultIndeterminate: true, required: true },
        is: { role: 'checkbox', 'aria-checked': 'mixed', 'aria-required': 'true', tabindex: '0' },
      },
      {
        ...press,
        is: { 'aria-checked': 'true' },
        state: { checked: true, indeterminate: false },
        events: [{ indeterminate: false }, { checked: true, indeterminate: false }],
      },
      {
        ...press,
        is: { 'aria-checked': 'false' },
        events: [{ checked: false, indeterminate: false }],
      },
      {
        ...space,
        state: { focused: true, checked: true },
        events: [{ checked: true, indeterminate: false }],
      },
      { props: { readOnly: true }, is: { 'aria-readonly': 'true' } },
      { ...press, is: { 'aria-checked': 'true' }, events: 0 },
      // The owner controls the value from here on.
      { props: { checked: false }, is: { 'aria-checked': 'false' } },
      {
        ...press,
        is: { 'aria-checked': 'false' },
        events: [{ checked: true, indeterminate: false }],
      },
      {
        props: { checked: false, disabled: true },
        is: { 'aria-disabled': 'true' },
        state: { focused: false },
      },
      { ...press, is: { 'aria-checked': 'false' }, events: 0 },
      // The part gave up the focus when it was disabled, so it does not have it now.
      { props: { checked: false }, is: { tabindex: '0' }, state: { focused: false } },
    ],
  }),
  'base/async-region/root': text({
    steps: [
      { is: { 'aria-busy': 'false', role: null } },
      { props: { busy: true }, is: { 'aria-busy': 'true' }, state: { busy: true } },
      { props: {}, is: { 'aria-busy': 'false' } },
    ],
  }),
  'base/live-region/root': text({ steps: elementLiveRegion() }),
  'base/label/root': text({
    steps: [
      { has: ['select-none'], is: { role: null, tabindex: null } },
      { props: { activation: false }, lacks: ['select-none'] },
      { props: { activation: true, selection: 'text' }, has: ['select-text'] },
      { props: { activation: true, selection: 'auto' }, has: ['select-auto'] },
      { props: { activation: false, selection: 'none' }, has: ['select-none'] },
      { props: { activation: false }, lacks: ['select-none'] },
      { props: {}, has: ['select-none'] },
    ],
  }),
  'base/scroll-area/root': text({ steps: [{ is: { role: null, tabindex: null } }] }),
  'base/scroll-area/viewport': text({
    steps: [
      {
        is: { role: null, tabindex: '-1' },
        state: {
          scrollAxes: 'both',
          scrollProjection: 'system',
          canScrollRight: false,
          canScrollDown: false,
        },
      },
    ],
  }),
  'base/scroll-area/thumb': { steps: [{ is: { role: null, tabindex: null } }] },
  'base/scroll-area/scrollbar': {
    steps: [
      { state: { orientation: 'vertical' } },
      { props: { orientation: 'horizontal' }, state: { orientation: 'horizontal' } },
      { props: { orientation: 'diagonal' }, state: { orientation: 'horizontal' } },
      { props: { orientation: undefined }, state: { orientation: 'horizontal' } },
      { props: { orientation: 'vertical' }, state: { orientation: 'vertical' } },
    ],
  },
  'base/separator/root': {
    steps: separator().map(({ has, lacks, ...step }) => step),
  },
  'base/image/root': {
    events: ['loadingStatusChange'],
    steps: [
      {
        props: image({ a11yMode: 'informative', fit: 'cover' }),
        is: { src: 'image:a', alt: 'Photo', fit: 'cover' },
        state: { loadingStatus: 'loading' },
        events: 1,
      },
      { ...decoded, state: { loadingStatus: 'loaded' }, events: 1 },
      {
        props: image({ source: 'image:b', a11yMode: 'informative', fit: 'contain' }),
        is: { src: 'image:b', fit: 'contain' },
        state: { loadingStatus: 'loading' },
      },
      { ...failed, state: { loadingStatus: 'error' }, events: 1 },
      {
        props: { source: 'image:c', a11yMode: 'decorative', alternativeText: '', fit: 'fill' },
        is: { alt: '', fit: 'fill' },
      },
    ],
  },
  'brutalist/image/root': {
    steps: [
      { props: image({ fit: 'cover' }), has: ['border-black', 'block'], is: { fit: 'cover' } },
      { ...decoded, state: { loadingStatus: 'loaded' } },
      { ...darkClass, has: ['border-foreground', 'shadow-[4px_4px_0_0_var(--pui-foreground)]'] },
      {
        ...noDarkClass,
        has: ['border-black'],
        lacks: ['border-foreground', 'shadow-[4px_4px_0_0_var(--pui-foreground)]'],
      },
      {
        ...preferring({ 'prefers-color-scheme': 'dark' }),
        has: ['border-foreground', 'shadow-[4px_4px_0_0_var(--pui-foreground)]'],
      },
      {
        ...preferring({ 'prefers-color-scheme': 'light' }),
        lacks: ['border-foreground', 'shadow-[4px_4px_0_0_var(--pui-foreground)]'],
      },
    ],
  },
  'shadcn/button/button': text({
    events: ['click'],
    steps: [
      { has: ['bg-primary', 'h-8', 'rounded-[var(--pui-radius-2xl)]'] },
      { ...hover, has: ['bg-primary/80'] },
      { ...down, has: ['translate-y-px'] },
      { ...press, events: 1 },
      leave,
      {
        props: { styleProfile: 'new-york', variant: 'outline', size: 'lg', wrap: true },
        has: ['rounded-md', 'min-h-10', 'whitespace-normal', 'border-border', 'shadow-xs'],
      },
      {
        props: { styleProfile: 'nova', variant: 'outline' },
        has: ['border-border'],
        lacks: ['border-input'],
      },
      { ...darkClass, has: ['border-input', 'bg-input/30'] },
      { ...noDarkClass, has: ['border-border'], lacks: ['border-input'] },
      { ...preferring({ 'prefers-color-scheme': 'dark' }), has: ['border-input', 'bg-input/30'] },
      { ...preferring({ 'prefers-reduced-motion': 'reduce' }), has: ['transition-none'] },
      { props: { disabled: true }, has: ['opacity-50', 'pointer-events-none'] },
      { ...press, events: 0 },
    ],
  }),
  'shadcn/toggle/toggle': text({
    events: ['activeChange'],
    steps: [
      { has: ['rounded-md', 'h-9', 'bg-transparent'] },
      { ...press, has: ['bg-accent', 'text-accent-foreground'], events: 1 },
      {
        props: { styleProfile: 'nova', variant: 'outline', size: 'sm' },
        has: ['border-input', 'h-7', 'bg-muted'],
        lacks: ['bg-accent'],
      },
      { props: { disabled: true }, has: ['opacity-50', 'pointer-events-none'] },
      { ...press, state: { active: true }, events: 0 },
    ],
  }),
  'brutalist/button/button': text({
    events: ['click'],
    steps: [
      {
        has: [
          'group/brutalist-button',
          'bg-main',
          'h-10',
          'shadow-[4px_4px_0_0_#000]',
          'transition-none',
        ],
      },
      { ...preferring(noPreference), has: ['transition-all'] },
      {
        ...hover,
        has: ['translate-x-0.5', 'shadow-[2px_2px_0_0_#000]', 'hit-envelope-translate-1'],
      },
      { ...press, events: 1 },
      {
        props: { variant: 'noShadow', color: 'mint', size: 'lg', wrap: true },
        // The pointer from the hover step is still over the button.
        has: ['bg-mint/80', 'min-h-11', 'whitespace-normal'],
        lacks: ['translate-x-0.5', 'translate-x-1'],
      },
      {
        props: { variant: 'surface', size: 'icon', disabled: true },
        has: ['bg-secondary-background', 'size-10', 'opacity-50', 'pointer-events-none'],
      },
      { ...press, events: 0 },
    ],
  }),
  'brutalist/toggle/toggle': text({
    events: ['activeChange'],
    steps: [
      { has: ['bg-secondary-background', 'h-10'] },
      { props: { variant: 'outline', size: 'sm' }, has: ['bg-transparent', 'h-9'] },
      { ...down, has: ['shadow-[0_0_0_0_#000]', 'translate-y-1'], events: 0 },
      { ...press, has: ['bg-main', 'shadow-[2px_2px_0_0_#000]', 'translate-y-0.5'], events: 1 },
      { props: { disabled: true }, has: ['opacity-50'] },
      { ...press, state: { active: true }, events: 0 },
    ],
  }),
  'duostrap/button/button': text({
    events: ['click'],
    steps: [
      {
        props: { variant: 'primary' },
        has: ['bg-[#006dcc_linear-gradient(#08c,#04c)_0_0_repeat-x]', 'px-[12px]'],
        lacks: ['transition-[background-position]'],
      },
      {
        ...hover,
        has: [
          'bg-[#04c_linear-gradient(#08c,#04c)_0_-15px_repeat-x]',
          'transition-[background-position]',
        ],
      },
      { ...down, has: ['bg-[#04c_none_0_-15px_repeat-x]'] },
      { ...press, events: 1 },
      leave,
      {
        props: { variant: 'primary', colorContext: 'navbar', size: 'small' },
        has: ['bg-transparent', 'border-transparent', 'text-[11.9px]'],
      },
      { ...hover, has: ['bg-black/10'], lacks: ['transition-[background-position]'] },
      {
        props: { variant: 'danger', disabled: true },
        has: ['bg-[#bd362f_none_0_0_repeat-x]', 'opacity-65', 'shadow-none'],
      },
      { ...press, events: 0 },
    ],
  }),
  'duostrap/toggle/toggle': text({
    events: ['activeChange'],
    steps: [
      {
        props: { variant: 'success' },
        has: ['bg-[#5bb75b_linear-gradient(#62c462,#51a351)_0_0_repeat-x]'],
      },
      { ...press, has: ['bg-[#51a351_none_0_0_repeat-x]'], events: 1 },
      { props: { variant: 'success', disabled: true }, has: ['opacity-65', 'shadow-none'] },
      { ...press, state: { active: true }, events: 0 },
    ],
  }),
  ...Object.fromEntries(
    ['brutalist', 'duostrap', 'liquid-glass', 'shadcn'].map((library) => [
      `${library}/progress/root`,
      {
        steps: [
          { props: { dir: 'rtl' }, has: ['direction-rtl'], lacks: ['direction-ltr'] },
          { props: { dir: 'ltr' }, has: ['direction-ltr'], lacks: ['direction-rtl'] },
          { props: { dir: '' }, lacks: ['direction-ltr', 'direction-rtl'] },
        ],
      },
    ])
  ),
  'liquid-glass/input/root': {
    steps: [
      {
        props: { placeholder: 'Email' },
        has: ['h-12', 'rounded-[24px]', 'border-transparent', 'bg-secondary', 'text-foreground'],
        lacks: ['bg-field'],
        is: { tag: 'input', role: 'textbox' },
      },
      {
        props: { disabled: true },
        has: ['bg-muted', 'text-muted-foreground', 'cursor-not-allowed'],
        lacks: ['bg-secondary', 'text-foreground'],
        state: { disabled: true },
      },
      {
        props: { disabled: false, readOnly: true },
        has: ['bg-secondary', 'text-foreground'],
        lacks: ['bg-muted', 'text-muted-foreground', 'cursor-not-allowed'],
        state: { disabled: false, readOnly: true },
      },
    ],
  },
  'liquid-glass/textarea/root': {
    steps: [
      {
        props: { placeholder: 'Notes' },
        has: ['resize-y', 'rounded-[24px]', 'border-transparent', 'bg-field'],
        is: { tag: 'textarea', role: 'textbox' },
      },
      {
        props: { disabled: true },
        has: ['bg-field-disabled', 'cursor-not-allowed'],
        state: { disabled: true },
      },
      {
        props: { disabled: false, readOnly: true },
        lacks: ['cursor-not-allowed'],
        state: { disabled: false, readOnly: true },
      },
    ],
  },
  'liquid-glass/button/button': text({
    events: ['click'],
    steps: [
      {
        ...preferring(noPreference),
        has: ['rounded-full', 'bg-secondary', 'px-3', 'py-1.5'],
        lacks: ['backdrop-blur'],
      },
      {
        props: { variant: 'prominent', size: 'lg', wrap: true, material: 'opaque' },
        has: ['bg-primary', 'whitespace-normal', 'px-5', 'py-3.5'],
      },
      { ...hover, has: ['bg-primary'], lacks: ['shadow-md'] },
      { ...down, has: ['bg-primary'], lacks: ['shadow-xs'] },
      { ...press, events: 1 },
      {
        props: { variant: 'prominent', disabled: true },
        has: ['pointer-events-none'],
        lacks: ['opacity-50', 'bg-primary'],
      },
      { ...press, events: 0 },
    ],
  }),
  'liquid-glass/toggle/toggle': text({
    events: ['activeChange'],
    steps: [
      { has: ['bg-secondary', 'px-3', 'py-1.5', 'text-[1.0625rem]'] },
      { ...press, has: ['bg-primary', 'text-primary-foreground'], lacks: ['border'], events: 1 },
      { props: { size: 'lg' }, has: ['px-5', 'py-3.5'] },
      { props: { material: 'opaque', active: false }, has: ['bg-fill', 'text-foreground'] },
    ],
  }),
  'shadcn/scroll-area/root': text({ steps: [{}] }),
  'shadcn/scroll-area/viewport': text({
    steps: [
      {
        is: { role: null, tabindex: '-1' },
        state: {
          scrollAxes: 'both',
          scrollProjection: 'composed',
          canScrollRight: false,
          canScrollDown: false,
        },
      },
    ],
  }),
  'shadcn/scroll-area/thumb': {
    steps: [{}, { props: { styleProfile: 'lyra' } }, { props: { styleProfile: 'vega' } }],
  },
  'brutalist/scroll-area/root': text({ steps: [{}] }),
  'brutalist/scroll-area/scrollbar': scrollbar(['right-0'], ['bottom-0'], {
    vertical: { filler: 'hidden' },
    horizontal: { filler: 'pointer-events-none' },
  }),
  'brutalist/scroll-area/thumb': { steps: [{}] },
  'duostrap/scroll-area/root': text({ steps: [{}] }),
  'duostrap/scroll-area/scrollbar': scrollbar(['w-[12px]'], ['h-[12px]', 'flex-col'], {
    has: ['bg-[#eee]'],
  }),
  'duostrap/scroll-area/thumb': { steps: [{}] },
  'liquid-glass/scroll-area/root': text({ steps: [{}] }),
  'liquid-glass/scroll-area/scrollbar': scrollbar(['w-2.5'], ['h-2.5']),
  'liquid-glass/scroll-area/thumb': {
    steps: [{ props: { material: 'auto' } }, { props: { material: 'opaque' } }],
  },
  ...Object.fromEntries(
    [
      ['duostrap', 'bg-[#006dcc_linear-gradient(#08c,#04c)_0_0_repeat-x]'],
      ['liquid-glass', 'bg-switch-on'],
    ].map(([library, checked]) => [
      `${library}/switch/root`,
      text({
        targets: frameworks,
        steps: [
          { is: { role: 'switch', 'aria-checked': 'false' }, lacks: [checked] },
          { ...press, has: [checked], is: { 'aria-checked': 'true' } },
          {
            props: { disabled: true },
            has: ['cursor-not-allowed'],
            is: { 'aria-disabled': 'true' },
          },
          { ...press, is: { 'aria-checked': 'true' } },
        ],
      }),
    ])
  ),
  'brutalist/badge/root': text({
    steps: [
      { has: ['bg-canary', 'text-canary-foreground', 'border-2'], is: { role: null } },
      { props: { tone: 'info' }, has: ['bg-sky'], lacks: ['bg-canary'] },
      { props: { tone: 'danger' }, has: ['bg-coral'] },
      { props: {}, has: ['bg-canary'], lacks: ['bg-coral'] },
    ],
  }),
  'brutalist/card/root': text({
    steps: [
      { has: ['gap-6', 'py-6'] },
      { props: { size: 'sm' }, has: ['gap-4', 'py-4'] },
      { props: {}, has: ['gap-6'] },
    ],
  }),
  'brutalist/card/header': text({
    steps: [
      { has: ['px-6'], lacks: ['border-b-2'] },
      { props: { divider: true }, has: ['border-b-2', 'pb-6'] },
      { props: { divider: false }, lacks: ['border-b-2'] },
    ],
  }),
  'brutalist/card/content': text({ steps: [{ has: ['px-6'] }] }),
  'brutalist/card/footer': text({
    steps: [
      { has: ['px-6'], lacks: ['border-t-2'] },
      { props: { divider: true }, has: ['border-t-2', 'pt-6'] },
    ],
  }),
  'brutalist/live-region/root': text({ steps: elementLiveRegion() }),
  'liquid-glass/live-region/root': text({
    steps: elementLiveRegion(['min-w-0', 'max-w-full', 'text-foreground']),
  }),
  ...Object.fromEntries(
    ['brutalist', 'duostrap', 'liquid-glass'].map((library) => [
      `${library}/label/root`,
      text({
        steps: [
          { has: ['select-none', 'text-foreground'] },
          { props: { activation: false }, lacks: ['select-none'] },
          { props: { selection: 'text' }, has: ['select-text'] },
          ...(library === 'liquid-glass'
            ? [
                {
                  props: { tone: 'secondary' },
                  has: ['text-muted-foreground'],
                  lacks: ['text-foreground'],
                },
                { props: {}, has: ['text-foreground'], lacks: ['text-muted-foreground'] },
              ]
            : []),
        ],
      }),
    ])
  ),
  'brutalist/text/root': text({
    steps: [
      {
        has: [
          'text-base',
          'text-foreground',
          'font-normal',
          'font-sans',
          'leading-normal',
          'tracking-normal',
        ],
        is: { tag: 'span' },
      },
      {
        props: {
          size: 'lg',
          tone: 'muted',
          weight: 'semibold',
          font: 'mono',
          leading: 'tight',
          tracking: 'tight',
          emphasis: 'italic',
          decoration: 'underline',
        },
        has: [
          'text-lg',
          'text-muted-foreground',
          'font-semibold',
          'font-mono',
          'leading-tight',
          'tracking-tight',
          'italic',
          'underline',
        ],
      },
      { props: { size: '2xl', weight: 'bold' }, has: ['text-2xl', 'font-bold'] },
      { props: {}, has: ['text-base', 'not-italic', 'no-underline'] },
    ],
  }),
  'brutalist/skeleton/root': {
    steps: [
      { has: ['bg-secondary-background'], is: { 'aria-hidden': 'true', role: null, hidden: null } },
    ],
  },
  'brutalist/spinner/root': {
    steps: [
      {
        has: ['h-6', 'w-6', 'animate-spin'],
        is: { 'aria-hidden': 'true', role: null, hidden: null },
      },
      { props: { size: 'sm' }, has: ['h-4', 'w-4'] },
      { props: { size: 'lg' }, has: ['h-8', 'w-8'] },
      { props: {}, has: ['h-6'], lacks: ['h-8'] },
    ],
  },
  'brutalist/separator/root': { steps: separator('h-[2px]', 'w-[2px]') },
  'duostrap/separator/root': { steps: separator('h-[1px]', 'w-[1px]') },
  'liquid-glass/separator/root': {
    steps: [
      { has: ['bg-border'], lacks: ['bg-foreground/20'], is: { role: null } },
      { ...preferring(noPreference), has: ['bg-foreground/20'] },
      { props: { material: 'opaque' }, has: ['bg-border'], lacks: ['bg-foreground/20'] },
      { ...preferring({ 'prefers-contrast': 'more' }), has: ['bg-muted-foreground'] },
      {
        props: { decorative: false, orientation: 'vertical' },
        is: { role: 'separator', 'aria-orientation': 'vertical' },
      },
    ],
  },
  'shadcn/image/root': {
    steps: [
      { props: image({ fit: 'contain' }), has: ['rounded-md'], is: { fit: 'contain' } },
      { props: image({ styleProfile: 'nova' }), has: ['rounded-lg'] },
      { props: image({ styleProfile: 'nova', radius: 'full' }), has: ['rounded-full'] },
      { ...decoded, state: { loadingStatus: 'loaded' } },
    ],
  },
  'liquid-glass/image/root': {
    events: ['loadingStatusChange'],
    steps: [
      { props: image({ fit: 'fill', radius: '2xl' }), has: ['rounded-2xl'], is: { fit: 'fill' } },
      { ...decoded, state: { loadingStatus: 'loaded' }, events: 1 },
    ],
  },
  // A bare-slot root styles its parent. Only a Web Component has one: its own element.
  ...Object.fromEntries(
    [
      ['shadcn', 'text-foreground'],
      ['brutalist', 'font-sans'],
      ['duostrap'],
      ['liquid-glass', 'text-foreground'],
    ].map(([library, ...has]) => [
      `${library}/async-region/root`,
      slotRoot([
        { has, is: { 'aria-busy': 'false' } },
        { props: { busy: true }, is: { 'aria-busy': 'true' } },
      ]),
    ])
  ),
  ...Object.fromEntries(
    ['brutalist', 'duostrap', 'liquid-glass', 'shadcn'].map((library) => [
      `${library}/tabs/root`,
      slotRoot([
        { has: ['flex', 'flex-col'], is: { role: 'group' } },
        {
          props: { orientation: 'vertical' },
          assign: true,
          has: library === 'shadcn' ? [] : ['flex-row', 'items-start'],
          lacks: ['flex-col'],
        },
      ]),
    ])
  ),
  'shadcn/text/root': slotRoot([
    { has: ['text-base', 'text-foreground'] },
    {
      props: { actionProfile: 'sera', size: 'lg' },
      has: ['uppercase', 'tracking-widest', 'leading-4', 'text-lg'],
    },
  ]),
  'duostrap/text/root': slotRoot([
    { has: ['leading-[1.4285714285714286]'] },
    { props: { size: '2xl', leading: 'relaxed' }, has: ['text-[1.53125rem]', 'leading-[2.5rem]'] },
  ]),
  'liquid-glass/text/root': slotRoot([
    {},
    {
      props: { size: 'xl', font: 'mono', emphasis: 'italic' },
      has: ['text-[1.375rem]', 'font-mono', 'italic'],
    },
  ]),
  'shadcn/live-region/root': slotRoot([
    { ...liveRegion[0], has: ['text-foreground'] },
    ...liveRegion.slice(1),
  ]),
  'duostrap/live-region/root': slotRoot(liveRegion),
  ...Object.fromEntries(
    ['header', 'content', 'footer'].map((part) => [
      `shadcn/card/${part}`,
      slotRoot([
        { props: { styleProfile: 'rhea' }, has: ['px-5'] },
        { props: { styleProfile: 'luma', divider: true }, has: ['px-6'] },
      ]),
    ])
  ),
  'shadcn/card/root': slotRoot([
    { has: ['py-6', 'border-border'] },
    { props: { styleProfile: 'rhea', size: 'sm' }, has: ['py-4', 'ring-foreground/5'] },
    { ...preferring({ 'prefers-color-scheme': 'dark' }), has: ['ring-foreground/10'] },
  ]),
  'shadcn/input-shell/root': slotRoot([
    { ...preferring({ 'prefers-color-scheme': 'dark' }), has: ['bg-input/30'] },
    {
      props: { invalid: true, focusVisible: true },
      has: ['border-destructive', 'ring-destructive/40', 'ring-3'],
    },
  ]),
};

const node = (name, props, children, events) => ({ name, props, children, events });
const treeItem = (name, props, children) => ({ ...node(name, props, children), part: 'Item' });
const collapsible = (library, { trigger, content = {}, root = {}, open, steps = [] }) => ({
  uses: {
    Root: `${library}/collapsible/root`,
    Trigger: `${library}/collapsible/trigger`,
    ...(content && { Content: `${library}/collapsible/content` }),
  },
  tree: node(
    'Root',
    root,
    [
      node('Trigger', trigger, ['Toggle']),
      ...(content ? [node('Content', { keepMounted: true, ...content }, ['Body'])] : []),
    ],
    ['openChange']
  ),
  steps: [
    { is: { role: 'group' } },
    {
      at: 'Trigger',
      is: {
        role: 'button',
        'aria-expanded': 'false',
        'aria-controls': content ? 'Content' : null,
      },
    },
    ...steps,
    ...(content ? [{ at: 'Content', has: ['hidden'] }] : []),
    { at: 'Trigger', ...press, is: { 'aria-expanded': 'true' }, opens: true, events: 1 },
    ...(content ? [{ at: 'Content', has: open, lacks: ['hidden'] }] : []),
  ],
});
/** The styled roots are bare slots that no Web target compiles, so the Base root holds the parts. */
const fieldset = (
  library,
  { legend = {}, has = [], description = [], whenDisabled = [[], []] } = {}
) => ({
  uses: {
    Root: 'base/fieldset/root',
    Legend: `${library}/fieldset/legend`,
    Description: `${library}/fieldset/description`,
  },
  tree: node('Root', { ariaLabel: 'Address' }, [
    node('Legend', legend, ['Legend']),
    node('Description', {}, ['Description']),
  ]),
  find: { Legend: '[role] div:has(+ div)', Description: '[role] div + div' },
  steps: [
    {
      is: {
        role: 'group',
        'aria-label': 'Address',
        'aria-labelledby': 'Legend',
        'aria-describedby': 'Description',
      },
    },
    { at: 'Legend', has, lacks: whenDisabled[0] },
    { at: 'Description', has: description, lacks: whenDisabled[1] },
    {
      props: { ariaLabel: 'Billing', disabled: true },
      is: { 'aria-disabled': 'true', 'aria-label': 'Billing' },
      state: { disabled: true },
    },
    { at: 'Legend', has: whenDisabled[0], state: { disabled: true } },
    { at: 'Description', has: whenDisabled[1], state: { disabled: true } },
    { props: { ariaLabel: 'Billing' }, is: { 'aria-disabled': 'false' } },
    { props: { ariaLabel: '' }, is: { 'aria-label': null } },
    { props: { ariaLabel: 'Billing' }, is: { 'aria-label': 'Billing' } },
    { at: 'Legend', lacks: whenDisabled[0], state: { disabled: false } },
  ],
});
const tabs = (library, indicator, content = {}) => ({
  uses: {
    Root: 'base/tabs/root',
    ...(indicator && { Indicator: `${library}/tabs/indicator` }),
    Content: `${library}/tabs/content`,
  },
  tree: node('Root', { defaultValue: 'a' }, [
    ...(indicator ? [node('Indicator', {})] : []),
    node('Content', { value: 'a', keepMounted: true, ...content }, ['Panel A']),
    {
      ...node('Other', { value: 'b', keepMounted: true, ...content }, ['Panel B']),
      part: 'Content',
    },
  ]),
  find: { Root: false, Indicator: ':has(+ [role="tabpanel"])' },
  steps: [
    { at: 'Content', is: { role: 'tabpanel' }, lacks: ['hidden'] },
    { at: 'Other', is: { role: 'tabpanel' }, has: ['hidden'] },
  ],
});
/** The thumb takes its place from a number state that the part publishes. */
const switches = (library) => ({
  uses: { Root: `${library}/switch/root`, Thumb: `${library}/switch/thumb` },
  tree: node('Root', {}, [node('Thumb', {}, ['Thumb'])]),
  steps: [
    { at: 'Thumb', state: { percentage: 0 } },
    { ...press },
    { at: 'Thumb', state: { percentage: 100 } },
  ],
});
/** Parts that share a Context or an anatomy family. The key is the directory of their module. */
const compositions = {
  'duostrap/progress': {
    uses: {
      Root: 'duostrap/progress/root',
      Label: 'duostrap/progress/label',
      Track: 'duostrap/progress/track',
      Indicator: 'duostrap/progress/indicator',
      Value: 'duostrap/progress/value',
    },
    tree: node('Root', { value: 20, variant: 'success' }, [
      node('Label', {}, ['Upload']),
      node('Track', {}, [node('Indicator', {}, ['Fill'])]),
      node('Value', {}),
    ]),
    find: {
      Track: '[role="progressbar"] > :nth-child(2)',
      Value: '[role="progressbar"] > :last-child',
    },
    steps: [
      { is: { role: 'progressbar', 'aria-labelledby': 'Label', 'aria-valuenow': '20' } },
      {
        at: 'Indicator',
        ...preferring(noPreference),
        has: [
          'bg-[#5eb95e_linear-gradient(#62c462,#57a957)_0_0_repeat-x]',
          'transition-[width]',
          'duration-600',
          'w-[calc(var(--pui-percentage)*1%)]',
        ],
        state: { percentage: 20 },
      },
      { props: { value: 80, variant: 'inherit' }, is: { 'aria-valuenow': '80' } },
      {
        at: 'Indicator',
        has: ['bg-[#5eb95e_linear-gradient(#62c462,#57a957)_0_0_repeat-x]'],
        state: { percentage: 80 },
      },
      { at: 'Indicator', props: { variant: 'danger' } },
      { at: 'Indicator', props: { variant: 'unknown' } },
      { props: { value: 80, max: 200, variant: 'warning' }, is: { 'aria-valuemax': '200' } },
      {
        at: 'Indicator',
        has: ['bg-[#dd514c_linear-gradient(#ee5f5b,#c43c35)_0_0_repeat-x]'],
        state: { value: 80, percentage: 40, status: 'loading' },
      },
      { at: 'Value', is: { text: '80', 'aria-hidden': 'true' } },
      { props: { variant: 'warning' }, is: { 'aria-valuenow': null } },
      { at: 'Value', is: { text: '' } },
      {
        at: 'Indicator',
        props: {},
        has: ['bg-[#faa732_linear-gradient(#fbb450,#f89406)_0_0_repeat-x]', 'w-1/3'],
        state: { indeterminate: true, percentage: 0 },
      },
      { props: { value: 120 }, is: { 'aria-valuenow': '100' } },
      { at: 'Value', is: { text: '100' } },
      {
        at: 'Indicator',
        ...preferring({ 'prefers-reduced-motion': 'reduce' }),
        has: ['bg-[#0e90d2_linear-gradient(#149bdf,#0480be)_0_0_repeat-x]', 'transition-none'],
        lacks: ['w-1/3', 'transition-[width]'],
        state: { indeterminate: false, percentage: 100, status: 'complete' },
      },
    ],
  },
  'base/checkbox': {
    uses: { Root: 'base/checkbox/root', Indicator: 'base/checkbox/indicator' },
    tree: node('Root', { defaultIndeterminate: true }, [node('Indicator', {}, ['Mark'])]),
    find: { Root: '[role="checkbox"]', Indicator: '[role="checkbox"] div' },
    steps: [
      { is: { 'aria-checked': 'mixed' } },
      { at: 'Indicator', state: { indeterminate: true, checked: false } },
      { ...space, is: { 'aria-checked': 'true' } },
      { at: 'Indicator', state: { indeterminate: false, checked: true } },
    ],
  },
  'brutalist/checkbox': {
    uses: { Root: 'brutalist/checkbox/root', Indicator: 'brutalist/checkbox/indicator' },
    tree: node('Root', { defaultIndeterminate: true }, [node('Indicator', {}, ['Mark'])]),
    find: { Root: '[role="checkbox"]', Indicator: '[role="checkbox"] div' },
    steps: [
      {
        has: ['h-5', 'w-5', 'border-2', 'border-border', 'bg-main', 'text-main-foreground'],
        is: { 'aria-checked': 'mixed', role: 'checkbox' },
      },
      {
        at: 'Indicator',
        has: ['size-4', 'opacity-100', 'text-main-foreground'],
        lacks: ['p-0.5', 'opacity-0'],
        state: { indeterminate: true, checked: false },
      },
      { ...space, has: ['bg-main', 'text-main-foreground'], is: { 'aria-checked': 'true' } },
      { at: 'Indicator', state: { indeterminate: false, checked: true } },
      { ...space, is: { 'aria-checked': 'false' }, lacks: ['bg-main', 'text-main-foreground'] },
      {
        at: 'Indicator',
        has: ['opacity-0'],
        lacks: ['opacity-100'],
        state: { indeterminate: false, checked: false },
      },
    ],
  },
  'base/collapsible': {
    ...collapsible('base', {
      trigger: {},
      steps: [
        { props: { disabled: true }, state: { disabled: true } },
        { at: 'Trigger', ...press, is: { 'aria-expanded': 'false' }, events: 0 },
        { props: {}, state: { disabled: false } },
      ],
    }),
    find: { Trigger: '[role="button"]', Content: '[aria-hidden]' },
  },
  'base/switch': {
    uses: { Root: 'base/switch/root', Thumb: 'base/switch/thumb' },
    tree: node('Root', {}, [node('Thumb', {}, ['Thumb'])], ['checkedChange']),
    find: { Thumb: '[role="switch"] div' },
    steps: [
      { is: { role: 'switch', 'aria-checked': 'false' } },
      { at: 'Thumb', state: { checked: false, percentage: 0 } },
      { ...press, is: { 'aria-checked': 'true' }, events: [{ checked: true }] },
      { at: 'Thumb', state: { checked: true, percentage: 100 } },
      { props: { checked: true }, state: { checked: true } },
      { ...space, is: { 'aria-checked': 'true' }, events: [{ checked: false }] },
      { at: 'Thumb', state: { checked: true, percentage: 100 } },
      { props: { checked: false, disabled: true }, is: { 'aria-disabled': 'true' } },
      { at: 'Thumb', state: { checked: false, percentage: 0 } },
      { ...press, state: { checked: false }, events: 0 },
    ],
  },
  // Base alone owns the orientation, the roving current and the selection. Shadcn paints them:
  // every layout change below keeps the owner it had, and a disabled item stays out of the keys.
  'shadcn/toggle-group': {
    uses: { Root: 'shadcn/toggle-group/root', Item: 'shadcn/toggle-group/item' },
    tree: node(
      'Root',
      { defaultValue: ['b'] },
      [
        { ...node('First', { value: 'a' }, ['A']), part: 'Item' },
        { ...node('Second', { value: 'b' }, ['B']), part: 'Item' },
        { ...node('Third', { value: 'c', disabled: true }, ['C']), part: 'Item' },
      ],
      ['valueChange']
    ),
    steps: [
      {
        is: { role: 'group', 'aria-orientation': 'horizontal', 'aria-disabled': 'false' },
        has: ['flex-row', 'items-center', 'gap-2', 'rounded-lg'],
        state: { count: 3, disabled: false },
      },
      { at: 'First', is: { role: 'button', 'aria-pressed': 'false' }, state: { active: false } },
      { at: 'Second', is: { 'aria-pressed': 'true' }, has: ['bg-muted'], state: { active: true } },
      {
        at: 'Third',
        is: { 'aria-disabled': 'true' },
        has: ['opacity-50', 'pointer-events-none'],
        state: { disabled: true },
      },
      // The selected item is the tab stop of the group.
      { at: 'Second', ...focus, state: { focused: true } },
      { at: 'Second', ...key('ArrowRight'), state: { focused: false } },
      { at: 'First', state: { focused: true } },
      { at: 'First', ...key('ArrowLeft'), state: { focused: false } },
      { at: 'Second', state: { focused: true } },
      { at: 'Second', ...key('End'), state: { focused: true } },
      { at: 'Second', ...key('Home'), state: { focused: false } },
      { at: 'First', state: { focused: true } },
      { at: 'First', ...key(' '), state: { active: true }, events: [{ value: ['a'] }] },
      { at: 'Second', state: { active: false } },
      // A joined vertical outline group: the layout changes, the owner does not.
      {
        at: 'Root',
        props: { orientation: 'vertical', spacing: 0, variant: 'outline' },
        is: { 'aria-orientation': 'vertical' },
        has: ['flex-col', 'items-stretch', 'gap-0'],
        lacks: ['flex-row', 'gap-2'],
        state: { count: 3 },
      },
      {
        at: 'First',
        state: { active: true, focused: true },
        has: ['rounded-none', 'px-2', 'rounded-t-lg'],
        lacks: ['rounded-b-lg', '-mt-px'],
      },
      {
        at: 'Second',
        state: { active: false },
        has: ['-mt-px'],
        lacks: ['rounded-t-lg', 'rounded-b-lg'],
      },
      { at: 'Third', has: ['rounded-b-lg'] },
      { at: 'First', ...key('ArrowDown'), state: { focused: false } },
      { at: 'Second', state: { focused: true } },
      { at: 'Second', ...key('ArrowDown'), state: { focused: false } },
      { at: 'First', state: { focused: true } },
      { at: 'First', ...key('ArrowRight'), state: { focused: true } },
      { at: 'First', ...key('ArrowUp'), state: { focused: false } },
      { at: 'Second', state: { focused: true } },
      { at: 'Second', ...key(' '), state: { active: true }, events: [{ value: ['b'] }] },
      { at: 'First', state: { active: false } },
      // The owner takes the value: a press only requests the next one.
      {
        at: 'Root',
        props: { value: ['a'], orientation: 'vertical', spacing: 0, variant: 'outline' },
      },
      { at: 'First', state: { active: true } },
      { at: 'First', ...click, state: { active: true }, events: [{ value: [] }] },
      { at: 'Root', props: { orientation: 'vertical', spacing: 0, variant: 'outline' } },
      { at: 'First', state: { active: true } },
      { at: 'First', ...click, state: { active: false }, events: [{ value: [] }] },
      {
        at: 'Root',
        props: { disabled: true },
        is: { 'aria-disabled': 'true' },
        state: { disabled: true },
      },
      { at: 'First', has: ['opacity-50', 'pointer-events-none'], state: { disabled: true } },
      { at: 'First', ...press, events: 0 },
      {
        at: 'Root',
        props: { readOnly: true },
        is: { 'aria-disabled': 'false' },
        state: { disabled: false },
      },
      { at: 'First', state: { disabled: false } },
      { at: 'First', ...press, events: 0 },
      { at: 'Root', props: { multiple: true } },
      { at: 'First', ...click, state: { active: true }, events: [{ value: ['a'] }] },
      { at: 'Second', ...click, state: { active: true }, events: [{ value: ['a', 'b'] }] },
      {
        at: 'Root',
        props: { orientation: 'horizontal', spacing: 1 },
        has: ['flex-row', 'gap-1'],
        lacks: ['flex-col', 'gap-0'],
        // A group that is single again keeps the first of the values it had.
        state: { value: ['a'] },
      },
      { at: 'First', has: ['rounded-lg'], lacks: ['rounded-none', 'rounded-t-lg', '-mt-px'] },
      { at: 'Second', state: { active: false }, lacks: ['-mt-px', 'rounded-b-lg'] },
    ],
  },
  'shadcn/collapsible': collapsible('shadcn', {
    root: { styleProfile: 'lyra' },
    trigger: { variant: 'outline', size: 'sm' },
    open: ['rounded-none'],
    steps: [
      {
        at: 'Content',
        ...preferring({ 'prefers-reduced-motion': 'reduce' }),
        has: ['animate-none'],
      },
      { props: { styleProfile: 'maia' } },
      { props: { styleProfile: 'lyra' } },
      { at: 'Trigger', props: {}, has: ['rounded-none'] },
    ],
  }),
  'brutalist/collapsible': collapsible('brutalist', {
    trigger: { variant: 'neutral' },
    open: ['bg-secondary-background'],
    steps: [
      {
        at: 'Trigger',
        ...preferring({ 'prefers-color-scheme': 'dark' }),
        has: ['border-foreground'],
      },
      { at: 'Trigger', props: {}, has: ['bg-main'] },
    ],
  }),
  'duostrap/collapsible': collapsible('duostrap', {
    content: null,
    steps: [
      { ...preferring({ 'prefers-color-scheme': 'dark' }), has: ['border-border'] },
      { at: 'Trigger', has: ['text-ring'] },
    ],
  }),
  'liquid-glass/collapsible': collapsible('liquid-glass', {
    open: ['ps-9', 'block'],
    steps: [
      {
        at: 'Trigger',
        has: ['min-h-[52px]', 'text-start'],
        lacks: ['rounded-xl', 'bg-secondary', 'backdrop-blur'],
      },
    ],
  }),
  'base/tree': {
    uses: {
      Root: 'base/tree/root',
      Item: 'base/tree/item',
      Group: 'base/tree/group',
      Toggle: 'base/tree/toggle',
    },
    tree: node(
      'Root',
      { defaultValue: 'plans' },
      [
        treeItem('Files', { nodeKey: 'files' }, ['Files']),
        node('Toggle', { nodeKey: 'files' }, ['Open']),
        node('Group', { nodeKey: 'files' }, [
          treeItem('Report', { nodeKey: 'report', parentKey: 'files', textValue: 'Yearly' }, [
            'Report',
          ]),
        ]),
        treeItem('Plans', { nodeKey: 'plans' }, ['Plans']),
      ],
      ['valueChange', 'expandedChange']
    ),
    find: {
      Files: '[role="treeitem"]',
      Toggle: '[role="button"]',
      Group: '[role="group"]',
      Report: '[role="group"] [role="treeitem"]',
      Plans: '[role="group"] + [role="treeitem"]',
    },
    steps: [
      { is: { role: 'tree' }, state: { invalid: false, value: 'plans' } },
      {
        at: 'Files',
        is: { 'aria-expanded': 'false', 'aria-level': '1', 'aria-setsize': '2', tabindex: '-1' },
      },
      { at: 'Plans', is: { 'aria-expanded': null, 'aria-posinset': '2', tabindex: '0' } },
      { at: 'Report', is: { 'aria-level': '2' }, has: ['hidden'], state: { hidden: true } },
      { at: 'Toggle', ...press, events: [{ expandedKeys: ['files'] }] },
      { at: 'Report', lacks: ['hidden'], state: { hidden: false } },
      { at: 'Files', ...focus, is: { 'aria-expanded': 'true' }, state: { focused: true } },
      { at: 'Files', ...key('ArrowRight'), state: { focused: false } },
      { at: 'Report', state: { focused: true }, is: { tabindex: '0' } },
      { at: 'Report', ...press, events: [{ value: 'report' }], is: { 'aria-selected': 'true' } },
      { at: 'Report', ...key('p'), state: { focused: false } },
      { at: 'Plans', state: { focused: true } },
      { at: 'Plans', ...key('y'), state: { focused: false } },
      { at: 'Report', ...key('ArrowLeft'), state: { focused: false } },
      { at: 'Files', ...key('ArrowLeft'), events: [{ expandedKeys: [] }] },
      { at: 'Report', state: { hidden: true } },
      // The owner decides from here on, and a key may stand in the Tree only once.
      { props: { expandedKeys: ['files'], value: 'plans' }, state: { value: 'plans' } },
      { at: 'Report', state: { hidden: false }, is: { 'aria-selected': 'false' } },
      { at: 'Plans', props: { nodeKey: 'files' }, state: { hidden: true } },
      { is: { 'aria-invalid': 'true' }, state: { invalid: true } },
    ],
  },
  'duostrap/switch': switches('duostrap'),
  'liquid-glass/switch': switches('liquid-glass'),
  'base/tabs': {
    ...tabs('base', true),
    find: {
      Indicator: ':has(+ [role="tabpanel"])',
      Content: '[role="tabpanel"]:has(+ [role="tabpanel"])',
      Other: '[role="tabpanel"] + [role="tabpanel"]',
    },
    steps: [
      { at: 'Content', state: { current: true }, lacks: ['hidden'] },
      { at: 'Other', state: { current: false }, has: ['hidden'] },
      { props: { value: 'b' }, state: { value: 'b' } },
      { at: 'Indicator', state: { value: 'b' } },
      { at: 'Content', state: { current: false }, has: ['hidden'] },
      { at: 'Other', state: { current: true }, lacks: ['hidden'] },
    ],
  },
  'brutalist/tabs': tabs('brutalist', false),
  'duostrap/tabs': tabs('duostrap', true),
  'liquid-glass/tabs': tabs('liquid-glass', true),
  'shadcn/tabs': tabs('shadcn', true, { styleProfile: 'lyra' }),
  'base/fieldset': fieldset('base'),
  'brutalist/fieldset': fieldset('brutalist', {
    legend: { variant: 'label' },
    has: ['font-heading', 'text-sm'],
    description: ['text-left', 'font-sans'],
    whenDisabled: [['opacity-50'], ['opacity-50']],
  }),
  'duostrap/fieldset': fieldset('duostrap', {
    has: ['text-[21px]', 'mb-[20px]'],
    description: ['text-[14px]', 'mb-[10px]'],
    whenDisabled: [['opacity-50'], ['opacity-50']],
  }),
  'liquid-glass/fieldset': fieldset('liquid-glass', {
    legend: { variant: 'label' },
    has: ['font-semibold', 'text-[0.9375rem]'],
    description: ['text-[0.8125rem]', 'text-muted-foreground'],
    whenDisabled: [[], ['cursor-not-allowed']],
  }),
  'shadcn/fieldset': fieldset('shadcn', {
    legend: { styleProfile: 'sera', variant: 'label' },
    has: ['uppercase', 'mb-3', 'text-xs'],
    description: ['text-sm', 'font-normal'],
    whenDisabled: [['opacity-50'], ['opacity-50']],
  }),
  'brutalist/card': {
    uses: {
      Root: 'brutalist/card/root',
      Header: 'brutalist/card/header',
      Content: 'brutalist/card/content',
      Footer: 'brutalist/card/footer',
    },
    tree: node('Root', { size: 'sm' }, [
      node('Header', { divider: true }, ['Head']),
      node('Content', {}, ['Body']),
      node('Footer', { divider: true }, ['Foot']),
    ]),
    steps: [
      { has: ['py-4'] },
      { at: 'Header', has: ['px-4', 'pb-4'] },
      { at: 'Content', has: ['px-4'] },
      { at: 'Footer', has: ['px-4', 'pt-4'] },
      { props: {}, has: ['py-6'] },
      { at: 'Header', has: ['px-6', 'pb-6'] },
    ],
  },
};

const words = (value) => (value ?? '').split(/\s+/).filter(Boolean).sort();
const tokens = (el) =>
  words(el.getAttribute(el.hasAttribute('data-pui-style') ? 'data-pui-style' : 'class')).filter(
    // The default display of a custom element, which the Adapter keeps out of its style tokens.
    (token) => token !== 'pui-host-root'
  );

/** The exposed states: all of the Adapter's, or those of a compiled part under the same names. */
function readStates(handle, target, names) {
  const exposed = target === 'adapter' ? (handle?.getExposes() ?? {}) : undefined;
  names ??= Object.keys(exposed).filter((name) => typeof exposed[name]?.get === 'function');
  return Object.fromEntries(
    names.map((name) => [name, exposed ? exposed[name].get() : handle[name]])
  );
}

/** Elements inside a part with no content, no style and no meaning. */
const strays = (root, partRoots) =>
  [...root.querySelectorAll('*')]
    .filter(
      (el) =>
        !partRoots.has(el) && !el.childNodes.length && !el.closest('svg') && !el.attributes.length
    )
    .map((el) => el.tagName);

/** What a user of the part can observe on its root element. */
function snapshot(root, nameOfId, tag, partRoots) {
  const isUnavailable = ['aria-disabled', 'aria-hidden'].some(
    (name) => root.getAttribute(name) === 'true'
  );
  return {
    tag: tag ?? root.tagName,
    tokens: tokens(root),
    attributes: Object.fromEntries(
      root
        .getAttributeNames()
        .filter((name) => /^(role|tabindex|hidden|src|alt|aria-.*)$/.test(name))
        .sort()
        // `hidden` is a flag, so its value says nothing: Vue 2 writes the name.
        .map((name) => [name, name === 'hidden' || nameOfId(root.getAttribute(name))])
        // A disabled or hidden compiled part has tabindex -1 and the Adapter none. Both leave the tab order.
        .filter(([name, value]) => name !== 'tabindex' || value !== '-1' || !isUnavailable)
    ),
    fit: root.style?.objectFit ?? '',
    // What the styles read from the part. The Adapter also publishes states that no style reads.
    variables: Object.fromEntries(
      [
        ...tokens(root)
          .join(' ')
          .matchAll(/var\((--pui-[\w-]+)/g),
      ].map(([, name]) => [name, root.style?.getPropertyValue(name) ?? ''])
    ),
    text: root.textContent,
    // Without the plain span that the Adapter puts inside a span root.
    decorations: [...root.querySelectorAll('[class], [data-pui-style], svg')]
      // The default display alone is no decoration.
      .filter((el) => !partRoots.has(el) && el.className !== 'pui-host-root')
      .map((el) => [
        el.tagName.toLowerCase(),
        tokens(el),
        el.getAttribute('opacity'),
        el.getAttribute('aria-hidden'),
      ]),
  };
}

/**
 * The parts whose compiled custom element draws a root of its own: an image, nodes beside the
 * content, and content that a presence or overlay withholds. Every other element is the root.
 */
const drawsRoot = (id, view) =>
  (view.kind === 'element' && view.children.some((child) => child.kind !== 'slot')) ||
  /\/((image|input|textarea)\/root|(collapsible|tabs)\/content)$|^brutalist\/scroll-area\/scrollbar$|^liquid-glass\/collapsible\/trigger$/.test(
    id
  );
/** The tag that the Adapter gives to the root. The custom element has its own name instead. */
const rootTag = (id) => (/\/(label|text)\/root$/.test(id) ? 'SPAN' : 'DIV');

/** Runs the steps of a tree on one host. Returns what each named node shows after each step. */
async function trace(target, { tree, steps, find = {} }, components, stateNames = {}) {
  resetPreferences();
  classList.remove('dark');
  decodes.length = 0;
  const log = [];
  const named = [];
  const resolve = (node) => {
    if (typeof node === 'string') return node;
    const { id, ir, [target]: use } = components[node.part ?? node.name] ?? {};
    if (ir)
      named.push({
        name: node.name,
        text: node.children?.[0],
        slot: ir.view.kind === 'slot',
        tag: target === 'web-components' && !drawsRoot(id, ir.view) ? rootTag(id) : undefined,
      });
    return { ...node, use: use ?? node.use, children: node.children?.map(resolve) };
  };
  const mounted = await mount(target, resolve(tree), log);
  const { host } = mounted;
  const roots = new Map();
  for (const { name, text, slot, tag } of named) {
    if (find[name] === false) continue;
    const own = name === tree.name ? host.firstElementChild : undefined;
    const styled = [...host.querySelectorAll('[class], [data-pui-style]')];
    const el = target === 'web-components' ? mounted.handle(name) : undefined;
    const root = el
      ? slot || tag
        ? el
        : (el.shadowRoot ?? el).firstElementChild
      : (own ??
        (find[name]
          ? host.querySelector(find[name])
          : styled.findLast((e) => e.textContent === text)));
    assert.ok(root, `${name} is in the document`);
    roots.set(name, { root, slot, tag });
  }
  try {
    // 每个具名部件单独比较，避免把空的 Indicator 或清空样式后的 Content 当成装饰。
    const partRoots = new Set([...roots.values()].map(({ root }) => root));
    assert.equal(partRoots.size, roots.size, `${target} distinct part roots`);
    const seen = [];
    for (const [index, step] of steps.entries()) {
      const name = step.at ?? tree.name;
      if (step.assign && target === 'web-components')
        await mounted.run(() => Object.assign(mounted.handle(name), step.props));
      else if (step.props && (index || step.at)) await mounted.setProps(step.props, name);
      if (step.act) await mounted.run(() => step.act(roots.get(name).root));
      const nodes = {};
      // Hosts generate different ids. Compare the part that a reference names.
      const nameOfId = (id) =>
        [...roots].find(([, { root }]) => root.id && root.id === id)?.[0] ?? id;
      for (const [name, { root, slot, tag }] of roots) {
        assert.ok(root.isConnected, `${target} ${name} stays mounted`);
        // Only the Adapter adds plain elements of its own.
        if (target !== 'adapter')
          assert.deepEqual(strays(root, partRoots), [], `${target} ${name}`);
        const states = readStates(mounted.handle(name), target, stateNames[name]);
        nodes[name] = {
          ...snapshot(root, nameOfId, tag, partRoots),
          states,
          ...(slot && { tag: 'host' }),
        };
      }
      seen.push({ nodes, events: log.splice(0) });
    }
    return seen;
  } finally {
    await mounted.dispose();
  }
}

function check(step, { tag, attributes, tokens, states, fit, decorations, text }, events) {
  for (const token of step.has ?? []) assert.ok(tokens.includes(token), `has ${token}: ${tokens}`);
  for (const token of step.lacks ?? []) assert.ok(!tokens.includes(token), `lacks ${token}`);
  const svg = decorations.find(([tag]) => tag === 'svg');
  const read = {
    fit,
    text,
    tag: tag.toLowerCase(),
    check: svg?.[2],
    checkHidden: svg?.[3],
    filler: decorations
      .find(([tag]) => tag === 'span')?.[1]
      .find((token) => ['hidden', 'pointer-events-none'].includes(token)),
  };
  for (const [name, value] of Object.entries(step.is ?? {}))
    assert.equal(Object.hasOwn(read, name) ? read[name] : (attributes[name] ?? null), value, name);
  for (const [name, value] of Object.entries(step.state ?? {}))
    assert.deepEqual(states[name], value, `state ${name}`);
  const details = events.map(([, , detail]) => detail);
  if (Array.isArray(step.events)) assert.deepEqual(details, step.events, 'events');
  else if (step.events !== undefined) assert.equal(details.length, step.events, 'events');
  if (step.opens !== undefined) assert.equal(details[0].open, step.opens, 'open');
}

/** A module that exports several official parts, so they share their Context keys and families. */
const shellSource = (id, uses) => `
  import { definePrototype } from '@proto.ui/core/authoring';
  ${Object.entries(uses)
    .map(([name, part]) => {
      const file = path.relative(path.dirname(partFile(id)), partFile(part));
      return `import ${name} from './${file.replaceAll(path.sep, '/').replace(/\.ts$/, '')}';`;
    })
    .join('\n')}
  export default definePrototype({
    name: 'live-shell',
    setup() {
      return (r) => r.el('div', {}, [${Object.keys(uses).map(
        (name) => `r.child(${name}, { key: '${name}', props: {} })`
      )}]);
    },
  });
`;
const shells = Object.fromEntries(
  Object.entries(compositions).map(([id, { uses }]) => [`${id}/live-shell`, uses])
);
const ids = Object.keys(parts);
const component = createParts(
  [...ids, 'base/text/root', 'base/surface/root', 'liquid-glass/surface/root'],
  Object.fromEntries(Object.entries(shells).map(([id, uses]) => [id, shellSource(id, uses)]))
);
const irs = new Map(ids.map((id) => [id, component(id, 'part')]));
for (const id of new Set(Object.values(shells).flatMap(Object.values)))
  if (!irs.has(id)) irs.set(id, component(id));
const adapted = await adaptParts([...irs.keys()], (id) => {
  const { view } = irs.get(id);
  // An image names its own element.
  return view.tag === 'native-control' ? undefined : view.tag;
});

/** Checks a case on the Adapter, then compares every compiled target with it. */
async function compare({ targets = all, ...spec }, uses, ir) {
  const components = Object.fromEntries(
    Object.entries(uses).map(([name, id]) => [
      name,
      { id, ir: irs.get(id), adapter: adapted.get(id) },
    ])
  );
  const expected = await trace('adapter', spec, components);
  for (const [index, step] of spec.steps.entries())
    check(step, expected[index].nodes[step.at ?? spec.tree.name], expected[index].events);
  const states = Object.fromEntries(
    Object.entries(expected[0].nodes).map(([name, node]) => [name, Object.keys(node.states)])
  );
  for (const target of targets) {
    const module = loadCompiled(target, ir);
    for (const name of Object.keys(uses)) components[name][target] = module[name];
    const actual = await trace(target, spec, components, states);
    for (const [index, seen] of actual.entries())
      assert.deepEqual(seen, expected[index], `${target}, step ${index}`);
  }
}

for (const [id, { events, children, ...spec }] of Object.entries(parts))
  test(id, () => {
    const ir = irs.get(id);
    const content = ir.view.kind === 'slot' ? [{ use: 'p', children: ['Text'] }] : children;
    const tree = { name: 'part', props: spec.steps[0].props, events, children: content };
    return compare({ ...spec, tree }, { part: id }, ir);
  });

for (const [id, { uses, ...spec }] of Object.entries(compositions))
  test(`${id} composed`, () => compare(spec, uses, component(`${id}/live-shell`)));

test('a bare-slot root adds no element', async () => {
  for (const id of ['base/text/root', 'base/surface/root'])
    for (const target of all) {
      const child = { use: 'p', children: ['Text'] };
      const { part } = loadCompiled(target, component(id, 'part'));
      const mounted = await mount(target, { name: 'part', use: part, children: [child] });
      const parent = target === 'web-components' ? mounted.handle('part') : mounted.host;
      assert.equal(parent.innerHTML, '<p>Text</p>', `${id}, ${target}`);
      assert.equal(parent.shadowRoot ?? null, null, `${id}, ${target}`);
      await mounted.setProps({ size: 'lg', variant: 'solid' });
      assert.equal(parent.innerHTML, '<p>Text</p>', `${id}, ${target}, updated`);
      await mounted.dispose();
    }
});

test('an exposed hidden state preserves native hidden attribute assignment', async () => {
  const module = loadCompiled('web-components', component('brutalist/collapsible/live-shell'));
  const mounted = await mount('web-components', {
    name: 'Root',
    use: module.Root,
    children: [
      { name: 'Trigger', use: module.Trigger, children: ['Toggle'] },
      {
        name: 'Content',
        use: module.Content,
        props: { keepMounted: true },
        children: ['Body'],
      },
    ],
  });
  try {
    const el = mounted.handle('Content');
    assert.equal(el.hidden, true);
    assert.equal(el.hasAttribute('hidden'), false);
    el.hidden = true;
    assert.equal(el.hasAttribute('hidden'), true);
    el.hidden = false;
    assert.equal(el.hasAttribute('hidden'), false);
    assert.equal(el.hidden, true);
  } finally {
    await mounted.dispose();
  }
});

test('Liquid Glass parts keep their material on every target', () => {
  const facts = {
    'liquid-glass/button/button': [
      /intent:\s*"liquid-glass"/,
      /tint:\s*"style-fill"/,
      /phase:\s*"pressed"/,
      /kind:\s*"in-app-backdrop"/,
    ],
    // The single-line editor keeps its regular candidate on the host-owned text root.
    'liquid-glass/input/root': [/intent:\s*"liquid-glass"/, /kind:\s*"in-app-backdrop"/],
    // The passive surface keeps its opt-in candidate on a root it draws itself.
    'liquid-glass/surface/root': [/intent:\s*"liquid-glass"/, /kind:\s*"in-app-backdrop"/],
  };
  for (const [id, expected] of Object.entries(facts))
    for (const [target, emit] of Object.entries(webEmitters)) {
      const code = emit(component(id));
      for (const fact of expected) assert.match(code, fact, `${id}, ${target}`);
    }
});

test('a label names and activates its control', async () => {
  for (const library of ['base', 'brutalist', 'duostrap', 'liquid-glass'])
    for (const target of all) {
      const at = `${library}, ${target}`;
      const control = window.document.body.appendChild(window.document.createElement('input'));
      const controller = new AbortController();
      const participant = createLabelParticipant();
      const controlLabel = createControlLabelRef();
      let activations = 0;
      const passive = { naming: false, activation: false };
      participant.attach(control, controller.signal, passive, (live) => {
        if (live()) activations += 1;
      });
      participant.update({ controlLabel });
      const instanceAssociations = Object.freeze({ controlLabel });
      const { part } = loadCompiled(target, irs.get(`${library}/label/root`));
      const props = { instanceAssociations };
      const mounted = await mount(target, { name: 'part', use: part, props, children: ['Text'] });
      try {
        const label =
          target === 'web-components' ? mounted.handle('part') : mounted.host.querySelector('span');
        const isNamed = () => label.id && control.getAttribute('aria-labelledby') === label.id;
        assert.ok(isNamed(), `${at} names the control`);
        await mounted.run(() => dispatchPressCommit(label));
        assert.equal(activations, 1, `${at} activates the control`);
        await mounted.setProps({ instanceAssociations, naming: true, activation: false });
        assert.ok(isNamed(), `${at} still names the control`);
        await mounted.run(() => dispatchPressCommit(label));
        assert.equal(activations, 1, `${at} no longer activates the control`);
      } finally {
        await mounted.dispose();
        controller.abort();
        control.remove();
      }
    }
});
