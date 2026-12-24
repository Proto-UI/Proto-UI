import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { BrutalistSurfaceRoot } from '../generated/compiled/wc/brutalist-surface-root';
import { BrutalistTextRoot } from '../generated/compiled/wc/brutalist-text-root';
import { ShadcnSurfaceRoot } from '../generated/compiled/wc/shadcn-surface-root';
import { ShadcnTextRoot } from '../generated/compiled/wc/shadcn-text-root';
import { initSiteNativeControls } from './site-native-controls';
import { WEBSITE_SHADCN_THEME_TOKENS } from './PrototypePreviewer/projection-theme';

type Visual = HTMLElement & {
  setProps?: (props: Record<string, unknown>) => void;
  pressed?: boolean;
  variant?: string;
  radius?: string;
  border?: string;
  elevation?: string;
  weight?: string;
};

const probe = {
  propCalls: [] as Array<{ host: HTMLElement; connected: boolean; props: Record<string, unknown> }>,
  mounts: [] as Array<{ host: HTMLElement; props: Record<string, unknown> }>,
};

const releases: Array<() => void> = [];
let writes: Array<{ style: CSSStyleDeclaration; property: string }> = [];

const settle = async () => {
  await new Promise((resolve) => setTimeout(resolve, 0));
  for (let index = 0; index < 12; index++) await Promise.resolve();
};

const visuals = () => [
  ...document.querySelectorAll<Visual>('[data-site-link-content],[data-site-link-text]'),
];

function metrics(host: HTMLElement) {
  return {
    propCalls: probe.propCalls.filter((entry) => entry.host === host).length,
    preConnectPropCalls: probe.propCalls.filter((entry) => entry.host === host && !entry.connected)
      .length,
    foregroundWrites: writes.filter(
      (entry) => entry.style === host.style && entry.property === '--pui-foreground'
    ).length,
    minWidthWrites: writes.filter(
      (entry) => entry.style === host.style && entry.property === 'min-width'
    ).length,
    mounts: probe.mounts.filter((entry) => entry.host === host).length,
  };
}

function spyCompiledPrototype(
  proto: {
    setProps: (props: Record<string, unknown>) => void;
    connectedCallback: () => void;
  },
  readProps: (host: Visual) => Record<string, unknown>
) {
  const originalSetProps = proto.setProps;
  vi.spyOn(proto, 'setProps').mockImplementation(function (
    this: Visual,
    nextProps: Record<string, unknown>
  ) {
    probe.propCalls.push({ host: this, connected: this.isConnected, props: { ...nextProps } });
    return originalSetProps.call(this, nextProps);
  });
  const originalConnect = proto.connectedCallback;
  vi.spyOn(proto, 'connectedCallback').mockImplementation(function (this: Visual) {
    probe.mounts.push({ host: this, props: readProps(this) });
    return originalConnect.call(this);
  });
}

beforeEach(() => {
  probe.propCalls.length = 0;
  probe.mounts.length = 0;
  writes = [];
  for (const token of WEBSITE_SHADCN_THEME_TOKENS)
    document.documentElement.style.setProperty(`--pui-${token}`, '#222222');
  document.body.innerHTML =
    '<a data-site-native-link data-site-link-appearance="nav" href="/docs/" aria-current="page"><span>Docs</span></a>';

  spyCompiledPrototype(ShadcnSurfaceRoot.prototype, (host) => ({
    variant: host.variant,
    radius: host.radius,
    border: host.border,
    elevation: host.elevation,
    pressed: host.pressed,
  }));
  spyCompiledPrototype(ShadcnTextRoot.prototype, (host) => ({
    weight: host.weight,
  }));
  spyCompiledPrototype(BrutalistSurfaceRoot.prototype, (host) => ({
    variant: host.variant,
    radius: host.radius,
    border: host.border,
    elevation: host.elevation,
    pressed: host.pressed,
  }));
  spyCompiledPrototype(BrutalistTextRoot.prototype, (host) => ({
    weight: host.weight,
  }));

  const setProperty = CSSStyleDeclaration.prototype.setProperty;
  vi.spyOn(CSSStyleDeclaration.prototype, 'setProperty').mockImplementation(function (
    this: CSSStyleDeclaration,
    name,
    value,
    priority
  ) {
    writes.push({ style: this, property: name });
    return setProperty.call(this, name, value, priority);
  });
});

afterEach(async () => {
  for (const release of releases.splice(0)) release();
  document.body.replaceChildren();
  document.documentElement.removeAttribute('style');
  delete document.documentElement.dataset.siteLibraryFamily;
  await settle();
  vi.restoreAllMocks();
});

