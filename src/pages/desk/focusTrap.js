/**
 * focusTrap.js — Tab and Shift+Tab stay inside a dialog (the tour card, the team screen), so
 * the KaTuroDesk controls behind it never take the keyboard.
 */
const FOCUSABLE = 'button:not([disabled]), input:not([disabled]), a[href], [tabindex]:not([tabindex="-1"])';

/** On a Tab key: moves focus to the next (or previous) control inside `container`. → true when handled. */
export function trapTab(e, container) {
  if (e.key !== 'Tab' || !container) return false;
  const items = [...container.querySelectorAll(FOCUSABLE)];
  if (!items.length) return false;
  const at = items.indexOf(document.activeElement);
  e.preventDefault();
  items[(at + (e.shiftKey ? -1 : 1) + items.length) % items.length].focus();
  return true;
}
