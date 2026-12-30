// The scratchpad in the side panel (owner, Nov 14 2026): the new tab page's Notes, at hand on
// any page. One text in extension storage (newtab.notes), so both places show the same.
const box = document.getElementById('notes');
let saving = null;
let dirty = false;

async function load() {
  const { newtab = {} } = await chrome.storage.local.get({ newtab: {} });
  if (!dirty && document.activeElement !== box) box.value = newtab.notes || '';
}

function save() {
  clearTimeout(saving);
  if (!dirty) return;
  dirty = false;
  const notes = box.value;
  chrome.runtime.sendMessage({ type: 'scratch-save', notes }).then((r) => {
    if (!r?.ok) throw new Error('save failed');
    if (box.value === notes) document.getElementById('said').textContent = 'Saved.';
  }).catch(() => {
    if (notes !== box.value) return;
    dirty = true;
    document.getElementById('said').textContent = 'Could not save. Keep this open and try again.';
  });
}

box.addEventListener('input', () => {
  dirty = true;
  document.getElementById('said').textContent = 'Saving…';
  clearTimeout(saving);
  saving = setTimeout(save, 400);
});
box.addEventListener('blur', save);
document.addEventListener('visibilitychange', () => { if (document.hidden) save(); });
window.addEventListener('pagehide', save);
// Typed on the new tab page meanwhile: shown here too (not while typing here).
chrome.storage.onChanged.addListener((c, area) => {
  if (area === 'local' && c.newtab) load();
});
load();
