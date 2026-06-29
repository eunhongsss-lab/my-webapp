// 오늘의 운동 루틴 - app.js
// 종목 추가/수정/삭제, 완료 토글, 카테고리별 렌더링, localStorage 저장.

// ===== 데이터 모델 =====
// 종목 하나의 형태:
// { id, name, category, sets, reps, weight, completed }
//   id       : 고유값 (생성 시각 기반 문자열)
//   name     : 종목명 (문자열)
//   category : 카테고리 (문자열, 아래 CATEGORIES 중 하나)
//   sets     : 세트 수 (숫자)
//   reps     : 횟수 (숫자)
//   weight   : 무게 kg (숫자)
//   completed: 완료 여부 (불리언, 기본 false)

const STORAGE_KEY = 'workout_routines';
const HISTORY_KEY = 'workout_history';

// 카테고리는 5개로 고정. 화면 표시 순서도 이 순서를 따른다.
const CATEGORIES = ['가슴', '전면·측면 어깨', '등', '후면 어깨', '하체'];

// 요일 표시용 (0=일 ... 6=토)
const WEEKDAYS = ['일', '월', '화', '수', '목', '금', '토'];

// 전체 데이터는 메모리에서 이 배열로 관리한다.
let routines = [];

// 운동 기록: { 'YYYY-MM-DD': { date, dow, items:[{name,category,sets,reps,weight,completed}] } }
let history = {};

// DOM 요소 참조 (DOMContentLoaded에서 채움)
let listEl, nameInput, categoryInput, setsInput, repsInput, weightInput, addBtn, resetBtn;
let historyBtn, historyEl, historyListEl, clearHistoryBtn;

// ===== 저장 / 불러오기 =====

// localStorage에서 데이터를 읽어 routines에 복원. 없거나 깨졌으면 빈 배열.
function load() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    routines = raw ? JSON.parse(raw) : [];
    // 이전 버전 데이터 호환: sets 필드가 없으면 0으로 채운다.
    routines.forEach((r) => {
      if (typeof r.sets !== 'number') r.sets = 0;
    });
  } catch (e) {
    console.warn('저장된 데이터를 읽지 못해 초기화합니다.', e);
    routines = [];
  }
  return routines;
}

// routines를 JSON 문자열로 localStorage에 저장.
function save() {
  localStorage.setItem(STORAGE_KEY, JSON.stringify(routines));
}

// 운동 기록 불러오기. 없거나 깨졌으면 빈 객체.
function loadHistory() {
  try {
    const raw = localStorage.getItem(HISTORY_KEY);
    history = raw ? JSON.parse(raw) : {};
  } catch (e) {
    console.warn('운동 기록을 읽지 못해 초기화합니다.', e);
    history = {};
  }
  return history;
}

// 운동 기록 저장.
function saveHistory() {
  localStorage.setItem(HISTORY_KEY, JSON.stringify(history));
}

// 영문 요일 약어 → 인덱스 (0=일 ... 6=토)
const EN_DOW = { Sun: 0, Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6 };

// 한국 시간(KST, Asia/Seoul) 기준 오늘 정보. 기기 시간대와 무관하게 동작.
function kstDateInfo() {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Seoul',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    weekday: 'short',
  }).formatToParts(new Date());
  const get = (type) => parts.find((p) => p.type === type).value;
  return {
    key: `${get('year')}-${get('month')}-${get('day')}`, // YYYY-MM-DD
    dow: EN_DOW[get('weekday')],
  };
}

// 완료된 종목이 하나라도 바뀔 때마다 "오늘" 기록을 현재 상태로 갱신한다.
// 완료가 0개면 그날은 기록하지 않는다(쉬는 날은 남기지 않음).
function recordToday() {
  const { key, dow } = kstDateInfo();
  const hasDone = routines.some((r) => r.completed);

  if (!hasDone) {
    delete history[key];
  } else {
    history[key] = {
      date: key,
      dow: dow,
      // 그날의 루틴 전체를 스냅샷으로 보관(완료/전체 집계를 위해 미완료 종목도 포함)
      items: routines.map((r) => ({
        name: r.name,
        category: r.category,
        sets: r.sets,
        reps: r.reps,
        weight: r.weight,
        completed: r.completed,
      })),
    };
  }
  saveHistory();

  // 기록 패널이 열려 있으면 즉시 갱신
  if (historyEl && !historyEl.classList.contains('hidden')) {
    renderHistory();
  }
}

