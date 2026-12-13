import { findMatch, createHoldTracker, recordAttendance, sheetRows, toCsv } from './logic.js';

const LIB = 'https://cdn.jsdelivr.net/npm/@vladmandic/face-api@1.7.15';
const STORE_KEY = 'hader-data-v1';
const $ = id => document.getElementById(id);

const data = load();
const tracker = createHoldTracker();
let faceapi = null;
let stream = null;
let session = 0;      // يتغير مع كل تشغيل/إيقاف حتى تتوقف الحلقة القديمة
let pending = null;   // عينات الشخص غير المسجل بانتظار اسمه
let audio = null;

function load() {
  try {
    const saved = JSON.parse(localStorage.getItem(STORE_KEY));
    if (saved) return saved;
  } catch { /* بيانات تالفة: نبدأ من جديد */ }
  return { groups: [], lectures: [], people: [], records: [] };
}
const save = () => localStorage.setItem(STORE_KEY, JSON.stringify(data));
const newId = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
const today = () => new Date().toLocaleDateString('en-CA');

/* ---------- الصوت ---------- */
function beep(...tones) {
  if (!audio) return;
  tones.forEach((freq, i) => {
    const osc = audio.createOscillator();
    const gain = audio.createGain();
    const at = audio.currentTime + i * 0.18;
    osc.frequency.value = freq;
    gain.gain.setValueAtTime(0.2, at);
    gain.gain.exponentialRampToValueAtTime(0.001, at + 0.15);
    osc.connect(gain).connect(audio.destination);
    osc.start(at);
    osc.stop(at + 0.16);
  });
}

/* ---------- الواجهة ---------- */
const setStatus = text => {
  if ($('status').textContent !== text) $('status').textContent = text;
};

function el(tag, text, className) {
  const node = document.createElement(tag);
  if (text !== undefined) node.textContent = text;
  if (className) node.className = className;
  return node;
}

function fillSelect(select, items, label, placeholder) {
  const previous = select.value;
  select.replaceChildren(new Option(placeholder, ''), ...items.map(i => new Option(label(i), i.id)));
  if (items.some(i => i.id === previous)) select.value = previous;
}

const groupName = id => data.groups.find(g => g.id === id)?.name ?? '';
const lectureLabel = l => `${l.title} — ${groupName(l.groupId)} — ${l.date}`;

function fillList(list, items, label, onDelete) {
  list.replaceChildren(...items.map(item => {
    const li = el('li');
    const button = el('button', 'حذف', 'danger');
    button.onclick = () => {
      if (!confirm(`حذف «${label(item)}»؟`)) return;
      onDelete(item);
      save();
      render();
    };
    li.append(el('span', label(item)), button);
    return li;
  }));
  if (!items.length) list.append(el('li', 'لا يوجد شيء بعد.'));
}

function removePerson(person) {
  data.people = data.people.filter(p => p.id !== person.id);
  data.records = data.records.filter(r => r.personId !== person.id);
}
function removeLecture(lecture) {
  data.lectures = data.lectures.filter(l => l.id !== lecture.id);
  data.records = data.records.filter(r => r.lectureId !== lecture.id);
}
function removeGroup(group) {
  data.people.filter(p => p.groupId === group.id).forEach(removePerson);
  data.lectures.filter(l => l.groupId === group.id).forEach(removeLecture);
  data.groups = data.groups.filter(g => g.id !== group.id);
}

function render() {
  fillSelect($('newGroup'), data.groups, g => g.name, 'اختر المجموعة');
  fillSelect($('lectureGroup'), data.groups, g => g.name, 'اختر المجموعة');
  fillSelect($('attendLecture'), data.lectures, lectureLabel, 'اختر المحاضرة');
  fillSelect($('sheetLecture'), data.lectures, lectureLabel, 'اختر المحاضرة');
  fillList($('peopleList'), data.people, p => `${p.name} — ${groupName(p.groupId)}`, removePerson);
  fillList($('groupList'), data.groups, g => `${g.name} (مع أشخاصها ومحاضراتها)`, removeGroup);
  fillList($('lectureList'), data.lectures, lectureLabel, removeLecture);
  renderSheet();
}

const selectedLecture = id => data.lectures.find(l => l.id === $(id).value);

function renderSheet() {
  const lecture = selectedLecture('sheetLecture');
  const rows = lecture ? sheetRows(data, lecture) : [];
  $('sheetBody').replaceChildren(...rows.map(r => {
    const tr = el('tr');
    tr.append(el('td', r.name), el('td', r.present ? 'حاضر' : 'غائب', r.present ? '' : 'absent'), el('td', r.time));
    return tr;
  }));
  $('sheetSummary').textContent = lecture
    ? `الحاضرون ${rows.filter(r => r.present).length} من ${rows.length}`
    : 'اختر محاضرة لعرض كشفها.';
  $('exportBtn').disabled = !rows.length;
}

/* ---------- الكاميرا والتعرف ---------- */
async function loadModels() {
  if (faceapi) return;
  const lib = await import(`${LIB}/dist/face-api.esm.js`);
  await Promise.all([
    lib.nets.tinyFaceDetector.loadFromUri(`${LIB}/model`),
    lib.nets.faceLandmark68Net.loadFromUri(`${LIB}/model`),
    lib.nets.faceRecognitionNet.loadFromUri(`${LIB}/model`),
  ]);
  faceapi = lib;
}

