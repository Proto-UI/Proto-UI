import {
  PREVIEW_ERROR_MARKER,
  PREVIEW_RECOVERY_ATTRIBUTE,
} from './preview-error-surface';
import type { RuntimeId } from './runtimes/ids';

export type MissingCompiledHostDetail = Readonly<{
  /** Canonical mapped host query key used by the compiler host registry. */
  queryKey: string;
  /** Raw prototypeId referenced by the recipe. */
  prototypeId: string;
  /** Custom element tag for Web Component hosts, when known. */
  tagName?: string;
}>;

const RUNTIME_FRAMEWORK_LABELS: Record<RuntimeId, string> = {
  wc: 'Web Components',
  react: 'React',
  vue: 'Vue',
  vue2: 'Vue 2',
};

export function missingHostFrameworkLabel(runtime: RuntimeId): string {
  return RUNTIME_FRAMEWORK_LABELS[runtime] ?? runtime;
}

export class MissingCompiledHostsError extends Error {
  readonly framework: string;
  readonly hosts: readonly MissingCompiledHostDetail[];
  readonly missingIds: readonly string[];

  constructor(framework: string, hosts: readonly MissingCompiledHostDetail[]) {
    super(
      `Compiled components are missing for ${framework}: ${hosts
        .map((host) => host.prototypeId)
        .join(', ')}`
    );
    this.name = 'MissingCompiledHostsError';
    this.framework = framework;
    this.hosts = hosts.map((host) => ({ ...host }));
    this.missingIds = this.hosts.map((host) => host.prototypeId);
  }
}

/** Canonical mapped host key for registry queries (defaults to the host ID). */
/** Mirrors previewId() in scripts/compiled-components-manifest.mjs. */
export function compiledHostQueryKey(prototypeId: string): string {
  return prototypeId === 'shadcn-input-shell-root' ? 'shadcn-input-shell' : prototypeId;
}

const COPY = {
  zh: {
    title: (framework: string) => `此预览缺少 ${framework} 编译产物`,
    retry: '重试',
    details: '查看缺失的编译产物 ID',
  },
  en: {
    title: (framework: string) => `Compiled components are missing for ${framework}`,
    retry: 'Retry',
    details: 'Show missing compiled host IDs',
  },
} as const;

export function renderMissingCompiledHostsSurface(options: {
  host: HTMLElement;
  error: MissingCompiledHostsError;
  language: 'zh' | 'en';
  onRetry: () => void;
}): HTMLElement {
  const { host, error, language } = options;
  const copy = COPY[language];
  host.replaceChildren();
  const container = document.createElement('div');
  container.setAttribute(PREVIEW_RECOVERY_ATTRIBUTE, 'error');
  container.setAttribute('data-missing-compiled-hosts', '');
  container.style.cssText =
    'display:flex;flex-direction:column;align-items:center;gap:0.75rem;padding:2rem;font-family:var(--font-sans,system-ui,sans-serif);';

  const title = document.createElement('p');
  title.dataset.missingCompiledTitle = '';
  title.textContent = copy.title(error.framework);
  title.style.cssText = 'font-size:1.05rem;font-weight:600;margin:0;text-align:center;';
  title.style.color = 'var(--color-foreground,#111)';
  container.appendChild(title);

  const details = document.createElement('details');
  details.setAttribute('data-missing-compiled-details', '');
  details.style.cssText = 'max-width:100%;font-size:0.8rem;color:var(--color-muted-foreground,#555);';
  const summary = document.createElement('summary');
  summary.textContent = copy.details;
  summary.style.cssText = 'cursor:pointer;text-align:center;';
  details.appendChild(summary);
  const list = document.createElement('ul');
  list.style.cssText = 'margin:0.5rem 0 0;padding-left:1.25rem;font-family:var(--font-mono,monospace);';
  for (const item of error.hosts) {
    const li = document.createElement('li');
    const code = document.createElement('code');
    code.textContent = item.queryKey;
    li.appendChild(code);
    const raw = document.createElement('span');
    raw.textContent = item.tagName
      ? ` (prototypeId: ${item.prototypeId}, tag: ${item.tagName})`
      : ` (prototypeId: ${item.prototypeId})`;
    li.appendChild(raw);
    list.appendChild(li);
  }
  details.appendChild(list);
  const pre = document.createElement('pre');
  pre.textContent = `${PREVIEW_ERROR_MARKER}\n${error.stack || error.message}`;
  pre.style.cssText =
    'white-space:pre-wrap;font-size:0.7rem;max-width:34rem;overflow:auto;margin:0.5rem 0 0;';
  details.appendChild(pre);
  container.appendChild(details);

  const retry = document.createElement('button');
  retry.type = 'button';
  retry.dataset.missingCompiledRetry = '';
  retry.textContent = copy.retry;
  retry.style.cssText =
    'padding:0.4rem 1rem;border:1px solid var(--color-border,#999);border-radius:4px;cursor:pointer;font-size:0.85rem;';
  retry.style.background = 'var(--color-background,#fff)';
  retry.style.color = 'var(--color-foreground,#111)';
  retry.addEventListener('click', () => {
    if (retry.disabled) return;
    retry.disabled = true;
    try {
      options.onRetry();
    } catch (retryError) {
      retry.disabled = false;
      throw retryError;
    }
  });
  container.appendChild(retry);
  host.appendChild(container);
  return container;
}