// ===== 도우미 =====

// 고유 id 생성 (생성 시각 기반 문자열)
function createId() {
  return Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
}

// 새 종목 객체 생성 — 저장은 호출하는 쪽에서 save()로.
function createRoutine({ name, category, sets = 0, reps = 0, weight = 0 }) {
  return {
    id: createId(),
    name,
    category,
    sets: Number(sets) || 0,
    reps: Number(reps) || 0,
    weight: Number(weight) || 0,
    completed: false,
  };
}

// 특수문자 깨짐/주입 방지를 위한 간단한 이스케이프
function escapeHtml(str) {
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

// ===== 종목 추가 =====
function addRoutine() {
  const name = nameInput.value.trim();
  const category = categoryInput.value;
  const sets = Number(setsInput.value);
  const reps = Number(repsInput.value);
  const weight = Number(weightInput.value);

  // 검증: 종목명 필수
  if (!name) {
    alert('종목명을 입력해 주세요.');
    nameInput.focus();
    return;
  }
  // 검증: 세트·횟수·무게는 0 이상 숫자만 (빈 칸은 0으로 처리)
  if (!Number.isFinite(sets) || sets < 0) {
    alert('세트는 0 이상 숫자만 입력할 수 있어요.');
    setsInput.focus();
    return;
  }
  if (!Number.isFinite(reps) || reps < 0) {
    alert('횟수는 0 이상 숫자만 입력할 수 있어요.');
    repsInput.focus();
    return;
  }
  if (!Number.isFinite(weight) || weight < 0) {
    alert('무게는 0 이상 숫자만 입력할 수 있어요.');
    weightInput.focus();
    return;
  }

  routines.push(createRoutine({ name, category, sets, reps, weight }));
  save();
  render();

  // 입력칸 정리 후 다음 입력 준비
  nameInput.value = '';
  setsInput.value = '';
  repsInput.value = '';
  weightInput.value = '';
  nameInput.focus();
}

// id로 종목 하나 찾기
function findRoutine(id) {
  return routines.find((r) => r.id === id);
}

// ===== 완료 토글 =====
function toggleComplete(id) {
  const item = findRoutine(id);
  if (!item) return;
  item.completed = !item.completed;
  save();
  recordToday();
  render();
}

// ===== 수정 (prompt 방식) =====
function editRoutine(id) {
  const item = findRoutine(id);
  if (!item) return;

  const name = prompt('종목명', item.name);
  if (name === null) return; // 취소
  if (!name.trim()) {
    alert('종목명은 비울 수 없어요.');
    return;
  }

  const category = prompt(`카테고리 (${CATEGORIES.join(' / ')})`, item.category);
  if (category === null) return;
  if (!CATEGORIES.includes(category)) {
    alert('카테고리는 다음 중 하나여야 해요:\n' + CATEGORIES.join(' / '));
    return;
  }

  const setsStr = prompt('세트 수', item.sets);
  if (setsStr === null) return;
  const sets = Number(setsStr);
  if (!Number.isFinite(sets) || sets < 0) {
    alert('세트는 0 이상 숫자만 입력할 수 있어요.');
    return;
  }

  const repsStr = prompt('횟수', item.reps);
  if (repsStr === null) return;
  const reps = Number(repsStr);
  if (!Number.isFinite(reps) || reps < 0) {
    alert('횟수는 0 이상 숫자만 입력할 수 있어요.');
    return;
  }

  const weightStr = prompt('무게(kg)', item.weight);
  if (weightStr === null) return;
  const weight = Number(weightStr);
  if (!Number.isFinite(weight) || weight < 0) {
    alert('무게는 0 이상 숫자만 입력할 수 있어요.');
    return;
  }

  item.name = name.trim();
  item.category = category;
  item.sets = sets;
  item.reps = reps;
  item.weight = weight;
  save();
  recordToday();
  render();
}

// ===== 순서 바꾸기 (드래그) =====
// 핸들(⠿)을 잡고 끌면 같은 카테고리 안에서 순서를 바꾼다. 마우스·터치 모두 지원.
let drag = null; // { id, category, section, row, handle, pointerId }

function onDragStart(e) {
  const handle = e.target.closest('.drag-handle');
  if (!handle) return;
  // 마우스는 좌클릭만
  if (e.pointerType === 'mouse' && e.button !== 0) return;

  const row = handle.closest('.routine');
  const section = handle.closest('.category');
  if (!row || !section) return;

  const item = findRoutine(row.dataset.id);
  if (!item) return;

  e.preventDefault();
  drag = { id: item.id, category: item.category, section, row, pointerId: e.pointerId };
  row.classList.add('dragging');
  try {
    handle.setPointerCapture(e.pointerId);
  } catch (_) {}

  document.addEventListener('pointermove', onDragMove);
  document.addEventListener('pointerup', onDragEnd);
  document.addEventListener('pointercancel', onDragEnd);
}

function onDragMove(e) {
  if (!drag) return;
  e.preventDefault();

  const point = document.elementFromPoint(e.clientX, e.clientY);
  const overRow = point && point.closest('.routine');
  if (!overRow || overRow === drag.row) return;
  // 같은 카테고리 안에서만 이동
  if (overRow.closest('.category') !== drag.section) return;

  // 가리키는 종목의 위쪽 절반이면 그 앞에, 아래쪽 절반이면 그 뒤에 삽입
  const rect = overRow.getBoundingClientRect();
  const before = e.clientY - rect.top < rect.height / 2;
  drag.section.insertBefore(drag.row, before ? overRow : overRow.nextSibling);
}

function onDragEnd() {
  if (!drag) return;
  document.removeEventListener('pointermove', onDragMove);
  document.removeEventListener('pointerup', onDragEnd);
  document.removeEventListener('pointercancel', onDragEnd);
  drag.row.classList.remove('dragging');

  // 현재 DOM 순서를 routines 배열에 반영
  const orderedIds = Array.from(drag.section.querySelectorAll('.routine')).map(
    (r) => r.dataset.id
  );
  commitOrder(drag.category, orderedIds);
  drag = null;
  render();
}

// 특정 카테고리의 종목 순서를 orderedIds 순으로 재배치(다른 카테고리는 그대로).
function commitOrder(category, orderedIds) {
  const byId = new Map(routines.map((r) => [r.id, r]));
  const ordered = orderedIds.map((id) => byId.get(id)).filter(Boolean);
  let k = 0;
  routines = routines.map((r) => (r.category === category ? ordered[k++] : r));
  save();
}

// ===== 삭제 =====
function deleteRoutine(id) {
  const item = findRoutine(id);
  if (!item) return;
  if (!confirm(`"${item.name}" 종목을 삭제할까요?`)) return;
  routines = routines.filter((r) => r.id !== id);
  save();
  recordToday();
  render();
}

// ===== 전체 초기화 (완료 상태만 리셋, 종목은 유지) =====
function resetCompletion() {
  if (routines.length === 0) return;
  if (!confirm('모든 종목의 완료 표시를 해제할까요? (종목과 기록은 유지됩니다)')) return;
  routines.forEach((r) => {
    r.completed = false;
  });
  save();
  recordToday(); // 모든 완료 해제 → 오늘 기록은 비워짐
  render();
}

// ===== 화면 렌더링 =====
// routines를 카테고리별 섹션으로 그룹화해서 표시한다.
function render() {
  listEl.innerHTML = '';

  if (routines.length === 0) {
    listEl.innerHTML = '<p class="empty">아직 등록된 운동이 없어요. 위에서 추가해 보세요!</p>';
    return;
  }

  // 고정된 카테고리 순서대로 섹션을 그린다. 비어 있는 카테고리는 건너뜀.
  CATEGORIES.forEach((category) => {
    const items = routines.filter((r) => r.category === category);
    if (items.length === 0) return;

    const section = document.createElement('section');
    section.className = 'category';

    const doneCount = items.filter((r) => r.completed).length;
    const heading = document.createElement('h2');
    heading.className = 'category-title';
    heading.innerHTML =
      `<span>■ ${escapeHtml(category)}</span>` +
      `<span class="category-count">${doneCount}/${items.length}</span>`;
    section.appendChild(heading);

    items.forEach((item) => {
      const row = document.createElement('div');
      row.className = 'routine' + (item.completed ? ' is-completed' : '');
      row.dataset.id = item.id;
      // 드래그핸들 + 체크박스 + 정보 + [수정][삭제]
      row.innerHTML =
        `<span class="drag-handle" aria-label="끌어서 순서 바꾸기" title="끌어서 순서 바꾸기">⠿</span>` +
        `<input type="checkbox" class="routine-check" data-action="toggle"${item.completed ? ' checked' : ''}>` +
        `<span class="routine-info">` +
          `<span class="routine-name">${escapeHtml(item.name)}</span>` +
          `<span class="routine-meta">${item.sets}세트 · ${item.reps}회 · ${item.weight}kg</span>` +
        `</span>` +
        `<span class="routine-actions">` +
          `<button type="button" class="btn-sm" data-action="edit">수정</button>` +
          `<button type="button" class="btn-sm btn-danger" data-action="delete">삭제</button>` +
        `</span>`;
      section.appendChild(row);
    });

    listEl.appendChild(section);
  });
}

// ===== 운동 기록 렌더링 (최신 날짜순) =====
function renderHistory() {
  historyListEl.innerHTML = '';

  const dates = Object.keys(history).sort().reverse(); // 최신 날짜 먼저

  if (dates.length === 0) {
    historyListEl.innerHTML = '<p class="empty">아직 저장된 운동 기록이 없어요. 종목을 완료하면 오늘 날짜로 기록됩니다.</p>';
    return;
  }

  dates.forEach((date) => {
    const day = history[date];
    const items = Array.isArray(day.items) ? day.items : [];
    const totalDone = items.filter((it) => it.completed).length;

    const card = document.createElement('section');
    card.className = 'history-day';

    const dow = WEEKDAYS[day.dow] ?? '';
    // 헤더(날짜)를 탭하면 상세 종목 목록이 펼쳐진다. 위임 처리용으로 data-action 부여.
    const head = document.createElement('button');
    head.type = 'button';
    head.className = 'history-day-head';
    head.dataset.action = 'toggle-detail';
    head.setAttribute('aria-expanded', 'false');
    head.innerHTML =
      `<span class="history-date"><span class="history-caret" aria-hidden="true">▸</span> ${escapeHtml(date)} (${dow})</span>` +
      `<span class="category-count">완료 ${totalDone}/${items.length}</span>`;
    card.appendChild(head);

    // 요약 줄: 탭하기 전에도 보이는 카테고리별 완료 현황(완료 1개 이상만)
    CATEGORIES.forEach((category) => {
      const inCat = items.filter((it) => it.category === category);
      const doneInCat = inCat.filter((it) => it.completed).length;
      if (doneInCat === 0) return;

      const line = document.createElement('div');
      line.className = 'history-line';
      line.textContent = `${category} ${inCat.length}종목 · 완료 ${doneInCat}/${inCat.length}`;
      card.appendChild(line);
    });

    // 상세: 카테고리별로 그날 기록한 모든 종목과 세트·횟수·무게를 표시(기본 접힘)
    const detail = document.createElement('div');
    detail.className = 'history-detail hidden';

    CATEGORIES.forEach((category) => {
      const inCat = items.filter((it) => it.category === category);
      if (inCat.length === 0) return;

      const group = document.createElement('div');
      group.className = 'history-cat';
      group.innerHTML = `<div class="history-cat-name">${escapeHtml(category)}</div>`;

      inCat.forEach((it) => {
        const ex = document.createElement('div');
        ex.className = 'history-exercise' + (it.completed ? ' is-done' : '');
        ex.innerHTML =
          `<span class="history-ex-check" aria-hidden="true">${it.completed ? '✅' : '⬜'}</span>` +
          `<span class="history-ex-name">${escapeHtml(it.name)}</span>` +
          `<span class="history-ex-meta">${it.sets}세트 · ${it.reps}회 · ${it.weight}kg</span>`;
        group.appendChild(ex);
      });

      detail.appendChild(group);
    });

    card.appendChild(detail);
    historyListEl.appendChild(card);
  });
}

// 기록 패널 열기/닫기
function toggleHistory() {
  const willShow = historyEl.classList.contains('hidden');
  historyEl.classList.toggle('hidden');
  historyBtn.textContent = willShow ? '📅 기록 닫기' : '📅 기록 보기';
  if (willShow) {
    renderHistory();
    historyEl.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }
}

// 기록 전체 삭제
function clearHistory() {
  if (Object.keys(history).length === 0) return;
  if (!confirm('저장된 운동 기록을 모두 삭제할까요? (오늘 루틴은 그대로 유지됩니다)')) return;
  history = {};
  saveHistory();
  renderHistory();
}

// ===== 앱 시작 =====
document.addEventListener('DOMContentLoaded', () => {
  listEl = document.getElementById('list');
  nameInput = document.getElementById('nameInput');
  categoryInput = document.getElementById('categoryInput');
  setsInput = document.getElementById('setsInput');
  repsInput = document.getElementById('repsInput');
  weightInput = document.getElementById('weightInput');
  addBtn = document.getElementById('addBtn');
  resetBtn = document.getElementById('resetBtn');
  historyBtn = document.getElementById('historyBtn');
  historyEl = document.getElementById('history');
  historyListEl = document.getElementById('historyList');
  clearHistoryBtn = document.getElementById('clearHistoryBtn');

  load();
  loadHistory();
  render();

  addBtn.addEventListener('click', addRoutine);
  historyBtn.addEventListener('click', toggleHistory);
  clearHistoryBtn.addEventListener('click', clearHistory);

  // 기록 날짜(헤더)를 탭하면 그날 상세 종목 목록을 펼치고 접는다.
  historyListEl.addEventListener('click', (e) => {
    const head = e.target.closest('[data-action="toggle-detail"]');
    if (!head) return;
    const card = head.closest('.history-day');
    const detail = card && card.querySelector('.history-detail');
    if (!detail) return;
    const willShow = detail.classList.contains('hidden');
    detail.classList.toggle('hidden');
    head.setAttribute('aria-expanded', willShow ? 'true' : 'false');
    const caret = head.querySelector('.history-caret');
    if (caret) caret.textContent = willShow ? '▾' : '▸';
  });
  // 종목명 입력 후 Enter로도 추가
  nameInput.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') addRoutine();
  });

  resetBtn.addEventListener('click', resetCompletion);

  // 종목 줄의 버튼/체크박스는 list에 이벤트 위임으로 한 번만 등록
  listEl.addEventListener('click', (e) => {
    const target = e.target.closest('[data-action]');
    if (!target) return;
    const row = target.closest('.routine');
    if (!row) return;
    const id = row.dataset.id;

    switch (target.dataset.action) {
      case 'toggle':
        toggleComplete(id);
        break;
      case 'edit':
        editRoutine(id);
        break;
      case 'delete':
        deleteRoutine(id);
        break;
    }
  });

  // 드래그로 순서 바꾸기 (핸들에서 시작)
  listEl.addEventListener('pointerdown', onDragStart);

  console.log(
    `운동 루틴 앱 시작 — 종목 ${routines.length}개, 기록 ${Object.keys(history).length}일치`,
    routines,
    history
  );
});
