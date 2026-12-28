import { SHADCN_STYLE_IDS, type ShadcnStyleId } from '@proto.ui/prototypes-shadcn/style-scope';
import { withShadcnRheaDemo } from '../../content/docs/shadcn-demo-style';
import { deferUntilFirstPreviewPaint } from '../docs-preview-startup';
import type { DemoRuntimeApi, DemoSpec } from './demo-types';
import { normalizeStyleChoice04 } from './shadcn-style-scope-bridge';

const SCOPE_REF = '__website_preview_profile__';

/** A live preview owns a fresh scope input. Never mutate the cached module or
 * duplicate its children, setup or logical Context tree across Previewers. */
export function prepareProfileDemo(
  demo: DemoSpec,
  selected?: ShadcnStyleId,
  request?: (profile: ShadcnStyleId) => void
) {
  const scoped: DemoSpec | undefined =
    demo.root.kind === 'proto' && demo.root.prototypeId === 'shadcn-style-scope'
      ? demo
      : demo.root.kind === 'proto' && demo.root.prototypeId.startsWith('shadcn-')
        ? withShadcnRheaDemo(demo)
        : undefined;
  if (!scoped || scoped.root.kind !== 'proto') return;
  const presets = demo.shadcnProfiles ?? SHADCN_STYLE_IDS;
  const initial = normalizeStyleChoice04(scoped.root.props?.styleProfile);
  if (initial === 'inherit' || !presets.includes(initial)) return;
  const value = selected && presets.includes(selected) ? selected : initial;
  const ref = scoped.root.ref ?? SCOPE_REF;
  let api: DemoRuntimeApi | undefined;
  let applyNested: ((profile: ShadcnStyleId) => void) | undefined;
  const recipe: DemoSpec = {
    ...scoped,
    root: {
      ...scoped.root,
      ref,
      props: { ...scoped.root.props, styleProfile: value },
    },
    setup(context) {
      const dispose = scoped.setup?.({
        ...context,
        onStyleProfile(apply) {
          applyNested = apply;
          apply(value);
          if (!request) return;
          return (next) => {
            if (api === context.api) request(next);
          };
        },
      });
      api = context.api;
      return () => {
        api = undefined;
        applyNested = undefined;
        dispose?.();
      };
    },
  };
  return {
    demo: recipe,
    presets,
    initial,
    value,
    select(next: ShadcnStyleId) {
      if (!api || !presets.includes(next)) return false;
      api.setProps(ref, { styleProfile: next });
      applyNested?.(next);
      return true;
    },
  };
}

function profileLabel(id: ShadcnStyleId) {
  return id === 'new-york-v4' ? 'New York v4' : id[0]!.toUpperCase() + id.slice(1);
}

/** The compiled shadcn Select graph lacks its Root/Trigger/Content/Item hosts, and
 * mounting site-shadcn-controls here pulls adapter-web-component onto the default
 * preview path. Use a native, keyboard-complete select until the compiled Select
 * owners land; it needs no Adapter, portal or module fetch. */
function mountSelect(mount: HTMLElement, presets: readonly ShadcnStyleId[], value: ShadcnStyleId) {
  const doc = mount.ownerDocument;
  const select = doc.createElement('select');
  select.dataset.previewProfileSelect = '';
  select.className = 'proto-previewer__profile-select';
  select.setAttribute('aria-labelledby', mount.firstElementChild!.id);
  for (const preset of presets) {
    const option = doc.createElement('option');
    option.value = preset;
    option.textContent = profileLabel(preset);
    select.append(option);
  }
  select.value = value;
  mount.append(select);
  return select;
}

type ProfileDemo = NonNullable<ReturnType<typeof prepareProfileDemo>>;

