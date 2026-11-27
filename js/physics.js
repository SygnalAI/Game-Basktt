'use strict';
/* Fyzika hřiště: hráči, míč, koše a body. */

const IDLE = Object.freeze({ left: false, right: false, jump: false, kick: false });
const CHEER = Object.freeze({ left: false, right: false, jump: true, kick: false });

class Ball {
  constructor() {
    this.r = PHYS.ballR;
    this.reset(W / 2, KICKOFF_Y);
  }

  reset(x, y) {
    this.x = x;
    this.y = y;
    this.vx = 0;
    this.vy = 0;
    this.rot = 0;
    this.superT = 0;   // jak dlouho ještě letí superstřela
    this.superBy = -1; // kdo ji vystřelil (index hráče)
    this.held = true; // při výkopu visí míč nad středem hřiště
    this.lastTouch = null;
    this.lastHow = ''; // čím se ho naposledy dotkl: kick, head, super, body
    this.basketT = 0;   // míč je basketbalový (Marsalova trojka)
    this.basketSide = -1; // brána (tým), na kterou trojka letí
    this.carryBy = -1;  // Marsal drží míč nad hlavou před hodem
    this.carryT = 0;
    this.swished = false;
    this.fromX = x;       // odkud šel poslední dotek (trojka / dvojka)
    this.scoredSide = -1; // koš, kterým míč právě propadl (aby se nepočítal dvakrát)
    this.flyT = 0;        // hozený míč letí bez odporu vzduchu (aby doletěl, kam hráč mířil)
    this.ignoreP = null;  // střelec se míče chvíli po hodu nedotkne
    this.ignoreT = 0;
    this.idle = 0;
    this.stuck = 0;
    this.stale = 0;
    this.anchorX = x;
  }

  // Míč leží nebo se motá na jednom místě a hra by se zasekla.
  get stalled() {
    return this.idle > 5 || this.stale > 10;
  }

  get speed() {
    return Math.hypot(this.vx, this.vy);
  }
}

// Obří páv: zvětšení postavy (fyzika i kresba), hlava zůstane na zemi správně vysoko.
function setGrow(p, k) {
  sizeGrow(p, k);
  if (p.onGround) p.y = p.standY;
}
// jen velikost (u kamaráda online a v opakování, poloha přijde zvlášť)
function sizeGrow(p, k) {
  p.growK = k;
  p.R = PHYS.playerR * k;
  p.F = p.baseF * k;
}

class Player {
  constructor(o) {
    this.team = o.team;
    this.dir = o.team === 0 ? 1 : -1; // směr útoku a pohledu
    this.look = o.look;
    this.label = o.label || '';
    this.ctrl = o.ctrl || 'cpu'; // 'cpu', 'p1', 'host' nebo id kamaráda online
    this.slot = -1;              // vstup na tomto zařízení (0 = hráč 1, 1 = hráč 2)
    this.remote = null;          // id kamaráda, který hráče ovládá na svém telefonu
    this.isHuman = this.ctrl !== 'cpu';
    this.role = o.role;
    this.homeX = o.x;
    this.R = PHYS.playerR;
    this.F = PHYS.footH * ((o.look && o.look.tall) || 1); // tělo a nohy (vysoký hráč má delší nohy)
    this.speedMul = 1;
    this.brain = null;
    this.blinkT = rand(1, 4);
    this.blink = 0;
    this.runPhase = 0;
    this.superCharge = 0; // 0..1, při 1 lze použít superschopnost
    this.superKick = false;
    this.power = powerOf(o.look && o.look.id);
    this.boostT = 0;      // VO2max: zrychlení
    this.pengT = 0;       // proměna v tučňáka
    this.primeT = 0;      // JENDA PRIME
    this.baseF = this.F;
    this.place(o.x);
  }

  get standY() {
    return GROUND_Y - this.F - this.R;
  }

  get human() {
    return this.slot >= 0;
  }

  place(x) {
    this.x = x;
    this.y = this.standY;
    this.vx = 0;
    this.vy = 0;
    this.onGround = true;
    this.prevFeet = GROUND_Y;
    this.kickT = -1;
    this.kickHit = false;
    this.kickCd = 0;
    this.mood = 0; // 1 radost, -1 smutek
    this.stunT = 0; // omámení po zásahu superstřelou
    this.boostT = 0;
    this.pengT = 0;
    this.primeT = 0;
    this.kickBuf = 0; // kop zmáčknutý o chvilku dřív (čeká na míč)
    this.growT = 0;   // Obří páv
    this.flashT = 0;  // oslněný bleskem (vyvalené oči)
    this.selfieT = 0; // Suli fotí selfie
    if (this.growK && this.growK !== 1) setGrow(this, 1);
    this.y = this.standY;
    this.shootT = 0;  // basketbalový hod (ruce nahoře)
    this.celeb = '';  // oslava gólu: 'slide' (po kolenou) nebo 'plane' (letadlo)
    this.celebT = 0;
    this.celebDir = 0;
    this.kneel = 0;
    this.plane = 0;
    this.face = 0;    // otočení obličeje při oslavě (0 = podle týmu)
    this.spin = 0;  // otočení při letu vzduchem
    this.knockDir = 0;
  }

  // Průběh švihu 0 → 1 → 0.
  kickS() {
    if (this.kickT < 0) return 0;
    const u = this.kickT / PHYS.kickDur;
    return u < 0.45 ? easeOutQuad(u / 0.45) : 1 - easeInOutQuad((u - 0.45) / 0.55);
  }

  // Poloha kopačky: kvadratická křivka od země dopředu a nahoru.
  footAt(s, out) {
    const R = this.R, F = this.F, i = 1 - s;
    const lx = i * i * 8 * PS + 2 * i * s * (R + 22 * PS) + s * s * (R + 18 * PS);
    const ly = i * i * (R + F - 12 * PS) + 2 * i * s * (R + F - 4 * PS) + s * s * (R + F - 50 * PS);
    out = out || {};
    out.x = this.x + this.dir * lx;
    out.y = this.y + ly;
    return out;
  }
}

