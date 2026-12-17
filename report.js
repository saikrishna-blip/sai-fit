/* Sai Fit – day-end report. SaiReport.html(data, fontCss) returns a full A4 HTML document. */
(function () {
  const esc = v => String(v ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const fmt = n => n == null || n === '' ? '–' : Number(n).toLocaleString('en-IN');
  const pct = (v, t) => Math.max(0, Math.min(100, t ? v / t * 100 : 0));
  const verdict = s => s >= 85 ? ['Excellent day', 'Every box is close to ticked. Keep this rhythm.'] : s >= 65 ? ['Good day', 'Most targets hit. Small gaps to close tomorrow.'] : s >= 40 ? ['Needs work', 'Some key targets were missed today.'] : ['Off day', 'Reset tomorrow – start with the weigh-in and water.'];
  const ICON = { ok: '<path d="M5 12.5l4.2 4.2L19 7" stroke-width="2.6"/>', part: '<path d="M6 12h12" stroke-width="2.8"/>', miss: '<path d="M7 7l10 10M17 7L7 17" stroke-width="2.6"/>' };
  const ic = s => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round">${ICON[s]}</svg>`;

  function ring(score) {
    const r = 46, C = 2 * Math.PI * r, off = C * (1 - score / 100);
    return `<svg viewBox="0 0 120 120" class="ringsvg"><defs><linearGradient id="rgR" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#ffb36b"/><stop offset=".5" stop-color="#ff4d6d"/><stop offset="1" stop-color="#b53cff"/></linearGradient></defs>
      <circle cx="60" cy="60" r="${r}" fill="none" stroke="rgba(255,255,255,.12)" stroke-width="11"/>
      <circle cx="60" cy="60" r="${r}" fill="none" stroke="url(#rgR)" stroke-width="11" stroke-linecap="round" stroke-dasharray="${C.toFixed(1)}" stroke-dashoffset="${off.toFixed(1)}" transform="rotate(-90 60 60)"/></svg>`;
  }
  function spark(vals, avg) {
    const v = vals.filter(x => x != null); if (v.length < 2) return '<div class="mute s">Not enough weigh-ins yet</div>';
    const W = 300, H = 70, lo = Math.min(...v) - .3, hi = Math.max(...v) + .3;
    const X = i => 6 + i / (vals.length - 1) * (W - 12), Y = x => 6 + (hi - x) / (hi - lo) * (H - 16);
    const pts = vals.map((x, i) => x == null ? null : [X(i), Y(x)]).filter(Boolean);
    const d = pts.map((p, i) => (i ? 'L' : 'M') + p[0].toFixed(1) + ',' + p[1].toFixed(1)).join('');
    const a = d + `L${pts[pts.length - 1][0].toFixed(1)},${H}L${pts[0][0].toFixed(1)},${H}Z`;
    const lp = pts[pts.length - 1];
    return `<svg viewBox="0 0 ${W} ${H}" class="spark" preserveAspectRatio="none"><defs><linearGradient id="spA" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#ff4d6d" stop-opacity=".28"/><stop offset="1" stop-color="#b53cff" stop-opacity="0"/></linearGradient><linearGradient id="spL"><stop offset="0" stop-color="#ff8a3d"/><stop offset=".6" stop-color="#ff4d6d"/><stop offset="1" stop-color="#b53cff"/></linearGradient></defs>
      ${avg != null ? `<line x1="0" x2="${W}" y1="${Y(avg).toFixed(1)}" y2="${Y(avg).toFixed(1)}" stroke="#9aa0b8" stroke-dasharray="3 4" stroke-width="1"/>` : ''}
      <path d="${a}" fill="url(#spA)"/><path d="${d}" fill="none" stroke="url(#spL)" stroke-width="2.6" stroke-linejoin="round" stroke-linecap="round"/>
      <circle cx="${lp[0].toFixed(1)}" cy="${lp[1].toFixed(1)}" r="4.5" fill="#fff" stroke="#ff4d6d" stroke-width="2.5"/></svg>`;
  }
  const meter = (v, max) => `<span class="meter">${Array.from({ length: max }, (_, i) => `<i class="${i < v ? 'on' : ''}"></i>`).join('')}</span>`;

  function html(D, fontCss) {
    const [vt, vs] = verdict(D.score);
    const okN = D.items.filter(x => x[1] === 'ok').length;
    const w = D.weight, dW = w.today != null && w.prev != null ? Math.round((w.today - w.prev) * 10) / 10 : null;
    const toGoal = w.today != null && w.goal ? Math.round((w.today - w.goal) * 10) / 10 : null;
    const doneSets = D.exercises.reduce((a, e) => a + e.sets.filter(s => s[2]).length, 0), allSets = D.exercises.reduce((a, e) => a + e.sets.length, 0);
    const vol = D.exercises.reduce((a, e) => a + e.sets.reduce((b, s) => b + (s[0] || 0) * (s[1] || 0), 0), 0);
    const kcal = D.meals.reduce((a, m) => a + (m.status === 'Skipped' ? 0 : m.kcal || 0), 0), onPlan = D.meals.filter(m => m.status === 'On plan').length;
    const mCls = { 'On plan': 'g', 'Partly': 'y', 'Off plan': 'r', 'Skipped': 'k' };
    const mins = (a, b) => { if (!a || !b) return null; const [h1, m1] = a.split(':').map(Number), [h2, m2] = b.split(':').map(Number); return (h2 * 60 + m2) - (h1 * 60 + m1); };
    const gymMin = mins(D.gym.in, D.gym.out);
    return `<!DOCTYPE html><html><head><meta charset="utf-8"><title>Gnana Fit · Day report · ${esc(D.date)}</title><style>${fontCss || ''}
@page{size:A4;margin:0}
*{box-sizing:border-box;margin:0;padding:0}
html,body{width:210mm;background:#f4f5f9;color:#0f1222;font:9pt/1.4 Inter,system-ui,sans-serif;-webkit-print-color-adjust:exact;print-color-adjust:exact}
.page{width:210mm;height:297mm;position:relative;overflow:hidden}
h1,h2,h3,.num{font-family:Sora,Inter,sans-serif;letter-spacing:-.025em}
.mute{color:#5f6680}.s{font-size:8pt}
.hero{position:relative;color:#fff;padding:7mm 12mm 8mm;background:radial-gradient(70% 120% at 100% 0%,rgba(255,77,109,.75),transparent 60%),radial-gradient(60% 120% at 0% 100%,rgba(124,92,255,.7),transparent 65%),linear-gradient(150deg,#1d1636,#0b0c16);overflow:hidden}
.hero:after{content:"";position:absolute;right:-30mm;top:-30mm;width:90mm;height:90mm;border-radius:50%;background:radial-gradient(circle,rgba(255,170,90,.45),transparent 65%)}
.brand{display:flex;align-items:center;gap:7px;font:700 11pt Sora,sans-serif;position:relative;z-index:1}
.brand .mk{width:20px;height:20px;border-radius:7px;background:linear-gradient(135deg,#ff8a3d,#ff4d6d 55%,#b53cff);display:grid;place-content:center}
.brand b{background:linear-gradient(90deg,#ffb36b,#ff6f91);-webkit-background-clip:text;background-clip:text;color:transparent}
.brand .tag{margin-left:auto;font:600 7.5pt Inter,system-ui,sans-serif;letter-spacing:.14em;text-transform:uppercase;opacity:.7}
.hrow{display:flex;align-items:center;gap:8mm;margin-top:3mm;position:relative;z-index:1}
.hrow .l{flex:1}
.kick{font-size:8.5pt;letter-spacing:.12em;text-transform:uppercase;opacity:.7;font-weight:600}
.hero h1{font-size:25pt;line-height:1.02;font-weight:800;margin:1.5mm 0 1.5mm;background:linear-gradient(180deg,#fff 40%,#ffd9c7);-webkit-background-clip:text;background-clip:text;color:transparent}
.hero .sub{opacity:.78;font-size:9.5pt}
.verdict{display:inline-flex;align-items:center;gap:6px;margin-top:3mm;padding:4px 11px 4px 5px;border-radius:99px;background:rgba(255,255,255,.12);border:1px solid rgba(255,255,255,.22);font-weight:600;font-size:8.6pt}
.verdict i{width:16px;height:16px;border-radius:50%;background:linear-gradient(135deg,#3cf0b4,#12b886);display:grid;place-content:center;font-style:normal;color:#032016}
.verdict i svg{width:11px;height:11px}
.ring{position:relative;width:36mm;height:36mm;flex:none}
.ringsvg{width:100%;height:100%;filter:drop-shadow(0 6px 14px rgba(255,77,109,.45))}
.ring .c{position:absolute;inset:0;display:grid;place-content:center;text-align:center}
.ring .c b{font:800 22pt/1 Sora,Inter,system-ui,sans-serif;letter-spacing:-.04em}.ring .c b small{font-size:12pt}
.ring .c span{font-size:7.5pt;letter-spacing:.12em;text-transform:uppercase;opacity:.75;margin-top:3px}
.body{padding:0 10mm}
.kpis{display:grid;grid-template-columns:repeat(4,1fr);gap:3.2mm;margin-top:-6mm;position:relative;z-index:2}
.card{background:#fff;border-radius:4.2mm;box-shadow:0 1px 2px rgba(18,22,40,.05),0 8px 22px -14px rgba(18,22,40,.35);border:1px solid rgba(18,22,40,.06);padding:3mm 3.6mm}
.kpi .k{font-size:7pt;font-weight:600;letter-spacing:.1em;text-transform:uppercase;color:#5f6680;display:flex;align-items:center;gap:5px}
.kpi .k:before{content:"";width:6px;height:6px;border-radius:50%;background:var(--c)}
.kpi .v{font:700 15.5pt/1.15 Sora,Inter,system-ui,sans-serif;margin:.8mm 0 .5mm;letter-spacing:-.03em}.kpi .v small{font:600 8pt Inter,system-ui,sans-serif;color:#5f6680;letter-spacing:0}
.bar{height:5px;border-radius:9px;background:#eceef5;overflow:hidden;margin-top:1.6mm}.bar i{display:block;height:100%;border-radius:9px;background:linear-gradient(90deg,#ff8a3d,#ff4d6d,#b53cff)}
.bar.ok i{background:linear-gradient(90deg,#3cf0b4,#12b886)}
.delta{font-weight:600;font-size:7.8pt}.delta.dn{color:#0ea372}.delta.up{color:#e2364f}
.sec{margin-top:3mm}
.sh{display:flex;align-items:baseline;gap:8px;margin-bottom:1.6mm}
.sh h2{font-size:11.5pt;font-weight:700}.sh .r{margin-left:auto;font-size:8pt;color:#5f6680}
.status{display:grid;grid-template-columns:repeat(6,1fr);gap:2.4mm}
.st{border-radius:3.2mm;padding:2mm 2.4mm 1.9mm;border:1px solid transparent}
.st .ic{width:16px;height:16px;border-radius:5px;display:grid;place-content:center;margin-bottom:1.1mm}.st .ic svg{width:12px;height:12px}
.st b{display:block;font-size:8.3pt;line-height:1.2}.st span{font-size:7.4pt;color:#5f6680}
.st.ok{background:#e4f8f0;border-color:#bfeedd}.st.ok .ic{background:linear-gradient(135deg,#3cf0b4,#12b886);color:#032016}
.st.part{background:#fff6e0;border-color:#ffe3a3}.st.part .ic{background:linear-gradient(135deg,#ffe08a,#ffb703);color:#2a1d00}
.st.miss{background:#ffe9ee;border-color:#ffc6d2}.st.miss .ic{background:linear-gradient(135deg,#ff7a90,#e2364f);color:#fff}
.two{display:grid;grid-template-columns:1.55fr 1fr;gap:3.2mm}
table{width:100%;border-collapse:collapse}
th{font-size:6.6pt;letter-spacing:.1em;text-transform:uppercase;color:#5f6680;text-align:left;font-weight:600;padding:0 0 1mm}
td{padding:.7mm 0;border-top:1px solid #eef0f5;vertical-align:middle;font-size:8.4pt}
td.n{font-weight:600}td.n small{display:block;font-weight:500;color:#5f6680;font-size:6.9pt;line-height:1.2}
.sets{display:flex;gap:3px;flex-wrap:wrap}
.chip{font:600 7.4pt Inter,system-ui,sans-serif;padding:1.5px 5px;border-radius:5px;background:#f0f1f7;color:#2b3048;font-variant-numeric:tabular-nums}
.chip.ok{background:#e4f8f0;color:#08734f}.chip.no{background:#fff;border:1px dashed #cfd3e0;color:#9aa0b8}
td.vol{text-align:right;font-weight:700;font-variant-numeric:tabular-nums}
.gym{display:grid;grid-template-columns:repeat(2,1fr);gap:1.8mm}
.gym div{background:#f6f7fb;border-radius:3mm;padding:1.8mm 2.6mm}.gym b{display:block;font:700 10.5pt/1.25 Sora,Inter,system-ui,sans-serif;letter-spacing:-.02em}.gym span{font-size:7.2pt;color:#5f6680;text-transform:uppercase;letter-spacing:.08em;font-weight:600}
.big{grid-column:1/-1;background:linear-gradient(135deg,#1d1636,#3a1c4d)!important;color:#fff}.big span{color:rgba(255,255,255,.65)!important}.big b{font-size:15pt!important;background:linear-gradient(90deg,#ffb36b,#ff6f91,#c77dff);-webkit-background-clip:text;background-clip:text;color:transparent}
.meals{display:grid;grid-template-columns:repeat(4,1fr);gap:2.4mm}
.meal{border-radius:3.2mm;padding:2.2mm 2.6mm;background:#fff;border:1px solid rgba(18,22,40,.07);position:relative;overflow:hidden}
.meal:before{content:"";position:absolute;left:0;top:0;bottom:0;width:3px;background:var(--mc)}
.meal .t{display:flex;justify-content:space-between;font-size:7.2pt;color:#5f6680;font-weight:600;text-transform:uppercase;letter-spacing:.08em}
.meal h3{font-size:9pt;margin:1.4mm 0 .6mm;line-height:1.25}
.meal p{font-size:7.2pt;color:#5f6680;line-height:1.3;min-height:0}
.meal .f{display:flex;justify-content:space-between;align-items:center;margin-top:1.2mm}
.pill{font:700 6.8pt Inter,system-ui,sans-serif;padding:2px 7px;border-radius:99px;letter-spacing:.02em}
.pill.g{background:#e4f8f0;color:#08734f}.pill.y{background:#fff3d1;color:#8a5d00}.pill.r{background:#ffe3e9;color:#c0213a}.pill.k{background:#eef0f5;color:#5f6680}
.meal.g{--mc:#12b886}.meal.y{--mc:#ffb703}.meal.r{--mc:#e2364f}.meal.k{--mc:#c3c7d6}
.kc{font:700 8.4pt Sora,Inter,system-ui,sans-serif}
.three{display:grid;grid-template-columns:1.25fr 1fr 1fr;gap:3.2mm}
.spark{width:100%;height:15mm;display:block;margin-top:1mm}
.wk{display:grid;grid-template-columns:repeat(7,1fr);gap:1.6mm;margin-top:2mm;text-align:center}
.wk div{border-radius:2.6mm;padding:1.6mm 0;background:#f2f3f8;font-size:7pt;color:#5f6680;font-weight:600}
.wk div b{display:block;font:700 9pt Sora,Inter,system-ui,sans-serif;color:#0f1222}
.wk .done{background:#e4f8f0}.wk .done b{color:#08734f}
.wk .today{background:linear-gradient(135deg,#ff8a3d,#ff4d6d 55%,#b53cff);color:rgba(255,255,255,.85)}.wk .today b{color:#fff}
.wk .miss{background:#ffe9ee}.wk .miss b{color:#c0213a}
.well{display:grid;gap:2.2mm}
.well .r{display:flex;align-items:center;justify-content:space-between}
.well .r b{font-size:8.4pt}
.meter{display:inline-flex;gap:3px}.meter i{width:13px;height:6px;border-radius:3px;background:#e6e8f0}.meter i.on{background:linear-gradient(90deg,#ff8a3d,#ff4d6d)}
.meter.h i.on{background:linear-gradient(90deg,#3cf0b4,#12b886)}
.note{margin-top:2mm;font-size:8pt;line-height:1.45;background:#f6f7fb;border-radius:3mm;padding:2.4mm 3mm;color:#2b3048}
.page+.page{break-before:page}
.p2h{padding:7mm 12mm 6mm;color:#fff;background:radial-gradient(60% 140% at 100% 0%,rgba(255,77,109,.7),transparent 60%),radial-gradient(50% 140% at 0% 100%,rgba(124,92,255,.65),transparent 65%),linear-gradient(150deg,#1d1636,#0b0c16);display:flex;align-items:center;gap:10px}
.p2h .brand{flex:1}.p2h .d{font-size:8.5pt;opacity:.75;text-align:right}
.p2t{padding:6mm 10mm 0;display:flex;align-items:baseline;gap:8px}.p2t h2{font-size:15pt;font-weight:700}.p2t .r{margin-left:auto;font-size:8pt;color:#5f6680}
.ph{display:grid;grid-template-columns:repeat(2,1fr);gap:4mm;padding:4mm 10mm 0}
.ph figure{background:#fff;border-radius:4.2mm;border:1px solid rgba(18,22,40,.06);box-shadow:0 1px 2px rgba(18,22,40,.05),0 8px 22px -14px rgba(18,22,40,.35);overflow:hidden}
.ph .im{height:62mm;background:#eceef5 center/cover no-repeat;position:relative}
.ph .im .tg{position:absolute;left:2.6mm;top:2.6mm;font:700 7pt Inter,system-ui,sans-serif;letter-spacing:.06em;text-transform:uppercase;padding:3px 8px;border-radius:99px;background:rgba(11,12,22,.72);color:#fff}
.ph .im .tm{position:absolute;right:2.6mm;top:2.6mm;font:600 7pt Inter,system-ui,sans-serif;padding:3px 8px;border-radius:99px;background:rgba(255,255,255,.88);color:#0f1222}
.ph .none{display:grid;place-content:center;text-align:center;color:#9aa0b8;font-size:8pt;background:repeating-linear-gradient(45deg,#f2f3f8 0 8px,#eceef5 8px 16px)}
.ph .none svg{display:block;width:26px;height:26px;margin:0 auto 4px;stroke:#b4b9cc}
.ph figcaption{padding:2.6mm 3.4mm;display:flex;align-items:center;gap:8px}
.ph figcaption b{font-size:9pt}.ph figcaption span{font-size:7.6pt;color:#5f6680;display:block}
.ph figcaption .grow{flex:1}
.foot{position:absolute;left:10mm;right:10mm;bottom:5.5mm;display:flex;justify-content:space-between;font-size:7pt;color:#8a90a8;border-top:1px solid #e3e5ee;padding-top:2mm}
</style></head><body><div class="page">
<header class="hero">
  <div class="brand"><span class="mk"><svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="#fff" stroke-width="2.8" stroke-linecap="round"><path d="M6 7v10M3 9.5v5M18 7v10M21 9.5v5M6 12h12"/></svg></span>Gnana<b>Fit</b><span class="tag">Day-end report</span></div>
  <div class="hrow"><div class="l">
    <div class="kick">${esc(D.date)} · Week ${esc(D.week)}</div>
    <h1>${esc(D.dayTitle)}</h1>
    <div class="sub">${esc(D.name)} · ${esc(D.focus)}</div>
    <div class="verdict"><i>${ic('ok')}</i>${esc(vt)} · ${okN} of ${D.items.length} targets met</div><div class="sub" style="margin-top:1.6mm;font-size:8.2pt">${esc(vs)}</div>
  </div>
  <div class="ring">${ring(D.score)}<div class="c"><b class="num">${D.score}<small>%</small></b><span>Day score</span></div></div></div>
</header>
<div class="body">
  <div class="kpis">
    <div class="card kpi" style="--c:#b53cff"><div class="k">Weight</div><div class="v">${w.today ?? '–'}<small> kg</small></div><div class="s mute">${dW != null ? `<span class="delta ${dW <= 0 ? 'dn' : 'up'}">${dW <= 0 ? '▼' : '▲'} ${Math.abs(dW)} kg</span> vs last · ` : ''}7-day avg ${w.avg7 ?? '–'}</div></div>
    <div class="card kpi" style="--c:#12b886"><div class="k">Steps</div><div class="v">${fmt(D.steps.v)}</div><div class="s mute">Target ${fmt(D.steps.lo)}–${fmt(D.steps.hi)}</div><div class="bar ${D.steps.v >= D.steps.lo ? 'ok' : ''}"><i style="width:${pct(D.steps.v, D.steps.lo)}%"></i></div></div>
    <div class="card kpi" style="--c:#3a86ff"><div class="k">Water</div><div class="v">${D.water.v}<small> / ${D.water.t} L</small></div><div class="s mute">${D.water.v >= D.water.t ? 'Target reached' : `${Math.round((D.water.t - D.water.v) * 10) / 10} L short`}</div><div class="bar ${D.water.v >= D.water.t ? 'ok' : ''}"><i style="width:${pct(D.water.v, D.water.t)}%"></i></div></div>
    <div class="card kpi" style="--c:#ff8a3d"><div class="k">Calories</div><div class="v">${fmt(kcal)}<small> / ${fmt(D.kcalTarget)}</small></div><div class="s mute">${onPlan}/4 meals on plan</div><div class="bar ${kcal <= D.kcalTarget ? 'ok' : ''}"><i style="width:${pct(kcal, D.kcalTarget)}%"></i></div></div>
  </div>

  <section class="sec"><div class="sh"><h2>Day status</h2><span class="r">${okN} done · ${D.items.filter(x => x[1] === 'part').length} partly · ${D.items.filter(x => x[1] === 'miss').length} missed</span></div>
    <div class="status">${D.items.map(([l, s, d]) => `<div class="st ${s}"><div class="ic">${ic(s)}</div><b>${esc(l)}</b><span>${esc(d)}</span></div>`).join('')}</div></section>

  <section class="sec two">
    <div class="card"><div class="sh"><h2>Workout</h2><span class="r">${doneSets}/${allSets} sets · ${fmt(vol)} kg moved</span></div>
      <table><thead><tr><th style="width:38%">Exercise</th><th>Sets (kg × reps)</th><th style="text-align:right">Volume</th></tr></thead><tbody>
      ${D.exercises.length ? '' : '<tr><td colspan="3" class="mute" style="padding:6mm 0;text-align:center">No workout logged for this day</td></tr>'}${D.exercises.map(e => { const v = e.sets.reduce((b, s) => b + (s[0] || 0) * (s[1] || 0), 0); return `<tr><td class="n">${esc(e.n)}<small>Target ${esc(e.target)}</small></td><td><div class="sets">${e.sets.map(s => s[2] ? `<span class="chip ok">${s[0] ? s[0] + '×' : ''}${s[1]}${e.plank ? 's' : ''}</span>` : `<span class="chip no">–</span>`).join('')}</div></td><td class="vol">${v ? fmt(v) : (e.plank ? 'Hold' : 'BW')}</td></tr>`; }).join('')}
      </tbody></table></div>
    <div class="card"><div class="sh"><h2>Session</h2></div>
      <div class="gym">
        <div class="big"><span>Total volume</span><b>${fmt(vol)} kg</b></div>
        <div><span>Gym in → out</span><b>${esc(D.gym.in || '–')} → ${esc(D.gym.out || '–')}</b></div>
        <div><span>Time in gym</span><b>${gymMin ? gymMin + ' min' : '–'}</b></div>
        <div><span>Cardio</span><b>${D.gym.cardioMin || 0} min</b></div>
        <div><span>Machine</span><b style="font-size:10pt">${esc(D.gym.machine || '–')}</b></div>
        <div><span>Sets done</span><b style="font-size:10pt">${doneSets}/${allSets}</b></div>
        <div><span>Mobility</span><b style="font-size:10pt">${D.gym.mobility ? 'Done ✓' : 'Skipped'}</b></div>
      </div></div>
  </section>

  <section class="sec"><div class="sh"><h2>Nutrition</h2><span class="r">${fmt(kcal)} of ${fmt(D.kcalTarget)} kcal · ${esc(D.diet)}</span></div>
    <div class="meals">${D.meals.map((m, i) => `<div class="meal ${mCls[m.status] || 'k'}"><div class="t"><span>Meal ${i + 1}</span><span>${esc(m.time || '')}</span></div><h3>${esc(m.dish)}</h3><p>${esc(m.note || m.items || '')}</p><div class="f"><span class="pill ${mCls[m.status] || 'k'}">${esc(m.status || 'Not logged')}</span><span class="kc">${m.status === 'Skipped' ? '0' : fmt(m.kcal)} kcal</span></div></div>`).join('')}</div></section>

  <section class="sec three">
    <div class="card"><div class="sh"><h2>Weight trend</h2><span class="r">14 days</span></div>${spark(w.trend, w.avg7)}
      <div class="s mute" style="display:flex;justify-content:space-between;margin-top:1mm"><span>Start ${w.start ?? '–'} kg</span><span>${toGoal != null ? `${toGoal} kg to goal (${w.goal} kg)` : ''}</span></div></div>
    <div class="card"><div class="sh"><h2>This week</h2><span class="r">${D.weekDays.filter(x => x.s === 'done' || x.s === 'today').length}/6 sessions</span></div>
      <div class="wk">${D.weekDays.map(x => `<div class="${x.s}">${esc(x.d)}<b>${x.s === 'done' ? '✓' : x.n}</b></div>`).join('')}</div>
      <div class="s mute" style="margin-top:2.4mm">Coach call Sunday 12:00 PM</div></div>
    <div class="card"><div class="sh"><h2>How you felt</h2></div>
      <div class="well">
        <div class="r"><b>Sleep</b><span class="kc">${D.sleep ?? '–'} h</span></div>
        <div class="r"><b>Energy</b>${meter(D.energy || 0, 5)}</div>
        <div class="r"><b>Hunger</b><span class="meter h">${Array.from({ length: 5 }, (_, i) => `<i class="${i < (D.hunger || 0) ? 'on' : ''}"></i>`).join('')}</span></div>
      </div>${D.notes ? `<div class="note">“${esc(D.notes)}”</div>` : ''}</div>
  </section>
</div>
<footer class="foot"><span>Gnana Fit · ${esc(D.name)} · saved to your Google Sheet</span><span>Generated ${esc(D.generated)} · Page 1 of ${D.photos && D.photos.length ? 2 : 1}</span></footer>
</div>${D.photos && D.photos.length ? `
<div class="page">
<header class="p2h"><div class="brand"><span class="mk"><svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="#fff" stroke-width="2.8" stroke-linecap="round"><path d="M6 7v10M3 9.5v5M18 7v10M21 9.5v5M6 12h12"/></svg></span>Gnana<b>Fit</b></div><div class="d">${esc(D.date)} · ${esc(D.dayTitle)}<br>Page 2 of 2</div></header>
<div class="p2t"><h2>Attachments</h2><span class="r">${D.photos.filter(x => x.src).length} of ${D.photos.length} photos · from your check-in</span></div>
<div class="ph">${D.photos.map(x => `<figure>${x.src ? `<div class="im" style="background-image:url('${x.src}')"><span class="tg">${esc(x.label)}</span>${x.time ? `<span class="tm">${esc(x.time)}</span>` : ''}</div>` : `<div class="im none"><div><svg viewBox="0 0 24 24" fill="none" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="5" width="18" height="14" rx="3"/><circle cx="12" cy="12" r="3.5"/><path d="M8 5l1.5-2h5L16 5"/></svg>No photo added</div><span class="tg">${esc(x.label)}</span></div>`}<figcaption><div class="grow"><b>${esc(x.title)}</b><span>${esc(x.sub || '')}</span></div>${x.pill ? `<span class="pill ${mCls[x.pill] || 'k'}">${esc(x.pill)}</span>` : ''}</figcaption></figure>`).join('')}</div>
<footer class="foot"><span>Gnana Fit · ${esc(D.name)} · photos stored in your Google Drive</span><span>Page 2 of 2</span></footer>
</div>` : ''}</body></html>`;
  }
  (typeof window !== 'undefined' ? window : globalThis).SaiReport = { html };
})();
