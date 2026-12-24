---
kind: design
status: active
date: 2026-12-24
---

# What a part says about its glass

**Proposal:** a part says what its glass is: the kind (`variant`), its own colour (`tint`), what lies behind it (`source`), its answer to a press (`deformation`), and that its content turns with it (`content`, new). Merging with neighbours (`joins`) has a proposed form and gets its field with its frames. Everything else follows from style, geometry, the host or the one optical specification.

## Scope and limits

- This note proposes. The grammar changes in `spec/**` and code after a decision.
- Apple facts come from the frames of the optics lane (iOS 26.2 simulator). Results marked _measured_ come from Chrome 158 with a software rasteriser.
- No field carries an optical number. Blur, reach, zone, lift and rim have no name in proto.

## The atoms

All fields in this table are authored. "New" fields need the contract revision below.

| Atom | Values | Meaning | Apple frames |
| --- | --- | --- | --- |
| `intent` | `'liquid-glass'` | The part is glass of our own optical model | Yes |
| `variant` | `'regular'` (default), `'clear'` | Regular keeps content readable; clear shows the backdrop as it is | Yes, light and dark |
| `source` | `'in-app-backdrop'`, `'owned-scene'`, `'behind-window'` | What lies behind the glass | Checks, ramps, edges, 28 plain colours |
| `tint` | `'style-fill'` | The glass takes the fill that style gives the part | None yet |
| `deformation` | `press`: `rest` or `pressed`, `contact: 'pointer'` | The glass answers a press, and the pointer inside it | None yet; needs a real touch |
| `content` (new) | `'follows-glass'` | The content has one ink, which turns light or dark with the glass | The turn of the glass: yes. Apple's ink: none yet |
| `joins` (proposal only) | `{ family, role }` | This glass merges with the other glass in the named container | None yet, so no field yet |

`intent`, `variant`, `tint` and `deformation` belong to the candidate, which state selects. `source`, `content` and `joins` belong to the slot, because they describe the structure of the part.

### Sample source

```ts
const props = def.props.define({
  look: { type: 'enum', options: ['regular', 'prominent', 'overlay'], default: 'regular' },
});
const { pressed } = asButton();

def.rule({ when: () => true, style: tw('rounded-full bg-secondary text-secondary-foreground') });
def.rule({
  when: (read) => read.get(props.look) === 'prominent',
  style: tw('bg-primary text-primary-foreground'),
});

// What lies behind the glass, and that the label turns with it.
def.view.material({
  source: { kind: 'in-app-backdrop' },
  content: 'follows-glass',
});

// What the glass is, by state.
def.rule({
  when: (read) => read.get(props.look) === 'regular' && !read.get(pressed),
  material: { intent: 'liquid-glass', deformation: { kind: 'press', phase: 'rest' } },
});
def.rule({
  when: (read) => read.get(props.look) === 'regular' && read.get(pressed),
  material: { intent: 'liquid-glass', deformation: { kind: 'press', phase: 'pressed' } },
});
def.rule({
  when: (read) => read.get(props.look) === 'prominent',
  material: { intent: 'liquid-glass', tint: 'style-fill' },
});
def.rule({
  when: (read) => read.get(props.look) === 'overlay',
  material: { intent: 'liquid-glass', variant: 'clear' },
});
```

The form proposed for merging. It enters neither the grammar nor a contract before frames of merging glass exist:

```ts
def.view.material({
  source: { kind: 'in-app-backdrop' },
  joins: { family: TOOLBAR, role: 'root' },
});
```

### How each target realizes them

| Atom | Web, executor A | Web, executor B | Flutter | GPUI |
| --- | --- | --- | --- | --- |
| `variant` | Filter graph from the specification | WebGL shader | `ImageFilter.shader` on Impeller | Image computed from the stated source |
| `source: in-app-backdrop` | Live, Chromium | Only a backdrop it can resolve | Live, `BackdropFilter.grouped` | Refused on 0.3.0; xgpui is an opt-in host |
| `source: owned-scene` | Refused | Yes | Not planned yet | Yes: colour, gradient, image |
| `tint` | Colour stage of the graph | Shader input | Shader input | Computed with the image |
| `deformation` | New shift map per step | Shader input | Shader input | New image per step; cost not measured |
| `content` | Second layer above the content | Ink set from the readable average | Second filter with its own copy of the backdrop | Ink set from the known average |
| `joins` | One layer on the container | One draw | One filter, never one per part | One image |

Flutter on Skia and GPUI on a live backdrop refuse with a located diagnostic. Today both targets refuse every material.

### How they combine

| Pair | Rule |
| --- | --- |
| `variant` and `tint` | Tint needs `regular`, as `styleTintVariants` states today |
| `content` and `regular` | Small glass may turn with its backdrop, and the content turns in the same frame |
| No `content` and `regular` | The glass keeps the appearance of the scheme, by the author's choice |
| `content` on a host without support | The glass keeps the appearance of the scheme; the report says `appearance-held` |
| `content` and `tint` | Held, until frames show whether tinted glass turns |
| `content` and `clear` | No effect: clear glass in light never turned from grey `00` to `f0` |
| `deformation` and all others | Independent |

