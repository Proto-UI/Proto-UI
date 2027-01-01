import { advanceSpring, type Spring, type SpringState } from '@proto.ui/core';

/**
 * How a panel comes out of the control that opens it, after the menu of iOS 26.2. Two pieces move at
 * once: the control shrinks to a drop, and the panel grows out of a drop at the same place. They melt
 * together, because the outline is the blurred union of both. Numbers and their sources are in
 * `experiments/apple-glass-reference/controls.md`, "Menu from a button".
 */
export type Box = Readonly<{ x: number; y: number; width: number; height: number; radius: number }>;
export type MorphShape = Readonly<{
  panel: Box;
  anchor: Box;
  /** Size of the content against its size at rest. It runs ahead of the panel, which cuts it. */
  scale: number;
  /** Sigma of the blur that melts the two outlines together, in px. */
  soft: number;
  /** Blur of the content in px of the panel at rest. */
  haze: number;
  /** Opacity of the content. */
  ink: number;
  /** Width of the band at the edge in which the glass bends the content, in px. */
  bend: number;
  /** How much the plain fill covers the glass. A drop that has just opened is nearly solid. */
  fill: number;
}>;

/** Share of the shorter side of the control that the panel starts with. */
const DROP = 0.45;
/** What is left of the control under the open panel, and how far it goes along with the panel. */
const LEFT = 0.25;
const SOFT = 20;
const HAZE = 12;
/** Blur of the content on the screen as it opens. It is still seen after the panel has its size. */
const FRESH = 8;
const MOST_HAZE = 8;
/** The band that bends, for the drop and for the panel, while the outline is still fresh. */
const BEND = [20, 109] as const;
/** Speed of the closing panel away from the control, in ways between both per second. */
const KICK = 10.8;
/** Springs of the parts of the movement. Shares multiply the spring of the panel itself. */
const PLACE = { response: 0.795, damping: 0.716 };
const CONTENT = { response: 0.73, damping: 0.8 };
const SWING: Spring = { response: 0.395, damping: 0.5 };
const FAST: Spring = { response: 0.07, damping: 1 };
const STILL: SpringState = { position: 0, velocity: 0 };
const mix = (a: number, b: number, share: number) => a + (b - a) * share;
const clamp = (value: number) => Math.min(1, Math.max(0, value));

