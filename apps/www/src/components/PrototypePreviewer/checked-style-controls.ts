import type { DemoSetupContext } from './demo-types';
import {
  admitCheckedStyleManifest,
  getCompiledPreviewWcStyleSlot,
  type CheckedStyleSlotRegistration,
} from './checked-style-manifest';
import type { createCheckedStyleSlotPreview } from './checked-style-slot';

/** A demo explicitly opts in by providing its own reserved controls box and root ref.
 * The existing renderer owns both instance and prop-patch lifetimes. */
export function mountCheckedStyleSlotControls(
  context: DemoSetupContext,
  options: { prototypeId: string; rootRef: string; controlsRef: string }
): (() => void) | undefined {
  const { host, refs, api } = context;
  const { prototypeId, rootRef, controlsRef } = options;
  const element = refs[rootRef];
  const mount = refs[controlsRef];
  const instance = api.getPublicInstance?.(rootRef);
  if (!element || !mount || !instance || mount === element || mount.childNodes.length)
    return undefined;
  const registered = getCompiledPreviewWcStyleSlot(prototypeId, element);
  if (!registered) return undefined;
  const registration: CheckedStyleSlotRegistration = registered;

  let disposed = false;
  let intent = 0;
  let session: ReturnType<typeof createCheckedStyleSlotPreview> | undefined;
  let loading: Promise<typeof session> | undefined;
  let componentIndex = -1;
  const current = () =>
    !disposed &&
    element.isConnected &&
    mount.isConnected &&
    host.isConnected &&
    refs[rootRef] === element &&
    refs[controlsRef] === mount &&
    api.getPublicInstance?.(rootRef) === instance &&
    getCompiledPreviewWcStyleSlot(prototypeId, element) === registration;

  if (!current()) return undefined;
  const zh = host.ownerDocument.documentElement.lang.toLowerCase().startsWith('zh');
  const doc = host.ownerDocument;
  const fieldset = doc.createElement('fieldset');
  fieldset.setAttribute('data-checked-style-slot', '');
  const legend = doc.createElement('legend');
  legend.textContent = zh ? '已检查的样式编辑（WC 编译器）' : 'Checked style edit (WC compiler)';
  const label = doc.createElement('label');
  label.textContent = zh ? '样式：' : 'Style: ';
  const select = doc.createElement('select');
  label.append(select);
  for (const value of registration.choices) {
    const option = doc.createElement('option');
    option.value = value;
    option.textContent = value;
    select.append(option);
  }
  select.value = registration.original;
  const applyButton = doc.createElement('button');
  applyButton.type = 'button';
  applyButton.textContent = zh ? '编译并应用' : 'Compile & apply';
  const resetButton = doc.createElement('button');
  resetButton.type = 'button';
  resetButton.textContent = zh ? '重置' : 'Reset';
  const status = doc.createElement('p');
  status.setAttribute('role', 'status');
  status.textContent = zh
    ? '选择允许的样式，检查后应用。'
    : 'Choose an allowed style and check it before applying.';
  const detail = doc.createElement('details');
  detail.hidden = true;
  const summary = doc.createElement('summary');
  summary.textContent = zh ? '已检查的编译输出（只读）' : 'Checked compiler output (read only)';
  const code = doc.createElement('pre');
  const diagnostics = doc.createElement('pre');
  detail.append(summary, code, diagnostics);
  fieldset.append(legend, label, applyButton, resetButton, status, detail);
  mount.append(fieldset);

  function getSession() {
    if (!loading) {
      loading = (async () => {
        // Neither this checked source batch nor the editor/compiler enters the
        // ordinary preview path, and no generated browser output is executed.
        const [manifest, { createCheckedStyleSlotPreview }] = await Promise.all([
          registration.load(),
          import('./checked-style-slot'),
        ]);
        if (!current()) return undefined;
        const admitted = await admitCheckedStyleManifest(prototypeId, registration, manifest);
        if (!current()) return undefined;
        componentIndex = admitted.inputs.findIndex(
          ({ component }) => component.id === admitted.field.componentId
        );
        if (componentIndex < 0) throw new Error('The registered style component is missing.');
        session = createCheckedStyleSlotPreview(admitted.inputs, admitted.field, (props) => {
          if (!current()) return;
          // Native setProps takes a whole snapshot; the actual DemoRuntimeApi
          // merges this one-field patch into the already-authored props first.
          api.setProps(rootRef, props);
        });
        return session;
      })().catch((error) => {
        loading = undefined;
        throw error;
      });
    }
    return loading;
  }

  async function apply(value: string) {
    if (!current()) return;
    const request = ++intent;
    const owns = () => current() && request === intent;
    status.textContent = zh ? '正在检查…' : 'Checking…';
    try {
      const active = await getSession();
      if (!active || !owns()) return;
      const result = await active.apply(value);
      if (!owns()) return;
      if (result.kind === 'superseded') return;
      if (result.kind === 'rejected') throw result.error;
      const lease = active.preparePreview(result.publication);
      if (!lease || !owns() || !active.publish(lease) || !owns()) return;
      code.textContent = result.publication.output.parts[componentIndex]!.code;
      diagnostics.textContent = JSON.stringify(
        result.publication.output.parts.flatMap((part) => part.warnings),
        null,
        2
      );
      detail.hidden = false;
      status.textContent = result.reused
        ? zh
          ? `复用已检查结果并应用：${value}`
          : `Reused checked result & applied: ${value}`
        : zh
          ? `已编译并应用：${value}`
          : `Compiled & applied: ${value}`;
    } catch (error) {
      if (!owns()) return;
      // Keep the last-good mounted result and its code readout when an edit fails.
      status.textContent =
        (zh ? '未应用：' : 'Not applied: ') +
        (error instanceof Error ? error.message : String(error));
    }
  }
  const onApply = () => void apply(select.value);
  const onReset = () => {
    select.value = registration.original;
    void apply(registration.original);
  };
  applyButton.addEventListener('click', onApply);
  resetButton.addEventListener('click', onReset);
  return () => {
    disposed = true;
    ++intent;
    applyButton.removeEventListener('click', onApply);
    resetButton.removeEventListener('click', onReset);
    session?.dispose();
    session = undefined;
    fieldset.remove();
  };
}