// Míč proti kruhu (hlava, kopačka), který se pohybuje rychlostí (cvx, cvy).
function collideBallCircle(b, cx, cy, cr, cvx, cvy, e, minOut) {
  const dx = b.x - cx, dy = b.y - cy;
  const rr = cr + b.r;
  const d2 = dx * dx + dy * dy;
  if (d2 >= rr * rr) return null;
  let nx = 0, ny = -1;
  if (d2 > 1e-6) {
    const d = Math.sqrt(d2);
    nx = dx / d;
    ny = dy / d;
  }
  b.x = cx + nx * rr;
  b.y = cy + ny * rr;
  const vn = (b.vx - cvx) * nx + (b.vy - cvy) * ny;
  if (vn < 0) {
    b.vx -= (1 + e) * vn * nx;
    b.vy -= (1 + e) * vn * ny;
  }
  const out = (b.vx - cvx) * nx + (b.vy - cvy) * ny;
  if (out < minOut) {
    b.vx += (minOut - out) * nx;
    b.vy += (minOut - out) * ny;
  }
  return { nx, ny, impact: Math.max(0, -vn) };
}

// Míč proti obdélníku (břevno).
function collideBallRect(b, x0, y0, x1, y1, e) {
  const cx = clamp(b.x, x0, x1), cy = clamp(b.y, y0, y1);
  const dx = b.x - cx, dy = b.y - cy;
  const d2 = dx * dx + dy * dy;
  if (d2 >= b.r * b.r) return null;
  let nx, ny;
  if (d2 < 1e-6) {
    // střed míče uvnitř – vytlačit nejkratší cestou
    const l = b.x - x0, r = x1 - b.x, t = b.y - y0, bt = y1 - b.y;
    const m = Math.min(l, r, t, bt);
    if (m === t) { nx = 0; ny = -1; b.y = y0 - b.r; }
    else if (m === bt) { nx = 0; ny = 1; b.y = y1 + b.r; }
    else if (m === l) { nx = -1; ny = 0; b.x = x0 - b.r; }
    else { nx = 1; ny = 0; b.x = x1 + b.r; }
  } else {
    const d = Math.sqrt(d2);
    nx = dx / d;
    ny = dy / d;
    b.x = cx + nx * b.r;
    b.y = cy + ny * b.r;
  }
  const vn = b.vx * nx + b.vy * ny;
  if (vn < 0) {
    b.vx -= (1 + e) * vn * nx;
    b.vy -= (1 + e) * vn * ny;
  }
  return { nx, ny, impact: Math.max(0, -vn) };
}


class Match {
  // setup: { format, level, teams: [..2], players: [{ char, team, ctrl, name }] }
  constructor(setup, onEvent, remoteIntent) {
    this.setup = setup;
    this.teams = setup.teams;
    this.onEvent = onEvent || (() => {});
    this.remoteIntent = remoteIntent || null;
    this.ball = new Ball();
    this.players = [];
    this.score = [0, 0];
    this.goalTeam = -1;  // kdo právě skóroval (do dalšího výkopu)
    this.celebrate = -1; // tým, který slaví
    this.locked = false; // po konci zápasu už se góly nepočítají
    this.playT = 0;      // jak dlouho se hraje od posledního výkopu
    this.touchAt = [-9, -9]; // kdy se míče naposledy dotkl každý tým
    this.lowT = 0;
    this.pinchT = 0;
    this.pens = null;     // penalty [tým 0, tým 1] (po remíze)
    this.penPair = null;  // [střelec, brankář] při penaltě, ostatní stojí stranou
    this.penKick = false; // střelec zmáčkl střelu
    this.penKeepIn = { high: false, low: false }; // co brankář právě mačká
    this.penJump = false; // brankář zvolil nahoru – skočí
    this.penKeeper = null; // ovládání brankáře počítače (nastavuje hra)
    this.blocks = [0, 0]; // jak dlouho je ještě zablokovaná brána týmu 0 / 1
    this.blockKind = ['', '']; // čím: 'cheese' (hermelín) nebo 'ice' (led)
    this._f = { x: 0, y: 0 };
    this.build();
    this.kickoff();
  }

  // Kdo vyhrál (i na penalty), -1 = nerozhodnuto.
  winner() {
    if (this.score[0] !== this.score[1]) return this.score[0] > this.score[1] ? 0 : 1;
    if (this.pens && this.pens[0] !== this.pens[1]) return this.pens[0] > this.pens[1] ? 0 : 1;
    return -1;
  }

  get level() {
    return AI_LEVELS[this.setup.level] ? this.setup.level : 'medium';
  }

  build() {
    const s = this.setup;
    const two = s.format === '2v2';
    const attX = two ? 430 : 310;
    const defX = 230;
    // V týmu jde dopředu nejdřív člověk, počítač brání.
    const roles = [];
    for (let team = 0; team < 2; team++) {
      s.players
        .map((sp, i) => ({ sp, i }))
        .filter((o) => o.sp.team === team)
        .sort((a, b) => (a.sp.ctrl === 'cpu') - (b.sp.ctrl === 'cpu') || a.i - b.i)
        .forEach((o, k) => { roles[o.i] = k === 0 ? 'attacker' : 'defender'; });
    }
    s.players.forEach((sp, i) => {
      const role = roles[i];
      const x = role === 'attacker' ? attX : defX;
      const skin = SKINS[sp.skin] && SKINS[sp.skin].char === charById(sp.char).id ? sp.skin : '';
      const p = new Player({ team: sp.team, x: sp.team === 0 ? x : W - x, look: lookFor(sp.char, skin), role, ctrl: sp.ctrl, label: sp.name });
      p.skin = skin;
      if (sp.ctrl === 'cpu') {
        this.makeCPU(p);
        if (s.boost > 1) p.speedMul *= Math.min(1.3, s.boost); // příběh: těžší soupeř
      }
      else if (sp.ctrl === 'p1' || sp.ctrl === 'host') p.slot = 0;
      else p.remote = sp.ctrl;
      this.players.push(p);
    });
  }

