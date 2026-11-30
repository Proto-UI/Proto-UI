export function ensureDefined(ctor: CustomElementConstructor, defaultTag: string): string {
  const existingName = customElements.getName?.(ctor);
  if (existingName) return existingName;
  const existingCtor = customElements.get(defaultTag);
  if (existingCtor === ctor) return defaultTag;
  if (!existingCtor) {
    customElements.define(defaultTag, ctor);
    return defaultTag;
  }
  let index = 2;
  while (customElements.get(`${defaultTag}-${index}`)) index++;
  const tag = `${defaultTag}-${index}`;
  customElements.define(tag, ctor);
  return tag;
}

export type AppearanceStyle = Readonly<Record<string, string | number | undefined>>;

// Standard CSS properties that accept unitless numeric values (matching React's style handling).
const UNITLESS_CSS_PROPERTIES = new Set([
  'animationIterationCount',
  'aspectRatio',
  'borderImageOutset',
  'borderImageSlice',
  'borderImageWidth',
  'boxFlex',
  'boxFlexGroup',
  'boxOrdinalGroup',
  'columnCount',
  'columns',
  'flex',
  'flexGrow',
  'flexPositive',
  'flexShrink',
  'flexNegative',
  'flexOrder',
  'gridArea',
  'gridRow',
  'gridRowEnd',
  'gridRowSpan',
  'gridRowStart',
  'gridColumn',
  'gridColumnEnd',
  'gridColumnSpan',
  'gridColumnStart',
  'fontWeight',
  'lineClamp',
  'lineHeight',
  'opacity',
  'order',
  'orphans',
  'scale',
  'tabSize',
  'widows',
  'zIndex',
  'zoom',
  'fillOpacity',
  'floodOpacity',
  'stopOpacity',
  'strokeDasharray',
  'strokeDashoffset',
  'strokeMiterlimit',
  'strokeOpacity',
  'strokeWidth',
  'WebkitLineClamp',
  'webkitLineClamp',
]);

export function applyAppearance(
  element: HTMLElement,
  appliedKeys: Set<string>,
  next: AppearanceStyle | undefined
): void {
  const nextKeys = new Set<string>();
  if (next) {
    for (const [key, value] of Object.entries(next)) {
      if (value === undefined) continue;
      nextKeys.add(key);
      if (key.startsWith('--')) {
        element.style.setProperty(key, String(value));
      } else {
        (element.style as unknown as Record<string, string>)[key] =
          typeof value === 'number'
            ? UNITLESS_CSS_PROPERTIES.has(key)
              ? String(value)
              : `${value}px`
            : value;
      }
    }
  }
  for (const key of appliedKeys) {
    if (nextKeys.has(key)) continue;
    if (key.startsWith('--')) element.style.removeProperty(key);
    else (element.style as unknown as Record<string, string>)[key] = '';
  }
  appliedKeys.clear();
  for (const key of nextKeys) appliedKeys.add(key);
}

export interface KeyedChildElement<Props> extends HTMLElement {
  setProps(props: Props): void;
}

export class ChildSlot<Props, El extends KeyedChildElement<Props>> {
  readonly anchor: Comment;
  readonly #create: () => El;
  #key: string | undefined;
  #element: El | undefined;

  constructor(create: () => El) {
    this.anchor = document.createComment('pui-child');
    this.#create = create;
  }

  sync(key: string, props: Props): void {
    if (this.#element && this.#key === key) {
      this.#element.setProps(props);
      return;
    }
    if (this.#element) {
      this.#element.remove();
      this.#element = undefined;
    }
    const next = this.#create();
    this.#key = key;
    this.#element = next;
    next.setProps(props);
    this.anchor.parentNode?.insertBefore(next, this.anchor);
  }

  dispose(): void {
    if (this.#element) {
      this.#element.remove();
      this.#element = undefined;
    }
    this.#key = undefined;
  }
}
