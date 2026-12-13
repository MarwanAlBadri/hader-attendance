// Pure rules: matching, the 4-second hold, attendance and reports. No DOM here.
export const HOLD_MS = 4000;
const GAP_MS = 600;
const THRESHOLD = 0.5;

export function faceDistance(a, b) {
  return Math.sqrt(a.reduce((sum, value, i) => sum + (value - b[i]) ** 2, 0));
}

export function identify(people, face) {
  let best = null;
  for (const person of people) {
    for (const print of person.prints) {
      const score = faceDistance(print, face);
      if (score <= THRESHOLD && (!best || score < best.score)) best = { person, score };
    }
  }
  return best?.person ?? null;
}

export function createDwell() {
  let key, start, last, prints = [], fired = false;
  return {
    reset() { key = undefined; prints = []; fired = false; },
    feed(nextKey, face, now) {
      if (nextKey !== key || now - last > GAP_MS || (prints.length && faceDistance(prints[0], face) > THRESHOLD)) {
        key = nextKey;
        start = now;
        prints = [];
        fired = false;
      }
      last = now;
      prints.push(Array.from(face));
      if (prints.length > 5) prints.splice(1, 1);
      const progress = Math.min(1, (now - start) / HOLD_MS);
      const ready = progress === 1 && !fired;
      if (ready) fired = true;
      return { progress, ready, prints: prints.slice() };
    },
  };
}

export function checkIn(logs, session, person, time) {
  if (person.classId !== session.classId) return 'outsider';
  if (logs.some(l => l.sessionId === session.id && l.personId === person.id)) return 'duplicate';
  logs.push({ sessionId: session.id, personId: person.id, time });
  return 'ok';
}

export function roster(db, session) {
  return db.people
    .filter(p => p.classId === session.classId)
    .map(p => ({ name: p.name, time: db.logs.find(l => l.sessionId === session.id && l.personId === p.id)?.time ?? '' }));
}

export function buildCsv(rows, session, className) {
  const cell = value => {
    const text = String(value);
    return `"${(/^[=+\-@\t\r]/.test(text) ? `'${text}` : text).replaceAll('"', '""')}"`;
  };
  const table = [
    ['Name', 'Class', 'Session', 'Date', 'Status', 'Check-in time'],
    ...rows.map(r => [r.name, className, session.title, session.date, r.time ? 'Present' : 'Absent', r.time]),
  ];
  return '﻿' + table.map(line => line.map(cell).join(',')).join('\r\n');
}
