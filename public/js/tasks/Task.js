/**
 * Base class for the task mini-games. Builds a centered modal inside the given
 * container and exposes a content area for subclasses to render into. Calling
 * `succeed()` fires the completion callback and closes the modal.
 */
export class Task {
  constructor(container, taskData, { onComplete, onClose }) {
    this.container = container;
    this.taskData = taskData;
    this.onComplete = onComplete;
    this.onClose = onClose;
    this.root = null;
  }

  open() {
    this.root = document.createElement('div');
    this.root.className = 'task-modal-backdrop';
    this.root.innerHTML = `
      <div class="task-modal">
        <header class="task-modal-head">
          <h2>${this.title}</h2>
          <button class="task-close" title="Close">✕</button>
        </header>
        <div class="task-body"></div>
      </div>`;
    this.container.appendChild(this.root);
    this.body = this.root.querySelector('.task-body');
    this.root.querySelector('.task-close').addEventListener('click', () => this.close());
    this.root.addEventListener('pointerdown', (e) => { if (e.target === this.root) this.close(); });
    this.render(this.body);
  }

  /** Override in subclasses. */
  get title() { return 'Task'; }
  render(_body) {}

  succeed() {
    this.onComplete?.(this.taskData.id);
    this.close(true);
  }

  close(completed = false) {
    if (!this.root) return;
    this.root.remove();
    this.root = null;
    if (!completed) this.onClose?.();
  }
}
