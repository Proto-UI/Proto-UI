// @vitest-environment happy-dom
/**
 * Cross-leg press lifecycle conformance for C-EVENT-TYPE-0002 (-H, -I, -J, -K)
 * and the maintainer 2026-12-24 rulings (native_split, commit_repeats,
 * pointerup_model, dv4 emit_all_four, pointerup-only four-phase commit).
 *
 * Every scenario drives the Web adapter router (`createWebProtoEventRouter`) and
 * the compiler-emitted Web helper (`bindPress` from packages/compiler/src/support/elements.ts)
 * with identical DOM event sequences and triple-pins:
 *   1. adapter phase arrays equal compiler phase arrays,
 *   2. adapter phase arrays equal the expected canonical arrays,
 *   3. compiler phase arrays equal the expected canonical arrays.
 *
 * Note on window `blur` when idle: the Web adapter intentionally retains a standalone
 * `press.cancel` transient-reset behavior on idle blur (preserving prototype transient
 * state cleanup). That idle-blur-only adapter extension is intentionally excluded from
 * cross-leg equality and pinned separately in one informational test below.
 */
import { afterEach, describe, expect, it } from 'vitest';
import { createWebProtoEventRouter } from '../src/events/web-event-router.ts';
import { bindPress } from '../../../compiler/src/support/elements.ts';

type Phase = 'start' | 'end' | 'cancel' | 'commit';

type LegHandle = {
  el: HTMLButtonElement;
  outside: HTMLButtonElement;
  setEnabled(next: boolean): void;
  focusOutside(): void;
  dispatchWindowBlur(): void;
};

type Step = {
  name: string;
  expected: Phase[];
  run: (h: LegHandle) => void;
};

function createAdapterLeg(initialEnabled = true) {
  const doc = document;
  const el = doc.createElement('button');
  el.type = 'button';
  el.tabIndex = 0;
  el.textContent = 'adapter';
  const outside = doc.createElement('button');
  outside.type = 'button';
  outside.textContent = 'outside-adapter';
  doc.body.append(el, outside);
  el.focus();

  let enabled = initialEnabled;
  const router = createWebProtoEventRouter({
    rootEl: el,
    rootRegistrations: { hasRootRegistration: () => true },
    isEnabled: () => enabled,
  });
  const phases: Phase[] = [];
  for (const type of ['press.start', 'press.end', 'press.cancel', 'press.commit'] as const) {
    router.rootTarget.addEventListener(type, (ev) => {
      phases.push((ev as CustomEvent).type.slice('press.'.length) as Phase);
    });
  }

  return {
    phases,
    handle: {
      el,
      outside,
      setEnabled(next: boolean) {
        enabled = next;
      },
      focusOutside() {
        outside.focus();
      },
      dispatchWindowBlur() {
        el.ownerDocument.defaultView?.dispatchEvent(new Event('blur'));
      },
    } satisfies LegHandle,
    dispose() {
      router.dispose();
      el.remove();
      outside.remove();
    },
  };
}

function createCompilerLeg(initialEnabled = true) {
  const doc = document;
  const el = doc.createElement('button');
  el.type = 'button';
  el.tabIndex = 0;
  el.textContent = 'compiler';
  const outside = doc.createElement('button');
  outside.type = 'button';
  outside.textContent = 'outside-compiler';
  doc.body.append(el, outside);
  el.focus();

  let enabled = initialEnabled;
  const ac = new AbortController();
  const push = (phase: Phase) => () => phases.push(phase);
  const phases: Phase[] = [];
  bindPress(
    el,
    ac.signal,
    {
      start: [push('start')],
      end: [push('end')],
      cancel: [push('cancel')],
      commit: [push('commit')],
    },
    () => enabled
  );

  return {
    phases,
    handle: {
      el,
      outside,
      setEnabled(next: boolean) {
        enabled = next;
      },
      focusOutside() {
        outside.focus();
      },
      dispatchWindowBlur() {
        el.ownerDocument.defaultView?.dispatchEvent(new Event('blur'));
      },
    } satisfies LegHandle,
    dispose() {
      ac.abort();
      el.remove();
      outside.remove();
    },
  };
}

