import { Task } from '/js/tasks/Task.js';

/**
 * Swipe Card: drag the ID card left-to-right through the reader at a moderate,
 * steady speed. Too fast or too slow gets rejected (like the real game). A
 * clean swipe accepts and completes the task.
 */
export class SwipeTask extends Task {
  get title() { return 'Swipe Card'; }

  render(body) {
    body.innerHTML = `
      <p class="task-hint">Swipe the card through the reader — not too fast, not too slow.</p>
      <div class="swipe-reader">
        <div class="swipe-slot"></div>
        <div class="swipe-card" id="swipe-card">
          <div class="swipe-chip"></div>
          <span>ID</span>
        </div>
        <div class="swipe-status" id="swipe-status">Ready</div>
      </div>`;

    this.card = body.querySelector('#swipe-card');
    this.status = body.querySelector('#swipe-status');
    this.track = body.querySelector('.swipe-reader');
    this.dragging = false;
    this.startX = 0;
    this.startT = 0;
    this.cardX = 0;

    this.card.addEventListener('pointerdown', (e) => this.begin(e));
    this._move = (e) => this.move(e);
    this._up = (e) => this.end(e);
    window.addEventListener('pointermove', this._move);
    window.addEventListener('pointerup', this._up);
  }

  begin(e) {
    this.dragging = true;
    this.startX = e.clientX;
    this.startT = performance.now();
    this.maxX = this.track.clientWidth - this.card.clientWidth - 8;
    this.card.setPointerCapture?.(e.pointerId);
    this.status.textContent = 'Swiping…';
    this.status.className = 'swipe-status';
  }

  move(e) {
    if (!this.dragging) return;
    this.cardX = Math.max(0, Math.min(this.maxX, e.clientX - this.startX));
    this.card.style.transform = `translateX(${this.cardX}px)`;
  }

  end() {
    if (!this.dragging) return;
    this.dragging = false;
    const dt = (performance.now() - this.startT) / 1000;
    const speed = this.cardX / Math.max(0.01, dt); // px/s

    const reachedEnd = this.cardX >= this.maxX * 0.92;
    const goodSpeed = speed > 260 && speed < 1600;

    if (reachedEnd && goodSpeed) {
      this.status.textContent = 'Accepted ✓';
      this.status.className = 'swipe-status ok';
      setTimeout(() => this.succeed(), 500);
    } else {
      this.status.textContent = !reachedEnd ? 'Bad read — swipe all the way' : (speed <= 260 ? 'Too slow' : 'Too fast');
      this.status.className = 'swipe-status bad';
      this.card.style.transform = 'translateX(0)';
      this.cardX = 0;
    }
  }

  close(completed = false) {
    window.removeEventListener('pointermove', this._move);
    window.removeEventListener('pointerup', this._up);
    super.close(completed);
  }
}
