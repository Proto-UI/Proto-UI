import {
  AdaptToWebComponent,
  setElementProps,
  type WebComponentAdapterElement,
} from '@proto.ui/adapter-web-component';
import * as shadcn from '@proto.ui/prototypes-shadcn/tabs';
import { BrutalistTabsRoot } from '../../generated/compiled/wc/brutalist-tabs-root';
import { BrutalistTabsList } from '../../generated/compiled/wc/brutalist-tabs-list';
import { BrutalistTabsTrigger } from '../../generated/compiled/wc/brutalist-tabs-trigger';
import { BrutalistTabsContent } from 'virtual:proto-ui/wc/brutalist-tabs-content';
import { DuostrapTabsRoot } from '../../generated/compiled/wc/duostrap-tabs-root';
import { DuostrapTabsList } from '../../generated/compiled/wc/duostrap-tabs-list';
import { DuostrapTabsTrigger } from '../../generated/compiled/wc/duostrap-tabs-trigger';
import { DuostrapTabsContent } from 'virtual:proto-ui/wc/duostrap-tabs-content';
import { LiquidGlassTabsRoot } from '../../generated/compiled/wc/liquid-glass-tabs-root';
import { LiquidGlassTabsList } from '../../generated/compiled/wc/liquid-glass-tabs-list';
import { LiquidGlassTabsTrigger } from '../../generated/compiled/wc/liquid-glass-tabs-trigger';
import { LiquidGlassTabsContent } from 'virtual:proto-ui/wc/liquid-glass-tabs-content';
import {
  applyProjectionThemeSurfaceStyle,
  watchProjectionThemeSurfaceStyle,
} from '../PrototypePreviewer/projection-theme';
import { runtimePreviewFamily, type SiteLibraryFamily } from '../site-library-family';
import {
  UNDERLINE_TAB_TRIGGER_SURFACE_STYLE,
  underlineTabsListSurfaceStyle,
} from '../underline-tabs-style';

// Shadcn's decorated trigger is still adapter-only. Keep its complete anatomy
// together. Each other family shares Context and parts in the compiled graph.
const shadcnTabs = {
  root: shadcn.tabsRoot,
  list: shadcn.tabsList,
  trigger: shadcn.tabsTrigger,
  content: shadcn.tabsContent,
} as const;
const compiledTabs = {
  brutalist: {
    root: BrutalistTabsRoot,
    list: BrutalistTabsList,
    trigger: BrutalistTabsTrigger,
    content: BrutalistTabsContent,
  },
  duostrap: {
    root: DuostrapTabsRoot,
    list: DuostrapTabsList,
    trigger: DuostrapTabsTrigger,
    content: DuostrapTabsContent,
  },
  'liquid-glass': {
    root: LiquidGlassTabsRoot,
    list: LiquidGlassTabsList,
    trigger: LiquidGlassTabsTrigger,
    content: LiquidGlassTabsContent,
  },
} as const;

type TabProps = Record<string, unknown> & { surfaceStyle: Record<string, string> };

export type SiteTabTrigger =
  | WebComponentAdapterElement<typeof shadcn.tabsTrigger>
  | BrutalistTabsTrigger
  | DuostrapTabsTrigger
  | LiquidGlassTabsTrigger;

export function tabElements(
  doc: Document,
  family: SiteLibraryFamily,
  scope: 'code' | 'runtime'
) {
  const registry = doc.defaultView!.customElements;
  const update = (node: HTMLElement, props: TabProps) => {
    if (family === 'shadcn') {
      setElementProps(node, props);
      return;
    }
    const { surfaceStyle, ...inputs } = props;
    const host = node as HTMLElement & { setProps(inputs: Record<string, unknown>): void };
    host.setProps({ ...inputs, styleProjection: () => surfaceStyle });
  };
  const element = (part: keyof typeof shadcnTabs, props: TabProps) => {
    const tag = `pui-${scope}-${family}-tabs-${part}`;
    if (!registry.get(tag)) {
      if (family === 'shadcn') {
        registry.define(tag, AdaptToWebComponent(shadcnTabs[part], { register: false }));
      } else {
        // The same emitted constructor also serves the other strip and previewer.
        const Part: CustomElementConstructor = compiledTabs[family][part];
        registry.define(tag, class extends Part {});
      }
    }
    const node = doc.createElement(tag);
    update(node, props);
    return node;
  };
  return { element, update };
}

/**
 * Puts the Tabs of the page's library in the place of the links in `nav`, around `scope`. The panels
 * stay what they are. Until this runs, and if it never does, the links do the same work.
 */
export function mountTabs(options: {
  nav: HTMLElement;
  scope: HTMLElement;
  panels: readonly HTMLElement[];
  onSelect(value: string): void;
}) {
  const { nav, scope, panels, onSelect } = options;
  const family = runtimePreviewFamily(nav);
  /** In a bar the marks of the tabs lie on its lower line. */
  const bar = !!nav.closest('[data-code]');
  const { element, update } = tabElements(nav.ownerDocument, family, 'code');
  const links = [...nav.querySelectorAll<HTMLElement>('a[data-value]')];
  let value = nav.querySelector<HTMLElement>('[aria-current]')?.dataset.value ?? '0';
  const props = () => ({
    value,
    orientation: 'horizontal',
    activationMode: 'automatic',
    ...(family === 'shadcn' ? { styleProfile: 'rhea' } : {}),
    surfaceStyle: { display: 'contents' },
  });
  const root = element('root', props());
  const list = element('list', {
    variant: 'line',
    a11yLabel: nav.getAttribute('aria-label') ?? '',
    loop: true,
    surfaceStyle: bar
      ? {
          width: 'auto',
          height: '100%',
          justifyContent: 'flex-start',
          padding: '0',
          border: '0',
          overflowX: 'auto',
          overflowY: 'hidden',
        }
      : underlineTabsListSurfaceStyle(family),
  });
  list.classList.add(...nav.classList);
  list.dataset.codeTablist = '';
  const triggers = new Map<string, HTMLElement>();
  for (const link of links) {
    const trigger = element('trigger', {
      value: link.dataset.value!,
      surfaceStyle: { ...UNDERLINE_TAB_TRIGGER_SURFACE_STYLE, ...(bar ? { height: '100%' } : {}) },
    });
    trigger.append(...link.childNodes);
    if (link.title) trigger.title = link.title;
    triggers.set(link.dataset.value!, trigger);
    list.append(trigger);
  }
  root.append(...scope.childNodes);
  nav.replaceWith(list);
  const contents = panels.map((panel) => {
    const content = element('content', {
      value: panel.dataset.codePanel!,
      keepMounted: true,
      surfaceStyle: { display: 'block', margin: '0', padding: '0', minWidth: '0', minHeight: '0' },
    });
    content.hidden = panel.hidden;
    panel.replaceWith(content);
    content.append(panel);
    return content;
  });
  root.addEventListener('valueChange', (event) => {
    const next = (event as CustomEvent<{ value?: unknown }>).detail?.value;
    if (event.target === root && typeof next === 'string' && next !== value) onSelect(next);
  });
  if (family !== 'shadcn')
    watchProjectionThemeSurfaceStyle(family, scope, (theme) =>
      applyProjectionThemeSurfaceStyle(root, theme)
    );
  scope.append(root);
  return (next: string) => {
    value = next;
    update(root, props());
    panels.forEach((panel, index) => {
      contents[index]!.hidden = panel.dataset.codePanel !== next;
    });
    triggers.get(next)?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  };
}