  // Po zápase: vítězové doběhnou doprostřed a skáčou, poražení odejdou ke své brance.
  ceremonyIntent(p) {
    const o = this._ci || (this._ci = { left: false, right: false, jump: false, kick: false, move: 0 });
    const win = p.team === this.celebrate;
    const d = (p.cerX === undefined ? p.x : p.cerX) - p.x;
    o.move = Math.abs(d) < 8 ? 0 : clamp(d / 70, -1, 1) * (win ? 0.85 : 0.45);
    o.jump = win && Math.abs(d) < 26;
    o.kick = false;
    return o;
  }

  // Hráče převezme počítač (třeba když kamarád odejde ze hry).
  makeCPU(p) {
    p.brain = new AIBrain(p, this.level, p.role);
    p.speedMul = AI_LEVELS[this.level].speed;
    p.ctrl = 'cpu';
    p.slot = -1;
    p.remote = null;
    p.isHuman = false;
    p.label = 'CPU';
  }

  kickoff() {
    for (const p of this.players) {
      p.place(p.homeX);
      if (p.brain) p.brain.reset();
    }
    this.ball.reset(W / 2, KICKOFF_Y);
    this.goalTeam = -1;
    this.celebrate = -1;
    this.blocks[0] = this.blocks[1] = 0;
  }

  release() {
    const b = this.ball;
    this.playT = 0;
    b.held = false;
    b.vx = rand(-30, 30);
    b.vy = 0;
  }

  // mode: 'play' (hraje se), 'freeze' (všichni stojí), 'celebrate' (oslava gólu / konec)
  step(dt, mode) {
    const b = this.ball;
    const pen = mode === 'pen' && this.penPair;
    for (const p of this.players) {
      let it = IDLE;
      if (pen) {
        const idx = this.players.indexOf(p);
        if (idx === this.penPair[0] || idx === this.penPair[1]) {
          if (p.brain) it = idx === this.penPair[1] && this.penKeeper ? this.penKeeper(p) : IDLE;
          else if (p.remote) it = this.remoteIntent ? this.remoteIntent(p.remote) : IDLE;
          else it = Input.intent(p.slot);
          if (idx === this.penPair[0]) {
            // střelec: stisk střely = penalta (pohyb nic); kamarád posílá i výšku zaměření
            if (it.kick || it.super) {
              this.penKick = true;
              this.penAim = typeof it.aim === 'number' ? it.aim : null;
            }
            it = IDLE;
          } else {
            // brankář: volí výšku (nahoru / dolů / nic = střed), skáče jen když zvolí nahoru
            this.penKeepIn.high = !!(it.jump || it.kick || it.super) && !it.down;
            this.penKeepIn.low = !!it.down;
            const o = this._pk || (this._pk = { left: false, right: false, jump: false, kick: false, super: false, move: 0 });
            o.move = 0;
            o.jump = this.penJump;
            it = o;
          }
        } else if (p.human) {
          Input.intent(p.slot);
        } else if (p.remote && this.remoteIntent) {
          this.remoteIntent(p.remote);
        }
      } else if (mode === 'play') {
        if (p.brain) it = p.brain.update(dt, this);
        else if (p.remote) it = this.remoteIntent ? this.remoteIntent(p.remote) : IDLE;
        else it = Input.intent(p.slot);
      } else if (mode === 'celebrate') {
        it = p.team === this.celebrate ? CHEER : IDLE;
      } else if (mode === 'ceremony') {
        it = this.ceremonyIntent(p);
      } else if (p.human) {
        Input.intent(p.slot); // zahodit kopy zmáčknuté během odpočtu
      } else if (p.remote && this.remoteIntent) {
        this.remoteIntent(p.remote);
      }
      p.mood = (mode === 'celebrate' || mode === 'ceremony') && this.celebrate >= 0 ? (p.team === this.celebrate ? 1 : -1) : 0;
      if (mode === 'play') p.superCharge = Math.min(1, p.superCharge + dt / PHYS.superCharge);
      if (pen) p.mood = 0;
      if (p.boostT > 0) p.boostT = Math.max(0, p.boostT - dt);
      if (p.pengT > 0) p.pengT = Math.max(0, p.pengT - dt);
      if (p.primeT > 0) {
        p.primeT = Math.max(0, p.primeT - dt);
        if (p.primeT === 0) this.onEvent('unprime', { idx: this.players.indexOf(p) });
      }
      if (p.flashT > 0) p.flashT = Math.max(0, p.flashT - dt);
      if (p.selfieT > 0) p.selfieT = Math.max(0, p.selfieT - dt);
      if (p.growT > 0 || (p.growK || 1) > 1) {
        p.growT = Math.max(0, p.growT - dt);
        setGrow(p, approach(p.growK || 1, p.growT > 0 ? GROW_K : 1, dt * 2.4));
      }
      this.movePlayer(p, it, dt);
    }
    for (let t = 0; t < 2; t++) {
      if (this.blocks[t] > 0) {
        this.blocks[t] = Math.max(0, this.blocks[t] - dt);
        if (this.blocks[t] === 0) this.onEvent('unblock', { team: t, kind: this.blockKind[t] });
      }
    }
    if (!pen) this.collidePlayers();
    if (pen) this.penKeeperBox();

    if (b.held) {
      b.rot += dt * 0.8;
      b.idle = 0;
      b.stale = 0;
      return;
    }
    this.playT += dt;
    const px = b.x, py = b.y;
    this.moveBall(dt);
    for (const p of this.players) {
      if (b.carryBy >= 0) break;
      if (pen) continue; // při penaltě o zákroku rozhoduje hra (volba brankáře)
      // střelec se trojky nedotkne; co projde košem, propadne do brány
      if (b.basketT > 0 && (b.lastTouch === p || b.swished)) continue;
      if (b.ignoreT > 0 && b.ignoreP === p) continue;
      if (this.ballVsPlayer(p)) {
        this.touchAt[p.team] = this.playT;
        if (b.lastTouch === p && b.lastHow !== 'throw' && b.lastHow !== 'super' && b.lastHow !== 'dunk') b.fromX = p.x;
        if (b.lastTouch !== b.ignoreP || b.lastHow === 'head') b.flyT = 0;
        if (b.basketT > 0) {
          b.basketT = 0; // obránce trojku vyrazil
          this.onEvent('unbasket', { x: b.x, y: b.y });
        }
      }
    }
    // Míč sevřený mezi soupeři (oba se ho dotýkají a drží ho dole) vyskočí
    // nad jejich hlavy a dopadne stranou, jinak by se hra zasekla.
    const low = b.y > GROUND_Y - 130 * PS;
    this.lowT = low ? this.lowT + dt : 0;
    if (low && this.lowT > 0.6 && this.playT - this.touchAt[0] < 0.3 && this.playT - this.touchAt[1] < 0.3) {
      this.pinchT += dt;
      if (this.pinchT > 0.6) {
        // hráče u míče odstrčit od sebe, aby mezi hlavami vznikla mezera
        for (const p of this.players) {
          if (Math.abs(p.x - b.x) < 110 * PS && p.onGround) p.vx = (p.x < b.x ? -1 : 1) * 380;
        }
        b.vy = -700;
        b.vx = rand(-70, 70);
        this.pinchT = 0;
        this.lowT = 0;
      }
    } else if (!low) {
      this.pinchT = 0;
    }
    if (!pen) this.settleBall();
    if (this.goalTeam < 0 && !this.locked) this.checkGoal(py);

    // Míč, který se nehýbe, i když by měl padat (zaklíněný mezi hlavou, stěnou
    // a břevnem), vyskočí zpátky do hry.
    const moved = Math.abs(b.x - px) + Math.abs(b.y - py);
    const still = moved < 0.25;
    b.stuck = still && b.carryBy < 0 && b.y + b.r < GROUND_Y - 2 ? (b.stuck || 0) + dt : 0;
    if (b.stuck > 0.4) {
      b.vy = -560;
      b.vx = (b.x < W / 2 ? 1 : -1) * 280;
      b.stuck = 0;
    }
    b.idle = still ? b.idle + dt : 0;
    // Tlačenice: míč se dlouho drží na malém kousku hřiště.
    if (Math.abs(b.x - b.anchorX) > 150) {
      b.anchorX = b.x;
      b.stale = 0;
    } else {
      b.stale += dt;
    }
  }

