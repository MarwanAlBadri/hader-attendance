import { identify, createDwell, checkIn, roster, buildCsv } from './core.js';

const CDN = 'https://cdn.jsdelivr.net/npm/@vladmandic/face-api@1.7.15';
const KEY = 'rollcall-db';
const $ = id => document.getElementById(id);
const db = JSON.parse(localStorage.getItem(KEY) ?? 'null') ?? { classes: [], sessions: [], people: [], logs: [] };
const dwell = createDwell();
let api, stream, audio, newcomer, run = 0;

const persist = () => localStorage.setItem(KEY, JSON.stringify(db));
const uid = () => crypto.randomUUID();
const isoToday = () => new Date().toLocaleDateString('en-CA');
const clock = () => new Date().toLocaleTimeString('en-GB');
const classOf = id => db.classes.find(c => c.id === id)?.name ?? '';
const sessionName = s => `${s.title} · ${classOf(s.classId)} · ${s.date}`;
const chosen = id => db.sessions.find(s => s.id === $(id).value);

// Builds an element. Text is set with textContent, so names are never run as HTML.
function make(tag, props = {}, ...children) {
  const node = Object.assign(document.createElement(tag), props);
  node.append(...children);
  return node;
}

function say(text) {
  if ($('message').textContent !== text) $('message').textContent = text;
}

function chime(...notes) {
  if (!audio) return;
  notes.forEach((note, i) => {
    const osc = audio.createOscillator();
    const volume = audio.createGain();
    const at = audio.currentTime + i * 0.12;
    osc.type = 'square';
    osc.frequency.value = note;
    volume.gain.setValueAtTime(0.08, at);
    volume.gain.exponentialRampToValueAtTime(0.001, at + 0.1);
    osc.connect(volume).connect(audio.destination);
    osc.start(at);
    osc.stop(at + 0.11);
  });
}

/* ---------- views ---------- */
function route() {
  const name = ['scan', 'directory', 'schedule', 'reports'].includes(location.hash.slice(1)) ? location.hash.slice(1) : 'scan';
  document.querySelectorAll('.view').forEach(v => v.classList.toggle('active', v.id === name));
  document.querySelectorAll('.rail a').forEach(a => {
    if (a.hash === `#${name}`) a.setAttribute('aria-current', 'page');
    else a.removeAttribute('aria-current');
  });
  if (name !== 'scan' && stream) powerOff();
}

function options(select, items, label, hint) {
  const keep = select.value;
  select.replaceChildren(new Option(hint, ''), ...items.map(item => new Option(label(item), item.id)));
  if (items.some(item => item.id === keep)) select.value = keep;
}

function removeButton(what, action) {
  return make('button', {
    className: 'link',
    type: 'button',
    textContent: 'Remove',
    onclick: () => {
      if (!confirm(`Remove ${what}?`)) return;
      action();
      persist();
      paint();
    },
  });
}

const dropPerson = id => {
  db.people = db.people.filter(p => p.id !== id);
  db.logs = db.logs.filter(l => l.personId !== id);
};
const dropSession = id => {
  db.sessions = db.sessions.filter(s => s.id !== id);
  db.logs = db.logs.filter(l => l.sessionId !== id);
};
const dropClass = id => {
  db.people.filter(p => p.classId === id).forEach(p => dropPerson(p.id));
  db.sessions.filter(s => s.classId === id).forEach(s => dropSession(s.id));
  db.classes = db.classes.filter(c => c.id !== id);
};

function paintDirectory() {
  $('classCards').replaceChildren(...db.classes.map(group => {
    const members = db.people.filter(p => p.classId === group.id);
    return make('article', { className: 'block' },
      make('h2', { textContent: group.name }),
      make('ul', { className: 'rows' }, ...(members.length
        ? members.map(p => make('li', {}, make('span', { textContent: p.name }), removeButton(p.name, () => dropPerson(p.id))))
        : [make('li', { textContent: 'No one enrolled yet.' })])),
      removeButton(`class ${group.name} with its people and sessions`, () => dropClass(group.id)));
  }));
}

function paintSchedule() {
  $('sessionList').replaceChildren(...(db.sessions.length
    ? db.sessions.map(s => make('li', {}, make('span', { textContent: sessionName(s) }), removeButton(s.title, () => dropSession(s.id))))
    : [make('li', { textContent: 'No sessions yet.' })]));
}

function paintLive() {
  const session = chosen('liveSession');
  const rows = session ? roster(db, session) : [];
  $('tally').textContent = `${rows.filter(r => r.time).length}/${rows.length}`;
  $('liveRoster').replaceChildren(...(rows.length
    ? rows.map(r => make('li', {},
      make('span', { textContent: r.name }),
      make('span', { className: r.time ? 'tag in' : 'tag', textContent: r.time || 'WAITING' })))
    : [make('li', { textContent: session ? 'No one in this class yet.' : 'No session selected.' })]));
}

function paintReport() {
  const session = chosen('reportSession');
  const rows = session ? roster(db, session) : [];
  const present = rows.filter(r => r.time).length;
  $('statPresent').textContent = present;
  $('statAbsent').textContent = rows.length - present;
  $('statRate').textContent = `${rows.length ? Math.round(present / rows.length * 100) : 0}%`;
  $('reportBody').replaceChildren(...rows.map(r => make('tr', {},
    make('td', { textContent: r.name }),
    make('td', {}, make('span', { className: r.time ? 'tag in' : 'tag', textContent: r.time ? 'PRESENT' : 'ABSENT' })),
    make('td', { textContent: r.time || '—' }))));
  $('download').disabled = !rows.length;
}

