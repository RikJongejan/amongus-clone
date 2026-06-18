import { Events, getColorById } from '/shared/constants.js';

/**
 * Full-screen meeting / voting overlay. Opens on MEETING_STARTED, shows the
 * roster as vote cards plus a live chat, lets the local (living) player cast a
 * single vote once the voting phase opens, and plays the ejection result.
 */
export class MeetingUI {
  constructor(net, root) {
    this.net = net;
    this.root = root;
    this.open = false;
    this.players = [];
    this.phase = 'discussion';
    this.voted = false;
    this.selfId = null;
    this.selfAlive = true;
  }

  show(payload, selfId, selfAlive) {
    this.open = true;
    this.players = payload.players;
    this.phase = 'discussion';
    this.voted = false;
    this.selfId = selfId;
    this.selfAlive = selfAlive;

    const title = payload.reason === 'emergency'
      ? `${payload.callerName} called an Emergency Meeting`
      : `${payload.callerName} reported a body`;

    this.root.innerHTML = `
      <div class="meeting">
        <header class="meeting-head">
          <h1>${title}</h1>
          <div class="meeting-phase"><span id="meeting-phase-label">Discussion</span> · <span id="meeting-timer">--</span>s</div>
        </header>
        <div class="meeting-main">
          <div class="vote-grid" id="vote-grid">
            ${this.players.map((p) => this.card(p)).join('')}
            <button class="vote-card skip" id="vote-skip" disabled>Skip Vote</button>
          </div>
          <div class="meeting-chat">
            <ul class="chat-log" id="meeting-chat-log"></ul>
            <form class="chat-form" id="meeting-chat-form">
              <input id="meeting-chat-input" type="text" maxlength="200" placeholder="${selfAlive ? 'Discuss…' : 'Ghost chat…'}" autocomplete="off" />
              <button class="btn btn-secondary" type="submit">Send</button>
            </form>
          </div>
        </div>
        <div class="meeting-result" id="meeting-result" hidden></div>
      </div>`;
    this.root.hidden = false;

    this.grid = this.root.querySelector('#vote-grid');
    this.grid.querySelectorAll('[data-vote]').forEach((b) =>
      b.addEventListener('click', () => this.vote(b.dataset.vote)));
    this.root.querySelector('#vote-skip').addEventListener('click', () => this.vote('skip'));

    this.chatLog = this.root.querySelector('#meeting-chat-log');
    this.root.querySelector('#meeting-chat-form').addEventListener('submit', (e) => {
      e.preventDefault();
      const input = this.root.querySelector('#meeting-chat-input');
      const text = input.value.trim();
      if (text) { this.net.sendChat(text); input.value = ''; }
    });
  }

  card(p) {
    const color = getColorById(p.colorId);
    const dead = !p.alive;
    const votable = p.alive; // can't vote dead players
    return `
      <div class="vote-card ${dead ? 'dead' : ''}" data-id="${p.id}">
        <div class="vc-avatar" style="background:${color.hex};border-color:${color.shadow}"></div>
        <span class="vc-name">${p.name}${dead ? ' 💀' : ''}</span>
        <div class="vc-votes" data-votes-for="${p.id}"></div>
        ${votable ? `<button class="vc-vote" data-vote="${p.id}" disabled>Vote</button>` : ''}
      </div>`;
  }

  update(payload) {
    if (!this.open) return;
    this.phase = payload.phase;
    const phaseLabel = this.root.querySelector('#meeting-phase-label');
    const timer = this.root.querySelector('#meeting-timer');
    if (phaseLabel) phaseLabel.textContent = payload.phase === 'voting' ? 'Voting' : 'Discussion';
    if (timer) timer.textContent = payload.timer;

    // Enable voting controls once voting opens (only for living, not-yet-voted).
    const canVote = payload.phase === 'voting' && this.selfAlive && !this.voted;
    this.root.querySelectorAll('.vc-vote').forEach((b) => { b.disabled = !canVote; });
    const skip = this.root.querySelector('#vote-skip');
    if (skip) skip.disabled = !canVote;

    // Show a ballot mark for each player who has voted (target hidden until end).
    const votedSet = new Set(payload.voted || []);
    this.root.querySelectorAll('.vote-card[data-id]').forEach((card) => {
      const id = card.dataset.id;
      const marks = card.querySelector('.vc-votes');
      if (marks) marks.textContent = votedSet.has(id) ? '🗳️' : '';
    });
  }

  vote(targetId) {
    if (this.voted || !this.selfAlive) return;
    this.voted = true;
    this.net.send(Events.VOTE, { targetId });
    this.root.querySelectorAll('.vc-vote, #vote-skip').forEach((b) => { b.disabled = true; });
    const chosen = this.root.querySelector(`[data-vote="${targetId}"]`) || this.root.querySelector('#vote-skip');
    chosen?.classList.add('my-vote');
  }

  end(payload) {
    if (!this.open) return;
    // Reveal vote tallies on each card.
    const counts = payload.counts || {};
    for (const [target, n] of Object.entries(counts)) {
      if (target === 'skip') continue;
      const marks = this.root.querySelector(`[data-votes-for="${target}"]`);
      if (marks) marks.textContent = '🗳️'.repeat(n);
    }

    const result = this.root.querySelector('#meeting-result');
    let text;
    if (payload.ejected) {
      const wasImp = payload.ejected.role === 'impostor';
      text = `${payload.ejected.name} was ejected.<br><small>${wasImp ? 'They were An Impostor.' : 'They were not An Impostor.'}</small>`;
    } else {
      text = payload.tie ? 'No one was ejected. (Tie)' : 'No one was ejected. (Skipped)';
    }
    const left = payload.remainingImpostors;
    result.innerHTML = `${text}<br><small>${left} Impostor${left === 1 ? '' : 's'} remain.</small>`;
    result.hidden = false;
  }

  hide() {
    this.open = false;
    this.root.hidden = true;
    this.root.innerHTML = '';
  }

  addChat(msg) {
    if (!this.open || !this.chatLog) return;
    const li = document.createElement('li');
    if (msg.senderId === 'system') {
      li.className = 'chat-system';
      li.textContent = msg.text;
    } else {
      const color = getColorById(msg.colorId);
      const name = document.createElement('span');
      name.className = 'chat-name';
      name.style.color = color.hex;
      name.textContent = `${msg.name}${msg.ghost ? ' 👻' : ''}: `;
      li.append(name, document.createTextNode(msg.text));
    }
    this.chatLog.appendChild(li);
    this.chatLog.scrollTop = this.chatLog.scrollHeight;
  }
}
