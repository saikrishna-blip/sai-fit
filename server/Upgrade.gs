/**
 * Sai Fit – server upgrade v2 (add as a NEW file below Code.gs; Code.gs stays unchanged).
 * What it adds, without deleting any data:
 *  - keeps much more history (2 years of days, 12,000 sets) instead of 180 days / 2,500 sets
 *  - re-saving a workout first copies the old rows to "Workout Log Archive", and never wipes a day with an empty save
 *  - workout sets can carry Note, Type (normal / warm-up / drop) and Group (superset) columns
 *  - new Daily Log columns: body measurements, macros, food log, workout duration, estimated calories burned
 *  - new profile settings: experience, training days, session length, equipment, units, accent colour
 *  - duplicate request guard (same save sent twice within 10 minutes is ignored)
 *  - getPhoto: lets each person load their own photos for reports, without sharing the files
 *  - records store for templates, custom foods and measurements (soft delete only)
 *  - nightly backup of every tracker sheet into "Sai Fit Backups" (keeps 21 copies) – run installBackup() once
 */
const SAIFIT_SERVER_VERSION = 2;

/* ---------- extra columns (Code.gs adds missing headers automatically, never removes) ---------- */
[
  'Chest (cm)', 'Waist (cm)', 'Arms (cm)', 'Thighs (cm)', 'Shoulders (cm)', 'Body fat (%)',
  'Calories (kcal)', 'Protein (g)', 'Carbs (g)', 'Fat (g)', 'Food log',
  'Workout duration (min)', 'Calories burned (est)', 'Workout notes'
].forEach(h => { if (DAY_HEADERS.indexOf(h) < 0) DAY_HEADERS.push(h); });
['Note', 'Type', 'Group'].forEach(h => { if (WL_HEADERS.indexOf(h) < 0) WL_HEADERS.push(h); });
['Experience', 'Training days', 'Session length (min)', 'Equipment', 'Units', 'Accent', 'Reminders'].forEach(k => { if (PROFILE_KEYS.indexOf(k) < 0) PROFILE_KEYS.push(k); });

const REC_TABLES = { Templates: 1, Foods: 1, Measurements: 1 };
const REC_HEADERS = ['ID', 'Table', 'Name', 'Data', 'Updated', 'Deleted'];

/* ---------- new and upgraded actions ---------- */
API.serverInfo = () => ({ version: SAIFIT_SERVER_VERSION, now: now_() });
API.getInit = (u, planVersion) => init2_(u, planVersion);
API.saveWorkout = (u, date, workout, sets, dayFields) => once_(u, 'saveWorkout', [date, workout, sets, dayFields], () => locked_(() => saveWorkout2_(u, date, workout, sets, dayFields)));
API.uploadPhoto = (u, date, slot, dataUrl, takenAt) => once_(u, 'uploadPhoto', [date, slot, String(dataUrl || '').length, String(dataUrl || '').slice(-64), takenAt], () => uploadPhoto_(u, date, slot, dataUrl, takenAt));
API.getPhoto = (u, url) => getPhoto_(u, url);
API.getHistory = (u, from) => history_(u, from);
API.listRecords = (u, table) => listRecords_(u, table);
API.saveRecord = (u, table, rec) => locked_(() => saveRecord_(u, table, rec));
API.deleteRecord = (u, table, id) => locked_(() => saveRecord_(u, table, { id: id, _deleted: true }));

/* ---------- helpers ---------- */
function once_(u, fn, args, run) {
  // same person + same action + same arguments within 10 minutes → return the first result again
  const key = 'once:' + hash_(u.Email + '|' + fn + '|' + JSON.stringify(args)).slice(0, 40);
  const cache = CacheService.getScriptCache();
  const hit = cache.get(key);
  if (hit) { try { return JSON.parse(hit); } catch (e) {} }
  const out = run();
  try { const s = JSON.stringify(out); if (s.length < 90000) cache.put(key, s, 600); } catch (e) {}
  return out;
}

