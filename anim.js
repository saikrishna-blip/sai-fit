/* Sai Fit – exercise demos v2.
 * A 3D skeletal rig (pelvis → spine → chest → neck/head, shoulders → elbows → wrists, hips → knees → ankles)
 * posed with joint angles, with two-bone IK to keep feet / hands planted, rendered on a canvas as
 * depth-sorted shaded capsules from any camera angle (side, 45°, front).
 * Each exercise is a cycle of keyframes (start → work → squeeze → return → rest) with breathing cues,
 * highlighted working muscles, key-point cues and a "common mistake" variant.
 * Public API (unchanged from v1): SaiAnim.has(key), SaiAnim.html(key, {big, offset}), SaiAnim.mount(root).
 * Units: centimetres, y up, ground at y = 0, the person faces +z.
 */
(function () {
  'use strict';
  /* ================= math ================= */
  const D2R = Math.PI / 180;
  const V = {
    add: (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]],
    sub: (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]],
    mul: (a, s) => [a[0] * s, a[1] * s, a[2] * s],
    dot: (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2],
    cross: (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]],
    len: a => Math.hypot(a[0], a[1], a[2]),
    norm: a => { const l = Math.hypot(a[0], a[1], a[2]) || 1; return [a[0] / l, a[1] / l, a[2] / l]; },
    lerp: (a, b, k) => [a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k, a[2] + (b[2] - a[2]) * k]
  };
  // 3x3 matrices, row-major arrays of 9
  const M = {
    I: () => [1, 0, 0, 0, 1, 0, 0, 0, 1],
    mul: (a, b) => {
      const o = new Array(9);
      for (let r = 0; r < 3; r++) for (let c = 0; c < 3; c++) o[r * 3 + c] = a[r * 3] * b[c] + a[r * 3 + 1] * b[3 + c] + a[r * 3 + 2] * b[6 + c];
      return o;
    },
    v: (m, v) => [m[0] * v[0] + m[1] * v[1] + m[2] * v[2], m[3] * v[0] + m[4] * v[1] + m[5] * v[2], m[6] * v[0] + m[7] * v[1] + m[8] * v[2]],
    x: d => { const c = Math.cos(d * D2R), s = Math.sin(d * D2R); return [1, 0, 0, 0, c, -s, 0, s, c]; },
    y: d => { const c = Math.cos(d * D2R), s = Math.sin(d * D2R); return [c, 0, s, 0, 1, 0, -s, 0, c]; },
    z: d => { const c = Math.cos(d * D2R), s = Math.sin(d * D2R); return [c, -s, 0, s, c, 0, 0, 0, 1]; }
  };
  const chain = (...ms) => ms.reduce((a, b) => M.mul(a, b));
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
  // natural movement easing: smooth start, controlled finish
  const easeIO = k => k < 0.5 ? 4 * k * k * k : 1 - Math.pow(-2 * k + 2, 3) / 2;
  const easeSine = k => -(Math.cos(Math.PI * k) - 1) / 2;
  const easeOut = k => 1 - Math.pow(1 - k, 3);
  const easeIn = k => k * k * k;
  const EASE = { io: easeIO, sine: easeSine, out: easeOut, in: easeIn, lin: k => k };

  /* ================= body dimensions (cm) ================= */
  const B = {
    pelvisToWaist: 21, waistToChest: 27, neck: 9, headR: 11,
    shoulderHalf: 18.5, hipHalf: 9.2,
    ua: 29, fa: 25.5, hand: 8.5, th: 44, sh: 43, footFwd: 18, heel: 5, sole: 6,
    r: { ua: [5.4, 4.3], fa: [4.2, 3.0], hand: [3.0, 2.4], th: [8.6, 6.0], sh: [5.8, 4.0], foot: [3.6, 2.6], neck: [4.8, 4.8] },
    torso: { pelvis: [15.5, 11], waist: [13, 9.8], chest: [17.5, 11.5] }
  };

  /* ================= pose model ================= */
  // arm: flex (forward raise), abd (side raise), hz (horizontal sweep toward the midline), rot (axial), elb (elbow bend), wr (wrist)
  // leg: flex (hip flexion), abd, rot, knee, ank (plantar flex, toes down +)
  const ARM0 = { flex: 4, abd: 8, hz: 0, rot: 0, elb: 12, wr: 0 };
  const LEG0 = { flex: 0, abd: 3, rot: 6, knee: 3, ank: 0 };
  const BASE = { root: { x: 0, y: 96, z: 0, yaw: 0, pitch: 0, roll: 0 }, spine: 0, twist: 0, bend: 0, neck: 0, la: ARM0, ra: ARM0, ll: LEG0, rl: LEG0 };
  const isObj = o => o && typeof o === 'object' && !Array.isArray(o);
  function merge(a, b) {
    if (!isObj(b)) return b === undefined ? a : b;
    const o = Object.assign({}, a);
    for (const k in b) o[k] = isObj(a && a[k]) && isObj(b[k]) ? merge(a[k], b[k]) : (isObj(b[k]) ? merge({}, b[k]) : b[k]);
    return o;
  }
  // P({...}) builds a full pose; arms:{} / legs:{} set both sides
  function P(o, base) {
    o = Object.assign({}, o);
    if (o.arms) { o.la = merge(o.arms, o.la || {}); o.ra = merge(o.arms, o.ra || {}); delete o.arms; }
    if (o.legs) { o.ll = merge(o.legs, o.ll || {}); o.rl = merge(o.legs, o.rl || {}); delete o.legs; }
    return merge(base || BASE, o);
  }
  function mixPose(A, Bp, k) {
    if (typeof A === 'number' && typeof Bp === 'number') return A + (Bp - A) * k;
    if (Array.isArray(A) && Array.isArray(Bp)) return A.map((v, i) => mixPose(v, Bp[i], k));
    if (isObj(A)) { const o = {}; for (const key in A) o[key] = Bp && key in Bp ? mixPose(A[key], Bp[key], k) : A[key]; if (Bp) for (const key in Bp) if (!(key in A)) o[key] = Bp[key]; return o; }
    return k < 0.5 ? A : Bp;
  }

  /* ================= skeleton solve (FK + IK) ================= */
  function ik2(a, t, l1, l2, pole) {
    let d = V.sub(t, a), dist = V.len(d);
    const maxD = l1 + l2 - 0.01, minD = Math.abs(l1 - l2) + 0.01;
    const dn = V.norm(d);
    dist = clamp(dist, minD, maxD);
    const along = (l1 * l1 - l2 * l2 + dist * dist) / (2 * dist);
    const h = Math.sqrt(Math.max(0, l1 * l1 - along * along));
    let p = V.sub(pole, V.mul(dn, V.dot(pole, dn)));
    if (V.len(p) < 1e-4) p = Math.abs(dn[1]) < 0.9 ? [0, 1, 0] : [0, 0, 1];
    p = V.norm(p);
    const mid = V.add(V.add(a, V.mul(dn, along)), V.mul(p, h));
    const end = V.add(a, V.mul(dn, dist));
    return { mid, end };
  }
  function solve(p) {
    const r = p.root;
    const Rp = chain(M.y(r.yaw), M.x(r.pitch), M.z(r.roll));
    const pelvis = [r.x, r.y, r.z];
    const breathe = p._breath || 0;
    const Rw = chain(Rp, M.x(p.spine * 0.45), M.y(p.twist * 0.4));
    const waist = V.add(pelvis, M.v(Rp, [0, B.pelvisToWaist, 0]));
    const Rc = chain(Rw, M.x(p.spine * 0.55), M.y(p.twist * 0.6), M.z(p.bend));
    const chest = V.add(waist, M.v(Rw, [0, B.waistToChest, 0]));
    const neckTop = V.add(chest, M.v(Rc, [0, B.neck, 0]));
    const Rh = chain(Rc, M.x(p.neck));
    const head = V.add(neckTop, M.v(Rh, [0, B.headR - 1, 1.2]));
    const J = { pelvis, waist, chest, neckTop, head, Rp, Rw, Rc, Rh, breathe, limbs: {} };
    const arm = (s, a, key, target) => {
      const sh = V.add(chest, M.v(Rc, [s * B.shoulderHalf, -2.2, -0.8]));
      let Rua, elbow, wrist, Rfa;
      if (target) {
        const pole = M.v(Rc, p.pole && p.pole[key] ? p.pole[key] : [s * 0.6, -0.3, -1]);
        const s2 = ik2(sh, target, B.ua, B.fa, pole);
        elbow = s2.mid; wrist = s2.end;
        const u = V.norm(V.sub(sh, elbow)), f = V.norm(V.sub(elbow, wrist));
        Rua = frameFrom(V.mul(u, -1), M.v(Rc, [0, 0, 1])); Rfa = frameFrom(V.mul(f, -1), M.v(Rc, [0, 0, 1]));
      } else {
        Rua = chain(Rc, M.y(-s * a.hz), M.x(-a.flex), M.z(s * a.abd), M.y(-s * a.rot));
        elbow = V.add(sh, M.v(Rua, [0, -B.ua, 0]));
        Rfa = chain(Rua, M.x(-a.elb));
        wrist = V.add(elbow, M.v(Rfa, [0, -B.fa, 0]));
      }
      const Rhd = chain(Rfa, M.x(-(a.wr || 0)));
      const hand = V.add(wrist, M.v(Rhd, [0, -B.hand, 0.6]));
      J.limbs[key] = { s, sh, elbow, wrist, hand, Rua, Rfa, front: M.v(Rua, [0, 0, 1]), ffront: M.v(Rfa, [0, 0, 1]) };
    };
    const leg = (s, g, key, target) => {
      const hip = V.add(pelvis, M.v(Rp, [s * B.hipHalf, -3.5, 0]));
      let Rth, knee, ankle, Rsh, Rft;
      if (target) {
        const fwd = M.v(M.y(r.yaw + (s * (g.rot || 0))), [0, 0, 1]);
        const pole = p.kneePole && p.kneePole[key] ? M.v(Rp, p.kneePole[key]) : V.add(fwd, [s * 0.25, 0, 0]);
        const s2 = ik2(hip, target, B.th, B.sh, pole);
        knee = s2.mid; ankle = s2.end;
        Rth = frameFrom(V.norm(V.sub(knee, hip)), fwd); Rsh = frameFrom(V.norm(V.sub(ankle, knee)), fwd);
        const flat = M.y(r.yaw + s * (g.rot || 0));
        Rft = chain(flat, M.x(g.ank || 0));
      } else {
        Rth = chain(Rp, M.x(-g.flex), M.z(s * g.abd), M.y(-s * g.rot));
        knee = V.add(hip, M.v(Rth, [0, -B.th, 0]));
        Rsh = chain(Rth, M.x(g.knee));
        ankle = V.add(knee, M.v(Rsh, [0, -B.sh, 0]));
        Rft = chain(Rsh, M.x(g.ank || 0));
      }
      const toe = V.add(ankle, M.v(Rft, [0, -B.sole + 2, B.footFwd]));
      const heel = V.add(ankle, M.v(Rft, [0, -B.sole + 2.4, -B.heel]));
      J.limbs[key] = { s, hip, knee, ankle, toe, heel, Rth, Rsh, front: M.v(Rth, [0, 0, 1]), sfront: M.v(Rsh, [0, 0, 1]) };
    };
    const ik = p.ik || {};
    arm(1, p.la, 'la', ik.la); arm(-1, p.ra, 'ra', ik.ra);
    leg(1, p.ll, 'll', ik.ll); leg(-1, p.rl, 'rl', ik.rl);
    return J;
  }
  // build a rotation matrix whose -y axis points along `down` and whose z is as close as possible to `fwd`
  function frameFrom(down, fwd) {
    const y = V.mul(down, -1);
    let x = V.cross(y, fwd); if (V.len(x) < 1e-4) x = V.cross(y, [1, 0, 0]);
    x = V.norm(x); const z = V.norm(V.cross(x, y));
    return [x[0], y[0], z[0], x[1], y[1], z[1], x[2], y[2], z[2]];
  }
  // translate the whole skeleton so an anchor point stays where it is at the cycle's first pose
  function shift(J, d) {
    const mv = p => V.add(p, d);
    ['pelvis', 'waist', 'chest', 'neckTop', 'head'].forEach(k => J[k] = mv(J[k]));
    for (const k in J.limbs) { const L = J.limbs[k]; ['sh', 'elbow', 'wrist', 'hand', 'hip', 'knee', 'ankle', 'toe', 'heel'].forEach(q => { if (L[q]) L[q] = mv(L[q]); }); }
  }

  /* ================= equipment (world-space primitives) ================= */
  const EQ = {
    box: (c, s, tone, rx) => ({ t: 'box', c, s, tone: tone || 'eq', rx: rx || 0 }),
    bar: (a, b, r, tone) => ({ t: 'bar', a, b, r: r || 1.4, tone: tone || 'metal' }),
    disc: (c, axis, r, tone) => ({ t: 'disc', c, axis, r, tone: tone || 'plate' }),
    cable: (a, b) => ({ t: 'cable', a, b }),
    pulley: c => ({ t: 'pulley', c })
  };
  const under = b => Object.assign(b, { under: 1 });
  const bench = (z1, z2, h, w, tone) => [under(EQ.box([0, h - 3.5, (z1 + z2) / 2], [w || 28, 7, z2 - z1], tone || 'pad', 3)), EQ.box([0, (h - 7) / 2, z1 + 10], [6, h - 7, 6], 'frame'), EQ.box([0, (h - 7) / 2, z2 - 10], [6, h - 7, 6], 'frame')];
  const seat = (z, h, back) => { const o = [under(EQ.box([0, h - 3.5, z], [34, 7, 34], 'pad', 3)), EQ.box([0, (h - 7) / 2, z], [6, h - 7, 6], 'frame')]; if (back) o.push(EQ.box([0, h + back.h / 2, z - 19 + (back.dz || 0)], [32, back.h, 7], 'pad', 3)); return o; };
  const tower = (x, z, h) => [EQ.box([x, (h || 210) / 2, z], [9, h || 210, 9], 'frame'), EQ.box([x, 6, z], [26, 4, 26], 'frame')];
  const dumbbell = (c, axis, len) => { const a = V.add(c, V.mul(axis, -(len || 9))), b = V.add(c, V.mul(axis, len || 9)); return [EQ.bar(a, b, 1.5, 'metal'), EQ.disc(V.add(c, V.mul(axis, -(len || 9) + 1)), axis, 5.5, 'plate'), EQ.disc(V.add(c, V.mul(axis, (len || 9) - 1)), axis, 5.5, 'plate')]; };
  const barbell = (c, half, plateR) => { half = Math.min(half, 78); const ax = [1, 0, 0]; return [EQ.bar(V.add(c, [-half, 0, 0]), V.add(c, [half, 0, 0]), 1.3, 'metal'), EQ.disc(V.add(c, [-half + 8, 0, 0]), ax, plateR || 18, 'plate'), EQ.disc(V.add(c, [half - 8, 0, 0]), ax, plateR || 18, 'plate')]; };
  const mid = J => V.lerp(J.limbs.la.hand, J.limbs.ra.hand, 0.5);
  // a back pad that follows the torso (just behind it)
  const backPad = (J, len, off) => { const up = M.v(J.Rw, [0, 1, 0]), back = M.v(J.Rw, [0, 0, -1]); const c = V.add(V.add(J.pelvis, V.mul(up, len / 2 + (off || 0))), V.mul(back, 12)); return { t: 'obox', c, R: J.Rw, s: [32, len, 7], tone: 'pad' }; };
  const inclinePad = J => backPad(J, 62, 2);
  const frameZ = n => { n = V.norm(n); let x = V.sub([1, 0, 0], V.mul(n, n[0])); x = V.norm(x); const y = V.cross(n, x); return [x[0], y[0], n[0], x[1], y[1], n[1], x[2], y[2], n[2]]; };
  const footPlate = J => { const a = V.lerp(J.limbs.ll.ankle, J.limbs.rl.ankle, 0.5), h = V.lerp(J.limbs.ll.hip, J.limbs.rl.hip, 0.5); const n = V.norm(V.sub(a, h)); return { t: 'obox', c: V.add(a, V.mul(n, 9)), R: frameZ(n), s: [58, 46, 4], tone: 'frame' }; };
  const frontPad = (J, len) => { const up = M.v(J.Rw, [0, 1, 0]), fwd = M.v(J.Rw, [0, 0, 1]); const c = V.add(V.add(J.pelvis, V.mul(up, len / 2 + 6)), V.mul(fwd, 14)); return { t: 'obox', c, R: J.Rw, s: [32, len, 7], tone: 'pad' }; };
  const armPad = J => { const a = J.limbs.la, b = J.limbs.ra; const s0 = V.lerp(a.sh, b.sh, 0.5), e0 = V.lerp(a.elbow, b.elbow, 0.5); const dir = V.norm(V.sub(e0, s0)); const R = frameFrom(dir, [0, 1, 0]); const up = M.v(R, [0, 0, 1]); return { t: 'obox', c: V.add(V.lerp(s0, e0, 0.6), V.mul(up, -6.5)), R, s: [46, 30, 6], tone: 'pad' }; };

  /* ================= muscles ================= */
  // where each muscle sits: segment + direction in that segment's frame
  const MUSCLES = {
    chest: ['torsoU', [0, 0, 1]], abs: ['torsoL', [0, 0, 1]], obliques: ['torsoL', [1, 0, 0.3]], lats: ['torsoU', [1, 0, -0.6]], traps: ['torsoU', [0, 0.4, -1]], back: ['torsoU', [0, 0, -1]], lowback: ['torsoL', [0, 0, -1]],
    glutes: ['pelvis', [0, -0.2, -1]], delts: ['delt', [0, 0, 0]], reardelts: ['delt', [0, 0, -1]], frontdelts: ['delt', [0, 0, 1]],
    biceps: ['ua', [0, 0, 1]], triceps: ['ua', [0, 0, -1]], forearms: ['fa', [0, 0, 1]],
    quads: ['th', [0, 0, 1]], hamstrings: ['th', [0, 0, -1]], adductors: ['th', [-1, 0, 0]], calves: ['shin', [0, 0, -1]]
  };

  /* ================= rendering ================= */
  function palette() {
    const dark = document.documentElement.dataset.theme === 'dark';
    const cs = getComputedStyle(document.documentElement);
    const acc = (cs.getPropertyValue('--g2').trim() || '#6366f1');
    const acc1 = (cs.getPropertyValue('--g1').trim() || '#8b93ff');
    return dark ? {
      dark, bg: '#0b0c12', floor: 'rgba(255,255,255,.06)', grid: 'rgba(255,255,255,.05)', shadow: 'rgba(0,0,0,.55)',
      skinL: '#c9d2e8', skin: '#8f9bba', skinD: '#4d5774', far: 0.62, line: 'rgba(0,0,0,.35)',
      eq: { pad: ['#3a4256', '#2a3142', '#1c2230'], frame: ['#5b6478', '#434b5d', '#2c3241'], metal: ['#c7ccd8', '#8d94a5', '#555c6c'], plate: ['#454c5e', '#2f3545', '#1d2230'], eq: ['#4b5366', '#363d4e', '#232835'] },
      cable: 'rgba(200,205,220,.55)', acc, acc1, bad: '#ff5a76', good: '#34e3a6', text: '#f3f4fa', chip: 'rgba(20,22,32,.82)'
    } : {
      dark, bg: '#f4f5f9', floor: 'rgba(18,22,40,.05)', grid: 'rgba(18,22,40,.06)', shadow: 'rgba(18,22,40,.22)',
      skinL: '#b7c1d9', skin: '#7f8bab', skinD: '#46506c', far: 0.72, line: 'rgba(18,22,40,.25)',
      eq: { pad: ['#56607a', '#404960', '#2c3346'], frame: ['#c3c9d6', '#a2a9b9', '#7d8496'], metal: ['#e3e6ed', '#a8aebb', '#6c7282'], plate: ['#4a5267', '#363d50', '#23293a'], eq: ['#cfd4df', '#b0b6c4', '#8a91a2'] },
      cable: 'rgba(40,46,64,.55)', acc, acc1, bad: '#e2364f', good: '#0ea372', text: '#0e1120', chip: 'rgba(255,255,255,.88)'
    };
  }
  const VIEWS = { side: { yaw: -90, pitch: 8 }, angle: { yaw: -38, pitch: 12 }, front: { yaw: 0, pitch: 8 } };
  function camera(view) { const v = VIEWS[view] || VIEWS.side; return chain(M.x(v.pitch), M.y(-v.yaw)); }

  function capsulePath(ctx, a, b, ra, rb) {
    const dx = b[0] - a[0], dy = b[1] - a[1], L = Math.hypot(dx, dy) || 0.001, ang = Math.atan2(dy, dx);
    const off = Math.asin(clamp((ra - rb) / L, -0.9, 0.9));
    ctx.beginPath();
    ctx.arc(a[0], a[1], ra, ang + Math.PI / 2 + off, ang + 3 * Math.PI / 2 - off);
    ctx.arc(b[0], b[1], rb, ang - Math.PI / 2 - off, ang + Math.PI / 2 + off);
    ctx.closePath();
  }
  function shadeFill(ctx, a, b, r, cols) {
    const dx = b[0] - a[0], dy = b[1] - a[1], L = Math.hypot(dx, dy) || 1;
    let nx = -dy / L, ny = dx / L; if (ny > 0 || (ny === 0 && nx > 0)) { nx = -nx; ny = -ny; } // light from above-left
    const m = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
    const g = ctx.createLinearGradient(m[0] + nx * r, m[1] + ny * r, m[0] - nx * r, m[1] - ny * r);
    g.addColorStop(0, cols[0]); g.addColorStop(0.45, cols[1]); g.addColorStop(1, cols[2]);
    return g;
  }
  function tint(hex, k) { // mix colour toward bg (k<1 darker / more distant)
    const n = parseInt(hex.slice(1), 16); let r = n >> 16, g = (n >> 8) & 255, b = n & 255;
    return `rgb(${Math.round(r * k)},${Math.round(g * k)},${Math.round(b * k)})`;
  }

  // effective screen radius of a segment with an elliptical cross-section (w along frame x, d along frame z)
  function ellR(Rcam, frame, w, d, perp) {
    const ax = M.v(Rcam, M.v(frame, [1, 0, 0])), az = M.v(Rcam, M.v(frame, [0, 0, 1]));
    const px = ax[0] * perp[0] + ax[1] * perp[1], pz = az[0] * perp[0] + az[1] * perp[1];
    return Math.sqrt((w * px) ** 2 + (d * pz) ** 2);
  }

  function render(ctx, W, H, ex, J, st, pal, fit, opts) {
    const Rcam = camera(st.view);
    const sc = fit.s, ox = fit.ox, oy = fit.oy;
    const proj = p => { const c = M.v(Rcam, p); return [ox + c[0] * sc, oy - c[1] * sc, c[2]]; };
    ctx.clearRect(0, 0, W, H);
    // floor
    const fl = [[-70, 0, -90], [70, 0, -90], [70, 0, 110], [-70, 0, 110]].map(proj);
    ctx.fillStyle = pal.floor; ctx.beginPath(); fl.forEach((p, i) => i ? ctx.lineTo(p[0], p[1]) : ctx.moveTo(p[0], p[1])); ctx.closePath(); ctx.fill();
    if (opts.big) {
      ctx.strokeStyle = pal.grid; ctx.lineWidth = 1;
      for (let i = -60; i <= 60; i += 30) { const a = proj([i, 0, -90]), b = proj([i, 0, 110]); ctx.beginPath(); ctx.moveTo(a[0], a[1]); ctx.lineTo(b[0], b[1]); ctx.stroke(); }
      for (let i = -90; i <= 110; i += 40) { const a = proj([-70, 0, i]), b = proj([70, 0, i]); ctx.beginPath(); ctx.moveTo(a[0], a[1]); ctx.lineTo(b[0], b[1]); ctx.stroke(); }
    }
    // soft contact shadow under the body
    const pts = [J.pelvis, J.limbs.ll.ankle, J.limbs.rl.ankle, J.chest].map(p => proj([p[0], 0, p[2]]));
    const cx = pts.reduce((s, p) => s + p[0], 0) / pts.length, cy = pts.reduce((s, p) => s + p[1], 0) / pts.length;
    const spread = Math.max(30, Math.max(...pts.map(p => Math.abs(p[0] - cx))) + 18 * sc);
    const sg = ctx.createRadialGradient(cx, cy, 1, cx, cy, spread);
    sg.addColorStop(0, pal.shadow); sg.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.save(); ctx.translate(cx, cy); ctx.scale(1, 0.22); ctx.translate(-cx, -cy); ctx.fillStyle = sg; ctx.beginPath(); ctx.arc(cx, cy, spread, 0, 7); ctx.fill(); ctx.restore();

    const items = [];
    const camZ = p => M.v(Rcam, p)[2];
    const camDir = d => M.v(Rcam, d);
    const active = st.mistake ? null : new Set(ex.muscles || []);
    const effort = st.effort;
    const badSegs = st.mistake && ex.mistake ? new Set(ex.mistake.segs || []) : null;
    const mcol = st.mistake ? pal.bad : pal.acc;

    // body segments
    const seg = (name, a, b, ra, rb, opt) => items.push(Object.assign({ kind: 'seg', name, a, b, ra, rb, z: (camZ(a) + camZ(b)) / 2 }, opt || {}));
    const L = J.limbs;
    const br = 1 + 0.025 * J.breathe;
    const torsoW = (k, which) => B.torso[which][k] * (which === 'chest' ? br : 1);
    // torso is drawn as lower (pelvis→waist) and upper (waist→chest) elliptical capsules plus pelvis block
    seg('pelvis', V.add(J.pelvis, M.v(J.Rp, [0, -4, 0])), V.add(J.pelvis, M.v(J.Rp, [0, 3, 0])), null, null, { ell: [J.Rp, B.torso.pelvis, B.torso.pelvis], body: 1, part: 'pelvis' });
    seg('torsoL', J.pelvis, J.waist, null, null, { ell: [J.Rw, B.torso.pelvis, B.torso.waist], body: 1, part: 'torsoL' });
    seg('torsoU', J.waist, V.add(J.chest, M.v(J.Rc, [0, -2, 0])), null, null, { ell: [J.Rc, B.torso.waist, [torsoW(0, 'chest'), torsoW(1, 'chest')]], body: 1, part: 'torsoU' });
    seg('neck', J.chest, J.neckTop, B.r.neck[0], B.r.neck[1], { body: 1 });
    items.push({ kind: 'head', p: J.head, r: B.headR, z: camZ(J.head) + 2, Rh: J.Rh });
    ['la', 'ra'].forEach(k => {
      const A = L[k];
      items.push({ kind: 'delt', p: A.sh, r: 6.2, z: camZ(A.sh) + 0.5, side: k, frame: J.Rc, s: A.s });
      seg(k + '.ua', A.sh, A.elbow, B.r.ua[0], B.r.ua[1], { body: 1, part: 'ua', limb: k, frame: A.Rua });
      seg(k + '.fa', A.elbow, A.wrist, B.r.fa[0], B.r.fa[1], { body: 1, part: 'fa', limb: k, frame: A.Rfa });
      seg(k + '.hand', A.wrist, A.hand, B.r.hand[0], B.r.hand[1], { body: 1, part: 'hand', limb: k });
    });
    ['ll', 'rl'].forEach(k => {
      const G = L[k];
      seg(k + '.th', G.hip, G.knee, B.r.th[0], B.r.th[1], { body: 1, part: 'th', limb: k, frame: G.Rth });
      seg(k + '.shin', G.knee, G.ankle, B.r.sh[0], B.r.sh[1], { body: 1, part: 'shin', limb: k, frame: G.Rsh });
      seg(k + '.foot', G.heel, G.toe, B.r.foot[0], B.r.foot[1], { body: 1, part: 'foot', limb: k });
    });
    // equipment
    const eq = [].concat(ex.eq ? ex.eq(J, st) : []).flat(3).filter(Boolean);
    eq.forEach(e => {
      if (e.t === 'bar') items.push({ kind: 'bar', e, z: (camZ(e.a) + camZ(e.b)) / 2 });
      else if (e.t === 'disc') items.push({ kind: 'disc', e, z: camZ(e.c) });
      else if (e.t === 'cable') items.push({ kind: 'cable', e, z: Math.max(camZ(e.a), camZ(e.b)) - 0.1 });
      else if (e.t === 'pulley') items.push({ kind: 'pulley', e, z: camZ(e.c) });
      else if (e.t === 'box' || e.t === 'obox') {
        const R = M.mul(Rcam, e.R || M.I()); const ext = Math.abs(R[6]) * e.s[0] / 2 + Math.abs(R[7]) * e.s[1] / 2 + Math.abs(R[8]) * e.s[2] / 2;
        items.push({ kind: 'box', e, z: camZ(e.c) - ext * (e.under ? 1.2 : 0.35) });
      }
    });
    items.sort((a, b) => a.z - b.z);

    // depth cue: farther things slightly darker
    const zs = items.filter(i => i.body).map(i => i.z), zmin = Math.min(...zs), zmax = Math.max(...zs);
    const depthK = z => zmax > zmin ? pal.far + (1 - pal.far) * (z - zmin) / (zmax - zmin) : 1;

    const lineW = Math.max(0.6, sc * 0.35);
    for (const it of items) {
      if (it.kind === 'seg') {
        const a = proj(it.a), b = proj(it.b);
        let ra, rb;
        const perp = (() => { const dx = b[0] - a[0], dy = b[1] - a[1], l = Math.hypot(dx, dy) || 1; return [-dy / l, dx / l]; })();
        if (it.ell) { const [F, e1, e2] = it.ell; ra = ellR(Rcam, F, e1[0], e1[1], [perp[0], -perp[1]]) * sc; rb = ellR(Rcam, F, e2[0], e2[1], [perp[0], -perp[1]]) * sc; }
        else { ra = it.ra * sc; rb = it.rb * sc; }
        const k = depthK(it.z);
        const isBad = badSegs && (badSegs.has(it.name) || badSegs.has(it.part) || (it.limb && badSegs.has(it.part)));
        let cols = [tint(pal.skinL, k), tint(pal.skin, k), tint(pal.skinD, k)];
        if (isBad) cols = [pal.bad, pal.bad, tint(pal.skinD, 0.9)];
        capsulePath(ctx, a, b, ra, rb);
        ctx.fillStyle = shadeFill(ctx, a, b, Math.max(ra, rb), cols); ctx.fill();
        ctx.strokeStyle = pal.line; ctx.lineWidth = lineW; ctx.stroke();
        // muscle overlay
        if (st.muscles && (active || isBad)) drawMuscles(ctx, it, a, b, ra, rb, Rcam, J, active, mcol, effort, isBad, sc, opts);
      } else if (it.kind === 'head') {
        const c = proj(it.p), r = it.r * sc, k = depthK(it.z);
        const g = ctx.createRadialGradient(c[0] - r * 0.35, c[1] - r * 0.4, r * 0.1, c[0], c[1], r * 1.05);
        g.addColorStop(0, tint(pal.skinL, k)); g.addColorStop(0.6, tint(pal.skin, k)); g.addColorStop(1, tint(pal.skinD, k));
        ctx.fillStyle = g; ctx.beginPath(); ctx.ellipse(c[0], c[1], r * 0.92, r, 0, 0, 7); ctx.fill(); ctx.strokeStyle = pal.line; ctx.lineWidth = lineW; ctx.stroke();
        // face direction: a soft visor shows where the head points
        const f = camDir(M.v(it.Rh, [0, 0, 1]));
        if (f[2] > -0.2) {
          const fx = c[0] + f[0] * r * 0.55, fy = c[1] - f[1] * r * 0.55 + r * 0.08;
          ctx.fillStyle = pal.dark ? 'rgba(10,12,20,.45)' : 'rgba(30,36,56,.32)';
          ctx.beginPath(); ctx.ellipse(fx, fy, r * (0.28 + 0.22 * Math.abs(f[2])), r * 0.2, 0, 0, 7); ctx.fill();
        }
      } else if (it.kind === 'delt') {
        const c = proj(it.p), r = it.r * sc, k = depthK(it.z);
        const muscle = st.muscles && active && (active.has('delts') || (active.has('reardelts') && camDir(M.v(it.frame, [0, 0, -1]))[2] > -0.2) || (active.has('frontdelts') && camDir(M.v(it.frame, [0, 0, 1]))[2] > -0.2));
        const g = ctx.createRadialGradient(c[0] - r * 0.3, c[1] - r * 0.35, r * 0.1, c[0], c[1], r);
        g.addColorStop(0, tint(pal.skinL, k)); g.addColorStop(1, tint(pal.skin, k));
        ctx.fillStyle = g; ctx.beginPath(); ctx.arc(c[0], c[1], r, 0, 7); ctx.fill();
        if (muscle) glowDot(ctx, c, r * 0.85, mcol, effort, opts);
      } else if (it.kind === 'bar') {
        const a = proj(it.e.a), b = proj(it.e.b), r = it.e.r * sc;
        capsulePath(ctx, a, b, r, r); ctx.fillStyle = shadeFill(ctx, a, b, r, pal.eq[it.e.tone] || pal.eq.metal); ctx.fill();
      } else if (it.kind === 'disc') {
        const c = proj(it.e.c), ax = camDir(it.e.axis), r = it.e.r * sc;
        // a disc seen at an angle is an ellipse: minor axis along the projected axis
        const ang = Math.atan2(-ax[1], ax[0]);
        const minor = Math.max(0.12, Math.abs(ax[2])) * r;
        const col = pal.eq[it.e.tone] || pal.eq.plate;
        ctx.save(); ctx.translate(c[0], c[1]); ctx.rotate(ang);
        ctx.fillStyle = col[2]; ctx.beginPath(); ctx.ellipse(r * 0.06 * Math.sign(ax[2] || 1), 0, minor, r, 0, 0, 7); ctx.fill();
        ctx.fillStyle = col[0]; ctx.beginPath(); ctx.ellipse(0, 0, minor, r, 0, 0, 7); ctx.fill();
        ctx.fillStyle = col[1]; ctx.beginPath(); ctx.ellipse(0, 0, minor * 0.62, r * 0.62, 0, 0, 7); ctx.fill();
        ctx.fillStyle = col[2]; ctx.beginPath(); ctx.ellipse(0, 0, minor * 0.16, r * 0.16, 0, 0, 7); ctx.fill();
        ctx.restore();
      } else if (it.kind === 'cable') {
        const a = proj(it.e.a), b = proj(it.e.b);
        ctx.strokeStyle = pal.cable; ctx.lineWidth = Math.max(1, sc * 0.5); ctx.beginPath(); ctx.moveTo(a[0], a[1]); ctx.lineTo(b[0], b[1]); ctx.stroke();
      } else if (it.kind === 'pulley') {
        const c = proj(it.e.c), col = pal.eq.metal;
        ctx.fillStyle = col[1]; ctx.beginPath(); ctx.arc(c[0], c[1], 2.6 * sc, 0, 7); ctx.fill(); ctx.fillStyle = col[2]; ctx.beginPath(); ctx.arc(c[0], c[1], 1 * sc, 0, 7); ctx.fill();
      } else if (it.kind === 'box') {
        const front = it.e.s[1] > 90 && it.z > camZ(J.pelvis) + 6;
        if (front) ctx.globalAlpha = 0.38;
        drawBox(ctx, it.e, proj, Rcam, pal); ctx.globalAlpha = 1;
      }
    }

    // key points + labels (big player only)
    if (opts.big && st.cues && ex.points && !st.mistake) {
      const pulse = 0.5 + 0.5 * Math.sin(st.clock / 260);
      ex.points.forEach((pt, i) => {
        const w = jointPos(J, pt.j); if (!w) return;
        const c = proj(w);
        ctx.strokeStyle = pal.acc1; ctx.lineWidth = 1.6; ctx.globalAlpha = 0.55 + 0.45 * pulse;
        ctx.beginPath(); ctx.arc(c[0], c[1], 5 + 3 * pulse, 0, 7); ctx.stroke(); ctx.globalAlpha = 1;
        if (pt.t) label(ctx, c[0] + (pt.dx || 12), c[1] + (pt.dy != null ? pt.dy : -12 - i * 2), pt.t, pal, false);
      });
    }
    if (opts.big && st.mistake && ex.mistake) {
      const w = jointPos(J, ex.mistake.at || 'chest'); if (w) { const c = proj(w); label(ctx, c[0] + 12, c[1] - 14, '✕ ' + ex.mistake.label, pal, true); }
    }
  }
  function label(ctx, x, y, t, pal, bad) {
    ctx.font = '600 11px Inter, system-ui, sans-serif';
    const w = ctx.measureText(t).width + 12, W = ctx.canvas.width / (ctx.getTransform().a || 1);
    x = clamp(x, 4, W - w - 4); y = Math.max(16, y);
    ctx.fillStyle = bad ? pal.bad : pal.chip; roundRect(ctx, x, y - 13, w, 18, 9); ctx.fill();
    ctx.fillStyle = bad ? '#fff' : pal.text; ctx.fillText(t, x + 6, y);
  }
  function roundRect(ctx, x, y, w, h, r) { ctx.beginPath(); ctx.moveTo(x + r, y); ctx.arcTo(x + w, y, x + w, y + h, r); ctx.arcTo(x + w, y + h, x, y + h, r); ctx.arcTo(x, y + h, x, y, r); ctx.arcTo(x, y, x + w, y, r); ctx.closePath(); }
  function jointPos(J, name) {
    if (J[name] && Array.isArray(J[name])) return J[name];
    const [l, q] = name.split('.'); return J.limbs[l] ? J.limbs[l][q] : null;
  }
  function glowDot(ctx, c, r, col, effort, opts) {
    ctx.save(); ctx.globalAlpha = 0.35 + 0.55 * effort; ctx.fillStyle = col;
    if (opts.big) { ctx.shadowColor = col; ctx.shadowBlur = 6 + 10 * effort; }
    ctx.beginPath(); ctx.arc(c[0], c[1], r, 0, 7); ctx.fill(); ctx.restore();
  }
  function drawMuscles(ctx, it, a, b, ra, rb, Rcam, J, active, col, effort, isBad, sc, opts) {
    const list = [];
    for (const m in MUSCLES) {
      if (!active || !active.has(m)) continue;
      const [part, dir] = MUSCLES[m];
      if (part !== it.part) continue;
      list.push(dir);
    }
    if (!list.length) return;
    const F = it.frame || (it.part === 'torsoU' ? J.Rc : it.part === 'torsoL' ? J.Rw : J.Rp);
    for (let d of list) {
      const s = it.limb ? J.limbs[it.limb].s : 1;
      const draw = sgn => {
        const dd = [d[0] * sgn, d[1], d[2]];
        const wn = M.v(Rcam, V.norm(M.v(F, dd)));
        if (wn[2] < -0.25) return; // faces away from camera
        const vis = clamp((wn[2] + 0.25) / 0.6, 0, 1);
        const sx = wn[0], sy = -wn[1];
        const ka = 0.18, kb = it.part === 'torsoU' || it.part === 'torsoL' ? 0.95 : 0.8;
        const p1 = [a[0] + (b[0] - a[0]) * ka + sx * ra * 0.42, a[1] + (b[1] - a[1]) * ka + sy * ra * 0.42];
        const p2 = [a[0] + (b[0] - a[0]) * kb + sx * rb * 0.42, a[1] + (b[1] - a[1]) * kb + sy * rb * 0.42];
        ctx.save(); ctx.globalAlpha = (0.3 + 0.6 * effort) * (0.45 + 0.55 * vis); ctx.fillStyle = col;
        if (opts.big) { ctx.shadowColor = col; ctx.shadowBlur = 4 + 10 * effort; }
        capsulePath(ctx, p1, p2, ra * 0.5, rb * 0.48); ctx.fill(); ctx.restore();
      };
      if (!it.limb && Math.abs(d[0]) > 0.3) { draw(1); draw(-1); } else draw(it.limb ? s : 1);
    }
  }
  function drawBox(ctx, e, proj, Rcam, pal) {
    const [w, h, d] = e.s.map(v => v / 2), R = e.R || M.I();
    const P8 = [[-w, -h, -d], [w, -h, -d], [w, h, -d], [-w, h, -d], [-w, -h, d], [w, -h, d], [w, h, d], [-w, h, d]].map(p => proj(V.add(e.c, M.v(R, p))));
    const faces = [[0, 1, 2, 3, [0, 0, -1]], [5, 4, 7, 6, [0, 0, 1]], [4, 0, 3, 7, [-1, 0, 0]], [1, 5, 6, 2, [1, 0, 0]], [3, 2, 6, 7, [0, 1, 0]], [4, 5, 1, 0, [0, -1, 0]]];
    const col = pal.eq[e.tone] || pal.eq.eq;
    faces.map(f => ({ f, n: M.v(Rcam, M.v(R, f[4])) })).filter(o => o.n[2] > 0.01).sort((a, b) => a.n[2] - b.n[2]).forEach(({ f, n }) => {
      const shade = n[1] > 0.5 ? col[0] : (n[0] < 0 ? col[1] : col[2]);
      ctx.fillStyle = n[1] > 0.3 ? col[0] : Math.abs(n[0]) > Math.abs(n[2]) ? col[2] : col[1];
      if (n[1] > 0.6) ctx.fillStyle = shade;
      ctx.beginPath(); [0, 1, 2, 3].forEach((i, j) => { const p = P8[f[i]]; j ? ctx.lineTo(p[0], p[1]) : ctx.moveTo(p[0], p[1]); }); ctx.closePath(); ctx.fill();
      ctx.strokeStyle = 'rgba(0,0,0,.12)'; ctx.lineWidth = 0.6; ctx.stroke();
    });
  }

  /* ================= exercise library ================= */
  const T = { LIFT: 1500, SQUEEZE: 350, LOWER: 2400, PAUSE: 450 };
  // standard rep: start → lift (exhale) → squeeze → lower slowly (inhale) → pause
  function rep(A, Bp, o) {
    o = o || {};
    return [
      { pose: A, dur: 0 },
      { pose: Bp, dur: o.lift || T.LIFT, phase: o.liftLabel || 'Lift', breath: 'Exhale', ease: 'io', effort: [0.25, 1] },
      { pose: Bp, dur: o.squeeze == null ? T.SQUEEZE : o.squeeze, phase: o.squeezeLabel || 'Squeeze', breath: 'Hold', effort: [1, 1] },
      { pose: A, dur: o.lower || T.LOWER, phase: o.lowerLabel || 'Lower slowly', breath: 'Inhale', ease: 'sine', effort: [1, 0.35] },
      { pose: A, dur: o.pause == null ? T.PAUSE : o.pause, phase: o.pauseLabel || 'Reset', breath: 'Breathe', effort: [0.3, 0.25] }
    ];
  }
  const NAMES = {};
  const X = {};
  function def(key, name, o) { X[key] = o; NAMES[key] = name; }

  /* --- shared poses --- */
  const STAND = P({});
  const lyingBack = (y, extra) => P(merge({ root: { y: y, z: -8, pitch: -90 }, neck: 6 }, extra || {}));
  const seated = (h, extra) => P(merge({ root: { y: h + 2, z: 0 }, legs: { flex: 88, abd: 9, rot: 4, knee: 88, ank: 0 } }, extra || {}));

  // ---- chest ----
  {
    const h = 44, y = h + 9;
    const arm = (flex, abd, elb, hz) => ({ flex, abd, elb, hz: hz || 0, rot: 0 });
    const bf = { ll: [B.hipHalf + 22, B.sole, 34], rl: [-B.hipHalf - 22, B.sole, 34] };
    const A = lyingBack(y, { ik: bf, legs: { rot: 20 }, arms: { flex: 64, abd: 52, hz: 52, elb: 98, rot: -62 } });
    const Bp = lyingBack(y, { ik: bf, legs: { rot: 20 }, arms: { flex: 90, abd: 12, hz: 10, elb: 4, rot: -60 } });
    def('bench', 'Flat Bench Press', {
      view: 'angle', seq: rep(A, Bp, { liftLabel: 'Press up', lowerLabel: 'Lower to chest' }), anchor: 'pelvis',
      muscles: ['chest', 'frontdelts', 'triceps'],
      eq: J => [bench(-70, 40, h), barbell(mid(J), 105, 22), EQ.box([-52, 56, -46], [5, 112, 5], 'frame'), EQ.box([52, 56, -46], [5, 112, 5], 'frame')],
      points: [{ j: 'la.elbow', t: 'Elbows ~45°' }, { j: 'chest', t: 'Bar to mid-chest', dy: -20 }],
      cues: ['Feet flat, shoulder blades squeezed', 'Lower the bar to mid-chest', 'Elbows about 45° from the body', 'Press up and slightly back'],
      mistake: { label: 'Elbows flared 90°', segs: ['ua'], at: 'la.elbow', pose: { arms: { abd: 88, hz: 70, rot: -80 } } }
    });
    const inf = { ll: [B.hipHalf + 18, B.sole, 44], rl: [-B.hipHalf - 18, B.sole, 44] };
    const iA = P({ root: { y: y + 2, z: -4, pitch: -52 }, neck: 4, ik: inf, legs: { rot: 16 }, arms: { flex: 66, abd: 54, hz: 50, elb: 100, rot: -60 } });
    const iB = P({ root: { y: y + 2, z: -4, pitch: -52 }, neck: 4, ik: inf, legs: { rot: 16 }, arms: { flex: 112, abd: 14, hz: 8, elb: 6, rot: -60 } });
    def('incline', 'Incline Bench Press', {
      view: 'angle', seq: rep(iA, iB, { liftLabel: 'Press up', lowerLabel: 'Lower to upper chest' }), muscles: ['chest', 'frontdelts', 'triceps'],
      eq: J => [EQ.box([0, 46, 4], [30, 7, 40], 'pad', 3), inclinePad(J), EQ.box([0, 22, 0], [6, 44, 6], 'frame'), barbell(mid(J), 105, 22)],
      points: [{ j: 'la.wrist', t: 'Wrists over elbows' }], cues: ['Bench at 30–45°', 'Lower to the upper chest', 'Press up over the shoulders'],
      mistake: { label: 'Lower back arched off the bench', segs: ['torsoL', 'pelvis'], at: 'waist', pose: { spine: -26 } }
    });
    const pA = seated(48, { arms: { flex: 90, abd: 90, hz: 0, elb: 90, rot: 90 }, neck: 0 });
    const pB = seated(48, { arms: { flex: 90, abd: 90, hz: 82, elb: 80, rot: 90 } });
    def('pecdeck', 'Pec Deck Fly', {
      view: 'front', seq: rep(pA, pB, { liftLabel: 'Squeeze in', lowerLabel: 'Open slowly' }), muscles: ['chest', 'frontdelts'],
      eq: J => [seat(0, 48, { h: 56 }), ['la', 'ra'].map(k => EQ.box(V.add(J.limbs[k].elbow, [0, 6, 2]), [7, 26, 7], 'pad', 2))],
      points: [{ j: 'chest', t: 'Chest up, squeeze in the middle', dy: -26 }], cues: ['Sit tall, back on the pad', 'Elbows soft and level with shoulders', 'Squeeze the chest, open slowly'],
      mistake: { label: 'Shoulders shrugging up', segs: ['delt', 'neck'], at: 'la.sh', pose: { spine: 10, neck: 18 } }
    });
    const hA = P({ root: { z: 0 }, spine: 14, legs: { flex: 10, knee: 14 }, ll: { flex: 22 }, rl: { flex: -6 }, arms: { flex: 30, abd: 115, hz: 0, elb: 18, rot: 30 } });
    const hB = P({ root: { z: 0 }, spine: 14, legs: { flex: 10, knee: 14 }, ll: { flex: 22 }, rl: { flex: -6 }, arms: { flex: 38, abd: 30, hz: 40, elb: 16, rot: 30 } });
    def('hilofly', 'High-to-Low Cable Flies', {
      view: 'front', seq: rep(hA, hB, { liftLabel: 'Sweep down', lowerLabel: 'Return slowly' }), muscles: ['chest', 'frontdelts'],
      eq: J => [tower(-78, -10), tower(78, -10), EQ.pulley([-78, 190, -10]), EQ.pulley([78, 190, -10]), EQ.cable([78, 190, -10], J.limbs.la.hand), EQ.cable([-78, 190, -10], J.limbs.ra.hand)],
      points: [{ j: 'la.hand', t: 'Hands meet at waist height' }], cues: ['Staggered stance, slight forward lean', 'Arms soft, sweep down and in', 'Hands meet in front of the hips'],
      mistake: { label: 'Bending the elbows into a press', segs: ['fa', 'ua'], at: 'la.elbow', pose: { arms: { elb: 85 } } }
    });
    const cA = P({ arms: { flex: 14, abd: 16, elb: 112, rot: -14 } });
    const cB = P({ arms: { flex: 4, abd: 30, elb: 6, rot: -14 } });
    def('crosscable', 'Cross Cable Pushdown', {
      view: 'front', seq: rep(cA, cB, { liftLabel: 'Push down', lowerLabel: 'Let it rise' }), muscles: ['triceps'],
      eq: J => [tower(-70, 28), tower(70, 28), EQ.pulley([-70, 195, 28]), EQ.pulley([70, 195, 28]), EQ.cable([70, 195, 28], J.limbs.ra.hand), EQ.cable([-70, 195, 28], J.limbs.la.hand)],
      points: [{ j: 'la.elbow', t: 'Elbows stay by your sides' }], cues: ['Stand tall between the pulleys', 'Elbows pinned, push down and out', 'Control the way up'],
      mistake: { label: 'Elbows drifting forward', segs: ['ua'], at: 'la.elbow', pose: { arms: { flex: 55 } } }
    });
  }
  // ---- shoulders ----
  {
    const lA = P({ arms: { flex: 8, abd: 10, elb: 14, rot: 0 } });
    const lB = P({ arms: { flex: 12, abd: 86, elb: 16, rot: 0 }, spine: 3 });
    def('lateral', 'Lateral Raises', {
      view: 'front', seq: rep(lA, lB, { liftLabel: 'Raise out', lowerLabel: 'Lower slowly' }), muscles: ['delts', 'traps'],
      eq: J => ['la', 'ra'].map(k => dumbbell(J.limbs[k].hand, [0, 0, 1], 8)),
      points: [{ j: 'la.wrist', t: 'Stop at shoulder height' }], cues: ['Slight bend in the elbows', 'Lead with the elbows, raise to shoulder height', 'Lower for 2–3 seconds'],
      mistake: { label: 'Swinging with the body', segs: ['torsoL', 'torsoU'], at: 'waist', pose: { spine: -14, root: { pitch: -6 }, arms: { abd: 100 } } }
    });
    const dA = seated(46, { arms: { flex: 12, abd: 80, elb: 96, rot: -88 } });
    const dB = seated(46, { arms: { flex: 12, abd: 166, elb: 10, rot: -88 } });
    def('dbpress', 'Dumbbell Shoulder Press', {
      view: 'front', seq: rep(dA, dB, { liftLabel: 'Press up', lowerLabel: 'Lower to ears' }), muscles: ['delts', 'triceps', 'traps'],
      eq: J => [seat(0, 46, { h: 62, dz: 2 }), ['la', 'ra'].map(k => dumbbell(J.limbs[k].hand, [0, 0, 1], 8))],
      points: [{ j: 'la.wrist', t: 'Wrists over elbows' }], cues: ['Back against the pad, core tight', 'Press up, don\'t lock out hard', 'Lower to ear height'],
      mistake: { label: 'Arching the lower back', segs: ['torsoL'], at: 'waist', pose: { spine: -18, root: { pitch: -8 } } }
    });
    def('smpress', 'Shoulder Press Machine', Object.assign({}, X.dbpress, {
      eq: J => [seat(0, 46, { h: 62, dz: 2 }), EQ.box([-60, 100, -18], [6, 200, 6], 'frame'), EQ.box([60, 100, -18], [6, 200, 6], 'frame'), ['la', 'ra'].map(k => EQ.bar(V.add(J.limbs[k].hand, [0, 0, -8]), V.add(J.limbs[k].hand, [0, 0, 8]), 1.8, 'metal'))],
      cues: ['Handles at shoulder height to start', 'Press up smoothly', 'Lower under control']
    }));
    const rA = seated(48, { root: { yaw: 180 }, spine: 6, arms: { flex: 90, abd: 90, hz: 80, elb: 14, rot: 90 } });
    const rB = seated(48, { root: { yaw: 180 }, spine: 6, arms: { flex: 90, abd: 90, hz: -12, elb: 12, rot: 90 } });
    def('reardeltm', 'Rear Delt Machine', {
      view: 'angle', seq: rep(rA, rB, { liftLabel: 'Pull back', lowerLabel: 'Return slowly' }), muscles: ['reardelts', 'traps', 'back'], cam: 180,
      eq: J => [seat(0, 48, null), EQ.box([0, 82, -17], [30, 50, 7], 'pad', 3), ['la', 'ra'].map(k => EQ.bar(V.add(J.limbs[k].hand, [0, -8, 0]), V.add(J.limbs[k].hand, [0, 8, 0]), 1.8, 'metal'))],
      points: [{ j: 'la.hand', t: 'Arms straight, sweep wide' }], cues: ['Chest on the pad', 'Arms nearly straight, sweep back', 'Squeeze the back of the shoulders'],
      mistake: { label: 'Bending elbows to row', segs: ['fa'], at: 'la.elbow', pose: { arms: { elb: 80 } } }
    });
    const fA = P({ root: { z: 0, pitch: 40 }, spine: 18, neck: -30, legs: { flex: 40, knee: 30, ank: -8 }, arms: { flex: 80, abd: 12, elb: 18, rot: 90 } });
    const fB = P({ root: { z: 0, pitch: 40 }, spine: 18, neck: -30, legs: { flex: 40, knee: 30, ank: -8 }, arms: { flex: 82, abd: 88, elb: 16, rot: 90 } });
    def('reardeltfly', 'Rear Delt Flies', {
      view: 'angle', seq: rep(fA, fB, { liftLabel: 'Raise out', lowerLabel: 'Lower slowly' }), anchor: 'feet', muscles: ['reardelts', 'traps', 'back'],
      eq: J => ['la', 'ra'].map(k => dumbbell(J.limbs[k].hand, [0, 0, 1], 8)), points: [{ j: 'chest', t: 'Flat back, hinge at hips', dy: -22 }],
      cues: ['Hinge forward, back flat', 'Raise the dumbbells out wide', 'Pause, then lower slowly'],
      mistake: { label: 'Rounded back', segs: ['torsoU', 'torsoL'], at: 'chest', pose: { spine: 42, neck: -10 } }
    });
  }
  // ---- arms ----
  {
    const cA = P({ arms: { flex: 2, abd: 8, elb: 6, rot: 0 } });
    const cB = P({ arms: { flex: -6, abd: 8, elb: 142, rot: 0 } });
    const curlMistake = { label: 'Swinging the body', segs: ['torsoL', 'torsoU'], at: 'waist', pose: { spine: -16, root: { pitch: -8 }, arms: { flex: 30 } } };
    def('curl', 'Bicep Curl', {
      view: 'side', seq: rep(cA, cB, { liftLabel: 'Curl up', lowerLabel: 'Lower slowly' }), muscles: ['biceps', 'forearms'],
      eq: J => ['la', 'ra'].map(k => dumbbell(J.limbs[k].hand, [1, 0, 0], 8)), points: [{ j: 'la.elbow', t: 'Elbows fixed at your sides' }],
      cues: ['Stand tall, elbows at your sides', 'Curl without swinging', 'Lower for 2–3 seconds'], mistake: curlMistake
    });
    def('hammer', 'Hammer Curls', Object.assign({}, X.curl, { eq: J => ['la', 'ra'].map(k => dumbbell(J.limbs[k].hand, [0, 1, 0], 8)), cues: ['Neutral grip, thumbs up', 'Elbows still, curl up', 'Lower slowly'] }));
    def('ezcurl', 'EZ Bar Curl', Object.assign({}, X.curl, { eq: J => barbell(mid(J), 62, 13), cues: ['Hands on the angled grip', 'Elbows at your sides', 'Curl and lower slowly'] }));
    const pA = seated(50, { spine: 14, arms: { flex: 58, abd: 12, hz: 8, elb: 10, rot: 0 } });
    const pB = seated(50, { spine: 14, arms: { flex: 58, abd: 12, hz: 8, elb: 132, rot: 0 } });
    def('preacher', 'Preacher Curl', {
      view: 'side', seq: rep(pA, pB, { liftLabel: 'Curl up', lowerLabel: 'Lower almost straight' }), muscles: ['biceps', 'forearms'],
      eq: J => [seat(0, 50, null), armPad(J), EQ.box([0, 46, 30], [6, 66, 6], 'frame'), barbell(mid(J), 62, 13)],
      points: [{ j: 'la.elbow', t: 'Upper arms flat on the pad' }], cues: ['Armpits snug to the pad', 'Curl up, don\'t lift the elbows', 'Lower slowly, not fully locked'],
      mistake: { label: 'Elbows lifting off the pad', segs: ['ua'], at: 'la.elbow', pose: { arms: { flex: 80 } } }
    });
    const tA = P({ spine: 8, arms: { flex: 8, abd: 8, elb: 108, rot: 0 } });
    const tB = P({ spine: 8, arms: { flex: 6, abd: 8, elb: 6, rot: 0 } });
    def('pushdown', 'Tricep Pushdown', {
      view: 'side', seq: rep(tA, tB, { liftLabel: 'Push down', lowerLabel: 'Let it rise' }), muscles: ['triceps'],
      eq: J => [tower(0, 34), EQ.pulley([0, 195, 30]), EQ.cable([0, 195, 30], mid(J)), EQ.bar(V.add(mid(J), [-14, 0, 0]), V.add(mid(J), [14, 0, 0]), 1.6, 'metal')],
      points: [{ j: 'la.elbow', t: 'Elbows pinned' }], cues: ['Slight forward lean', 'Only the forearms move', 'Squeeze at the bottom'],
      mistake: { label: 'Elbows flaring and leaning in', segs: ['ua', 'torsoU'], at: 'la.elbow', pose: { spine: 30, arms: { flex: 40, abd: 30 } } }
    });
    const sA = P({ spine: 6, la: { flex: 8, abd: 8, elb: 108 }, ra: { flex: 0, abd: 10, elb: 14 } });
    const sB = P({ spine: 6, la: { flex: 6, abd: 8, elb: 6 }, ra: { flex: 0, abd: 10, elb: 14 } });
    def('sacable', 'Single-Arm Cable Tricep Extension', {
      view: 'angle', seq: rep(sA, sB, { liftLabel: 'Extend', lowerLabel: 'Return' }), muscles: ['triceps'],
      eq: J => [tower(14, 34), EQ.pulley([14, 195, 30]), EQ.cable([14, 195, 30], J.limbs.la.hand)],
      points: [{ j: 'la.elbow', t: 'Upper arm still' }], cues: ['One hand on the handle', 'Elbow fixed by your side', 'Extend fully, return slowly'],
      mistake: { label: 'Shoulder rolling forward', segs: ['ua'], at: 'la.sh', pose: { la: { flex: 45 }, twist: -15 } }
    });
    const oA = seated(48, { arms: { flex: 168, abd: 12, hz: 10, elb: 140, rot: 0 } });
    const oB = seated(48, { arms: { flex: 172, abd: 12, hz: 10, elb: 6, rot: 0 } });
    def('ohext', 'Overhead Tricep Extension', {
      view: 'side', seq: rep(oA, oB, { liftLabel: 'Extend up', lowerLabel: 'Lower behind head' }), muscles: ['triceps'],
      eq: J => [seat(0, 48, { h: 60 }), dumbbell(mid(J), [0, 1, 0], 9)], points: [{ j: 'la.elbow', t: 'Elbows point up' }],
      cues: ['Sit tall, core braced', 'Elbows close to your head', 'Extend fully, lower slowly'],
      mistake: { label: 'Elbows flaring out', segs: ['ua'], at: 'la.elbow', pose: { arms: { abd: 45, flex: 140 } } }
    });
  }
  // ---- back ----
  {
    const lA = seated(48, { root: { z: 0 }, spine: -6, arms: { flex: 10, abd: 162, elb: 14, rot: 90 }, legs: { flex: 92, knee: 92 } });
    const lB = seated(48, { root: { z: 0 }, spine: -14, neck: -6, arms: { flex: 20, abd: 52, elb: 128, rot: 90 }, legs: { flex: 92, knee: 92 } });
    const latEq = (grip) => J => [seat(0, 48, null), EQ.box([0, 64, 22], [30, 7, 12], 'pad', 3), tower(0, -36, 230), EQ.pulley([0, 225, -6]), EQ.cable([0, 225, -6], mid(J)), grip(J)];
    def('latpull', 'Lat Pulldown', {
      view: 'angle', seq: rep(lA, lB, { liftLabel: 'Pull to chest', lowerLabel: 'Arms up slowly' }), muscles: ['lats', 'biceps', 'reardelts'],
      eq: latEq(J => EQ.bar(V.add(J.limbs.ra.hand, [-12, 0, 0]), V.add(J.limbs.la.hand, [12, 0, 0]), 1.6, 'metal')),
      points: [{ j: 'chest', t: 'Bar to upper chest', dy: -26 }, { j: 'la.elbow', t: 'Elbows down and back' }], cues: ['Thighs under the pad, chest up', 'Pull the bar to the upper chest', 'Let the arms rise slowly'],
      mistake: { label: 'Leaning far back / pulling behind neck', segs: ['torsoU', 'torsoL'], at: 'chest', pose: { spine: -36, root: { pitch: -16 } } }
    });
    const rgA = merge(lA, { arms: { abd: 160, rot: 0, flex: 20 } }), rgB = merge(lB, { arms: { flex: 20, abd: 22, rot: 0, elb: 135 } });
    def('revpull', 'Reverse-Grip Lat Pulldown', Object.assign({}, X.latpull, { seq: rep(P(rgA), P(rgB), { liftLabel: 'Pull to chest', lowerLabel: 'Arms up slowly' }), muscles: ['lats', 'biceps'], cues: ['Palms facing you, shoulder width', 'Pull elbows down to your ribs', 'Arms up slowly'] }));
    const ngA = merge(lA, { arms: { abd: 168, rot: 40 } }), ngB = merge(lB, { arms: { abd: 34, rot: 40, elb: 132 } });
    def('neutralpull', 'Neutral-Grip Lat Pulldown', Object.assign({}, X.latpull, { seq: rep(P(ngA), P(ngB), { liftLabel: 'Pull to chest', lowerLabel: 'Arms up slowly' }), eq: latEq(J => EQ.bar(J.limbs.ra.hand, J.limbs.la.hand, 1.5, 'metal')) }));
    const rA = P({ root: { y: 32, z: -12 }, spine: 18, legs: { flex: 85, abd: 10, knee: 28, ank: -10 }, arms: { flex: 82, abd: 10, elb: 8, rot: 90 } });
    const rB = P({ root: { y: 32, z: -12 }, spine: -6, legs: { flex: 85, abd: 10, knee: 28, ank: -10 }, arms: { flex: 28, abd: 14, elb: 104, rot: 90 } });
    def('cablerow', 'Cable Rowing', {
      view: 'side', seq: rep(rA, rB, { liftLabel: 'Row to waist', lowerLabel: 'Reach forward' }), muscles: ['back', 'lats', 'biceps', 'reardelts'],
      eq: J => [EQ.box([0, 26, -12], [30, 6, 60], 'pad', 3), EQ.box([0, 12, -12], [8, 22, 40], 'frame'), EQ.box([0, 22, 74], [34, 34, 6], 'frame'), tower(0, 92, 70), EQ.pulley([0, 30, 88]), EQ.cable([0, 30, 88], mid(J)), EQ.bar(J.limbs.ra.hand, J.limbs.la.hand, 1.5, 'metal')],
      points: [{ j: 'chest', t: 'Chest proud, back straight', dy: -24 }], cues: ['Knees soft, sit tall', 'Pull to the belly button, squeeze shoulder blades', 'Reach forward without rounding'],
      mistake: { label: 'Rounding the back to reach', segs: ['torsoU', 'torsoL'], at: 'chest', pose: { spine: 46, neck: 20 } }
    });
    const csA = P({ root: { y: 82, z: 0, pitch: 38 }, spine: 6, neck: -24, legs: { flex: 34, knee: 30, ank: -6 }, arms: { flex: 80, abd: 12, elb: 6, rot: 90 } });
    const csB = P({ root: { y: 82, z: 0, pitch: 38 }, spine: 6, neck: -24, legs: { flex: 34, knee: 30, ank: -6 }, arms: { flex: 6, abd: 26, elb: 100, rot: 90 } });
    def('csrow', 'Chest-Supported Row', {
      view: 'side', seq: rep(csA, csB, { liftLabel: 'Row up', lowerLabel: 'Lower slowly' }), muscles: ['back', 'lats', 'reardelts', 'biceps'], anchor: 'feet',
      eq: J => [frontPad(J, 48), EQ.box([0, 40, 22], [6, 80, 6], 'frame'), ['la', 'ra'].map(k => dumbbell(J.limbs[k].hand, [1, 0, 0], 8))],
      points: [{ j: 'la.elbow', t: 'Drive elbows back' }], cues: ['Chest on the pad', 'Row elbows back past the ribs', 'Lower to a full stretch'],
      mistake: { label: 'Lifting chest off the pad', segs: ['torsoU'], at: 'chest', pose: { root: { pitch: 18 }, spine: -10 } }
    });
    const sA = P({ root: { pitch: 26 }, spine: 6, legs: { flex: 26, knee: 22 }, arms: { flex: 120, abd: 14, elb: 10, rot: 90 } });
    const sB = P({ root: { pitch: 26 }, spine: 6, legs: { flex: 26, knee: 22 }, arms: { flex: 0, abd: 14, elb: 8, rot: 90 } });
    def('sapull', 'Straight-Arm Pulldown', {
      view: 'side', seq: rep(sA, sB, { liftLabel: 'Sweep down', lowerLabel: 'Arms up slowly' }), muscles: ['lats', 'back'], anchor: 'feet',
      eq: J => [tower(0, 70), EQ.pulley([0, 195, 66]), EQ.cable([0, 195, 66], mid(J)), EQ.bar(V.add(J.limbs.ra.hand, [-8, 0, 0]), V.add(J.limbs.la.hand, [8, 0, 0]), 1.5, 'metal')],
      points: [{ j: 'la.elbow', t: 'Arms stay straight' }], cues: ['Hinge slightly, back flat', 'Sweep the bar down to the thighs', 'Feel the lats, not the triceps'],
      mistake: { label: 'Bending elbows into a pushdown', segs: ['fa'], at: 'la.elbow', pose: { arms: { elb: 80, flex: 30 } } }
    });
  }
  // ---- legs ----
  {
    const feet = { ll: [B.hipHalf + 6, B.sole, 2], rl: [-B.hipHalf - 6, B.sole, 2] };
    const sqA = P({ ik: feet, legs: { rot: 10 }, arms: { flex: 90, abd: 34, hz: 70, elb: 150, rot: 0 } });
    const sqB = P({ root: { y: 52, z: -18, pitch: 34 }, spine: 6, neck: -26, ik: feet, legs: { rot: 14 }, kneePole: { ll: [0.5, 0, 1], rl: [-0.5, 0, 1] }, arms: { flex: 90, abd: 34, hz: 70, elb: 150, rot: 0 } });
    def('frontsquat', 'Front Dumbbell Squats', {
      view: 'angle', seq: [{ pose: sqA, dur: 0 }, { pose: sqB, dur: 2200, phase: 'Sit down', breath: 'Inhale', ease: 'sine', effort: [0.3, 0.9] }, { pose: sqB, dur: 300, phase: 'Bottom', breath: 'Hold', effort: [1, 1] }, { pose: sqA, dur: 1500, phase: 'Stand up', breath: 'Exhale', ease: 'io', effort: [1, 0.3] }, { pose: sqA, dur: 450, phase: 'Stand tall', breath: 'Breathe', effort: [0.3, 0.3] }],
      muscles: ['quads', 'glutes', 'adductors'], eq: J => dumbbell(V.add(mid(J), [0, 4, 4]), [0, 1, 0], 10),
      points: [{ j: 'll.knee', t: 'Knees track over toes' }, { j: 'chest', t: 'Chest up', dy: -24 }], cues: ['Feet shoulder width, dumbbell at chest', 'Sit back and down, heels flat', 'Drive up through the whole foot'],
      mistake: { label: 'Knees caving in', segs: ['th', 'shin'], at: 'll.knee', pose: { kneePole: { ll: [-0.9, 0, 1], rl: [0.9, 0, 1] } } }
    });
    const eA = seated(52, { spine: -8, arms: { flex: 10, abd: 18, elb: 40 }, legs: { flex: 90, knee: 90, ank: 0 } });
    const eB = seated(52, { spine: -8, arms: { flex: 10, abd: 18, elb: 40 }, legs: { flex: 90, knee: 4, ank: -10 } });
    def('legext', 'Leg Extensions', {
      view: 'side', seq: rep(eA, eB, { liftLabel: 'Extend', lowerLabel: 'Lower slowly' }), muscles: ['quads'],
      eq: J => [seat(0, 52, { h: 58, dz: -4 }), EQ.box([0, 30, 14], [8, 44, 8], 'frame'), EQ.bar(V.add(J.limbs.rl.ankle, [-12, 2, 5]), V.add(J.limbs.ll.ankle, [12, 2, 5]), 4, 'pad')],
      points: [{ j: 'll.knee', t: 'Knee in line with the pivot' }], cues: ['Pad on the lower shins', 'Extend fully and squeeze', 'Lower for 3 seconds'],
      mistake: { label: 'Kicking up with momentum', segs: ['shin'], at: 'll.ankle', pose: { spine: -20, root: { pitch: -10 } } }
    });
    const cA = P({ root: { y: 58, z: 0, pitch: 90 }, neck: -70, arms: { flex: 150, abd: 30, elb: 80, rot: 0 }, legs: { flex: 0, knee: 4, ank: 40 } });
    const cB = P({ root: { y: 58, z: 0, pitch: 90 }, neck: -70, arms: { flex: 150, abd: 30, elb: 80, rot: 0 }, legs: { flex: 0, knee: 118, ank: 40 } });
    def('legcurl', 'Leg Curls', {
      view: 'side', seq: rep(cA, cB, { liftLabel: 'Curl up', lowerLabel: 'Lower slowly' }), muscles: ['hamstrings', 'calves'],
      eq: J => [bench(-10, 110, 48, 34), EQ.bar(V.add(J.limbs.rl.ankle, [-12, 5, -2]), V.add(J.limbs.ll.ankle, [12, 5, -2]), 4, 'pad')],
      points: [{ j: 'pelvis', t: 'Hips pressed down', dy: -16 }], cues: ['Lie flat, knees just off the pad', 'Curl heels toward glutes', 'Lower slowly'],
      mistake: { label: 'Hips lifting off the bench', segs: ['pelvis', 'torsoL'], at: 'pelvis', pose: { root: { pitch: 70, y: 66 } } }
    });
    const lf = { ll: [B.hipHalf + 5, 20, 22], rl: [-B.hipHalf - 5, 20, 22] };
    const lpA = P({ root: { y: 50, z: -30, pitch: -48 }, neck: 20, ik: { ll: [B.hipHalf + 6, 66, 4], rl: [-B.hipHalf - 6, 66, 4] }, arms: { flex: 20, abd: 22, elb: 30 } });
    const lpB = P({ root: { y: 50, z: -30, pitch: -48 }, neck: 20, ik: { ll: [B.hipHalf + 6, 92, 46], rl: [-B.hipHalf - 6, 92, 46] }, arms: { flex: 20, abd: 22, elb: 30 } });
    def('legpress', 'Leg Press', {
      view: 'side', seq: rep(lpA, lpB, { liftLabel: 'Press', lowerLabel: 'Bend knees slowly' }), muscles: ['quads', 'glutes', 'hamstrings'],
      eq: J => [EQ.box([0, 44, -34], [34, 7, 40], 'pad', 3), EQ.box([0, 74, -58], [34, 56, 7], 'pad', 3), footPlate(J), EQ.bar([30, 40, 10], [30, 120, 90], 1.6, 'frame'), EQ.bar([-30, 40, 10], [-30, 120, 90], 1.6, 'frame'), EQ.box([0, 20, -30], [10, 40, 40], 'frame')],
      points: [{ j: 'll.knee', t: 'Don\'t lock the knees' }], cues: ['Feet hip width on the platform', 'Lower until knees are ~90°', 'Press through the heels'],
      mistake: { label: 'Lower back lifting off the pad', segs: ['torsoL', 'pelvis'], at: 'pelvis', pose: { root: { pitch: -20 }, spine: 26 } }
    });
    const calfA = P({ legs: { ank: 14, knee: 2 }, root: { y: 96 + 10 }, arms: { flex: 18, abd: 14, elb: 40 } });
    const calfB = P({ legs: { ank: -32, knee: 2 }, root: { y: 96 + 10 + 9 }, arms: { flex: 18, abd: 14, elb: 40 } });
    def('calf', 'Calf Raises', {
      view: 'side', seq: rep(calfA, calfB, { liftLabel: 'Rise up', lowerLabel: 'Lower heels below' }), muscles: ['calves'],
      eq: J => [EQ.box([0, 4.5, 16], [60, 9, 22], 'frame'), tower(36, 36, 140)],
      points: [{ j: 'll.ankle', t: 'Full stretch at the bottom' }], cues: ['Balls of feet on the step', 'Rise high and pause', 'Lower heels below the step'],
      mistake: { label: 'Bouncing / bending knees', segs: ['shin', 'th'], at: 'll.knee', pose: { legs: { knee: 30, flex: 20 } } }
    });
    const tbFeet = { ll: [B.hipHalf + 4, B.sole, 0], rl: [-B.hipHalf - 4, B.sole, 0] };
    const tbA = P({ root: { y: 70, z: -18, pitch: 54 }, spine: 4, neck: -42, ik: tbFeet, kneePole: { ll: [0.3, 0, 1], rl: [-0.3, 0, 1] }, arms: { flex: 62, abd: 10, elb: 4, rot: 90 } });
    const tbB = P({ ik: tbFeet, arms: { flex: 2, abd: 12, elb: 4, rot: 90 } });
    def('trapbar', 'Trap Bar Deadlifts', {
      view: 'angle', seq: rep(tbA, tbB, { liftLabel: 'Stand up', lowerLabel: 'Hinge down' }), muscles: ['glutes', 'hamstrings', 'quads', 'lowback', 'traps'],
      eq: J => { const h = mid(J); return [EQ.bar(V.add(J.limbs.la.hand, [0, 0, -14]), V.add(J.limbs.la.hand, [0, 0, 14]), 1.6, 'metal'), EQ.bar(V.add(J.limbs.ra.hand, [0, 0, -14]), V.add(J.limbs.ra.hand, [0, 0, 14]), 1.6, 'metal'), EQ.bar(V.add(J.limbs.la.hand, [0, 0, -14]), V.add(J.limbs.ra.hand, [0, 0, -14]), 1.4, 'metal'), EQ.bar(V.add(J.limbs.la.hand, [0, 0, 14]), V.add(J.limbs.ra.hand, [0, 0, 14]), 1.4, 'metal'), EQ.disc(V.add(h, [44, 0, 0]), [1, 0, 0], 22), EQ.disc(V.add(h, [-44, 0, 0]), [1, 0, 0], 22)]; },
      points: [{ j: 'chest', t: 'Flat back throughout', dy: -24 }, { j: 'pelvis', t: 'Drive hips forward' }], cues: ['Stand in the middle, grip handles', 'Brace, push the floor away', 'Lock out with hips, lower under control'],
      mistake: { label: 'Rounded lower back', segs: ['torsoL', 'torsoU'], at: 'waist', pose: { spine: 48, root: { pitch: 34 } } }
    });
  }
  // ---- core ----
  {
    const crA = P({ root: { y: 12, z: 0, pitch: -90 }, neck: 8, arms: { flex: 160, abd: 40, hz: 0, elb: 140, rot: 0 }, legs: { flex: 50, abd: 10, knee: 100, ank: 10 } });
    const crB = P({ root: { y: 12, z: 0, pitch: -90 }, spine: 50, neck: 20, arms: { flex: 160, abd: 40, hz: 0, elb: 140, rot: 0 }, legs: { flex: 50, abd: 10, knee: 100, ank: 10 } });
    def('crunch', 'Ab Crunches', {
      view: 'side', seq: rep(crA, crB, { liftLabel: 'Curl up', lowerLabel: 'Lower slowly', lift: 1200, lower: 1800 }), muscles: ['abs'],
      eq: () => under(EQ.box([0, 0.8, 0], [60, 1.6, 170], 'pad', 2)), points: [{ j: 'waist', t: 'Lower back stays down' }],
      cues: ['Knees bent, feet flat', 'Curl shoulders off the floor', 'Don\'t pull on your neck'],
      mistake: { label: 'Pulling on the neck', segs: ['neck'], at: 'neckTop', pose: { neck: 60, arms: { elb: 160, flex: 175 } } }
    });
    const pl = { la: [B.shoulderHalf - 2, 4, 52], ra: [-B.shoulderHalf + 2, 4, 52] };
    const plA = P({ root: { y: 22, z: -20, pitch: 79 }, neck: -70, ik: { la: pl.la, ra: pl.ra }, legs: { flex: -1, knee: 2, ank: 64 }, pole: { la: [0, 0, -1], ra: [0, 0, -1] } });
    const plB = P({ root: { y: 21.4, z: -20, pitch: 79 }, neck: -70, ik: { la: pl.la, ra: pl.ra }, legs: { flex: -1, knee: 2, ank: 64 }, pole: { la: [0, 0, -1], ra: [0, 0, -1] } });
    def('plank', 'Plank', {
      view: 'side', hold: true, seq: [{ pose: plA, dur: 0 }, { pose: plB, dur: 2600, phase: 'Hold – breathe in', breath: 'Inhale', ease: 'sine', effort: [0.8, 0.9] }, { pose: plA, dur: 2600, phase: 'Hold – breathe out', breath: 'Exhale', ease: 'sine', effort: [0.9, 0.8] }],
      muscles: ['abs', 'obliques', 'glutes', 'delts'], eq: () => under(EQ.box([0, 0.8, 0], [60, 1.6, 200], 'pad', 2)),
      points: [{ j: 'pelvis', t: 'Straight line head to heels', dy: -18 }], cues: ['Elbows under shoulders', 'Squeeze glutes and brace', 'Don\'t let hips sag or pike'],
      mistake: { label: 'Hips sagging', segs: ['torsoL', 'pelvis'], at: 'pelvis', pose: { root: { y: 14 }, spine: -18 } }
    });
    const rcA = P({ root: { y: 58, z: 0 }, legs: { flex: 90, knee: 90, ank: 30 }, ll: { flex: 90 }, arms: { flex: 160, abd: 20, elb: 130, rot: 0 } });
    // kneeling rope crunch
    const kA = P({ root: { y: 62, z: 0, pitch: 8 }, neck: 0, legs: { flex: 8, knee: 92, ank: 60 }, arms: { flex: 165, abd: 26, elb: 135, rot: 0 } });
    const kB = P({ root: { y: 58, z: 0, pitch: 24 }, spine: 52, neck: 10, legs: { flex: 20, knee: 92, ank: 60 }, arms: { flex: 165, abd: 26, elb: 135, rot: 0 } });
    def('ropecrunch', 'Rope Crunches for Sides', {
      view: 'angle', seq: rep(kA, kB, { liftLabel: 'Crunch down', lowerLabel: 'Rise slowly' }), muscles: ['abs', 'obliques'],
      eq: J => [tower(0, -30, 220), EQ.pulley([0, 210, -26]), EQ.cable([0, 210, -26], J.head), EQ.box([0, 1, 0], [50, 2, 80], 'pad', 2)],
      points: [{ j: 'waist', t: 'Curl the spine, hips still' }], cues: ['Kneel, rope by your head', 'Crunch ribs toward hips', 'Rise slowly, keep tension'],
      mistake: { label: 'Sitting back with the hips', segs: ['th', 'pelvis'], at: 'pelvis', pose: { root: { y: 44, pitch: 0 }, legs: { flex: 60 } } }
    });
    const wA = P({ root: { yaw: 0 }, twist: -38, legs: { abd: 12, knee: 14, flex: 8 }, arms: { flex: 120, abd: 30, hz: -40, elb: 8, rot: 0 }, la: { hz: 30 } });
    const wB = P({ root: { yaw: 0 }, twist: 38, legs: { abd: 12, knee: 22, flex: 14 }, arms: { flex: 30, abd: 30, hz: 50, elb: 8, rot: 0 }, ra: { hz: -30 } });
    def('woodchop', 'Wood Choppers', {
      view: 'front', seq: rep(wA, wB, { liftLabel: 'Chop down across', lowerLabel: 'Return slowly' }), muscles: ['obliques', 'abs', 'delts'],
      eq: J => [tower(80, -8, 210), EQ.pulley([80, 198, -8]), EQ.cable([80, 198, -8], mid(J)), EQ.box(mid(J), [6, 6, 6], 'metal')],
      points: [{ j: 'waist', t: 'Rotate through the torso' }], cues: ['Feet wide, arms long', 'Pull diagonally across the body', 'Pivot the back foot, control the return'],
      mistake: { label: 'Bending arms, no rotation', segs: ['fa', 'torsoU'], at: 'la.elbow', pose: { twist: 0, arms: { elb: 90 } } }
    });
  }
  // ---- bodyweight demos (from the brief) ----
  {
    const hands = { la: [B.shoulderHalf + 4, 2.5, 46], ra: [-B.shoulderHalf - 4, 2.5, 46] };
    const pole = { la: [0.7, 0, -1], ra: [-0.7, 0, -1] };
    const puA = P({ root: { y: 40, z: -30, pitch: 75 }, neck: -72, ik: hands, pole, legs: { flex: 0, knee: 0, ank: 60 } });
    const puB = P({ root: { y: 18, z: -30, pitch: 84 }, neck: -80, ik: hands, pole, legs: { flex: 0, knee: 0, ank: 70 } });
    def('pushup', 'Push-ups', {
      view: 'side', seq: rep(puA, puB, { liftLabel: 'Lower down', lowerLabel: 'Push up', lift: 1800, lower: 1200, squeeze: 200 }).map((k, i) => i === 1 ? Object.assign({}, k, { breath: 'Inhale', effort: [0.4, 0.9] }) : i === 3 ? Object.assign({}, k, { breath: 'Exhale', effort: [1, 0.5] }) : k),
      muscles: ['chest', 'triceps', 'frontdelts', 'abs'], eq: () => under(EQ.box([0, 0.8, 0], [70, 1.6, 200], 'pad', 2)), anchorFix: 'toes',
      points: [{ j: 'la.elbow', t: 'Elbows ~45°' }, { j: 'pelvis', t: 'Body in one line', dy: -16 }], cues: ['Hands just wider than shoulders', 'Lower chest to just above the floor', 'Keep a straight line, push the floor away'],
      mistake: { label: 'Hips sagging', segs: ['torsoL', 'pelvis'], at: 'pelvis', pose: { spine: -20, root: { y: 28 } } }
    });
    const feet = { ll: [B.hipHalf + 7, B.sole, 2], rl: [-B.hipHalf - 7, B.sole, 2] };
    const bA = P({ ik: feet, legs: { rot: 12 }, arms: { flex: 92, abd: 10, elb: 10 } });
    const bB = P({ root: { y: 54, z: -22, pitch: 38 }, spine: 4, neck: -30, ik: feet, legs: { rot: 14 }, kneePole: { ll: [0.5, 0, 1], rl: [-0.5, 0, 1] }, arms: { flex: 96, abd: 10, elb: 6 } });
    def('squat', 'Bodyweight Squats', {
      view: 'angle', seq: [{ pose: bA, dur: 0 }, { pose: bB, dur: 2000, phase: 'Sit down', breath: 'Inhale', ease: 'sine', effort: [0.3, 0.9] }, { pose: bB, dur: 300, phase: 'Bottom', breath: 'Hold', effort: [1, 1] }, { pose: bA, dur: 1400, phase: 'Stand up', breath: 'Exhale', ease: 'io', effort: [1, 0.3] }, { pose: bA, dur: 400, phase: 'Stand tall', breath: 'Breathe', effort: [0.3, 0.3] }],
      muscles: ['quads', 'glutes', 'hamstrings'], points: [{ j: 'll.knee', t: 'Knees over toes' }, { j: 'll.heel', t: 'Heels down', dy: 14 }],
      cues: ['Feet shoulder width, toes slightly out', 'Hips back and down, chest up', 'Thighs to parallel, drive up'],
      mistake: { label: 'Heels lifting / knees cave', segs: ['shin', 'foot'], at: 'll.knee', pose: { kneePole: { ll: [-0.8, 0, 1], rl: [0.8, 0, 1] }, root: { pitch: 15 } } }
    });
    const lgA = P({ ik: { ll: [B.hipHalf + 1, B.sole, 34], rl: [-B.hipHalf - 1, B.sole + 2, -44] }, rl: { ank: -40 }, root: { y: 92, z: -4 }, arms: { flex: 4, abd: 14, elb: 20 } });
    const lgB = P({ ik: { ll: [B.hipHalf + 1, B.sole, 34], rl: [-B.hipHalf - 1, B.sole + 2, -44] }, rl: { ank: -55 }, root: { y: 54, z: -6 }, kneePole: { rl: [0, -0.3, 1] }, arms: { flex: 4, abd: 14, elb: 20 } });
    def('lunge', 'Lunges', {
      view: 'side', seq: [{ pose: lgA, dur: 0 }, { pose: lgB, dur: 1800, phase: 'Lower down', breath: 'Inhale', ease: 'sine', effort: [0.3, 0.9] }, { pose: lgB, dur: 300, phase: 'Bottom', breath: 'Hold', effort: [1, 1] }, { pose: lgA, dur: 1300, phase: 'Drive up', breath: 'Exhale', ease: 'io', effort: [1, 0.3] }, { pose: lgA, dur: 400, phase: 'Reset', breath: 'Breathe', effort: [0.3, 0.3] }],
      muscles: ['quads', 'glutes', 'hamstrings'], points: [{ j: 'll.knee', t: 'Front knee over ankle' }, { j: 'rl.knee', t: 'Back knee toward floor', dy: 14 }],
      cues: ['Long stride, torso upright', 'Both knees bend to ~90°', 'Push through the front heel'],
      mistake: { label: 'Front knee past the toes, leaning', segs: ['shin', 'torsoU'], at: 'll.knee', pose: { root: { z: 12, pitch: 28 } } }
    });
    const jA = P({ ik: { ll: [B.hipHalf + 2, B.sole, 2], rl: [-B.hipHalf - 2, B.sole, 2] }, root: { y: 95 }, arms: { flex: 2, abd: 6, elb: 10 } });
    const jB = P({ ik: { ll: [B.hipHalf + 26, B.sole, 2], rl: [-B.hipHalf - 26, B.sole, 2] }, root: { y: 92 }, arms: { flex: 2, abd: 172, elb: 8, rot: 90 } });
    const jAir = P(merge(jB, { root: { y: 101 }, ik: { ll: [B.hipHalf + 16, B.sole + 9, 2], rl: [-B.hipHalf - 16, B.sole + 9, 2] }, legs: { ank: 30 } }));
    const jAir2 = P(merge(jA, { root: { y: 101 }, ik: { ll: [B.hipHalf + 14, B.sole + 9, 2], rl: [-B.hipHalf - 14, B.sole + 9, 2] }, legs: { ank: 30 }, arms: { abd: 90 } }));
    def('jumpjack', 'Jumping Jacks', {
      view: 'front', seq: [{ pose: jA, dur: 0 }, { pose: jAir, dur: 260, phase: 'Jump out', breath: 'Breathe', ease: 'out', effort: [0.5, 0.8] }, { pose: jB, dur: 220, phase: 'Land wide, arms up', breath: 'Breathe', ease: 'in', effort: [0.8, 0.7] }, { pose: jAir2, dur: 260, phase: 'Jump in', breath: 'Breathe', ease: 'out', effort: [0.7, 0.8] }, { pose: jA, dur: 220, phase: 'Land soft', breath: 'Breathe', ease: 'in', effort: [0.8, 0.5] }],
      muscles: ['calves', 'delts', 'glutes', 'adductors'], points: [{ j: 'll.ankle', t: 'Land softly on the balls of feet', dy: 16 }],
      cues: ['Jump feet wide as arms go overhead', 'Land softly, knees soft', 'Keep a steady rhythm']
    });
    const mh = { la: [B.shoulderHalf, 2.5, 52], ra: [-B.shoulderHalf, 2.5, 52] };
    const mBase = { root: { y: 46, z: -24, pitch: 70 }, neck: -60, ik: mh, pole: { la: [0.2, 0, -1], ra: [-0.2, 0, -1] } };
    const mA = P(merge(mBase, { ll: { flex: 95, knee: 120, ank: 30 }, rl: { flex: -2, knee: 4, ank: 64 } }));
    const mB = P(merge(mBase, { rl: { flex: 95, knee: 120, ank: 30 }, ll: { flex: -2, knee: 4, ank: 64 } }));
    def('mtclimber', 'Mountain Climbers', {
      view: 'side', seq: [{ pose: mA, dur: 0 }, { pose: mB, dur: 420, phase: 'Switch', breath: 'Breathe', ease: 'io', effort: [0.7, 0.9] }, { pose: mA, dur: 420, phase: 'Switch', breath: 'Breathe', ease: 'io', effort: [0.7, 0.9] }],
      muscles: ['abs', 'quads', 'delts', 'obliques'], eq: () => under(EQ.box([0, 0.8, 0], [70, 1.6, 200], 'pad', 2)),
      points: [{ j: 'la.wrist', t: 'Shoulders over wrists' }, { j: 'pelvis', t: 'Hips low and level', dy: -16 }], cues: ['High plank, shoulders over hands', 'Drive knees to chest one at a time', 'Hips stay level'],
      mistake: { label: 'Hips piking up', segs: ['pelvis', 'torsoL'], at: 'pelvis', pose: { root: { y: 70, pitch: 50 } } }
    });
    // burpee: stand → squat (hands down) → plank → push-up → plank → squat → jump
    const fw = { ll: [B.hipHalf + 3, B.sole, 2], rl: [-B.hipHalf - 3, B.sole, 2] };
    const hb = { la: [B.shoulderHalf + 2, 2.5, 34], ra: [-B.shoulderHalf - 2, 2.5, 34] };
    const s1 = P({ ik: fw, arms: { flex: 4, abd: 10, elb: 14 } });
    const s2 = P({ root: { y: 44, z: -12, pitch: 52 }, neck: -40, ik: Object.assign({}, fw, hb), kneePole: { ll: [0.4, 0, 1], rl: [-0.4, 0, 1] } });
    const s3 = P({ root: { y: 40, z: -62, pitch: 75 }, neck: -70, ik: { la: hb.la, ra: hb.ra }, pole: { la: [0.7, 0, -1], ra: [-0.7, 0, -1] }, legs: { flex: 0, knee: 0, ank: 60 } });
    const s4 = P(merge(s3, { root: { y: 19, pitch: 84 }, neck: -80, legs: { ank: 70 } }));
    const s6 = P({ root: { y: 108 }, ik: { ll: [B.hipHalf + 3, B.sole + 14, 2], rl: [-B.hipHalf - 3, B.sole + 14, 2] }, legs: { ank: 40 }, arms: { flex: 170, abd: 20, elb: 6 } });
    def('burpee', 'Burpees', {
      view: 'side', seq: [{ pose: s1, dur: 0 }, { pose: s2, dur: 600, phase: 'Squat, hands down', breath: 'Inhale', ease: 'io', effort: [0.3, 0.6] }, { pose: s3, dur: 380, phase: 'Jump feet back', breath: 'Breathe', ease: 'io', effort: [0.6, 0.7] }, { pose: s4, dur: 520, phase: 'Push-up down', breath: 'Inhale', ease: 'sine', effort: [0.7, 1] }, { pose: s3, dur: 420, phase: 'Push up', breath: 'Exhale', ease: 'io', effort: [1, 0.7] }, { pose: s2, dur: 380, phase: 'Jump feet in', breath: 'Breathe', ease: 'io', effort: [0.7, 0.8] }, { pose: s6, dur: 420, phase: 'Jump up', breath: 'Exhale', ease: 'out', effort: [0.9, 1] }, { pose: s1, dur: 360, phase: 'Land softly', breath: 'Breathe', ease: 'in', effort: [0.8, 0.3] }, { pose: s1, dur: 400, phase: 'Reset', breath: 'Breathe', effort: [0.3, 0.3] }],
      muscles: ['quads', 'glutes', 'chest', 'triceps', 'abs', 'delts'], eq: () => under(EQ.box([0, 0.8, -20], [70, 1.6, 220], 'pad', 2)),
      points: [{ j: 'pelvis', t: 'Plank in one straight line', dy: -16 }], cues: ['Squat and place hands down', 'Jump back to plank, do a push-up', 'Jump feet in, then jump up with arms high'],
      mistake: { label: 'Sagging plank', segs: ['torsoL', 'pelvis'], at: 'pelvis', pose: { spine: -18 } }
    });
  }

  /* ================= timeline ================= */
  function cycleOf(ex) {
    if (ex._cyc) return ex._cyc;
    const seq = ex.seq; let t = 0; const keys = [];
    for (let i = 1; i < seq.length; i++) { keys.push({ i, t0: t, t1: t + seq[i].dur }); t += seq[i].dur; }
    return (ex._cyc = { keys, total: t });
  }
  function poseAt(ex, t, mistake) {
    const seq = ex.seq, cyc = cycleOf(ex);
    t = ((t % cyc.total) + cyc.total) % cyc.total;
    let k = cyc.keys[cyc.keys.length - 1];
    for (const kk of cyc.keys) if (t < kk.t1) { k = kk; break; }
    const from = seq[k.i - 1].pose, to = seq[k.i].pose, f = seq[k.i];
    const lin = k.t1 > k.t0 ? clamp((t - k.t0) / (k.t1 - k.t0), 0, 1) : 1;
    const e = (EASE[f.ease] || easeIO)(lin);
    let pose = mixPose(from, to, e);
    const eff = f.effort ? f.effort[0] + (f.effort[1] - f.effort[0]) * lin : 0.5;
    if (mistake && ex.mistake) {
      // apply the mistake more strongly the harder the rep
      const bad = P(ex.mistake.pose, pose);
      pose = mixPose(pose, bad, 0.35 + 0.65 * eff);
    }
    // subtle breathing (chest expands on inhale)
    const bphase = f.breath === 'Inhale' ? lin : f.breath === 'Exhale' ? 1 - lin : f.breath === 'Hold' ? 1 : 0.5 + 0.5 * Math.sin(t / 700);
    pose._breath = bphase;
    return { pose, phase: f.phase || '', breath: f.breath || 'Breathe', effort: eff, key: k.i, lin, t, total: cyc.total, rep: 0 };
  }
  function skeleton(ex, pose) {
    const J = solve(pose);
    if (ex._anchor) {
      const now = anchorPoint(ex, J);
      if (now) shift(J, V.sub(ex._anchor, now));
    }
    return J;
  }
  function anchorPoint(ex, J) {
    if (ex.anchor === 'feet') return V.lerp(J.limbs.ll.heel, J.limbs.rl.heel, 0.5);
    if (ex.anchorFix === 'toes') return V.lerp(J.limbs.ll.toe, J.limbs.rl.toe, 0.5);
    return null;
  }
  function prep(ex) {
    if (ex._ready) return;
    ex._ready = true;
    const J0 = solve(ex.seq[0].pose);
    ex._anchor = anchorPoint(ex, J0);
  }
  // fit: sample the whole cycle once per view so the framing never jumps
  function fitFor(ex, view, W, H) {
    const key = view + ':' + W + 'x' + H;
    ex._fit = ex._fit || {};
    if (ex._fit[key]) return ex._fit[key];
    prep(ex);
    const Rcam = camera(view), cyc = cycleOf(ex);
    let x0 = 1e9, x1 = -1e9, y0 = 1e9, y1 = -1e9;
    const addP = p => { const c = M.v(Rcam, p); x0 = Math.min(x0, c[0]); x1 = Math.max(x1, c[0]); y0 = Math.min(y0, c[1]); y1 = Math.max(y1, c[1]); };
    for (let i = 0; i <= 24; i++) {
      const f = poseAt(ex, cyc.total * i / 24, false), J = skeleton(ex, f.pose);
      [J.head, J.pelvis, J.chest].forEach(addP);
      addP(V.add(J.head, [0, B.headR, 0]));
      for (const k in J.limbs) { const L = J.limbs[k]; ['hand', 'elbow', 'toe', 'heel', 'knee', 'ankle'].forEach(q => L[q] && addP(L[q])); }
      if (ex.eq && i % 6 === 0) [].concat(ex.eq(J, {}) || []).flat(3).filter(Boolean).forEach(e => {
        if (e.t === 'bar' || e.t === 'cable') { addP(e.a); addP(e.b); }
        else if (e.t === 'disc') { addP(V.add(e.c, [0, e.r, 0])); addP(V.add(e.c, [0, -e.r, 0])); }
        else if ((e.t === 'box' || e.t === 'obox') && !e.under && Math.max(...e.s) < 120) { addP(V.add(e.c, V.mul(e.s, 0.5))); addP(V.sub(e.c, V.mul(e.s, 0.5))); }
      });
    }
    addP([0, 0, 0]);
    const padX = 0.06, padTop = 0.1, padBot = 0.08;
    const s = Math.min(W * (1 - 2 * padX) / Math.max(40, x1 - x0), H * (1 - padTop - padBot) / Math.max(40, y1 - y0));
    const ox = W / 2 - (x0 + x1) / 2 * s, oy = H * (1 - padBot) + y0 * s - (H * (1 - padTop - padBot) - (y1 - y0) * s) / 2;
    return (ex._fit[key] = { s, ox, oy: Math.max(oy, H * 0.5), _y0: y0 });
  }

  /* ================= players ================= */
  const live = new Set();
  let raf = 0, last = performance.now(), clock = 0;
  const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const io = 'IntersectionObserver' in window ? new IntersectionObserver(es => es.forEach(e => { e.target._vis = e.isIntersecting; })) : null;

  function setup(el) {
    const key = el.dataset.anim, ex = X[key]; if (!ex) return null;
    prep(ex);
    const big = el.classList.contains('big');
    const st = {
      key, ex, big, t: Number(el.dataset.offset) || 0, playing: !reduce || big, speed: 1, loop: true, view: el.dataset.view || ex.view || 'side',
      muscles: true, cues: true, mistake: false, step: false, stepTarget: null, clock: 0, effort: 0.5, lastDraw: 0, rep: 1
    };
    const cv = el.querySelector('canvas'); st.cv = cv; st.ctx = cv.getContext('2d');
    if (big) bindControls(el, st);
    el._st = st;
    return st;
  }
  function sizeCanvas(st) {
    const cv = st.cv, r = cv.getBoundingClientRect();
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const w = Math.max(60, Math.round(r.width)), h = Math.max(40, Math.round(r.height));
    if (cv.width !== Math.round(w * dpr) || cv.height !== Math.round(h * dpr)) { cv.width = Math.round(w * dpr); cv.height = Math.round(h * dpr); }
    st.W = w; st.H = h; st.dpr = dpr;
  }
  function draw(st, pal) {
    sizeCanvas(st);
    const ex = st.ex, f = poseAt(ex, st.t, st.mistake);
    st.effort = f.effort; st.clock = clock;
    const J = skeleton(ex, f.pose);
    const ctx = st.ctx; ctx.setTransform(st.dpr, 0, 0, st.dpr, 0, 0);
    render(ctx, st.W, st.H, ex, J, st, pal, fitFor(ex, st.view, st.W, st.H), { big: st.big });
    st.frame = f;
    if (st.big) updateHud(st, f);
  }
  function loop(now) {
    raf = 0;
    const dt = Math.min(64, now - last); last = now; clock += dt;
    const pal = palette();
    let any = false;
    for (const el of live) {
      if (!el.isConnected) { live.delete(el); continue; }
      const st = el._st || setup(el); if (!st) { live.delete(el); continue; }
      if (el._vis === false) continue;
      any = true;
      const cyc = cycleOf(st.ex).total;
      if (st.playing) {
        const before = st.t;
        st.t += dt * st.speed;
        if (st.stepTarget != null && st.t >= st.stepTarget) { st.t = st.stepTarget; st.playing = false; st.stepTarget = null; }
        if (!st.loop && Math.floor(st.t / cyc) > Math.floor(before / cyc)) { st.t = Math.floor(st.t / cyc) * cyc - 1; st.playing = false; }
      }
      // thumbnails render at ~30 fps to save battery
      if (!st.big && now - st.lastDraw < 32) continue;
      st.lastDraw = now;
      draw(st, pal);
    }
    if (live.size && (any || true) && !document.hidden) raf = requestAnimationFrame(loop);
  }
  document.addEventListener('visibilitychange', () => { if (!document.hidden && live.size && !raf) { last = performance.now(); raf = requestAnimationFrame(loop); } });

  /* ---------- big player controls ---------- */
  function bindControls(el, st) {
    el.addEventListener('click', e => {
      const b = e.target.closest('[data-ac]'); if (!b) { if (e.target.closest('canvas')) toggle(); return; }
      e.preventDefault(); e.stopPropagation();
      const a = b.dataset.ac, cyc = cycleOf(st.ex);
      if (a === 'play') toggle();
      else if (a === 'speed') { st.speed = Number(b.dataset.v); }
      else if (a === 'replay') { st.t = 0; st.playing = true; st.stepTarget = null; }
      else if (a === 'next' || a === 'prev') {
        const base = Math.floor(st.t / cyc.total) * cyc.total, local = st.t - base;
        const bounds = cyc.keys.map(k => k.t1);
        let tgt;
        if (a === 'next') { tgt = bounds.find(x => x > local + 5); if (tgt == null) tgt = cyc.total + cyc.keys[0].t1; st.stepTarget = base + tgt; st.playing = true; }
        else { const prev = [0].concat(bounds).filter(x => x < local - 5); tgt = prev.length > 1 ? prev[prev.length - 2] : 0; st.t = base + tgt; st.playing = false; st.stepTarget = null; }
      }
      else if (a === 'loop') st.loop = !st.loop;
      else if (a === 'view') { st.view = b.dataset.v; }
      else if (a === 'muscles') st.muscles = !st.muscles;
      else if (a === 'mistake') { st.mistake = !st.mistake; st.t = 0; st.playing = true; }
      syncControls(el, st);
      if (!raf) raf = requestAnimationFrame(loop);
      if (!st.playing) draw(st, palette());
    });
    function toggle() { st.playing = !st.playing; st.stepTarget = null; syncControls(el, st); if (!raf) raf = requestAnimationFrame(loop); }
    syncControls(el, st);
  }
  function syncControls(el, st) {
    el.querySelectorAll('[data-ac]').forEach(b => {
      const a = b.dataset.ac;
      let on = false;
      if (a === 'speed') on = Number(b.dataset.v) === st.speed;
      else if (a === 'view') on = b.dataset.v === st.view;
      else if (a === 'loop') on = st.loop;
      else if (a === 'muscles') on = st.muscles;
      else if (a === 'mistake') on = st.mistake;
      b.classList.toggle('on', on);
      if (a === 'play') { b.innerHTML = st.playing ? ICON.pause : ICON.play; b.setAttribute('aria-label', st.playing ? 'Pause' : 'Play'); }
    });
    el.classList.toggle('bad', st.mistake);
  }
  function updateHud(st, f) {
    const el = st.cv.closest('.demo');
    const ph = el.querySelector('.ph'); if (ph) ph.textContent = st.mistake ? '✕ ' + (st.ex.mistake ? st.ex.mistake.label : 'Mistake') : f.phase;
    const rp = el.querySelector('.rp'); if (rp) rp.textContent = st.ex.hold ? 'Hold' : 'Rep ' + (Math.floor(st.t / f.total) % 12 + 1);
    const br = el.querySelector('.br');
    if (br) { br.dataset.b = f.breath; br.querySelector('b').textContent = f.breath; const k = f.breath === 'Inhale' ? f.lin : f.breath === 'Exhale' ? 1 - f.lin : f.breath === 'Hold' ? 1 : 0.5; br.style.setProperty('--k', k.toFixed(3)); }
    const cue = el.querySelector('.cue');
    if (cue && st.ex.cues) { const i = Math.min(st.ex.cues.length - 1, Math.floor((f.t / f.total) * st.ex.cues.length)); const txt = st.mistake ? (st.ex.mistake ? 'Avoid: ' + st.ex.mistake.label.toLowerCase() : '') : st.ex.cues[i]; if (cue._t !== txt) { cue._t = txt; cue.textContent = txt; cue.classList.remove('in'); void cue.offsetWidth; cue.classList.add('in'); } }
    const bar = el.querySelector('.tl i'); if (bar) bar.style.width = ((f.t / f.total) * 100).toFixed(1) + '%';
  }
  const ICON = {
    play: '<svg viewBox="0 0 24 24" width="18" height="18"><path d="M8 5.5v13l11-6.5z" fill="currentColor"/></svg>',
    pause: '<svg viewBox="0 0 24 24" width="18" height="18"><rect x="6.5" y="5" width="4" height="14" rx="1.2" fill="currentColor"/><rect x="13.5" y="5" width="4" height="14" rx="1.2" fill="currentColor"/></svg>',
    replay: '<svg viewBox="0 0 24 24" width="17" height="17" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"><path d="M4 12a8 8 0 1 0 2.4-5.7M4 4v4h4"/></svg>',
    prev: '<svg viewBox="0 0 24 24" width="17" height="17"><path d="M7 6v12M18 6l-9 6 9 6z" fill="currentColor" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round"/></svg>',
    next: '<svg viewBox="0 0 24 24" width="17" height="17"><path d="M17 6v12M6 6l9 6-9 6z" fill="currentColor" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round"/></svg>',
    loop: '<svg viewBox="0 0 24 24" width="17" height="17" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M17 2l3 3-3 3"/><path d="M4 11V9a4 4 0 0 1 4-4h12M7 22l-3-3 3-3"/><path d="M20 13v2a4 4 0 0 1-4 4H4"/></svg>'
  };
  const CSS = `
html .demo canvas{display:block;width:100%;height:100%}
html .demo.thumb{aspect-ratio:10/7}
html .demo.big{aspect-ratio:auto;padding:0;line-height:1.3}
html .demo.big .stage{position:relative;aspect-ratio:4/3;max-height:58vh}
html .demo.big .ph,html .demo.big .rp{position:absolute;top:10px;font:700 12px/1.2 Inter,system-ui,sans-serif;padding:5px 10px;border-radius:999px;z-index:2}
html .demo.big .ph{left:10px;background:var(--grad,#6366f1);color:#fff}.demo.big.bad .ph{background:#e2364f}
html .demo.big .rp{right:10px;background:rgba(10,12,20,.72);color:#fff}
html .demo .br{position:absolute;left:10px;bottom:10px;display:flex;align-items:center;gap:8px;font:600 12px Inter,system-ui,sans-serif;color:var(--ink,#111);background:color-mix(in srgb,var(--cardS,#fff) 80%,transparent);backdrop-filter:blur(8px);padding:5px 10px 5px 5px;border-radius:999px;border:1px solid var(--line,#0001)}
html .demo .br i{width:20px;height:20px;border-radius:50%;background:radial-gradient(circle,var(--g1,#8b93ff) 0 35%,transparent 36%),color-mix(in srgb,var(--g2,#6366f1) 25%,transparent);transform:scale(calc(.55 + .45 * var(--k,.5)));transition:transform .15s linear}
html .demo .br[data-b=Exhale] i{background:radial-gradient(circle,#34e3a6 0 35%,transparent 36%),rgba(52,227,166,.22)}
html .demo .cue{min-height:38px;padding:10px 12px 0;font:600 14px/1.35 Inter,system-ui,sans-serif;color:var(--ink,#111)}
html .demo .cue.in{animation:cueIn .4s ease both}@keyframes cueIn{from{opacity:0;transform:translateY(4px)}to{opacity:1;transform:none}}
html .demo .tl{height:3px;margin:10px 12px 0;border-radius:3px;background:var(--card2,#0001);overflow:hidden}.demo .tl i{display:block;height:100%;background:var(--grad,#6366f1);border-radius:3px}
html .demo .ctl{display:flex;flex-wrap:wrap;gap:6px;align-items:center;padding:10px 10px 12px}
html .demo .ctl button{min-height:36px;min-width:36px;padding:0 10px;border-radius:12px;border:1px solid var(--line,#0002);background:var(--card2,#f2f3f7);color:var(--ink,#111);font:650 12.5px Inter,system-ui,sans-serif;display:inline-grid;place-items:center;cursor:pointer}
html .demo .ctl button.on{background:var(--grad,#6366f1);color:#fff;border-color:transparent}
html .demo .ctl .pp{min-width:46px;background:var(--grad,#6366f1);color:#fff;border-color:transparent}
html .demo .ctl .grp{display:inline-flex;gap:4px;padding:3px;border-radius:14px;background:var(--card2,#f2f3f7)}
html .demo .ctl .grp button{min-height:30px;border:0;background:transparent}
html .demo .ctl .grp button.on{background:var(--cardS,#fff);color:var(--ink,#111);box-shadow:0 1px 4px rgba(0,0,0,.15)}
html .demo .ctl .sp{flex:1}
html .demo .ctl .warn.on{background:#e2364f}
html[data-theme=dark] .demo canvas{filter:none!important}
html .demo.big{background:var(--card,#fff);border:1px solid var(--line,#0001);border-radius:20px;overflow:hidden;max-width:520px;margin:10px 0}
html .demo.big .stage{background:var(--bg,#f4f5f9)}`;
  function injectCss() { if (document.getElementById('saianim-css')) return; const s = document.createElement('style'); s.id = 'saianim-css'; s.textContent = CSS; document.head.appendChild(s); }

  function html(key, opts) {
    const ex = X[key]; if (!ex) return '';
    injectCss();
    opts = opts || {};
    if (!opts.big) return `<div class="demo thumb" data-anim="${key}" data-offset="${opts.offset || 0}"><canvas role="img" aria-label="Animated demo: ${NAMES[key] || key}"></canvas></div>`;
    const views = [['side', 'Side'], ['angle', '45°'], ['front', 'Front']];
    return `<div class="demo big" data-anim="${key}" data-offset="0">
      <div class="stage"><canvas role="img" aria-label="Animated demo: ${NAMES[key] || key}. Tap to pause."></canvas><span class="ph"></span><span class="rp"></span><span class="br" aria-live="off"><i></i><b>Breathe</b></span></div>
      <div class="tl"><i></i></div>
      <div class="cue" aria-live="polite"></div>
      <div class="ctl">
        <button data-ac="play" class="pp" aria-label="Pause">${ICON.pause}</button>
        <button data-ac="prev" aria-label="Previous step">${ICON.prev}</button>
        <button data-ac="next" aria-label="Next step">${ICON.next}</button>
        <button data-ac="replay" aria-label="Replay">${ICON.replay}</button>
        <button data-ac="loop" aria-label="Loop">${ICON.loop}</button>
        <span class="grp">${[0.5, 1, 1.5, 2].map(v => `<button data-ac="speed" data-v="${v}">${v}×</button>`).join('')}</span>
        <span class="grp">${views.map(([v, l]) => `<button data-ac="view" data-v="${v}">${l}</button>`).join('')}</span>
        <button data-ac="muscles">Muscles</button>
        ${ex.mistake ? '<button data-ac="mistake" class="warn">Common mistake</button>' : ''}
      </div></div>`;
  }

  window.SaiAnim = {
    has: key => !!X[key],
    list: () => Object.keys(X),
    name: key => NAMES[key] || key,
    muscles: key => (X[key] && X[key].muscles) ? X[key].muscles.slice() : [],
    html,
    mount(root) {
      injectCss();
      (root || document).querySelectorAll('.demo[data-anim]').forEach(el => { if (!live.has(el) && X[el.dataset.anim]) { live.add(el); if (io) io.observe(el); } });
      if (!raf) { last = performance.now(); raf = requestAnimationFrame(loop); }
      if (reduce) for (const el of live) { const st = el._st || setup(el); if (st) draw(st, palette()); }
    },
    _x: X, _solve: solve, _poseAt: poseAt
  };
})();
