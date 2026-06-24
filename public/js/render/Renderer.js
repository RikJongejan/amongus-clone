import { WORLD, ROOMS, WALKABLE, VENTS, TASK_LOCATIONS, TILE } from '/shared/skeld.js';
import { Role, EMERGENCY_BUTTON, getColorById } from '/shared/constants.js';
import { LineOfSight } from '/js/render/LineOfSight.js';

const COLORS = {
  space: '#05070d',
  floor: '#3a4763',
  floorAlt: '#33405a',
  wall: '#1a2336',
  wallLine: '#8aa0c8',
  wallShadow: '#0c1322',
  label: 'rgba(210,225,255,0.45)',
  vent: '#1c2438',
  ventGrate: '#5a6c92',
  task: '#ffd23f',
};

/**
 * Canvas renderer. Bakes the static Skeld (floor, walls, labels, task/vent
 * markers) into an offscreen layer once, then each frame draws that layer
 * under the live players and a line-of-sight darkness overlay.
 */
export class Renderer {
  constructor(canvas, grid) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.grid = grid;
    this.los = new LineOfSight(grid);
    this.dpr = Math.min(window.devicePixelRatio || 1, 2);

    this.mapLayer = this._bakeMapLayer();
    this.resize();
    window.addEventListener('resize', () => this.resize());
  }

  resize() {
    const w = window.innerWidth;
    const h = window.innerHeight;
    this.canvas.width = Math.floor(w * this.dpr);
    this.canvas.height = Math.floor(h * this.dpr);
    this.canvas.style.width = w + 'px';
    this.canvas.style.height = h + 'px';
    this.vw = w;
    this.vh = h;
  }

  // --- Static map baking -----------------------------------------------------

  _bakeMapLayer() {
    const off = document.createElement('canvas');
    off.width = WORLD.w;
    off.height = WORLD.h;
    const c = off.getContext('2d');

    // Floor tiles per walkable rect, with a subtle checker for texture.
    for (const rect of WALKABLE) {
      c.fillStyle = COLORS.floor;
      c.fillRect(rect.x, rect.y, rect.w, rect.h);
    }
    c.save();
    c.globalAlpha = 0.5;
    for (const rect of WALKABLE) {
      for (let yy = rect.y; yy < rect.y + rect.h; yy += TILE * 2) {
        for (let xx = rect.x; xx < rect.x + rect.w; xx += TILE * 2) {
          c.fillStyle = COLORS.floorAlt;
          c.fillRect(xx, yy, TILE, TILE);
          c.fillRect(xx + TILE, yy + TILE, TILE, TILE);
        }
      }
    }
    c.restore();

    this._bakeWalls(c);

    // Vent markers.
    for (const v of VENTS) this._drawVent(c, v.x, v.y);
    // Task markers (refined into interactables in Step 3).
    for (const t of TASK_LOCATIONS) this._drawTaskMarker(c, t.x, t.y);
    // Emergency meeting button.
    this._drawEmergencyButton(c, EMERGENCY_BUTTON.x, EMERGENCY_BUTTON.y);

    // Room labels.
    c.textAlign = 'center';
    c.textBaseline = 'middle';
    c.font = '700 26px "Trebuchet MS", sans-serif';
    c.fillStyle = COLORS.label;
    for (const room of ROOMS) {
      c.fillText(room.name.toUpperCase(), room.x + room.w / 2, room.y + room.h / 2);
    }

    return off;
  }

  /** Draw walls exactly on the boundary between walkable and solid tiles. */
  _bakeWalls(c) {
    const { cols, rows, cells, tile } = this.grid;
    const solid = (cc, rr) =>
      cc < 0 || rr < 0 || cc >= cols || rr >= rows || cells[rr * cols + cc] === 0;

    c.strokeStyle = COLORS.wallLine;
    c.lineWidth = 4;
    c.lineCap = 'round';
    c.shadowColor = COLORS.wallShadow;
    c.shadowBlur = 6;
    c.beginPath();
    for (let r = 0; r < rows; r++) {
      for (let cc = 0; cc < cols; cc++) {
        if (cells[r * cols + cc] === 0) continue;
        const x = cc * tile, y = r * tile;
        if (solid(cc - 1, r)) { c.moveTo(x, y); c.lineTo(x, y + tile); }
        if (solid(cc + 1, r)) { c.moveTo(x + tile, y); c.lineTo(x + tile, y + tile); }
        if (solid(cc, r - 1)) { c.moveTo(x, y); c.lineTo(x + tile, y); }
        if (solid(cc, r + 1)) { c.moveTo(x, y + tile); c.lineTo(x + tile, y + tile); }
      }
    }
    c.stroke();
    c.shadowBlur = 0;
  }

  _drawVent(c, x, y) {
    c.save();
    c.translate(x, y);
    c.fillStyle = COLORS.vent;
    c.strokeStyle = COLORS.ventGrate;
    c.lineWidth = 2;
    c.beginPath();
    c.roundRect(-16, -14, 32, 28, 5);
    c.fill();
    c.stroke();
    c.beginPath();
    for (let i = -10; i <= 10; i += 5) { c.moveTo(i, -10); c.lineTo(i, 10); }
    c.stroke();
    c.restore();
  }

  _drawTaskMarker(c, x, y) {
    c.save();
    c.translate(x, y);
    c.fillStyle = COLORS.task;
    c.globalAlpha = 0.9;
    c.beginPath();
    c.moveTo(0, -10); c.lineTo(8, 0); c.lineTo(0, 10); c.lineTo(-8, 0); c.closePath();
    c.fill();
    c.restore();
  }

  _drawEmergencyButton(c, x, y) {
    c.save();
    c.translate(x, y);
    // Table
    c.fillStyle = '#2b3950';
    c.strokeStyle = '#6a7fa8';
    c.lineWidth = 3;
    c.beginPath(); c.ellipse(0, 0, 42, 30, 0, 0, Math.PI * 2); c.fill(); c.stroke();
    // Red button
    c.fillStyle = '#d33';
    c.strokeStyle = '#fff';
    c.lineWidth = 3;
    c.beginPath(); c.arc(0, -2, 15, 0, Math.PI * 2); c.fill(); c.stroke();
    c.fillStyle = '#fff';
    c.font = '700 14px sans-serif';
    c.textAlign = 'center'; c.textBaseline = 'middle';
    c.fillText('!', 0, -2);
    c.restore();
  }

  // --- Per-frame ------------------------------------------------------------

  render(engine) {
    const ctx = this.ctx;
    const cam = engine.camera;
    cam.setViewport(this.vw, this.vh);

    ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    ctx.fillStyle = COLORS.space;
    ctx.fillRect(0, 0, this.vw, this.vh);

    // World-space transform: translate by camera, scale by zoom.
    ctx.save();
    ctx.scale(cam.zoom, cam.zoom);
    ctx.translate(-cam.x, -cam.y);

    ctx.drawImage(this.mapLayer, 0, 0);

    this._drawClosedDoors(ctx, engine);
    this._drawSabotageStations(ctx, engine);
    this._drawBodies(ctx, engine);

    // Players (dead first so living draw on top).
    const players = [...engine.players.values()].sort((a, b) => (a.alive === b.alive ? a.y - b.y : a.alive ? 1 : -1));
    for (const p of players) this._drawPlayer(ctx, p, engine);

    ctx.restore();

    // Line-of-sight darkness overlay (screen space). Ghosts see everything.
    if (engine.self && !engine.isGhost) this._drawFog(ctx, cam, engine);
  }

  _drawClosedDoors(ctx, engine) {
    if (!engine.doors || !engine.doors.length) return;
    for (const d of engine.doors) {
      ctx.fillStyle = '#c43d2e';
      ctx.strokeStyle = '#7a1f16';
      ctx.lineWidth = 2;
      ctx.fillRect(d.x, d.y, d.w, d.h);
      ctx.strokeRect(d.x, d.y, d.w, d.h);
    }
  }

  _drawSabotageStations(ctx, engine) {
    const s = engine.sabotage;
    if (!s || !s.stations) return;
    const pulse = 0.5 + 0.5 * Math.sin(performance.now() * 0.006);
    for (const st of s.stations) {
      if (st.fixed) continue;
      ctx.save();
      ctx.translate(st.x, st.y);
      ctx.globalAlpha = 0.35 + 0.4 * pulse;
      ctx.fillStyle = '#ff5b4d';
      ctx.beginPath();
      ctx.arc(0, 0, 18 + pulse * 6, 0, Math.PI * 2);
      ctx.fill();
      ctx.globalAlpha = 1;
      ctx.fillStyle = '#fff';
      ctx.font = '700 16px sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText('!', 0, 0);
      ctx.restore();
    }
  }

  _drawBodies(ctx, engine) {
    for (const b of engine.bodies) {
      const color = getColorById(b.colorId);
      ctx.save();
      ctx.translate(b.x, b.y);
      // Shadow
      ctx.fillStyle = 'rgba(0,0,0,0.3)';
      ctx.beginPath(); ctx.ellipse(0, 8, 20, 6, 0, 0, Math.PI * 2); ctx.fill();
      // Fallen body (lying down)
      ctx.fillStyle = color.hex;
      ctx.strokeStyle = color.shadow;
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.ellipse(0, 0, 18, 12, 0, 0, Math.PI * 2);
      ctx.fill(); ctx.stroke();
      // Bone sticking out
      ctx.strokeStyle = '#eef';
      ctx.lineWidth = 4;
      ctx.beginPath(); ctx.moveTo(14, -6); ctx.lineTo(24, -12); ctx.stroke();
      ctx.fillStyle = '#eef';
      ctx.beginPath(); ctx.arc(25, -13, 3, 0, Math.PI * 2); ctx.fill();
      ctx.restore();
    }
  }

  _drawPlayer(ctx, p, engine) {
    if (p.inVent && !p.isSelf) return; // vented players are hidden from others
    const bob = p.moving ? Math.sin(p.animTime * 12) * 2 : 0;
    const x = p.x, y = p.y + bob;
    const r = 15;

    ctx.save();
    ctx.translate(x, y);
    ctx.scale(p.facing >= 0 ? 1 : -1, 1);

    const alive = p.alive;
    ctx.globalAlpha = alive ? 1 : 0.45;

    // Shadow
    ctx.globalAlpha *= 1;
    ctx.fillStyle = 'rgba(0,0,0,0.3)';
    ctx.beginPath();
    ctx.ellipse(0, r + 6, r * 0.8, 4, 0, 0, Math.PI * 2);
    ctx.fill();

    // Backpack
    ctx.fillStyle = p.color.shadow;
    ctx.beginPath();
    ctx.roundRect(-r - 7, -4, 9, 18, 4);
    ctx.fill();

    // Body
    ctx.fillStyle = p.color.hex;
    ctx.strokeStyle = p.color.shadow;
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.roundRect(-r + 2, -r - 2, r * 1.6, r * 2.2, [r, r, r * 0.7, r * 0.7]);
    ctx.fill();
    ctx.stroke();

    // Legs
    ctx.fillStyle = p.color.hex;
    const legSwing = p.moving ? Math.sin(p.animTime * 12) * 3 : 0;
    ctx.fillRect(-r + 4, r + 2, 7, 6 + legSwing);
    ctx.fillRect(r - 6, r + 2, 7, 6 - legSwing);

    // Visor
    ctx.fillStyle = alive ? '#bcd8ee' : '#6a7a8a';
    ctx.strokeStyle = '#1b2a3a';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.ellipse(r * 0.55, -r * 0.55, 8, 5.5, -0.25, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    ctx.beginPath();
    ctx.fillStyle = 'rgba(255,255,255,0.55)';
    ctx.ellipse(r * 0.8, -r * 0.7, 2.4, 1.6, -0.25, 0, Math.PI * 2);
    ctx.fill();

    // Dead body marker (X visor) for clarity.
    if (!alive) {
      ctx.strokeStyle = '#ff5b5b';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(r * 0.3, -r * 0.8); ctx.lineTo(r * 0.8, -r * 0.3);
      ctx.moveTo(r * 0.8, -r * 0.8); ctx.lineTo(r * 0.3, -r * 0.3);
      ctx.stroke();
    }

    ctx.restore();

    // Name tag (unscaled by facing).
    this._drawName(ctx, p, engine);
  }

  _drawName(ctx, p, engine) {
    let label = p.name;
    let color = '#ffffff';
    // Impostors see each other's role in red; you see your own.
    if (engine.knownImpostors?.has(p.id)) color = '#ff5b5b';
    ctx.save();
    ctx.font = '600 13px "Trebuchet MS", sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.lineWidth = 3;
    ctx.strokeStyle = 'rgba(0,0,0,0.7)';
    ctx.fillStyle = p.alive ? color : 'rgba(255,255,255,0.5)';
    ctx.strokeText(label, p.x, p.y - 30);
    ctx.fillText(label, p.x, p.y - 30);
    ctx.restore();
  }

  _drawFog(ctx, cam, engine) {
    const self = engine.self;
    const radius = engine.effectiveViewRadius;
    const pts = this.los.compute(self.x, self.y, radius, 150);

    // Build the darkness on a SEPARATE layer and punch the visible polygon out
    // of *that* layer only, so the bright map underneath stays intact. (Doing
    // destination-out straight on the main canvas would erase the map too,
    // which inverts the effect — you'd see nothing where you can see.)
    if (!this.fog || this.fog.width !== this.canvas.width || this.fog.height !== this.canvas.height) {
      this.fog = document.createElement('canvas');
      this.fog.width = this.canvas.width;
      this.fog.height = this.canvas.height;
      this.fogCtx = this.fog.getContext('2d');
    }
    const f = this.fogCtx;
    f.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    f.globalCompositeOperation = 'source-over';
    f.clearRect(0, 0, this.vw, this.vh);
    f.fillStyle = 'rgba(3,5,12,0.96)';
    f.fillRect(0, 0, this.vw, this.vh);

    // Cut the visible cone out of the darkness (soft toward the edge).
    const sp = cam.worldToScreen(self.x, self.y);
    f.globalCompositeOperation = 'destination-out';
    f.beginPath();
    pts.forEach((pt, i) => {
      const s = cam.worldToScreen(pt.x, pt.y);
      if (i === 0) f.moveTo(s.x, s.y); else f.lineTo(s.x, s.y);
    });
    f.closePath();
    const grad = f.createRadialGradient(sp.x, sp.y, 0, sp.x, sp.y, radius * cam.zoom);
    grad.addColorStop(0, 'rgba(255,255,255,1)');
    grad.addColorStop(0.7, 'rgba(255,255,255,1)');     // full vision out to 70%
    grad.addColorStop(1, 'rgba(255,255,255,0)');       // soft fade to fog at the edge
    f.fillStyle = grad;
    f.fill();
    f.globalCompositeOperation = 'source-over';

    // Composite the holed darkness over the (bright) main canvas.
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.globalCompositeOperation = 'source-over';
    ctx.drawImage(this.fog, 0, 0);
    ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
  }
}
