/** Writes text, on pages without the Clipboard API through a field that takes no focus for long. */
export async function writeClipboard(doc: Document, text: string): Promise<void> {
  try {
    const clipboard = doc.defaultView?.navigator.clipboard;
    if (!clipboard) throw new Error('Clipboard API unavailable');
    await clipboard.writeText(text);
    return;
  } catch (error) {
    // Pages without HTTPS have no Clipboard API.
    const legacy = doc as unknown as { execCommand?(command: string): boolean };
    if (typeof legacy.execCommand !== 'function') throw error;
    const focused = doc.activeElement as HTMLElement | null;
    const selection = doc.getSelection();
    const ranges = selection
      ? Array.from({ length: selection.rangeCount }, (_, i) => selection.getRangeAt(i).cloneRange())
      : [];
    const input = focused as HTMLInputElement | HTMLTextAreaElement | null;
    const inputSelection =
      input && typeof input.selectionStart === 'number'
        ? ([
            input.selectionStart,
            input.selectionEnd,
            input.selectionDirection ?? undefined,
          ] as const)
        : null;
    const field = doc.createElement('textarea');
    field.value = text;
    field.tabIndex = -1;
    field.setAttribute('aria-hidden', 'true');
    Object.assign(field.style, { position: 'fixed', left: '-9999px', top: '0', opacity: '0' });
    doc.body.append(field);
    try {
      field.focus({ preventScroll: true });
      field.select();
      if (!legacy.execCommand('copy')) throw error;
    } finally {
      const stillOwnsFocus = doc.activeElement === field;
      field.remove();
      if (stillOwnsFocus && focused?.isConnected) focused.focus({ preventScroll: true });
      if (stillOwnsFocus) {
        selection?.removeAllRanges();
        for (const range of ranges) selection?.addRange(range);
        if (inputSelection && input?.isConnected) input.setSelectionRange(...inputSelection);
      }
    }
  }
}