function paint() {
  options($('sessionClass'), db.classes, c => c.name, 'Choose class');
  options($('enrollClass'), db.classes, c => c.name, 'Choose class');
  options($('liveSession'), db.sessions, sessionName, 'Choose session');
  options($('reportSession'), db.sessions, sessionName, 'Choose session');
  paintDirectory();
  paintSchedule();
  paintLive();
  paintReport();
}

/* ---------- camera ---------- */
function showDwell(progress) {
  document.querySelectorAll('.meter i').forEach((bar, i) => bar.classList.toggle('on', progress >= (i + 1) / 4));
  $('countdown').textContent = progress > 0 && progress < 1 ? Math.ceil(4 - progress * 4) : '';
}

async function powerOn() {
  audio ??= new AudioContext();
  audio.resume();
  $('power').disabled = true;
  try {
    say('Loading recognition models…');
    if (!api) {
      const lib = await import(`${CDN}/dist/face-api.esm.js`);
      await Promise.all(['tinyFaceDetector', 'faceLandmark68Net', 'faceRecognitionNet']
        .map(net => lib.nets[net].loadFromUri(`${CDN}/model`)));
      api = lib;
    }
    say('Opening the camera…');
    stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'user' } });
    $('video').srcObject = stream;
    await $('video').play();
    $('power').textContent = 'Stop camera';
    say('Look at the camera.');
    watch(++run);
  } catch (error) {
    console.error(error);
    powerOff();
    say({ NotAllowedError: 'Camera permission was denied.', NotFoundError: 'No camera found on this device.' }[error.name]
      ?? 'Could not start. Check your internet connection and try again.');
  } finally {
    $('power').disabled = false;
  }
}

function powerOff() {
  run++;
  stream?.getTracks().forEach(track => track.stop());
  stream = null;
  $('video').srcObject = null;
  $('power').textContent = 'Start camera';
  dwell.reset();
  showDwell(0);
  if ($('enroll').open) $('enroll').close();
  say('Camera is off.');
}

async function watch(id) {
  const detector = new api.TinyFaceDetectorOptions({ inputSize: 320, scoreThreshold: 0.5 });
  while (id === run) {
    try {
      if (!$('enroll').open) {
        const faces = await api.detectAllFaces($('video'), detector).withFaceLandmarks().withFaceDescriptors();
        if (id !== run) return;
        judge(faces);
      }
    } catch (error) {
      console.error(error);
    }
    await new Promise(done => setTimeout(done, 150));
  }
}

function judge(faces) {
  if (faces.length !== 1) {
    dwell.reset();
    showDwell(0);
    say(faces.length ? 'One person at a time, please.' : 'Look at the camera.');
    return;
  }
  const face = faces[0].descriptor;
  const person = identify(db.people, face);
  const { progress, ready, prints } = dwell.feed(person?.id ?? 'stranger', face, performance.now());
  showDwell(progress);
  if (progress < 1) return say('Hold still…');
  if (!ready) return;
  if (person) return welcome(person);

  chime(300, 200);
  if (!db.classes.length) return say('Unknown face. Add a class in the Directory first.');
  newcomer = prints;
  $('enrollClass').value = chosen('liveSession')?.classId ?? '';
  say('Unknown face.');
  $('enroll').showModal();
}

function welcome(person) {
  const session = chosen('liveSession');
  if (!session) {
    chime(600);
    return say(`${person.name} — choose a session to check in.`);
  }
  const result = checkIn(db.logs, session, person, clock());
  if (result === 'ok') {
    persist();
    paintLive();
    paintReport();
    chime(523, 659, 784);
    say(`Welcome, ${person.name}. You are checked in.`);
  } else if (result === 'duplicate') {
    chime(600);
    say(`${person.name}, you are already checked in.`);
  } else {
    chime(250, 180);
    say(`${person.name} is not in this session's class.`);
  }
}

/* ---------- events ---------- */
function onSubmit(formId, handler) {
  $(formId).onsubmit = event => {
    event.preventDefault();
    handler(event.target);
  };
}

onSubmit('classForm', form => {
  const name = $('className').value.trim();
  if (!name) return;
  db.classes.push({ id: uid(), name });
  persist();
  form.reset();
  paint();
});

onSubmit('sessionForm', form => {
  const title = $('sessionTitle').value.trim();
  if (!title) return;
  db.sessions.push({ id: uid(), title, classId: $('sessionClass').value, date: $('sessionDate').value });
  persist();
  form.reset();
  $('sessionDate').value = isoToday();
  paint();
});

onSubmit('enrollForm', form => {
  const name = $('enrollName').value.trim();
  if (!name || !newcomer) return;
  const person = { id: uid(), name, classId: $('enrollClass').value, prints: newcomer };
  db.people.push(person);
  persist();
  form.reset();
  $('enroll').close();
  paint();
  welcome(person);
});

$('skip').onclick = () => $('enroll').close();
$('enroll').onclose = () => {
  newcomer = null;
  $('enrollForm').reset();
  dwell.reset();
  showDwell(0);
};
$('power').onclick = () => (stream ? powerOff() : powerOn());
$('liveSession').onchange = () => { dwell.reset(); paintLive(); };
$('reportSession').onchange = paintReport;
$('download').onclick = () => {
  const session = chosen('reportSession');
  if (!session) return;
  const file = new Blob([buildCsv(roster(db, session), session, classOf(session.classId))], { type: 'text/csv' });
  const link = make('a', { href: URL.createObjectURL(file), download: `rollcall-${session.date}.csv` });
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 1000);
};
window.onhashchange = route;

$('sessionDate').value = isoToday();
paint();
route();
