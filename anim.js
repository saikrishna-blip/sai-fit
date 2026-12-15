/* Sai Fit – animated exercise demos.
 * A small 2D body rig (side or front view) moves between a start pose (A) and an end pose (B)
 * with the guide's tempo: lift in ~1.5 s, short squeeze, lower in ~2.5 s, short pause.
 * Angles are in degrees: 0 = pointing down, 90 = forward (side view) / outward (front view), 180 = up.
 */
(function () {
  const L = { torso: 34, neck: 4, head: 7.5, ua: 19, fa: 17, th: 24, sh: 23, ft: 8 };
  const GROUND = 128;
  const rad = d => d * Math.PI / 180;
  const dir = (a, l) => [Math.sin(rad(a)) * l, Math.cos(rad(a)) * l];
  const add = (p, v) => [p[0] + v[0], p[1] + v[1]];
  const lerp = (a, b, k) => a + (b - a) * k;
  const ease = k => k < 0.5 ? 4 * k * k * k : 1 - Math.pow(-2 * k + 2, 3) / 2;

  /* ---------- pose helpers ---------- */
  function mix(A, B, k) {
    if (typeof A === 'number') return lerp(A, B, k);
    if (Array.isArray(A)) return A.map((v, i) => mix(v, B[i], k));
    if (A && typeof A === 'object') { const o = {}; for (const key in A) o[key] = B && key in B ? mix(A[key], B[key], k) : A[key]; return o; }
    return A;
  }
  function side(P) { // P: {hip:[x,y], t, arm:{u,f,rel}, arm2?, leg:{th,sh,ft}, leg2?}
    const J = { view: 'side' };
    J.hip = P.hip;
    J.sho = add(P.hip, [Math.sin(rad(P.t)) * L.torso, -Math.cos(rad(P.t)) * L.torso]);
    J.neck = add(J.sho, [Math.sin(rad(P.t)) * L.neck, -Math.cos(rad(P.t)) * L.neck]);
    J.head = add(J.neck, [Math.sin(rad(P.t + (P.hd || 0))) * L.head, -Math.cos(rad(P.t + (P.hd || 0))) * L.head]);
    const arm = a => { const off = a.rel ? P.t : 0; const e = add(J.sho, dir(a.u + off, L.ua)); return { e, w: add(e, dir(a.f + off, L.fa)) }; };
    const leg = g => { const k = add(J.hip, dir(g.th, L.th)); const an = add(k, dir(g.sh, L.sh)); return { k, a: an, toe: add(an, dir(g.ft == null ? 90 : g.ft, L.ft)) }; };
    J.armN = arm(P.arm); J.armF = arm(P.arm2 || P.arm);
    J.legN = leg(P.leg); J.legF = leg(P.leg2 || P.leg);
    J.farShift = P.arm2 || P.leg2 ? [0, 0] : [-2.5, -1.5];
    return J;
  }
  function front(P) { // P: {hip:[cx,y], r:{u,f}, l:{u,f}, seat, legs}
    const J = { view: 'front' };
    const c = P.hip; J.hip = c;
    J.sc = add(c, [0, -L.torso]);
    J.head = add(J.sc, [0, -L.neck - L.head]);
    const arm = (a, s) => { const sh = add(J.sc, [11 * s, 2]); const e = add(sh, [Math.sin(rad(a.u)) * L.ua * s, Math.cos(rad(a.u)) * L.ua]); return { s: sh, e, w: add(e, [Math.sin(rad(a.f)) * L.fa * s, Math.cos(rad(a.f)) * L.fa]) }; };
    J.R = arm(P.r, 1); J.L = arm(P.l || P.r, -1);
    const leg = s => {
      const h = add(c, [6 * s, 0]);
      if (P.seat) { const k = add(h, [4 * s, 6]); return { h, k, a: add(k, [0, L.sh]) }; }
      const sp = P.legs || 4; const k = add(h, [Math.sin(rad(sp)) * L.th * s, Math.cos(rad(sp)) * L.th]); return { h, k, a: add(k, [Math.sin(rad(sp)) * L.sh * s, Math.cos(rad(sp)) * L.sh]) };
    };
    J.LR = leg(1); J.LL = leg(-1);
    return J;
  }

  /* ---------- drawing ---------- */
  const C = { near: '#2f6b4f', far: '#7fa892', skin: '#2f6b4f', eq: '#4b5563', eqL: '#9ca3af', cab: '#6b7280', acc: '#ff7a1a', pad: '#cbd5d1' };
  const ln = (a, b, w, c, o) => `<line x1="${a[0].toFixed(1)}" y1="${a[1].toFixed(1)}" x2="${b[0].toFixed(1)}" y2="${b[1].toFixed(1)}" stroke="${c}" stroke-width="${w}" stroke-linecap="round"${o ? ` opacity="${o}"` : ''}/>`;
  const circ = (p, r, c, extra) => `<circle cx="${p[0].toFixed(1)}" cy="${p[1].toFixed(1)}" r="${r}" fill="${c}"${extra || ''}/>`;
  const rect = (x, y, w, h, c, rx) => `<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="${rx == null ? 2 : rx}" fill="${c}"/>`;
  const poly = (pts, w, c) => `<polyline points="${pts.map(p => p.map(v => v.toFixed(1)).join(',')).join(' ')}" fill="none" stroke="${c}" stroke-width="${w}" stroke-linecap="round" stroke-linejoin="round"/>`;
  const dumb = (p, horiz) => horiz ? `${ln(add(p, [-7, 0]), add(p, [7, 0]), 2.4, C.eq)}${rect(p[0] - 9, p[1] - 4.5, 3.5, 9, C.eq, 1)}${rect(p[0] + 5.5, p[1] - 4.5, 3.5, 9, C.eq, 1)}` : `${ln(add(p, [0, -6]), add(p, [0, 6]), 2.4, C.eq)}${rect(p[0] - 4.5, p[1] - 8, 9, 3.5, C.eq, 1)}${rect(p[0] - 4.5, p[1] + 4.5, 9, 3.5, C.eq, 1)}`;
  const plate = (p, r) => `${circ(p, r || 8, C.eq)}${circ(p, (r || 8) * 0.35, C.eqL)}`;
  const cable = (a, p) => `${ln(a, p, 1, C.cab, 0.9)}${circ(a, 2.6, C.eq)}`;
  const tower = x => `${rect(x - 2, 8, 4, GROUND - 8, C.pad, 1)}`;
  const bench = (x1, x2, y) => `${rect(x1, y, x2 - x1, 5, C.eq, 2)}${rect(x1 + 6, y + 5, 3, GROUND - y - 5, C.eqL, 0)}${rect(x2 - 9, y + 5, 3, GROUND - y - 5, C.eqL, 0)}`;

  function body(J) {
    if (J.view === 'side') {
      const f = J.farShift, sh = p => add(p, f);
      const far = `${poly([sh(J.hip), sh(J.legF.k), sh(J.legF.a), sh(J.legF.toe)], 8.5, C.far)}${poly([sh(J.sho), sh(J.armF.e), sh(J.armF.w)], 6, C.far)}`;
      const torso = ln(J.hip, J.sho, 13, C.near) + ln(J.sho, J.neck, 6, C.near) + circ(J.head, L.head, C.near);
      const nearLeg = `${ln(J.hip, J.legN.k, 10, C.near)}${ln(J.legN.k, J.legN.a, 8, C.near)}${ln(J.legN.a, J.legN.toe, 5, C.near)}`;
      const nearArm = `${ln(J.sho, J.armN.e, 7, C.near)}${ln(J.armN.e, J.armN.w, 6, C.near)}${circ(J.armN.w, 3.4, C.near)}`;
      return { far, near: torso + nearLeg + nearArm };
    }
    const legs = [J.LR, J.LL].map(g => `${ln(g.h, g.k, 9.5, C.near)}${ln(g.k, g.a, 8, C.near)}${ln(g.a, add(g.a, [g === J.LR ? 4 : -4, 0]), 5, C.near)}`).join('');
    const torso = ln(J.hip, J.sc, 18, C.near) + ln(add(J.sc, [-11, 2]), add(J.sc, [11, 2]), 7, C.near) + ln(J.sc, add(J.sc, [0, -L.neck]), 6, C.near) + circ(J.head, L.head, C.near);
    const arms = [J.R, J.L].map(a => `${ln(a.s, a.e, 7, C.near)}${ln(a.e, a.w, 6, C.near)}${circ(a.w, 3.4, C.near)}`).join('');
    return { far: '', near: legs + torso + arms };
  }

  /* ---------- exercises ---------- */
  const stand = { th: 0, sh: 0, ft: 90 };
  const seatLeg = { th: 90, sh: 0, ft: 90 };
  const S = (o) => Object.assign({ hip: [100, 81], t: 0, leg: stand }, o);
  const X = {
    bench: { view: 'side', A: S({ hip: [122, 94], t: -90, hd: 0, arm: { u: 105, f: 195 }, leg: { th: 78, sh: 0 } }), B: S({ hip: [122, 94], t: -90, arm: { u: 178, f: 180 }, leg: { th: 78, sh: 0 } }),
      bg: () => bench(58, 150, 99) + rect(70, 40, 3, 88, C.pad, 1), fg: J => plate(J.armN.w, 9) },
    pecdeck: { view: 'front', A: { hip: [100, 96], seat: 1, r: { u: 92, f: 178 } }, B: { hip: [100, 96], seat: 1, r: { u: 25, f: 172 } },
      bg: () => rect(88, 54, 24, 46, C.pad, 4) + rect(84, 98, 32, 6, C.eq, 2) + rect(98, 104, 4, 24, C.eqL, 0), fg: J => [J.R, J.L].map(a => rect(a.w[0] - 3, a.w[1] - 9, 6, 18, C.eqL, 3)).join('') },
    lateral: { view: 'front', A: { hip: [100, 80], r: { u: 10, f: 8 } }, B: { hip: [100, 80], r: { u: 86, f: 84 } }, fg: J => dumb(J.R.w, true) + dumb(J.L.w, true) },
    dbpress: { view: 'front', A: { hip: [100, 96], seat: 1, r: { u: 96, f: 176 } }, B: { hip: [100, 96], seat: 1, r: { u: 160, f: 172 } },
      bg: () => rect(90, 50, 20, 50, C.pad, 4) + rect(84, 98, 32, 6, C.eq, 2) + rect(98, 104, 4, 24, C.eqL, 0), fg: J => dumb(J.R.w, true) + dumb(J.L.w, true) },
    pushdown: { view: 'side', A: S({ t: 12, arm: { u: 4, f: 150 } }), B: S({ t: 12, arm: { u: 4, f: 8 } }), bg: () => tower(158), fg: J => cable([158, 14], J.armN.w) + ln(add(J.armN.w, [-5, 0]), add(J.armN.w, [5, 0]), 3, C.eq) },
    crosscable: { view: 'front', A: { hip: [100, 80], r: { u: -35, f: -150 }, l: { u: 6, f: 4 } }, B: { hip: [100, 80], r: { u: 28, f: 18 }, l: { u: 6, f: 4 } }, bg: () => tower(40), fg: J => cable([40, 14], J.R.w) },
    crunch: { view: 'side', A: S({ hip: [104, 118], t: -88, arm: { u: 150, f: 205, rel: 1 }, leg: { th: 145, sh: 30 } }), B: S({ hip: [104, 118], t: -55, arm: { u: 150, f: 205, rel: 1 }, leg: { th: 145, sh: 30 } }), bg: () => rect(40, 124, 130, 4, C.pad, 2) },
    plank: { view: 'side', hold: true, A: S({ hip: [109, 112.5], t: -79, arm: { u: 0, f: -90 }, leg: { th: 79, sh: 79, ft: 0 } }), B: S({ hip: [109, 114], t: -80, arm: { u: 0, f: -90 }, leg: { th: 80, sh: 80, ft: 0 } }), bg: () => rect(40, 124, 130, 4, C.pad, 2) },
    latpull: { view: 'side', A: S({ hip: [96, 98], t: -8, arm: { u: 168, f: 172 }, leg: seatLeg }), B: S({ hip: [96, 98], t: -14, arm: { u: -18, f: 158 }, leg: seatLeg }),
      bg: () => bench(80, 112, 100) + rect(108, 88, 16, 6, C.eq, 3) + rect(150, 6, 4, 122, C.pad, 1), fg: J => cable([100, 6], J.armN.w) + ln(add(J.armN.w, [-9, 0]), add(J.armN.w, [9, 0]), 3, C.eq) },
    cablerow: { view: 'side', A: S({ hip: [70, 110], t: 8, arm: { u: 86, f: 88 }, leg: { th: 80, sh: 112, ft: 180 } }), B: S({ hip: [70, 110], t: -4, arm: { u: -50, f: 88 }, leg: { th: 80, sh: 112, ft: 180 } }),
      bg: () => rect(54, 112, 32, 5, C.eq, 2) + rect(118, 88, 4, 36, C.eqL, 1) + tower(170), fg: J => cable([170, 104], J.armN.w) + rect(J.armN.w[0] - 2, J.armN.w[1] - 5, 4, 10, C.eq, 2) },
    reardeltm: { view: 'front', A: { hip: [100, 96], seat: 1, r: { u: 82, f: 60 } }, B: { hip: [100, 96], seat: 1, r: { u: 92, f: 92 } }, bg: () => rect(88, 58, 24, 42, C.pad, 4) + rect(84, 98, 32, 6, C.eq, 2) + rect(98, 104, 4, 24, C.eqL, 0), fg: J => [J.R, J.L].map(a => rect(a.w[0] - 2.5, a.w[1] - 7, 5, 14, C.eqL, 2)).join('') },
    revpull: null, neutralpull: null,
    curl: { view: 'side', A: S({ arm: { u: 2, f: 4 } }), B: S({ arm: { u: -10, f: 158 } }), fg: J => dumb(J.armN.w, true) },
    ezcurl: { view: 'side', A: S({ arm: { u: 4, f: 8 } }), B: S({ arm: { u: -6, f: 160 } }), fg: J => plate(J.armN.w, 6) },
    ropecrunch: { view: 'side', A: S({ hip: [96, 104], t: 4, arm: { u: 165, f: 210, rel: 1 }, leg: { th: 0, sh: -90, ft: -90 } }), B: S({ hip: [96, 104], t: 72, arm: { u: 165, f: 210, rel: 1 }, leg: { th: 6, sh: -90, ft: -90 } }),
      bg: () => tower(150), fg: J => cable([120, 8], J.armN.w) },
    woodchop: { view: 'front', A: { hip: [100, 80], legs: 10, r: { u: 140, f: 145 }, l: { u: -140, f: -135 } }, B: { hip: [100, 80], legs: 10, r: { u: -25, f: -30 }, l: { u: 30, f: 35 } },
      bg: () => tower(168), fg: J => cable([168, 12], J.R.w) + rect(J.R.w[0] - 3, J.R.w[1] - 3, 6, 6, C.eq, 1) },
    frontsquat: { view: 'side', A: S({ arm: { u: 25, f: 170, rel: 1 } }), B: S({ hip: [82, 103], t: 34, arm: { u: 25, f: 170, rel: 1 }, leg: { th: 80, sh: -15, ft: 90 } }), fg: J => dumb(J.armN.w) },
    legext: { view: 'side', A: S({ hip: [92, 96], t: -6, arm: { u: 15, f: 45 }, leg: { th: 90, sh: 2, ft: 90 } }), B: S({ hip: [92, 96], t: -6, arm: { u: 15, f: 45 }, leg: { th: 90, sh: 86, ft: 170 } }),
      bg: () => rect(72, 98, 44, 6, C.eq, 2) + rect(68, 56, 8, 44, C.pad, 3) + rect(92, 104, 4, 24, C.eqL, 0), fg: J => circ(add(J.legN.a, [2, 4]), 4.5, C.eq) },
    legcurl: { view: 'side', A: S({ hip: [104, 93], t: -92, arm: { u: -95, f: -60 }, leg: { th: 92, sh: 92, ft: 180 } }), B: S({ hip: [104, 93], t: -92, arm: { u: -95, f: -60 }, leg: { th: 92, sh: 205, ft: 270 } }),
      bg: () => bench(54, 132, 99), fg: J => circ(add(J.legN.a, [0, -6]), 4.5, C.eq) },
    calf: { view: 'side', A: S({ hip: [103.2, 64.8], arm: { u: 25, f: 60 }, leg: { th: 0, sh: 0, ft: 105 } }), B: S({ hip: [106.5, 56.9], arm: { u: 25, f: 60 }, leg: { th: 0, sh: 0, ft: 30 } }),
      bg: () => rect(100, 112, 34, 16, C.eqL, 2) + rect(132, 60, 3, 68, C.pad, 1) },
    incline: { view: 'side', A: S({ hip: [118, 98], t: -55, arm: { u: 115, f: 192 }, leg: { th: 70, sh: 0 } }), B: S({ hip: [118, 98], t: -55, arm: { u: 168, f: 168 }, leg: { th: 70, sh: 0 } }),
      bg: () => `<line x1="122" y1="100" x2="88" y2="51" stroke="${C.eq}" stroke-width="5" stroke-linecap="round"/>` + rect(100, 100, 40, 5, C.eq, 2) + rect(112, 105, 3, 23, C.eqL, 0), fg: J => plate(J.armN.w, 8) },
    hilofly: { view: 'front', A: { hip: [100, 80], r: { u: 125, f: 120 } }, B: { hip: [100, 80], r: { u: -12, f: -18 } }, bg: () => tower(30) + tower(170), fg: J => cable([30, 12], J.L.w) + cable([170, 12], J.R.w) },
    smpress: { view: 'front', A: { hip: [100, 96], seat: 1, r: { u: 96, f: 176 } }, B: { hip: [100, 96], seat: 1, r: { u: 158, f: 170 } },
      bg: () => rect(90, 50, 20, 50, C.pad, 4) + rect(84, 98, 32, 6, C.eq, 2) + rect(98, 104, 4, 24, C.eqL, 0) + rect(56, 20, 4, 108, C.pad, 1) + rect(140, 20, 4, 108, C.pad, 1), fg: J => [J.R, J.L].map(a => rect(a.w[0] - 3, a.w[1] - 3, 6, 6, C.eq, 2)).join('') },
    ohext: { view: 'side', A: S({ hip: [100, 96], arm: { u: 176, f: -15 }, leg: seatLeg }), B: S({ hip: [100, 96], arm: { u: 176, f: 178 }, leg: seatLeg }), bg: () => bench(84, 116, 100), fg: J => dumb(J.armN.w) },
    sacable: { view: 'side', A: S({ t: 6, arm: { u: 2, f: 150 }, arm2: { u: 10, f: 20 } }), B: S({ t: 6, arm: { u: 2, f: 6 }, arm2: { u: 10, f: 20 } }), bg: () => tower(158), fg: J => cable([158, 14], J.armN.w) },
    csrow: { view: 'side', A: S({ hip: [82, 96], t: 52, arm: { u: 0, f: 0 }, leg: { th: -8, sh: 10, ft: 90 } }), B: S({ hip: [82, 96], t: 52, arm: { u: -78, f: 12 }, leg: { th: -8, sh: 10, ft: 90 } }),
      bg: () => `<line x1="84" y1="100" x2="118" y2="70" stroke="${C.eq}" stroke-width="5" stroke-linecap="round"/>` + rect(98, 88, 3, 40, C.eqL, 0), fg: J => dumb(J.armN.w, true) },
    sapull: { view: 'side', A: S({ t: 22, arm: { u: 150, f: 150 } }), B: S({ t: 22, arm: { u: 8, f: 8 } }), bg: () => tower(168), fg: J => cable([168, 14], J.armN.w) + ln(add(J.armN.w, [0, -4]), add(J.armN.w, [0, 4]), 3, C.eq) },
    reardeltfly: null,
    hammer: { view: 'side', A: S({ arm: { u: 2, f: 4 } }), B: S({ arm: { u: -10, f: 156 } }), fg: J => dumb(J.armN.w) },
    preacher: { view: 'side', A: S({ hip: [86, 96], t: 8, arm: { u: 62, f: 60 }, leg: seatLeg }), B: S({ hip: [86, 96], t: 8, arm: { u: 62, f: 196 }, leg: seatLeg }),
      bg: () => `<line x1="104" y1="70" x2="124" y2="88" stroke="${C.pad}" stroke-width="7" stroke-linecap="round"/>` + rect(116, 88, 3, 40, C.eqL, 0) + bench(70, 102, 100), fg: J => plate(J.armN.w, 6) },
    legpress: { view: 'side', A: S({ hip: [72, 100], t: -62, arm: { u: 20, f: 60 }, leg: { th: 150, sh: 62, ft: 150 } }), B: S({ hip: [72, 100], t: -62, arm: { u: 20, f: 60 }, leg: { th: 122, sh: 120, ft: 150 } }),
      bg: () => `<line x1="40" y1="76" x2="74" y2="104" stroke="${C.pad}" stroke-width="7" stroke-linecap="round"/>` + rect(56, 104, 30, 5, C.eq, 2) + `<line x1="96" y1="122" x2="150" y2="66" stroke="${C.pad}" stroke-width="3"/>`,
      fg: J => `<line x1="${(J.legN.a[0] - 6).toFixed(1)}" y1="${(J.legN.a[1] - 10).toFixed(1)}" x2="${(J.legN.a[0] + 8).toFixed(1)}" y2="${(J.legN.a[1] + 8).toFixed(1)}" stroke="${C.eq}" stroke-width="5" stroke-linecap="round"/>` },
    trapbar: { view: 'side', A: S({ hip: [84, 100], t: 45, arm: { u: 0, f: 0 }, leg: { th: 75, sh: -20, ft: 90 } }), B: S({ arm: { u: 0, f: 0 } }), fg: J => ln(add(J.armN.w, [-14, 0]), add(J.armN.w, [14, 0]), 3, C.eq) + plate(add(J.armN.w, [-16, 0]), 8) }
  };
  X.revpull = Object.assign({}, X.latpull, { B: S({ hip: [96, 98], t: -10, arm: { u: -8, f: 165 }, leg: seatLeg }) });
  X.neutralpull = Object.assign({}, X.latpull, { B: S({ hip: [96, 98], t: -12, arm: { u: -12, f: 162 }, leg: seatLeg }) });
  X.reardeltfly = X.reardeltm;

  /* ---------- player ---------- */
  const LIFT = 1500, SQUEEZE = 350, LOWER = 2400, PAUSE = 450, CYCLE = LIFT + SQUEEZE + LOWER + PAUSE;
  function frame(key, t) {
    const x = X[key]; if (!x) return null;
    let k, phase;
    if (x.hold) { k = (Math.sin(t / 900) + 1) / 2; phase = 'Hold – breathe'; }
    else {
      const c = t % CYCLE;
      if (c < LIFT) { k = ease(c / LIFT); phase = 'Lift'; }
      else if (c < LIFT + SQUEEZE) { k = 1; phase = 'Squeeze'; }
      else if (c < LIFT + SQUEEZE + LOWER) { k = 1 - ease((c - LIFT - SQUEEZE) / LOWER); phase = 'Lower slowly'; }
      else { k = 0; phase = 'Pause'; }
    }
    const P = mix(x.A, x.B, k);
    const J = x.view === 'side' ? side(P) : front(P);
    const ghost = x.view === 'side' ? side(x.A) : front(x.A);
    const b = body(J), g = body(ghost);
    const svg = `<ellipse cx="${(J.view === 'side' ? (J.legN.a[0] + J.hip[0]) / 2 : 100).toFixed(1)}" cy="${GROUND + 1}" rx="34" ry="3.5" fill="#0002"/>`
      + `<line x1="10" y1="${GROUND + 0.5}" x2="190" y2="${GROUND + 0.5}" stroke="#d5dbd7" stroke-width="1.5"/>`
      + (x.bg ? x.bg() : '')
      + `<g opacity=".14">${g.far}${g.near}</g>`
      + b.far + b.near + (x.fg ? x.fg(J) : '');
    return { svg, phase, rep: Math.floor(t / CYCLE) + 1 };
  }

  const live = new Set();
  let raf = 0, t0 = performance.now();
  const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;
  function loop(now) {
    raf = 0;
    for (const el of live) {
      if (!el.isConnected) { live.delete(el); continue; }
      if (el._vis === false) continue;
      const f = frame(el.dataset.anim, reduce ? 0 : now - t0 + (Number(el.dataset.offset) || 0));
      if (!f) continue;
      el.querySelector('g.fig').innerHTML = f.svg;
      const ph = el.querySelector('.ph'); if (ph) ph.textContent = f.phase;
      const rp = el.querySelector('.rp'); if (rp) rp.textContent = 'Rep ' + ((f.rep - 1) % 12 + 1);
    }
    if (live.size && !reduce) raf = requestAnimationFrame(loop);
  }
  const io = 'IntersectionObserver' in window ? new IntersectionObserver(es => es.forEach(e => { e.target._vis = e.isIntersecting; })) : null;

  window.SaiAnim = {
    has: key => !!X[key],
    /** HTML for a demo box; call SaiAnim.mount(root) after inserting it. */
    html: (key, opts) => X[key] ? `<div class="demo${opts && opts.big ? ' big' : ''}" data-anim="${key}" data-offset="${(opts && opts.offset) || 0}"><svg viewBox="0 0 200 140" role="img" aria-label="Animated demo"><rect width="200" height="140" fill="#f6f7f6"/><g class="fig"></g></svg>${opts && opts.big ? '<span class="ph"></span><span class="rp"></span>' : ''}</div>` : '',
    mount(root) {
      (root || document).querySelectorAll('.demo[data-anim]').forEach(el => { if (!live.has(el)) { live.add(el); if (io) io.observe(el); } });
      if (!raf) raf = requestAnimationFrame(loop);
      if (reduce) loop(performance.now());
    }
  };
})();