function init2_(u, planVersion) {
  const ss = ssFor_(u);
  const d = sheet_(ss, 'Daily Log', DAY_HEADERS), w = sheet_(ss, 'Workout Log', WL_HEADERS);
  const own = u.Role === 'Owner';
  const mine = r => !r.User || !own;
  const out = {
    me: pub_(u),
    settings: settingsFor_(u),
    days: rows_(d).filter(mine).slice(-730).map(clean_),
    sets: rows_(w).filter(mine).slice(-12000).map(clean_),
    now: now_(),
    server: SAIFIT_SERVER_VERSION
  };
  if (planVersion !== 'none') {
    const plan = JSON.parse(DriveApp.getFileById(PLAN_FILE_ID).getBlob().getDataAsString('UTF-8'));
    if (plan.version !== planVersion) out.plan = plan;
  }
  return out;
}

function history_(u, from) {
  const ss = ssFor_(u), own = u.Role === 'Owner', mine = r => !r.User || !own;
  const f = /^\d{4}-\d{2}-\d{2}$/.test(String(from || '')) ? from : '0000-00-00';
  return {
    days: rows_(sheet_(ss, 'Daily Log', DAY_HEADERS)).filter(mine).filter(r => r.Date >= f).map(clean_),
    sets: rows_(sheet_(ss, 'Workout Log', WL_HEADERS)).filter(mine).filter(r => r.Date >= f).map(clean_)
  };
}

function saveWorkout2_(u, date, workout, sets, dayFields) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(date))) throw new Error('Bad date');
  workout = String(workout || '').slice(0, 80);
  if (!workout) throw new Error('Missing workout name');
  const ss = ssFor_(u), sh = sheet_(ss, 'Workout Log', WL_HEADERS), h = headers_(sh), ucol = h.indexOf('User');
  const week = weekOf_(date, settingsFor_(u));
  const clean = (sets || []).slice(0, 120).filter(x => x && String(x.exercise || '').trim());
  const old = [];
  if (sh.getLastRow() > 1) {
    const v = sh.getRange(2, 1, sh.getLastRow() - 1, h.length).getValues();
    for (let i = v.length - 1; i >= 0; i--) {
      if (fmtDate_(v[i][0]) === date && String(v[i][2]) === workout && !(ucol >= 0 && v[i][ucol])) old.push({ row: i + 2, vals: v[i] });
    }
  }
  // never wipe a logged day with an empty save
  if (!clean.length && old.length) return { day: saveDay_(u, date, Object.assign({ 'Workout': workout }, dayFields || {})), sets: rows_(sh).filter(r => r.Date === date && !r.User).map(clean_), kept: true };
  if (old.length) {
    const ar = sheet_(ss, 'Workout Log Archive', ['Archived at'].concat(h));
    const stamp = now_();
    const rows = old.map(o => [stamp].concat(o.vals.map(x => x instanceof Date ? fmtDate_(x) : x)));
    ar.getRange(ar.getLastRow() + 1, 1, rows.length, rows[0].length).setNumberFormat('@').setValues(rows);
    old.sort((a, b) => b.row - a.row).forEach(o => sh.deleteRow(o.row));
  }
  const stamp = now_();
  const num = v => (v === '' || v == null || isNaN(Number(v))) ? '' : Number(v);
  const out = clean.map(x => {
    const kg = num(x.kg), reps = num(x.reps);
    const r = {
      'Date': date, 'Week': week, 'Workout': workout, 'Exercise': String(x.exercise).slice(0, 80), 'Set': Number(x.set) || '',
      'Weight (kg)': kg, 'Reps': reps, 'Target': String(x.target || '').slice(0, 40), 'Logged at': stamp,
      'Volume (kg)': kg !== '' && reps !== '' ? Math.round(kg * reps * 10) / 10 : '',
      'Note': safe_(x.note, 200), 'Type': /^(warm|drop|normal)$/.test(x.type || '') ? x.type : '', 'Group': safe_(x.group, 10)
    };
    return h.map(k => r[k] !== undefined ? r[k] : '');
  });
  if (out.length) {
    const start = sh.getLastRow() + 1;
    sh.getRange(start, 1, out.length, 1).setNumberFormat('@');
    sh.getRange(start, 1, out.length, h.length).setValues(out);
  }
  const day = saveDay_(u, date, Object.assign({ 'Attended': 'Yes', 'Workout': workout }, dayFields || {}));
  return { day: day, sets: rows_(sh).filter(r => r.Date === date && !r.User).map(clean_) };
}