  movePlayer(p, it, dt) {
    if (p.shootT > 0) p.shootT = Math.max(0, p.shootT - dt);
    if (p.celeb) {
      // oslava gólu
      p.celebT += dt;
      it = IDLE;
      const sd = p.celebDir;
      if (p.celeb === 'slide') {
        if (p.celebT < 0.3) p.vx = approach(p.vx, sd * 640, 4200 * dt);
        else {
          p.kneel = Math.min(1, p.kneel + dt * 9);
          p.vx = approach(p.vx, 0, 430 * dt);
        }
      } else {
        p.plane = Math.min(1, p.plane + dt * 5);
        p.vx = approach(p.vx, p.celebT < 1.7 ? sd * 470 : 0, 2200 * dt);
      }
    }
    const stunned = p.stunT > 0;
    if (stunned) {
      // odstřelený hráč neovládá nic: ve vzduchu letí a točí se, na zemi se motá
      p.stunT = Math.max(0, p.stunT - dt);
      it = IDLE;
      if (!p.onGround) p.spin += p.knockDir * 13 * dt;
    }
    const input = typeof it.move === 'number' ? clamp(it.move, -1, 1) : (it.right ? 1 : 0) - (it.left ? 1 : 0);
    const boost = (p.boostT > 0 ? BOOST_MUL : 1) * (p.primeT > 0 ? PRIME_SPEED : 1);
    const max = PHYS.moveSpeed * p.speedMul * boost;
    if (!stunned && !p.celeb) p.vx = approach(p.vx, input * max, (p.onGround ? PHYS.accelGround : PHYS.accelAir) * boost * dt);
    else if (p.onGround) p.vx = approach(p.vx, 0, 1700 * dt);

    if (it.jump && p.onGround) {
      p.vy = -PHYS.jumpV * (p.primeT > 0 ? PRIME_JUMP : 1);
      p.onGround = false;
      this.onEvent('jump', { human: p.isHuman });
    }
    if (it.super && p.superCharge >= 1 && p.power !== 'shot' && !stunned) {
      this.usePower(p);
    } else if (it.super && p.superCharge >= 1 && p.kickT < 0) {
      // superstřela: švih nohou, další zásah míče je superstřela
      p.superCharge = 0;
      p.superKick = true;
      p.kickT = 0;
      p.kickCd = 0;
      p.kickHit = false;
      this.onEvent('superswing', { idx: this.players.indexOf(p) });
    } else if ((it.kick || p.kickBuf > 0) && p.kickT < 0 && p.kickCd <= 0) {
      // člověk zmáčkl kop o chvilku dřív: počkat, až míč doletí do dosahu (max 0,18 s)
      if (it.kick && !(p.kickBuf > 0) && p.isHuman && this.ballComing(p)) p.kickBuf = 0.18;
      let wait = false;
      if (p.kickBuf > 0 && !this.inHandZone(p, this.ball)) {
        p.kickBuf -= dt;
        wait = p.kickBuf > 0;
      }
      if (!wait) {
        p.kickBuf = 0;
        p.kickT = 0;
        p.kickHit = false;
        this.onEvent('swing', p);
      }
    }
    if (p.kickT >= 0) {
      p.kickT += dt;
      if (p.kickT >= PHYS.kickDur) {
        p.kickT = -1;
        p.kickCd = PHYS.kickCooldown;
        // superstřela minula míč – nabití nepropadne
        if (p.superKick) p.superCharge = 1;
        p.superKick = false;
      }
    } else if (p.kickCd > 0) {
      p.kickCd -= dt;
    }

    p.prevFeet = p.y + p.R + p.F;
    p.vy += PHYS.gravity * dt;
    p.x += p.vx * dt;
    p.y += p.vy * dt;
    const wasAir = !p.onGround;
    p.onGround = false;
    this.playerWorld(p);
    if (p.onGround) p.runPhase += p.vx * p.dir * dt * 0.05;
    if (stunned && wasAir && p.onGround && p.spin !== 0) {
      p.spin = 0;
      this.onEvent('thud', { x: p.x, y: GROUND_Y, idx: this.players.indexOf(p) });
    }

    p.blinkT -= dt;
    if (p.blinkT <= 0) {
      p.blink = 0.13;
      p.blinkT = rand(2, 5);
    }
    if (p.blink > 0) p.blink -= dt;
  }

