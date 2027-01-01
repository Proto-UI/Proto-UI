import { definePrototype, tw, type Prototype } from '@proto.ui/core/authoring';
import {
  asFieldSelectTrigger,
  type FieldSelectTriggerProps,
  type FieldSelectTriggerExposes,
} from '@proto.ui/prototypes-base/field/select-trigger/proto';
import type { ShadcnSelectTriggerProps } from '../select/types';
import { setupSelectTriggerVisual } from '../select/trigger-visual';
import { SELECT_TRIGGER_INVALID, type SelectTranslucentStyle } from '../select/recipes';
import { setupShadcnStyleSelection04 } from '../style-scope/authoring';

export type ShadcnFieldSelectTriggerProps = FieldSelectTriggerProps & ShadcnSelectTriggerProps;
export type ShadcnFieldSelectTriggerExposes = FieldSelectTriggerExposes;

/** Base owns the Field validity, selected value, accessibility and focus. */
export default definePrototype({
  name: 'shadcn-field-select-trigger',
  setup(def) {
    const state = asFieldSelectTrigger();
    const { fieldInvalid, focusVisible } = state;
    const style = setupShadcnStyleSelection04(def, 'new-york-v4');
    const scheme = def.meta.preference('preference.colorScheme');
    const normalRing = def.derive(
      'validFocusRing',
      (read) => read.get(focusVisible) && !read.get(fieldInvalid)
    );
    const render = setupSelectTriggerVisual(def, state, normalRing, style);
    def.rule({
      when: (read) =>
        read.get(fieldInvalid) && read.get(style) === 'new-york-v4' && read.get(scheme) === 'dark',
      style: tw('border-destructive ring-destructive/40'),
    });
    def.rule({
      when: (read) =>
        read.get(fieldInvalid) && read.get(style) === 'new-york-v4' && read.get(scheme) !== 'dark',
      style: tw('border-destructive ring-destructive/20'),
    });
    def.rule({
      when: (read) =>
        read.get(fieldInvalid) && read.get(style) === 'new-york-v4' && read.get(focusVisible),
      style: tw('ring-3'),
    });
    const paintInvalid = (profile: SelectTranslucentStyle) => {
      def.rule({
        when: (read) =>
          read.get(fieldInvalid) && read.get(style) === profile && read.get(scheme) !== 'dark',
        style: tw(SELECT_TRIGGER_INVALID[profile].light),
      });
      def.rule({
        when: (read) =>
          read.get(fieldInvalid) && read.get(style) === profile && read.get(scheme) === 'dark',
        style: tw(SELECT_TRIGGER_INVALID[profile].dark),
      });
    };
    paintInvalid('vega');
    paintInvalid('nova');
    paintInvalid('maia');
    paintInvalid('lyra');
    paintInvalid('mira');
    paintInvalid('luma');
    paintInvalid('sera');
    paintInvalid('rhea');
    return render;
  },
}) as Prototype<ShadcnFieldSelectTriggerProps, ShadcnFieldSelectTriggerExposes>;
