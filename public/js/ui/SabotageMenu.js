import { Events, SabotageType } from '/shared/constants.js';
import { ROOMS } from '/shared/skeld.js';

/**
 * Impostor sabotage menu. Lists the critical systems plus a "Close Doors"
 * option that expands into a room picker. Selecting an option sends the
 * SABOTAGE event; the server enforces cooldowns and validity.
 */
export class SabotageMenu {
  constructor(net, container) {
    this.net = net;
    this.container = container;
    this.root = null;
  }

  get isOpen() { return !!this.root; }

  toggle() { this.isOpen ? this.close() : this.open(); }

  open() {
    if (this.root) return;
    this.root = document.createElement('div');
    this.root.className = 'sabo-menu-backdrop';
    this.root.innerHTML = `
      <div class="sabo-menu">
        <header><h2>Sabotage</h2><button class="task-close">✕</button></header>
        <div class="sabo-grid">
          <button data-type="${SabotageType.REACTOR}">⚛ Reactor<br><small>Meltdown</small></button>
          <button data-type="${SabotageType.OXYGEN}">🫧 O2<br><small>Depletes</small></button>
          <button data-type="${SabotageType.LIGHTS}">💡 Lights<br><small>Blind the crew</small></button>
          <button data-type="${SabotageType.COMMS}">📡 Comms<br><small>Disable tasks</small></button>
          <button data-type="${SabotageType.DOORS}" class="doors">🚪 Close Doors</button>
        </div>
        <div class="sabo-rooms" hidden>
          <p>Choose a room to seal:</p>
          <div class="room-grid">
            ${ROOMS.map((r) => `<button data-room="${r.id}">${r.name}</button>`).join('')}
          </div>
        </div>
      </div>`;
    this.container.appendChild(this.root);

    this.root.querySelector('.task-close').addEventListener('click', () => this.close());
    this.root.addEventListener('pointerdown', (e) => { if (e.target === this.root) this.close(); });

    this.root.querySelectorAll('.sabo-grid button').forEach((b) => {
      b.addEventListener('click', () => {
        const type = b.dataset.type;
        if (type === SabotageType.DOORS) {
          this.root.querySelector('.sabo-rooms').hidden = false;
        } else {
          this.net.send(Events.SABOTAGE, { type });
          this.close();
        }
      });
    });
    this.root.querySelectorAll('.room-grid button').forEach((b) => {
      b.addEventListener('click', () => {
        this.net.send(Events.SABOTAGE, { type: SabotageType.DOORS, roomId: b.dataset.room });
        this.close();
      });
    });
  }

  close() {
    this.root?.remove();
    this.root = null;
  }
}
