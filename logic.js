// منطق التطبيق بدون أي تعامل مع الواجهة، حتى يسهل اختباره
export const HOLD_MS = 4000;
export const MAX_GAP_MS = 600;
export const MATCH_THRESHOLD = 0.5;

export function distance(a, b) {
  let sum = 0;
  for (let i = 0; i < a.length; i++) sum += (a[i] - b[i]) ** 2;
  return Math.sqrt(sum);
}

export function findMatch(people, descriptor, threshold = MATCH_THRESHOLD) {
  let best = null;
  for (const person of people) {
    for (const saved of person.descriptors) {
      const d = distance(saved, descriptor);
      if (d <= threshold && (!best || d < best.distance)) best = { person, distance: d };
    }
  }
  return best;
}

// يتأكد أن نفس الوجه بقي أمام الكاميرا المدة المطلوبة
export function createHoldTracker(holdMs = HOLD_MS, maxGapMs = MAX_GAP_MS) {
  let key = null, start = 0, last = 0, samples = [], fired = false;

  function reset() {
    key = null;
    samples = [];
    fired = false;
  }

  function update(nextKey, descriptor, now) {
    const changed =
      nextKey !== key ||
      now - last > maxGapMs ||
      // شخصان غير مسجلين يحملان نفس المفتاح، فنفرق بينهما بالبصمة
      (samples.length > 0 && distance(samples[0], descriptor) > MATCH_THRESHOLD);
    if (changed) {
      reset();
      key = nextKey;
      start = now;
    }
    last = now;
    samples.push(Array.from(descriptor));
    if (samples.length > 5) samples.splice(1, 1); // نحتفظ بالأولى كمرجع
    const progress = Math.min(1, (now - start) / holdMs);
    const done = progress === 1 && !fired;
    if (done) fired = true;
    return { progress, done, samples: samples.slice() };
  }

  return { update, reset };
}

export function recordAttendance(records, lecture, person, time) {
  if (person.groupId !== lecture.groupId) return 'wrong-group';
  if (records.some(r => r.lectureId === lecture.id && r.personId === person.id)) return 'already';
  records.push({ lectureId: lecture.id, personId: person.id, time });
  return 'recorded';
}

export function sheetRows(data, lecture) {
  const group = data.groups.find(g => g.id === lecture.groupId);
  return data.people
    .filter(p => p.groupId === lecture.groupId)
    .map(p => {
      const record = data.records.find(r => r.lectureId === lecture.id && r.personId === p.id);
      return {
        name: p.name,
        group: group ? group.name : '',
        lecture: lecture.title,
        date: lecture.date,
        present: Boolean(record),
        time: record ? record.time : '',
      };
    });
}

// ملف CSV يفتح في Excel و Google Sheets مع دعم العربية
export function toCsv(rows) {
  const cell = value => {
    let text = String(value);
    if (/^[=+\-@\t\r]/.test(text)) text = "'" + text; // منع تنفيذ الصيغ
    return '"' + text.replaceAll('"', '""') + '"';
  };
  const lines = [['الاسم', 'المجموعة', 'المحاضرة', 'التاريخ', 'الحالة', 'وقت الحضور']];
  for (const r of rows) {
    lines.push([r.name, r.group, r.lecture, r.date, r.present ? 'حاضر' : 'غائب', r.time]);
  }
  return '﻿' + lines.map(line => line.map(cell).join(',')).join('\r\n');
}
