// These two run inside the web page, so they must be self-contained.
function pesuInsert(text) {
  let el = document.activeElement;
  while (el && el.shadowRoot && el.shadowRoot.activeElement) el = el.shadowRoot.activeElement;
  const editable = e => e && (e.isContentEditable || e.tagName === 'TEXTAREA' ||
    (e.tagName === 'INPUT' && ['text', 'search', 'email', 'url', 'tel', ''].includes(e.getAttribute('type') || '')));
  if (!editable(el)) {
    // WhatsApp Web / Telegram Web message boxes, if nothing is focused
    el = document.querySelector('footer [contenteditable="true"], .input-message-input[contenteditable="true"], #editable-message-text');
    if (!el) return { ok: false };
    el.focus();
    getSelection().selectAllChildren(el);
    getSelection().collapseToEnd();
  }
  if (el.readOnly || el.disabled) return { ok: false };
  const before = el.isContentEditable ? el.innerText : el.value;
  if (!document.execCommand('insertText', false, text)) return { ok: false };
  const after = el.isContentEditable ? el.innerText : el.value;
  window.__pesu = { el, text, after };
  return { ok: before !== after };
}
function pesuUndo() {
  const last = window.__pesu;
  if (!last || !last.el.isConnected) return { ok: false };
  const { el, text, after } = last;
  const now = el.isContentEditable ? el.innerText : el.value;
  if (now !== after) return { ok: false }; // user edited since; don't delete their words
  el.focus();
  if (el.isContentEditable) {
    const sel = getSelection();
    const count = [...new Intl.Segmenter().segment(text)].length;
    for (let i = 0; i < count && sel.toString().length < text.length; i++) sel.modify('extend', 'backward', 'character');
    if (sel.toString().replace(/\n+/g, '\n') !== text.replace(/\n+/g, '\n')) { sel.collapseToEnd(); return { ok: false }; }
  } else {
    el.setSelectionRange(el.selectionStart - text.length, el.selectionStart);
    if (el.value.slice(el.selectionStart, el.selectionEnd) !== text) return { ok: false };
  }
  document.execCommand('delete');
  window.__pesu = null;
  return { ok: true };
}