  // Brankář při penaltě zůstává v bráně a kousek před ní.
  penKeeperBox() {
    const k = this.players[this.penPair[1]], s = this.players[this.penPair[0]];
    if (!k || !s) return;
    const right = s.team === 0; // tým 0 střílí na pravou bránu
    const line = right ? W - GOAL_W : GOAL_W;
    const lo = right ? line - 150 : line + k.R * 0.6, hi = right ? line - k.R * 0.6 : line + 150;
    if (k.x < lo) { k.x = lo; if (k.vx < 0) k.vx = 0; }
    if (k.x > hi) { k.x = hi; if (k.vx > 0) k.vx = 0; }
  }

  // Superschopnost postavy (kromě superstřely, ta se spouští švihem).
  usePower(p) {
    const idx = this.players.indexOf(p);
    const b = this.ball;
    if (p.power === 'basket') {
      // jen u míče: Marsal ho chytí nad hlavu a hodí trojku
      if (b.held || b.carryBy >= 0 || Math.abs(b.x - p.x) > BASKET_REACH || b.y < GROUND_Y - 320) return false;
      p.superCharge = 0;
      b.carryBy = idx;
      b.carryT = 0.34;
      b.basketT = 4;
      b.basketSide = 1 - p.team;
      b.swished = false;
      b.superT = 0;
      p.shootT = 0.75;
      p.kickT = -1;
      if (p.onGround) {
        p.vy = -PHYS.jumpV * 0.72;
        p.onGround = false;
      }
      this.onEvent('power', { idx, kind: 'basket', team: p.team });
      return true;
    }
    p.superCharge = 0;
    if (p.power === 'cheese' || p.power === 'penguin') {
      const t = p.team;
      this.blocks[t] = BLOCK_TIME;
      this.blockKind[t] = p.power === 'cheese' ? 'cheese' : 'ice';
      if (p.power === 'penguin') p.pengT = PENGUIN_TIME;
      this.clearGoal(t);
    } else if (p.power === 'vo2') {
      p.boostT = BOOST_TIME;
    } else if (p.power === 'prime') {
      p.primeT = PRIME_TIME;
    } else if (p.power === 'grow') {
      p.growT = GROW_TIME;
    } else if (p.power === 'flash') {
      // Selfie flash: blesk z mobilu, soupeři ztuhnou s vyvalenýma očima
      p.selfieT = 0.9;
      for (const o of this.players) {
        if (o.team === p.team || o.primeT > 0) continue;
        o.stunT = Math.max(o.stunT, FLASH_TIME);
        o.flashT = FLASH_TIME;
        o.knockDir = 0;
        o.kickT = -1;
        o.superKick = false;
        o.vx *= 0.2;
      }
    } else if (p.power === 'redcard') {
      // Červená karta: soupeři na chvíli ztuhnou (JENDA PRIME ji ustojí)
      for (const o of this.players) {
        if (o.team === p.team || o.primeT > 0 || o.pengT > 0) continue;
        o.stunT = Math.max(o.stunT, REDCARD_TIME);
        o.knockDir = 0;
        o.kickT = -1;
        o.superKick = false;
        o.vx *= 0.2;
      }
    }
    this.onEvent('power', { idx, kind: p.power, team: p.team });
    return true;
  }

  // Trojka: míč letí vysokým obloukem do koše nad bránou soupeře a propadne do brány.
  launchBasket() {
    const b = this.ball, p = this.players[b.carryBy];
    b.carryBy = -1;
    const t = b.basketSide;
    const hx = hoopX(t), hy = HOOP_Y;
    const g = PHYS.ballGravity, apex = 40;
    const up = Math.max(30, b.y - apex), down = Math.max(30, hy - apex);
    const t1 = Math.sqrt((2 * up) / g), t2 = Math.sqrt((2 * down) / g);
    b.vy = -Math.sqrt(2 * g * up);
    b.vx = (hx - b.x) / (t1 + t2);
    b.lastTouch = p || b.lastTouch;
    b.lastHow = 'basket';
    this.onEvent('basketshot', { x: b.x, y: b.y });
  }

  // Zablokovaný koš: míč z obroučky ven (nahoru a do hřiště).
  clearGoal(t) {
    const b = this.ball, hx = hoopX(t);
    if (Math.abs(b.x - hx) < RIM_HALF + b.r && Math.abs(b.y - HOOP_Y) < b.r + 10) {
      b.y = HOOP_Y - 12 - b.r;
      b.vy = Math.min(b.vy, -260);
      b.vx = (t === 0 ? 1 : -1) * Math.max(Math.abs(b.vx) * 0.5, 160);
    }
  }

  playerWorld(p) {
    this.clampPlayer(p);
  }

  clampPlayer(p) {
    const stand = GROUND_Y - p.F - p.R;
    if (p.y >= stand) {
      p.y = stand;
      if (p.vy > 0) p.vy = 0;
      p.onGround = true;
    }
    // odstřelený hráč se od stěny odrazí
    const wall = p.stunT > 0 ? -0.35 : 0;
    if (p.x < p.R) {
      p.x = p.R;
      if (p.vx < 0) p.vx *= wall;
    } else if (p.x > W - p.R) {
      p.x = W - p.R;
      if (p.vx > 0) p.vx *= wall;
    }
  }

