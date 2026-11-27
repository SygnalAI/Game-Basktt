'use strict';
/*
 * Trestné hody pohledem za střelcem: před ním koš s deskou v perspektivě.
 * Scéna se kreslí v souřadnicích obrazovky (1280 × 720, viditelná část podle
 * Renderer.view). Zaměřovač: u = -1 … 1 vodorovně (0 = střed obroučky),
 * v = 0 … 1 svisle (0,5 = výška obroučky).
 */

const PS3 = {
  goalY: 400,      // brankové čáry na obrazovce
  halfW: 292,      // polovina šířky brány
  height: 182,     // výška brány
  back: 0.86,      // zadní rám sítě (zmenšení k úběžníku)
  vpY: 150,        // úběžník
  spotY: 585,      // značka penalty
  flight: 0.62,    // jak dlouho letí míč k bráně (s)
};
const KEEPER_KIT = { color: '#a3e635', dark: '#4d7c0f', light: '#ecfccb', num: '#1f2a10' };
// Koš při trestném hodu (na obrazovce).
const FT = {
  rimY: 262,     // výška obroučky
  rimR: 64,      // poloměr obroučky (vodorovně)
  rimH: 15,      // poloměr obroučky (svisle, perspektiva)
  boardTop: 118, // deska
  boardBot: 292,
  boardHW: 150,
  halfW: 110,    // zaměřovač: u = 1 je tolik px od středu
  height: 130,   //             v = 0 … 1 je tolik px na výšku
  flight: 0.9,   // jak dlouho letí míč ke koši (s)
  wobble: 3,     // chvění zaměřovače (násobek penaltového)
};
// Výsledek trestného hodu podle místa, kam míč doletí: 'in' koš, 'rim' obroučka, 'miss' vedle.
function ftResult(u, v) {
  const dx = Math.abs(u * FT.halfW), dy = Math.abs((v - 0.5) * FT.height);
  if (dx <= 40 && dy <= 24) return 'in';
  if (dx <= 70 && dy <= 46) return 'rim';
  return 'miss';
}
// Bod zaměřovače na obrazovce.
function ftPt(cx, u, v) {
  return { x: cx + u * FT.halfW, y: FT.rimY - (v - 0.5) * FT.height };
}

