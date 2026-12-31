/** What a reader sees of `node`: its shadow tree and the content of its slots, not its light tree. */
function seen(node: Node): Iterable<Node> {
  const root = (node as Element).shadowRoot;
  if (root) return root.childNodes;
  const assigned = (node as HTMLSlotElement).assignedNodes?.() ?? [];
  return assigned.length ? assigned : node.childNodes;
}

/**
 * A still copy of the words and icons of a control, each at its place in the screen, without the
 * control itself. `at` turns a box of the screen into one of the holder.
 */
export function copyLabel(
  control: Element,
  at: (box: DOMRect) => { x: number; y: number; width: number; height: number }
): HTMLElement {
  const document = control.ownerDocument;
  const win = document.defaultView!;
  const holder = document.createElement('div');
  const add = (part: HTMLElement | SVGElement, box: DOMRect, style: CSSStyleDeclaration) => {
    const { x, y, width, height } = at(box);
    Object.assign(part.style, {
      position: 'absolute',
      margin: '0',
      left: `${x}px`,
      top: `${y}px`,
      width: `${width}px`,
      height: `${height}px`,
      color: style.color,
      opacity: style.opacity,
    });
    holder.append(part);
  };
  const visit = (node: Node) => {
    if (node.nodeType === 3) {
      const text = node.textContent!.trim();
      const parent = node.parentElement;
      if (!text || !parent) return;
      const range = document.createRange();
      range.selectNodeContents(node);
      const box = range.getBoundingClientRect?.();
      const style = win.getComputedStyle(parent);
      if (!box?.width || style.visibility === 'hidden') return;
      const part = document.createElement('span');
      part.textContent = text;
      for (const name of ['font', 'letter-spacing', 'font-feature-settings', 'text-transform'])
        part.style.setProperty(name, style.getPropertyValue(name));
      part.style.whiteSpace = 'nowrap';
      add(part, box, style);
      // The box of a range is as high as its letters, so one line fills it.
      part.style.lineHeight = part.style.height;
    } else if (node.nodeName.toLowerCase() === 'svg') {
      const svg = node as SVGElement;
      const box = svg.getBoundingClientRect();
      if (box.width) add(svg.cloneNode(true) as SVGElement, box, win.getComputedStyle(svg));
    } else if (node.nodeType === 1) for (const child of seen(node)) visit(child);
  };
  visit(control);
  return holder;
}
