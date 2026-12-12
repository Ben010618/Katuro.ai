/**
 * focusTrap.js — Tab and Shift+Tab stay inside a dialog (the tour card, the team screen), so
 * the KaTuroDesk controls behind it never take the keyboard.
 */
const FOCUSABLE = 'button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), a[href], [tabindex]:not([tabindex="-1"])';

/** On a Tab key: moves focus to the next (or previous) control inside `container`. → true when handled. */
export function trapTab(e, container) {
  if (e.key !== 'Tab' || !container) return false;
  // Controls behind an open panel (inside [inert]) never take the keyboard.
  const items = [...container.querySelectorAll(FOCUSABLE)].filter((el) => !el.closest?.('[inert]'));
  if (!items.length) return false;
  const at = items.indexOf(document.activeElement);
  e.preventDefault();
  items[(at + (e.shiftKey ? -1 : 1) + items.length) % items.length].focus();
  return true;
}
