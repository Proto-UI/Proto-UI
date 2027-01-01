import type { BorrowedStateHandle, ExposeOf, Prototype } from '@proto.ui/core';
import type { ProtoAdapterExposes } from '@proto.ui/adapter-base';
import { asFormField, formField } from '../src/form';
import type { FieldRootProps } from '../src/field';
import { formField as shadcn } from '../../shadcn/src/form';
import { formField as neo } from '../../brutalist/src/form';

function borrowed(handle: ReturnType<typeof asFormField>) {
  const invalid: boolean = handle.stateHandles!.invalid.get();
  const borrowedInvalid: BorrowedStateHandle<boolean, FieldRootProps> =
    handle.stateHandles!.invalid;
  const pending: boolean = handle.stateHandles!.pending.get();
  // @ts-expect-error the invalid state retains its boolean domain
  const wrong: string = handle.stateHandles!.invalid.get();
  // @ts-expect-error no invented captured state
  handle.stateHandles!.formInvalid;
  // @ts-expect-error the inherited borrowed state retains its boolean domain
  borrowedInvalid.set('invalid');
  return [invalid, pending, wrong];
}
void borrowed;

type PropsOf<T> = T extends Prototype<infer P, any> ? P : never;
type Equal<A, B> =
  (<T>() => T extends A ? 1 : 2) extends <T>() => T extends B ? 1 : 2 ? true : false;
type Assert<T extends true> = T;
type ShadcnProps = Assert<PropsOf<typeof shadcn> extends PropsOf<typeof formField> ? true : false>;
type NeoProps = Assert<Equal<PropsOf<typeof neo>, PropsOf<typeof formField>>>;
type ShadcnExposes = Assert<Equal<ExposeOf<typeof shadcn>, ExposeOf<typeof formField>>>;
type NeoExposes = Assert<Equal<ExposeOf<typeof neo>, ExposeOf<typeof formField>>>;

function publicField(field: ProtoAdapterExposes<typeof shadcn> | ProtoAdapterExposes<typeof neo>) {
  const invalid: boolean = field.invalid.get();
  field.resetValidation();
  // @ts-expect-error the public invalid expose is read-only
  field.invalid.set(true);
  // @ts-expect-error no new validation owner API
  field.setInvalid(true);
  return invalid;
}
void publicField;