async function startCamera() {
  audio ??= new AudioContext(); // المتصفح يسمح بالصوت بعد ضغطة المستخدم
  audio.resume();
  $('cameraBtn').disabled = true;
  try {
    setStatus('جارٍ تحميل نماذج التعرف…');
    await loadModels();
    setStatus('جارٍ فتح الكاميرا…');
    stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'user' } });
    $('video').srcObject = stream;
    await $('video').play();
    $('cameraBtn').textContent = 'إيقاف الكاميرا';
    setStatus('انظر إلى الكاميرا.');
    loop(++session);
  } catch (error) {
    console.error(error);
    stopCamera();
    setStatus(error.name === 'NotAllowedError' ? 'لم يُسمح باستخدام الكاميرا.'
      : error.name === 'NotFoundError' ? 'لا توجد كاميرا في هذا الجهاز.'
      : 'تعذر التشغيل. تأكد من الاتصال بالإنترنت وحاول مرة أخرى.');
  } finally {
    $('cameraBtn').disabled = false;
  }
}

function stopCamera() {
  session++;
  stream?.getTracks().forEach(t => t.stop());
  stream = null;
  $('video').srcObject = null;
  $('cameraBtn').textContent = 'تشغيل الكاميرا';
  closeRegister();
  setStatus('الكاميرا متوقفة.');
}

async function loop(mine) {
  const options = new faceapi.TinyFaceDetectorOptions({ inputSize: 320, scoreThreshold: 0.5 });
  while (mine === session) {
    try {
      if (!pending) {
        const faces = await faceapi.detectAllFaces($('video'), options).withFaceLandmarks().withFaceDescriptors();
        if (mine !== session) return;
        handleFaces(faces);
      }
    } catch (error) {
      console.error(error);
    }
    await new Promise(resolve => setTimeout(resolve, 150));
  }
}

function handleFaces(faces) {
  if (faces.length !== 1) {
    tracker.reset();
    $('holdBar').style.width = '0';
    setStatus(faces.length ? 'شخص واحد أمام الكاميرا من فضلك.' : 'انظر إلى الكاميرا.');
    return;
  }
  const descriptor = faces[0].descriptor;
  const match = findMatch(data.people, descriptor);
  const { progress, done, samples } = tracker.update(match?.person.id ?? 'unknown', descriptor, performance.now());
  $('holdBar').style.width = `${progress * 100}%`;

  if (progress < 1) return setStatus('اثبت أمام الكاميرا…');
  if (!done) return;

  if (match) return attend(match.person);

  beep(440, 330);
  if (!data.groups.length) return setStatus('غير مسجل. أضف مجموعة أولاً من «المجموعات والمحاضرات».');
  pending = samples;
  $('newGroup').value = selectedLecture('attendLecture')?.groupId ?? '';
  $('registerForm').hidden = false;
  setStatus('هذا الوجه غير مسجل.');
  $('newName').focus();
}

function attend(person) {
  const lecture = selectedLecture('attendLecture');
  if (!lecture) {
    beep(660);
    return setStatus(`${person.name} — اختر محاضرة لتسجيل الحضور.`);
  }
  const result = recordAttendance(data.records, lecture, person, new Date().toLocaleTimeString('ar-IQ'));
  if (result === 'recorded') {
    save();
    renderSheet();
    beep(660, 880);
    setStatus(`أهلاً ${person.name} — تم تسجيل حضورك`);
  } else if (result === 'already') {
    beep(660);
    setStatus(`${person.name} — حضورك مسجل من قبل`);
  } else {
    beep(330, 220);
    setStatus(`${person.name} — لست ضمن مجموعة هذه المحاضرة`);
  }
}

function closeRegister() {
  pending = null;
  tracker.reset();
  $('registerForm').reset();
  $('registerForm').hidden = true;
  $('holdBar').style.width = '0';
}

/* ---------- الأحداث ---------- */
document.querySelectorAll('nav button').forEach(button => {
  button.onclick = () => {
    document.querySelectorAll('nav button, .tab').forEach(n => n.classList.remove('active'));
    button.classList.add('active');
    $(button.dataset.tab).classList.add('active');
    if (button.dataset.tab !== 'attend' && stream) stopCamera();
  };
});

$('cameraBtn').onclick = () => (stream ? stopCamera() : startCamera());
$('cancelRegister').onclick = closeRegister;
$('attendLecture').onchange = () => tracker.reset();
$('sheetLecture').onchange = renderSheet;

$('registerForm').onsubmit = event => {
  event.preventDefault();
  const name = $('newName').value.trim();
  if (!name || !pending) return;
  const person = { id: newId(), name, groupId: $('newGroup').value, descriptors: pending };
  data.people.push(person);
  save();
  closeRegister();
  render();
  attend(person);
};

$('groupForm').onsubmit = event => {
  event.preventDefault();
  const name = $('groupName').value.trim();
  if (!name) return;
  data.groups.push({ id: newId(), name });
  save();
  event.target.reset();
  render();
};

$('lectureForm').onsubmit = event => {
  event.preventDefault();
  const title = $('lectureTitle').value.trim();
  if (!title) return;
  data.lectures.push({ id: newId(), title, groupId: $('lectureGroup').value, date: $('lectureDate').value });
  save();
  event.target.reset();
  $('lectureDate').value = today();
  render();
};

$('exportBtn').onclick = () => {
  const lecture = selectedLecture('sheetLecture');
  if (!lecture) return;
  const link = el('a');
  link.href = URL.createObjectURL(new Blob([toCsv(sheetRows(data, lecture))], { type: 'text/csv;charset=utf-8' }));
  link.download = `attendance-${lecture.date}.csv`;
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 1000);
};

$('lectureDate').value = today();
render();
