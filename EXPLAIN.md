# شرح مشروع «حاضر» سطر بسطر

## 1. الفكرة في دقيقة

الموقع بيفتح الكاميرا، ويحوّل الوش اللي قدامه لـ **128 رقم** اسمهم «بصمة الوجه». وبعدين يقارنهم بالبصمات المحفوظة:

- لو لقى بصمة قريبة: يقول اسم صاحبها ويسجل حضوره.
- لو ملقاش: يفتح فورم تسجيل شخص جديد.

مفيش سيرفر خالص. كل حاجة شغالة جوه المتصفح، والبيانات محفوظة في `localStorage`.

```
تشغيل الكاميرا → تحميل النماذج → لقطة كل 150 مللي ثانية
      → لازم وش واحد بس → حساب البصمة → مقارنة بالمحفوظ
      → ثبات 4 ثواني → معروف؟  أيوه: تسجيل حضور + صوت
                               لأ: فورم تسجيل → حفظ → تسجيل حضور
```

## 2. الملفات

| الملف | وظيفته |
|---|---|
| `index.html` | هيكل الصفحة: التبويبات والأزرار والفورمات |
| `style.css` | الشكل والألوان |
| `logic.js` | الحسابات والقرارات (مقارنة، ثبات، حضور، CSV) من غير أي تعامل مع الشاشة |
| `app.js` | ربط كل ده بالشاشة والكاميرا والصوت والتخزين |
| `README.md` | تعريف مختصر بالمشروع |

## 3. شكل البيانات المحفوظة

```
{
  groups:   [{ id, name }],
  lectures: [{ id, title, groupId, date }],
  people:   [{ id, name, groupId, descriptors: [ [128 رقم], ... ] }],
  records:  [{ lectureId, personId, time }]
}
```

الربط بينهم بالـ `id`: الشخص تابع لمجموعة، والمحاضرة تابعة لمجموعة، وسجل الحضور بيربط شخص بمحاضرة.

## 4. ملف logic.js (عقل التطبيق)

### الثوابت

السطور 1–5:

```js
// منطق التطبيق بدون أي تعامل مع الواجهة، حتى يسهل اختباره
export const HOLD_MS = 4000;
export const MAX_GAP_MS = 600;
export const MATCH_THRESHOLD = 0.5;
```

- السطر الأول تعليق بيوضح إن الملف ده منطق بس.
- `HOLD_MS = 4000`: مدة الثبات المطلوبة، 4000 مللي ثانية يعني 4 ثواني.
- `MAX_GAP_MS = 600`: لو عدى أكتر من 0.6 ثانية بين لقطتين، الثبات يبدأ من الأول.
- `MATCH_THRESHOLD = 0.5`: أقصى مسافة بين بصمتين عشان نعتبرهم نفس الشخص. لو قللته يبقى أشد (يرفض أكتر)، ولو زودته ممكن يلخبط بين شخصين.
- `export` معناها إن `app.js` يقدر يستورد الحاجة دي.

### دالة `distance(a, b)`: المسافة بين بصمتين

السطور 6–11:

```js
export function distance(a, b) {
  let sum = 0;
  for (let i = 0; i < a.length; i++) sum += (a[i] - b[i]) ** 2;
  return Math.sqrt(sum);
}
```

- بتاخد قايمتين أرقام.
- `let sum = 0`: مجمّع بيبدأ من صفر.
- اللوب بيمشي على الـ 128 رقم، يطرح كل رقم من المقابل له، يربّع الفرق (`** 2`) ويجمعه.
- `Math.sqrt`: الجذر التربيعي للمجموع. دي اسمها **المسافة الإقليدية**.
- كل ما الرقم الناتج أصغر، الوشّين أشبه ببعض.

### دالة `findMatch(people, descriptor, threshold)`: مين ده؟

السطور 12–22:

```js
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
```

