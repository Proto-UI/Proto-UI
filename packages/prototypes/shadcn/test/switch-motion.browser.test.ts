// @vitest-environment node
import { build } from 'esbuild';
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { tmpdir } from 'node:os';
import { beforeAll, afterAll, describe, it, expect } from 'vitest';
import { launchBrowser } from '../../../../apps/www/test/helpers/browser-harness';
import { collectProtoStyleTokens } from '../../../cli/src/services/prototype-style-tokens';
import {
  renderProtoStyleTokenCss,
  renderProtoShadowSplitStyleArtifact,
  renderPrefixedThemeCss,
} from '../../../cli/src/services/proto-style-css';
import { SHADCN_THEME_CSS } from '../../../cli/src/legacy/type';
import { SHADCN_STYLE_TOKENS } from '../../../cli/src/generated/shadcn-style-tokens';
import {
  assertNativeTapRoute,
  assertNoAuthoredOutsideHit,
  measureNativeButtonControl,
} from './switch-native-input-evidence';
const output =
  process.env.PUI_FEATURE_EVIDENCE_DIR ?? path.join(tmpdir(), 'pui-switch-consumer-evidence');
let browser: Awaited<ReturnType<typeof launchBrowser>>, script: string, tokens: string[];
beforeAll(async () => {
  await mkdir(output, { recursive: true });
  tokens = (await collectProtoStyleTokens('packages/prototypes/shadcn/src/switch')).map((token) => {
    if (typeof token !== 'string') throw new TypeError('Expected a collected style token string');
    return token;
  });
  const built = await build({
    stdin: {
      contents: `
 export {switchRoot,switchThumb} from './packages/prototypes/shadcn/src/switch';
 export {AdaptToWebComponent as adapt} from './packages/adapters/web-component/src/adapt';
 export {setElementProps} from './packages/adapters/web-component/src/props';
 export {createCanonicalMotionPalette as palette} from './apps/www/src/components/PrototypePreviewer/canonical-motion-palette';
 `,
      resolveDir: process.cwd(),
      loader: 'ts',
    },
    bundle: true,
    write: false,
    format: 'iife',
    globalName: 'SwitchConsumer',
    platform: 'browser',
    tsconfig: 'tsconfig.json',
  });
  script = built.outputFiles[0].text;
  browser = await launchBrowser();
}, 30000);
// Allow installed Chromium process teardown; behavior assertions keep their own budgets.
afterAll(async () => browser?.close(), 30000);