export function createPreviewProfile(root: HTMLElement) {
  const mount = root.querySelector<HTMLElement>('[data-preview-profile]');
  if (!mount) return;
  let current: ProfileDemo | undefined;
  let control: HTMLSelectElement | undefined;
  let busy = false;
  let selected: ShadcnStyleId | undefined;
  let animation: Animation | undefined;
  let scopeNote: HTMLElement | undefined;

  function syncCode() {
    if (!current || !selected) return;
    const code = root.querySelector<HTMLElement>('[data-code-content] code');
    if (!code) return;
    syncProfileSource(code, current.initial, selected);
    // Some examples omit the surrounding Style Scope entirely. Leave their
    // source untouched, including independent actionProfile demonstrations.
    if (selected === current.initial || code.dataset.previewProfile === selected) {
      scopeNote?.remove();
      return;
    }
    scopeNote ??= root.ownerDocument.createElement('p');
    scopeNote.dataset.previewScopeNote = '';
    scopeNote.textContent = root.ownerDocument.documentElement.lang.startsWith('zh')
      ? `预览的外层 Style Scope 使用 styleProfile="${selected}"。复制的代码不含该外层作用域。`
      : `This preview uses styleProfile="${selected}" on an outer Style Scope. The copied code omits that scope.`;
    code.closest('[data-code-shell]')?.prepend(scopeNote);
  }

  function change() {
    if (!control) return;
    const next = control.value as ShadcnStyleId;
    if (busy || !choose(next)) control.value = selected ?? current?.value ?? '';
  }

  function choose(next: ShadcnStyleId) {
    if (busy || !current) return false;
    if (selected !== next && !current.select(next)) return false;
    selected = next;
    if (control) control.value = next;
    syncCode();
    // Animate only the app-owned viewport. Avoid any layout or focus changes
    // inside the mounted recipe, including native editors and open overlays.
    const host = root.querySelector<HTMLElement>('.host');
    animation?.cancel();
    if (
      root.ownerDocument.defaultView?.matchMedia('(prefers-reduced-motion: no-preference)').matches
    )
      animation = host?.animate?.([{ opacity: 0.72 }, { opacity: 1 }], {
        duration: 160,
        easing: 'ease-out',
      });
    return true;
  }

  function suspend() {
    current = undefined;
    animation?.cancel();
    scopeNote?.remove();
    if (control) {
      control.removeEventListener('change', change);
      control.parentNode?.removeChild(control);
      control = undefined;
    }
    mount!.hidden = true;
  }

  return {
    mount,
    prepare(demo: DemoSpec) {
      const session = prepareProfileDemo(demo, selected, (next) => {
        if (current === session) choose(next);
      });
      if (!session) return;
      return {
        demo: session.demo,
        commit() {
          current = session;
          selected = session.value;
          if (control) return;
          const enhance = () => {
            if (current !== session || control || !mount.isConnected) return;
            control = mountSelect(mount, session.presets, selected ?? session.value);
            control.disabled = busy;
            control.addEventListener('change', change);
            mount.hidden = false;
          };
          if (!deferUntilFirstPreviewPaint(root.ownerDocument, enhance)) enhance();
        },
      };
    },
    syncCode,
    setBusy(next: boolean) {
      busy = next;
      if (next) current = undefined;
      if (control) {
        control.disabled = next || !current;
        if (selected) control.value = selected;
      }
    },
    suspend,
    dispose: suspend,
  };
}

/** Keep the authored source and Copy in lockstep. Match literal profile inputs,
 * never arbitrary names, prose, identifiers or dynamically bound profiles. Shiki
 * may split quotes and values across spans. Apply source offsets to text nodes
 * only, preserving its markup, highlights, focus and scroll position. */
export function syncProfileSource(code: HTMLElement, initial: ShadcnStyleId, next: ShadcnStyleId) {
  const from = code.dataset.previewProfile ?? initial;
  if (from === next) return;
  const raw = code.dataset.rawCode ?? code.textContent ?? '';
  const positions: number[] = [];
  // An inner override can equal a choice made later. Bind the original
  // profile positions once, including when this DOM is cached as HTML.
  const bound = code.dataset.profileInputs;
  let inputs = '';
  const source = raw.replace(
    /(?:^|[\s,{])(?:styleProfile|style-profile)\s*[:=]\s*(["'])([a-z0-9-]+)\1/g,
    (match, quote, value, offset) => {
      const editable = bound ? bound[inputs.length] === '1' : value === from;
      inputs += editable ? '1' : '0';
      if (!editable || value !== from) return match;
      const prefix = match.slice(0, -value.length - 1);
      positions.push(offset + prefix.length);
      return prefix + next + quote;
    }
  );
  if (!positions.length || raw !== code.textContent) return;
  const walker = code.ownerDocument.createTreeWalker(code);
  let offset = 0;
  let index = 0;
  for (let child = walker.nextNode(); child; child = walker.nextNode()) {
    if (child.nodeType !== Node.TEXT_NODE) continue;
    const node = child as Text;
    const end = offset + node.length;
    const before = node.data;
    let start = 0;
    let patched = '';
    while (index < positions.length && positions[index]! < end) {
      const relative = positions[index]! - offset;
      if (relative >= 0) patched += before.slice(start, relative) + next;
      start = relative + from.length;
      if (start > before.length) break;
      index++;
    }
    if (start > 0) node.data = patched + before.slice(start);
    if (index === positions.length) break;
    offset = end;
  }
  code.dataset.rawCode = source;
  if (!bound && inputs.includes('0')) code.dataset.profileInputs = inputs;
  // The initial rendered DOM can itself become the runtime switcher's cache.
  code.dataset.previewProfile = next;
}
