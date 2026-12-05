import type { SvgTag, ValueType } from './component-ir.ts';

const required: Record<SvgTag, readonly string[]> = {
  svg: ['viewBox'],
  g: [],
  path: ['d'],
  circle: ['cx', 'cy', 'r'],
  rect: ['width', 'height'],
  line: ['x1', 'y1', 'x2', 'y2'],
  polyline: ['points'],
  ellipse: ['cx', 'cy', 'rx', 'ry'],
  polygon: ['points'],
};
const presentation = new Set([
  'fill',
  'stroke',
  'strokeWidth',
  'strokeLinecap',
  'strokeLinejoin',
  'fillRule',
  'clipRule',
  'opacity',
  'transform',
]);

export function svgTag(tag: string): tag is SvgTag {
  return Object.hasOwn(required, tag);
}
export function requiredGeometry(tag: SvgTag): readonly string[] {
  return required[tag];
}
export function svgAttribute(tag: SvgTag, name: string, type: ValueType): boolean {
  const allowed =
    presentation.has(name) ||
    required[tag].includes(name) ||
    (tag === 'svg' && ['width', 'height', 'aria-hidden'].includes(name)) ||
    (tag === 'rect' && ['x', 'y', 'rx', 'ry'].includes(name));
  if (!allowed) return false;
  if (['viewBox', 'd', 'points', 'transform'].includes(name)) return type === 'text';
  if (tag === 'ellipse' && required[tag].includes(name)) return type === 'number';
  return type === 'text' || type === 'number';
}

export function svgAttributeName(name: string): string {
  return name === 'viewBox' ? name : name.replace(/[A-Z]/g, (letter) => `-${letter.toLowerCase()}`);
}