function safe_(v, n) {
  v = String(v == null ? '' : v).slice(0, n || 200);
  return /^[=+\-@]/.test(v) && isNaN(Number(v)) ? "'" + v : v;
}

function getPhoto_(u, url) {
  const m = String(url || '').match(/(?:\/d\/|[?&]id=)([\w-]{20,})/);
  if (!m) throw new Error('Bad photo link');
  const id = m[1];
  // only photos this person uploaded (listed in their own Photo Log)
  const pl = ssFor_(u).getSheetByName('Photo Log');
  const ok = pl && rows_(pl).some(r => String(r['Photo link'] || '').indexOf(id) >= 0);
  if (!ok) throw new Error('Photo not found');
  const blob = DriveApp.getFileById(id).getBlob();
  const bytes = blob.getBytes();
  if (bytes.length > 2500000) throw new Error('Photo too large');
  return { data: 'data:' + (blob.getContentType() || 'image/jpeg') + ';base64,' + Utilities.base64Encode(bytes) };
}

function recSheet_(u) { return sheet_(ssFor_(u), 'Records', REC_HEADERS); }
function listRecords_(u, table) {
  if (!REC_TABLES[table]) throw new Error('Unknown table');
  return rows_(recSheet_(u), 'ID').filter(r => r.Table === table && r.Deleted !== 'Yes').map(r => {
    let data = {}; try { data = JSON.parse(r.Data || '{}'); } catch (e) {}
    return { id: r.ID, name: r.Name, updated: r.Updated, data: data };
  });
}
function saveRecord_(u, table, rec) {
  if (!REC_TABLES[table]) throw new Error('Unknown table');
  rec = rec || {};
  const sh = recSheet_(u), h = headers_(sh), col = {}; h.forEach((k, i) => col[k] = i + 1);
  const id = /^[\w-]{6,40}$/.test(String(rec.id || '')) ? String(rec.id) : Utilities.getUuid();
  const all = rows_(sh, 'ID'), found = all.find(r => r.ID === id && r.Table === table);
  const data = rec._deleted ? null : JSON.stringify(rec.data || {});
  if (data && data.length > 45000) throw new Error('Record too large');
  const row = found ? found._row : sh.getLastRow() + 1;
  const vals = { 'ID': id, 'Table': table, 'Updated': now_() };
  if (rec._deleted) vals['Deleted'] = 'Yes';
  else { vals['Name'] = safe_(rec.name, 120); vals['Data'] = data; vals['Deleted'] = ''; }
  Object.keys(vals).forEach(k => { if (col[k]) sh.getRange(row, col[k]).setNumberFormat('@').setValue(vals[k]); });
  return { id: id, name: vals.Name || (found && found.Name) || '', updated: vals.Updated, deleted: !!rec._deleted };
}

/* ---------- backups ---------- */
/** Copies every tracker sheet into Drive folder "Sai Fit Backups/<date>" and keeps the newest 21 backups. */
function backupAll() {
  const root = folder_('Sai Fit Backups');
  const stamp = Utilities.formatDate(new Date(), TZ, 'yyyy-MM-dd HHmm');
  const dest = root.createFolder(stamp);
  const ids = {};
  ids[SHEET_ID] = 'Owner';
  users_().forEach(r => { if (r['Sheet ID']) ids[r['Sheet ID']] = r.Name || r.Email; });
  Object.keys(ids).forEach(id => {
    try { DriveApp.getFileById(id).makeCopy('Backup ' + stamp + ' – ' + ids[id], dest); } catch (e) { console.warn('Backup failed for ' + id + ': ' + e); }
  });
  const it = root.getFolders(), list = [];
  while (it.hasNext()) list.push(it.next());
  list.sort((a, b) => b.getName().localeCompare(a.getName()));
  list.slice(21).forEach(f => f.setTrashed(true)); // old backups go to Trash (recoverable for 30 days)
  return stamp;
}
/** Run once from the editor: makes backupAll run every night around 2 AM. */
function installBackup() {
  ScriptApp.getProjectTriggers().filter(t => t.getHandlerFunction() === 'backupAll').forEach(t => ScriptApp.deleteTrigger(t));
  ScriptApp.newTrigger('backupAll').timeBased().everyDays(1).atHour(2).inTimezone(TZ).create();
  return backupAll();
}