it.each(['first registration', 'already registered'])(
  'mounts complete initial props with no replay: %s',
  async (registration) => {
    if (registration === 'already registered')
      initSiteNativeControls(document.createElement('div'))();
    expect(!!customElements.get('wc-site-shadcn-surface')).toBe(
      registration === 'already registered'
    );
    const link = document.querySelector('a')!;
    const source = link.firstChild;
    releases.push(initSiteNativeControls());
    const nodes = visuals();
    await settle();
    expect(probe.mounts.find((entry) => entry.host === nodes[0])!.props).toMatchObject({
      variant: 'transparent',
      radius: 'none',
    });
    expect(probe.mounts.find((entry) => entry.host === nodes[1])!.props).toMatchObject({
      weight: 'semibold',
    });
    for (const node of nodes) {
      expect(node.hasAttribute('data-pui-root')).toBe(false);
      expect(metrics(node)).toMatchObject({
        propCalls: 1,
        preConnectPropCalls: 1,
        foregroundWrites: 1,
        mounts: 1,
      });
      expect(node.style.getPropertyValue('--pui-foreground')).toBe('#222222');
    }
    expect(link.querySelector('span')).toBe(source);
    expect(link.getAttribute('aria-current')).toBe('page');
  }
);

it('uses one public update per existing atom and retains stationary navigation/current facts', async () => {
  releases.push(initSiteNativeControls());
  await settle();
  const link = document.querySelector('a')!;
  const nodes = visuals();
  const before = nodes.map(metrics);
  link.dispatchEvent(new MouseEvent('pointerdown', { button: 0 }));
  await settle();
  for (const [index, node] of nodes.entries()) {
    expect(metrics(node).propCalls - before[index].propCalls).toBe(1);
    // Deduplicate equal live custom and layout properties.
    expect(metrics(node).foregroundWrites - before[index].foregroundWrites).toBe(0);
    expect(metrics(node).minWidthWrites - before[index].minWidthWrites).toBe(0);
    expect(node.style.getPropertyValue('--pui-foreground')).toBe('#222222');
  }
  // Shadcn navigation deliberately stays stationary during native selection.
  // The one-update assertions above still require the new facts to be delivered.
  expect(nodes[0].pressed).toBe(false);
  expect(link.getAttribute('aria-current')).toBe('page');
  const beforeThemeChange = nodes.map(metrics);
  document.documentElement.style.setProperty('--pui-foreground', '#ff0000');
  await settle();
  for (const [index, node] of nodes.entries()) {
    expect(metrics(node).foregroundWrites - beforeThemeChange[index].foregroundWrites).toBe(1);
    expect(node.style.getPropertyValue('--pui-foreground')).toBe('#ff0000');
    expect(metrics(node).propCalls - beforeThemeChange[index].propCalls).toBe(1);
  }
});

it('prepares a fresh family with the current pressed facts before connection', async () => {
  releases.push(initSiteNativeControls());
  await settle();
  const link = document.querySelector('a')!;
  const source = link.querySelector('span');
  link.dispatchEvent(new MouseEvent('pointerdown', { button: 0 }));
  document.documentElement.dataset.siteLibraryFamily = 'brutalist';
  await settle();
  const nodes = visuals();
  expect(nodes.every((node) => node.localName.includes('brutalist'))).toBe(true);
  expect(probe.mounts.find((entry) => entry.host === nodes[0])!.props).toMatchObject({
    pressed: true,
    variant: 'secondary',
    radius: 'default',
    border: 'all',
    elevation: 'raised',
  });
  for (const node of nodes) {
    expect(metrics(node)).toMatchObject({
      propCalls: 1,
      preConnectPropCalls: 1,
      foregroundWrites: 1,
      mounts: 1,
    });
  }
  expect(link.contains(source)).toBe(true);
});

it('replays only the latest facts when the public method becomes available in the microtask', async () => {
  releases.push(initSiteNativeControls());
  await settle();
  const link = document.querySelector('a')!;
  const surface = visuals()[0];
  const realSetter = surface.setProps!.bind(surface);
  // Simulate delayed-method exposure on a real mounted WC.
  Object.defineProperty(surface, 'setProps', {
    value: undefined,
    configurable: true,
    writable: true,
  });
  link.dispatchEvent(new MouseEvent('pointerdown', { button: 0 }));
  link.dispatchEvent(new Event('pointercancel'));
  const replay = vi.fn(realSetter);
  surface.setProps = replay;
  await settle();
  expect(replay).toHaveBeenCalledTimes(1);
  expect(replay.mock.calls[0][0].pressed).toBe(false);
  expect(surface.className.split(/\s+/)).not.toContain('translate-y-px');
});

