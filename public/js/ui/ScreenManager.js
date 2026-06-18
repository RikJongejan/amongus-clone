/**
 * Shows exactly one top-level <section class="screen"> at a time by toggling
 * the `active` class. Screens are referenced by their element id.
 */
export class ScreenManager {
  constructor() {
    this.screens = new Map();
    document.querySelectorAll('.screen').forEach((el) => {
      this.screens.set(el.id, el);
    });
    this.current = null;
  }

  show(id) {
    if (!this.screens.has(id)) {
      console.warn(`ScreenManager: unknown screen "${id}"`);
      return;
    }
    for (const [sid, el] of this.screens) {
      el.classList.toggle('active', sid === id);
    }
    this.current = id;
  }
}