/* ---------- day-end report: save PDF to Drive and/or email it ---------- */
['Report folder', 'Report email'].forEach(k => { if (PROFILE_KEYS.indexOf(k) < 0) PROFILE_KEYS.push(k); });
API.saveReport = (u, date, pdfDataUrl, opts) => once_(u, 'saveReport', [date, String(pdfDataUrl || '').length, String(pdfDataUrl || '').slice(-64), opts], () => saveReport_(u, date, pdfDataUrl, opts || {}));

function saveReport_(u, date, pdfDataUrl, opts) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(date))) throw new Error('Bad date');
  const m = String(pdfDataUrl || '').match(/^data:application\/pdf;(?:filename=[^;]*;)?base64,(.+)$/);
  if (!m) throw new Error('Report must be a PDF');
  if (m[1].length > 12000000) throw new Error('Report is too large');
  const name = 'Sai Fit day report ' + date + '.pdf';
  const blob = Utilities.newBlob(Utilities.base64Decode(m[1]), 'application/pdf', name);
  const s = settingsFor_(u), out = {}, remember = {};

  if (opts.save) {
    const fname = String(opts.folder || s['Report folder'] || 'Sai Fit Reports').replace(/[\\/:*?"<>|]/g, ' ').trim().slice(0, 80) || 'Sai Fit Reports';
    // owner: folder in your own Drive; members: their own folder inside "Sai Fit Users"
    const folder = u.Role === 'Owner' ? folder_(fname) : folder_(fname + ' – ' + (u.Name || u.Email), folder_(USERS_FOLDER));
    const old = folder.getFilesByName(name);
    while (old.hasNext()) old.next().setTrashed(true); // a re-export replaces that day's file (old one stays in Trash 30 days)
    const file = folder.createFile(blob);
    out.url = file.getUrl(); out.folder = folder.getName(); out.folderUrl = folder.getUrl();
    remember['Report folder'] = fname;
  }
  if (opts.email) {
    const to = String(opts.email || '').trim().toLowerCase();
    if (!/^[^@\s,;]+@[^@\s,;]+\.[^@\s,;]+$/.test(to)) throw new Error('Enter a valid email address');
    // at most 10 report emails per person per day
    const cache = CacheService.getScriptCache(), ck = 'mail:' + hash_(u.Email + Utilities.formatDate(new Date(), TZ, 'yyyyMMdd')).slice(0, 30);
    const n = Number(cache.get(ck) || 0);
    if (n >= 10) throw new Error('Daily email limit reached – try again tomorrow');
    if (MailApp.getRemainingDailyQuota() < 1) throw new Error('Google email quota used up for today');
    const who = s.Name || u.Name || 'Sai Fit';
    MailApp.sendEmail({
      to: to, name: 'Sai Fit',
      subject: 'Sai Fit day report – ' + Utilities.formatDate(new Date(date + 'T00:00:00'), TZ, 'EEE d MMM yyyy'),
      htmlBody: '<div style="font-family:Arial,sans-serif;font-size:14px;color:#222">Hi ' + who.replace(/[<>&]/g, '') + ',<br><br>Your day-end report for <b>' + date + '</b> is attached.' +
        (out.url ? '<br>A copy is saved in Google Drive: <a href="' + out.url + '">' + name + '</a>' : '') + '<br><br>– Sai Fit</div>',
      attachments: [blob]
    });
    cache.put(ck, String(n + 1), 21600);
    out.emailed = to;
    remember['Report email'] = to;
  }
  if (Object.keys(remember).length) {
    const st = sheet_(ssFor_(u), 'Settings', ['Setting', 'Value']);
    const have = st.getLastRow() > 1 ? st.getRange(2, 1, st.getLastRow() - 1, 1).getValues().map(r => String(r[0])) : [];
    Object.keys(remember).forEach(k => {
      const i = have.indexOf(k);
      if (i >= 0) st.getRange(i + 2, 2).setNumberFormat('@').setValue(remember[k]);
      else { st.getRange(st.getLastRow() + 1, 1, 1, 2).setNumberFormat('@').setValues([[k, remember[k]]]); have.push(k); }
    });
  }
  return out;
}