describe.each(
  (['default', 'sm'] as const).flatMap((size) => [16, 32].map((font) => ({ size, font })))
)('Shadcn $size settled directional endpoints at $font px root font', ({ size, font }) => {
  it('mirrors every profile inside its track across direction and drag-mode changes', async () => {
    const page = await browser.newPage();
    const observations: unknown[] = [];
    const errors: string[] = [];
    page.on('pageerror', (error) => errors.push(String(error)));
    try {
      await page.route('**/*', (route) => route.abort());
      await page.emulateMedia({ colorScheme: 'light', reducedMotion: 'reduce' });
      await page.setContent(
        '<main style="padding:24px"><h1>Switch directional endpoints</h1></main>'
      );
      await page.addStyleTag({
        // Exercise the CSS closure shipped by CLI presets as well as the source prototype.
        content:
          renderPrefixedThemeCss(SHADCN_THEME_CSS) +
          '\n' +
          renderProtoStyleTokenCss(SHADCN_STYLE_TOKENS),
      });
      await page.addScriptTag({ content: script });
      await page.evaluate(
        ({ size, font }) => {
          const p = (window as any).SwitchConsumer;
          document.documentElement.style.fontSize = `${font}px`;
          const Root = p.adapt(p.switchRoot),
            Thumb = p.adapt(p.switchThumb);
          (window as any).directionalSwitches = [];
          (window as any).directionalRequests = [];
          for (const profile of [
            'new-york-v4',
            'vega',
            'nova',
            'maia',
            'lyra',
            'mira',
            'luma',
            'sera',
            'rhea',
          ].filter((profile) => font === 16 || profile === 'sera')) {
            for (const direction of ['ltr', 'rtl']) {
              const row = document.createElement('div');
              row.style.cssText = 'display:flex;align-items:center;gap:16px;margin:12px 0';
              const label = document.createElement('span');
              label.textContent = `${profile} / ${direction}`;
              label.style.width = '180px';
              const ancestor = document.createElement('div');
              ancestor.dir = direction === 'ltr' ? 'rtl' : 'ltr';
              const root = new Root(),
                thumb = new Thumb();
              p.setElementProps(root, { styleProfile: profile, size, direction, checked: false });
              root.append(thumb);
              root.addEventListener('checkedChange', (event: Event) => {
                (window as any).directionalRequests.push((event as CustomEvent).detail);
              });
              ancestor.append(root);
              row.append(label, ancestor);
              document.querySelector('main')!.append(row);
              (window as any).directionalSwitches.push({ profile, direction, root, thumb });
            }
          }
        },
        { size, font }
      );
      const endpoints = new Map<string, number>();
      for (const checked of [false, true]) {
        for (const flipped of [false, true, false]) {
          for (const draggable of [false, true, false]) {
            const measured = await page.evaluate(
              async ({ size, checked, flipped, draggable }) => {
                const w = window as any;
                for (const item of w.directionalSwitches) {
                  const direction = flipped
                    ? item.direction === 'ltr'
                      ? 'rtl'
                      : 'ltr'
                    : item.direction;
                  w.SwitchConsumer.setElementProps(item.root, {
                    styleProfile: item.profile,
                    size,
                    checked,
                    draggable,
                    direction,
                  });
                }
                await new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));
                await Promise.all(
                  document.getAnimations().map((animation) => animation.finished.catch(() => {}))
                );
                await new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));
                return w.directionalSwitches.map((item: any) => {
                  const root = item.root.getBoundingClientRect(),
                    thumb = item.thumb.getBoundingClientRect();
                  return {
                    profile: item.profile,
                    direction: flipped
                      ? item.direction === 'ltr'
                        ? 'rtl'
                        : 'ltr'
                      : item.direction,
                    computedDirection: getComputedStyle(item.root).direction,
                    checked: item.root.getAttribute('aria-checked'),
                    width: root.width,
                    thumbWidth: thumb.width,
                    leftGap: thumb.left - root.left,
                    rightGap: root.right - thumb.right,
                  };
                }) as {
                  profile: string;
                  direction: string;
                  computedDirection: string;
                  checked: string;
                  width: number;
                  thumbWidth: number;
                  leftGap: number;
                  rightGap: number;
                }[];
              },
              { size, checked, flipped, draggable }
            );
            observations.push({ checked, flipped, draggable, measured });
            for (const item of measured) {
              const label = `${item.profile}/${size}/${item.direction}/checked=${checked}/draggable=${draggable}`;
              expect(item.computedDirection, label).toBe(item.direction);
              expect(item.checked, label).toBe(String(checked));
              expect(item.thumbWidth, label).toBeGreaterThan(0);
              expect(item.leftGap, label).toBeGreaterThanOrEqual(-0.25);
              expect(item.rightGap, label).toBeGreaterThanOrEqual(-0.25);
              const mirror = measured.find(
                (other) => other.profile === item.profile && other.direction !== item.direction
              )!;
              expect(Math.abs(item.leftGap - mirror.rightGap), label).toBeLessThan(0.25);
              const key = `${item.profile}/${item.direction}/${checked}`;
              if (!endpoints.has(key)) endpoints.set(key, item.leftGap);
              expect(Math.abs(item.leftGap - endpoints.get(key)!), label).toBeLessThan(0.25);
              if (checked) {
                const movement =
                  item.leftGap - endpoints.get(`${item.profile}/${item.direction}/false`)!;
                expect((item.direction === 'ltr' ? 1 : -1) * movement, label).toBeGreaterThan(2);
              }
            }
            expect(await page.evaluate(() => (window as any).directionalRequests)).toEqual([]);
          }
        }
      }
      expect(errors).toEqual([]);
    } finally {
      try {
        await writeFile(
          path.join(output, `switch-${size}-${font}-directional-endpoints.json`),
          JSON.stringify(
            { size, font, browserVersion: browser.version(), observations, errors },
            null,
            2
          )
        );
        await page.screenshot({
          path: path.join(output, `switch-${size}-${font}-directional-endpoints.png`),
          fullPage: true,
        });
      } finally {
        await page.close();
      }
    }
  }, 30000);
});

