import { Events, TaskType, GameConfig } from '/shared/constants.js';
import { WiringTask } from '/js/tasks/WiringTask.js';
import { SwipeTask } from '/js/tasks/SwipeTask.js';
import { DownloadTask } from '/js/tasks/DownloadTask.js';

const TASK_CLASSES = {
  [TaskType.WIRING]: WiringTask,
  [TaskType.SWIPE]: SwipeTask,
  [TaskType.DOWNLOAD]: DownloadTask,
};

/**
 * Tracks the local player's tasks, renders the task list + progress bar, and
 * opens the matching mini-game when the player interacts. On success it tells
 * the server, which validates proximity and updates global progress.
 */
export class TaskManager {
  constructor(net, { overlayRoot, listEl, progressEl, setInputEnabled }) {
    this.net = net;
    this.overlayRoot = overlayRoot;
    this.listEl = listEl;
    this.progressEl = progressEl;
    this.setInputEnabled = setInputEnabled;
    this.tasks = [];
    this.active = null;
    this.isImpostor = false;
  }

  setTasks(tasks, isImpostor) {
    this.tasks = (tasks || []).map((t) => ({ ...t, done: false }));
    this.isImpostor = isImpostor;
    this.renderList(0);
  }

  /** Sync done-flags from a server snapshot and refresh the list + bar. */
  syncDone(youTasks, progress) {
    if (youTasks) {
      const map = new Map(youTasks.map((t) => [t.id, t.done]));
      for (const t of this.tasks) if (map.has(t.id)) t.done = map.get(t.id);
    }
    this.renderList(progress);
  }

  renderList(progress) {
    if (this.progressEl) {
      const pct = Math.round((progress || 0) * 100);
      this.progressEl.querySelector('.tp-fill').style.width = pct + '%';
      this.progressEl.querySelector('.tp-label').textContent =
        this.isImpostor ? 'Fake Tasks' : `Total Tasks ${pct}%`;
    }
    if (!this.listEl) return;
    this.listEl.innerHTML = this.tasks
      .map((t) => `<li class="${t.done ? 'done' : ''}"><span class="dot"></span>${this.label(t)}</li>`)
      .join('');
  }

  label(t) {
    const names = { wiring: 'Fix Wiring', swipe: 'Swipe Card', download: 'Download Data' };
    const rooms = {
      electrical: 'Electrical', admin: 'Admin', navigation: 'Navigation',
      cafeteria: 'Cafeteria', weapons: 'Weapons', communications: 'Comms',
    };
    return `${names[t.type] || t.type} · ${rooms[t.room] || t.room}`;
  }

  /** The nearest not-done task within use range of the player, or null. */
  nearestTask(self) {
    let best = null, bestD = GameConfig.USE_RANGE;
    for (const t of this.tasks) {
      if (t.done) continue;
      const d = Math.hypot(self.x - t.x, self.y - t.y);
      if (d <= bestD) { bestD = d; best = t; }
    }
    return best;
  }

  openTask(taskData) {
    if (this.active) return;
    const Cls = TASK_CLASSES[taskData.type];
    if (!Cls) return;
    this.setInputEnabled(false);
    this.active = new Cls(this.overlayRoot, taskData, {
      onComplete: (id) => this.complete(id),
      onClose: () => { this.active = null; this.setInputEnabled(true); },
    });
    this.active.open();
  }

  complete(taskId) {
    this.net.send(Events.TASK_COMPLETE, { taskId });
    const t = this.tasks.find((x) => x.id === taskId);
    if (t) t.done = true;            // optimistic; server confirms via snapshot
    this.active = null;
    this.setInputEnabled(true);
    this.renderList();
  }

  get hasOpenTask() { return !!this.active; }
}