- `threshold = MATCH_THRESHOLD`: قيمة افتراضية لو محدش بعت قيمة تانية.
- `best = null`: لسه ملقيناش حد.
- لوب على كل شخص، وجواه لوب على كل بصمة محفوظة له.
- `d`: المسافة بين البصمة المحفوظة والبصمة الحالية.
- بنقبلها لو `d` أقل من أو تساوي الحد، **و** (مفيش أفضل لسه، أو دي أقرب من الأفضل).
- بترجّع `{ person, distance }` لأقرب شخص، أو `null` لو محدش قريب كفاية.

### دالة `createHoldTracker`: عداد الثبات

السطور 23–26:

```js
// يتأكد أن نفس الوجه بقي أمام الكاميرا المدة المطلوبة
export function createHoldTracker(holdMs = HOLD_MS, maxGapMs = MAX_GAP_MS) {
  let key = null, start = 0, last = 0, samples = [], fired = false;
```

دي دالة بترجّع «عداد» له ذاكرة خاصة:
- `key`: مين اللي بنعدّ له (id الشخص أو `'unknown'`).
- `start`: وقت بداية الثبات. `last`: وقت آخر لقطة.
- `samples`: بصمات اللقطات الأخيرة. `fired`: هل أعلنّا النتيجة خلاص؟

### `reset()`: تصفير العداد

السطور 27–32:

```js
  function reset() {
    key = null;
    samples = [];
    fired = false;
  }
```

بيمسح الهوية والعينات ويرجّع `fired` لـ `false`.

### `update(nextKey, descriptor, now)`: بتتنادى مع كل لقطة

السطور 33–55:

```js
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
```

- `changed` بتبقى `true` في 3 حالات: الهوية اتغيرت، **أو** حصل انقطاع أطول من 0.6 ثانية، **أو** البصمة بعدت عن أول عينة. الحالة التالتة مهمة لأن أي شخصين غير مسجلين الاتنين مفتاحهم `'unknown'`.
- لو `changed`: نصفّر، ونحفظ الهوية الجديدة، ونبدأ الوقت من `now`.
- `last = now`: نسجل وقت اللقطة دي.
- `samples.push(Array.from(descriptor))`: نضيف البصمة كمصفوفة عادية عشان تتحفظ في JSON.
- لو العينات زادت عن 5، `splice(1, 1)` تشيل التانية وتسيب الأولى كمرجع.
- `progress`: الوقت اللي فات ÷ 4000، ومش بيعدي 1. ده اللي بيحرك الشريط.
- `done`: تبقى `true` **مرة واحدة بس** أول ما نوصل 4 ثواني.
- `fired = true`: عشان الصوت والتسجيل ميتكرروش مع كل لقطة.
- بترجّع التقدم و`done` ونسخة من العينات (`slice`).
- `return { update, reset }`: ده اللي `app.js` يقدر يستخدمه من العداد.

### دالة `recordAttendance(records, lecture, person, time)`: تسجيل الحضور

السطور 56–62:

```js
export function recordAttendance(records, lecture, person, time) {
  if (person.groupId !== lecture.groupId) return 'wrong-group';
  if (records.some(r => r.lectureId === lecture.id && r.personId === person.id)) return 'already';
  records.push({ lectureId: lecture.id, personId: person.id, time });
  return 'recorded';
}
```

- لو مجموعة الشخص غير مجموعة المحاضرة ترجّع `'wrong-group'`.
- `some(...)`: لو فيه سجل بنفس المحاضرة ونفس الشخص ترجّع `'already'`.
- غير كده تضيف السجل (`push`) وترجّع `'recorded'`.

### دالة `sheetRows(data, lecture)`: صفوف الكشف

السطور 63–79:

```js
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
```

- `find`: تجيب مجموعة المحاضرة.
- `filter`: تاخد أشخاص المجموعة دي بس.
- `map`: تحوّل كل شخص لصف. بتدوّر على سجل حضوره، وتحط الاسم والمجموعة والمحاضرة والتاريخ.
- `present: Boolean(record)`: فيه سجل يبقى حاضر، مفيش يبقى غايب.
- `time`: وقت الحضور، أو فاضي للغايب.
- عشان كده الغايبين بيظهروا في الكشف كمان.

### دالة `toCsv(rows)`: تحويل الكشف لملف

السطور 80–92:

```js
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
```

