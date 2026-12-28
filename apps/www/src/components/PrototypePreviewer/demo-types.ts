import { normalizeStyleChoice04 } from './shadcn-style-scope-bridge';
import type { ShadcnStyleId } from '@proto.ui/prototypes-shadcn/style-scope';
import type { RuntimeId } from './runtimes/ids';

export type DemoTextNode = {
  kind: 'text';
  text: string;
};

export type DemoBoxAttrs = Readonly<Record<string, string>>;

export type DemoSurfaceStyleEntry = string | Record<string, string>;
export type DemoSurfaceStyle = DemoSurfaceStyleEntry | DemoSurfaceStyleEntry[];

export type DemoNode =
  | DemoTextNode
  | {
      kind: 'box';
      /** Website host composition only; never forwarded into Proto Template. */
      tag?: 'div' | 'a' | 'span';
      className?: string;
      attrs?: DemoBoxAttrs;
      ref?: string;
      /** Static website-owned visible source; preserved through projection cloning. */
      materialStage?: Readonly<{ mountRef: string; overlayRef: string }>;
      /** Explicit initially empty author slot; every future prototype must be declared. */
      dynamicChildren?: { prototypeIds: readonly string[] };
      children?: DemoChild[];
    }
  | {
      kind: 'proto';
      prototypeId: string;
      /** Host-only passive inline carrier; not a Proto Template tag. */
      rootTag?: 'div' | 'span';
      className?: string;
      surfaceStyle?: DemoSurfaceStyle;
      ref?: string;
      props?: Record<string, unknown>;
      associations?: DemoAssociationKeys;
      children?: DemoChild[];
    };

/** Serializable association intent, scoped to one demo render; not a DOM/API ref. */
export type DemoAssociationKeys = Readonly<{ controlLabel: string }>;

export type DemoChild = DemoNode | string;

export type DemoKeyedChild = Readonly<{ key: string; node: DemoChild }>;
export type DemoChildrenCommit = 'committed' | 'superseded' | 'disposed';

/** Actual adapter-owned handle/element identity, not a snapshot or native-readiness promise. */
export type DemoPublicInstance = {
  getExposes(): Record<string, unknown> | undefined;
};

export type DemoPublicInstancesSnapshot = Readonly<Record<string, DemoPublicInstance | undefined>>;
export type DemoPublicInstancesListener = (
  snapshot: DemoPublicInstancesSnapshot,
  revision: number
) => void;

/** Projection wrappers forward the named capabilities below explicitly.
 * Nonstandard extensions on an external/custom API are not part of this contract
 * and are not forwarded; copying them could bypass reserved-ref isolation.
 */
export type DemoRuntimeApi = {
  /**
   * Return the current owned prototype instance without wrapping it. Missing,
   * nonprototype, removed or retired refs return undefined. Same-key/type
   * updates retain identity; replacement returns a different instance.
   * This is a lookup, not a readiness wait/subscription. Consumers dispose their
   * bindings before replacement; previously returned handles are not revoked.
   * Optional only for external/custom APIs; every built-in host implements it.
   */
  getPublicInstance?(ref: string): DemoPublicInstance | undefined;
  /** Initial synchronous snapshot, then microtask-batched actual identity changes.
   * Revisions are monotonic per subscription. Not native readiness or an authorization grant.
   * Dispose old bindings before binding a changed snapshot. Retirement publishes undefined.
   */
  subscribePublicInstances?(
    refs: readonly string[],
    listener: DemoPublicInstancesListener
  ): () => void;
  /**
   * Replace only a declared box's managed keyed author children, preserving the
   * static prototype ancestors. Same key/type retains its instance with fixed
   * nested topology and refs; values may change. Use a new key for subtree shape
   * changes. Root type changes retire that entry. Invalid input rejects before mutation. The promise marks
   * host/ref commit, not asynchronous Prototype readiness. Queued updates for the
   * same slot coalesce; an already-started host commit finishes before the next.
   * Built-ins implement
   * this; optional only for compatibility with external/custom APIs.
   */
  setChildren?(slotRef: string, children: readonly DemoKeyedChild[]): Promise<DemoChildrenCommit>;
  call(ref: string, path: string, ...args: unknown[]): unknown;
  getExposes(ref: string): Record<string, unknown> | undefined;
  /**
   * Patch authored props: omitted keys persist; explicit undefined reaches the Props resolver.
   * Setup's function-valued onX props receive outward payloads in every renderer;
   * a nonfunction patch removes that callback. Initial DemoNode.props stay JSON-like.
   */
  setProps(ref: string, next: Record<string, unknown>): void;
  /**
   * Withdraw authored prop keys from the next host snapshot. Unlike setProps with
   * undefined, this supplies missing keys to Props and restores their defaults.
   * Available in all four built-in renderers; optional for existing custom APIs.
   */
  removeProps?(ref: string, names: readonly string[]): void;
  /** Website composition surface channel; available in all four built-in renderers. */
  setSurfaceStyle?(ref: string, next: DemoSurfaceStyle): void;
};

