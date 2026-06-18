import { Task } from '/js/tasks/Task.js';

/**
 * Download Data: press start, watch the progress bar fill with a waiting
 * animation, then it completes. Mirrors the real game's download/upload task.
 */
export class DownloadTask extends Task {
  get title() { return 'Download Data'; }

  render(body) {
    body.innerHTML = `
      <p class="task-hint">Transfer the data to your handheld device.</p>
      <div class="download">
        <div class="dl-spinner" hidden></div>
        <div class="dl-bar"><div class="dl-fill" id="dl-fill"></div></div>
        <div class="dl-pct" id="dl-pct">0%</div>
        <button class="btn btn-primary" id="dl-start">Download</button>
      </div>`;

    this.fill = body.querySelector('#dl-fill');
    this.pct = body.querySelector('#dl-pct');
    this.spinner = body.querySelector('.dl-spinner');
    this.startBtn = body.querySelector('#dl-start');
    this.startBtn.addEventListener('click', () => this.run());
  }

  run() {
    this.startBtn.disabled = true;
    this.spinner.hidden = false;
    const duration = 3000;
    const t0 = performance.now();
    const tick = (t) => {
      const p = Math.min(1, (t - t0) / duration);
      const pct = Math.floor(p * 100);
      this.fill.style.width = pct + '%';
      this.pct.textContent = pct + '%';
      if (p < 1) { this._raf = requestAnimationFrame(tick); }
      else { this.pct.textContent = 'Complete ✓'; setTimeout(() => this.succeed(), 450); }
    };
    this._raf = requestAnimationFrame(tick);
  }

  close(completed = false) {
    if (this._raf) cancelAnimationFrame(this._raf);
    super.close(completed);
  }
}