- CSV ملف نصي، كل سطر فيه صف، والخانات بينها فاصلة.
- `cell`: بتجهّز خانة واحدة. `String(value)` تحوّلها لنص.
- السطر اللي فيه `test`: لو النص بيبدأ بـ `=` أو `+` أو `-` أو `@` بنحط قبله `'`، عشان Excel ميشغلوش كمعادلة (حماية).
- `replaceAll('"', '""')` وبعدين نحط الخانة بين علامتين تنصيص، عشان الفاصلة جوه الاسم متكسرش الملف.
- `lines`: أول سطر العناوين، وبعده سطر لكل صف.
- `'﻿'`: علامة BOM عشان Excel يقرا العربي صح.
- `join(',')` بين الخانات، و`join('\r\n')` بين السطور.

## 5. ملف app.js (الشاشة والكاميرا)

### الاستيراد والمتغيرات العامة

السطور 1–14:

```js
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
```

- `import`: بنجيب الدوال من `logic.js`.
- `LIB`: رابط مكتبة `face-api` على الإنترنت بإصدار ثابت.
- `STORE_KEY`: اسم الخانة في `localStorage`.
- `$`: اختصار لـ `document.getElementById`.
- `data = load()`: البيانات المحفوظة. `tracker`: عداد الثبات.
- `faceapi`: المكتبة بعد تحميلها. `stream`: بث الكاميرا.
- `session`: رقم بيزيد مع كل تشغيل أو إيقاف.
- `pending`: عينات شخص مستني يتكتب اسمه. `audio`: محرك الصوت.

### التخزين والأدوات

السطور 15–25:

```js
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
```

- `load()`: تقرا النص من `localStorage` وتحوّله لكائن بـ `JSON.parse`. لو مفيش أو تالف (`try/catch`) ترجّع قوايم فاضية.
- `save()`: تحوّل البيانات لنص وتحفظها.
- `newId()`: رقم فريد من الوقت الحالي + حروف عشوائية.
- `today()`: تاريخ النهارده بصيغة `YYYY-MM-DD` (ولذلك `en-CA`).

### دالة `beep(...tones)`: التنبيهات

السطور 26–41:

```js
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
```

- `...tones`: تاخد أي عدد من الترددات.
- لو الصوت لسه متفعلش، تخرج.
- لكل تردد: `oscillator` بيولّد النغمة، و`gain` بيتحكم في علو الصوت.
- `at`: كل نغمة تبدأ بعد اللي قبلها بـ 0.18 ثانية.
- الصوت بيبدأ 0.2 ويتلاشى تدريجياً خلال 0.15 ثانية.
- `connect ... destination`: توصيل للسماعة. `start` و`stop`: التشغيل والإيقاف.

### `setStatus` و `el`

السطور 42–53:

```js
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
```

- `setStatus(text)`: تغيّر رسالة الحالة بس لو النص مختلف، عشان قارئ الشاشة ميكررهاش.
- `el(tag, text, className)`: تعمل عنصر HTML جديد. بنستخدم `textContent` عشان لو حد كتب كود في اسمه ميتنفذش.

### `fillSelect`: ملء القوايم المنسدلة

السطور 54–62:

```js
function fillSelect(select, items, label, placeholder) {
  const previous = select.value;
  select.replaceChildren(new Option(placeholder, ''), ...items.map(i => new Option(label(i), i.id)));
  if (items.some(i => i.id === previous)) select.value = previous;
}

const groupName = id => data.groups.find(g => g.id === id)?.name ?? '';
const lectureLabel = l => `${l.title} — ${groupName(l.groupId)} — ${l.date}`;
```

- `previous`: نحفظ الاختيار الحالي.
- `replaceChildren`: نمسح القديم ونحط خيار إرشادي وبعده العناصر.
- لو الاختيار القديم لسه موجود نرجّعه.
- `groupName(id)`: اسم المجموعة من رقمها. `?.` و`??` عشان لو مش موجودة ترجّع فاضي.
- `lectureLabel(l)`: نص المحاضرة: العنوان — المجموعة — التاريخ.

### `fillList`: القوايم اللي فيها زرار حذف

السطور 63–78:

```js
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
```

- لكل عنصر: `li` فيه النص وزرار «حذف».
- `onclick`: يسأل `confirm`، ولو وافقت ينفذ الحذف ويحفظ ويعيد رسم الشاشة.
- لو القايمة فاضية يكتب «لا يوجد شيء بعد».

### دوال الحذف

السطور 79–92:

```js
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
```

- `removePerson`: تشيل الشخص وسجلات حضوره.
- `removeLecture`: تشيل المحاضرة وسجلاتها.
- `removeGroup`: تشيل أشخاص المجموعة ومحاضراتها وبعدين المجموعة نفسها، عشان ميفضلش بيانات يتيمة.

### `render()`: تحديث الشاشة كلها

السطور 93–103:

```js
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
```

بتملأ الأربع قوايم المنسدلة، والتلات قوايم (أشخاص، مجموعات، محاضرات)، وترسم الكشف.

### `selectedLecture` و `renderSheet`

السطور 104–119:

```js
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
```

- `selectedLecture(id)`: المحاضرة المختارة في القايمة.
- `renderSheet`: تجيب الصفوف من `sheetRows`، وتعمل `tr` لكل شخص (اسم، حالة، وقت)، والغايب بلون مختلف.
- تكتب «الحاضرون كذا من كذا»، وتقفل زرار التنزيل لو مفيش صفوف.

### `loadModels()`: تحميل الذكاء الاصطناعي

السطور 120–131:

```js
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
```

- لو متحملة خلاص تخرج.
- `await import`: تحميل المكتبة وقت ما نحتاجها، فالصفحة تفتح بسرعة.
- `Promise.all`: تحميل 3 نماذج مع بعض:
  1. `tinyFaceDetector`: يلاقي مكان الوش.
  2. `faceLandmark68Net`: يحدد 68 نقطة (عين، أنف، بق) عشان يظبط وضع الوش.
  3. `faceRecognitionNet`: يطلّع البصمة (128 رقم).

### `startCamera()`: تشغيل الكاميرا

السطور 132–156:

```js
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
```

- `audio ??= new AudioContext()`: ننشئ الصوت بعد ضغطة المستخدم، لأن المتصفح بيمنعه قبلها.
- نقفل الزرار مؤقتاً عشان متضغطش مرتين.
- نحمّل النماذج، وبعدين `getUserMedia` يطلب إذن الكاميرا الأمامية.
- `srcObject = stream` و`play()`: نعرض البث في الفيديو.
- `loop(++session)`: نبدأ حلقة التعرف برقم جلسة جديد.
- `catch`: رسالة مناسبة: الإذن مرفوض، أو مفيش كاميرا، أو مشكلة تحميل.
- `finally`: نفتح الزرار تاني في كل الأحوال.

### `stopCamera()`: إيقاف الكاميرا

السطور 157–166:

```js
function stopCamera() {
  session++;
  stream?.getTracks().forEach(t => t.stop());
  stream = null;
  $('video').srcObject = null;
  $('cameraBtn').textContent = 'تشغيل الكاميرا';
  closeRegister();
  setStatus('الكاميرا متوقفة.');
}
```

- `session++`: الحلقة القديمة تعرف إنها لازم تقف.
- نوقف كل مسارات البث (فتطفي لمبة الكاميرا).
- نفضّي الفيديو، ونغير نص الزرار، ونقفل فورم التسجيل.

### `loop(mine)`: قلب التطبيق

السطور 167–182:

```js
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
```

- `options`: `inputSize: 320` حجم الصورة اللي بتتحلل، و`scoreThreshold: 0.5` أقل ثقة نقبلها إن ده وش.
- `while (mine === session)`: تفضل شغالة طول ما الجلسة دي هي الحالية.
- `if (!pending)`: لو فورم التسجيل مفتوح نوقف التحليل.
- `detectAllFaces(...).withFaceLandmarks().withFaceDescriptors()`: كل الوشوش ونقاطها وبصماتها.
- بعد الـ `await` نتأكد تاني إن الكاميرا متقفلتش.
- `catch`: خطأ في لقطة ميوقفش التطبيق.
- `setTimeout 150`: استراحة صغيرة عشان الجهاز ميتهنجش.