export type DemoSetupContext = {
  host: HTMLElement;
  refs: Record<string, HTMLElement>;
  api: DemoRuntimeApi;
  /** Register the nested scope writer. When a toolbar owns this preview, its
   * returned selector also handles preset buttons and shortcuts in the demo. */
  onStyleProfile?(
    apply: (profile: ShadcnStyleId) => void
  ): ((profile: ShadcnStyleId) => void) | undefined;
};

export type DemoSpec = {
  type: 'demo';
  root: DemoNode;
  /** Narrow the previewer's choices to the intersection supported by this composition. */
  shadcnProfiles?: readonly ShadcnStyleId[];
  setup?: (ctx: DemoSetupContext) => void | (() => void);
};

export type DemoRenderResult = {
  destroy: () => Promise<void> | void;
};

function assertJsonLike(value: unknown, path: string[] = []) {
  const makePath = () => (path.length === 0 ? '(root)' : path.join('.'));
  const fail = (detail: string) => {
    throw new Error(
      `[PrototypePreviewer] demo props 必须是 JSON-like 数据。\n` +
        `非法值位置: ${makePath()}\n` +
        `问题: ${detail}`
    );
  };

  if (value === null) return;
  const t = typeof value;
  if (t === 'string' || t === 'number' || t === 'boolean') return;
  if (t === 'undefined' || t === 'function' || t === 'symbol' || t === 'bigint') {
    fail(`不支持的类型 "${t}"`);
  }
  if (Array.isArray(value)) {
    for (let i = 0; i < value.length; i++) {
      assertJsonLike(value[i], [...path, `[${i}]`]);
    }
    return;
  }
  if (t === 'object') {
    if (Object.getPrototypeOf(value) !== Object.prototype) {
      fail('仅支持普通对象');
    }
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      assertJsonLike(v, [...path, k]);
    }
    return;
  }

  fail(`不支持的类型 "${t}"`);
}

function assertClassName(value: unknown, path: string[]) {
  if (value === undefined) return;
  if (typeof value !== 'string') {
    throw new Error(
      `[PrototypePreviewer] demo className 必须是字符串。\n` + `非法值位置: ${path.join('.')}`
    );
  }
}

function assertBoxAttrs(value: unknown, path: string[]) {
  if (value === undefined) return;
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    throw new Error(
      `[PrototypePreviewer] demo box attrs 必须是字符串属性对象。\n` +
        `非法值位置: ${path.join('.')}`
    );
  }
  for (const [name, attributeValue] of Object.entries(value as Record<string, unknown>)) {
    if (!name || typeof attributeValue !== 'string') {
      throw new Error(
        `[PrototypePreviewer] demo box attrs 只支持非空名称与字符串值。\n` +
          `非法值位置: ${[...path, name || '(empty)'].join('.')}`
      );
    }
  }
}

