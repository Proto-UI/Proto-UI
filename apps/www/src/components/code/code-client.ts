import { PREFERRED_ADAPTER_EVENT, PREFERRED_ADAPTER_KEY } from '../adapter-preference-key';
import { writeClipboard } from '../site-copy-controller';
import { highlightDeferred } from './load-highlight';

/**
 * Everything that containers of source code do, with one set of listeners for the page. Nothing is
 * measured and nothing is set up for a block before the reader comes near its tabs.
 */
const BLOCK = '[data-code]';
const SCOPE = '[data-code], [data-code-example]';
const COPIED_MS = 1500;

const own = <T extends HTMLElement>(scope: HTMLElement, selector: string) =>
  [...scope.querySelectorAll<T>(selector)].filter((node) => node.closest(SCOPE) === scope);
/** The panels are scopes of their own if they hold a block, so ask from outside of them. */
const panelsOf = (scope: HTMLElement) =>
  [...scope.querySelectorAll<HTMLElement>('[data-code-panel]')].filter(
    (panel) => panel.parentElement?.closest(SCOPE) === scope
  );

export function copyTextOf(block: HTMLElement): string {
  const pre = [...block.querySelectorAll<HTMLElement>('.code__text')].find(
    (node) => !node.closest('[hidden]')
  );
  const text = pre?.textContent ?? '';
  // Comments explain a command. They are of no use in a terminal.
  return /^(?:bash|sh|shell|zsh)$/.test(pre?.dataset.language ?? '')
    ? text.replace(/(?<=^|\n)\s*#.*($|\n+)/g, '').trim()
    : text;
}

const chinese = (doc: Document) => doc.documentElement.lang.toLowerCase().startsWith('zh');
let status: HTMLElement | undefined;
function announce(doc: Document, text: string) {
  if (!status?.isConnected) {
    status = doc.createElement('div');
    status.className = 'sr-only';
    status.setAttribute('role', 'status');
    doc.body.append(status);
  }
  status.textContent = text;
}

const resets = new WeakMap<HTMLElement, number>();
async function copy(button: HTMLElement) {
  const doc = button.ownerDocument;
  const zh = chinese(doc);
  let state = 'done';
  try {
    await writeClipboard(doc, copyTextOf(button.closest<HTMLElement>(BLOCK)!));
    announce(doc, zh ? '已复制' : 'Copied');
  } catch {
    state = 'failed';
    announce(doc, zh ? '复制失败，请手动选择代码' : 'Copy failed. Select the code by hand');
  }
  button.dataset.copyState = state;
  clearTimeout(resets.get(button));
  resets.set(
    button,
    window.setTimeout(() => {
      delete button.dataset.copyState;
      announce(doc, '');
    }, COPIED_MS)
  );
}

function fold(body: HTMLElement, folded: boolean) {
  const button = body.querySelector<HTMLElement>('[data-code-more]')!;
  body.toggleAttribute('data-folded', folded);
  button.setAttribute('aria-expanded', String(!folded));
  // The compiled Button keeps its content in its own root, wherever that is.
  button.querySelector('[data-code-label]')!.textContent = folded
    ? button.dataset.more!.replace('{lines}', body.dataset.lines!)
    : button.dataset.less!;
  if (folded) {
    body.querySelector('pre')!.scrollTop = 0;
    // The end of a long block is far below what is left of it.
    if (body.getBoundingClientRect().top < 0) body.scrollIntoView({ block: 'nearest' });
  }
}

/** Shows another source in a block that was built with one, such as that of another framework. */
export function setSource(block: HTMLElement, html: string) {
  const body = block.querySelector<HTMLElement>('.code__body')!;
  const template = block.ownerDocument.createElement('template');
  template.innerHTML = html;
  const next = template.content.querySelector('pre')!;
  body.querySelector('pre')!.replaceWith(next);
  const lines = next.querySelectorAll('.line').length;
  const visible = Number(body.dataset.visible ?? Infinity);
  const more = body.querySelector<HTMLElement>('.code__more');
  body.dataset.lines = String(lines);
  if (!more) return;
  more.hidden = lines <= visible + 2;
  body.style.setProperty('--code-visible', String(visible));
  fold(body, !more.hidden);
}

const strips = new WeakMap<HTMLElement, (value: string) => void>();
/** Hosts that the reader chose here do not follow the choice for the whole site. */
const chosen = new WeakSet<HTMLElement>();

function show(scope: HTMLElement, value: string) {
  const panels = panelsOf(scope);
  if (!panels.some((panel) => panel.dataset.codePanel === value)) return;
  for (const panel of panels) panel.hidden = panel.dataset.codePanel !== value;
  for (const node of own(scope, '[data-code-for]')) node.hidden = node.dataset.codeFor !== value;
  for (const link of own(scope, 'a[data-value]')) {
    if (link.dataset.value === value) link.setAttribute('aria-current', 'true');
    else link.removeAttribute('aria-current');
  }
  strips.get(scope)?.(value);
  colour(scope);
}

function colour(scope: ParentNode) {
  for (const pre of scope.querySelectorAll<HTMLPreElement>('pre[data-highlight-src]')) {
    if (pre.closest('[hidden]')) continue;
    void highlightDeferred(pre).catch((error) => console.warn('[Code]', error));
  }
}

async function upgrade(nav: HTMLElement) {
  const { mountTabs } = await import('./site-tabs');
  const scope = nav.closest<HTMLElement>(SCOPE);
  // Links that the reader is using right now stay links.
  if (!scope || !nav.isConnected || scope.contains(nav.ownerDocument.activeElement)) return;
  strips.set(
    scope,
    mountTabs({
      nav,
      scope,
      panels: panelsOf(scope),
      onSelect: (value) => {
        chosen.add(scope);
        show(scope, value);
      },
    })
  );
}

function storedHost(): string | null {
  try {
    return localStorage.getItem(PREFERRED_ADAPTER_KEY);
  } catch {
    return null;
  }
}

const documents = new WeakSet<Document>();
let near: IntersectionObserver | undefined;

export function initCode(doc: Document = document) {
  if (!documents.has(doc)) {
    documents.add(doc);
    doc.addEventListener('click', (event) => {
      const target = event.target as HTMLElement | null;
      if (!target?.closest) return;
      const link = target.closest<HTMLElement>('[data-code-tabs] a[data-value]');
      if (link) {
        event.preventDefault();
        const scope = link.closest<HTMLElement>(SCOPE)!;
        chosen.add(scope);
        return show(scope, link.dataset.value!);
      }
      // A compiled Button answers with an event of its own, after the click of the browser.
      const button = target.closest<HTMLElement>('[data-code-copy], [data-code-more]');
      if (!button || (customElements.get(button.localName) && !(event instanceof CustomEvent)))
        return;
      if (button.hasAttribute('data-code-copy')) void copy(button);
      else {
        const body = button.closest<HTMLElement>('.code__body')!;
        fold(body, !body.hasAttribute('data-folded'));
      }
    });
    doc.addEventListener(PREFERRED_ADAPTER_EVENT, (event) => {
      const host = (event as CustomEvent<{ adapter?: string }>).detail?.adapter;
      if (!host) return;
      for (const scope of doc.querySelectorAll<HTMLElement>('[data-code-example]'))
        if (!chosen.has(scope)) show(scope, host);
    });
  }
  const host = storedHost();
  if (host)
    for (const scope of doc.querySelectorAll<HTMLElement>('[data-code-example]')) show(scope, host);
  near?.disconnect();
  near = new IntersectionObserver(
    (entries) => {
      for (const { isIntersecting, target } of entries) {
        if (!isIntersecting) continue;
        near!.unobserve(target);
        void upgrade(target as HTMLElement).catch((error) =>
          console.error('[Code] Tabs unavailable, the links stay.', error)
        );
      }
    },
    { rootMargin: '200px' }
  );
  doc.querySelectorAll('[data-code-tabs]').forEach((nav) => near!.observe(nav));
}
