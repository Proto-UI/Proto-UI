type SurfaceDeclaration = Readonly<{
  before: string;
  beforePriority: string;
  written: string;
  priority: string;
}>;

/** An explicit caller appearance layer on a real child root. Withdraw before the next
 * authored render, then apply before the authored style projection. Other runtime
 * writers keep newer values; a discarded view cannot affect a replacement root. */
export class CallerSurfaceStyles {
  readonly #root: HTMLElement;
  readonly #owned = new Map<string, SurfaceDeclaration>();
  #probe?: CSSStyleDeclaration;

  constructor(root: HTMLElement) {
    this.#root = root;
  }

  clear(): void {
    const { style } = this.#root;
    for (const [name, claim] of this.#owned) {
      if (
        style.getPropertyValue(name) !== claim.written ||
        style.getPropertyPriority(name) !== claim.priority
      )
        continue;
      if (claim.before) style.setProperty(name, claim.before, claim.beforePriority);
      else style.removeProperty(name);
    }
    this.#owned.clear();
  }

  write(next: Readonly<Record<string, string>> | undefined): void {
    if (!next || !Object.keys(next).length) return;
    const probe = (this.#probe ??= this.#root.ownerDocument.createElement('span').style);
    probe.cssText = '';
    for (const [key, value] of Object.entries(next)) {
      const name = key.startsWith('--')
        ? key
        : key === 'cssFloat'
          ? 'float'
          : key
              .replace(/^ms(?=[A-Z])/, '-ms')
              .replace(/[A-Z]/g, (letter) => '-' + letter.toLowerCase());
      const text = value.replace(/\s*!important\s*$/i, '');
      probe.setProperty(name, text, text === value ? '' : 'important');
    }
    const { style } = this.#root;
    for (let i = 0; i < probe.length; i++) {
      const name = probe.item(i),
        value = probe.getPropertyValue(name),
        priority = probe.getPropertyPriority(name);
      const before = style.getPropertyValue(name),
        beforePriority = style.getPropertyPriority(name);
      style.setProperty(name, value, priority);
      this.#owned.set(name, {
        before,
        beforePriority,
        written: style.getPropertyValue(name),
        priority: style.getPropertyPriority(name),
      });
    }
  }
}