/** The movement between the control (0) and the panel at rest (1). It can turn round at any time. */
export function createAnchorMorph() {
  let open = false;
  let size = STILL;
  let place = STILL;
  let content = STILL;
  /** Way beside `size` while the panel closes. */
  let swing = STILL;
  let width = STILL;
  /** What is left of a calm spring since the last turn, from 1 to 0. */
  let calm = STILL;
  let soft = STILL;
  /** What is left of the bend of the content. Only opening bends it. */
  let bend = STILL;
  let fresh = STILL;
  let round: SpringState = { position: 1, velocity: 0 };

  return {
    /** Sets the end at once. */
    settle(next: boolean): void {
      open = next;
      size = place = content = width = { position: next ? 1 : 0, velocity: 0 };
      swing = calm = soft = bend = fresh = STILL;
      round = { position: next ? 0 : 1, velocity: 0 };
    },
    turn(next: boolean): void {
      if (next === open) return;
      open = next;
      calm = { position: 1, velocity: 0 };
      if (next) {
        // A panel that turns round on its way has less of the way left to blur and to bend.
        const left = 1 - clamp(size.position);
        fresh = { position: left, velocity: 0 };
        bend = { position: Math.max(bend.position, left ** 3), velocity: 0 };
      }
      if (!next)
        swing = {
          position: place.position - size.position,
          velocity: place.velocity - size.velocity + KICK * clamp(size.position),
        };
    },
    advance(spring: Spring, seconds: number): void {
      const to = open ? 1 : 0;
      size = advanceSpring(size, to, spring, seconds);
      if (open) {
        const looser = {
          response: PLACE.response * spring.response,
          damping: PLACE.damping * spring.damping,
        };
        place = advanceSpring(place, 1, looser, seconds);
        const ahead = {
          response: CONTENT.response * spring.response,
          damping: CONTENT.damping * spring.damping,
        };
        content = advanceSpring(content, 1, ahead, seconds);
      } else {
        content = advanceSpring(content, 0, spring, seconds);
        swing = advanceSpring(swing, 0, SWING, seconds);
        place = {
          position: size.position + swing.position,
          velocity: size.velocity + swing.velocity,
        };
      }
      const own = open
        ? { response: 0.6 * spring.response, damping: 1 }
        : { response: 1.22 * spring.response, damping: 0.85 * spring.damping };
      width = advanceSpring(width, to, own, seconds);
      const slow = { response: (open ? 1 : 0.82) * spring.response, damping: 1 };
      calm = advanceSpring(calm, 0, slow, seconds);
      bend = advanceSpring(bend, 0, { response: 1.32 * spring.response, damping: 1 }, seconds);
      fresh = advanceSpring(fresh, 0, { response: 0.84 * spring.response, damping: 1 }, seconds);
      soft = advanceSpring(
        soft,
        1 - Math.exp(-calm.position / (open ? 0.034 : 0.32)),
        FAST,
        seconds
      );
      round = open
        ? advanceSpring(round, clamp((calm.position - 0.05) / 0.25), FAST, seconds)
        : advanceSpring(round, 1, slow, seconds);
    },
    get resting(): boolean {
      const to = open ? 1 : 0;
      const near = ({ position, velocity }: SpringState, share: number) =>
        Math.abs(position - to) < share && Math.abs(velocity) < 20 * share;
      // A share of the menu is more px than the same share of its control.
      return (
        near(size, 3e-3) &&
        near(place, 3e-3) &&
        near(content, 3e-3) &&
        near(width, 1e-2) &&
        soft.position < 0.02
      );
    },
    /** How far the panel is out, near 0 to 1. */
    get share(): number {
      return size.position;
    },
    shape(panel: Box, anchor: Box): MorphShape {
      const p = size.position;
      const low = Math.min(anchor.width, anchor.height);
      const scale = Math.max(0.02, mix((DROP * low) / panel.width, 1, p));
      // The panel starts as a square of its width and gets its own height on the way.
      const height = mix(panel.width, panel.height, p);
      const radius = mix(panel.radius, Math.min(panel.width, height) / 2, clamp(round.position));
      const way = { x: middleX(panel) - middleX(anchor), y: middleY(panel) - middleY(anchor) };
      const end = {
        x: middleX(anchor) + LEFT * way.x,
        y: middleY(anchor) + LEFT * way.y,
      };
      // A drop that the open panel would not cover goes away completely.
      const reach = (LEFT * anchor.height) / 2;
      const covered =
        end.x - reach >= panel.x &&
        end.x + reach <= panel.x + panel.width &&
        end.y - reach >= panel.y &&
        end.y + reach <= panel.y + panel.height;
      const left = covered ? LEFT : 0;
      const tall = Math.max(0, anchor.height * mix(1, left, p));
      const wide = Math.max(0, mix(anchor.width, left * anchor.height, width.position));
      const inner = Math.max(0.02, mix((DROP * low) / panel.width, 1, content.position));
      return {
        scale: inner,
        soft: SOFT * clamp(soft.position),
        haze: open
          ? Math.min(MOST_HAZE, (FRESH * clamp(fresh.position)) / inner)
          : HAZE * clamp(1 - p),
        ink: clamp(p) * (1 - 0.35 * clamp(bend.position)),
        bend: mix(...BEND, clamp(p)) * clamp(bend.position),
        fill: clamp(fresh.position) ** 2,
        panel: around(
          middleX(anchor) + way.x * place.position,
          middleY(anchor) + way.y * place.position,
          panel.width * scale,
          height * scale,
          radius * scale
        ),
        anchor: around(
          mix(middleX(anchor), end.x, p),
          mix(middleY(anchor), end.y, p),
          wide,
          tall,
          (anchor.radius * tall) / (anchor.height || 1)
        ),
      };
    },
  };
}

const middleX = (box: Box) => box.x + box.width / 2;
const middleY = (box: Box) => box.y + box.height / 2;
const around = (x: number, y: number, width: number, height: number, radius: number): Box => ({
  x: x - width / 2,
  y: y - height / 2,
  width,
  height,
  radius: Math.min(radius, width / 2, height / 2),
});