const PenScene = {
  bg: null,
  bgKey: '',

  // Bod v rovině brány → obrazovka.
  goalPt(cx, u, v) {
    return { x: cx + u * PS3.halfW, y: PS3.goalY - v * PS3.height };
  },
  backPt(cx, u, v) {
    const p = this.goalPt(cx, u, v);
    return { x: cx + (p.x - cx) * PS3.back, y: PS3.vpY + (p.y - PS3.vpY) * PS3.back + 6 };
  },

  /* ---- pozadí: tribuny, tabule, trávník (předkreslené) ---- */

  buildBg(view, teams, scale) {
    const key = [view.x0, view.x1, view.y0, view.y1, teams[0].color, teams[1].color, scale].join('|');
    if (this.bg && this.bgKey === key) return;
    this.bgKey = key;
    const w = Math.ceil((view.x1 - view.x0) * scale), h = Math.ceil((view.y1 - view.y0) * scale);
    const c = this.bg || (this.bg = document.createElement('canvas'));
    c.width = Math.max(1, w);
    c.height = Math.max(1, h);
    const x = c.getContext('2d');
    x.setTransform(scale, 0, 0, scale, -view.x0 * scale, -view.y0 * scale);
    const L = view.x0, R = view.x1, cx = (L + R) / 2;
    // noční obloha a střecha
    const sky = x.createLinearGradient(0, view.y0, 0, 300);
    sky.addColorStop(0, '#050a18');
    sky.addColorStop(1, '#13203b');
    x.fillStyle = sky;
    x.fillRect(L, view.y0, R - L, 320);
    // světla na střeše
    for (let i = 0; i < 9; i++) {
      const lx = L + ((i + 0.5) / 9) * (R - L), ly = view.y0 + 34;
      const g = x.createRadialGradient(lx, ly, 2, lx, ly, 70);
      g.addColorStop(0, 'rgba(255,255,240,.9)');
      g.addColorStop(0.15, 'rgba(255,255,230,.35)');
      g.addColorStop(1, 'rgba(255,255,230,0)');
      x.fillStyle = g;
      x.fillRect(lx - 70, ly - 70, 140, 140);
    }
    // tribuny: řady fanoušků, vlevo barvy týmu vlevo, vpravo týmu vpravo
    const rng = mulberry32(11);
    const top = view.y0 + 70, bottom = 298;
    x.fillStyle = '#0d1528';
    x.fillRect(L, top - 8, R - L, bottom - top + 12);
    const rows = 12;
    const skins = ['#f3c99b', '#e0ac69', '#c68642', '#8d5524', '#f8d8c0'];
    for (let r = 0; r < rows; r++) {
      const y = top + ((r + 1) / rows) * (bottom - top);
      const size = 3 + (r / rows) * 3.2, sp = 9 + (r / rows) * 5;
      for (let fx = L - 5 + rng() * sp; fx < R + 5; fx += sp * (0.85 + rng() * 0.35)) {
        if (rng() < 0.05) continue;
        const T = fx < cx ? teams[0] : teams[1];
        const q = rng();
        x.fillStyle = q < 0.78 ? pick2(rng, [T.color, shade(T.color, -0.2), shade(T.color, 0.25)]) : pick2(rng, ['#e9edf2', '#2b3445', '#ffc93c']);
        rrect(x, fx - size, y - size * 1.6, size * 2, size * 1.6, size * 0.5);
        x.fill();
        x.fillStyle = pick2(rng, skins);
        circle(x, fx, y - size * 2.1, size * 0.75);
        x.fill();
        if (q > 0.97) {
          x.fillStyle = T.color;
          x.fillRect(fx, y - size * 5, size * 2.6, size * 1.5);
        }
      }
    }
    const shadeG = x.createLinearGradient(0, top, 0, bottom);
    shadeG.addColorStop(0, 'rgba(4,8,18,.6)');
    shadeG.addColorStop(1, 'rgba(4,8,18,0)');
    x.fillStyle = shadeG;
    x.fillRect(L, top - 8, R - L, bottom - top + 12);
    // reklamní tabule za bránou
    const by = 298, bh = 34, bw = 210;
    const ads = [SPONSORS[0], { t: 'BASKET67', bg: '#0d1526', fg: '#ffc93c' }, SPONSORS[1], ADS[3], SPONSORS[0], ADS[1], SPONSORS[1]];
    let k = 0;
    x.textAlign = 'center';
    x.textBaseline = 'middle';
    for (let bx = cx - bw * 3.5 - Math.ceil((cx - bw * 3.5 - L) / bw) * bw; bx < R; bx += bw, k++) {
      const a = ads[((k % ads.length) + ads.length) % ads.length];
      x.fillStyle = a.bg;
      x.fillRect(bx, by, bw - 3, bh);
      x.fillStyle = a.fg;
      x.font = `24px ${FONT_D}`;
      x.fillText(a.t, bx + bw / 2, by + bh / 2 + 2);
    }
    // palubovka v perspektivě
    const gTop = by + bh;
    const wood = x.createLinearGradient(0, gTop, 0, view.y1);
    wood.addColorStop(0, '#9c6633');
    wood.addColorStop(1, '#d99d60');
    x.fillStyle = wood;
    x.fillRect(L, gTop, R - L, view.y1 - gTop);
    let yy = gTop, band = 6;
    for (let i = 0; yy < view.y1; i++) {
      x.fillStyle = i % 2 ? 'rgba(70,35,10,.08)' : 'rgba(255,220,170,.05)';
      x.fillRect(L, yy, R - L, band);
      x.fillStyle = 'rgba(60,30,8,.2)';
      x.fillRect(L, yy, R - L, 1);
      yy += band;
      band *= 1.18;
    }
    // vymalované území, čára trestného hodu
    const pers = (px, py) => cx + (px - cx) * (1 + (py - PS3.goalY) * 0.0042);
    const ftY = PS3.spotY + 30;
    x.fillStyle = 'rgba(28,62,140,.6)';
    x.beginPath();
    x.moveTo(cx - 180, PS3.goalY);
    x.lineTo(cx + 180, PS3.goalY);
    x.lineTo(pers(cx + 180, ftY), ftY);
    x.lineTo(pers(cx - 180, ftY), ftY);
    x.closePath();
    x.fill();
    x.strokeStyle = 'rgba(255,255,255,.85)';
    x.lineWidth = 3;
    x.stroke();
    x.beginPath();
    x.moveTo(L, PS3.goalY);
    x.lineTo(R, PS3.goalY);
    x.stroke();
  },

  /* ---- koš ---- */

  // Stojan, deska a zadní půlka obroučky (za míčem).
  drawHoopBack(ctx, cx) {
    // sloup a rameno
    ctx.fillStyle = '#21355e';
    ctx.fillRect(cx - 16, FT.boardBot - 10, 32, PS3.goalY - FT.boardBot + 10);
    ctx.fillStyle = '#3a5590';
    ctx.fillRect(cx - 12, FT.boardBot - 10, 6, PS3.goalY - FT.boardBot + 10);
    ctx.fillStyle = 'rgba(0,0,0,.25)';
    oval(ctx, cx, PS3.goalY + 2, 70, 9);
    ctx.fill();
    // deska
    ctx.fillStyle = 'rgba(230,240,255,.88)';
    ctx.strokeStyle = '#1b2232';
    ctx.lineWidth = 4;
    rrect(ctx, cx - FT.boardHW, FT.boardTop, FT.boardHW * 2, FT.boardBot - FT.boardTop, 8);
    ctx.fill();
    ctx.stroke();
    ctx.strokeStyle = '#ff5a1f';
    ctx.lineWidth = 5;
    ctx.strokeRect(cx - 52, FT.rimY - 70, 104, 76);
    // držák
    ctx.fillStyle = '#8c95a5';
    ctx.fillRect(cx - 10, FT.rimY - 6, 20, 14);
    ctx.strokeStyle = '#c2461a';
    ctx.lineWidth = 6;
    ctx.beginPath();
    ctx.ellipse(cx, FT.rimY, FT.rimR, FT.rimH, 0, Math.PI, TAU);
    ctx.stroke();
  },

  // Síťka a přední půlka obroučky (před míčem, který propadá košem).
  drawHoopFront(ctx, cx, ripple) {
    const A = ripple ? ripple.amp * Math.exp(-ripple.t * 3) : 0;
    const pull = ripple ? Math.max(0, Math.sin(ripple.t * 9)) * A * 12 : 0;
    const depth = 92 + pull;
    ctx.strokeStyle = 'rgba(255,255,255,.9)';
    ctx.lineWidth = 2.2;
    const N = 10;
    for (let i = 0; i <= N; i++) {
      const a = Math.PI * (i / N), xt = cx - Math.cos(a) * FT.rimR, yt = FT.rimY + Math.sin(a) * FT.rimH;
      const xb = cx + (xt - cx) * 0.55 + (ripple ? Math.sin(ripple.t * 20 + i) * A * 3 : 0);
      ctx.beginPath();
      ctx.moveTo(xt, yt);
      ctx.quadraticCurveTo(cx + (xt - cx) * 0.8, FT.rimY + depth * 0.5, xb, FT.rimY + depth);
      ctx.stroke();
    }
    for (let j = 1; j <= 3; j++) {
      const k = j / 3.3;
      ctx.beginPath();
      ctx.ellipse(cx, FT.rimY + depth * k, FT.rimR * (1 - 0.45 * k), FT.rimH * (1 - 0.3 * k), 0, 0, Math.PI);
      ctx.stroke();
    }
    ctx.strokeStyle = '#ff6a26';
    ctx.lineWidth = 7;
    ctx.beginPath();
    ctx.ellipse(cx, FT.rimY, FT.rimR, FT.rimH, 0, 0, Math.PI);
    ctx.stroke();
  },

  /* ---- míč ---- */

  drawBall(ctx, x, y, r, rot, alpha = 1) {
    ctx.save();
    ctx.globalAlpha = alpha;
    Renderer.drawBasketball(ctx, { x, y, r, rot });
    ctx.restore();
  },

  // Kde je míč v čase ft (od hodu) – podle výsledku.
  ballAt(P, cx, ft) {
    const sx = cx - 10, sy = PS3.spotY - 18;
    const hold = { x: sx + 4, y: sy - 86, r: 21, a: 1 };
    if (ft === null || ft < 0) return hold;
    const E = ftPt(cx, P.su, P.sv);
    const FL = FT.flight;
    const k = Math.min(1, ft / FL);
    const at = { x: lerp(hold.x, E.x, k), y: lerp(hold.y, E.y, k) - Math.sin(Math.PI * k) * 190, r: lerp(21, 12, k), a: 1 };
    if (ft <= FL || !P.res) return at;
    const t = ft - FL;
    if (P.res === 'goal') {
      // propadne košem a síťkou
      return { x: lerp(E.x, cx, Math.min(1, t / 0.2)), y: E.y + 260 * t + 500 * t * t, r: 12, a: Math.max(0, 1 - Math.max(0, t - 0.45) * 3) };
    }
    if (P.res === 'post') {
      // odrazí se od obroučky do strany
      const side = Math.sign(P.su) || 1;
      return { x: E.x + side * 260 * t, y: Math.min(PS3.goalY + 40, E.y - 300 * t + 900 * t * t), r: 12 + t * 6, a: Math.max(0, 1 - t * 0.8) };
    }
    // vedle: letí dál
    const k2 = 1 + t / FL;
    return { x: lerp(hold.x, E.x, k2), y: lerp(hold.y, E.y, k2) + 400 * t * t, r: Math.max(6, lerp(21, 12, k2)), a: Math.max(0, 1 - t * 1.6) };
  },

  /* ---- postavy zepředu a zezadu ---- */

  hairKind(L) {
    if (['longhair', 'long', 'ponytail'].includes(L.hair)) return 'long';
    if (['curlyshort', 'curlytop', 'wavyshort', 'wavy'].includes(L.hair)) return 'curly';
    if (L.hair === 'buzz' || L.hair === 'receding') return 'short';
    return 'mid';
  },

  limb(ctx, x0, y0, x1, y1, w, col) {
    ctx.lineCap = 'round';
    ctx.strokeStyle = OUTLINE;
    ctx.lineWidth = w + 3;
    line(ctx, x0, y0, x1, y1);
    ctx.strokeStyle = col;
    ctx.lineWidth = w;
    line(ctx, x0, y0, x1, y1);
  },

  // Brankář zepředu. Počátek = střed hlavy, nohy v y = 86.
  drawFront(ctx, L, kit, o) {
    const R = 40, hk = this.hairKind(L);
    const arms = o.arms || 0; // 0 dolů, 1 nahoru do stran
    // dlouhé vlasy za hlavou
    if (hk === 'long') {
      ctx.fillStyle = L.hairColor;
      ctx.strokeStyle = L.hairDark;
      ctx.lineWidth = 2.4;
      ctx.beginPath();
      ctx.moveTo(-R - 2, -6);
      ctx.quadraticCurveTo(-R - 10, 40, -R + 4, 62);
      ctx.lineTo(R - 4, 62);
      ctx.quadraticCurveTo(R + 10, 40, R + 2, -6);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
    }
    // nohy a kopačky
    for (const s of [-1, 1]) {
      const fx = s * (11 + (o.spread || 0) * 10);
      this.limb(ctx, s * 9, 62, fx, 82, 8, L.skin);
      ctx.strokeStyle = '#f2f4f7';
      ctx.lineWidth = 8.5;
      line(ctx, s * 9 + (fx - s * 9) * 0.5, 72, fx, 81);
      ctx.fillStyle = '#1d2433';
      oval(ctx, fx + s * 2, 86, 9, 5);
      ctx.fill();
    }
    // trenky
    ctx.fillStyle = kit.dark;
    rrect(ctx, -21, 50, 42, 16, 5);
    ctx.fill();
    ctx.strokeStyle = OUTLINE;
    ctx.lineWidth = 2;
    ctx.stroke();
    // ruce s rukavicemi
    for (const s of [-1, 1]) {
      const a = lerp(0.35, 2.5, arms);
      const ex = s * (22 + Math.sin(a) * 26), ey = 33 + Math.cos(a) * 26;
      this.limb(ctx, s * 22, 33, ex, ey, 8, kit.color);
      ctx.fillStyle = '#ffffff';
      circle(ctx, ex, ey, 8.5);
      ctx.fill();
      ctx.strokeStyle = kit.dark;
      ctx.lineWidth = 2.4;
      ctx.stroke();
    }
    // dres
    ctx.fillStyle = kit.color;
    rrect(ctx, -23, 28, 46, 27, 9);
    ctx.fill();
    ctx.strokeStyle = OUTLINE;
    ctx.lineWidth = 2.2;
    ctx.stroke();
    ctx.fillStyle = kit.dark;
    ctx.fillRect(-23, 41, 46, 4);
    ctx.font = `800 12px ${FONT_U}`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = kit.num || '#ffffff';
    ctx.fillText('1', 9, 35);
    // hlava
    ctx.fillStyle = shade(L.skin, -0.14);
    rrect(ctx, -7, R - 16, 14, 16, 5);
    ctx.fill();
    ctx.fillStyle = L.skin;
    for (const s of [-1, 1]) {
      oval(ctx, s * (R - 1), 4, 6, 8);
      ctx.fill();
    }
    circle(ctx, 0, 0, R);
    ctx.fill();
    const sh = ctx.createRadialGradient(-12, -14, 4, 0, 0, R + 2);
    sh.addColorStop(0, 'rgba(255,255,255,.22)');
    sh.addColorStop(0.6, 'rgba(255,255,255,0)');
    sh.addColorStop(1, 'rgba(130,55,20,.22)');
    ctx.fillStyle = sh;
    circle(ctx, 0, 0, R);
    ctx.fill();
    ctx.strokeStyle = OUTLINE;
    ctx.lineWidth = 3;
    circle(ctx, 0, 0, R);
    ctx.stroke();
    // vlasy nahoře
    ctx.save();
    circle(ctx, 0, 0, R + 1);
    ctx.clip();
    ctx.fillStyle = L.hairColor;
    ctx.beginPath();
    const fr = hk === 'short' ? -26 : -16;
    ctx.moveTo(-R - 2, hk === 'long' ? 14 : fr + 6);
    if (hk === 'curly') {
      for (let i = 0; i <= 8; i++) {
        const x = -R + (i / 8) * 2 * R;
        ctx.quadraticCurveTo(x - 5, fr + 10, x, fr + (i % 2 ? 2 : 6));
      }
    } else {
      ctx.quadraticCurveTo(-18, fr + 10, 0, fr + 2);
      ctx.quadraticCurveTo(18, fr - 4, R + 2, fr + 8);
    }
    ctx.lineTo(R + 2, -R - 4);
    ctx.lineTo(-R - 2, -R - 4);
    ctx.closePath();
    ctx.fill();
    if (hk === 'long') {
      ctx.fillRect(-R - 2, -R, 8, R + 18);
      ctx.fillRect(R - 6, -R, 8, R + 18);
    }
    ctx.strokeStyle = L.hairLight;
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(-6, -R + 12, 20, 1.15 * Math.PI, 1.65 * Math.PI);
    ctx.stroke();
    ctx.restore();
    // obličej
    for (const s of [-1, 1]) {
      const ex = s * 14, ey = 0;
      ctx.fillStyle = '#ffffff';
      oval(ctx, ex, ey, 7, 8.5);
      ctx.fill();
      ctx.fillStyle = L.eyes;
      circle(ctx, ex + (o.look || 0) * 2, ey + 1, 5.2);
      ctx.fill();
      ctx.fillStyle = '#15110e';
      circle(ctx, ex + (o.look || 0) * 2, ey + 1, 2.6);
      ctx.fill();
      ctx.fillStyle = '#ffffff';
      circle(ctx, ex + 1.6 + (o.look || 0) * 2, ey - 1.6, 1.4);
      ctx.fill();
      ctx.strokeStyle = '#2c1a12';
      ctx.lineWidth = 2.2;
      ctx.beginPath();
      ctx.ellipse(ex, ey, 7.3, 8.8, 0, Math.PI * 1.1, Math.PI * 1.9);
      ctx.stroke();
      ctx.strokeStyle = L.brow;
      ctx.lineWidth = L.browW || 3;
      ctx.beginPath();
      const lift = o.mood > 0 ? -2 : o.tense ? 2 : 0;
      ctx.moveTo(ex - s * 8, -13 + lift);
      ctx.quadraticCurveTo(ex, -17 + lift, ex + s * 8, -13 + (o.tense ? 3 : 0));
      ctx.stroke();
    }
    ctx.fillStyle = L.girl ? 'rgba(255,100,120,.3)' : 'rgba(235,110,90,.16)';
    oval(ctx, -20, 12, 5, 3);
    ctx.fill();
    oval(ctx, 20, 12, 5, 3);
    ctx.fill();
    ctx.strokeStyle = shade(L.skin, -0.3);
    ctx.lineWidth = 1.8;
    ctx.beginPath();
    ctx.moveTo(-2, 9);
    ctx.quadraticCurveTo(0, 12, 3, 9);
    ctx.stroke();
    if (o.mood > 0 || o.open) {
      ctx.fillStyle = '#5a1a1c';
      oval(ctx, 0, 21, 7, o.mood > 0 ? 6 : 4.5);
      ctx.fill();
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(-5, 16, 10, 2);
    } else if (o.mood < 0) {
      ctx.strokeStyle = '#8a3a2c';
      ctx.lineWidth = 2.4;
      ctx.beginPath();
      ctx.arc(0, 27, 7, 1.2 * Math.PI, 1.8 * Math.PI);
      ctx.stroke();
    } else {
      ctx.strokeStyle = L.girl ? '#c23d5a' : '#8a3a2c';
      ctx.lineWidth = 2.4;
      ctx.beginPath();
      ctx.moveTo(-6, 20);
      ctx.quadraticCurveTo(0, 22, 6, 20);
      ctx.stroke();
    }
  },

  // Střelec zezadu. Počátek = střed hlavy, nohy v y = 86. kick 0..1 švih pravou nohou.
  drawBack(ctx, L, T, o) {
    const R = 40, hk = this.hairKind(L), kick = o.kick || 0;
    // nohy
    const swing = Math.sin(kick * Math.PI);
    for (const s of [-1, 1]) {
      const kickLeg = s === 1 && kick > 0;
      const fx = s * 11 + (kickLeg ? -swing * 6 : 0), fy = 82 - (kickLeg ? swing * 20 : 0);
      this.limb(ctx, s * 9, 62, fx, fy, 9, L.skin);
      ctx.strokeStyle = '#f2f4f7';
      ctx.lineWidth = 9.5;
      line(ctx, lerp(s * 9, fx, 0.5), lerp(62, fy, 0.5) + 4, fx, fy);
      ctx.fillStyle = '#1d2433';
      oval(ctx, fx, fy + 4, 8, 6);
      ctx.fill();
    }
    ctx.fillStyle = T.dark;
    rrect(ctx, -22, 50, 44, 16, 5);
    ctx.fill();
    ctx.strokeStyle = OUTLINE;
    ctx.lineWidth = 2;
    ctx.stroke();
    // ruce
    for (const s of [-1, 1]) {
      const a = o.throw !== undefined ? lerp(2.75, 2.2, o.throw) : kick > 0 ? 0.9 + swing * 0.5 : 0.25;
      this.limb(ctx, s * 22, 33, s * (22 + Math.sin(a) * 24), 33 + Math.cos(a) * 24, 8, L.skin);
      this.limb(ctx, s * 22, 33, s * (22 + Math.sin(a) * 9), 33 + Math.cos(a) * 9, 9, T.color);
    }
    // dres se jménem a číslem na zádech
    ctx.fillStyle = T.color;
    rrect(ctx, -24, 27, 48, 28, 9);
    ctx.fill();
    ctx.strokeStyle = OUTLINE;
    ctx.lineWidth = 2.2;
    ctx.stroke();
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.font = `800 8px ${FONT_U}`;
    ctx.fillStyle = T.num || '#ffffff';
    ctx.fillText(L.name.toUpperCase(), 0, 33);
    ctx.font = `800 17px ${FONT_U}`;
    ctx.lineWidth = 3;
    ctx.strokeStyle = T.light && T.num ? T.light : T.dark;
    ctx.strokeText(String(L.num), 0, 45);
    ctx.fillText(String(L.num), 0, 45);
    // hlava zezadu
    ctx.fillStyle = shade(L.skin, -0.14);
    rrect(ctx, -8, R - 16, 16, 16, 5);
    ctx.fill();
    ctx.fillStyle = L.skin;
    for (const s of [-1, 1]) {
      oval(ctx, s * (R - 1), 6, 6, 8);
      ctx.fill();
    }
    circle(ctx, 0, 0, R);
    ctx.fill();
    ctx.strokeStyle = OUTLINE;
    ctx.lineWidth = 3;
    ctx.stroke();
    ctx.save();
    circle(ctx, 0, 0, R + 1);
    ctx.clip();
    ctx.fillStyle = hk === 'short' ? hexA(L.hairColor, 0.85) : L.hairColor;
    const nape = hk === 'long' ? R + 4 : hk === 'short' ? 16 : 22;
    ctx.fillRect(-R - 2, -R - 2, 2 * R + 4, R + nape);
    ctx.restore();
    // dlouhé vlasy na záda
    if (hk === 'long') {
      ctx.fillStyle = L.hairColor;
      ctx.strokeStyle = L.hairDark;
      ctx.lineWidth = 2.4;
      ctx.beginPath();
      ctx.moveTo(-R + 4, 10);
      ctx.quadraticCurveTo(-R + 2, 50, -24, 64);
      ctx.quadraticCurveTo(0, 70, 24, 64);
      ctx.quadraticCurveTo(R - 2, 50, R - 4, 10);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
    }
    // kudrny / pramínky
    ctx.strokeStyle = L.hairLight;
    ctx.lineWidth = 2;
    if (hk === 'curly') {
      for (let i = 0; i < 7; i++) {
        ctx.beginPath();
        ctx.arc(-26 + i * 9, -20 + (i % 2) * 8, 5, Math.PI, TAU);
        ctx.stroke();
      }
    } else {
      ctx.beginPath();
      ctx.arc(0, -10, 26, 1.2 * Math.PI, 1.8 * Math.PI);
      ctx.stroke();
    }
    ctx.strokeStyle = OUTLINE;
    ctx.lineWidth = 3;
    circle(ctx, 0, 0, R);
    ctx.stroke();
  },

  /* ---- celá scéna ---- */

  draw(ctx, g, now) {
    const m = g.match, P = g.pen, v = Renderer.view, cx = (v.x0 + v.x1) / 2;
    const sh = m.players[P.shooter];
    if (!sh) return;
    this.buildBg(v, m.teams, Math.min(2, Renderer.scale));
    ctx.drawImage(this.bg, v.x0, v.y0, v.x1 - v.x0, v.y1 - v.y0);
    const ft = P.ft;
    this.drawHoopBack(ctx, cx);
    const ball = this.ballAt(P, cx, ft);
    const rot = (ft || 0) * 9;
    // míč, který propadá košem, je mezi zadní a přední obroučkou
    const inside = P.res === 'goal' && ft > FT.flight;
    if (inside) this.drawBall(ctx, ball.x, ball.y, ball.r, rot, ball.a);
    const ripple = inside ? { t: ft - FT.flight, amp: 1.4 } : null;
    this.drawHoopFront(ctx, cx, ripple);
    // střelec zezadu, nad hlavou drží míč
    const thr = ft === null || ft < 0 ? 0 : clamp(ft / 0.25, 0, 1);
    const ss = 1.42, sx = cx - 10, sy = PS3.spotY - 18;
    ctx.fillStyle = 'rgba(0,0,0,.25)';
    oval(ctx, sx, sy + 86 * ss * 0.98, 40 * ss, 9 * ss);
    ctx.fill();
    ctx.save();
    ctx.translate(sx, sy);
    ctx.scale(ss, ss);
    this.drawBack(ctx, sh.look, m.teams[sh.team], { kick: 0, throw: thr });
    ctx.restore();
    if (!inside) this.drawBall(ctx, ball.x, ball.y, ball.r, rot, ball.a);
    // zaměřovač (jen pro střelce na tomto zařízení)
    if (P.phase === 'aim' && g.myPlayer && m.players.indexOf(g.myPlayer()) === P.shooter && typeof P.ax === 'number') {
      const w = ftWobble(P.aimT || 0);
      const au = P.ax + w.u, av = P.ay + w.v;
      const pt = ftPt(cx, au, av);
      const res = ftResult(au, av);
      const col = res === 'in' ? '#5fe36b' : res === 'rim' ? '#ffd23f' : '#ff5a4f';
      ctx.save();
      ctx.strokeStyle = col;
      ctx.lineWidth = 4;
      circle(ctx, pt.x, pt.y, 16 + Math.sin(now * 0.02) * 1.5);
      ctx.stroke();
      ctx.lineWidth = 3;
      line(ctx, pt.x - 26, pt.y, pt.x - 9, pt.y);
      line(ctx, pt.x + 9, pt.y, pt.x + 26, pt.y);
      line(ctx, pt.x, pt.y - 26, pt.x, pt.y - 9);
      line(ctx, pt.x, pt.y + 9, pt.x, pt.y + 26);
      ctx.fillStyle = col;
      circle(ctx, pt.x, pt.y, 4);
      ctx.fill();
      // odpočet
      const left = Math.max(0, PEN_AIM_TIME - (P.aimT || 0));
      ctx.font = `800 22px ${FONT_U}`;
      ctx.textAlign = 'center';
      ctx.fillStyle = left < 2 ? '#ff6b62' : '#ffffff';
      ctx.fillText(String(Math.ceil(left)), pt.x, pt.y - 34);
      ctx.restore();
    }
  },
};

// Chvění zaměřovače (aby trefit roh nebyla jistota).
function penWobble(t) {
  const k = 0.6 + Math.min(1, t / 4) * 0.6;
  return { u: (Math.sin(t * 2.3) * 0.05 + Math.sin(t * 3.9 + 1) * 0.035) * k, v: (Math.cos(t * 2.7) * 0.045 + Math.sin(t * 4.3) * 0.02) * k };
}
const PEN_AIM_TIME = 6; // po tolika sekundách se vystřelí samo
// Chvění zaměřovače při trestném hodu (větší než u penalty, trefit střed není jistota).
function ftWobble(t) {
  const w = penWobble(t);
  return { u: w.u * FT.wobble, v: w.v * FT.wobble };
}