  collidePlayers() {
    const ps = this.players;
    for (let pass = 0; pass < 2; pass++) {
      for (let i = 0; i < ps.length; i++) {
        for (let j = i + 1; j < ps.length; j++) {
          const a = ps[i], c = ps[j];
          let dx = c.x - a.x, dy = c.y - a.y;
          let d = Math.hypot(dx, dy);
          const min = a.R + c.R - 6 * PS;
          if (d >= min) continue;
          if (d < 0.01) { dx = a.team === 0 ? 1 : -1; dy = 0; d = 1; }
          const nx = dx / d, ny = dy / d, o = min - d;
          let wa = 0.5, wc = 0.5;
          if (a.onGround && !c.onGround) { wa = 0.1; wc = 0.9; }
          else if (c.onGround && !a.onGround) { wa = 0.9; wc = 0.1; }
          // JENDA PRIME soupeře odstrčí
          if (a.primeT > 0 && !(c.primeT > 0)) { wa = 0.1; wc = 0.9; }
          else if (c.primeT > 0 && !(a.primeT > 0)) { wa = 0.9; wc = 0.1; }
          // Obří páv: kdo do něj narazí, odletí a je omráčený
          if ((a.growT > 0) !== (c.growT > 0)) {
            const big = a.growT > 0 ? a : c, small = big === a ? c : a;
            if (big === a) { wa = 0.05; wc = 0.95; } else { wa = 0.95; wc = 0.05; }
            if (big.team !== small.team && small.stunT <= 0 && !(small.primeT > 0)) {
              const dir = Math.sign(small.x - big.x) || (big.team === 0 ? 1 : -1);
              small.vx = dir * PHYS.knockVX * 0.7;
              small.vy = -PHYS.knockVY * 0.55;
              small.onGround = false;
              small.y -= 4;
              small.stunT = GROW_STUN;
              small.knockDir = dir;
              small.kickT = -1;
              small.superKick = false;
              this.onEvent('ram', { x: small.x, y: small.y, idx: ps.indexOf(small), by: ps.indexOf(big) });
            }
          }
          a.x -= nx * o * wa; a.y -= ny * o * wa;
          c.x += nx * o * wc; c.y += ny * o * wc;
          const rv = (c.vx - a.vx) * nx + (c.vy - a.vy) * ny;
          if (rv < 0) {
            const j2 = rv * 0.5;
            a.vx += j2 * nx; a.vy += j2 * ny;
            c.vx -= j2 * nx; c.vy -= j2 * ny;
          }
          // stání na hlavě jiného hráče
          if (ny > 0.6) { if (a.vy > c.vy) a.vy = c.vy; a.onGround = true; }
          else if (ny < -0.6) { if (c.vy > a.vy) c.vy = a.vy; c.onGround = true; }
          this.clampPlayer(a);
          this.clampPlayer(c);
        }
      }
    }
  }

  moveBall(dt) {
    const b = this.ball;
    if (b.carryBy >= 0) {
      // Marsal drží míč nad hlavou
      const p = this.players[b.carryBy];
      if (!p) {
        b.carryBy = -1;
      } else {
        b.x = clamp(p.x + p.dir * 8, b.r, W - b.r);
        b.y = Math.max(b.r, p.y - p.R - b.r - 8);
        b.vx = b.vy = 0;
        b.rot += dt * 6;
        b.carryT -= dt;
        if (b.carryT <= 0) this.launchBasket();
        return;
      }
    }
    if (b.basketT > 0) b.basketT = Math.max(0, b.basketT - dt);
    if (b.ignoreT > 0) b.ignoreT = Math.max(0, b.ignoreT - dt);
    if (b.flyT > 0) b.flyT = Math.max(0, b.flyT - dt);
    const py0 = b.y;
    b.vy += PHYS.ballGravity * dt;
    if (b.basketT <= 0 && b.flyT <= 0) {
      const drag = 1 - PHYS.airDrag * dt;
      b.vx *= drag;
      b.vy *= drag;
    }
    if (b.superT > 0) b.superT = Math.max(0, b.superT - dt);
    const cap = b.basketT > 0 ? 4000 : b.superT > 0 ? PHYS.superSpeed * 1.05 : PHYS.ballMaxSpeed;
    const sp = Math.hypot(b.vx, b.vy);
    if (sp > cap) {
      const k = cap / sp;
      b.vx *= k;
      b.vy *= k;
    }
    b.x += b.vx * dt;
    b.y += b.vy * dt;
    b.rot += (b.vx / b.r) * dt;
    // průlet košem
    if (b.basketT > 0 && !b.swished && py0 < BASKET_Y && b.y >= BASKET_Y) {
      const hx = hoopX(b.basketSide);
      if (Math.abs(b.x - hx) < RIM_HALF) {
        b.swished = true;
        b.vx *= 0.2;
        this.onEvent('swish', { x: hx, y: BASKET_Y, team: b.basketSide });
      }
    }
    this.ballWorld(dt);
  }

  ballWorld(dt) {
    const b = this.ball, r = b.r;
    if (b.y + r > GROUND_Y) {
      b.y = GROUND_Y - r;
      if (b.vy > 0) {
        const imp = b.vy;
        if (b.basketT > 0) {
          b.basketT = 0;
          this.onEvent('unbasket', { x: b.x, y: b.y });
        }
        b.vy = imp > 90 ? -imp * PHYS.ballBounce : 0;
        if (imp > 90) b.vx *= PHYS.groundGrip;
        if (imp > 240) this.onEvent('bounce', { x: b.x, impact: imp });
      }
      b.vx *= 1 - PHYS.rollFriction * dt;
    }
    if (b.y - r < 0) {
      b.y = r;
      if (b.vy < 0) b.vy = -b.vy * 0.7;
    }
    if (b.x - r < 0) {
      b.x = r;
      if (b.vx < 0) b.vx = -b.vx * PHYS.wallBounce;
    } else if (b.x + r > W) {
      b.x = W - r;
      if (b.vx > 0) b.vx = -b.vx * PHYS.wallBounce;
    }
    for (let side = 0; side < 2; side++) this.hoopWorld(b, side, dt);
  }

