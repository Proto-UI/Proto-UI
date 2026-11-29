# Prototype upstream conformance and completion

Every prototype and design family follows definition-first, prototype-first completion. Missing upstream semantics are defined, prototyped, and wired into real consumers rather than worked around per host or page.

## Scope & Limits

- Applies to all Base prototypes and design-language projections (Shadcn, Brutalist, Bootstrap 2.3.2, Liquid Glass).
- Supplements `AGENTS.md` and `spec/**`; cataloged entities remain normative.
- Screenshots, source exports, or isolated unit tests alone are not full completion; pair behavioral, accessibility, and visual checks as needed.

## Pin upstream references and inventory semantics

- Pin the official upstream source for each component and family to an exact revision or release (or URL + retrieval date when only docs exist).
- Inventory the full semantic surface: props/defaults, controlled and uncontrolled state, events and cancellation, parts and compositions, selection, disabled/readOnly, keyboard/pointer/touch/IME, RTL/orientation, focus and accessibility, presence and state motion, and reduced-motion behavior.
- Map framework- or DOM-specific APIs to portable semantic equivalents or explicit boundaries instead of silently dropping them.

## Upstream sizing baseline (PR #872)

- For prototypes covered by PR #872, the confirmed upstream version is authoritative for dimensions.
- Preserve relative units (`rem`, `em`, font scaling, spacing) rather than baking pixel approximations at the default font size.
- If a Proto definition conflicts with the confirmed upstream sizing, update the definition, implementation, and tests together.

## Mandatory prototype-first closure

Close the loop for any missing capability:

1. Define the shared semantics, inputs, outputs, state ownership, and acceptance criteria.
2. Define any missing neutral capability needed by that behavior.
3. Implement semantics in Base and design-language deltas in each applicable family.
4. Consume the real prototypes in website demos and apps—no page-local DOM/CSS substitutes.
5. Verify both the prototype implementation and real host composition.

Keep component policy in prototypes, not in Adapters, Hosts, or Compiler/IR special cases. Hosts and Adapters project neutral capabilities (input, geometry, focus, accessibility, rendering, animation) only. When a neutral capability is missing, file a minimal reproduction and owner instead of shrinking scope silently; any intentional divergence requires explicit maintainer approval.

## Verification

Verify each family against its own reference across:

- Default and non-default states, controlled/uncontrolled updates, disabled/readOnly.
- Keyboard, pointer, touch, IME, LTR/RTL, focus entry/return/trapping, and real accessibility behavior.
- Mount/unmount/re-entry, state and presence motion trajectories, interruption/reversal, and reduced motion.
- Real consumer usage across target Adapters and Compiler targets when applicable.
