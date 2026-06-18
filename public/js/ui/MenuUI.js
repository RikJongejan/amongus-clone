import { PlayerColors } from '/shared/constants.js';

/**
 * Main-menu controller: name entry, color selection, and the
 * create / join actions. Reports the chosen profile back through callbacks.
 */
export class MenuUI {
  constructor({ onCreate, onJoin }) {
    this.onCreate = onCreate;
    this.onJoin = onJoin;
    this.selectedColor = PlayerColors[0].id;

    this.nameInput = document.getElementById('name-input');
    this.joinCodeInput = document.getElementById('join-code-input');
    this.colorPicker = document.getElementById('color-picker');
    this.errorEl = document.getElementById('menu-error');
    this.connStatus = document.getElementById('conn-status');

    this._buildSwatches();
    this._restoreProfile();
    this._wire();
  }

  _buildSwatches() {
    this.colorPicker.innerHTML = '';
    this.swatches = new Map();
    for (const color of PlayerColors) {
      const el = document.createElement('div');
      el.className = 'swatch';
      el.style.background = color.hex;
      el.title = color.name;
      el.dataset.colorId = color.id;
      el.addEventListener('click', () => {
        if (el.classList.contains('taken')) return;
        this.selectColor(color.id);
      });
      this.colorPicker.appendChild(el);
      this.swatches.set(color.id, el);
    }
    this.selectColor(this.selectedColor);
  }

  selectColor(colorId) {
    this.selectedColor = colorId;
    for (const [id, el] of this.swatches) {
      el.classList.toggle('selected', id === colorId);
    }
  }

  /** Visually disable colors already taken in a room (used pre-join, optional). */
  markTakenColors(takenIds = []) {
    const taken = new Set(takenIds);
    for (const [id, el] of this.swatches) {
      el.classList.toggle('taken', taken.has(id) && id !== this.selectedColor);
    }
  }

  _restoreProfile() {
    try {
      const saved = JSON.parse(localStorage.getItem('au_profile') || '{}');
      if (saved.name) this.nameInput.value = saved.name;
      if (saved.colorId && this.swatches.has(saved.colorId)) {
        this.selectColor(saved.colorId);
      }
    } catch { /* ignore corrupt storage */ }
  }

  getProfile() {
    const name = (this.nameInput.value || '').trim().slice(0, 12) || 'Player';
    const profile = { name, colorId: this.selectedColor };
    try { localStorage.setItem('au_profile', JSON.stringify(profile)); } catch {}
    return profile;
  }

  _wire() {
    document.getElementById('btn-create').addEventListener('click', () => {
      this.clearError();
      this.onCreate(this.getProfile());
    });

    document.getElementById('btn-join').addEventListener('click', () => this._doJoin());
    this.joinCodeInput.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') this._doJoin();
    });
    this.joinCodeInput.addEventListener('input', () => {
      this.joinCodeInput.value = this.joinCodeInput.value.toUpperCase();
    });
  }

  _doJoin() {
    this.clearError();
    const code = (this.joinCodeInput.value || '').trim().toUpperCase();
    if (code.length < 4) {
      this.showError('Enter a valid room code.');
      return;
    }
    this.onJoin({ ...this.getProfile(), code });
  }

  showError(msg) { this.errorEl.textContent = msg; }
  clearError() { this.errorEl.textContent = ''; }

  setConnection(online) {
    this.connStatus.textContent = online ? 'connected' : 'disconnected — retrying…';
    this.connStatus.classList.toggle('online', online);
    this.connStatus.classList.toggle('offline', !online);
  }
}