  // Míč proti koši: deska se stojanem (pevný blok u stěny), dva body obroučky
  // a víko, když je koš zablokovaný (hermelín, led).
  hoopWorld(b, side, dt) {
    const s = side === 0 ? 1 : -1, hx = hoopX(side);
    // daleko od koše – nic
    if (Math.abs(b.x - hx) > RIM_HALF + HOOP_X + b.r || b.y + b.r < BOARD_TOP - 4) return;
    const face = BOARD_X + BOARD_T;
    const x0 = side === 0 ? 0 : W - face, x1 = side === 0 ? face : W;
    const hit = collideBallRect(b, x0, BOARD_TOP, x1, GROUND_Y + 40, 0.62);
    if (hit) {
      if (hit.impact > 160) this.onEvent('post', { x: b.x, y: b.y, impact: hit.impact });
      // míč nesmí zůstat ležet nahoře na desce
      if (hit.ny < -0.7) b.vx += s * 900 * dt;
    }
    // Trojka (Marsal) letí obroučkou čistě
    if (b.basketT > 0 && side === b.basketSide) return;
    if (this.blocks[side] > 0) {
      const lid = collideBallRect(b, hx - RIM_HALF - RIM_R, HOOP_Y - RIM_R - 4, hx + RIM_HALF + RIM_R, HOOP_Y + RIM_R, 0.5);
      if (lid) {
        if (lid.ny < -0.7) b.vx += s * 900 * dt;
        if (lid.impact > 150) this.onEvent('blockhit', { team: side, x: hx, y: HOOP_Y, impact: lid.impact, kind: this.blockKind[side] });
      }
      return;
    }
    for (let k = -1; k <= 1; k += 2) {
      const rx = hx + k * RIM_HALF;
      const rh = collideBallCircle(b, rx, HOOP_Y, RIM_R, 0, 0, 0.5, 0);
      if (!rh) continue;
      if (rh.impact > 140) this.onEvent('post', { x: rx, y: HOOP_Y, impact: rh.impact });
      // míč ležící na obroučce sklouzne (dovnitř nebo ven podle strany)
      if (rh.ny < -0.85 && Math.abs(b.vx) < 120) b.vx += (b.x >= rx ? 1 : -1) * 700 * dt;
    }
  }

  // Vrací true, když se hráč míče dotkl.
  ballVsPlayer(p) {
    const b = this.ball;
    let touch = false;
    // superstřela soupeře srazí a letí dál
    if (b.superT > 0 && b.superBy >= 0 && this.players[b.superBy] && this.players[b.superBy].team !== p.team) {
      for (const [cx, cy, cr] of [[p.x, p.y, p.R], [p.x - p.dir, p.y + p.R + PHYS.bodyOff, PHYS.bodyR]]) {
        const dx = p.x - b.x, rr = cr + b.r + 16; // ohnivá stopa zasáhne i kousek vedle
        if ((b.x - cx) ** 2 + (b.y - cy) ** 2 >= rr * rr) continue;
        if (p.stunT > 0) break; // už letí
        const dir = Math.sign(b.vx) || (dx > 0 ? 1 : -1);
        if (p.primeT > 0) {
          // JENDA PRIME superstřelu ustojí, jen ho to posune
          p.vx = dir * 260;
          b.vx *= -0.45;
          b.vy *= 0.5;
          b.superT = 0;
          this.onEvent('head', { x: b.x, y: b.y, impact: 600 });
          return true;
        }
        // odstřelit pořádně dozadu a nahoru, hráč se ve vzduchu točí
        p.vx = dir * PHYS.knockVX;
        p.vy = -PHYS.knockVY;
        p.onGround = false;
        p.x += dir * 8;
        p.y -= 6;
        p.stunT = PHYS.stunTime;
        p.knockDir = dir;
        p.kickT = -1;
        p.superKick = false;
        // míč letí dál a může odstřelit i dalšího
        b.vx *= 0.86;
        b.vy *= 0.86;
        this.onEvent('knock', { x: p.x, y: p.y, idx: this.players.indexOf(p), dir });
        return true;
      }
    }
    // 1) kop – kopačka ve švihu
    if (p.kickT >= 0 && !p.kickHit && p.kickT / PHYS.kickDur <= PHYS.kickWindow) {
      const s = p.kickS();
      const f = p.footAt(s, this._f);
      const dx = b.x - f.x, dy = b.y - f.y, rr = PHYS.footR + PHYS.kickReach + b.r;
      // shovívavý zásah: kopačka, nebo míč kousek před hráčem (od brady k trávníku)
      if (dx * dx + dy * dy < rr * rr || this.inHandZone(p, b)) {
        this.doKick(p);
        touch = true;
      }
    }
    // 2) hlava
    const s0 = b.speed;
    const hit = collideBallCircle(b, p.x, p.y, p.R, p.vx, p.vy, PHYS.headBounce, PHYS.headMinOut);
    if (hit) {
      b.lastTouch = p;
      b.lastHow = 'head';
      touch = true;
      if (hit.ny < -0.25) b.vx += p.dir * PHYS.headerPush * (p.primeT > 0 ? 3 : 1);
      // Míč sevřený mezi dvěma hlavami nesmí nabírat rychlost donekonečna.
      const cap = Math.max(s0, PHYS.headMaxSpeed * (p.primeT > 0 ? 1.3 : 1)), s1 = b.speed;
      if (s1 > cap) {
        b.vx *= cap / s1;
        b.vy *= cap / s1;
      }
      if (hit.impact > 140) this.onEvent('head', { x: b.x - hit.nx * b.r, y: b.y - hit.ny * b.r, impact: hit.impact });
    }
    // 3) tělo a kopačka v klidu jsou pevné překážky (vedení míče)
    if (collideBallCircle(b, p.x - p.dir, p.y + p.R + PHYS.bodyOff, PHYS.bodyR, p.vx, p.vy, 0.4, 50)) {
      b.lastTouch = p;
      touch = true;
    }
    if (p.kickT < 0) {
      const f = p.footAt(0, this._f);
      if (collideBallCircle(b, f.x, f.y, PHYS.footR, p.vx, p.vy, 0.45, 60)) {
        b.lastTouch = p;
        touch = true;
      }
    }
    return touch;
  }

  doKick(p) {
    const b = this.ball;
    p.superCharge = Math.min(1, p.superCharge + 0.06);
    p.kickHit = true;
    const side = 1 - p.team, hx = hoopX(side);
    // Smeč: hráč ve výskoku u koše soupeře vrazí míč shora do obroučky.
    if (!p.onGround && Math.abs(p.x - hx) < 110 && p.y - p.R < HOOP_Y + 40 && !p.superKick) {
      b.x = hx;
      b.y = HOOP_Y - b.r - RIM_R - 4;
      b.vx = 0;
      b.vy = 700;
      b.flyT = 0;
      b.lastTouch = p;
      b.lastHow = 'dunk';
      b.fromX = p.x;
      b.ignoreP = p;
      b.ignoreT = 0.4;
      p.shootT = 0.4;
      p.vx *= 0.3;
      this.onEvent('kick', { x: b.x, y: b.y, dir: p.dir, power: 1.2 });
      this.onEvent('dunk', { idx: this.players.indexOf(p), side, x: hx, y: HOOP_Y });
      return;
    }
    const sup = p.superKick;
    p.superKick = false;
    this.throwBall(p, sup);
    if (sup) {
      b.superT = 1.4;
      b.superBy = this.players.indexOf(p);
      b.lastHow = 'super';
      this.onEvent('super', { x: b.x, y: b.y, dir: p.dir, idx: b.superBy });
    } else {
      this.onEvent('kick', { x: b.x, y: b.y, dir: p.dir, power: 1 });
    }
  }

