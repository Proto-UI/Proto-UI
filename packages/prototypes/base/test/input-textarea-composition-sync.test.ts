import { afterEach, describe, expect, it } from 'vitest';
import { AdaptToWebComponent, setElementProps } from '@proto.ui/adapter-web-component';
import { fieldControl, fieldRoot, fieldTextarea } from '../src/field';
import { inputRoot } from '../src/input';
import { textareaRoot } from '../src/textarea';

for (const proto of [inputRoot, textareaRoot, fieldRoot, fieldControl, fieldTextarea]) {
  AdaptToWebComponent(proto as any);
}

async function flush(): Promise<void> {
  for (let i = 0; i < 4; i++) await Promise.resolve();
}

afterEach(async () => {
  document.body.replaceChildren();
  await flush();
});

describe('Input and textarea composition and sync', () => {
  it.each(['base-field-control', 'base-field-textarea'])(
    '%s 禁用时的焦点请求不会在下一轮重新启用时生效',
    async (name) => {
      const field = document.createElement('base-field-root');
      const control = document.createElement(name) as any;
      setElementProps(control, { disabled: true });
      field.append(control);
      document.body.append(field);
      await flush();
      const target = control.querySelector('input,textarea');
      expect(target.disabled).toBe(true);
      control.getExposes().focusSelf();
      await Promise.resolve();
      setElementProps(control, { disabled: false });
      await flush();
      expect(target.disabled).toBe(false);
      expect(document.activeElement).not.toBe(target);
      control.getExposes().focusSelf();
      await flush();
      expect(document.activeElement).toBe(target);
    }
  );

  it('inputRoot reentrant sync() does not clobber newer value, readOnly, disabled, or focusability', async () => {
    const el = document.createElement('base-input-root') as any;
    setElementProps(el, { value: 'a', disabled: false, readOnly: false });
    document.body.appendChild(el);
    await flush();

    const target = el.querySelector('input') as HTMLInputElement;
    expect(target.value).toBe('a');

    let redirected = false;
    const unsub = el.getExposes().disabled.subscribe((e: any) => {
      if (e.type === 'next' && e.next === true && !redirected) {
        redirected = true;
        setElementProps(el, { value: 'b', disabled: false, readOnly: true });
      }
    });
    try {
      setElementProps(el, { value: 'a', disabled: true, readOnly: false });
      await flush();

      expect(target.value).toBe('b');
      expect(target.disabled).toBe(false);
      expect(target.readOnly).toBe(true);
      expect(el.getExposes().value.get()).toBe('b');
      expect(el.getExposes().disabled.get()).toBe(false);
      expect(el.getExposes().readOnly.get()).toBe(true);
      el.getExposes().focusSelf();
      expect(document.activeElement).toBe(target);
    } finally {
      unsub?.();
    }
  });

  it('inputRoot editingEpoch stops superseded input handler from clobbering active composition', async () => {
    const el = document.createElement('base-input-root') as any;
    setElementProps(el, { defaultValue: 'a' });
    document.body.appendChild(el);
    await flush();

    const target = el.querySelector('input') as HTMLInputElement;
    const order: string[] = [];
    el.addEventListener('compositionStart', () => order.push('compositionStart'));
    el.addEventListener('valueChange', () => order.push('valueChange'));

    let started = false;
    const unsub = el.getExposes().value.subscribe((e: any) => {
      if (e.type === 'next' && !started) {
        started = true;
        target.dispatchEvent(new Event('compositionstart', { bubbles: true }));
      }
    });
    try {
      target.value = 'b';
      target.dispatchEvent(new Event('input', { bubbles: true }));
      await flush();

      expect(el.getExposes().composing.get()).toBe(true);
      // 0.4 atomic publication commits valueChange before the value observer dispatches compositionstart.
      expect(order).toEqual(['valueChange', 'compositionStart']);
    } finally {
      unsub?.();
    }
  });

  it('textareaRoot reentrant sync() does not clobber newer props or focusability', async () => {
    const el = document.createElement('base-textarea-root') as any;
    setElementProps(el, { value: 'a', disabled: false, readOnly: false });
    document.body.appendChild(el);
    await flush();

    const target = el.querySelector('textarea') as HTMLTextAreaElement;
    let redirected = false;
    const unsub = el.getExposes().disabled.subscribe((e: any) => {
      if (e.type === 'next' && e.next === true && !redirected) {
        redirected = true;
        setElementProps(el, { value: 'b', disabled: false, readOnly: true });
      }
    });
    try {
      setElementProps(el, { value: 'a', disabled: true, readOnly: false });
      await flush();

      expect(target.value).toBe('b');
      expect(target.disabled).toBe(false);
      expect(target.readOnly).toBe(true);
      expect(el.getExposes().value.get()).toBe('b');
      expect(el.getExposes().readOnly.get()).toBe(true);
      el.getExposes().focusSelf();
      expect(document.activeElement).toBe(target);
    } finally {
      unsub?.();
    }
  });

  it('textareaRoot resetValue clears composing before emitting frozen valueChange and preserves creation-locked controlled mode', async () => {
    const el = document.createElement('base-textarea-root') as any;
    setElementProps(el, { value: 'owner' });
    document.body.appendChild(el);
    await flush();

    const target = el.querySelector('textarea') as HTMLTextAreaElement;
    target.dispatchEvent(new Event('compositionstart', { bubbles: true }));
    expect(el.getExposes().composing.get()).toBe(true);

    const seen: Array<{ composingState: boolean; detail: any; frozen: boolean }> = [];
    el.addEventListener('valueChange', (e: CustomEvent) => {
      seen.push({
        composingState: el.getExposes().composing.get(),
        detail: e.detail,
        frozen: Object.isFrozen(e.detail),
      });
    });

    el.getExposes().resetValue();
    expect(seen).toHaveLength(1);
    expect(seen[0]!.composingState).toBe(false);
    expect(seen[0]!.detail.value).toBe('owner');
    expect(seen[0]!.detail.composing).toBe(false);
    expect(seen[0]!.frozen).toBe(true);

    // Patching without `value` after controlled mount must still emit controlled reset proposal.
    setElementProps(el, { disabled: false });
    await flush();
    el.getExposes().resetValue();
    expect(seen).toHaveLength(2);
    expect(seen[1]!.detail.value).toBe('owner');
  });

  it('fieldTextarea reports composing=true to FieldRoot before emitting compositionStart', async () => {
    const field = document.createElement('base-field-root') as any;
    const control = document.createElement('base-field-textarea') as any;
    setElementProps(field, { required: true, validationMode: 'manual' });
    field.append(control);
    document.body.appendChild(field);
    await flush();

    const target = control.querySelector('textarea') as HTMLTextAreaElement;
    let validateResult: unknown = 'not-called';
    control.addEventListener('compositionStart', () => {
      validateResult = field.getExposes().validate();
    });

    target.dispatchEvent(new Event('compositionstart', { bubbles: true }));
    await flush();

    expect(validateResult).toBeNull();
    expect(field.getExposes().invalid.get()).toBe(false);
  });

  it('fieldControl reentrant sync() does not regress value, readOnly, required, or focus', async () => {
    const field = document.createElement('base-field-root') as any;
    const control = document.createElement('base-field-control') as any;
    setElementProps(control, { value: 'a', disabled: false, readOnly: false, required: false });
    field.append(control);
    document.body.appendChild(field);
    await flush();

    const target = control.querySelector('input') as HTMLInputElement;
    expect(target.value).toBe('a');

    const values: string[] = [];
    const readOnlys: boolean[] = [];
    const requireds: boolean[] = [];
    let redirected = false;
    const offValue = control.getExposes().value.subscribe((e: any) => {
      if (e.type === 'next') values.push(e.next);
    });
    const offReadOnly = control.getExposes().readOnly.subscribe((e: any) => {
      if (e.type === 'next') readOnlys.push(e.next);
    });
    const offRequired = control.getExposes().required.subscribe((e: any) => {
      if (e.type === 'next') requireds.push(e.next);
    });
    const offDisabled = control.getExposes().disabled.subscribe((e: any) => {
      if (e.type === 'next' && e.next === true && !redirected) {
        redirected = true;
        setElementProps(control, { value: 'b', disabled: false, readOnly: true, required: true });
        control.getExposes().focusSelf();
      }
    });
    try {
      setElementProps(control, { value: 'a', disabled: true, readOnly: false, required: false });
      await flush();

      expect(redirected).toBe(true);
      expect(values).toEqual(['b']);
      expect(readOnlys).toEqual([true]);
      expect(requireds).toEqual([true]);
      expect(target.value).toBe('b');
      expect(target.disabled).toBe(false);
      expect(target.readOnly).toBe(true);
      expect(target.required).toBe(true);
      expect(control.getExposes().value.get()).toBe('b');
      expect(control.getExposes().disabled.get()).toBe(false);
      expect(control.getExposes().readOnly.get()).toBe(true);
      expect(control.getExposes().required.get()).toBe(true);
      expect(document.activeElement).toBe(target);
    } finally {
      offDisabled?.();
      offValue?.();
      offReadOnly?.();
      offRequired?.();
    }
  });

  it('fieldControl reentrant sync() via parent FieldRoot context update does not regress policy, value, or focus', async () => {
    const field = document.createElement('base-field-root') as any;
    const control = document.createElement('base-field-control') as any;
    setElementProps(field, { disabled: false, readOnly: false, required: false });
    setElementProps(control, { value: 'a' });
    field.append(control);
    document.body.appendChild(field);
    await flush();

    const target = control.querySelector('input') as HTMLInputElement;
    setElementProps(field, { disabled: false, readOnly: false, required: false, minLength: 2 });
    await flush();
    const values: string[] = [];
    const readOnlys: boolean[] = [];
    const requireds: boolean[] = [];
    let redirected = false;
    const offValue = control.getExposes().value.subscribe((e: any) => {
      if (e.type === 'next') values.push(e.next);
    });
    const offReadOnly = control.getExposes().readOnly.subscribe((e: any) => {
      if (e.type === 'next') readOnlys.push(e.next);
    });
    const offRequired = control.getExposes().required.subscribe((e: any) => {
      if (e.type === 'next') requireds.push(e.next);
    });
    const offDisabled = control.getExposes().disabled.subscribe((e: any) => {
      if (e.type === 'next' && e.next === true && !redirected) {
        redirected = true;
        setElementProps(field, { disabled: false, readOnly: true, required: true, minLength: 10 });
        setElementProps(control, { value: 'b' });
        control.getExposes().focusSelf();
      }
    });
    try {
      setElementProps(field, { disabled: true, readOnly: false, required: false, minLength: 5 });
      await flush();

      expect(redirected).toBe(true);
      expect(values).toEqual(['b']);
      expect(readOnlys).toEqual([true]);
      expect(requireds).toEqual([true]);
      expect(target.value).toBe('b');
      expect(target.disabled).toBe(false);
      expect(target.readOnly).toBe(true);
      expect(target.required).toBe(true);
      expect(target.minLength).toBe(10);
      expect(document.activeElement).toBe(target);
    } finally {
      offDisabled?.();
      offValue?.();
      offReadOnly?.();
      offRequired?.();
    }
  });

  it('fieldTextarea reentrant sync() inside FieldRoot does not regress binding policy or value', async () => {
    const field = document.createElement('base-field-root') as any;
    const control = document.createElement('base-field-textarea') as any;
    setElementProps(control, { value: 'a', disabled: false, readOnly: false, required: false });
    field.append(control);
    document.body.appendChild(field);
    await flush();

    const target = control.querySelector('textarea') as HTMLTextAreaElement;
    const values: string[] = [];
    const fieldReadOnlys: boolean[] = [];
    const fieldRequireds: boolean[] = [];
    let redirected = false;
    const offValue = control.getExposes().value.subscribe((e: any) => {
      if (e.type === 'next') values.push(e.next);
    });
    const offReadOnly = control.getExposes().fieldReadOnly.subscribe((e: any) => {
      if (e.type === 'next') fieldReadOnlys.push(e.next);
    });
    const offRequired = control.getExposes().fieldRequired.subscribe((e: any) => {
      if (e.type === 'next') fieldRequireds.push(e.next);
    });
    const offDisabled = control.getExposes().disabled.subscribe((e: any) => {
      if (e.type === 'next' && e.next === true && !redirected) {
        redirected = true;
        setElementProps(control, { value: 'b', disabled: false, readOnly: true, required: true });
        control.getExposes().focusSelf();
      }
    });
    try {
      setElementProps(control, { value: 'a', disabled: true, readOnly: false, required: false });
      await flush();

      expect(redirected).toBe(true);
      expect(values).toEqual(['b']);
      expect(fieldReadOnlys).toEqual([true]);
      expect(fieldRequireds).toEqual([true]);
      expect(target.value).toBe('b');
      expect(target.disabled).toBe(false);
      expect(target.readOnly).toBe(true);
      expect(target.required).toBe(true);
      expect(document.activeElement).toBe(target);
    } finally {
      offDisabled?.();
      offValue?.();
      offReadOnly?.();
      offRequired?.();
    }
  });
});
