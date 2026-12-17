# Gnana Fit (formerly Sai Fit)

A phone-first workout and diet tracker for a 6-day Push / Pull / Legs plan.

- Workout player: warm-up timer, the coach's mobility video playing in the page, every set logged with a rest timer, then 30 min cardio.
- Day-end check-in: weight, meals 1–4, water, steps, sleep, energy and hunger.
- Progress: weight trend, steps, sessions per week, strength per exercise, and a weekly report for the coach.
- Installs to the Home screen and keeps working offline; entries sync when back online.

All data lives in the owner's Google Sheet through a Google Apps Script backend. Sign-in is by email and a personal access key; the owner adds or removes people from the app.

## Server upgrade (v2)

`server/Upgrade.gs` is added to the Apps Script project as a second file, below `Code.gs` (which stays unchanged). It keeps 2 years of history, archives old workout rows before a re-save, ignores duplicate saves, adds measurement / macro / set-note columns, lets each person load their own photos, adds a records store (templates, foods, measurements) and a nightly backup (`installBackup()` once). The app works with or without it.