## Derived values and host facts

| Field | Derived from | Host or preference |
| --- | --- | --- |
| Width, height, corner radius | Style and layout |  |
| Fill, foreground, fallback, tint colour | Final style |  |
| Zone, reach, blur depth, rim, shadow, turn threshold | The specification, by geometry |  |
| Gap at which glass merges | The specification |  |
| Ink of the other appearance | **Gap:** style resolves the current scheme only |  |
| Content boxes | **Gap:** layout knows them, no interface carries them |  |
| Corner curve | **Gap:** style has only circular corners, Apple's rectangle is continuous |  |
| Scheme |  | **Gap:** guessed today from the brightness of the foreground (`program.ts`) |
| Scale, live or readable backdrop, engine |  | Host |
| Transparency, contrast, motion, forced colours |  | Preference |
| Pointer position |  | Host, when `contact` asks for it |

Proposals for the gaps:

- **Ink of the other appearance:** the theme already states every role for light and dark. The compiler and the Adapters pass both values of the part's foreground role.
- **Content boxes:** the host measures the content root. The proof needs no boxes when the bound covers the whole interior.
- **Corner curve:** a property of the shape in style, for every part and not only for glass. It stays out of this grammar.
- **Scheme:** the theme passes it as `light` or `dark`. Without it the part refuses glass with a located diagnostic, and the guess from the text colour goes away.

## Portable data

Every executor on every target takes the same record. Lengths are logical pixels and colours are sRGB from 0 to 1.

```ts
type GlassInput = {
  shape: { width: number; height: number; radius: number; scale: number };
  variant: 'regular' | 'clear';
  scheme: 'light' | 'dark';
  /** The final style fill when the part asks for tint. */
  tint: Rgba | null;
  /** The opaque plate below the glass. */
  fallback: Rgba;
  /** The foreground role in both appearances. */
  ink: { light: Rgba; dark: Rgba };
  content: 'follows-glass' | 'held';
  press: { strength: number; contact: { x: number; y: number } | null } | null;
};

type GlassFacts = {
  executor: 'live-backdrop' | 'stated-source';
  /** Logical pixels painted outside the shape, for shadow and rim. */
  outset: number;
  /** Whether the host can read the average below the shape. */
  readable: boolean;
};

type GlassRefusal = { reason: string; part: string; engine: string };
```

The constants are one data file of the optics lane. Generators turn it into the CPU reference, the filter graph, GLSL, the Flutter shader and Rust; no executor has numbers of its own.

## Content that follows the glass

Small regular glass turns dark or light with its backdrop, and executor A cannot read that backdrop. [The note on turning content](2026-12-24-liquid-glass-content.md) compares the ways and recommends a second layer above the content. Until its numbers are accepted, a part holds the appearance of its scheme and reports `appearance-held`.

## Reservation of space

`paintReservation` does not supply the 40 to 48 px that rim and shadow need, and should not. It inserts a neutral part that displaces the neighbours in layout, and only the Accordion uses it, for the press deformation. A shadow must overflow without moving anything, as `box-shadow` does.

The private layer is larger than the shape and paints there without layout. The host reports how far it paints; an ancestor that clips it cuts the shadow, as it does for any shadow.

## What the third capture has to show

The capture lane takes these axes; each changes one atom.

| Atom | Axis |
| --- | --- |
| `tint` | Three fills over the same backdrops, at both sizes; does tinted glass turn? |
| `content` | Apple's ink on both sides of the turn; the size at which it stops; slow crossings, for hysteresis and time |
| `joins` | Two shapes in one container at gaps 0, 8, 20 and 40 |
| `deformation` | Rest, held at the centre, held near one end, released |

`tint` and `deformation` exist and grow no further before that. Motion of the glass itself has no frames and no field.

## One grammar

The fields are listed in these places. The first row stays the source.

| Place | Change |
| --- | --- |
| `packages/core/src/material.ts` | Types and both snapshot functions gain `content` |
| `packages/core/src/authoring-types.ts` | The copy goes; it re-exports the types above |
| `packages/compiler/prelude/authoring.d.ts` | Stays, because the prelude has no imports; the parity test covers it |
| `packages/core/src/authoring.ts` | `view.material` takes `content` |
| `packages/compiler/src/capabilities.ts`, `producer/def-calls.ts` | Read `content` and place it in the slot |
| `packages/modules/feedback/src/create.ts`, `web/index.ts`, `material/shared-policy.ts` | Carry the slot; policy reports `appearance-held` |
| `packages/modules/rule/src/intent-builder.ts`, `eval.ts` | None: they snapshot the candidate |
| `packages/modules/feedback/src/material/visual-result.ts` | Goes in its own change: a version 1 grammar that only its test and three spec files name |
| `experiments/material-specializer/shared-intent.mjs` | None: it calls the snapshot functions |

## Done means

- One proto source per atom compiles on the four Web targets.
- GPUI and Flutter refuse the same source with a located diagnostic until they have a backend.
- The Button of the family states `content: 'follows-glass'` and no optical number.