it('cancels pending method replay when a new family has replaced the old surface', async () => {
  const media = Object.assign(new EventTarget(), { matches: false });
  vi.spyOn(window, 'matchMedia').mockReturnValue(media as MediaQueryList);
  releases.push(initSiteNativeControls());
  await settle();
  const link = document.querySelector('a')!;
  const old = visuals()[0];
  const realSetter = old.setProps!.bind(old);
  Object.defineProperty(old, 'setProps', {
    value: undefined,
    configurable: true,
    writable: true,
  });
  link.dispatchEvent(new MouseEvent('pointerdown', { button: 0 }));
  document.documentElement.dataset.siteLibraryFamily = 'brutalist';
  // The existing media path broadcasts synchronously, before the old replay.
  media.dispatchEvent(new Event('change'));
  const replay = vi.fn(realSetter);
  old.setProps = replay;
  await settle();
  expect(replay).not.toHaveBeenCalled();
  expect(old.isConnected).toBe(false);
  expect(visuals()[0].localName).toBe('wc-site-brutalist-surface');
  expect(probe.mounts.find((entry) => entry.host === visuals()[0])!.props.pressed).toBe(true);
});

it('cancels missing-method replay across release and immediate reinitialization', async () => {
  const source = document.querySelector('a')!.firstChild;
  const release = initSiteNativeControls();
  await settle();
  const old = visuals()[0];
  const realSetter = old.setProps!.bind(old);
  Object.defineProperty(old, 'setProps', {
    value: undefined,
    configurable: true,
    writable: true,
  });
  document.querySelector('a')!.dispatchEvent(new MouseEvent('pointerdown', { button: 0 }));
  release();
  const replay = vi.fn(realSetter);
  old.setProps = replay;
  releases.push(initSiteNativeControls());
  await settle();
  expect(replay).not.toHaveBeenCalled();
  expect(visuals()[0]).not.toBe(old);
  expect(document.querySelector('a span')).toBe(source);
  expect(visuals()[0].className.split(/\s+/)).not.toContain('translate-y-px');
});

it.each(['forward', 'backward'])(
  'preserves native focus and forwards injected %s Selection through initial/family publication and release',
  async (direction) => {
    const link = document.querySelector('a')!;
    const source = link.querySelector('span')!.firstChild!;
    link.focus();
    const selection = document.getSelection()!;
    const anchor = direction === 'forward' ? 1 : 3;
    const focus = direction === 'forward' ? 3 : 1;
    selection.setBaseAndExtent(source, anchor, source, focus);
    // Happy DOM 15 aliases focusOffset to anchorOffset (also documented by the
    // existing lease suite). Inject only that getter and verify the actual
    // forwarded call; native browser directional Selection remains CI evidence.
    vi.spyOn(selection, 'focusOffset', 'get').mockReturnValue(focus);
    const restore = vi.spyOn(selection, 'setBaseAndExtent');
    const check = () => {
      expect(document.activeElement).toBe(link);
      expect(selection.anchorNode).toBe(source);
      expect(selection.focusNode).toBe(source);
      expect(selection.anchorOffset).toBe(anchor);
      expect(restore).toHaveBeenLastCalledWith(source, anchor, source, focus);
      expect(link.getAttribute('href')).toBe('/docs/');
    };
    const release = initSiteNativeControls();
    releases.push(release);
    check();
    for (const family of ['brutalist', 'shadcn']) {
      document.documentElement.dataset.siteLibraryFamily = family;
      await settle();
      check();
    }
    release();
    await settle();
    check();
    expect(link.querySelector('[data-site-link-content]')).toBeNull();
  }
);

it.each(['new facts', 'new family', 'release'])(
  'stops a synchronous stale props batch after setter reentry: %s',
  async (reentry) => {
    const media = Object.assign(new EventTarget(), { matches: false });
    vi.spyOn(window, 'matchMedia').mockReturnValue(media as MediaQueryList);
    const link = document.querySelector('a')!;
    link.removeAttribute('aria-current');
    const source = link.firstChild;
    const release = initSiteNativeControls();
    releases.push(release);
    await settle();
    const [surface, text] = visuals();
    const before = metrics(text).propCalls;
    const setter = surface.setProps!.bind(surface);
    let reenter = true;
    surface.setProps = (props) => {
      setter(props);
      if (!reenter) return;
      reenter = false;
      if (reentry === 'new facts') link.dispatchEvent(new Event('pointerleave'));
      else if (reentry === 'new family') {
        document.documentElement.dataset.siteLibraryFamily = 'brutalist';
        media.dispatchEvent(new Event('change'));
      } else release();
    };
    link.dispatchEvent(new Event('pointerenter'));
    await settle();
    // New facts/cleanup may legitimately write once to the old Text. The
    // superseded outer hover batch must never add another old Text write.
    expect(metrics(text).propCalls - before).toBe(reentry === 'new family' ? 0 : 1);
    expect(link.contains(source)).toBe(true);
    if (reentry === 'new facts') expect(text.className.split(/\s+/)).not.toContain('underline');
    else if (reentry === 'new family') {
      expect(surface.isConnected).toBe(false);
      expect(
        link.querySelector('wc-site-brutalist-text')!.firstElementChild!.className.split(/\s+/)
      ).toContain('underline');
    } else {
      expect(visuals()).toHaveLength(0);
      expect(link.firstChild).toBe(source);
    }
  }
);