function hasImportantPriority(entry: string, declarationList: boolean): boolean {
  const withoutComments = entry.replace(/\/\*[\s\S]*?\*\//g, '');
  if (typeof document === 'undefined') {
    return /!\s*important(?:\s*;|\s*$)/i.test(withoutComments);
  }

  for (const candidate of entry === withoutComments ? [entry] : [entry, withoutComments]) {
    const parsed = document.createElement('span').style;
    parsed.cssText = declarationList ? candidate : `--pui-priority-probe: ${candidate};`;
    for (let index = 0; index < parsed.length; index += 1) {
      if (parsed.getPropertyPriority(parsed.item(index)).toLowerCase() === 'important') return true;
    }
  }
  return false;
}

function assertSurfaceStyle(value: unknown, path: string[]): void {
  assertJsonLike(value, path);
  const entries = Array.isArray(value) ? value : [value];
  for (let index = 0; index < entries.length; index += 1) {
    const entry = entries[index];
    if (typeof entry === 'string') {
      if (!hasImportantPriority(entry, true)) continue;
    } else if (
      entry &&
      typeof entry === 'object' &&
      Object.values(entry).every((styleValue) =>
        typeof styleValue === 'string' ? !hasImportantPriority(styleValue, false) : true
      )
    ) {
      continue;
    }
    throw new Error(
      `[PrototypePreviewer] demo surfaceStyle 不支持 !important：${[...path, String(index)].join(
        '.'
      )}`
    );
  }
}

export function assertDemoSpec(demo: DemoSpec) {
  if (!demo || typeof demo !== 'object' || demo.type !== 'demo') {
    throw new Error('[PrototypePreviewer] demo 格式错误：缺少 type="demo"。');
  }
  if (!demo.root) {
    throw new Error('[PrototypePreviewer] demo 格式错误：缺少 root。');
  }
  if (demo.setup !== undefined && typeof demo.setup !== 'function') {
    throw new Error('[PrototypePreviewer] demo.setup 必须是函数。');
  }

  const walk = (node: DemoChild, path: string[]) => {
    if (typeof node === 'string') return;
    if (!node || typeof node !== 'object') {
      throw new Error(`[PrototypePreviewer] demo 节点非法：${path.join('.')}`);
    }
    if (node.kind === 'text') {
      if (typeof (node as any).text !== 'string') {
        throw new Error(`[PrototypePreviewer] demo text 必须是字符串：${path.join('.')}`);
      }
      return;
    }
    if (node.kind === 'box') {
      if (node.tag !== undefined && node.tag !== 'div' && node.tag !== 'a' && node.tag !== 'span') {
        throw new Error('[PrototypePreviewer] host box tag must be div, a or span.');
      }
      if (node.tag === 'a') {
        const href = node.attrs?.href;
        if (!href || /^(?:javascript|data|vbscript):/i.test(href.replace(/[\u0000-\u0020]/g, ''))) {
          throw new Error('[PrototypePreviewer] native anchor requires a safe href.');
        }
        const allowed = new Set([
          'href',
          'target',
          'rel',
          'title',
          'download',
          'hreflang',
          'id',
          'role',
          'tabindex',
        ]);
        for (const name of Object.keys(node.attrs ?? {})) {
          if (!allowed.has(name) && !/^(?:aria|data)-[a-z0-9-]+$/.test(name)) {
            throw new Error(`[PrototypePreviewer] unsupported native anchor attribute "${name}".`);
          }
        }
      }
      if (node.dynamicChildren !== undefined) {
        const declaration = node.dynamicChildren;
        if (!node.ref?.trim() || (node.children?.length ?? 0) !== 0)
          throw new Error(
            '[PrototypePreviewer] dynamic box requires nonempty ref and empty initial children.'
          );
        if (
          !declaration ||
          typeof declaration !== 'object' ||
          Array.isArray(declaration) ||
          Object.keys(declaration).some((key) => key !== 'prototypeIds') ||
          !Array.isArray(declaration.prototypeIds) ||
          declaration.prototypeIds.some((id) => typeof id !== 'string' || !id.trim()) ||
          new Set(declaration.prototypeIds).size !== declaration.prototypeIds.length
        )
          throw new Error(
            '[PrototypePreviewer] dynamic box requires unique explicit prototypeIds.'
          );
      }
      assertClassName((node as any).className, [...path, 'className']);
      assertBoxAttrs((node as any).attrs, [...path, 'attrs']);
      if ((node as any).surfaceStyle !== undefined) {
        assertJsonLike((node as any).surfaceStyle, [...path, 'surfaceStyle']);
      }
      if (
        (node as Record<string, unknown>).ref !== undefined &&
        typeof (node as Record<string, unknown>).ref !== 'string'
      ) {
        throw new Error(`[PrototypePreviewer] demo ref 必须是字符串：${path.join('.')}`);
      }
    } else if (node.kind === 'proto') {
      if (node.rootTag !== undefined && node.rootTag !== 'div' && node.rootTag !== 'span')
        throw new Error('[PrototypePreviewer] Proto rootTag must be div or span.');
      const protoId = (node as any).prototypeId;
      if (!protoId || typeof protoId !== 'string') {
        throw new Error(`[PrototypePreviewer] demo 节点缺少 prototypeId：${path.join('.')}`);
      }
      assertClassName((node as any).className, [...path, 'className']);
      if (
        (node as Record<string, unknown>).ref !== undefined &&
        typeof (node as Record<string, unknown>).ref !== 'string'
      ) {
        throw new Error(`[PrototypePreviewer] demo ref 必须是字符串：${path.join('.')}`);
      }
      if (node.surfaceStyle !== undefined) {
        assertSurfaceStyle(node.surfaceStyle, [...path, 'surfaceStyle']);
      }
      if (node.associations !== undefined) {
        const keys = node.associations;
        if (
          !keys ||
          typeof keys !== 'object' ||
          Object.keys(keys).some((key) => key !== 'controlLabel') ||
          typeof keys.controlLabel !== 'string' ||
          !keys.controlLabel.trim()
        ) {
          throw new Error(
            '[PrototypePreviewer] associations requires one nonempty controlLabel key'
          );
        }
      }
      if (node.props && Object.hasOwn(node.props, 'instanceAssociations')) {
        throw new Error(
          '[PrototypePreviewer] association intent belongs in node.associations, not props'
        );
      }
      if ((node as any).props !== undefined) {
        assertJsonLike((node as any).props, [...path, 'props']);
        // 在各宿主执行枚举回退之前统一验证，动态插槽也遵守 P-SHADCN-STYLE-SCOPE-SELECTION。
        if (protoId === 'shadcn-style-scope') normalizeStyleChoice04(node.props?.styleProfile);
      }
    } else {
      throw new Error(`[PrototypePreviewer] demo 节点 kind 不合法：${path.join('.')}`);
    }

    if ((node as any).children) {
      if (!Array.isArray((node as any).children)) {
        throw new Error(`[PrototypePreviewer] demo children 必须是数组：${path.join('.')}`);
      }
      (node as any).children.forEach((child: DemoChild, i: number) =>
        walk(child, [...path, 'children', String(i)])
      );
    }
  };

  walk(demo.root, ['root']);
}

export function collectPrototypeIds(node: DemoChild, out: Set<string>) {
  if (typeof node === 'string') return;
  if (node.kind === 'proto') {
    out.add(node.prototypeId);
  }
  if (node.kind === 'text') return;
  if (node.kind === 'box')
    for (const prototypeId of node.dynamicChildren?.prototypeIds ?? []) out.add(prototypeId);
  const kids = node.children ?? [];
  for (const child of kids) collectPrototypeIds(child, out);
}

export type DemoProgressStage = 'load' | 'adapt' | 'render';

export type DemoRenderOptions = {
  /** Composition-owned opt-out for an automatic backdrop only; explicit stages remain enabled. */
  automaticMaterialScene?: boolean;
  runtime: RuntimeId;
  demo: DemoSpec;
  host: HTMLElement;
  /** Reports real stage transitions without delaying module loads or mount. */
  onProgress?: (update: { plan: readonly DemoProgressStage[]; stage: DemoProgressStage }) => void;
  /** Returns false once the caller has switched away or been destroyed. */
  isCurrent?: () => boolean;
};
