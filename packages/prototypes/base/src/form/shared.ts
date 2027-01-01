import { createAnatomyFamily, createContextKey, text } from '@proto.ui/core/authoring';
export const FORM_FAMILY = createAnatomyFamily('base-form', {
  roles: {
    root: {
      actions: {
        requestSubmit: [],
        requestReset: [],
        /** What a Field says of itself is new. */
        __fieldChanged: [],
        /** A Field is no longer what the submission began with. */
        __fieldMoved: [],
      },
    },
    field: {
      states: {
        __formName: 'string',
        __formValue: 'data',
        /** Takes part: it is not disabled. */
        __formActive: 'boolean',
        /** Has the one control that a Field needs. */
        __formControlled: 'boolean',
        /** Its value has a name to go under. */
        __formListed: 'boolean',
        __formSubmits: 'boolean',
        /** The last submission that it has validated itself for, and what came out of it. One text,
         * so that nobody reads a new number beside an old verdict. */
        __formAnswer: 'string',
        /** The last reset that it has made. */
        __formCleared: 'number',
      },
      actions: { focusControl: [] },
    },
    submit: {},
    reset: {},
  },
  cardinality: {
    root: { min: 1, max: 1 },
    field: { min: 0, max: '*' },
    submit: { min: 0, max: '*' },
    reset: { min: 0, max: '*' },
  },
  relations: ['field', 'submit', 'reset'].map((child) => ({
    kind: 'contains' as const,
    parent: 'root',
    child,
  })),
});
/** What a Field says when it has answered. Without a verdict it still waits for the application. */
export const formAnswer = (submission: number, verdict: 'valid' | 'invalid' | '') =>
  text.fromNumber(submission) + ' ' + verdict;

export type FormContext = {
  disabled: boolean;
  pending: boolean;
  submitted: boolean;
  /** Counts what the Root asks of its Fields. They answer with the number. */
  submission: number;
  resets: number;
  validationResets: number;
  /** A reset that not every Field has made yet. */
  clearing: boolean;
};
export const FORM_CONTEXT = createContextKey<FormContext>('base-form');