describe.each(['default', 'sm'] as const)('New York %s Switch', (size) => {
  for (const scope of ['document', 'shadow'] as const)
    for (const font of [16, 32])
      it(`${scope} root ${font}px records actual consumer motion and activation`, async () => {
        const page = await browser.newPage({ hasTouch: true });
        const samples: unknown[] = [];
        const errors: string[] = [];
        page.on('pageerror', (error) => errors.push(String(error)));
        try {
          await page.route('**/*', (route) => route.abort());
          await page.emulateMedia({ colorScheme: 'light', reducedMotion: 'no-preference' });
          await page.setContent(
            '<main style="padding:80px;min-height:280px"><h1>Shadcn Switch prototype</h1><div id="mount" style="margin:60px"></div></main>'
          );
          await page.addScriptTag({ content: script });
          await page.evaluate(
            ({ scope, font, size, css, theme, artifact }) => {
              const p = (window as any).SwitchConsumer;
              document.documentElement.style.fontSize = font + 'px';
              document.documentElement.classList.add('light');
              const style = document.createElement('style');
              style.textContent = theme + '\n' + css;
              document.head.append(style);
              (window as any).themeSheet = style.sheet;
              const diagnostics: unknown[] = [];
              let paletteBindings = 0;
              (window as any).motionDiagnostics = diagnostics;
              const options: any = {
                residentMotion: {
                  palette(surface: HTMLElement) {
                    paletteBindings++;
                    return p.palette(surface);
                  },
                  diagnostics: (reasons: readonly string[]) => {
                    if (reasons.length) diagnostics.push({ now: performance.now(), reasons });
                  },
                },
              };
              if (scope === 'shadow')
                options.shadow = { mode: 'open', presentation: 'split', styleArtifact: artifact };
              const Root = p.adapt(p.switchRoot, options),
                Thumb = p.adapt(p.switchThumb, options);
              const root = new Root(),
                thumb = new Thumb() as HTMLElement;
              p.setElementProps(root, { size });
              root.id = 'subject';
              thumb.id = 'thumb';
              root.append(thumb);
              document.querySelector('#mount')!.append(root);
              (window as any).subject = root;
              (window as any).thumb = thumb;
              (window as any).sampleSwitch = () => {
                const surface = (root.shadowRoot?.querySelector('[part="surface"]') ??
                  root) as HTMLElement;
                const thumbSurface = (thumb.shadowRoot?.querySelector('[part="surface"]') ??
                  thumb) as HTMLElement;
                const r = surface.getBoundingClientRect(),
                  t = thumbSurface.getBoundingClientRect(),
                  s = getComputedStyle(surface),
                  ts = getComputedStyle(thumbSurface);
                const canvas = document.createElement('canvas');
                canvas.width = canvas.height = 1;
                const context = canvas.getContext('2d')!;
                context.fillStyle = s.backgroundColor;
                context.fillRect(0, 0, 1, 1);
                const rgba = Array.from(context.getImageData(0, 0, 1, 1).data);
                return {
                  rgba,
                  now: performance.now(),
                  checked: root.getExposes().checked.get(),
                  root: { x: r.x, y: r.y, width: r.width, height: r.height },
                  thumb: { x: t.x, y: t.y, width: t.width, height: t.height },
                  color: s.backgroundColor,
                  translate: ts.translate,
                  transform: s.transform,
                  radius: s.borderRadius,
                  inlineColor: surface.style.getPropertyValue('background-color'),
                  rootTransitions: surface
                    .getAnimations()
                    .flatMap((animation) =>
                      animation instanceof CSSTransition ? [animation.transitionProperty] : []
                    ),
                  thumbTransitions: [thumb, thumbSurface].flatMap((element) =>
                    element
                      .getAnimations()
                      .flatMap((animation) =>
                        animation instanceof CSSTransition ? [animation.transitionProperty] : []
                      )
                  ),
                  reducedMotion: matchMedia('(prefers-reduced-motion: reduce)').matches,
                  transitionStyles: [root, surface, thumb, thumbSurface].map((element) => {
                    const style = getComputedStyle(element);
                    return {
                      property: style.transitionProperty,
                      duration: style.transitionDuration,
                      inline: element.style.transitionProperty,
                    };
                  }),
                  paletteBindings,
                  tokens: surface.getAttribute('data-pui-style'),
                  diagnostics: [...diagnostics],
                };
              };
              // Diagnostic observers only: retain the native input, timing and assertions.
              // `precedingStage` names the last sample, not an inferred native action.
              const nativeEvents: unknown[] = [],
                checkpoints: unknown[] = [];
              const stateChanges: unknown[] = [],
                exposedChanges: unknown[] = [],
                authoredHitSnapshots: unknown[] = [];
              let precedingStage = 'setup';
              let precedingCheckpointId = 0;
              let requestedInput: unknown = null;
              let nextEventId = 0;
              const eventIds = new WeakMap<Event, number>();
              const checkedHandle = root.getExposes().checked;
              const offChecked = checkedHandle.subscribe(
                (change: { type: string; prev?: boolean; next?: boolean }) => {
                  if (change.type === 'next')
                    stateChanges.push({
                      precedingCheckpointId,
                      now: performance.now(),
                      prev: change.prev,
                      next: change.next,
                    });
                }
              );
              const recordCheckedChange = (event: Event) => {
                exposedChanges.push({
                  precedingCheckpointId,
                  now: performance.now(),
                  checked: (event as CustomEvent).detail.checked,
                });
              };
              root.addEventListener('checkedChange', recordCheckedChange, { passive: true });
              const describeTarget = (target: EventTarget | null): string => {
                if (target === window) return 'window';
                if (target === document) return 'document';
                if (target instanceof ShadowRoot)
                  return '#shadow-root:' + describeTarget(target.host);
                if (target instanceof Element)
                  return (
                    target.localName +
                    (target.id ? '#' + target.id : '') +
                    (target.hasAttribute('part')
                      ? '[part=' + target.getAttribute('part') + ']'
                      : '')
                  );
                return target instanceof Node ? target.nodeName : String(target);
              };
              const rect = (element: Element) => {
                const r = element.getBoundingClientRect();
                return { x: r.x, y: r.y, width: r.width, height: r.height };
              };
              const geometry = () => ({
                rootHost: rect(root),
                rootSurface: rect(root.shadowRoot?.querySelector('[part="surface"]') ?? root),
                thumbHost: rect(thumb),
                thumbSurface: rect(thumb.shadowRoot?.querySelector('[part="surface"]') ?? thumb),
              });
              const pointHit = (x: number, y: number) => ({
                x,
                y,
                document: describeTarget(document.elementFromPoint(x, y)),
                documentStack: document.elementsFromPoint(x, y).map(describeTarget),
                rootShadow: root.shadowRoot
                  ? describeTarget(root.shadowRoot.elementFromPoint(x, y))
                  : null,
              });
              const recordNative = (event: Event) => {
                let eventId = eventIds.get(event);
                if (eventId === undefined) {
                  eventId = ++nextEventId;
                  eventIds.set(event, eventId);
                }
                const pointer = event as PointerEvent;
                const touch = event as TouchEvent;
                const changedTouches = Array.from(touch.changedTouches ?? []).map((point) => ({
                  identifier: point.identifier,
                  clientX: point.clientX,
                  clientY: point.clientY,
                  radiusX: point.radiusX,
                  radiusY: point.radiusY,
                  force: point.force,
                  target: describeTarget(point.target),
                }));
                nativeEvents.push({
                  eventId,
                  type: event.type,
                  eventPhase: event.eventPhase,
                  precedingStage,
                  precedingCheckpointId,
                  requestedInput,
                  now: performance.now(),
                  timeStamp: event.timeStamp,
                  isTrusted: event.isTrusted,
                  cancelable: event.cancelable,
                  defaultPrevented: event.defaultPrevented,
                  target: describeTarget(event.target),
                  composedPath: event.composedPath().map(describeTarget),
                  clientX: pointer.clientX,
                  clientY: pointer.clientY,
                  pointerType: pointer.pointerType,
                  pointerId: pointer.pointerId,
                  isPrimary: pointer.isPrimary,
                  width: pointer.width,
                  height: pointer.height,
                  button: pointer.button,
                  detail: pointer.detail,
                  firesTouchEvents: (event as any).sourceCapabilities?.firesTouchEvents ?? null,
                  changedTouches,
                  checked: root.getExposes().checked.get(),
                });
              };
              const eventTypes = [
                'pointerdown',
                'pointerup',
                'pointercancel',
                'touchstart',
                'touchend',
                'touchcancel',
                'mousedown',
                'mouseup',
                'click',
              ];
              for (const type of eventTypes) {
                window.addEventListener(type, recordNative, { capture: true, passive: true });
                window.addEventListener(type, recordNative, { capture: false, passive: true });
              }
              (window as any).switchInputTrace = {
                readStage(stage: string) {
                  const checkpoint = (checkpoints as any[])
                    .filter((entry) => entry.stage === stage)
                    .at(-1);
                  if (!checkpoint) throw new Error('Missing input checkpoint: ' + stage);
                  const inStage = (entry: any) =>
                    entry.precedingCheckpointId === checkpoint.checkpointId;
                  return {
                    checkpoint,
                    nativeEvents: nativeEvents.filter(inStage),
                    stateChanges: stateChanges.filter(inStage),
                    exposedChanges: exposedChanges.filter(inStage),
                  };
                },
                readAuthoredBoundary() {
                  const r = root.getBoundingClientRect();
                  const read = (points: readonly (readonly [string, number, number])[]) =>
                    points.map(([label, x, y]) => {
                      const hit = document.elementFromPoint(x, y);
                      return {
                        label,
                        x,
                        y,
                        target: describeTarget(hit),
                        ownedHit: hit === root || (!!hit && root.contains(hit)),
                      };
                    });
                  const style = getComputedStyle(root);
                  const pseudo = (name: string) => {
                    const value = getComputedStyle(root, name);
                    return {
                      content: value.content,
                      position: value.position,
                      inset: value.getPropertyValue('inset'),
                      pointerEvents: value.pointerEvents,
                    };
                  };
                  const snapshot = {
                    now: performance.now(),
                    snapshotTiming: 'settled-before-input',
                    rootBox: { x: r.x, y: r.y, width: r.width, height: r.height },
                    sampling: 'chromium-1-css-pixel-footprint',
                    samplingScope:
                      'No authored expansion detected at these four 1 CSS pixel footprints; not an arbitrary subpixel guarantee.',
                    staticHitAttribute: root.getAttribute('data-pui-static-hit'),
                    style: {
                      pseudoBefore: pseudo('::before'),
                      pseudoAfter: pseudo('::after'),
                      cssText: root.style.cssText,
                      height: style.height,
                      width: style.width,
                      boxSizing: style.boxSizing,
                      transform: style.transform,
                      zoom: style.zoom,
                    },
                    // Retain the original observations: these half-pixel queries may
                    // overlap the border through Blink's one-pixel query footprint.
                    diagnosticHalfPixelPoints: read([
                      ['left', r.x - 0.5, r.y + r.height / 2],
                      ['right', r.right + 0.5, r.y + r.height / 2],
                      ['top', r.x + r.width / 2, r.y - 0.5],
                      ['bottom', r.x + r.width / 2, r.bottom + 0.5],
                    ]),
                    outsidePoints: read([
                      ['left', r.x - 1, r.y + r.height / 2],
                      ['right', r.right, r.y + r.height / 2],
                      ['top', r.x + r.width / 2, r.y - 1],
                      ['bottom', r.x + r.width / 2, r.bottom],
                    ]),
                  };
                  authoredHitSnapshots.push(snapshot);
                  return snapshot;
                },
                checkpoint(stage: string, input: unknown, checked: boolean) {
                  precedingStage = stage;
                  precedingCheckpointId += 1;
                  requestedInput = input;
                  const requested = input as { x?: number; y?: number } | null;
                  checkpoints.push({
                    stage,
                    checkpointId: precedingCheckpointId,
                    requestedInput,
                    checked,
                    now: performance.now(),
                    // These are pre-request facts, never dispatch-time hit-test claims.
                    snapshotTiming: requested ? 'pre-request-checkpoint' : 'after-original-sample',
                    geometry: requested ? geometry() : null,
                    pointHit:
                      requested &&
                      typeof requested.x === 'number' &&
                      typeof requested.y === 'number'
                        ? pointHit(requested.x, requested.y)
                        : null,
                    staticHitAttribute: root.getAttribute('data-pui-static-hit'),
                  });
                },
                finish() {
                  const cleanupErrors: string[] = [];
                  const release = (cleanup: () => void) => {
                    try {
                      cleanup();
                    } catch (error) {
                      cleanupErrors.push(String(error));
                    }
                  };
                  // The original exposed handle is invalid after the remount test;
                  // subscribe returns an unwrapped disposer that remains releasable.
                  release(offChecked);
                  release(() => root.removeEventListener('checkedChange', recordCheckedChange));
                  for (const type of eventTypes) {
                    release(() => window.removeEventListener(type, recordNative, true));
                    release(() => window.removeEventListener(type, recordNative, false));
                  }
                  return {
                    nativeEvents,
                    checkpoints,
                    stateChanges,
                    exposedChanges,
                    authoredHitSnapshots,
                    cleanupErrors,
                    environment: {
                      userAgent: navigator.userAgent,
                      devicePixelRatio,
                      viewport: {
                        width: innerWidth,
                        height: innerHeight,
                        scale: visualViewport?.scale ?? null,
                      },
                    },
                  };
                },
              };
            },
            {
              scope,
              font,
              size,
              css: renderProtoStyleTokenCss(tokens),
              theme: renderPrefixedThemeCss(SHADCN_THEME_CSS),
              artifact: renderProtoShadowSplitStyleArtifact(tokens),
            }
          );
          const sample = async (
            stage: string,
            requestedInput: { kind: string; x: number; y: number } | null = null
          ) => {
            const value = await page.evaluate(
              ({ stage, requestedInput }) => {
                const w = window as any;
                const value = w.sampleSwitch();
                w.switchInputTrace.checkpoint(stage, requestedInput, value.checked);
                return value;
              },
              { stage, requestedInput }
            );
            samples.push({ stage, ...value });
            return value;
          };
          const setProps = (props: Record<string, unknown>) =>
            page.evaluate(
              ({ size, props }) => {
                const w = window as any;
                w.SwitchConsumer.setElementProps(w.subject, { ...props, size });
              },
              { size, props }
            );
          await page.waitForTimeout(100);
          const initial = await sample('initial');
          expect(initial.root.width).toBeCloseTo(font * (size === 'sm' ? 1.5 : 2), 1);
          expect(initial.root.height).toBeCloseTo(font * (size === 'sm' ? 0.875 : 1.15), 1);
          expect(initial.thumb.height).toBeCloseTo(font * (size === 'sm' ? 0.75 : 1), 1);
          expect(initial.thumb.width).toBeCloseTo(font * (size === 'sm' ? 0.75 : 1), 1);
          expect(initial.inlineColor).toBe('');
          expect(initial.checked).toBe(false);
          // Props-driven size changes are tested separately from native activation.
          await page.evaluate(() => {
            const w = window as any;
            w.sizeChangeEvents = [];
            w.sizeChangeListener = (event: CustomEvent) => w.sizeChangeEvents.push(event.detail);
            w.subject.addEventListener('checkedChange', w.sizeChangeListener);
          });
          for (const nextSize of ['default', 'sm', 'default', size] as const) {
            await page.evaluate((size) => {
              const w = window as any;
              w.SwitchConsumer.setElementProps(w.subject, { size });
            }, nextSize);
            await page.waitForTimeout(190);
            const resized = await sample(`size-${nextSize}`);
            expect(resized.root.width).toBeCloseTo(font * (nextSize === 'sm' ? 1.5 : 2), 1);
            expect(resized.root.height).toBeCloseTo(font * (nextSize === 'sm' ? 0.875 : 1.15), 1);
            expect(resized.thumb.width).toBeCloseTo(font * (nextSize === 'sm' ? 0.75 : 1), 1);
            expect(resized.checked).toBe(false);
          }
          expect(
            await page.evaluate(() => {
              const w = window as any;
              w.subject.removeEventListener('checkedChange', w.sizeChangeListener);
              return w.sizeChangeEvents;
            })
          ).toEqual([]);
          await page.screenshot({
            path: path.join(output, `switch-${scope}-${size}-${font}-initial.png`),
            fullPage: true,
          });
          await page.mouse.move(
            initial.root.x + initial.root.width / 2,
            initial.root.y + initial.root.height / 2
          );
          await page.mouse.down();
          const uncheckedPressed = await sample('unchecked-hover-pressed');
          expect(uncheckedPressed.color).toBe(initial.color);
          expect(uncheckedPressed.transform).toBe(initial.transform);
          await page.mouse.move(2, 2);
          await page.mouse.up();
          await page.evaluate(() => {
            const root = (window as any).subject as HTMLElement;
            const owner = root.shadowRoot?.querySelector<HTMLElement>('[part~="surface"]') ?? root;
            owner.click();
          });
          await page.waitForTimeout(45);
          const middle = await sample('forward-midpoint');
          const travel = initial.thumb.width - 2;
          expect(middle.checked).toBe(true);
          expect(middle.thumb.x - initial.thumb.x).toBeGreaterThan(0);
          expect(middle.thumb.x - initial.thumb.x).toBeLessThan(travel);
          expect(middle.color).not.toBe(initial.color);
          expect(middle.inlineColor).toBe('');
          expect(middle.rootTransitions).toContain('background-color');
          expect(middle.thumbTransitions).toContain('transform');
          expect(middle.paletteBindings).toBe(0);
          const reverse = await page.evaluate(() => {
            const before = (window as any).sampleSwitch();
            const root = (window as any).subject as HTMLElement;
            (root.shadowRoot?.querySelector<HTMLElement>('[part~="surface"]') ?? root).click();
            return { before, after: (window as any).sampleSwitch() };
          });
          samples.push({ stage: 'reverse', ...reverse });
          expect(Math.abs(reverse.before.thumb.x - reverse.after.thumb.x)).toBeLessThan(2);
          await page.waitForTimeout(20);
          await page.evaluate(() => {
            const root = (window as any).subject as HTMLElement;
            const owner = root.shadowRoot?.querySelector<HTMLElement>('[part~="surface"]') ?? root;
            owner.click();
          });
          await page.waitForTimeout(200);
          const end = await sample('settled');
          expect(end.thumb.x - initial.thumb.x).toBeCloseTo(travel, 1);
          expect(end.inlineColor).toBe('');
          expect(end.color).not.toBe(initial.color);
          for (let channel = 0; channel < 3; channel++) {
            expect(middle.rgba[channel]).toBeGreaterThan(
              Math.min(initial.rgba[channel], end.rgba[channel])
            );
            expect(middle.rgba[channel]).toBeLessThan(
              Math.max(initial.rgba[channel], end.rgba[channel])
            );
          }
          await page.mouse.move(
            initial.root.x + initial.root.width / 2,
            initial.root.y + initial.root.height / 2
          );
          await page.mouse.down();
          const pressed = await sample('hover-pressed');
          expect(pressed.color).toBe(end.color);
          expect(pressed.transform).toBe(end.transform);
          await page.mouse.move(2, 2);
          await page.mouse.up();
          // New York does not declare the Nova pseudo-element acquisition area.
          assertNoAuthoredOutsideHit(
            await page.evaluate(() => (window as any).switchInputTrace.readAuthoredBoundary())
          );
          for (const [edge, x, y] of [
            ['left', initial.root.x - 4, initial.root.y + initial.root.height / 2],
            [
              'right',
              initial.root.x + initial.root.width + 4,
              initial.root.y + initial.root.height / 2,
            ],
            ['top', initial.root.x + initial.root.width / 2, initial.root.y - 3],
            [
              'bottom',
              initial.root.x + initial.root.width / 2,
              initial.root.y + initial.root.height + 4,
            ],
          ] as const) {
            const before = await sample('before-' + edge, { kind: 'mouse-click', x, y });
            await page.mouse.click(x, y);
            await page.waitForTimeout(190);
            expect((await sample('outside-' + edge)).checked).toBe(before.checked);
          }
          const centerBefore = await sample('before-center-pointer', {
            kind: 'mouse-click',
            x: initial.root.x + initial.root.width / 2,
            y: initial.root.y + initial.root.height / 2,
          });
          await page.mouse.click(
            initial.root.x + initial.root.width / 2,
            initial.root.y + initial.root.height / 2
          );
          await page.waitForTimeout(190);
          expect((await sample('center-pointer')).checked).toBe(!centerBefore.checked);
          const touchCenterBefore = await sample('before-center-touch', {
            kind: 'touchscreen-tap',
            x: initial.root.x + initial.root.width / 2,
            y: initial.root.y + initial.root.height / 2,
          });
          await page.touchscreen.tap(
            initial.root.x + initial.root.width / 2,
            initial.root.y + initial.root.height / 2
          );
          await page.waitForTimeout(190);
          expect((await sample('center-touch')).checked).toBe(!touchCenterBefore.checked);
          const readStage = (stage: string) =>
            page.evaluate((stage) => (window as any).switchInputTrace.readStage(stage), stage);
          assertNativeTapRoute(
            await readStage('before-center-touch'),
            'shadcn-switch-root#subject',
            !touchCenterBefore.checked,
            true
          );
          const beforeTouch = await sample('before-touch', {
            kind: 'touchscreen-tap',
            x: initial.root.x - 4,
            y: initial.root.y + initial.root.height / 2,
          });
          await page.touchscreen.tap(initial.root.x - 4, initial.root.y + initial.root.height / 2);
          await page.waitForTimeout(190);
          const afterTouch = await sample('touch-outside');
          const nearTouchTrace = await readStage('before-touch');
          expect(nearTouchTrace.checkpoint.checked).toBe(beforeTouch.checked);
          expect(nearTouchTrace.checkpoint.pointHit.documentStack).not.toContain(
            'shadcn-switch-root#subject'
          );
          expect(nearTouchTrace.checkpoint.staticHitAttribute).toBeNull();
          // 0718 recorded a trusted UA-retargeted click here. Raw x outside the
          // border box must not override the browser's native activation target.
          assertNativeTapRoute(nearTouchTrace, 'shadcn-switch-root#subject', afterTouch.checked);
          const farTouchBefore = await sample('before-far-touch', {
            kind: 'touchscreen-tap',
            x: initial.root.x - 40,
            y: initial.root.y + initial.root.height / 2,
          });
          await page.touchscreen.tap(initial.root.x - 40, initial.root.y + initial.root.height / 2);
          await page.waitForTimeout(190);
          const farTouchAfter = await sample('far-touch-outside');
          expect(farTouchAfter.checked).toBe(farTouchBefore.checked);
          assertNativeTapRoute(
            await readStage('before-far-touch'),
            'shadcn-switch-root#subject',
            farTouchAfter.checked,
            false
          );
          await setProps({ checked: false });
          await page.waitForTimeout(190);
          const controlled = await sample('controlled-false');
          await page.mouse.click(
            initial.root.x + initial.root.width / 2,
            initial.root.y + initial.root.height / 2
          );
          await page.mouse.click(initial.root.x - 4, initial.root.y + initial.root.height / 2);
          await page.waitForTimeout(45);
          const refused = await sample('controlled-refused');
          expect(refused.checked).toBe(false);
          expect(refused.thumb.x).toBeCloseTo(controlled.thumb.x, 2);
          expect(refused.color).toBe(controlled.color);
          await page.emulateMedia({ reducedMotion: 'reduce' });
          await setProps({ checked: true });
          await page.waitForTimeout(30);
          const reduced = await sample('reduced');
          expect(reduced.thumb.x - initial.thumb.x).toBeCloseTo(travel, 1);
          expect(reduced.color).toBe(end.color);
          expect(reduced.inlineColor).toBe('');
          expect(reduced.reducedMotion).toBe(true);
          expect(reduced.rootTransitions).toEqual([]);
          expect(reduced.thumbTransitions).toEqual([]);
          await setProps({ checked: true, disabled: true });
          await page.touchscreen.tap(initial.root.x - 4, initial.root.y + initial.root.height / 2);
          expect((await sample('disabled-outside')).checked).toBe(true);
          await page.evaluate(() => {
            const el = (window as any).subject;
            el.remove();
            setTimeout(() => document.querySelector('#mount')!.append(el), 20);
          });
          await page.waitForTimeout(90);
          const reopened = await sample('reopen');
          expect(reopened.checked).toBe(true);
          expect(reopened.root.width).toBeCloseTo(initial.root.width, 1);
          expect(reopened.root.height).toBeCloseTo(initial.root.height, 1);
          expect(reopened.thumb.width).toBeCloseTo(initial.thumb.width, 1);
          expect(reopened.thumb.x - initial.thumb.x).toBeCloseTo(travel, 1);
          expect(reopened.color).toBe(end.color);
          expect(reopened.inlineColor).toBe('');
          expect(errors).toEqual([]);
          expect(
            reopened.diagnostics
              .flatMap((record: any) => record.reasons)
              .filter((reason: string) => reason.startsWith('theme-source-mismatch:'))
          ).toEqual([]);
          await page.screenshot({
            path: path.join(output, `switch-${scope}-${size}-${font}-settled.png`),
            fullPage: true,
          });
          // Silent idle CSSOM mutation: CSS owns settled paint without a perpetual observer frame.
          await page.evaluate(() => {
            const sheet = (window as any).themeSheet as CSSStyleSheet;
            sheet.insertRule('#subject { --pui-primary: rgb(10 20 30); }', sheet.cssRules.length);
          });
          const override = await sample('idle-cssom-override');
          expect(override.color).toBe('rgb(10, 20, 30)');
          expect(override.inlineColor).toBe('');
          await setProps({ checked: false });
          await page.waitForTimeout(190);
          await setProps({ checked: true });
          await page.waitForTimeout(30);
          const mismatched = await sample('next-target-source-mismatch');
          expect(mismatched.color).toBe('rgb(10, 20, 30)');
          expect(mismatched.inlineColor).toBe('');
          expect(mismatched.paletteBindings).toBe(0);
          expect(mismatched.diagnostics).toEqual([]);
          // Sample the canonical authority separately from the public CSS writer.
          const palette = await page.evaluate(() => {
            const w = window as any;
            const root = w.subject as HTMLElement;
            const surface = root.shadowRoot?.querySelector('[part="surface"]') ?? root;
            return w.SwitchConsumer.palette(surface).current();
          });
          expect(palette.colors.primary).toBeUndefined();
          expect(palette.diagnostics).toContain('theme-source-mismatch:primary');
        } finally {
          try {
            const nativeInput = await page
              .evaluate(() => (window as any).switchInputTrace?.finish() ?? null)
              .catch((error) => ({ collectionError: String(error) }));
            await Promise.all([
              writeFile(
                path.join(output, `switch-${scope}-${size}-${font}-samples.json`),
                JSON.stringify({ scope, size, font, samples, errors }, null, 2)
              ),
              writeFile(
                path.join(output, `switch-${scope}-${size}-${font}-native-events.json`),
                JSON.stringify(
                  { scope, size, font, browserVersion: browser.version(), nativeInput },
                  null,
                  2
                )
              ),
            ]);
            expect(nativeInput).not.toBeNull();
            expect(nativeInput).not.toHaveProperty('collectionError');
            expect((nativeInput as any).cleanupErrors).toEqual([]);
          } finally {
            await page.close();
          }
        }
      }, 30000);
});

