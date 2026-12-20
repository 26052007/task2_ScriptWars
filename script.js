(function () {
  'use strict';

  const SIZE = 16;
  const TOTAL = SIZE * SIZE;
  const STORAGE_KEY = 'pixelreplay.state';
  const REPLAY_TARGET_MS = 10000;
  const REPLAY_HOLD_MS = 900;

  const PALETTE = [
    '#1e0a04', '#4a1d0b', '#7a2e10', '#b8431a',
    '#d9541e', '#f08a5d', '#f6b48f', '#fbe3d3',
    '#ffffff', '#d9d9d4', '#8c8c86', '#3a3a38',
    '#f2c14e', '#4fa36b', '#3b6fd4', '#7a4fb5'
  ];

  const gridEl = document.getElementById('grid');
  const swatchesEl = document.getElementById('swatches');
  const colorInput = document.getElementById('color-input');
  const statusEl = document.getElementById('status');
  const undoBtn = document.getElementById('undo-btn');
  const redoBtn = document.getElementById('redo-btn');
  const clearBtn = document.getElementById('clear-btn');
  const exportBtn = document.getElementById('export-btn');
  const replayBtn = document.getElementById('replay-btn');
  const progressFill = document.getElementById('progress-fill');
  const progressLabel = document.getElementById('progress-label');
  const toolButtons = document.querySelectorAll('[data-tool]');
  const speedButtons = document.querySelectorAll('[data-speed]');

  // cells[i] is a hex string or null for an empty cell.
  let cells = new Array(TOTAL).fill(null);

  // An action is { kind, changes: [[index, before, after], ...] }.
  let undoStack = [];
  let redoStack = [];

  // The replay log only ever grows. Entries are { kind, changes: [[index, after], ...] }.
  // Undo and redo do not touch it.
  let actionLog = [];

  let tool = 'brush';
  let color = '#d9541e';
  let speed = 1;
  let stroke = null;
  let replay = null;

  const cellEls = [];
  for (let i = 0; i < TOTAL; i++) {
    const el = document.createElement('div');
    el.className = 'cell';
    gridEl.appendChild(el);
    cellEls.push(el);
  }

  const swatchEls = PALETTE.map(function (hex) {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'swatch';
    b.style.backgroundColor = hex;
    b.dataset.color = hex;
    b.setAttribute('aria-label', 'Colour ' + hex);
    b.setAttribute('aria-pressed', 'false');
    b.setAttribute('data-lock', '');
    swatchesEl.appendChild(b);
    return b;
  });

  function paintCell(i, value) {
    cellEls[i].style.backgroundColor = value === undefined ? (cells[i] || '') : (value || '');
  }

  function renderBoard() {
    for (let i = 0; i < TOTAL; i++) paintCell(i);
  }

  function setStatus(text) {
    statusEl.textContent = text;
  }

  function indexFromEvent(e) {
    const r = gridEl.getBoundingClientRect();
    const x = (e.clientX - r.left) / r.width;
    const y = (e.clientY - r.top) / r.height;
    if (x < 0 || y < 0 || x >= 1 || y >= 1) return -1;
    return Math.floor(y * SIZE) * SIZE + Math.floor(x * SIZE);
  }

  // Bresenham between two cell indexes so a fast drag leaves no gaps.
  function cellsBetween(from, to) {
    let x0 = from % SIZE;
    let y0 = Math.floor(from / SIZE);
    const x1 = to % SIZE;
    const y1 = Math.floor(to / SIZE);
    const dx = Math.abs(x1 - x0);
    const dy = -Math.abs(y1 - y0);
    const sx = x0 < x1 ? 1 : -1;
    const sy = y0 < y1 ? 1 : -1;
    let err = dx + dy;
    const out = [];
    for (;;) {
      out.push(y0 * SIZE + x0);
      if (x0 === x1 && y0 === y1) break;
      const e2 = 2 * err;
      if (e2 >= dy) { err += dy; x0 += sx; }
      if (e2 <= dx) { err += dx; y0 += sy; }
    }
    return out;
  }

  function addToStroke(i) {
    if (stroke.seen.has(i)) return;
    stroke.seen.add(i);
    const before = cells[i];
    const after = stroke.value;
    if (before === after) return;
    stroke.changes.push([i, before, after]);
    cells[i] = after;
    paintCell(i);
  }

  function commit(kind, changes) {
    undoStack.push({ kind: kind, changes: changes });
    redoStack = [];
    actionLog.push({
      kind: kind,
      changes: kind === 'clear' ? [] : changes.map(function (c) { return [c[0], c[2]]; })
    });
    save();
    refresh();
  }

  function finishStroke() {
    if (!stroke) return;
    const s = stroke;
    stroke = null;
    if (s.changes.length) {
      commit(s.kind, s.changes);
      setStatus(s.kind === 'erase' ? 'Erased ' + s.changes.length + ' cells.' : 'Painted ' + s.changes.length + ' cells.');
    }
  }

  function floodFill(start) {
    const target = cells[start];
    if (target === color) return;
    const changes = [];
    const queue = [start];
    const queued = new Set([start]);
    while (queue.length) {
      const i = queue.shift();
      changes.push([i, target, color]);
      const x = i % SIZE;
      const y = Math.floor(i / SIZE);
      const next = [];
      if (x > 0) next.push(i - 1);
      if (x < SIZE - 1) next.push(i + 1);
      if (y > 0) next.push(i - SIZE);
      if (y < SIZE - 1) next.push(i + SIZE);
      for (const n of next) {
        if (!queued.has(n) && cells[n] === target) {
          queued.add(n);
          queue.push(n);
        }
      }
    }
    for (const c of changes) {
      cells[c[0]] = color;
      paintCell(c[0]);
    }
    commit('fill', changes);
    setStatus('Filled ' + changes.length + ' cells.');
  }

  gridEl.addEventListener('pointerdown', function (e) {
    if (replay || !e.isPrimary || e.button !== 0) return;
    const i = indexFromEvent(e);
    if (i < 0) return;
    e.preventDefault();
    if (tool === 'fill') {
      floodFill(i);
      return;
    }
    gridEl.setPointerCapture(e.pointerId);
    stroke = {
      kind: tool === 'erase' ? 'erase' : 'paint',
      value: tool === 'erase' ? null : color,
      pointerId: e.pointerId,
      changes: [],
      seen: new Set(),
      last: i
    };
    addToStroke(i);
  });

  gridEl.addEventListener('pointermove', function (e) {
    if (!stroke || e.pointerId !== stroke.pointerId) return;
    const i = indexFromEvent(e);
    if (i < 0) {
      stroke.last = -1;
      return;
    }
    if (stroke.last < 0) {
      addToStroke(i);
    } else {
      for (const c of cellsBetween(stroke.last, i)) addToStroke(c);
    }
    stroke.last = i;
  });

  gridEl.addEventListener('pointerup', finishStroke);
  gridEl.addEventListener('pointercancel', finishStroke);
  gridEl.addEventListener('lostpointercapture', finishStroke);
  window.addEventListener('blur', finishStroke);

  function undo() {
    if (replay || stroke || !undoStack.length) return;
    const action = undoStack.pop();
    for (const c of action.changes) {
      cells[c[0]] = c[1];
      paintCell(c[0]);
    }
    redoStack.push(action);
    save();
    refresh();
    setStatus('Undid one step.');
  }

  function redo() {
    if (replay || stroke || !redoStack.length) return;
    const action = redoStack.pop();
    for (const c of action.changes) {
      cells[c[0]] = c[2];
      paintCell(c[0]);
    }
    undoStack.push(action);
    save();
    refresh();
    setStatus('Redid one step.');
  }

  function clearBoard() {
    if (replay || stroke) return;
    const changes = [];
    for (let i = 0; i < TOTAL; i++) {
      if (cells[i] !== null) changes.push([i, cells[i], null]);
    }
    if (!changes.length) return;
    for (const c of changes) {
      cells[c[0]] = null;
      paintCell(c[0]);
    }
    commit('clear', changes);
    setStatus('Board cleared. Undo brings it back.');
  }

  function exportPng() {
    if (replay) return;
    const scale = 32;
    const canvas = document.createElement('canvas');
    canvas.width = SIZE * scale;
    canvas.height = SIZE * scale;
    const ctx = canvas.getContext('2d');
    cells.forEach(function (value, i) {
      if (!value) return;
      ctx.fillStyle = value;
      ctx.fillRect((i % SIZE) * scale, Math.floor(i / SIZE) * scale, scale, scale);
    });
    canvas.toBlob(function (blob) {
      if (!blob) return;
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = 'pixelreplay.png';
      document.body.appendChild(link);
      link.click();
      link.remove();
      setTimeout(function () { URL.revokeObjectURL(url); }, 1000);
      setStatus('Exported pixelreplay.png.');
    });
  }

  function startReplay() {
    if (replay || stroke || !actionLog.length) return;
    const steps = [];
    for (const entry of actionLog) {
      if (entry.kind === 'clear') {
        steps.push([-1, null]);
      } else {
        for (const c of entry.changes) steps.push(c);
      }
    }
    const base = Math.min(80, Math.max(8, REPLAY_TARGET_MS / steps.length));
    replay = { steps: steps, pos: 0, acc: 0, last: performance.now(), base: base, holdUntil: 0, raf: 0 };
    for (let i = 0; i < TOTAL; i++) paintCell(i, null);
    gridEl.classList.add('locked');
    setStatus('Replaying your session.');
    refresh();
    updateProgress();
    replay.raf = requestAnimationFrame(tick);
  }

  function tick(now) {
    const r = replay;
    if (!r) return;
    if (r.holdUntil) {
      if (now >= r.holdUntil) {
        endReplay(true);
        return;
      }
      r.raf = requestAnimationFrame(tick);
      return;
    }
    r.acc += Math.min(now - r.last, 100);
    r.last = now;
    const delay = r.base / speed;
    while (r.pos < r.steps.length && r.acc >= delay) {
      const step = r.steps[r.pos];
      if (step[0] < 0) {
        for (let i = 0; i < TOTAL; i++) paintCell(i, null);
        r.acc -= delay * 6;
      } else {
        paintCell(step[0], step[1]);
        r.acc -= delay;
      }
      r.pos++;
    }
    updateProgress();
    if (r.pos >= r.steps.length) r.holdUntil = now + REPLAY_HOLD_MS;
    r.raf = requestAnimationFrame(tick);
  }

  function endReplay(finished) {
    if (!replay) return;
    cancelAnimationFrame(replay.raf);
    replay = null;
    gridEl.classList.remove('locked');
    renderBoard();
    progressFill.style.width = finished ? '100%' : '0';
    progressLabel.textContent = finished ? 'Finished' : 'Stopped';
    setStatus(finished ? 'Replay finished. Your current board is back.' : 'Replay stopped. Your current board is back.');
    refresh();
  }

  function updateProgress() {
    if (!replay) return;
    const total = replay.steps.length;
    progressFill.style.width = (replay.pos / total * 100) + '%';
    progressLabel.textContent = 'Step ' + replay.pos + ' of ' + total;
  }

  function refresh() {
    const busy = !!replay;
    const hasPixels = cells.some(Boolean);
    document.querySelectorAll('[data-lock]').forEach(function (el) { el.disabled = busy; });
    undoBtn.disabled = busy || !undoStack.length;
    redoBtn.disabled = busy || !redoStack.length;
    clearBtn.disabled = busy || !hasPixels;
    exportBtn.disabled = busy || !hasPixels;
    replayBtn.disabled = !busy && !actionLog.length;
    replayBtn.textContent = busy ? 'Stop replay' : 'Play replay';
    document.getElementById('stat-pixels').textContent = cells.filter(Boolean).length;
    document.getElementById('stat-steps').textContent = undoStack.length;
    document.getElementById('stat-log').textContent = actionLog.length;
  }

  function selectColor(hex) {
    color = hex;
    colorInput.value = hex;
    swatchEls.forEach(function (el) {
      el.setAttribute('aria-pressed', String(el.dataset.color === hex));
    });
  }

  function selectTool(name) {
    tool = name;
    toolButtons.forEach(function (b) {
      b.setAttribute('aria-pressed', String(b.dataset.tool === name));
    });
  }

  swatchesEl.addEventListener('click', function (e) {
    const b = e.target.closest('.swatch');
    if (!b || replay) return;
    selectColor(b.dataset.color);
    if (tool === 'erase') selectTool('brush');
  });

  colorInput.addEventListener('input', function () {
    if (replay) return;
    selectColor(colorInput.value.toLowerCase());
    if (tool === 'erase') selectTool('brush');
  });

  toolButtons.forEach(function (b) {
    b.addEventListener('click', function () {
      if (!replay) selectTool(b.dataset.tool);
    });
  });

  speedButtons.forEach(function (b) {
    b.addEventListener('click', function () {
      speed = Number(b.dataset.speed);
      speedButtons.forEach(function (o) {
        o.setAttribute('aria-pressed', String(o === b));
      });
    });
  });

  undoBtn.addEventListener('click', undo);
  redoBtn.addEventListener('click', redo);
  clearBtn.addEventListener('click', clearBoard);
  exportBtn.addEventListener('click', exportPng);
  replayBtn.addEventListener('click', function () {
    if (replay) endReplay(false);
    else startReplay();
  });

  document.addEventListener('keydown', function (e) {
    if (!(e.ctrlKey || e.metaKey) || e.altKey) return;
    const key = e.key.toLowerCase();
    if (key === 'z' && !e.shiftKey) {
      e.preventDefault();
      undo();
    } else if (key === 'y') {
      e.preventDefault();
      redo();
    }
  });

  function save() {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify({
        cells: cells,
        undo: undoStack,
        redo: redoStack,
        log: actionLog
      }));
    } catch (err) {
      // Storage can be full or blocked. The editor keeps working in memory.
    }
  }

  function validColor(v) {
    return v === null || (typeof v === 'string' && /^#[0-9a-f]{6}$/i.test(v));
  }

  function validIndex(v) {
    return Number.isInteger(v) && v >= 0 && v < TOTAL;
  }

  function validEntries(list, width) {
    return Array.isArray(list) && list.every(function (a) {
      return a && typeof a.kind === 'string' && Array.isArray(a.changes) && a.changes.every(function (c) {
        return Array.isArray(c) && c.length === width && validIndex(c[0]) && c.slice(1).every(validColor);
      });
    });
  }

  function load() {
    let data;
    try {
      data = JSON.parse(localStorage.getItem(STORAGE_KEY));
    } catch (err) {
      return;
    }
    if (!data || !Array.isArray(data.cells) || data.cells.length !== TOTAL) return;
    if (!data.cells.every(validColor)) return;
    if (!validEntries(data.undo, 3) || !validEntries(data.redo, 3) || !validEntries(data.log, 2)) return;
    cells = data.cells;
    undoStack = data.undo;
    redoStack = data.redo;
    actionLog = data.log;
  }

  load();
  renderBoard();
  selectColor(color);
  refresh();
  if (actionLog.length) setStatus('Restored your last session.');
})();
