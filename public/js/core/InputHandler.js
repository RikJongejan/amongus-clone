import { Events } from '/shared/constants.js';

/**
 * Captures movement keys (WASD + arrows) and pushes the input state to the
 * server only when it changes, while also exposing the live state for local
 * prediction. Action keys (interact / kill / report / map) are surfaced via
 * callbacks so the GameEngine can react without InputHandler knowing the rules.
 */
export class InputHandler {
  constructor(net, actions = {}) {
    this.net = net;
    this.actions = actions;          // { onUse, onKill, onReport, onMap, onSabotage, onVent }
    this.state = { up: false, down: false, left: false, right: false };
    this._last = { ...this.state };
    this.enabled = true;

    this._onKeyDown = this._onKeyDown.bind(this);
    this._onKeyUp = this._onKeyUp.bind(this);
    window.addEventListener('keydown', this._onKeyDown);
    window.addEventListener('keyup', this._onKeyUp);
  }

  setEnabled(on) {
    this.enabled = on;
    if (!on) {
      this.state = { up: false, down: false, left: false, right: false };
      this._sync(true);
    }
  }

  _onKeyDown(e) {
    // Ignore movement while typing in an input/textarea.
    if (e.target && /^(INPUT|TEXTAREA)$/.test(e.target.tagName)) return;
    if (!this.enabled) return;

    if (this._applyMovement(e.code, true)) { this._sync(); e.preventDefault(); return; }

    switch (e.code) {
      case 'KeyE': case 'Space': this.actions.onUse?.(); break;
      case 'KeyQ': this.actions.onKill?.(); break;
      case 'KeyR': this.actions.onReport?.(); break;
      case 'KeyF': this.actions.onVent?.(); break;
      case 'Tab': this.actions.onMap?.(); e.preventDefault(); break;
      default: break;
    }
  }

  _onKeyUp(e) {
    if (this._applyMovement(e.code, false)) this._sync();
  }

  _applyMovement(code, pressed) {
    switch (code) {
      case 'KeyW': case 'ArrowUp':    this.state.up = pressed; return true;
      case 'KeyS': case 'ArrowDown':  this.state.down = pressed; return true;
      case 'KeyA': case 'ArrowLeft':  this.state.left = pressed; return true;
      case 'KeyD': case 'ArrowRight': this.state.right = pressed; return true;
      default: return false;
    }
  }

  /** Send the movement state to the server only when it actually changed. */
  _sync(force = false) {
    const s = this.state;
    const l = this._last;
    if (!force && s.up === l.up && s.down === l.down && s.left === l.left && s.right === l.right) return;
    this._last = { ...s };
    this.net.send(Events.PLAYER_INPUT, s);
  }

  /** Normalized movement vector for client-side prediction. */
  getVector() {
    let dx = (this.state.right ? 1 : 0) - (this.state.left ? 1 : 0);
    let dy = (this.state.down ? 1 : 0) - (this.state.up ? 1 : 0);
    if (dx !== 0 || dy !== 0) {
      const len = Math.hypot(dx, dy);
      dx /= len; dy /= len;
    }
    return { dx, dy };
  }

  destroy() {
    window.removeEventListener('keydown', this._onKeyDown);
    window.removeEventListener('keyup', this._onKeyUp);
  }
}
