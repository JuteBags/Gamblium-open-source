// The ⋯ menu of a row (overhaul, quiet rows): the rare and the ending actions of one thing, so
// they stop sitting on every row. One look on every page: a button that opens a short menu under
// it; arrows move, Enter runs, Escape or a click outside closes and gives the focus back.
//
// items: [{ label, run, danger?, checked?, hint? } | { heading } | null (a rule)]

import { el } from './page.js';

let open = null; // { menu, button, key }

function close(focusBack = true) {
  if (!open) return;
  const { menu, button } = open;
  open = null;
  menu.remove();
  button.setAttribute('aria-expanded', 'false');
  if (focusBack && button.isConnected) button.focus();
}

addEventListener('pointerdown', (e) => { if (open && !open.menu.contains(e.target) && e.target !== open.button) close(false); }, true);
addEventListener('blur', () => close(false));
addEventListener('scroll', () => close(false), true);

/**
 * A ⋯ button for the row called `name`; `items()` is read when it opens, so it is never stale.
 * `key` names the row across redraws: a list that refreshes under an open menu makes the row's
 * button anew, and the menu then belongs to the new one (its focus goes back there, and a click
 * on it closes the menu instead of opening it again).
 */
export function rowMenu(name, items, key = name) {
  const b = el('button', { type: 'button', className: 'quiet rowmenu', textContent: '⋯', title: 'More' });
  b.setAttribute('aria-label', `More for ${name}`);
  b.setAttribute('aria-haspopup', 'menu');
  b.setAttribute('aria-expanded', String(open?.key === key));
  if (open?.key === key) open.button = b;
  b.addEventListener('click', () => {
    if (open?.button === b) return close();
    close(false);
    show(b, items(), key);
  });
  b.addEventListener('keydown', (e) => {
    if (e.key === 'ArrowDown' && !open) { e.preventDefault(); show(b, items(), key); }
  });
  return b;
}

function show(button, items, key) {
  const menu = el('div', { className: 'rowmenu-list', role: 'menu' });
  for (const it of items) {
    if (!it) { menu.append(el('div', { className: 'rule', role: 'separator' })); continue; }
    if (it.heading) { menu.append(el('div', { className: 'head', textContent: it.heading })); continue; }
    const row = el('button', { type: 'button', role: it.checked === undefined ? 'menuitem' : 'menuitemradio', className: it.danger ? 'danger' : '' }, [
      el('span', { textContent: it.label }),
      it.hint ? el('span', { className: 'hint', textContent: it.hint }) : '',
    ]);
    if (it.checked !== undefined) row.setAttribute('aria-checked', String(!!it.checked));
    row.addEventListener('click', () => { close(); it.run(); });
    menu.append(row);
  }
  menu.addEventListener('keydown', (e) => {
    const rows = [...menu.querySelectorAll('[role^="menuitem"]')];
    const at = rows.indexOf(document.activeElement);
    if (e.key === 'Escape') { e.preventDefault(); close(); }
    else if (e.key === 'ArrowDown') { e.preventDefault(); rows[(at + 1) % rows.length].focus(); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); rows[(at - 1 + rows.length) % rows.length].focus(); }
    else if (e.key === 'Home') { e.preventDefault(); rows[0].focus(); }
    else if (e.key === 'End') { e.preventDefault(); rows.at(-1).focus(); }
    else if (e.key === 'Tab') close(false);
  });
  document.body.append(menu);
  // Under the button, its right edge on the button's; above it when there is no room below.
  const r = button.getBoundingClientRect();
  const h = menu.offsetHeight;
  const below = r.bottom + 4 + h <= innerHeight;
  menu.style.top = `${below ? r.bottom + 4 : Math.max(8, r.top - 4 - h)}px`;
  menu.style.left = `${Math.max(8, r.right - menu.offsetWidth)}px`;
  menu.style.transformOrigin = below ? 'top right' : 'bottom right';
  button.setAttribute('aria-expanded', 'true');
  open = { menu, button, key };
  menu.querySelector('[role^="menuitem"]')?.focus();
}