describe('Independent native HTML button touch-target control', () => {
  for (const scope of ['document', 'shadow'] as const)
    for (const font of [16, 32])
      it(`${scope} root ${font}px records UA targeting and an authored-expansion negative control`, async () => {
        // Match the exact 0718 consumer boxes without importing or executing an upstream widget.
        const box =
          font === 16
            ? { x: 148, y: 206.4375, width: 32, height: 18.390625 }
            : { x: 148, y: 264.875, width: 64, height: 36.796875 };
        const result = await measureNativeButtonControl(browser, scope, box);
        await writeFile(
          path.join(output, `native-button-${scope}-${font}-control.json`),
          JSON.stringify(result, null, 2)
        );
        expect(result.measurementError).toBeNull();
        expect(result.errors).toEqual([]);
        const evidence = result.evidence;
        expect(evidence.baselineBoundary.rootBox).toEqual(box);
        assertNoAuthoredOutsideHit(evidence.baselineBoundary);
        for (const stage of ['near-touch', 'far-touch']) {
          const checkpoint = evidence.checkpoints.find((entry: any) => entry.stage === stage);
          expect(checkpoint.box).toEqual(box);
          expect(checkpoint.ownedPointHit).toBe(false);
          const clicks = evidence.events.filter(
            (event: any) =>
              event.stage === stage && event.type === 'click' && event.eventPhase === 3
          );
          expect(clicks).toHaveLength(1);
          expect(clicks[0].isTrusted).toBe(true);
          expect(clicks[0].pointerType).toBe('touch');
          const changes = evidence.changes.filter((change: any) => change.stage === stage);
          expect(changes).toHaveLength(clicks[0].ownerInPath ? 1 : 0);
          if (stage === 'far-touch') expect(clicks[0].ownerInPath).toBe(false);
        }
        // A real author-created ::after extension is detected at the same x−4 point.
        expect(result.mutation?.ownedPointHit).toBe(true);
        expect(result.mutation?.box).toEqual(box);
        expect(result.mutation?.boundary.outsidePoints.every((point: any) => point.ownedHit)).toBe(
          true
        );
        expect(() => assertNoAuthoredOutsideHit(result.mutation!.boundary)).toThrow(
          /extends outside/
        );
      }, 30000);
});