function runSteps(
  makeLeg: (enabled: boolean) => ReturnType<typeof createAdapterLeg>,
  initialEnabled: boolean,
  steps: Step[]
) {
  const leg = makeLeg(initialEnabled);
  const snapshots: Phase[][] = [];
  try {
    for (const step of steps) {
      step.run(leg.handle);
      snapshots.push([...leg.phases]);
    }
    return snapshots;
  } finally {
    leg.dispose();
  }
}

function assertTriplePinned(steps: Step[], initialEnabled = true) {
  const adapterSnapshots = runSteps(createAdapterLeg, initialEnabled, steps);
  const compilerSnapshots = runSteps(createCompilerLeg, initialEnabled, steps);
  const expectedSnapshots = steps.map((s) => s.expected);
  expect(adapterSnapshots, 'adapter snapshots vs compiler snapshots').toEqual(compilerSnapshots);
  expect(adapterSnapshots, 'adapter snapshots vs canonical').toEqual(expectedSnapshots);
  expect(compilerSnapshots, 'compiler snapshots vs canonical').toEqual(expectedSnapshots);
}

const TRIPLE: Phase[] = ['start', 'end', 'commit'];
const key = (
  target: EventTarget,
  type: 'keydown' | 'keyup',
  k: string,
  init: KeyboardEventInit = {}
) =>
  target.dispatchEvent(
    new KeyboardEvent(type, { key: k, bubbles: true, composed: true, cancelable: true, ...init })
  );
const ptr = (target: EventTarget, type: string, init: PointerEventInit = {}) =>
  target.dispatchEvent(
    new PointerEvent(type, {
      bubbles: true,
      composed: true,
      cancelable: true,
      pointerId: 1,
      pointerType: 'mouse',
      button: 0,
      isPrimary: true,
      ...init,
    })
  );