### `handleFaces(faces)`: القرار

السطور 183–208:

```js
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
```

- لو عدد الوشوش مش 1: نصفّر العداد ونطلب شخص واحد.
- `findMatch`: مين ده؟ و`tracker.update`: بقاله قد إيه؟
- `match?.person.id ?? 'unknown'`: رقم الشخص، أو `unknown`.
- نحرك الشريط حسب التقدم.
- أقل من 4 ثواني: «اثبت أمام الكاميرا». ولو `done` مش `true` يبقى أعلنّا قبل كده فنخرج.
- لو معروف: `attend`.
- لو مش معروف: صوت نازل. لو مفيش مجموعات نطلب إضافة واحدة. غير كده نحفظ العينات في `pending`، ونختار مجموعة المحاضرة تلقائياً، ونظهر الفورم.

### `attend(person)`: نتيجة التعرف

السطور 209–229:

```js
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
```

- لو مفيش محاضرة مختارة: يعرض الاسم ويطلب اختيار محاضرة.
- `recordAttendance` بترجّع واحدة من 3 نتايج، ولكل واحدة صوت ورسالة:
  - `recorded`: نحفظ ونحدّث الكشف، نغمتين طالعين.
  - `already`: نغمة واحدة، «مسجل من قبل».
  - غير كده: نغمتين واطيين، «لست ضمن المجموعة».

### `closeRegister()`

السطور 230–237:

```js
function closeRegister() {
  pending = null;
  tracker.reset();
  $('registerForm').reset();
  $('registerForm').hidden = true;
  $('holdBar').style.width = '0';
}
```

يمسح العينات المنتظرة، ويصفّر العداد، ويفضّي الفورم ويخفيه، ويرجّع الشريط لصفر.

### التنقل بين التبويبات

السطور 238–247:

```js
/* ---------- الأحداث ---------- */
document.querySelectorAll('nav button').forEach(button => {
  button.onclick = () => {
    document.querySelectorAll('nav button, .tab').forEach(n => n.classList.remove('active'));
    button.classList.add('active');
    $(button.dataset.tab).classList.add('active');
    if (button.dataset.tab !== 'attend' && stream) stopCamera();
  };
});
```

- لكل زرار في `nav`: نشيل `active` من الكل ونحطها على الزرار وقسمه.
- `data-tab` في HTML هو اللي بيربط الزرار بالقسم.
- لو سبت تبويب الحضور والكاميرا شغالة، تقف.

### ربط الأزرار

السطور 248–252:

```js
$('cameraBtn').onclick = () => (stream ? stopCamera() : startCamera());
$('cancelRegister').onclick = closeRegister;
$('attendLecture').onchange = () => tracker.reset();
$('sheetLecture').onchange = renderSheet;
```

- زرار الكاميرا: يوقف لو شغالة، ويشغل لو واقفة.
- «إلغاء»: يقفل الفورم.
- تغيير المحاضرة: يصفّر العداد عشان يتعرف من جديد.
- تغيير محاضرة الكشف: يعيد رسمه.

### تسجيل شخص جديد

السطور 253–264:

```js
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
```

- `preventDefault`: نمنع الصفحة من إعادة التحميل.
- `trim`: نشيل المسافات الزيادة. لو مفيش اسم أو عينات نخرج.
- نعمل الشخص بالبصمات (`descriptors: pending`)، ونحفظه.
- نقفل الفورم، ونحدّث الشاشة، ونسجل حضوره على طول.

### إضافة مجموعة

السطور 265–274:

```js
$('groupForm').onsubmit = event => {
  event.preventDefault();
  const name = $('groupName').value.trim();
  if (!name) return;
  data.groups.push({ id: newId(), name });
  save();
  event.target.reset();
  render();
};
```

ناخد الاسم، نضيفه برقم جديد، نحفظ، نفضّي الفورم، ونحدّث الشاشة.

### إضافة محاضرة

السطور 275–285:

```js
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
```

نفس الفكرة بالعنوان والمجموعة والتاريخ، وبعدها نرجّع التاريخ لتاريخ النهارده.