/** Distances to the melted outline on a grid, negative inside. */
export type MorphField = Readonly<{
  x: number;
  y: number;
  step: number;
  columns: number;
  rows: number;
  values: Float32Array;
}>;

/** Distance of a point to a box with round corners. */
function away(x: number, y: number, box: Box): number {
  const across = Math.abs(x - middleX(box)) - box.width / 2 + box.radius;
  const down = Math.abs(y - middleY(box)) - box.height / 2 + box.radius;
  return (
    Math.hypot(Math.max(across, 0), Math.max(down, 0)) +
    Math.min(Math.max(across, down), 0) -
    box.radius
  );
}

/** The union of both pieces over `area`, blurred by `soft`. */
export function meltField(
  { panel, anchor, soft }: MorphShape,
  area: Readonly<{ x: number; y: number; width: number; height: number }>,
  step = 4
): MorphField {
  const columns = Math.ceil(area.width / step) + 1;
  const rows = Math.ceil(area.height / step) + 1;
  let values = new Float32Array(columns * rows);
  for (let row = 0, at = 0; row < rows; row++)
    for (let column = 0; column < columns; column++, at++) {
      const x = area.x + column * step;
      const y = area.y + row * step;
      const near = away(x, y, panel);
      values[at] =
        anchor.width > 0 && anchor.height > 0 ? Math.min(near, away(x, y, anchor)) : near;
    }
  const sigma = soft / step;
  if (sigma > 0.1) {
    const reach = Math.ceil(2.6 * sigma);
    const shares: number[] = [];
    let total = 0;
    for (let i = 0; i <= reach; i++) {
      const share = Math.exp(-(i * i) / (2 * sigma * sigma));
      shares.push(share);
      total += i ? 2 * share : share;
    }
    const pass = (
      from: Float32Array,
      count: number,
      stride: number,
      lines: number,
      jump: number
    ) => {
      const to = new Float32Array(from.length);
      for (let line = 0; line < lines; line++)
        for (let i = 0; i < count; i++) {
          const start = line * jump;
          let sum = shares[0]! * from[start + i * stride]!;
          for (let k = 1; k <= reach; k++)
            sum +=
              shares[k]! *
              (from[start + Math.max(0, i - k) * stride]! +
                from[start + Math.min(count - 1, i + k) * stride]!);
          to[start + i * stride] = sum / total;
        }
      return to;
    };
    values = pass(values, columns, 1, rows, columns) as Float32Array<ArrayBuffer>;
    values = pass(values, rows, columns, columns, 1) as Float32Array<ArrayBuffer>;
  }
  return { x: area.x, y: area.y, step, columns, rows, values };
}

/** The outline as points around the middle of the panel. */
export function meltOutline(field: MorphField, middle: { x: number; y: number }, points = 120) {
  const { step, columns, rows, values } = field;
  const read = (x: number, y: number) => {
    const across = Math.min(columns - 1.001, Math.max(0, (x - field.x) / step));
    const down = Math.min(rows - 1.001, Math.max(0, (y - field.y) / step));
    const i = Math.floor(across);
    const j = Math.floor(down);
    const [u, v] = [across - i, down - j];
    const at = j * columns + i;
    return mix(
      mix(values[at]!, values[at + 1]!, u),
      mix(values[at + columns]!, values[at + columns + 1]!, u),
      v
    );
  };
  const most = Math.hypot(columns, rows) * step;
  return Array.from({ length: points }, (_, index) => {
    const angle = (2 * Math.PI * index) / points;
    const [cos, sin] = [Math.cos(angle), Math.sin(angle)];
    const at = (r: number) => read(middle.x + r * cos, middle.y + r * sin);
    // The distance says how far the next step may go, a little less after the blur.
    let r = 0;
    for (let i = 0; i < 60 && r < most; i++) {
      const depth = -at(r);
      if (depth < 0.02) break;
      r += Math.max(0.05, depth);
    }
    return { x: middle.x + r * cos, y: middle.y + r * sin };
  });
}