describe('cross-leg press timeline conformance (C-EVENT-TYPE-0002-H..K)', () => {
  afterEach(() => {
    document.body.replaceChildren();
  });

  it('1. Enter single full tap emits one start-end-commit triple and nothing on keyup (-H)', () => {
    assertTriplePinned([
      { name: 'keydown Enter', expected: [...TRIPLE], run: (h) => key(h.el, 'keydown', 'Enter') },
      { name: 'keyup Enter', expected: [...TRIPLE], run: (h) => key(h.el, 'keyup', 'Enter') },
    ]);
  });

  it('2. Enter keydown-only confirms before keyup and keyup adds nothing (-H)', () => {
    assertTriplePinned([
      {
        name: 'keydown-only snapshot',
        expected: [...TRIPLE],
        run: (h) => key(h.el, 'keydown', 'Enter'),
      },
      {
        name: 'late keyup adds nothing',
        expected: [...TRIPLE],
        run: (h) => key(h.el, 'keyup', 'Enter'),
      },
    ]);
  });

  it('3. Enter hold with two auto-repeats emits three independent triples and keyup adds none (-I)', () => {
    const nine: Phase[] = [...TRIPLE, ...TRIPLE, ...TRIPLE];
    assertTriplePinned([
      { name: 'initial keydown', expected: [...TRIPLE], run: (h) => key(h.el, 'keydown', 'Enter') },
      {
        name: 'repeat 1',
        expected: [...TRIPLE, ...TRIPLE],
        run: (h) => key(h.el, 'keydown', 'Enter', { repeat: true }),
      },
      {
        name: 'repeat 2',
        expected: nine,
        run: (h) => key(h.el, 'keydown', 'Enter', { repeat: true }),
      },
      { name: 'keyup after repeats', expected: nine, run: (h) => key(h.el, 'keyup', 'Enter') },
    ]);
  });

  it('4. Space single tap arms on keydown (start only) and confirms on keyup (-H)', () => {
    assertTriplePinned([
      { name: 'Space keydown', expected: ['start'], run: (h) => key(h.el, 'keydown', ' ') },
      { name: 'Space keyup', expected: [...TRIPLE], run: (h) => key(h.el, 'keyup', ' ') },
    ]);
  });

  it('5. Space hold with two repeat keydowns keeps single start and commits once at keyup (-I)', () => {
    assertTriplePinned([
      { name: 'Space keydown', expected: ['start'], run: (h) => key(h.el, 'keydown', ' ') },
      {
        name: 'Space repeat 1',
        expected: ['start'],
        run: (h) => key(h.el, 'keydown', ' ', { repeat: true }),
      },
      {
        name: 'Space repeat 2',
        expected: ['start'],
        run: (h) => key(h.el, 'keydown', ' ', { repeat: true }),
      },
      { name: 'Space keyup', expected: [...TRIPLE], run: (h) => key(h.el, 'keyup', ' ') },
    ]);
  });

  it('6. Space armed then Escape cancels with end-cancel and later keyup is silent (-E, -H)', () => {
    assertTriplePinned([
      { name: 'Space keydown', expected: ['start'], run: (h) => key(h.el, 'keydown', ' ') },
      {
        name: 'Escape',
        expected: ['start', 'end', 'cancel'],
        run: (h) => key(h.el, 'keydown', 'Escape'),
      },
      {
        name: 'late Space keyup',
        expected: ['start', 'end', 'cancel'],
        run: (h) => key(h.el, 'keyup', ' '),
      },
    ]);
  });

  it('7. Space armed then focusout leaving target cancels with end-cancel (-J)', () => {
    assertTriplePinned([
      { name: 'Space keydown', expected: ['start'], run: (h) => key(h.el, 'keydown', ' ') },
      {
        name: 'focusout to outside',
        expected: ['start', 'end', 'cancel'],
        run: (h) =>
          h.el.dispatchEvent(
            new FocusEvent('focusout', { bubbles: true, composed: true, relatedTarget: h.outside })
          ),
      },
      {
        name: 'late Space keyup after focusout',
        expected: ['start', 'end', 'cancel'],
        run: (h) => key(h.el, 'keyup', ' '),
      },
    ]);
  });

  it('8. Space armed then window blur cancels with end-cancel (-J)', () => {
    assertTriplePinned([
      { name: 'Space keydown', expected: ['start'], run: (h) => key(h.el, 'keydown', ' ') },
      {
        name: 'window blur while armed',
        expected: ['start', 'end', 'cancel'],
        run: (h) => h.dispatchWindowBlur(),
      },
      {
        name: 'late Space keyup after blur',
        expected: ['start', 'end', 'cancel'],
        run: (h) => key(h.el, 'keyup', ' '),
      },
    ]);
  });

  it('9. Pointer primary tap inside arms start, commits on pointerup, ignores follow-up click (-J, pointerup_model)', () => {
    assertTriplePinned([
      {
        name: 'pointerdown start snapshot',
        expected: ['start'],
        run: (h) => ptr(h.el, 'pointerdown'),
      },
      {
        name: 'pointerup inside commits',
        expected: [...TRIPLE],
        run: (h) => ptr(h.el, 'pointerup'),
      },
      {
        name: 'follow-up detail:1 click adds nothing',
        expected: [...TRIPLE],
        run: (h) =>
          h.el.dispatchEvent(
            new MouseEvent('click', { bubbles: true, composed: true, detail: 1, button: 0 })
          ),
      },
    ]);
  });

  it('10. Pointer drag release outside cancels once and late capture/up adds nothing (-J)', () => {
    const expected: Phase[] = ['start', 'end', 'cancel'];
    assertTriplePinned([
      { name: 'pointerdown on el', expected: ['start'], run: (h) => ptr(h.el, 'pointerdown') },
      {
        name: 'pointerup outside target',
        expected,
        run: (h) => ptr(h.outside, 'pointerup', { clientX: 200, clientY: 200 }),
      },
      {
        name: 'trailing click on el does not commit',
        expected,
        run: (h) => h.el.dispatchEvent(new MouseEvent('click', { bubbles: true, detail: 1 })),
      },
      {
        name: 'late lostpointercapture outside',
        expected,
        run: (h) => ptr(h.outside, 'lostpointercapture'),
      },
      {
        name: 'late pointerup outside',
        expected,
        run: (h) => ptr(h.outside, 'pointerup'),
      },
    ]);
  });

  // Chromium touch target adjustment can deliver pointerup/click to the switch while
  // leaving pointerup clientX outside the border box. Both legs must accept a
  // stationary retargeted touch as a native activation, and still cancel moved drags.
  const touchAt = (type: string, clientX: number, clientY: number) => (h: LegHandle) => {
    h.el.hasPointerCapture = (() => true) as HTMLButtonElement['hasPointerCapture'];
    const ev = new PointerEvent(type, {
      bubbles: true,
      composed: true,
      cancelable: true,
      pointerId: 1,
      pointerType: 'touch',
      button: 0,
      isPrimary: true,
      clientX,
      clientY,
    });
    Object.defineProperty(ev, 'isTrusted', { value: true });
    h.el.dispatchEvent(ev);
  };
  const withOutsidePointHit = (steps: Step[]) => {
    const originalPoint = document.elementFromPoint;
    document.elementFromPoint = (() => document.body) as typeof document.elementFromPoint;
    try {
      assertTriplePinned(steps);
    } finally {
      document.elementFromPoint = originalPoint;
    }
  };

  it('10a. UA-retargeted stationary touch release commits once on both legs (-J)', () => {
    withOutsidePointHit([
      { name: 'touch pointerdown', expected: ['start'], run: touchAt('pointerdown', 144, 216) },
      {
        name: 'stationary touch pointerup with raw point outside root',
        expected: [...TRIPLE],
        run: touchAt('pointerup', 144, 216),
      },
      {
        name: 'trailing detail:1 click adds nothing',
        expected: [...TRIPLE],
        run: (h) =>
          h.el.dispatchEvent(new MouseEvent('click', { bubbles: true, detail: 1, button: 0 })),
      },
    ]);
  });

  it('10b. Touch drag ending outside target cancels on both legs (-J)', () => {
    withOutsidePointHit([
      { name: 'touch pointerdown', expected: ['start'], run: touchAt('pointerdown', 144, 216) },
      {
        name: 'moved touch pointerup outside target',
        expected: ['start', 'end', 'cancel'],
        run: touchAt('pointerup', 190, 216),
      },
    ]);
  });

  it('11. pointercancel while pointer armed emits end-cancel and never commit (-J)', () => {
    assertTriplePinned([
      { name: 'pointerdown', expected: ['start'], run: (h) => ptr(h.el, 'pointerdown') },
      {
        name: 'pointercancel',
        expected: ['start', 'end', 'cancel'],
        run: (h) => ptr(h.el, 'pointercancel'),
      },
    ]);
  });

  it('12. Pointer armed then Escape or window blur emits end-cancel (-J)', () => {
    assertTriplePinned([
      { name: 'pointerdown', expected: ['start'], run: (h) => ptr(h.el, 'pointerdown') },
      {
        name: 'Escape while pointer armed',
        expected: ['start', 'end', 'cancel'],
        run: (h) => key(h.el, 'keydown', 'Escape'),
      },
      {
        name: 'trailing pointerup after Escape',
        expected: ['start', 'end', 'cancel'],
        run: (h) => ptr(h.el, 'pointerup'),
      },
    ]);
    assertTriplePinned([
      { name: 'pointerdown', expected: ['start'], run: (h) => ptr(h.el, 'pointerdown') },
      {
        name: 'window blur while pointer armed',
        expected: ['start', 'end', 'cancel'],
        run: (h) => h.dispatchWindowBlur(),
      },
      {
        name: 'trailing pointerup after blur',
        expected: ['start', 'end', 'cancel'],
        run: (h) => ptr(h.el, 'pointerup'),
      },
    ]);
  });

  it('13. Zero-detail AT / programmatic activation emits commit alone without start/end (-K)', () => {
    assertTriplePinned([
      {
        name: 'programmatic el.click()',
        expected: ['commit'],
        run: (h) => h.el.click(),
      },
      {
        name: 'explicit zero-detail MouseEvent click',
        expected: ['commit', 'commit'],
        run: (h) =>
          h.el.dispatchEvent(new MouseEvent('click', { bubbles: true, composed: true, detail: 0 })),
      },
    ]);
  });

  it('14. Secondary button or non-primary pointerdown never arms on either leg (-J)', () => {
    assertTriplePinned([
      {
        name: 'secondary button:2 pointerdown',
        expected: [],
        run: (h) => ptr(h.el, 'pointerdown', { button: 2 }),
      },
      {
        name: 'non-primary pointerdown',
        expected: [],
        run: (h) => ptr(h.el, 'pointerdown', { isPrimary: false }),
      },
      {
        name: 'pointerup after ineligible downs',
        expected: [],
        run: (h) => ptr(h.el, 'pointerup'),
      },
    ]);
  });

  it('15. Disabled target from start emits no press events for Enter, Space, pointer, or AT click (-H..-K)', () => {
    assertTriplePinned(
      [
        { name: 'disabled Enter keydown', expected: [], run: (h) => key(h.el, 'keydown', 'Enter') },
        { name: 'disabled Space keydown', expected: [], run: (h) => key(h.el, 'keydown', ' ') },
        { name: 'disabled Space keyup', expected: [], run: (h) => key(h.el, 'keyup', ' ') },
        { name: 'disabled pointerdown', expected: [], run: (h) => ptr(h.el, 'pointerdown') },
        { name: 'disabled pointerup', expected: [], run: (h) => ptr(h.el, 'pointerup') },
        { name: 'disabled el.click()', expected: [], run: (h) => h.el.click() },
      ],
      false
    );
  });

  it('16. Space armed while enabled then disabled before keyup emits end then cancel (-C, -E, -H)', () => {
    assertTriplePinned([
      {
        name: 'enabled Space keydown arms',
        expected: ['start'],
        run: (h) => key(h.el, 'keydown', ' '),
      },
      {
        name: 'disable before keyup emits nothing yet',
        expected: ['start'],
        run: (h) => h.setEnabled(false),
      },
      {
        name: 'Space keyup while disabled cancels',
        expected: ['start', 'end', 'cancel'],
        run: (h) => key(h.el, 'keyup', ' '),
      },
    ]);
  });

  it('16b. Pointer armed then disabled before pointerup inside flushes end then cancel, never commit', () => {
    assertTriplePinned([
      {
        name: 'pointerdown while enabled',
        expected: ['start'],
        run: (h) => ptr(h.el, 'pointerdown'),
      },
      { name: 'disable mid-gesture', expected: ['start'], run: (h) => h.setEnabled(false) },
      {
        name: 'pointerup inside while disabled',
        expected: ['start', 'end', 'cancel'],
        run: (h) => ptr(h.el, 'pointerup'),
      },
    ]);
  });

  it('16c. Pointer armed then disabled before pointerup outside flushes end then cancel', () => {
    assertTriplePinned([
      {
        name: 'pointerdown while enabled',
        expected: ['start'],
        run: (h) => ptr(h.el, 'pointerdown'),
      },
      { name: 'disable mid-gesture', expected: ['start'], run: (h) => h.setEnabled(false) },
      {
        name: 'pointerup outside while disabled',
        expected: ['start', 'end', 'cancel'],
        run: (h) => ptr(h.outside, 'pointerup'),
      },
    ]);
  });

  it('16d. Pointer armed then disabled before pointercancel flushes end then cancel', () => {
    assertTriplePinned([
      {
        name: 'pointerdown while enabled',
        expected: ['start'],
        run: (h) => ptr(h.el, 'pointerdown'),
      },
      { name: 'disable mid-gesture', expected: ['start'], run: (h) => h.setEnabled(false) },
      {
        name: 'pointercancel while disabled',
        expected: ['start', 'end', 'cancel'],
        run: (h) => ptr(h.el, 'pointercancel'),
      },
    ]);
  });

  it('16e. Pointer armed then disabled before window blur flushes end then cancel', () => {
    assertTriplePinned([
      {
        name: 'pointerdown while enabled',
        expected: ['start'],
        run: (h) => ptr(h.el, 'pointerdown'),
      },
      { name: 'disable mid-gesture', expected: ['start'], run: (h) => h.setEnabled(false) },
      {
        name: 'window blur while disabled and armed',
        expected: ['start', 'end', 'cancel'],
        run: (h) => h.dispatchWindowBlur(),
      },
    ]);
  });

  it('16f. Space armed then disabled before Escape keydown flushes end then cancel', () => {
    assertTriplePinned([
      {
        name: 'Space keydown while enabled',
        expected: ['start'],
        run: (h) => key(h.el, 'keydown', ' '),
      },
      { name: 'disable mid-gesture', expected: ['start'], run: (h) => h.setEnabled(false) },
      {
        name: 'Escape keydown while disabled',
        expected: ['start', 'end', 'cancel'],
        run: (h) => key(h.el, 'keydown', 'Escape'),
      },
      {
        name: 'late Space keyup after cancel',
        expected: ['start', 'end', 'cancel'],
        run: (h) => key(h.el, 'keyup', ' '),
      },
    ]);
  });

  it('re-enable recovery: cancel flush while disabled leaves no stale state; fresh Space, Enter and pointer taps commit cleanly', () => {
    assertTriplePinned([
      {
        name: 'Space keydown while enabled',
        expected: ['start'],
        run: (h) => key(h.el, 'keydown', ' '),
      },
      { name: 'disable mid-Space', expected: ['start'], run: (h) => h.setEnabled(false) },
      {
        name: 'Space keyup cancels while disabled',
        expected: ['start', 'end', 'cancel'],
        run: (h) => key(h.el, 'keyup', ' '),
      },
      {
        name: 're-enable emits nothing by itself',
        expected: ['start', 'end', 'cancel'],
        run: (h) => h.setEnabled(true),
      },
      {
        name: 'fresh Space tap after re-enable',
        expected: ['start', 'end', 'cancel', 'start', 'end', 'commit'],
        run: (h) => {
          key(h.el, 'keydown', ' ');
          key(h.el, 'keyup', ' ');
        },
      },
      {
        name: 'fresh Enter tap after re-enable',
        expected: ['start', 'end', 'cancel', 'start', 'end', 'commit', 'start', 'end', 'commit'],
        run: (h) => {
          key(h.el, 'keydown', 'Enter');
          key(h.el, 'keyup', 'Enter');
        },
      },
      {
        name: 'fresh pointer tap after re-enable',
        expected: [
          'start',
          'end',
          'cancel',
          'start',
          'end',
          'commit',
          'start',
          'end',
          'commit',
          'start',
          'end',
          'commit',
        ],
        run: (h) => {
          ptr(h.el, 'pointerdown');
          ptr(h.el, 'pointerup');
        },
      },
    ]);
  });

  it('re-enable recovery after pointer mid-gesture disable cancel', () => {
    assertTriplePinned([
      {
        name: 'pointerdown while enabled',
        expected: ['start'],
        run: (h) => ptr(h.el, 'pointerdown'),
      },
      { name: 'disable mid-pointer', expected: ['start'], run: (h) => h.setEnabled(false) },
      {
        name: 'pointerup cancels while disabled',
        expected: ['start', 'end', 'cancel'],
        run: (h) => ptr(h.el, 'pointerup'),
      },
      { name: 're-enable', expected: ['start', 'end', 'cancel'], run: (h) => h.setEnabled(true) },
      {
        name: 'fresh pointer tap commits once',
        expected: ['start', 'end', 'cancel', 'start', 'end', 'commit'],
        run: (h) => {
          ptr(h.el, 'pointerdown');
          ptr(h.el, 'pointerup');
        },
      },
    ]);
  });

  it('disabled idle window blur and disabled el.click() stay silent on both legs', () => {
    assertTriplePinned(
      [
        { name: 'disabled window blur idle', expected: [], run: (h) => h.dispatchWindowBlur() },
        { name: 'disabled el.click()', expected: [], run: (h) => h.el.click() },
      ],
      false
    );
  });

  it('informational: adapter idle window blur preserves standalone press.cancel (not compared cross-leg)', () => {
    const leg = createAdapterLeg();
    try {
      leg.handle.dispatchWindowBlur();
      expect(leg.phases).toEqual(['cancel']);
      leg.handle.setEnabled(false);
      leg.handle.dispatchWindowBlur();
      expect(leg.phases).toEqual(['cancel']);
    } finally {
      leg.dispose();
    }
  });

  it('informational: real focus move to outside element cancels armed Space on both legs', () => {
    assertTriplePinned([
      { name: 'Space keydown', expected: ['start'], run: (h) => key(h.el, 'keydown', ' ') },
      {
        name: 'outside.focus() focusout',
        expected: ['start', 'end', 'cancel'],
        run: (h) => h.focusOutside(),
      },
    ]);
  });
});