### تنزيل CSV

السطور 286–295:

```js
$('exportBtn').onclick = () => {
  const lecture = selectedLecture('sheetLecture');
  if (!lecture) return;
  const link = el('a');
  link.href = URL.createObjectURL(new Blob([toCsv(sheetRows(data, lecture))], { type: 'text/csv;charset=utf-8' }));
  link.download = `attendance-${lecture.date}.csv`;
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 1000);
};
```

- `Blob`: ملف في الذاكرة من ناتج `toCsv`.
- `createObjectURL`: رابط مؤقت له.
- `download`: اسم الملف. `click()`: يبدأ التنزيل.
- بعد ثانية نمسح الرابط المؤقت.

### بداية التشغيل

السطور 296–297:

```js
$('lectureDate').value = today();
render();
```

آخر سطرين بيتنفذوا أول ما الصفحة تفتح: تاريخ النهارده في الفورم، ورسم الشاشة.

## 6. ملف index.html (الهيكل)

### رأس الصفحة

السطور 1–11:

```html
<!DOCTYPE html>
<html lang="ar" dir="rtl">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>حاضر — تسجيل الحضور بالوجه</title>
  <link rel="icon" href="data:,">
  <link rel="preconnect" href="https://fonts.googleapis.com">
  <link href="https://fonts.googleapis.com/css2?family=Tajawal:wght@400;500;700;800&display=swap" rel="stylesheet">
  <link rel="stylesheet" href="style.css">
</head>
```

- `DOCTYPE`: ده HTML5. و`lang="ar" dir="rtl"`: عربي ومن اليمين للشمال.
- `charset utf-8`: عشان العربي. `viewport`: مناسبة للموبايل.
- `title`: اسم التبويب. `icon href="data:,"`: أيقونة فاضية.
- السطور اللي فيها `fonts`: خط Tajawal من Google.
- `style.css`: ملف الشكل.

### الشريط العلوي

السطور 12–22:

```html
<body>
  <header>
    <h1>حاضر</h1>
    <nav>
      <button data-tab="attend" class="active">الحضور</button>
      <button data-tab="people">الأشخاص</button>
      <button data-tab="classes">المجموعات والمحاضرات</button>
      <button data-tab="sheet">الكشف</button>
    </nav>
  </header>
```

اسم التطبيق وأربع أزرار. كل زرار فيه `data-tab` بنفس `id` القسم بتاعه.

### قسم الحضور

السطور 23–34:

```html
  <main>
    <section id="attend" class="tab active">
      <div class="toolbar">
        <label>المحاضرة <select id="attendLecture"></select></label>
        <button id="cameraBtn" class="primary">تشغيل الكاميرا</button>
      </div>
      <div class="stage">
        <video id="video" playsinline muted></video>
        <div class="hold"><span id="holdBar"></span></div>
      </div>
      <p id="status" role="status">اختر المحاضرة ثم شغّل الكاميرا.</p>
```

- `select#attendLecture`: اختيار المحاضرة. `button#cameraBtn`: تشغيل الكاميرا.
- `video`: `playsinline` عشان الآيفون ميفتحوش بملء الشاشة، و`muted` من غير صوت.
- `.hold > #holdBar`: شريط الأربع ثواني.
- `p#status role="status"`: رسالة الحالة.

### فورم الشخص الجديد

السطور 35–45:

```html
      <form id="registerForm" class="card" hidden>
        <h2>شخص غير مسجل</h2>
        <label>الاسم <input id="newName" required maxlength="60" autocomplete="off"></label>
        <label>المجموعة <select id="newGroup" required></select></label>
        <div class="row">
          <button class="primary">تسجيل</button>
          <button type="button" id="cancelRegister">إلغاء</button>
        </div>
      </form>
    </section>
```

مخفي بـ `hidden`. فيه الاسم (`required` إجباري، وأقصى 60 حرف) والمجموعة، وزرارين: «تسجيل» بيبعت الفورم، و«إلغاء» نوعه `button` فمبيبعتش.

### قسم الأشخاص

السطور 46–50:

```html
    <section id="people" class="tab">
      <h2>الأشخاص المسجلون</h2>
      <ul id="peopleList" class="list"></ul>
    </section>
```

قايمة فاضية `ul#peopleList` بيملاها `render()`.

### قسم المجموعات والمحاضرات

السطور 51–68:

```html
    <section id="classes" class="tab">
      <form id="groupForm" class="card">
        <h2>مجموعة جديدة</h2>
        <label>اسم المجموعة <input id="groupName" required maxlength="40" autocomplete="off"></label>
        <button class="primary">إضافة المجموعة</button>
      </form>
      <ul id="groupList" class="list"></ul>

      <form id="lectureForm" class="card">
        <h2>محاضرة جديدة</h2>
        <label>عنوان المحاضرة <input id="lectureTitle" required maxlength="60" autocomplete="off"></label>
        <label>المجموعة <select id="lectureGroup" required></select></label>
        <label>التاريخ <input id="lectureDate" type="date" required></label>
        <button class="primary">إضافة المحاضرة</button>
      </form>
      <ul id="lectureList" class="list"></ul>
    </section>
```

فورم مجموعة وقايمتها، وفورم محاضرة (عنوان، مجموعة، تاريخ) وقايمتها.

### قسم الكشف

السطور 69–81:

```html
    <section id="sheet" class="tab">
      <div class="toolbar">
        <label>المحاضرة <select id="sheetLecture"></select></label>
        <button id="exportBtn" class="primary">تنزيل CSV</button>
      </div>
      <p id="sheetSummary"></p>
      <table>
        <thead><tr><th>الاسم</th><th>الحالة</th><th>الوقت</th></tr></thead>
        <tbody id="sheetBody"></tbody>
      </table>
    </section>
  </main>
```

اختيار المحاضرة، وزرار CSV، وملخص العدد، وجدول `tbody#sheetBody` بيتملا من الكود.

### نهاية الصفحة

السطور 82–85:

```html
  <footer>بصمات الوجوه والسجلات تُحفظ في هذا المتصفح فقط ولا تُرسل إلى أي خادم.</footer>
  <script type="module" src="app.js"></script>
</body>
</html>
```

ملاحظة الخصوصية، و`script type="module"` بيشغل `app.js` ويسمح بـ `import`.

## 7. ملف style.css (الشكل)

### الألوان والأساسيات

السطور 1–11:

```css
:root {
  --ink: #10262b;
  --paper: #f3f6f4;
  --card: #ffffff;
  --accent: #0f766e;
  --signal: #e4572e;
  --line: #d5dedb;
}
* { box-sizing: border-box; }
[hidden] { display: none !important; }
body { margin: 0; font-family: Tajawal, system-ui, sans-serif; background: var(--paper); color: var(--ink); }
```

- `:root`: متغيرات الألوان: `--ink` غامق، `--paper` الخلفية، `--card` أبيض، `--accent` أخضر مزرق، `--signal` برتقالي للتنبيه، `--line` الحدود.
- `box-sizing: border-box`: العرض يشمل الحشو والحدود.
- `[hidden]`: أي عنصر مخفي يفضل مخفي حتى لو له `display`.
- `body`: الخط ولون الخلفية والنص.

### الشريط العلوي

السطور 12–17:

```css
header { background: var(--ink); color: #fff; padding: 12px 16px 0; }
h1 { margin: 0 0 8px; font-weight: 800; }
h2 { margin: 0 0 4px; font-size: 1.15rem; }
nav { display: flex; gap: 4px; overflow-x: auto; }
nav button { background: none; border: 0; border-bottom: 4px solid transparent; color: #b9cfd0; white-space: nowrap; }
nav button.active { color: #fff; border-bottom-color: var(--signal); }
```

خلفية غامقة، عنوان تقيل، وأزرار تبويب تحت النشط منها خط برتقالي. `overflow-x: auto` يخليها تتسحب في الموبايل.

### التخطيط

السطور 18–20:

```css
main { max-width: 720px; margin: 0 auto; padding: 16px; }
.tab { display: none; }
.tab.active { display: grid; gap: 14px; }
```

