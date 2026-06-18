import { Task } from '/js/tasks/Task.js';

const COLORS = [
  { id: 'red', hex: '#e23b3b' },
  { id: 'blue', hex: '#3b6ce2' },
  { id: 'yellow', hex: '#f3d019' },
  { id: 'pink', hex: '#e23bb0' },
];

const shuffle = (a) => a.slice().sort(() => Math.random() - 0.5);

/**
 * Fix Wiring: drag each wire on the left to the matching-colored terminal on the
 * right. Lines are drawn in an SVG overlay; a connection locks only when the
 * colors match. Completing all connections finishes the task.
 */
export class WiringTask extends Task {
  get title() { return 'Fix Wiring'; }

  render(body) {
    this.connected = 0;
    const left = COLORS;                 // fixed order on the left
    const right = shuffle(COLORS);       // shuffled on the right

    body.innerHTML = `
      <p class="task-hint">Drag each wire to the terminal of the same color.</p>
      <div class="wiring">
        <svg class="wiring-svg"></svg>
        <div class="wire-col left">${left.map((c, i) => this.node(c, i, 'L')).join('')}</div>
        <div class="wire-col right">${right.map((c, i) => this.node(c, i, 'R')).join('')}</div>
      </div>`;

    this.svg = body.querySelector('.wiring-svg');
    this.leftNodes = [...body.querySelectorAll('.wire-node.L')];
    this.rightNodes = [...body.querySelectorAll('.wire-node.R')];
    this.dragLine = null;
    this.fromNode = null;

    this.leftNodes.forEach((n) => n.addEventListener('pointerdown', (e) => this.startDrag(e, n)));
    this._move = (e) => this.onMove(e);
    this._up = (e) => this.endDrag(e);
    window.addEventListener('pointermove', this._move);
    window.addEventListener('pointerup', this._up);
  }

  node(c, i, side) {
    return `<div class="wire-node ${side}" data-color="${c.id}" data-i="${i}" style="--c:${c.hex}"></div>`;
  }

  center(el) {
    const r = el.getBoundingClientRect();
    const s = this.svg.getBoundingClientRect();
    return { x: r.left + r.width / 2 - s.left, y: r.top + r.height / 2 - s.top };
  }

  startDrag(e, node) {
    if (node.classList.contains('done')) return;
    this.fromNode = node;
    const p = this.center(node);
    this.dragLine = document.createElementNS('http://www.w3.org/2000/svg', 'line');
    this.dragLine.setAttribute('stroke', node.style.getPropertyValue('--c'));
    this.dragLine.setAttribute('stroke-width', '7');
    this.dragLine.setAttribute('stroke-linecap', 'round');
    this.dragLine.setAttribute('x1', p.x); this.dragLine.setAttribute('y1', p.y);
    this.dragLine.setAttribute('x2', p.x); this.dragLine.setAttribute('y2', p.y);
    this.svg.appendChild(this.dragLine);
    e.preventDefault();
  }

  onMove(e) {
    if (!this.dragLine) return;
    const s = this.svg.getBoundingClientRect();
    this.dragLine.setAttribute('x2', e.clientX - s.left);
    this.dragLine.setAttribute('y2', e.clientY - s.top);
  }

  endDrag(e) {
    if (!this.dragLine) return;
    const target = document.elementFromPoint(e.clientX, e.clientY);
    if (target && target.classList.contains('wire-node') && target.classList.contains('R') &&
        !target.classList.contains('done') &&
        target.dataset.color === this.fromNode.dataset.color) {
      // Lock the matching connection.
      const p2 = this.center(target);
      this.dragLine.setAttribute('x2', p2.x);
      this.dragLine.setAttribute('y2', p2.y);
      this.fromNode.classList.add('done');
      target.classList.add('done');
      this.connected++;
      if (this.connected === COLORS.length) setTimeout(() => this.succeed(), 350);
    } else {
      this.dragLine.remove();
    }
    this.dragLine = null;
    this.fromNode = null;
  }

  close(completed = false) {
    window.removeEventListener('pointermove', this._move);
    window.removeEventListener('pointerup', this._up);
    super.close(completed);
  }
}
