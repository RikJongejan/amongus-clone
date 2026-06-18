/**
 * In-game heads-up display: contextual action buttons (Use / Report / Kill /
 * Sabotage / Vent), the kill-cooldown readout, and the sabotage alert banner
 * with its countdown. The GameEngine computes interaction state each frame and
 * calls `update()`; the HUD just reflects it.
 */
export class HUD {
  constructor(root, actions) {
    this.actions = actions; // { onUse, onReport, onKill, onSabotage, onVent }

    root.innerHTML = `
      <div class="task-panel">
        <div class="task-progress" id="task-progress">
          <div class="tp-bar"><div class="tp-fill"></div></div>
          <div class="tp-label">Total Tasks 0%</div>
        </div>
        <ul class="task-list" id="task-list"></ul>
      </div>

      <div class="sabo-banner" id="sabo-banner" hidden>
        <span class="sabo-text" id="sabo-text"></span>
        <span class="sabo-timer" id="sabo-timer"></span>
      </div>

      <div class="action-bar" id="action-bar">
        <button class="act-btn act-emergency" id="act-emergency" hidden>Meeting</button>
        <button class="act-btn act-report" id="act-report" hidden>Report</button>
        <button class="act-btn act-sabotage" id="act-sabotage" hidden>Sabotage</button>
        <button class="act-btn act-vent" id="act-vent" hidden>Vent</button>
        <button class="act-btn act-kill" id="act-kill" hidden><span>Kill</span><b class="cd"></b></button>
        <button class="act-btn act-use" id="act-use" hidden>Use</button>
      </div>`;

    this.taskPanel = root.querySelector('.task-panel');
    this.taskListEl = root.querySelector('#task-list');
    this.taskProgressEl = root.querySelector('#task-progress');
    this.banner = root.querySelector('#sabo-banner');
    this.bannerText = root.querySelector('#sabo-text');
    this.bannerTimer = root.querySelector('#sabo-timer');

    this.btn = {
      use: root.querySelector('#act-use'),
      report: root.querySelector('#act-report'),
      kill: root.querySelector('#act-kill'),
      sabotage: root.querySelector('#act-sabotage'),
      vent: root.querySelector('#act-vent'),
      emergency: root.querySelector('#act-emergency'),
    };
    this.killCd = this.btn.kill.querySelector('.cd');

    this.btn.use.addEventListener('click', () => actions.onUse?.());
    this.btn.report.addEventListener('click', () => actions.onReport?.());
    this.btn.kill.addEventListener('click', () => actions.onKill?.());
    this.btn.sabotage.addEventListener('click', () => actions.onSabotage?.());
    this.btn.vent.addEventListener('click', () => actions.onVent?.());
    this.btn.emergency.addEventListener('click', () => actions.onEmergency?.());
  }

  update(s) {
    // Ghosts get no action buttons.
    if (!s.alive) {
      for (const b of Object.values(this.btn)) b.hidden = true;
      this._updateBanner(s);
      return;
    }

    // Use / Report stay visible (greyed when not actionable), Among-Us style.
    this.toggle(this.btn.use, true, !s.canUse);
    this.toggle(this.btn.report, true, !s.canReport);
    // Emergency button appears only when standing on the cafeteria button.
    this.toggle(this.btn.emergency, s.canEmergency, false);

    // Impostor-only controls.
    if (s.isImpostor) {
      this.btn.kill.hidden = false;
      this.btn.kill.disabled = !s.canKill;
      this.killCd.textContent = s.killCooldown > 0 ? s.killCooldown : '';
      this.btn.sabotage.hidden = false;
      this.btn.sabotage.disabled = s.sabotageCooldown > 0;
      this.btn.vent.hidden = false;
      this.btn.vent.disabled = !s.canVent;
      this.btn.vent.textContent = s.inVent ? 'Exit Vent' : 'Vent';
    } else {
      this.btn.kill.hidden = true;
      this.btn.sabotage.hidden = true;
      this.btn.vent.hidden = true;
    }
    this._updateBanner(s);
  }

  _updateBanner(s) {
    // Comms sabotage scrambles the task list (Among Us style).
    this.taskPanel.classList.toggle('comms-out', !!s.commsOut);

    // Sabotage banner.
    if (s.sabotage) {
      this.banner.hidden = false;
      this.banner.classList.toggle('critical', !!s.sabotage.maxTimer);
      this.bannerText.textContent = s.sabotageLabel;
      this.bannerTimer.textContent = s.sabotage.maxTimer
        ? Math.ceil(s.sabotage.timer) + 's' : '';
    } else if (s.lightsOut) {
      this.banner.hidden = false;
      this.banner.classList.remove('critical');
      this.bannerText.textContent = '💡 Lights are out — fix them in Electrical';
      this.bannerTimer.textContent = '';
    } else {
      this.banner.hidden = true;
    }
  }

  toggle(btn, show, disabled) {
    btn.hidden = !show;
    btn.disabled = !!disabled;
  }
}