  // Hod: míč z rukou letí obloukem do koše soupeře. Člověk míří trochu nepřesně
  // (čím dál, tím víc), počítač podle obtížnosti. Superhod letí plošeji a rychleji.
  throwBall(p, sup) {
    const b = this.ball, side = 1 - p.team, hx = hoopX(side);
    // míč do rukou nad hlavu (před obličej)
    b.x = clamp(p.x + p.dir * p.R * 0.55, b.r, W - b.r);
    b.y = Math.max(b.r, p.y - p.R - b.r + 4);
    const D = Math.abs(hx - b.x);
    const three = Math.abs(hx - p.x) >= THREE_D;
    let sig;
    if (p.isHuman) sig = 7 + 0.035 * D;
    else sig = (AI_LEVELS[this.level].err * 0.5 + 4) * (0.5 + D / 800);
    if (three) sig *= 1.45;
    if (p.primeT > 0) sig *= 0.6;
    if (sup) sig *= 0.9;
    const err = (rand(-1, 1) + rand(-1, 1)) * 0.5 * sig * 1.7;
    const tx = hx + err, ty = HOOP_Y - 4;
    const g = PHYS.ballGravity;
    // vrchol oblouku nad obroučkou, aby míč padal do koše shora
    const lift = sup ? 55 + 0.06 * D : 70 + 0.22 * D;
    const apex = Math.max(b.r + 4, Math.min(b.y, ty) - lift);
    const up = b.y - apex, down = ty - apex;
    const t1 = Math.sqrt((2 * up) / g), t2 = Math.sqrt((2 * down) / g);
    b.vy = -Math.sqrt(2 * g * up);
    b.vx = (tx - b.x) / (t1 + t2);
    b.flyT = t1 + t2 + 0.15;
    b.ignoreP = p;
    b.ignoreT = 0.22;
    b.lastTouch = p;
    b.lastHow = 'throw';
    b.fromX = p.x;
    p.shootT = 0.35;
  }

  // Míč je v dosahu rukou: od palubovky až kousek nad hlavu, před hráčem (i těsně za ním).
  inHandZone(p, b) {
    const fx = (b.x - p.x) * p.dir;
    return fx > -p.R * 0.5 && fx < p.R + 62 * PS && b.y > p.y - p.R * 1.6 && b.y < GROUND_Y;
  }

  // Míč je kousek před hráčem a blíží se (hod má smysl chvilku počkat).
  ballComing(p) {
    const b = this.ball;
    const fx = (b.x - p.x) * p.dir;
    if (fx < p.R + 62 * PS || fx > p.R + 230 * PS) return false;
    if (b.y < p.y - p.R * 1.8) return false;
    return (b.vx - p.vx) * p.dir < -40;
  }

  // Míč zaklíněný mezi hráčem a trávníkem/stěnou – ustoupí hráč.
  settleBall() {
    const b = this.ball, r = b.r;
    if (b.y + r > GROUND_Y) b.y = GROUND_Y - r;
    if (b.y < r) b.y = r;
    if (b.x < r) b.x = r;
    else if (b.x > W - r) b.x = W - r;
    for (const p of this.players) {
      // hlava, potom tělo
      for (let part = 0; part < 2; part++) {
        const cx = part ? p.x - p.dir : p.x, cy = part ? p.y + p.R + PHYS.bodyOff : p.y;
        const rr = (part ? PHYS.bodyR : p.R) + r - 0.5;
        const dx = b.x - cx, dy = b.y - cy;
        const d2 = dx * dx + dy * dy;
        if (d2 >= rr * rr) continue;
        const d = Math.sqrt(d2) || 0.001, o = rr - d, nx = dx / d, ny = dy / d;
        p.x -= nx * o;
        p.y -= ny * o;
        if (ny > 0.3) {
        // hráč stojí na míči – míč vyklouzne do strany
        if (p.vy > 0) p.vy = 0;
        p.onGround = true;
          b.vx += (Math.abs(dx) > 2 ? Math.sign(dx) : Math.random() < 0.5 ? -1 : 1) * 40;
        }
        this.clampPlayer(p);
      }
    }
  }

  // Koš: střed míče projde výšku obroučky shora dolů mezi jejími okraji.
  checkGoal(py) {
    const b = this.ball;
    for (let side = 0; side < 2; side++) {
      const hx = hoopX(side);
      if (b.scoredSide === side) {
        if (b.y < HOOP_Y - 60 || Math.abs(b.x - hx) > RIM_HALF + 60 || b.y > GROUND_Y - b.r - 2) b.scoredSide = -1;
        continue;
      }
      if (!(py < HOOP_Y && b.y >= HOOP_Y && Math.abs(b.x - hx) < RIM_HALF - RIM_R)) continue;
      if (this.blocks[side] > 0) continue;
      b.scoredSide = side;
      this.score_(1 - side, side);
      return;
    }
  }

  score_(team, side) {
    const b = this.ball;
    const pts = pointsFor(side, b.fromX, b.lastHow);
    this.goalTeam = team;
    this.celebrate = team;
    this.score[team] += pts;
    const s = b.lastTouch;
    if (s && s.team === team) {
      s.celeb = Math.random() < 0.75 ? 'slide' : 'plane';
      s.celebT = 0;
      s.celebDir = -s.dir; // k vlastním fanouškům
      s.face = s.celebDir;
    }
    this.onEvent('goal', { team, pts, scorer: s, scorerIdx: s ? this.players.indexOf(s) : -1, own: !!s && s.team !== team, how: b.lastHow });
  }
}