- `main`: عرض أقصى 720px في النص.
- `.tab` مخفي، و`.tab.active` ظاهر بشبكة ومسافة 14px. دي طريقة التبويبات.

### الأزرار والحقول

السطور 21–29:

```css
button, input, select { font: inherit; padding: 9px 14px; border-radius: 8px; }
input, select { border: 1px solid var(--line); background: #fff; color: var(--ink); }
button { border: 1px solid var(--line); background: var(--card); color: var(--ink); cursor: pointer; }
button.primary { background: var(--accent); border-color: var(--accent); color: #fff; font-weight: 700; }
button.danger { color: var(--signal); }
button:disabled { opacity: .5; cursor: default; }
:focus-visible { outline: 3px solid var(--signal); outline-offset: 2px; }
label { display: grid; gap: 4px; font-weight: 500; }
.toolbar { display: flex; flex-wrap: wrap; gap: 10px; align-items: end; justify-content: space-between; }
```

شكل موحد. `.primary` الزرار الأساسي، `.danger` الحذف، `:disabled` باهت، `:focus-visible` إطار للي بيستخدم الكيبورد. `label` يحط النص فوق الحقل، و`.toolbar` صف بيلف لو الشاشة صغيرة.

### الكاميرا

السطور 30–34:

```css
.stage { position: relative; background: var(--ink); border-radius: 14px; overflow: hidden; aspect-ratio: 4 / 3; }
video { width: 100%; height: 100%; object-fit: cover; transform: scaleX(-1); }
.hold { position: absolute; inset: auto 0 0 0; height: 8px; background: #ffffff33; }
.hold span { display: block; height: 100%; width: 0; background: var(--signal); }
#status { margin: 0; font-size: 1.35rem; font-weight: 700; text-align: center; min-height: 1.6em; }
```

- `.stage`: إطار بنسبة 4:3 وزوايا دائرية.
- `video`: يملا الإطار (`object-fit: cover`)، و`scaleX(-1)` تقلبه زي المراية.
- `.hold`: خلفية الشريط تحت، و`.hold span` الجزء البرتقالي اللي عرضه بيزيد من الكود.
- `#status`: رسالة كبيرة في النص.

### الكروت والقوايم والجدول

السطور 35–42:

```css
.card { display: grid; gap: 10px; background: var(--card); border: 1px solid var(--line); border-radius: 12px; padding: 14px; }
.row { display: flex; gap: 8px; }
.list { list-style: none; margin: 0; padding: 0; display: grid; gap: 6px; }
.list li { display: flex; justify-content: space-between; align-items: center; gap: 10px; background: var(--card); border: 1px solid var(--line); border-radius: 8px; padding: 8px 12px; }
table { width: 100%; border-collapse: collapse; background: var(--card); }
th, td { border-bottom: 1px solid var(--line); padding: 10px; text-align: right; }
td.absent { color: var(--signal); }
footer { text-align: center; padding: 20px; font-size: .9rem; color: #546a6e; }
```

`.card` للفورمات، `.row` صف أزرار، `.list` القوايم، `table` و`td.absent` للغايب باللون البرتقالي، و`footer` صغير في الآخر.

## 8. أسئلة ممكن تتسأل فيها

**المشروع بيتعرف على الوش إزاي؟** نموذج مدرّب جاهز بيحوّل الوش لـ 128 رقم، وإحنا بنقيس المسافة بين الأرقام.

**هل إنت اللي دربت النموذج؟** لأ. النماذج جاهزة من مكتبة `face-api`، وشغلنا هو التطبيق اللي حواليها.

**ليه 4 ثواني؟** عشان حد معدّي قدام الكاميرا ميتسجلش بالغلط.

**البيانات فين؟** في `localStorage` على نفس الجهاز والمتصفح. مبتتنقلش بين الأجهزة، ومسح بيانات المتصفح بيمسحها.

**لو حد حط صورة قدام الكاميرا؟** ممكن تتقبل. التطبيق مفيهوش كشف تزوير، ودي نقطة تطوير.

**محتاج إنترنت؟** أيوه، عشان المكتبة والنماذج بتتحمل من jsDelivr.
