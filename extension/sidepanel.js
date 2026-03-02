import {
  distPointToSegment,
  normalizeRect,
  pointInRect,
  rectContainsRect,
  rectsIntersect
} from './sidepanel/geometry.js';

document.addEventListener('DOMContentLoaded', () => {
  const canvas = document.getElementById('snapshape-canvas');
  const trashEl = document.getElementById('snapshape-trash');
  const shapeEditorEl = document.getElementById('snapshape-shape-editor');
  const textEditorEl = document.getElementById('snapshape-text-editor');
  const autosaveIndicatorEl = document.getElementById('snapshape-autosave-indicator');
  const agentBtn = document.getElementById('agentBtn');
  const agentPanel = document.getElementById('snapshape-agent-panel');
  const agentCloseBtn = document.getElementById('snapshape-agent-close');
  const agentForm = document.getElementById('snapshape-agent-form');
  const agentInput = document.getElementById('snapshape-agent-input');
  const agentLog = document.getElementById('snapshape-agent-log');
  const zoomInBtn = document.getElementById('zoomInBtn');
  const zoomOutBtn = document.getElementById('zoomOutBtn');
  const zoomResetBtn = document.getElementById('zoomResetBtn');
  const zoomPctEl = document.getElementById('zoomPct');
  const penBtn = document.getElementById('penBtn');
  const eraserBtn = document.getElementById('eraserBtn');
  const dbBtn = document.getElementById('dbBtn');
  const userBtn = document.getElementById('userBtn');
  const mobileBtn = document.getElementById('mobileBtn');
  const browserBtn = document.getElementById('browserBtn');
  const objectStoreBtn = document.getElementById('objectStoreBtn');
  const cloudBtn = document.getElementById('cloudBtn');
  const containerBtn = document.getElementById('containerBtn');
  const textBtn = document.getElementById('textBtn');
  const clearBtn = document.getElementById('clearBtn');
  const handBtn = document.getElementById('handBtn');
  const selectBtn = document.getElementById('selectBtn');
  const shapesBtn = document.getElementById('shapesBtn');
  const saveBtn = document.getElementById('saveBtn');
  const cloneBtn = document.getElementById('cloneBtn');
  const openBtn = document.getElementById('openBtn');
  const openMenuBtn = document.getElementById('openMenuBtn');
  const importBtn = document.getElementById('importBtn');
  const exportBtn = document.getElementById('exportBtn');
  const importFileEl = document.getElementById('snapshape-import-file');
  const newFileBtn = document.getElementById('newFileBtn');
  const popoutBtn = document.getElementById('popoutBtn');
  const autocorrectBtn = document.getElementById('autocorrectBtn');
  const settingsBtn = document.getElementById('settingsBtn');
  const settingsPanel = document.getElementById('snapshape-settings');
  const geminiApiKeyInput = document.getElementById('geminiApiKeyInput');
  const saveApiKeyBtn = document.getElementById('saveApiKeyBtn');
  const contextMenuEl = document.getElementById('snapshape-context-menu');
  const openMenuEl = document.getElementById('snapshape-open-menu');
  const shapesMenuEl = document.getElementById('snapshape-shapes-menu');

  const ctx = canvas.getContext('2d', { willReadFrequently: false });
  if (!ctx) return;

  const history = [];
  let persistTimer = null;
  let selectionAnimFrameId = null;
  let autosaveHideTimer = null;
  let autosaveIntervalId = null;
  let autosaveInFlight = false;
  let revision = 0;
  let lastAutosavedRevision = 0;

  const state = {
    mode: 'hand',
    tool: 'pen',
    isDrawing: false,
    activePointerId: null,
    strokes: [],
    currentStroke: null,
    shapes: [],
    links: [],
    activeShapeId: null,
    activeLinkId: null,
    isDraggingShape: false,
    drag: null,
    isPanning: false,
    pan: null,
    isResizing: false,
    resize: null,
    isLinking: false,
    linkDraft: null,
    isRelinking: false,
    relinkDraft: null,
    isSelecting: false,
    selection: null,
    selectionDashOffset: 0,
    isMovingSelection: false,
    selectionMove: null,
    hoverShapeId: null,
    hoverHandle: null,
    hoverResize: null,
    hoverLinkId: null,
    hoverLinkEnd: null,
    editingShapeId: null,
    editingTextId: null,
    clipboard: null,
    lastExportFilename: '',
    lastProjectFilename: '',
    currentProjectId: null,
    currentProjectName: '',
    pen: { color: '#ff3b30', width: 3 },
    eraser: { width: 16 },
    view: {
      dpr: 1,
      scale: 1,
      tx: 0,
      ty: 0,
      fitMode: true
    }
  };

  const ZOOM_MIN = 0.1;
  const ZOOM_MAX = 4;
  const ZOOM_STEP = 0.1;

  function setAgentOpen(open) {
    if (!agentPanel) return;
    agentPanel.hidden = !open;
    if (agentBtn) agentBtn.setAttribute('aria-expanded', open ? 'true' : 'false');
    if (open) {
      try {
        agentInput?.focus();
      } catch {
        // ignore
      }
    }
  }

  function appendAgentMessage(role, text) {
    if (!agentLog) return;
    const div = document.createElement('div');
    const safeRole = role === 'user' ? 'You' : 'Agent';
    div.textContent = `${safeRole}: ${text}`;
    agentLog.appendChild(div);
    agentLog.scrollTop = agentLog.scrollHeight;
  }

  function updateZoomUi() {
    if (!zoomPctEl) return;
    const pct = Math.round(state.view.scale * 100);
    zoomPctEl.textContent = `${pct}%`;
  }

  function setView(scale, tx, ty, opts) {
    state.view.scale = clamp(scale, ZOOM_MIN, ZOOM_MAX);
    state.view.tx = Number.isFinite(tx) ? tx : 0;
    state.view.ty = Number.isFinite(ty) ? ty : 0;
    if (opts && typeof opts.fitMode === 'boolean') state.view.fitMode = opts.fitMode;
    updateZoomUi();
  }

  function worldToScreen(p) {
    return {
      x: p.x * state.view.scale + state.view.tx,
      y: p.y * state.view.scale + state.view.ty
    };
  }

  function screenToWorld(p) {
    return {
      x: (p.x - state.view.tx) / state.view.scale,
      y: (p.y - state.view.ty) / state.view.scale
    };
  }

  function computeContentBounds() {
    let minX = Infinity;
    let minY = Infinity;
    let maxX = -Infinity;
    let maxY = -Infinity;

    for (const s of state.shapes) {
      if (!s) continue;
      minX = Math.min(minX, s.x);
      minY = Math.min(minY, s.y);
      maxX = Math.max(maxX, s.x + s.w);
      maxY = Math.max(maxY, s.y + s.h);
    }

    for (const stroke of state.strokes) {
      for (const p of stroke?.points || []) {
        minX = Math.min(minX, p.x);
        minY = Math.min(minY, p.y);
        maxX = Math.max(maxX, p.x);
        maxY = Math.max(maxY, p.y);
      }
    }

    if (!Number.isFinite(minX) || !Number.isFinite(minY) || !Number.isFinite(maxX) || !Number.isFinite(maxY)) {
      return null;
    }
    return { x: minX, y: minY, w: Math.max(1, maxX - minX), h: Math.max(1, maxY - minY) };
  }

  function fitViewToWindow() {
    const bounds = computeContentBounds();
    if (!bounds) {
      setView(1, 0, 0, { fitMode: true });
      return;
    }

    const rect = canvas.getBoundingClientRect();
    const padding = 60;
    const availW = Math.max(1, rect.width - padding * 2);
    const availH = Math.max(1, rect.height - padding * 2);
    const scale = clamp(Math.min(availW / bounds.w, availH / bounds.h), ZOOM_MIN, ZOOM_MAX);

    const tx = (rect.width - bounds.w * scale) / 2 - bounds.x * scale;
    const ty = (rect.height - bounds.h * scale) / 2 - bounds.y * scale;
    setView(scale, tx, ty, { fitMode: true });
  }

  async function loadLastExportFilename() {
    try {
      const { snapshapeLastExportFilename } = await chrome.storage.local.get({ snapshapeLastExportFilename: '' });
      if (typeof snapshapeLastExportFilename === 'string') {
        state.lastExportFilename = snapshapeLastExportFilename;
      }
    } catch {
      // ignore
    }
  }

  async function persistLastExportFilename(filename) {
    try {
      await chrome.storage.local.set({ snapshapeLastExportFilename: filename });
    } catch {
      // ignore
    }
  }

  async function loadLastProjectFilename() {
    try {
      const { snapshapeLastProjectFilename } = await chrome.storage.local.get({ snapshapeLastProjectFilename: '' });
      if (typeof snapshapeLastProjectFilename === 'string') {
        state.lastProjectFilename = snapshapeLastProjectFilename;
      }
    } catch {
      // ignore
    }
  }

  async function persistLastProjectFilename(filename) {
    try {
      await chrome.storage.local.set({ snapshapeLastProjectFilename: filename });
    } catch {
      // ignore
    }
  }

  function deepClone(value) {
    if (typeof structuredClone === 'function') return structuredClone(value);
    return JSON.parse(JSON.stringify(value));
  }

  function clamp(v, min, max) {
    return Math.max(min, Math.min(max, v));
  }

  function distPointToRect(p, rect) {
    const cx = clamp(p.x, rect.x, rect.x + rect.w);
    const cy = clamp(p.y, rect.y, rect.y + rect.h);
    return Math.hypot(p.x - cx, p.y - cy);
  }

  function getShapeCenter(shape) {
    return { x: shape.x + shape.w / 2, y: shape.y + shape.h / 2 };
  }

  function findAttachTargetForTextShape(textShape) {
    if (!textShape || textShape.type !== 'text') return null;
    const center = getShapeCenter(textShape);
    const attachDist = 28;
    let best = null;
    let bestD = Infinity;
    for (const s of state.shapes) {
      if (!s || s.id === textShape.id) continue;
      if (s.type === 'text') continue;
      const r = { x: s.x, y: s.y, w: s.w, h: s.h };
      const d = distPointToRect(center, r);
      if (d <= attachDist && d < bestD) {
        best = s;
        bestD = d;
      }
    }
    return best;
  }

  function isTextShapeDetachedEnough(textShape) {
    if (!textShape || textShape.type !== 'text' || !textShape.attachedTo) return false;
    const target = state.shapes.find((s) => s.id === textShape.attachedTo);
    if (!target) return true;
    const center = getShapeCenter(textShape);
    const r = { x: target.x, y: target.y, w: target.w, h: target.h };
    const detachDist = 70;
    return distPointToRect(center, r) > detachDist;
  }

  function syncAttachedCommentsForTarget(targetShape) {
    return;
  }

  function wrapTextLines(context, rawText, maxWidth) {
    const text = String(rawText || '').replace(/\r\n/g, '\n');
    const paragraphs = text.split('\n');
    const out = [];
    for (const para of paragraphs) {
      const words = para.split(/\s+/).filter((w) => w.length);
      if (words.length === 0) {
        out.push('');
        continue;
      }
      let line = words[0];
      for (let i = 1; i < words.length; i += 1) {
        const next = `${line} ${words[i]}`;
        if (context.measureText(next).width <= maxWidth) {
          line = next;
        } else {
          out.push(line);
          line = words[i];
        }
      }
      out.push(line);
    }
    return out;
  }

  function parseRichSegments(lineText) {
    const text = String(lineText || '');
    const segments = [];
    const re = /\*\*(.+?)\*\*/g;
    let last = 0;
    for (;;) {
      const m = re.exec(text);
      if (!m) break;
      if (m.index > last) segments.push({ text: text.slice(last, m.index), bold: false });
      segments.push({ text: m[1], bold: true });
      last = m.index + m[0].length;
    }
    if (last < text.length) segments.push({ text: text.slice(last), bold: false });
    if (segments.length === 0) segments.push({ text: '', bold: false });
    return segments;
  }

  function segmentsToWords(segments) {
    const out = [];
    for (const seg of segments) {
      const parts = String(seg.text).split(/(\s+)/);
      for (const part of parts) {
        if (part === '') continue;
        out.push({ text: part, bold: seg.bold });
      }
    }
    return out;
  }

  function measureToken(ctx2, token) {
    ctx2.font = token.bold
      ? '700 14px system-ui, -apple-system, Segoe UI, Roboto, Helvetica, Arial, sans-serif'
      : '500 14px system-ui, -apple-system, Segoe UI, Roboto, Helvetica, Arial, sans-serif';
    return ctx2.measureText(token.text).width;
  }

  function wrapRichLine(ctx2, lineText, maxWidth) {
    const segments = parseRichSegments(lineText);
    const tokens = segmentsToWords(segments);
    const lines = [];
    let current = [];
    let currentW = 0;

    for (const token of tokens) {
      const w = measureToken(ctx2, token);
      const wouldExceed = current.length > 0 && currentW + w > maxWidth;
      if (wouldExceed) {
        lines.push(current);
        current = [];
        currentW = 0;
      }
      current.push(token);
      currentW += w;
    }

    if (current.length > 0) lines.push(current);
    if (lines.length === 0) lines.push([{ text: '', bold: false }]);
    return lines;
  }

  function toggleBoldInText(text, selStart, selEnd) {
    const start = Math.min(selStart, selEnd);
    const end = Math.max(selStart, selEnd);
    if (start === end) return { text, start, end };

    const before = text.slice(0, start);
    const selected = text.slice(start, end);
    const after = text.slice(end);

    const hasWrap = before.endsWith('**') && after.startsWith('**');
    if (hasWrap) {
      const nextText = `${before.slice(0, -2)}${selected}${after.slice(2)}`;
      return { text: nextText, start: start - 2, end: end - 2 };
    }

    const nextText = `${before}**${selected}**${after}`;
    return { text: nextText, start: start + 2, end: end + 2 };
  }

  function toggleBulletsForSelection(text, selStart, selEnd) {
    const start = Math.min(selStart, selEnd);
    const end = Math.max(selStart, selEnd);
    const safeEnd = Math.min(text.length, end);

    const lineStart = text.lastIndexOf('\n', Math.max(0, start - 1)) + 1;
    const nextNewline = text.indexOf('\n', safeEnd);
    const lineEnd = nextNewline === -1 ? text.length : nextNewline;

    const before = text.slice(0, lineStart);
    const block = text.slice(lineStart, lineEnd);
    const after = text.slice(lineEnd);

    const lines = block.split('\n');
    const allBulleted = lines.every((l) => l.trim() === '' || l.startsWith('- '));
    const nextLines = lines.map((l) => {
      if (l.trim() === '') return l;
      if (allBulleted) return l.startsWith('- ') ? l.slice(2) : l;
      return l.startsWith('- ') ? l : `- ${l}`;
    });
    const nextBlock = nextLines.join('\n');
    const nextText = `${before}${nextBlock}${after}`;
    return { text: nextText, start: lineStart, end: lineStart + nextBlock.length };
  }

  function showTextEditorForShape(shape) {
    if (!textEditorEl || !shape) return;
    const canvasRect = canvas.getBoundingClientRect();

    const padding = 6;
    const tl = worldToScreen({ x: shape.x + padding, y: shape.y + padding });
    const width = Math.max(120, shape.w * state.view.scale - padding * 2);
    const height = Math.max(72, shape.h * state.view.scale - padding * 2);

    textEditorEl.style.left = `${Math.round(canvasRect.left + tl.x)}px`;
    textEditorEl.style.top = `${Math.round(canvasRect.top + tl.y)}px`;
    textEditorEl.style.width = `${Math.round(width)}px`;
    textEditorEl.style.height = `${Math.round(height)}px`;
    textEditorEl.hidden = false;
    textEditorEl.value = shape.text || '';
    state.editingTextId = shape.id;

    try {
      textEditorEl.focus();
      textEditorEl.setSelectionRange(textEditorEl.value.length, textEditorEl.value.length);
    } catch {
      // ignore
    }
  }

  function hideTextEditor(commit) {
    if (!textEditorEl) return;
    const shouldCommit = Boolean(commit);
    const editingId = state.editingTextId;

    let didChange = false;
    if (shouldCommit && editingId) {
      const shape = state.shapes.find((s) => s.id === editingId);
      if (shape && shape.type === 'text') {
        const next = String(textEditorEl.value || '');
        if (String(shape.text || '') !== next) {
          shape.text = next;
          didChange = true;
        }
      }
    }

    state.editingTextId = null;
    textEditorEl.hidden = true;
    renderAll();
    if (didChange) pushHistory();
  }

  function takeSnapshot() {
    return deepClone({
      strokes: state.strokes,
      shapes: state.shapes,
      links: state.links
    });
  }

  function pushHistory() {
    revision += 1;
    history.push(takeSnapshot());

    if (persistTimer) {
      clearTimeout(persistTimer);
    }
    persistTimer = setTimeout(() => {
      persistLastProject().catch(() => {
        // ignore
      });
    }, 300);
  }

  function showAutosaveIndicator(text) {
    if (!autosaveIndicatorEl) return;
    if (autosaveHideTimer) clearTimeout(autosaveHideTimer);
    autosaveIndicatorEl.textContent = text || 'Autosaved';
    autosaveIndicatorEl.hidden = false;
    autosaveHideTimer = setTimeout(() => {
      autosaveHideTimer = null;
      autosaveIndicatorEl.hidden = true;
    }, 2600);
  }

  async function runAutosaveIfNeeded() {
    if (autosaveInFlight) return;
    if (revision === lastAutosavedRevision) {
      showAutosaveIndicator('Autosaving (no changes)');
      return;
    }
    if (persistTimer) {
      clearTimeout(persistTimer);
      persistTimer = null;
    }
    autosaveInFlight = true;
    try {
      showAutosaveIndicator('Autosaving…');
      await persistLastProject();
      lastAutosavedRevision = revision;
      showAutosaveIndicator('Autosaved');
    } catch {
      // ignore
    } finally {
      autosaveInFlight = false;
    }
  }

  function resetHistoryToCurrent() {
    history.length = 0;
    pushHistory();
  }

  function createCloudShapeAt(x, y) {
    const w = 210;
    const h = 130;
    const shape = {
      id: crypto.randomUUID(),
      type: 'cloud',
      x: x - w / 2,
      y: y - h / 2,
      w,
      h,
      fill: 'rgba(232, 245, 255, 0.92)',
      stroke: 'rgba(17,17,17,0.18)',
      strokeWidth: 2,
      shadowColor: 'rgba(0,0,0,0.22)',
      shadowBlur: 14,
      shadowOffsetX: 0,
      shadowOffsetY: 6,
      label: ''
    };

    hideShapeEditor(true);
    hideTextEditor(true);
    state.shapes.push(shape);
    state.activeShapeId = shape.id;
    renderAll();
    showShapeEditorForShape(shape);
    pushHistory();
  }

  function createContainerShapeAt(x, y) {
    const w = 420;
    const h = 260;
    const shape = {
      id: crypto.randomUUID(),
      type: 'container',
      x: x - w / 2,
      y: y - h / 2,
      w,
      h,
      r: 18,
      fill: 'rgba(255, 255, 255, 0.20)',
      stroke: 'rgba(17, 17, 17, 0.35)',
      strokeWidth: 2,
      shadowColor: 'rgba(0,0,0,0.12)',
      shadowBlur: 10,
      shadowOffsetX: 0,
      shadowOffsetY: 4,
      label: 'Container'
    };

    hideShapeEditor(true);
    hideTextEditor(true);
    state.shapes.unshift(shape);
    state.activeShapeId = shape.id;
    renderAll();
    showShapeEditorForShape(shape);
    pushHistory();
  }

  function restoreSnapshot(snapshot) {
    if (!snapshot) return;
    state.strokes = deepClone(snapshot.strokes || []);
    state.shapes = deepClone(snapshot.shapes || []);
    state.links = deepClone(snapshot.links || []);

    state.currentStroke = null;
    state.activePointerId = null;
    state.activeShapeId = null;
    state.activeLinkId = null;
    state.isDrawing = false;
    state.isDraggingShape = false;
    state.drag = null;
    state.isResizing = false;
    state.resize = null;
    state.isLinking = false;
    state.linkDraft = null;
    state.isRelinking = false;
    state.relinkDraft = null;
    state.isSelecting = false;
    state.selection = null;
    state.selectionDashOffset = 0;
    state.isMovingSelection = false;
    state.selectionMove = null;
    state.hoverShapeId = null;
    state.hoverHandle = null;
    state.hoverResize = null;
    state.hoverLinkId = null;
    state.hoverLinkEnd = null;
    setTrashActive(false);
    updateModeUi();
    hideShapeEditor(false);
    hideTextEditor(false);
    renderAll();
    updateShapeEditorPosition();
    updateSelectionAnimation();
  }

  function undoLastAction() {
    if (history.length <= 1) return;
    history.pop();
    restoreSnapshot(history[history.length - 1]);
  }

  function getProjectObject() {
    return {
      version: 1,
      strokes: deepClone(state.strokes),
      shapes: deepClone(state.shapes),
      links: deepClone(state.links)
    };
  }

  function normalizeProjectObject(project) {
    const p = project && typeof project === 'object' ? project : {};
    const strokes = Array.isArray(p.strokes) ? p.strokes : [];
    const shapes = Array.isArray(p.shapes) ? p.shapes : [];
    const links = Array.isArray(p.links) ? p.links : [];
    return { version: 1, strokes, shapes, links };
  }

  function loadProjectObject(project) {
    const normalized = normalizeProjectObject(project);
    state.strokes = deepClone(normalized.strokes);
    state.shapes = deepClone(normalized.shapes);
    state.shapes = state.shapes
      .filter((s) => s && s.type === 'container')
      .concat(state.shapes.filter((s) => !s || s.type !== 'container'));
    state.links = deepClone(normalized.links);

    state.currentStroke = null;
    state.activePointerId = null;
    state.activeShapeId = null;
    state.activeLinkId = null;
    state.isDrawing = false;
    state.isDraggingShape = false;
    state.drag = null;
    state.isResizing = false;
    state.resize = null;
    state.isLinking = false;
    state.linkDraft = null;
    state.isRelinking = false;
    state.relinkDraft = null;
    state.isSelecting = false;
    state.selection = null;
    state.selectionDashOffset = 0;
    state.isMovingSelection = false;
    state.selectionMove = null;
    state.hoverShapeId = null;
    state.hoverHandle = null;
    state.hoverResize = null;
    setTrashActive(false);
    updateModeUi();
    hideShapeEditor(false);
    hideTextEditor(false);
    renderAll();
    updateShapeEditorPosition();
    resetHistoryToCurrent();
    updateSelectionAnimation();
  }

  function updateSelectionAnimation() {
    const shouldAnimate = Boolean(state.selection);
    if (!shouldAnimate && selectionAnimFrameId) {
      cancelAnimationFrame(selectionAnimFrameId);
      selectionAnimFrameId = null;
      return;
    }
    if (shouldAnimate && !selectionAnimFrameId) {
      const tick = () => {
        if (!state.selection) {
          selectionAnimFrameId = null;
          return;
        }
        state.selectionDashOffset = (state.selectionDashOffset + 1) % 1000;
        renderAll();
        selectionAnimFrameId = requestAnimationFrame(tick);
      };
      selectionAnimFrameId = requestAnimationFrame(tick);
    }
  }

  async function persistLastProject() {
    try {
      const project = getProjectObject();
      await chrome.storage.local.set({ lastProject: project });
      if (state.currentProjectId) {
        await saveProjectToChromeStorage(state.currentProjectId, state.currentProjectName || 'snapshape-project', project);
      }
    } catch {
      // ignore
    }
  }

  async function restoreLastProjectIfAny() {
    try {
      const { lastProject } = await chrome.storage.local.get({ lastProject: null });
      if (lastProject) loadProjectObject(lastProject);
    } catch {
      // ignore
    }
  }

  function roundRectPath(c, x, y, w, h, r) {
    const radius = Math.max(0, Math.min(r, Math.min(w, h) / 2));
    c.beginPath();
    c.moveTo(x + radius, y);
    c.arcTo(x + w, y, x + w, y + h, radius);
    c.arcTo(x + w, y + h, x, y + h, radius);
    c.arcTo(x, y + h, x, y, radius);
    c.arcTo(x, y, x + w, y, radius);
    c.closePath();
  }

  function drawStroke(stroke) {
    if (!stroke?.points?.length) return;

    ctx.save();
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.lineWidth = stroke.width;

    if (stroke.tool === 'pen') {
      ctx.globalCompositeOperation = 'source-over';
      ctx.strokeStyle = stroke.color;
    } else {
      ctx.globalCompositeOperation = 'destination-out';
      ctx.strokeStyle = 'rgba(0,0,0,1)';
    }

    ctx.beginPath();
    ctx.moveTo(stroke.points[0].x, stroke.points[0].y);
    for (let i = 1; i < stroke.points.length; i += 1) {
      const p = stroke.points[i];
      ctx.lineTo(p.x, p.y);
    }
    ctx.stroke();
    ctx.closePath();
    ctx.restore();
  }

  function getShapeAnchor(shape, side) {
    if (!shape) return { x: 0, y: 0 };
    if (side === 'top') return { x: shape.x + shape.w / 2, y: shape.y };
    if (side === 'bottom') return { x: shape.x + shape.w / 2, y: shape.y + shape.h };
    if (side === 'left') return { x: shape.x, y: shape.y + shape.h / 2 };
    return { x: shape.x + shape.w, y: shape.y + shape.h / 2 };
  }

  function drawArrow(from, to, opts) {
    const color = opts?.color || 'rgba(17, 17, 17, 0.55)';
    const width = opts?.width || 2;
    const headLen = opts?.headLen || 10;

    const dx = to.x - from.x;
    const dy = to.y - from.y;
    const angle = Math.atan2(dy, dx);

    ctx.save();
    ctx.globalCompositeOperation = 'source-over';
    ctx.strokeStyle = color;
    ctx.fillStyle = color;
    ctx.lineWidth = width;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';

    ctx.beginPath();
    ctx.moveTo(from.x, from.y);
    ctx.lineTo(to.x, to.y);
    ctx.stroke();

    ctx.beginPath();
    ctx.moveTo(to.x, to.y);
    ctx.lineTo(to.x - headLen * Math.cos(angle - Math.PI / 6), to.y - headLen * Math.sin(angle - Math.PI / 6));
    ctx.lineTo(to.x - headLen * Math.cos(angle + Math.PI / 6), to.y - headLen * Math.sin(angle + Math.PI / 6));
    ctx.closePath();
    ctx.fill();

    ctx.restore();
  }

  function drawLink(link) {
    const fromShape = state.shapes.find((s) => s.id === link?.from?.shapeId);
    const toShape = state.shapes.find((s) => s.id === link?.to?.shapeId);
    if (!fromShape || !toShape) return;

    const from = getShapeAnchor(fromShape, link.from.side);
    const to = getShapeAnchor(toShape, link.to.side);
    const isActive = state.activeLinkId === link.id;
    const isHover = state.hoverLinkId === link.id;
    drawArrow(from, to, {
      color: isActive ? 'rgba(255, 59, 48, 0.88)' : 'rgba(17, 17, 17, 0.55)',
      width: isActive ? 5 : 3.5,
      headLen: isActive ? 16 : 14
    });

    if (isActive || isHover) {
      const hoverEnd = isHover ? state.hoverLinkEnd : null;
      drawPort(from, hoverEnd === 'from');
      drawPort(to, hoverEnd === 'to');
    }
  }

  function getLinkEndpoints(link) {
    const fromShape = state.shapes.find((s) => s.id === link?.from?.shapeId);
    const toShape = state.shapes.find((s) => s.id === link?.to?.shapeId);
    if (!fromShape || !toShape) return null;
    return {
      from: getShapeAnchor(fromShape, link.from.side),
      to: getShapeAnchor(toShape, link.to.side)
    };
  }

  function hitTestLink(point) {
    const tol = 8;
    for (let i = state.links.length - 1; i >= 0; i -= 1) {
      const link = state.links[i];
      const ends = getLinkEndpoints(link);
      if (!ends) continue;
      const d = distPointToSegment(point, ends.from, ends.to);
      if (d <= tol) return link;
    }
    return null;
  }

  function hitTestLinkEndpoint(point, link) {
    const tol = 10;
    const ends = getLinkEndpoints(link);
    if (!ends) return null;
    const dFrom = Math.hypot(point.x - ends.from.x, point.y - ends.from.y);
    const dTo = Math.hypot(point.x - ends.to.x, point.y - ends.to.y);
    const min = Math.min(dFrom, dTo);
    if (min > tol) return null;
    return min === dFrom ? { end: 'from', point: ends.from } : { end: 'to', point: ends.to };
  }

  function hitTestAnyLinkEndpoint(point) {
    for (let i = state.links.length - 1; i >= 0; i -= 1) {
      const link = state.links[i];
      const hit = hitTestLinkEndpoint(point, link);
      if (hit) return { link, end: hit.end, point: hit.point };
    }
    return null;
  }

  function drawPort(point, isActive) {
    ctx.save();
    ctx.globalCompositeOperation = 'source-over';
    ctx.beginPath();
    ctx.arc(point.x, point.y, isActive ? 5 : 4, 0, Math.PI * 2);
    ctx.fillStyle = isActive ? 'rgba(255, 59, 48, 0.95)' : 'rgba(17, 17, 17, 0.55)';
    ctx.fill();
    ctx.lineWidth = 2;
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.92)';
    ctx.stroke();
    ctx.restore();
  }

  function drawPortsForShape(shape, activeSide) {
    const ports = {
      top: getShapeAnchor(shape, 'top'),
      right: getShapeAnchor(shape, 'right'),
      bottom: getShapeAnchor(shape, 'bottom'),
      left: getShapeAnchor(shape, 'left')
    };
    drawPort(ports.top, activeSide === 'top');
    drawPort(ports.right, activeSide === 'right');
    drawPort(ports.bottom, activeSide === 'bottom');
    drawPort(ports.left, activeSide === 'left');
  }

  function drawShape(shape) {
    if (!shape) return;

    if (shape.type === 'text') {
      ctx.save();
      ctx.globalCompositeOperation = 'source-over';
      ctx.fillStyle = shape.fill;
      ctx.strokeStyle = shape.stroke;
      ctx.lineWidth = shape.strokeWidth;
      ctx.shadowColor = shape.shadowColor;
      ctx.shadowBlur = shape.shadowBlur;
      ctx.shadowOffsetX = shape.shadowOffsetX;
      ctx.shadowOffsetY = shape.shadowOffsetY;

      roundRectPath(ctx, shape.x, shape.y, shape.w, shape.h, shape.r);
      ctx.fill();
      ctx.shadowColor = 'rgba(0,0,0,0)';
      ctx.shadowBlur = 0;
      ctx.shadowOffsetX = 0;
      ctx.shadowOffsetY = 0;
      ctx.stroke();

      const padding = 14;
      const textMaxWidth = Math.max(10, shape.w - padding * 2);
      const text = String(shape.text || '').replace(/\r\n/g, '\n');

      ctx.fillStyle = 'rgba(17, 17, 17, 0.9)';
      ctx.textAlign = 'left';
      ctx.textBaseline = 'top';

      const lineHeight = 18;
      const maxLines = Math.max(1, Math.floor((shape.h - padding * 2) / lineHeight));

      const rawLines = text.split('\n');
      const visualLines = [];
      for (const rawLine of rawLines) {
        const isBullet = rawLine.startsWith('- ');
        const bulletText = isBullet ? rawLine.slice(2) : rawLine;
        const bulletIndent = isBullet ? 18 : 0;
        const wrapped = wrapRichLine(ctx, bulletText, Math.max(10, textMaxWidth - bulletIndent));
        for (let i = 0; i < wrapped.length; i += 1) {
          visualLines.push({ tokens: wrapped[i], isBullet, bulletFirst: isBullet && i === 0, bulletIndent });
        }
      }

      const renderLines = visualLines.slice(0, maxLines);
      let y = shape.y + padding;
      for (const v of renderLines) {
        let x = shape.x + padding;
        if (v.bulletFirst) {
          ctx.font = '500 14px system-ui, -apple-system, Segoe UI, Roboto, Helvetica, Arial, sans-serif';
          ctx.fillText('•', x, y, 16);
        }
        x += v.bulletIndent;
        for (const token of v.tokens) {
          ctx.font = token.bold
            ? '700 14px system-ui, -apple-system, Segoe UI, Roboto, Helvetica, Arial, sans-serif'
            : '500 14px system-ui, -apple-system, Segoe UI, Roboto, Helvetica, Arial, sans-serif';
          ctx.fillText(token.text, x, y);
          x += ctx.measureText(token.text).width;
        }
        y += lineHeight;
      }

      ctx.restore();
      return;
    }

    if (shape.type === 'cloud') {
      ctx.save();
      ctx.globalCompositeOperation = 'source-over';
      ctx.fillStyle = shape.fill;
      ctx.strokeStyle = shape.stroke;
      ctx.lineWidth = shape.strokeWidth;
      ctx.shadowColor = shape.shadowColor;
      ctx.shadowBlur = shape.shadowBlur;
      ctx.shadowOffsetX = shape.shadowOffsetX;
      ctx.shadowOffsetY = shape.shadowOffsetY;

      const x = shape.x;
      const y = shape.y;
      const w = Math.max(10, shape.w);
      const h = Math.max(10, shape.h);

      const left = x + w * 0.12;
      const right = x + w * 0.88;
      const top = y + h * 0.26;
      const bottom = y + h * 0.78;

      const s = Math.min(w, h);
      const rSmall = s * 0.22;
      const rMid = s * 0.28;
      const rLarge = s * 0.34;

      const cLeft = { x: x + w * 0.30, y: y + h * 0.60 };
      const cMid = { x: x + w * 0.50, y: y + h * 0.45 };
      const cRight = { x: x + w * 0.70, y: y + h * 0.58 };

      const joinLeftTop = { x: cLeft.x - rSmall * 0.95, y: cLeft.y - rSmall * 0.30 };
      const joinMidTop = { x: cMid.x - rLarge * 0.85, y: cMid.y + rLarge * 0.10 };
      const joinRightTop = { x: cRight.x - rMid * 0.10, y: cRight.y - rMid * 0.95 };

      ctx.beginPath();
      ctx.moveTo(left, bottom);
      ctx.quadraticCurveTo(left - rSmall * 0.55, y + h * 0.64, joinLeftTop.x, joinLeftTop.y);
      ctx.arc(cLeft.x, cLeft.y, rSmall, Math.PI * 1.15, Math.PI * 1.95);
      ctx.arc(cMid.x, cMid.y, rLarge, Math.PI * 1.10, Math.PI * 1.98);
      ctx.arc(cRight.x, cRight.y, rMid, Math.PI * 1.18, Math.PI * 1.95);
      ctx.quadraticCurveTo(right + rMid * 0.55, y + h * 0.66, right, bottom);
      ctx.quadraticCurveTo(x + w * 0.50, y + h * 0.92, left, bottom);
      ctx.closePath();

      ctx.fill();
      ctx.shadowColor = 'rgba(0,0,0,0)';
      ctx.shadowBlur = 0;
      ctx.shadowOffsetX = 0;
      ctx.shadowOffsetY = 0;
      ctx.stroke();

      if (shape.label) {
        ctx.fillStyle = 'rgba(17, 17, 17, 0.88)';
        ctx.font = '600 14px system-ui, -apple-system, Segoe UI, Roboto, Helvetica, Arial, sans-serif';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        const text = String(shape.label);
        ctx.fillText(text, x + w / 2, y + h / 2, w - 18);
      }

      ctx.restore();
      return;
    }

    if (shape.type === 'user' || shape.type === 'mobile' || shape.type === 'browser' || shape.type === 'objectStore') {
      ctx.save();
      ctx.globalCompositeOperation = 'source-over';
      ctx.fillStyle = shape.fill;
      ctx.strokeStyle = shape.stroke;
      ctx.lineWidth = shape.strokeWidth;
      ctx.shadowColor = shape.shadowColor;
      ctx.shadowBlur = shape.shadowBlur;
      ctx.shadowOffsetX = shape.shadowOffsetX;
      ctx.shadowOffsetY = shape.shadowOffsetY;

      roundRectPath(ctx, shape.x, shape.y, shape.w, shape.h, shape.r);
      ctx.fill();
      ctx.shadowColor = 'rgba(0,0,0,0)';
      ctx.shadowBlur = 0;
      ctx.shadowOffsetX = 0;
      ctx.shadowOffsetY = 0;
      ctx.stroke();

      const iconColor = 'rgba(17, 17, 17, 0.62)';
      const cx = shape.x + shape.w / 2;
      const iconY = shape.y + Math.min(30, Math.max(22, shape.h * 0.27));
      ctx.strokeStyle = iconColor;
      ctx.lineWidth = 2;
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';

      if (shape.type === 'user') {
        ctx.beginPath();
        ctx.arc(cx, iconY - 6, 8, 0, Math.PI * 2);
        ctx.stroke();
        ctx.beginPath();
        ctx.arc(cx, iconY + 14, 14, Math.PI, 0);
        ctx.stroke();
      } else if (shape.type === 'mobile') {
        const w = 22;
        const h = 32;
        const x = cx - w / 2;
        const y = iconY - h / 2 + 2;
        roundRectPath(ctx, x, y, w, h, 4);
        ctx.stroke();
        ctx.beginPath();
        ctx.moveTo(cx - 3, y + h - 6);
        ctx.lineTo(cx + 3, y + h - 6);
        ctx.stroke();
      } else if (shape.type === 'browser') {
        const w = 34;
        const h = 24;
        const x = cx - w / 2;
        const y = iconY - h / 2 + 2;
        roundRectPath(ctx, x, y, w, h, 5);
        ctx.stroke();
        ctx.beginPath();
        ctx.moveTo(x, y + 6);
        ctx.lineTo(x + w, y + 6);
        ctx.stroke();
        ctx.beginPath();
        ctx.arc(x + 7, y + 3, 0.8, 0, Math.PI * 2);
        ctx.arc(x + 12, y + 3, 0.8, 0, Math.PI * 2);
        ctx.arc(x + 17, y + 3, 0.8, 0, Math.PI * 2);
        ctx.fillStyle = iconColor;
        ctx.fill();
      } else {
        const w = 38;
        const h = 26;
        const x = cx - w / 2;
        const y = iconY - h / 2 + 4;
        ctx.beginPath();
        ctx.moveTo(x + 8, y);
        ctx.lineTo(x + w - 8, y);
        ctx.quadraticCurveTo(x + w, y, x + w, y + 8);
        ctx.lineTo(x + w - 4, y + h);
        ctx.lineTo(x + 4, y + h);
        ctx.lineTo(x, y + 8);
        ctx.quadraticCurveTo(x, y, x + 8, y);
        ctx.stroke();
        ctx.beginPath();
        ctx.moveTo(x + 10, y + 12);
        ctx.lineTo(x + w - 10, y + 12);
        ctx.stroke();
      }

      if (shape.label) {
        ctx.fillStyle = 'rgba(17, 17, 17, 0.88)';
        ctx.font = '600 14px system-ui, -apple-system, Segoe UI, Roboto, Helvetica, Arial, sans-serif';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        const text = String(shape.label);
        ctx.fillText(text, cx, shape.y + shape.h * 0.68, shape.w - 18);
      }

      ctx.restore();
      return;
    }

    if (shape.type === 'db') {
      ctx.save();
      ctx.globalCompositeOperation = 'source-over';
      ctx.fillStyle = shape.fill;
      ctx.strokeStyle = shape.stroke;
      ctx.lineWidth = shape.strokeWidth;
      ctx.shadowColor = shape.shadowColor;
      ctx.shadowBlur = shape.shadowBlur;
      ctx.shadowOffsetX = shape.shadowOffsetX;
      ctx.shadowOffsetY = shape.shadowOffsetY;

      const rx = shape.w / 2;
      const ry = Math.max(8, Math.min(18, shape.h / 6));
      const cx = shape.x + rx;
      const topY = shape.y + ry;
      const bottomY = shape.y + shape.h - ry;

      ctx.beginPath();
      ctx.rect(shape.x, topY, shape.w, bottomY - topY);
      ctx.fill();

      ctx.beginPath();
      ctx.ellipse(cx, topY, rx, ry, 0, 0, Math.PI * 2);
      ctx.fill();

      ctx.beginPath();
      ctx.ellipse(cx, bottomY, rx, ry, 0, 0, Math.PI * 2);
      ctx.fill();

      ctx.beginPath();
      ctx.moveTo(shape.x, topY);
      ctx.lineTo(shape.x, bottomY);
      ctx.moveTo(shape.x + shape.w, topY);
      ctx.lineTo(shape.x + shape.w, bottomY);
      ctx.stroke();

      ctx.beginPath();
      ctx.ellipse(cx, topY, rx, ry, 0, 0, Math.PI * 2);
      ctx.stroke();

      ctx.beginPath();
      ctx.ellipse(cx, bottomY, rx, ry, 0, 0, Math.PI);
      ctx.stroke();

      if (shape.label) {
        ctx.shadowColor = 'rgba(0,0,0,0)';
        ctx.shadowBlur = 0;
        ctx.shadowOffsetX = 0;
        ctx.shadowOffsetY = 0;
        ctx.fillStyle = 'rgba(17, 17, 17, 0.88)';
        ctx.font = '600 14px system-ui, -apple-system, Segoe UI, Roboto, Helvetica, Arial, sans-serif';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        const text = String(shape.label);
        ctx.fillText(text, shape.x + shape.w / 2, shape.y + shape.h / 2, shape.w - 18);
      }

      ctx.restore();
      return;
    }

    if (shape.type === 'container') {
      ctx.save();
      ctx.globalCompositeOperation = 'source-over';

      roundRectPath(ctx, shape.x, shape.y, shape.w, shape.h, shape.r);

      ctx.fillStyle = shape.fill;
      ctx.fill();

      ctx.shadowColor = 'rgba(0,0,0,0)';
      ctx.shadowBlur = 0;
      ctx.shadowOffsetX = 0;
      ctx.shadowOffsetY = 0;

      ctx.strokeStyle = shape.stroke;
      ctx.lineWidth = shape.strokeWidth;
      ctx.setLineDash([8, 6]);
      ctx.stroke();
      ctx.setLineDash([]);

      if (shape.label) {
        const labelText = String(shape.label);
        ctx.font = '700 13px system-ui, -apple-system, Segoe UI, Roboto, Helvetica, Arial, sans-serif';
        const padX = 10;
        const padY = 6;
        const metrics = ctx.measureText(labelText);
        const textW = Math.ceil(metrics.width);
        const pillW = Math.min(shape.w - 16, textW + padX * 2);
        const pillH = 26;

        const px = shape.x + shape.w - pillW - 10;
        const py = shape.y + 10;
        const r = 999;

        ctx.fillStyle = 'rgba(255, 255, 255, 0.95)';
        ctx.strokeStyle = 'rgba(17, 17, 17, 0.18)';
        ctx.lineWidth = 1.5;
        roundRectPath(ctx, px, py, pillW, pillH, r);
        ctx.fill();
        ctx.stroke();

        ctx.fillStyle = 'rgba(17, 17, 17, 0.9)';
        ctx.textAlign = 'right';
        ctx.textBaseline = 'middle';
        ctx.fillText(labelText, px + pillW - padX, py + pillH / 2);
      }

      ctx.restore();
      return;
    }

    if (shape.type !== 'roundRect') return;

    ctx.save();
    ctx.globalCompositeOperation = 'source-over';
    ctx.fillStyle = shape.fill;
    ctx.strokeStyle = shape.stroke;
    ctx.lineWidth = shape.strokeWidth;
    ctx.shadowColor = shape.shadowColor;
    ctx.shadowBlur = shape.shadowBlur;
    ctx.shadowOffsetX = shape.shadowOffsetX;
    ctx.shadowOffsetY = shape.shadowOffsetY;

    roundRectPath(ctx, shape.x, shape.y, shape.w, shape.h, shape.r);
    ctx.fill();
    ctx.shadowColor = 'rgba(0,0,0,0)';
    ctx.shadowBlur = 0;
    ctx.shadowOffsetX = 0;
    ctx.shadowOffsetY = 0;
    ctx.stroke();

    if (shape.label) {
      ctx.fillStyle = 'rgba(17, 17, 17, 0.88)';
      ctx.font = '600 14px system-ui, -apple-system, Segoe UI, Roboto, Helvetica, Arial, sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      const text = String(shape.label);
      ctx.fillText(text, shape.x + shape.w / 2, shape.y + shape.h / 2, shape.w - 18);
    }

    ctx.restore();
  }

  function renderAll() {
    const rect = canvas.getBoundingClientRect();
    ctx.globalCompositeOperation = 'source-over';
    ctx.setTransform(state.view.dpr, 0, 0, state.view.dpr, 0, 0);
    ctx.clearRect(0, 0, rect.width, rect.height);

    ctx.setTransform(
      state.view.dpr * state.view.scale,
      0,
      0,
      state.view.dpr * state.view.scale,
      state.view.dpr * state.view.tx,
      state.view.dpr * state.view.ty
    );

    for (const stroke of state.strokes) drawStroke(stroke);
    for (const link of state.links) drawLink(link);

    if (state.isRelinking && state.relinkDraft) {
      const draft = state.relinkDraft;
      const link0 = draft.start;
      const ends0 = getLinkEndpoints(link0);
      if (ends0) {
        const fixed = draft.end === 'from' ? ends0.to : ends0.from;
        const moving = draft.toPoint;
        drawArrow(fixed, moving, { color: 'rgba(255, 59, 48, 0.55)', width: 4, headLen: 14 });
      }
    }

    if (state.isLinking && state.linkDraft) {
      const fromShape = state.shapes.find((s) => s.id === state.linkDraft.from.shapeId);
      if (fromShape) {
        const from = getShapeAnchor(fromShape, state.linkDraft.from.side);
        const to = state.linkDraft.toPoint;
        drawArrow(from, to, { color: 'rgba(17, 17, 17, 0.35)', width: 3.5, headLen: 14 });
      }
    }
    const containers = state.shapes.filter((s) => s && s.type === 'container');
    const nonContainers = state.shapes.filter((s) => !s || s.type !== 'container');
    for (const shape of containers) drawShape(shape);
    for (const shape of nonContainers) drawShape(shape);

    if (state.isLinking) {
      for (const shape of state.shapes) {
        const activeSide = state.hoverHandle?.shape?.id === shape.id ? state.hoverHandle.side : null;
        drawPortsForShape(shape, activeSide);
      }
    } else if (state.hoverShapeId) {
      const shape = state.shapes.find((s) => s.id === state.hoverShapeId);
      if (shape) {
        const activeSide = state.hoverHandle?.shape?.id === shape.id ? state.hoverHandle.side : null;
        drawPortsForShape(shape, activeSide);
      }
    }

    if (state.isResizing && state.resize) {
      const shape = state.shapes.find((s) => s.id === state.resize.shapeId);
      if (shape) drawResizeHandlesForShape(shape, state.resize.corner);
    } else if (state.hoverShapeId) {
      const shape = state.shapes.find((s) => s.id === state.hoverShapeId);
      if (shape) {
        const activeCorner = state.hoverResize?.shape?.id === shape.id ? state.hoverResize.corner : null;
        drawResizeHandlesForShape(shape, activeCorner);
      }
    }

    if (state.selection) {
      const sel = normalizeRect(state.selection.start, state.selection.end);
      ctx.save();
      ctx.globalCompositeOperation = 'source-over';
      ctx.lineWidth = 2;
      ctx.setLineDash([6, 6]);
      ctx.lineDashOffset = -state.selectionDashOffset;
      ctx.strokeStyle = 'rgba(17, 17, 17, 0.55)';
      ctx.strokeRect(sel.x, sel.y, sel.w, sel.h);
      ctx.setLineDash([]);
      ctx.restore();
    }
  }

  function hitTestShape(point) {
    const nonContainers = state.shapes.filter((s) => !s || s.type !== 'container');
    const containers = state.shapes.filter((s) => s && s.type === 'container');

    for (let i = nonContainers.length - 1; i >= 0; i -= 1) {
      const shape = nonContainers[i];
      if (!shape) continue;
      if (point.x >= shape.x && point.x <= shape.x + shape.w && point.y >= shape.y && point.y <= shape.y + shape.h) {
        return shape;
      }
    }

    for (let i = containers.length - 1; i >= 0; i -= 1) {
      const shape = containers[i];
      if (!shape) continue;
      if (point.x >= shape.x && point.x <= shape.x + shape.w && point.y >= shape.y && point.y <= shape.y + shape.h) {
        return shape;
      }
    }

    return null;
  }

  function hitTestResizeHandle(point) {
    const tol = 10;
    const nonContainers = state.shapes.filter((s) => !s || s.type !== 'container');
    const containers = state.shapes.filter((s) => s && s.type === 'container');

    const all = nonContainers.concat(containers);
    for (let i = all.length - 1; i >= 0; i -= 1) {
      const shape = all[i];
      if (!shape) continue;

      const tl = { x: shape.x, y: shape.y };
      const tr = { x: shape.x + shape.w, y: shape.y };
      const br = { x: shape.x + shape.w, y: shape.y + shape.h };
      const bl = { x: shape.x, y: shape.y + shape.h };

      const dTl = Math.hypot(point.x - tl.x, point.y - tl.y);
      const dTr = Math.hypot(point.x - tr.x, point.y - tr.y);
      const dBr = Math.hypot(point.x - br.x, point.y - br.y);
      const dBl = Math.hypot(point.x - bl.x, point.y - bl.y);

      const min = Math.min(dTl, dTr, dBr, dBl);
      if (min > tol) continue;
      if (min === dTl) return { shape, corner: 'tl' };
      if (min === dTr) return { shape, corner: 'tr' };
      if (min === dBr) return { shape, corner: 'br' };
      return { shape, corner: 'bl' };
    }
    return null;
  }

  function drawResizeHandle(point, isActive) {
    const s = isActive ? 10 : 8;
    ctx.save();
    ctx.globalCompositeOperation = 'source-over';
    ctx.fillStyle = isActive ? 'rgba(255, 59, 48, 0.95)' : 'rgba(17, 17, 17, 0.55)';
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.92)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.rect(point.x - s / 2, point.y - s / 2, s, s);
    ctx.fill();
    ctx.stroke();
    ctx.restore();
  }

  function drawResizeHandlesForShape(shape, activeCorner) {
    const corners = {
      tl: { x: shape.x, y: shape.y },
      tr: { x: shape.x + shape.w, y: shape.y },
      br: { x: shape.x + shape.w, y: shape.y + shape.h },
      bl: { x: shape.x, y: shape.y + shape.h }
    };
    drawResizeHandle(corners.tl, activeCorner === 'tl');
    drawResizeHandle(corners.tr, activeCorner === 'tr');
    drawResizeHandle(corners.br, activeCorner === 'br');
    drawResizeHandle(corners.bl, activeCorner === 'bl');
  }

  function hitTestHandle(point) {
    const tol = 10;
    const nonContainers = state.shapes.filter((s) => !s || s.type !== 'container');
    const containers = state.shapes.filter((s) => s && s.type === 'container');

    const all = nonContainers.concat(containers);
    for (let i = all.length - 1; i >= 0; i -= 1) {
      const shape = all[i];
      if (!shape) continue;

      const top = { x: shape.x + shape.w / 2, y: shape.y };
      const bottom = { x: shape.x + shape.w / 2, y: shape.y + shape.h };
      const left = { x: shape.x, y: shape.y + shape.h / 2 };
      const right = { x: shape.x + shape.w, y: shape.y + shape.h / 2 };

      const dTop = Math.hypot(point.x - top.x, point.y - top.y);
      const dBottom = Math.hypot(point.x - bottom.x, point.y - bottom.y);
      const dLeft = Math.hypot(point.x - left.x, point.y - left.y);
      const dRight = Math.hypot(point.x - right.x, point.y - right.y);

      const min = Math.min(dTop, dBottom, dLeft, dRight);
      if (min > tol) continue;
      if (min === dTop) return { shape, side: 'top' };
      if (min === dBottom) return { shape, side: 'bottom' };
      if (min === dLeft) return { shape, side: 'left' };
      return { shape, side: 'right' };
    }
    return null;
  }

  function setCursorMode(mode) {
    if (mode === 'hand' || mode === 'grabbing') {
      canvas.dataset.cursor = mode;
      return;
    }
    delete canvas.dataset.cursor;
  }

  function setTrashActive(active) {
    if (!trashEl) return;
    trashEl.dataset.active = active ? 'true' : 'false';
  }

  function showShapeEditorForShape(shape) {
    if (!shapeEditorEl || !shape) return;
    const canvasRect = canvas.getBoundingClientRect();

    const editorWidth = Math.max(120, Math.min(260, shape.w * state.view.scale - 24));
    const center = worldToScreen({ x: shape.x + shape.w / 2, y: shape.y + shape.h / 2 });
    const left = canvasRect.left + center.x - editorWidth / 2;
    const top = canvasRect.top + center.y - 17;

    shapeEditorEl.style.width = `${editorWidth}px`;
    shapeEditorEl.style.left = `${Math.round(left)}px`;
    shapeEditorEl.style.top = `${Math.round(top)}px`;
    shapeEditorEl.hidden = false;
    shapeEditorEl.value = shape.label || '';
    state.editingShapeId = shape.id;

    try {
      shapeEditorEl.focus();
      shapeEditorEl.select();
    } catch {
      // ignore
    }
  }

  function hideShapeEditor(commit) {
    if (!shapeEditorEl) return;
    const shouldCommit = Boolean(commit);
    const editingId = state.editingShapeId;

    let didChange = false;

    if (shouldCommit && editingId) {
      const shape = state.shapes.find((s) => s.id === editingId);
      if (shape) {
        const next = (shapeEditorEl.value || '').trim();
        if ((shape.label || '') !== next) {
          shape.label = next;
          didChange = true;
        }
      }
    }

    state.editingShapeId = null;
    shapeEditorEl.hidden = true;
    renderAll();

    if (didChange) pushHistory();
  }

  function updateShapeEditorPosition() {
    if (!shapeEditorEl || shapeEditorEl.hidden || !state.editingShapeId) return;
    const shape = state.shapes.find((s) => s.id === state.editingShapeId);
    if (!shape) {
      hideShapeEditor(false);
      return;
    }
    showShapeEditorForShape(shape);
  }

  function updateTextEditorPosition() {
    if (!textEditorEl || textEditorEl.hidden || !state.editingTextId) return;
    const shape = state.shapes.find((s) => s.id === state.editingTextId);
    if (!shape) {
      hideTextEditor(false);
      return;
    }
    showTextEditorForShape(shape);
  }

  function getTrashRectInCanvasSpace() {
    if (!trashEl) return null;
    const trashRect = trashEl.getBoundingClientRect();
    const canvasRect = canvas.getBoundingClientRect();
    const left = trashRect.left - canvasRect.left;
    const top = trashRect.top - canvasRect.top;
    const tl = screenToWorld({ x: left, y: top });
    const br = screenToWorld({ x: left + trashRect.width, y: top + trashRect.height });
    return {
      x: tl.x,
      y: tl.y,
      w: br.x - tl.x,
      h: br.y - tl.y
    };
  }

  function getSelectionRect() {
    if (!state.selection) return null;
    return normalizeRect(state.selection.start, state.selection.end);
  }

  function getSelectedShapesForClipboard() {
    if (state.selection) {
      const sel = getSelectionRect();
      if (!sel) return [];
      return state.shapes.filter((shape) => {
        const r = { x: shape.x, y: shape.y, w: shape.w, h: shape.h };
        return rectContainsRect(sel, r);
      });
    }
    if (state.activeShapeId) {
      const shape = state.shapes.find((s) => s.id === state.activeShapeId);
      return shape ? [shape] : [];
    }
    return [];
  }

  function isShapeOverTrash(shape) {
    const trashRect = getTrashRectInCanvasSpace();
    if (!trashRect || !shape) return false;
    const shapeRect = { x: shape.x, y: shape.y, w: shape.w, h: shape.h };
    return rectsIntersect(shapeRect, trashRect);
  }

  function resizeCanvas() {
    const dpr = window.devicePixelRatio || 1;
    const rect = canvas.getBoundingClientRect();
    canvas.width = Math.floor(rect.width * dpr);
    canvas.height = Math.floor(rect.height * dpr);
    state.view.dpr = dpr;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  }

  function setTool(nextTool) {
    state.tool = nextTool;
    penBtn.setAttribute('aria-pressed', String(nextTool === 'pen'));
    eraserBtn.setAttribute('aria-pressed', String(nextTool === 'eraser'));
    state.mode = 'draw';
    updateModeUi();
  }

  function setMode(nextMode) {
    state.mode = nextMode;
    updateModeUi();
  }

  function updateModeUi() {
    if (handBtn) handBtn.setAttribute('aria-pressed', String(state.mode === 'hand'));
    if (selectBtn) selectBtn.setAttribute('aria-pressed', String(state.mode === 'select'));

    if (penBtn) penBtn.setAttribute('aria-pressed', String(state.tool === 'pen' && state.mode === 'draw'));
    if (eraserBtn) eraserBtn.setAttribute('aria-pressed', String(state.tool === 'eraser' && state.mode === 'draw'));

    if (state.mode === 'draw') {
      canvas.dataset.tool = state.tool;
      setCursorMode(null);
      return;
    }

    delete canvas.dataset.tool;
    setCursorMode(state.mode === 'hand' ? 'hand' : null);
  }

  function getPointFromEvent(e) {
    const screen = { x: e.offsetX, y: e.offsetY };
    const world = screenToWorld(screen);
    return { x: world.x, y: world.y, t: Date.now() };
  }

  function openContextMenuAt(clientX, clientY, point) {
    if (!contextMenuEl) return;
    hideShapeEditor(true);
    hideTextEditor(true);

    const pad = 8;
    const menuRect = contextMenuEl.getBoundingClientRect();
    const maxX = window.innerWidth - (menuRect.width || 200) - pad;
    const maxY = window.innerHeight - (menuRect.height || 260) - pad;
    const x = Math.max(pad, Math.min(clientX, maxX));
    const y = Math.max(pad, Math.min(clientY, maxY));

    contextMenuEl.style.left = `${x}px`;
    contextMenuEl.style.top = `${y}px`;
    contextMenuEl.hidden = false;
    contextMenuEl.dataset.x = String(point.x);
    contextMenuEl.dataset.y = String(point.y);

    const first = contextMenuEl.querySelector('.snapshape-context-item');
    try {
      first?.focus();
    } catch {
      // ignore
    }
  }

  function closeContextMenu() {
    if (!contextMenuEl) return;
    if (contextMenuEl.hidden) return;
    contextMenuEl.hidden = true;
    delete contextMenuEl.dataset.x;
    delete contextMenuEl.dataset.y;
  }

  function createShapeFromContextMenu(type, x, y) {
    if (type === 'db') return createDbShapeAt(x, y);
    if (type === 'user' || type === 'mobile' || type === 'browser' || type === 'objectStore') return createIconShapeAt(type, x, y);
    if (type === 'cloud') return createCloudShapeAt(x, y);
    if (type === 'container') return createContainerShapeAt(x, y);
    if (type === 'text') return createTextShapeAt(x, y);
  }

  function beginStroke(point) {
    const stroke = {
      id: crypto.randomUUID(),
      tool: state.tool,
      color: state.pen.color,
      width: state.tool === 'pen' ? state.pen.width : state.eraser.width,
      points: [point]
    };

    state.currentStroke = stroke;
    state.strokes.push(stroke);

    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.lineWidth = stroke.width;

    if (stroke.tool === 'pen') {
      ctx.globalCompositeOperation = 'source-over';
      ctx.strokeStyle = stroke.color;
    } else {
      ctx.globalCompositeOperation = 'destination-out';
      ctx.strokeStyle = 'rgba(0,0,0,1)';
    }

    ctx.beginPath();
    ctx.moveTo(point.x, point.y);
  }

  function extendStroke(point) {
    if (!state.currentStroke) return;
    state.currentStroke.points.push(point);
    ctx.lineTo(point.x, point.y);
    ctx.stroke();
  }

  function endStroke() {
    state.currentStroke = null;
    ctx.closePath();
    ctx.globalCompositeOperation = 'source-over';
    pushHistory();
  }

  function clearAll() {
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    state.strokes = [];
    state.currentStroke = null;
    state.shapes = [];
    state.links = [];
    state.activeShapeId = null;
    state.activeLinkId = null;
    state.isDraggingShape = false;
    state.drag = null;
    state.isResizing = false;
    state.resize = null;
    state.isLinking = false;
    state.linkDraft = null;
    state.isRelinking = false;
    state.relinkDraft = null;
    state.isSelecting = false;
    state.selection = null;
    state.isMovingSelection = false;
    state.selectionMove = null;
    state.hoverShapeId = null;
    state.hoverHandle = null;
    state.hoverResize = null;
    setCursorMode(null);
    setTrashActive(false);
    hideShapeEditor(false);
    hideTextEditor(false);
    renderAll();
    resetHistoryToCurrent();
    updateSelectionAnimation();
  }

  async function loadApiKey() {
    if (!geminiApiKeyInput) return;

    try {
      const { geminiApiKey } = await chrome.storage.local.get({ geminiApiKey: '' });
      if (typeof geminiApiKey === 'string' && geminiApiKey) {
        geminiApiKeyInput.value = geminiApiKey;
      }
    } catch {
      // ignore
    }
  }

  async function saveApiKey() {
    if (!geminiApiKeyInput) return;
    const geminiApiKey = (geminiApiKeyInput.value || '').trim();
    await chrome.storage.local.set({ geminiApiKey });
  }

  function setSettingsOpen(nextOpen) {
    const open = Boolean(nextOpen);
    if (settingsPanel) settingsPanel.hidden = !open;
    if (settingsBtn) settingsBtn.setAttribute('aria-expanded', String(open));
  }

  function getCanvasPngDataUrl() {
    try {
      return canvas.toDataURL('image/png');
    } catch {
      return null;
    }
  }

  function applyPngDataUrlToCanvas(pngDataUrl) {
    return new Promise((resolve, reject) => {
      const img = new Image();
      img.onload = () => {
        ctx.globalCompositeOperation = 'source-over';
        ctx.clearRect(0, 0, canvas.width, canvas.height);

        const rect = canvas.getBoundingClientRect();
        ctx.drawImage(img, 0, 0, rect.width, rect.height);
        resolve();
      };
      img.onerror = () => reject(new Error('Failed to load corrected image'));
      img.src = pngDataUrl;
    });
  }

  function setBusy(isBusy) {
    if (autocorrectBtn) autocorrectBtn.disabled = isBusy;
    if (saveApiKeyBtn) saveApiKeyBtn.disabled = isBusy;
  }

  async function requestAutocorrect() {
    if (!autocorrectBtn) return;

    const pngDataUrl = getCanvasPngDataUrl();
    if (!pngDataUrl) {
      alert('Could not export canvas.');
      return;
    }

    setBusy(true);
    try {
      const response = await chrome.runtime.sendMessage({
        type: 'SNAPSHAPE_GEMINI_AUTOCORRECT',
        pngDataUrl
      });

      if (!response || !response.ok) {
        alert(response?.error || 'Auto-correct failed.');
        return;
      }

      if (response.correctedPngDataUrl) {
        await applyPngDataUrlToCanvas(response.correctedPngDataUrl);
        return;
      }

      if (response.text) {
        alert(response.text);
        return;
      }

      alert('Gemini did not return an image.');
    } catch (err) {
      alert(err?.message || 'Auto-correct failed.');
    } finally {
      setBusy(false);
    }
  }

  if (penBtn) penBtn.addEventListener('click', () => setTool('pen'));
  if (eraserBtn) eraserBtn.addEventListener('click', () => setTool('eraser'));
  if (handBtn) handBtn.addEventListener('click', () => setMode('hand'));
  if (selectBtn) selectBtn.addEventListener('click', () => setMode('select'));

  function zoomBy(delta) {
    const rect = canvas.getBoundingClientRect();
    const centerScreen = { x: rect.width / 2, y: rect.height / 2 };
    const centerWorld = screenToWorld(centerScreen);
    const nextScale = clamp(state.view.scale + delta, ZOOM_MIN, ZOOM_MAX);
    const nextTx = centerScreen.x - centerWorld.x * nextScale;
    const nextTy = centerScreen.y - centerWorld.y * nextScale;
    setView(nextScale, nextTx, nextTy, { fitMode: false });
    renderAll();
    updateShapeEditorPosition();
    updateTextEditorPosition();
  }

  if (zoomInBtn) {
    zoomInBtn.addEventListener('click', () => {
      zoomBy(ZOOM_STEP);
    });
  }

  if (zoomOutBtn) {
    zoomOutBtn.addEventListener('click', () => {
      zoomBy(-ZOOM_STEP);
    });
  }

  if (zoomResetBtn) {
    zoomResetBtn.addEventListener('click', () => {
      fitViewToWindow();
      renderAll();
      updateShapeEditorPosition();
      updateTextEditorPosition();
    });
  }
  clearBtn.addEventListener('click', clearAll);

  function sanitizeFilename(name) {
    const base = String(name || '').trim() || 'snapshape';
    const cleaned = base.replace(/[\\/:*?"<>|]+/g, '-').replace(/\s+/g, ' ').trim();
    return cleaned || 'snapshape';
  }

  function downloadJsonObject(obj, filename) {
    const json = JSON.stringify(obj, null, 2);
    const blob = new Blob([json], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  }

  const PROJECT_INDEX_KEY = 'snapshapeProjectsIndex';
  const CURRENT_PROJECT_ID_KEY = 'snapshapeCurrentProjectId';

  function normalizeProjectName(name) {
    const base = String(name || '').trim() || 'snapshape-project';
    const cleaned = base.replace(/[\\/:*?"<>|]+/g, '-').replace(/\s+/g, ' ').trim();
    return cleaned || 'snapshape-project';
  }

  function getProjectStorageKey(projectId) {
    return `snapshapeProject:${projectId}`;
  }

  function updateProjectTitleUi() {
    const name = state.currentProjectName || 'snapshape-project';
    try {
      document.title = name;
    } catch {
      // ignore
    }
  }

  async function deleteProjectFromChromeStorage(projectId) {
    if (!projectId) return false;
    try {
      const key = getProjectStorageKey(projectId);
      await chrome.storage.local.remove([key]);
      const index = await getProjectsIndex();
      index.projects = (Array.isArray(index.projects) ? index.projects : []).filter((p) => p && p.id !== projectId);
      await setProjectsIndex(index);

      if (state.currentProjectId === projectId) {
        state.currentProjectId = null;
        state.currentProjectName = '';
        await chrome.storage.local.set({ [CURRENT_PROJECT_ID_KEY]: '' });
        await ensureCurrentProjectLoaded();
      }

      return true;
    } catch {
      return false;
    }
  }

  async function getProjectsIndex() {
    try {
      const { [PROJECT_INDEX_KEY]: index } = await chrome.storage.local.get({ [PROJECT_INDEX_KEY]: { projects: [] } });
      if (index && Array.isArray(index.projects)) return index;
      return { projects: [] };
    } catch {
      return { projects: [] };
    }
  }

  async function setProjectsIndex(index) {
    try {
      await chrome.storage.local.set({ [PROJECT_INDEX_KEY]: index });
    } catch {
      // ignore
    }
  }

  async function upsertProjectIndexEntry(projectId, name) {
    const index = await getProjectsIndex();
    const now = Date.now();
    const nextName = normalizeProjectName(name);
    const existing = index.projects.find((p) => p && p.id === projectId);
    if (existing) {
      existing.name = nextName;
      existing.updatedAt = now;
    } else {
      index.projects.unshift({ id: projectId, name: nextName, updatedAt: now });
    }
    index.projects.sort((a, b) => (b?.updatedAt || 0) - (a?.updatedAt || 0));
    index.projects = index.projects.slice(0, 20);
    await setProjectsIndex(index);
  }

  async function saveProjectToChromeStorage(projectId, name, projectObj) {
    try {
      const key = getProjectStorageKey(projectId);
      await chrome.storage.local.set({
        [key]: {
          id: projectId,
          name: normalizeProjectName(name),
          updatedAt: Date.now(),
          project: projectObj
        }
      });
      await upsertProjectIndexEntry(projectId, name);
      await chrome.storage.local.set({ [CURRENT_PROJECT_ID_KEY]: projectId });
      return true;
    } catch {
      return false;
    }
  }

  async function loadProjectFromChromeStorage(projectId) {
    try {
      const key = getProjectStorageKey(projectId);
      const { [key]: entry } = await chrome.storage.local.get({ [key]: null });
      if (!entry || !entry.project) return null;
      return entry;
    } catch {
      return null;
    }
  }

  async function setCurrentProject(projectId, name, projectObj) {
    state.currentProjectId = projectId;
    state.currentProjectName = normalizeProjectName(name);
    state.lastProjectFilename = `${state.currentProjectName}.json`;
    updateProjectTitleUi();
    await persistLastProjectFilename(state.lastProjectFilename);
    loadProjectObject(projectObj);
    hideShapeEditor(true);
    hideTextEditor(true);
    renderAll();
    pushHistory();
  }

  async function ensureCurrentProjectLoaded() {
    try {
      const { [CURRENT_PROJECT_ID_KEY]: currentId, lastProject } = await chrome.storage.local.get({
        [CURRENT_PROJECT_ID_KEY]: '',
        lastProject: null
      });

      if (typeof currentId === 'string' && currentId) {
        const entry = await loadProjectFromChromeStorage(currentId);
        if (entry && entry.project) {
          await setCurrentProject(entry.id, entry.name || 'snapshape-project', entry.project);
          return;
        }
      }

      if (lastProject) {
        const migratedId = crypto.randomUUID();
        const name = 'snapshape-project';
        await saveProjectToChromeStorage(migratedId, name, lastProject);
        await setCurrentProject(migratedId, name, lastProject);
        return;
      }

      const freshId = crypto.randomUUID();
      const empty = getProjectObject();
      const name = 'snapshape-project';
      await saveProjectToChromeStorage(freshId, name, empty);
      await setCurrentProject(freshId, name, empty);
    } catch {
      // ignore
    }
  }

  async function downloadDataUrlViaBackground(dataUrl, filename) {
    try {
      const res = await chrome.runtime.sendMessage({
        type: 'SNAPSHAPE_DOWNLOAD_DATA_URL',
        dataUrl,
        filename
      });
      return Boolean(res && res.ok);
    } catch {
      return false;
    }
  }

  async function downloadBlobPreferBackground(blob, filename) {
    const url = URL.createObjectURL(blob);
    try {
      const ok = await downloadDataUrlViaBackground(url, filename);
      if (ok) return true;
    } finally {
      URL.revokeObjectURL(url);
    }

    try {
      const fallbackUrl = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = fallbackUrl;
      a.download = filename;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(fallbackUrl);
      return true;
    } catch {
      return false;
    }
  }

  async function saveCurrentProjectToChromeStorage() {
    if (!state.currentProjectId) {
      state.currentProjectId = crypto.randomUUID();
      state.currentProjectName = 'snapshape-project';
      updateProjectTitleUi();
      await chrome.storage.local.set({ [CURRENT_PROJECT_ID_KEY]: state.currentProjectId });
    }
    const ok = await saveProjectToChromeStorage(
      state.currentProjectId,
      state.currentProjectName || 'snapshape-project',
      getProjectObject()
    );
    if (ok) appendAgentMessage('agent', `Saved: ${state.currentProjectName}`);
    return ok;
  }

  async function cloneProjectToStorage() {
    hideShapeEditor(true);
    hideTextEditor(true);
    renderAll();

    const base = state.currentProjectName || 'snapshape-project';
    const raw = window.prompt('Copy/clone project name:', `${base}-copy`);
    if (raw === null) return false;
    const name = normalizeProjectName(raw);
    const nextId = crypto.randomUUID();
    const project = getProjectObject();
    const ok = await saveProjectToChromeStorage(nextId, name, project);
    if (!ok) {
      alert('Could not clone project.');
      return false;
    }
    await setCurrentProject(nextId, name, project);
    return true;
  }

  async function newFileFlow() {
    const raw = window.prompt('New project name:', state.currentProjectName || 'snapshape-project');
    if (raw === null) return;
    const name = normalizeProjectName(raw);
    clearAll();
    const nextId = crypto.randomUUID();
    const empty = getProjectObject();
    const ok = await saveProjectToChromeStorage(nextId, name, empty);
    if (!ok) {
      alert('Could not create new project.');
      return;
    }
    await setCurrentProject(nextId, name, empty);
  }

  async function exportCurrentProjectToFile() {
    const name = state.currentProjectName || 'snapshape-project';
    const filename = `${sanitizeFilename(name)}.json`;
    try {
      const json = JSON.stringify(getProjectObject(), null, 2);
      const blob = new Blob([json], { type: 'application/json' });
      const ok = await downloadBlobPreferBackground(blob, filename);
      if (!ok) throw new Error('download failed');
    } catch {
      alert('Could not export project file.');
    }
  }

  function closeOpenMenu() {
    if (!openMenuEl) return;
    openMenuEl.hidden = true;
    openMenuEl.replaceChildren();
  }

  function closeShapesMenu() {
    if (!shapesMenuEl) return;
    shapesMenuEl.hidden = true;
    if (shapesBtn) shapesBtn.setAttribute('aria-expanded', 'false');
  }

  async function openProjectPickerMenu() {
    if (!openMenuEl || (!openBtn && !openMenuBtn)) return;
    const index = await getProjectsIndex();
    openMenuEl.replaceChildren();

    const projects = Array.isArray(index.projects) ? index.projects : [];
    if (projects.length === 0) {
      const empty = document.createElement('div');
      empty.className = 'snapshape-context-item';
      empty.textContent = 'No recent projects';
      openMenuEl.appendChild(empty);
    } else {
      for (const p of projects) {
        const row = document.createElement('div');
        row.className = 'snapshape-recents-row';

        const openProjectBtn = document.createElement('button');
        openProjectBtn.type = 'button';
        openProjectBtn.className = 'snapshape-context-item';
        openProjectBtn.style.flex = '1';
        openProjectBtn.textContent = p.name || 'snapshape-project';
        openProjectBtn.addEventListener('click', () => {
          closeOpenMenu();
          loadProjectFromChromeStorage(p.id).then((entry) => {
            if (!entry || !entry.project) return;
            setCurrentProject(entry.id, entry.name || 'snapshape-project', entry.project).catch(() => {
              // ignore
            });
          });
        });

        const del = document.createElement('button');
        del.type = 'button';
        del.className = 'snapshape-recents-delete';
        del.setAttribute('aria-label', `Delete ${p.name || 'project'}`);
        del.title = 'Delete';
        del.textContent = '×';

        del.addEventListener('click', (e) => {
          e.preventDefault();
          e.stopPropagation();
          deleteProjectFromChromeStorage(p.id)
            .then(() => openProjectPickerMenu())
            .catch(() => {
              // ignore
            });
        });

        row.appendChild(openProjectBtn);
        row.appendChild(del);
        openMenuEl.appendChild(row);
      }
    }

    const anchor = openMenuBtn || openBtn;
    const r = anchor && typeof anchor.getBoundingClientRect === 'function' ? anchor.getBoundingClientRect() : null;

    const viewportW = typeof window.innerWidth === 'number' ? window.innerWidth : 0;
    const viewportH = typeof window.innerHeight === 'number' ? window.innerHeight : 0;

    let left = r && Number.isFinite(r.left) ? r.left : 18;
    let top = r && Number.isFinite(r.bottom) ? r.bottom + 8 : 110;

    if (viewportW > 0) {
      const menuW = 220;
      left = Math.max(8, Math.min(left, viewportW - menuW - 8));
    }
    if (viewportH > 0) {
      top = Math.max(8, Math.min(top, viewportH - 260));
    }

    openMenuEl.style.left = `${Math.round(left)}px`;
    openMenuEl.style.top = `${Math.round(top)}px`;
    openMenuEl.hidden = false;
  }

  async function saveCanvasToFile() {
    hideShapeEditor(true);
    renderAll();

    let filename = state.lastExportFilename;
    if (!filename) {
      filename = 'snapshape.png';
      state.lastExportFilename = filename;
      persistLastExportFilename(filename);
    }

    const dataUrl = getCanvasPngDataUrl();
    if (!dataUrl) {
      alert('Could not export canvas.');
      return;
    }

    try {
      const ok = await downloadDataUrlViaBackground(dataUrl, filename);
      if (ok) return;
      const res = await fetch(dataUrl);
      const blob = await res.blob();
      const okBlob = await downloadBlobPreferBackground(blob, filename);
      if (!okBlob) throw new Error('download failed');
    } catch {
      // fallback
      const a = document.createElement('a');
      a.href = dataUrl;
      a.download = filename;
      document.body.appendChild(a);
      a.click();
      a.remove();
    }
  }

  if (saveBtn) {
    saveBtn.addEventListener('click', () => {
      showAutosaveIndicator('Saving…');
      saveCurrentProjectToChromeStorage()
        .then((ok) => {
          if (ok) {
            lastAutosavedRevision = revision;
            showAutosaveIndicator('Saved');
          }
        })
        .catch(() => {
          // ignore
        });
    });
  }

  if (cloneBtn) {
    cloneBtn.addEventListener('click', () => {
      cloneProjectToStorage().catch(() => {
        // ignore
      });
    });
  }

  if (newFileBtn) {
    newFileBtn.addEventListener('click', () => {
      newFileFlow().catch(() => {
        // ignore
      });
    });
  }

  if (exportBtn) {
    exportBtn.addEventListener('click', () => {
      exportCurrentProjectToFile().catch(() => {
        // ignore
      });
    });
  }

  async function openProjectFromFile(file) {
    if (!file) return;

    let text = '';
    try {
      text = await file.text();
    } catch {
      alert('Could not read file.');
      return;
    }

    let json;
    try {
      const cleaned = String(text || '').replace(/^\uFEFF/, '').trim();
      json = JSON.parse(cleaned);
    } catch (err) {
      const name = file && typeof file.name === 'string' ? file.name : 'selected file';
      alert(`Invalid JSON file: ${name}. Please open a SnapShape project .json file.`);
      return;
    }

    hideShapeEditor(true);
    loadProjectObject(json);

    if (typeof file.name === 'string' && file.name) {
      state.lastProjectFilename = file.name;
      persistLastProjectFilename(file.name).catch(() => {
        // ignore
      });
    }
    persistLastProject().catch(() => {
      // ignore
    });
  }

  function toggleOpenMenu() {
    const isOpen = openMenuEl ? !openMenuEl.hidden : false;
    if (isOpen) {
      closeOpenMenu();
      return;
    }
    closeShapesMenu();
    openProjectPickerMenu().catch(() => {
      // ignore
    });
  }

  function toggleShapesMenu() {
    if (!shapesMenuEl || !shapesBtn) return;
    const isOpen = !shapesMenuEl.hidden;
    if (isOpen) {
      closeShapesMenu();
      return;
    }
    closeOpenMenu();

    const r = shapesBtn.getBoundingClientRect();
    const viewportW = typeof window.innerWidth === 'number' ? window.innerWidth : 0;
    const viewportH = typeof window.innerHeight === 'number' ? window.innerHeight : 0;

    let left = Number.isFinite(r.left) ? r.left : 18;
    let top = Number.isFinite(r.bottom) ? r.bottom + 8 : 110;

    if (viewportW > 0) {
      const menuW = 300;
      left = Math.max(8, Math.min(left, viewportW - menuW - 8));
    }
    if (viewportH > 0) {
      top = Math.max(8, Math.min(top, viewportH - 260));
    }

    shapesMenuEl.style.left = `${Math.round(left)}px`;
    shapesMenuEl.style.top = `${Math.round(top)}px`;
    shapesMenuEl.hidden = false;
    shapesBtn.setAttribute('aria-expanded', 'true');
  }

  if (openBtn) {
    openBtn.addEventListener('click', toggleOpenMenu);
  }

  if (openMenuBtn) {
    openMenuBtn.addEventListener('click', (e) => {
      e.preventDefault();
      toggleOpenMenu();
    });
  }

  if (shapesBtn) {
    shapesBtn.addEventListener('click', (e) => {
      e.preventDefault();
      toggleShapesMenu();
    });
  }

  if (shapesMenuEl) {
    shapesMenuEl.addEventListener('click', (e) => {
      const btn = e.target && e.target.closest ? e.target.closest('[data-shape]') : null;
      const type = btn && btn.getAttribute ? btn.getAttribute('data-shape') : '';
      if (!type) return;
      closeShapesMenu();
      const rect = canvas.getBoundingClientRect();
      createShapeFromContextMenu(type, rect.width / 2, rect.height / 2);
    });
  }

  async function importProjectFromJsonFile(file) {
    if (!file) return;
    let text = '';
    try {
      text = await file.text();
    } catch {
      alert('Could not read file.');
      return;
    }

    let json;
    try {
      const cleaned = String(text || '').replace(/^\uFEFF/, '').trim();
      json = JSON.parse(cleaned);
    } catch {
      alert('Invalid JSON file.');
      return;
    }

    const normalized = normalizeProjectObject(json);
    const suggested = (file && typeof file.name === 'string' ? file.name : '').replace(/\.json$/i, '') || 'imported-project';
    const rawName = window.prompt('Import project name:', suggested);
    if (rawName === null) return;
    const name = normalizeProjectName(rawName);

    const nextId = crypto.randomUUID();
    const projectObj = { version: 1, strokes: normalized.strokes, shapes: normalized.shapes, links: normalized.links };
    const ok = await saveProjectToChromeStorage(nextId, name, projectObj);
    if (!ok) {
      alert('Could not import project.');
      return;
    }
    await setCurrentProject(nextId, name, projectObj);
  }

  if (importBtn && importFileEl) {
    importBtn.addEventListener('click', () => {
      try {
        importFileEl.value = '';
      } catch {
        // ignore
      }
      importFileEl.click();
    });

    importFileEl.addEventListener('change', () => {
      const file = importFileEl.files && importFileEl.files[0];
      importProjectFromJsonFile(file).catch(() => {
        // ignore
      });
    });
  }

  window.addEventListener('pointerdown', (e) => {
    const t = e.target;
    if (!openMenuEl || openMenuEl.hidden) return;
    if (t === openBtn || openBtn?.contains(t)) return;
    if (t === openMenuBtn || openMenuBtn?.contains(t)) return;
    if (openMenuEl.contains(t)) return;
    closeOpenMenu();
  });

  window.addEventListener('pointerdown', (e) => {
    const t = e.target;
    if (!shapesMenuEl || shapesMenuEl.hidden) return;
    if (t === shapesBtn || shapesBtn?.contains(t)) return;
    if (shapesMenuEl.contains(t)) return;
    closeShapesMenu();
  });

  function createDbShapeAt(x, y) {
    const w = 210;
    const h = 130;
    const shape = {
      id: crypto.randomUUID(),
      type: 'db',
      x: x - w / 2,
      y: y - h / 2,
      w,
      h,
      fill: 'rgba(232, 245, 255, 0.92)',
      stroke: 'rgba(17,17,17,0.18)',
      strokeWidth: 2,
      shadowColor: 'rgba(0,0,0,0.22)',
      shadowBlur: 14,
      shadowOffsetX: 0,
      shadowOffsetY: 6,
      label: ''
    };

    hideShapeEditor(true);
    state.shapes.push(shape);
    state.activeShapeId = shape.id;
    renderAll();
    showShapeEditorForShape(shape);
    pushHistory();
  }

  function createTextShapeAt(x, y) {
    const w = 240;
    const h = 130;
    const shape = {
      id: crypto.randomUUID(),
      type: 'text',
      x: x - w / 2,
      y: y - h / 2,
      w,
      h,
      r: 18,
      fill: 'rgba(255, 255, 255, 0.92)',
      stroke: 'rgba(17,17,17,0.18)',
      strokeWidth: 2,
      shadowColor: 'rgba(0,0,0,0.22)',
      shadowBlur: 14,
      shadowOffsetX: 0,
      shadowOffsetY: 6,
      text: '',
      attachedTo: null,
      attachedOffset: null
    };

    hideShapeEditor(true);
    hideTextEditor(true);
    state.shapes.push(shape);
    state.activeShapeId = shape.id;
    renderAll();
    showTextEditorForShape(shape);
    pushHistory();
  }

  function createTextShapeWithTextAt(x, y, text) {
    const w = 320;
    const h = 180;
    const shape = {
      id: crypto.randomUUID(),
      type: 'text',
      x: x - w / 2,
      y: y - h / 2,
      w,
      h,
      r: 18,
      fill: 'rgba(255, 255, 255, 0.92)',
      stroke: 'rgba(17,17,17,0.18)',
      strokeWidth: 2,
      shadowColor: 'rgba(0,0,0,0.22)',
      shadowBlur: 14,
      shadowOffsetX: 0,
      shadowOffsetY: 6,
      text: String(text || ''),
      attachedTo: null,
      attachedOffset: null
    };

    hideShapeEditor(true);
    hideTextEditor(true);
    state.shapes.push(shape);
    state.activeShapeId = shape.id;
    renderAll();
    pushHistory();
    return shape;
  }

  function createRoundRectShapeAt(x, y, label) {
    const w = 220;
    const h = 120;
    const shape = {
      id: crypto.randomUUID(),
      type: 'roundRect',
      x: x - w / 2,
      y: y - h / 2,
      w,
      h,
      r: 20,
      fill: 'rgba(232, 245, 255, 0.92)',
      stroke: 'rgba(17,17,17,0.18)',
      strokeWidth: 2,
      shadowColor: 'rgba(0,0,0,0.22)',
      shadowBlur: 14,
      shadowOffsetX: 0,
      shadowOffsetY: 6,
      label: String(label || '')
    };

    hideShapeEditor(true);
    hideTextEditor(true);
    state.shapes.push(shape);
    state.activeShapeId = shape.id;
    renderAll();
    pushHistory();
    return shape;
  }

  function insertSystemDesignTemplate() {
    const rect = canvas.getBoundingClientRect();
    const baseX = rect.width / 2;
    const baseY = rect.height / 2;

    const gapY = 210;
    const gapX = 260;

    createTextShapeWithTextAt(
      baseX - gapX,
      baseY - gapY,
      'Requirements\n\nFunctional\n-\n\nNon functional\n-\n\nScale\n-\n\nNotes\n-'
    );
    createTextShapeWithTextAt(
      baseX,
      baseY - gapY,
      'Requirements\n\nFunctional\n-\n\nNon functional\n-\n\nScale\n-\n\nNotes\n-'
    );
    createTextShapeWithTextAt(
      baseX + gapX,
      baseY - gapY,
      'Requirements\n\nFunctional\n-\n\nNon functional\n-\n\nScale\n-\n\nNotes\n-'
    );

    createRoundRectShapeAt(baseX - gapX, baseY + 40, 'API');
    createRoundRectShapeAt(baseX, baseY + 40, 'Service');
    createRoundRectShapeAt(baseX + gapX, baseY + 40, 'Worker');

    createDbShapeAt(baseX - 110, baseY + 240);
    createDbShapeAt(baseX + 110, baseY + 240);
  }

  function handleAgentPrompt(raw) {
    const prompt = String(raw || '').trim();
    if (!prompt) return;

    appendAgentMessage('user', prompt);

    const normalized = prompt.toLowerCase().replace(/\s+/g, ' ').trim();
    const wantsTemplate =
      normalized.includes('system design template') ||
      normalized.includes('insert system design template') ||
      normalized.includes('insert a system design template') ||
      normalized === 'sd template' ||
      normalized === 'sd-template' ||
      normalized === 'sd_template';

    if (wantsTemplate) {
      insertSystemDesignTemplate();
      appendAgentMessage('agent', 'Inserted system design template (3 text boxes) + boxes + DB shapes.');
      return;
    }

    appendAgentMessage('agent', 'Try: insert a system design template');
  }

  if (dbBtn) {
    dbBtn.addEventListener('click', () => {
      const rect = canvas.getBoundingClientRect();
      createDbShapeAt(rect.width / 2, rect.height / 2);
    });
  }

  if (containerBtn) {
    containerBtn.addEventListener('click', () => {
      const rect = canvas.getBoundingClientRect();
      createContainerShapeAt(rect.width / 2, rect.height / 2);
    });
  }

  function createIconShapeAt(type, x, y) {
    const w = 180;
    const h = 115;
    const shape = {
      id: crypto.randomUUID(),
      type,
      x: x - w / 2,
      y: y - h / 2,
      w,
      h,
      r: 20,
      fill: 'rgba(232, 245, 255, 0.92)',
      stroke: 'rgba(17,17,17,0.18)',
      strokeWidth: 2,
      shadowColor: 'rgba(0,0,0,0.22)',
      shadowBlur: 14,
      shadowOffsetX: 0,
      shadowOffsetY: 6,
      label: ''
    };

    hideShapeEditor(true);
    state.shapes.push(shape);
    state.activeShapeId = shape.id;
    renderAll();
    showShapeEditorForShape(shape);
    pushHistory();
  }

  if (userBtn) {
    userBtn.addEventListener('click', () => {
      const rect = canvas.getBoundingClientRect();
      createIconShapeAt('user', rect.width / 2, rect.height / 2);
    });
  }

  if (mobileBtn) {
    mobileBtn.addEventListener('click', () => {
      const rect = canvas.getBoundingClientRect();
      createIconShapeAt('mobile', rect.width / 2, rect.height / 2);
    });
  }

  if (browserBtn) {
    browserBtn.addEventListener('click', () => {
      const rect = canvas.getBoundingClientRect();
      createIconShapeAt('browser', rect.width / 2, rect.height / 2);
    });
  }

  if (objectStoreBtn) {
    objectStoreBtn.addEventListener('click', () => {
      const rect = canvas.getBoundingClientRect();
      createIconShapeAt('objectStore', rect.width / 2, rect.height / 2);
    });
  }

  if (cloudBtn) {
    cloudBtn.addEventListener('click', () => {
      const rect = canvas.getBoundingClientRect();
      createCloudShapeAt(rect.width / 2, rect.height / 2);
    });
  }

  if (textBtn) {
    textBtn.addEventListener('click', () => {
      const rect = canvas.getBoundingClientRect();
      createTextShapeAt(rect.width / 2, rect.height / 2);
    });
  }

  if (saveApiKeyBtn) {
    saveApiKeyBtn.addEventListener('click', () => {
      saveApiKey()
        .then(() => setSettingsOpen(false))
        .catch(() => {
          // ignore
        });
    });
  }

  if (autocorrectBtn) {
    autocorrectBtn.addEventListener('click', () => {
      requestAutocorrect().catch(() => {
        // ignore
      });
    });
  }

  if (settingsBtn) {
    settingsBtn.addEventListener('click', () => {
      const isOpen = settingsPanel ? !settingsPanel.hidden : false;
      const nextOpen = !isOpen;
      setSettingsOpen(nextOpen);
      if (nextOpen) {
        loadApiKey().finally(() => {
          try {
            geminiApiKeyInput?.focus();
          } catch {
            // ignore
          }
        });
      }
    });
  }

  if (popoutBtn) {
    popoutBtn.addEventListener('click', () => {
      chrome.runtime.sendMessage({ type: 'SNAPSHAPE_OPEN_POPOUT' });
    });
  }

  if (agentBtn) {
    agentBtn.addEventListener('click', () => {
      const open = agentPanel ? agentPanel.hidden : true;
      setAgentOpen(open);
    });
  }

  if (agentCloseBtn) {
    agentCloseBtn.addEventListener('click', () => {
      setAgentOpen(false);
    });
  }

  if (agentForm) {
    agentForm.addEventListener('submit', (e) => {
      e.preventDefault();
      const value = agentInput ? agentInput.value : '';
      if (agentInput) agentInput.value = '';
      handleAgentPrompt(value);
    });
  }

  canvas.addEventListener('dblclick', (e) => {
    const p = getPointFromEvent(e);

    const hit = hitTestShape(p);
    if (hit) {
      hideShapeEditor(true);
      hideTextEditor(true);
      state.activeShapeId = hit.id;
      renderAll();
      if (hit.type === 'text') {
        showTextEditorForShape(hit);
      } else {
        showShapeEditorForShape(hit);
      }
      e.preventDefault();
      return;
    }

    const w = 190;
    const h = 115;
    const shape = {
      id: crypto.randomUUID(),
      type: 'roundRect',
      x: p.x - w / 2,
      y: p.y - h / 2,
      w,
      h,
      r: 20,
      fill: 'rgba(232, 245, 255, 0.92)',
      stroke: 'rgba(17,17,17,0.18)',
      strokeWidth: 2,
      shadowColor: 'rgba(0,0,0,0.22)',
      shadowBlur: 14,
      shadowOffsetX: 0,
      shadowOffsetY: 6,
      label: ''
    };

    hideShapeEditor(true);
    hideTextEditor(true);
    state.shapes.push(shape);
    state.activeShapeId = shape.id;
    renderAll();
    showShapeEditorForShape(shape);
    pushHistory();
    e.preventDefault();
  });

  canvas.addEventListener('pointerdown', (e) => {
    if (
      state.isDrawing ||
      state.isDraggingShape ||
      state.isPanning ||
      state.isResizing ||
      state.isLinking ||
      state.isSelecting ||
      state.isMovingSelection
    )
      return;

    closeContextMenu();

    const p = getPointFromEvent(e);

    const resizeHit = hitTestResizeHandle(p);
    const handleHit = hitTestHandle(p);
    const hit = hitTestShape(p);
    const linkHit = !resizeHit && !handleHit && !hit ? hitTestLink(p) : null;
    const linkEndHit = !resizeHit && !handleHit && !hit ? hitTestAnyLinkEndpoint(p) : null;

    if (!e.shiftKey && state.selection) {
      const sel = getSelectionRect();
      if (sel && pointInRect(p, sel)) {
        hideShapeEditor(true);

        const shapeStarts = [];
        for (const shape of state.shapes) {
          const r = { x: shape.x, y: shape.y, w: shape.w, h: shape.h };
          if (rectContainsRect(sel, r)) {
            shapeStarts.push({ id: shape.id, x: shape.x, y: shape.y });
          }
        }

        const strokeStarts = [];
        for (let i = 0; i < state.strokes.length; i += 1) {
          const stroke = state.strokes[i];
          const pts = stroke?.points || [];
          if (pts.length === 0) continue;
          const allInside = pts.every((pt) => pointInRect(pt, sel));
          if (allInside) {
            strokeStarts.push({ index: i, points: deepClone(pts) });
          }
        }

        state.isMovingSelection = true;
        state.activePointerId = e.pointerId;
        state.selectionMove = {
          startPointer: { x: p.x, y: p.y },
          startSel: deepClone(sel),
          shapeStarts,
          strokeStarts
        };

        setCursorMode('grabbing');
        canvas.setPointerCapture(e.pointerId);
        e.preventDefault();
        return;
      }
    }

    const shouldStartPan = state.mode === 'hand' && !e.shiftKey;
    if (shouldStartPan && !resizeHit && !handleHit && !hit && !linkHit && !linkEndHit) {
      state.activeLinkId = null;
      hideShapeEditor(true);
      hideTextEditor(true);

      state.isPanning = true;
      state.activePointerId = e.pointerId;
      state.pan = {
        startScreen: { x: e.offsetX, y: e.offsetY },
        startTx: state.view.tx,
        startTy: state.view.ty
      };
      state.view.fitMode = false;
      setCursorMode('grabbing');
      canvas.setPointerCapture(e.pointerId);
      e.preventDefault();
      return;
    }

    const shouldStartSelection = state.mode === 'select' || Boolean(e.shiftKey);
    if (shouldStartSelection && !resizeHit && !handleHit && !hit && !linkHit && !linkEndHit) {
      state.activeLinkId = null;
      hideShapeEditor(true);
      state.isSelecting = true;
      state.activePointerId = e.pointerId;
      state.selection = { start: { x: p.x, y: p.y }, end: { x: p.x, y: p.y } };
      updateSelectionAnimation();
      canvas.setPointerCapture(e.pointerId);
      renderAll();
      e.preventDefault();
      return;
    }

    if (linkEndHit) {
      hideShapeEditor(true);
      hideTextEditor(true);
      state.activeShapeId = null;
      state.activeLinkId = linkEndHit.link.id;

      state.isRelinking = true;
      state.activePointerId = e.pointerId;
      state.relinkDraft = {
        linkId: linkEndHit.link.id,
        end: linkEndHit.end,
        start: deepClone(linkEndHit.link),
        toPoint: { x: linkEndHit.point.x, y: linkEndHit.point.y }
      };
      canvas.setPointerCapture(e.pointerId);
      setCursorMode('grabbing');
      renderAll();
      e.preventDefault();
      return;
    }

    if (linkHit) {
      hideShapeEditor(true);
      hideTextEditor(true);
      state.activeShapeId = null;
      state.activeLinkId = linkHit.id;

      const endHit = hitTestLinkEndpoint(p, linkHit);
      if (endHit) {
        state.isRelinking = true;
        state.activePointerId = e.pointerId;
        state.relinkDraft = {
          linkId: linkHit.id,
          end: endHit.end,
          start: deepClone(linkHit),
          toPoint: { x: endHit.point.x, y: endHit.point.y }
        };
        canvas.setPointerCapture(e.pointerId);
        setCursorMode('grabbing');
        renderAll();
        e.preventDefault();
        return;
      }

      renderAll();
      e.preventDefault();
      return;
    }

    if (resizeHit) {
      hideShapeEditor(true);
      state.activeLinkId = null;
      state.isResizing = true;
      state.activePointerId = e.pointerId;
      state.activeShapeId = resizeHit.shape.id;
      state.resize = {
        shapeId: resizeHit.shape.id,
        corner: resizeHit.corner,
        startPointer: { x: p.x, y: p.y },
        startRect: { x: resizeHit.shape.x, y: resizeHit.shape.y, w: resizeHit.shape.w, h: resizeHit.shape.h }
      };
      canvas.setPointerCapture(e.pointerId);
      renderAll();
      e.preventDefault();
      return;
    }

    if (handleHit) {
      hideShapeEditor(true);
      state.activeLinkId = null;
      state.isLinking = true;
      state.activePointerId = e.pointerId;
      state.linkDraft = {
        from: { shapeId: handleHit.shape.id, side: handleHit.side },
        toPoint: { x: p.x, y: p.y }
      };
      canvas.setPointerCapture(e.pointerId);
      renderAll();
      e.preventDefault();
      return;
    }

    if (hit) {
      hideShapeEditor(true);
      state.activeLinkId = null;

      if (hit.type === 'container') {
        const sel = { x: hit.x, y: hit.y, w: hit.w, h: hit.h };
        hideTextEditor(true);

        const shapeStarts = [];
        for (const shape of state.shapes) {
          if (!shape) continue;
          const r = { x: shape.x, y: shape.y, w: shape.w, h: shape.h };
          if (rectContainsRect(sel, r)) {
            shapeStarts.push({ id: shape.id, x: shape.x, y: shape.y });
          }
        }

        const strokeStarts = [];
        for (let i = 0; i < state.strokes.length; i += 1) {
          const stroke = state.strokes[i];
          const pts = stroke?.points || [];
          if (pts.length === 0) continue;
          const allInside = pts.every((pt) => pointInRect(pt, sel));
          if (allInside) {
            strokeStarts.push({ index: i, points: deepClone(pts) });
          }
        }

        state.isMovingSelection = true;
        state.activePointerId = e.pointerId;
        state.selectionMove = {
          startPointer: { x: p.x, y: p.y },
          startSel: deepClone(sel),
          shapeStarts,
          strokeStarts
        };

        state.selection = {
          start: { x: sel.x, y: sel.y },
          end: { x: sel.x + sel.w, y: sel.y + sel.h }
        };
        updateSelectionAnimation();

        state.activeShapeId = hit.id;
        setCursorMode('grabbing');
        canvas.setPointerCapture(e.pointerId);
        e.preventDefault();
        return;
      }

      state.isDraggingShape = true;
      state.activePointerId = e.pointerId;
      state.activeShapeId = hit.id;
      state.drag = {
        shapeId: hit.id,
        startPointer: { x: p.x, y: p.y },
        startShape: { x: hit.x, y: hit.y }
      };
      setCursorMode('grabbing');
      canvas.setPointerCapture(e.pointerId);
      e.preventDefault();
      return;
    }

    if (state.mode === 'hand') {
      state.activeLinkId = null;
      e.preventDefault();
      return;
    }

    if (state.mode === 'select') {
      state.activeLinkId = null;
      hideShapeEditor(true);
      hideTextEditor(true);
      e.preventDefault();
      return;
    }

    hideShapeEditor(true);
    state.activeLinkId = null;
    state.isDrawing = true;
    state.activePointerId = e.pointerId;
    canvas.setPointerCapture(e.pointerId);

    setCursorMode(null);
    beginStroke(p);
    e.preventDefault();
  });

  canvas.addEventListener('contextmenu', (e) => {
    if (state.isDrawing || state.isDraggingShape || state.isResizing || state.isLinking || state.isSelecting || state.isMovingSelection)
      return;
    if (!contextMenuEl) return;
    const p = getPointFromEvent(e);
    openContextMenuAt(e.clientX, e.clientY, p);
    e.preventDefault();
  });

  if (contextMenuEl) {
    contextMenuEl.addEventListener('click', (e) => {
      const btn = e.target && e.target.closest ? e.target.closest('.snapshape-context-item') : null;
      if (!btn) return;
      const type = btn.getAttribute('data-shape');
      const x = Number(contextMenuEl.dataset.x);
      const y = Number(contextMenuEl.dataset.y);
      closeContextMenu();
      if (!type || !Number.isFinite(x) || !Number.isFinite(y)) return;
      createShapeFromContextMenu(type, x, y);
    });
  }

  window.addEventListener('pointerdown', (e) => {
    if (!contextMenuEl || contextMenuEl.hidden) return;
    const t = e.target;
    if (t && contextMenuEl.contains(t)) return;
    closeContextMenu();
  });

  window.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') closeContextMenu();
  });

  canvas.addEventListener('pointermove', (e) => {
    const p = getPointFromEvent(e);

    if (state.isPanning && e.pointerId === state.activePointerId && state.pan) {
      const dx = e.offsetX - state.pan.startScreen.x;
      const dy = e.offsetY - state.pan.startScreen.y;
      setView(state.view.scale, state.pan.startTx + dx, state.pan.startTy + dy, { fitMode: false });
      renderAll();
      updateShapeEditorPosition();
      updateTextEditorPosition();
      e.preventDefault();
      return;
    }

    if (state.isRelinking && e.pointerId === state.activePointerId && state.relinkDraft) {
      const handleHit = hitTestHandle(p);
      if (handleHit) {
        state.relinkDraft.toPoint = getShapeAnchor(handleHit.shape, handleHit.side);
      } else {
        state.relinkDraft.toPoint = { x: p.x, y: p.y };
      }
      renderAll();
      e.preventDefault();
      return;
    }

    if (state.isMovingSelection && e.pointerId === state.activePointerId && state.selectionMove) {
      const dx = p.x - state.selectionMove.startPointer.x;
      const dy = p.y - state.selectionMove.startPointer.y;

      const sel0 = state.selectionMove.startSel;
      state.selection = {
        start: { x: sel0.x + dx, y: sel0.y + dy },
        end: { x: sel0.x + sel0.w + dx, y: sel0.y + sel0.h + dy }
      };

      for (const s0 of state.selectionMove.shapeStarts) {
        const shape = state.shapes.find((s) => s.id === s0.id);
        if (!shape) continue;
        shape.x = s0.x + dx;
        shape.y = s0.y + dy;

        syncAttachedCommentsForTarget(shape);
      }

      for (const st0 of state.selectionMove.strokeStarts) {
        const stroke = state.strokes[st0.index];
        if (!stroke) continue;
        stroke.points = st0.points.map((pt) => ({ x: pt.x + dx, y: pt.y + dy }));
      }

      renderAll();
      updateShapeEditorPosition();
      e.preventDefault();
      return;
    }

    if (state.isSelecting && e.pointerId === state.activePointerId && state.selection) {
      state.selection.end = { x: p.x, y: p.y };
      renderAll();
      e.preventDefault();
      return;
    }

    if (state.isResizing && e.pointerId === state.activePointerId && state.resize) {
      const shape = state.shapes.find((s) => s.id === state.resize.shapeId);
      if (shape) {
        const minW = 120;
        const minH = 80;
        const r0 = state.resize.startRect;
        const dx = p.x - state.resize.startPointer.x;
        const dy = p.y - state.resize.startPointer.y;

        let x = r0.x;
        let y = r0.y;
        let w = r0.w;
        let h = r0.h;

        if (state.resize.corner === 'br') {
          w = Math.max(minW, r0.w + dx);
          h = Math.max(minH, r0.h + dy);
        } else if (state.resize.corner === 'tr') {
          w = Math.max(minW, r0.w + dx);
          h = Math.max(minH, r0.h - dy);
          y = r0.y + (r0.h - h);
        } else if (state.resize.corner === 'bl') {
          w = Math.max(minW, r0.w - dx);
          h = Math.max(minH, r0.h + dy);
          x = r0.x + (r0.w - w);
        } else {
          w = Math.max(minW, r0.w - dx);
          h = Math.max(minH, r0.h - dy);
          x = r0.x + (r0.w - w);
          y = r0.y + (r0.h - h);
        }

        shape.x = x;
        shape.y = y;
        shape.w = w;
        shape.h = h;

        syncAttachedCommentsForTarget(shape);

        renderAll();
        updateShapeEditorPosition();
      }
      e.preventDefault();
      return;
    }

    if (state.isLinking && e.pointerId === state.activePointerId && state.linkDraft) {
      const handleHit = hitTestHandle(p);
      if (handleHit && handleHit.shape.id !== state.linkDraft.from.shapeId) {
        state.linkDraft.toPoint = getShapeAnchor(handleHit.shape, handleHit.side);
      } else {
        state.linkDraft.toPoint = { x: p.x, y: p.y };
      }
      renderAll();
      e.preventDefault();
      return;
    }

    if (state.isDraggingShape && e.pointerId === state.activePointerId && state.drag) {
      const shape = state.shapes.find((s) => s.id === state.drag.shapeId);
      if (shape) {
        shape.x = state.drag.startShape.x + (p.x - state.drag.startPointer.x);
        shape.y = state.drag.startShape.y + (p.y - state.drag.startPointer.y);

        if (shape.type === 'text') {
          shape.attachedTo = null;
          shape.attachedOffset = null;
        }

        setTrashActive(isShapeOverTrash(shape));
        renderAll();
        updateShapeEditorPosition();
      }
      e.preventDefault();
      return;
    }

    if (state.isDrawing && e.pointerId === state.activePointerId) {
      extendStroke(p);
      e.preventDefault();
      return;
    }

    const resizeHit = hitTestResizeHandle(p);
    const handleHit = hitTestHandle(p);
    const hit = hitTestShape(p);
    const hoverLinkEndHit = !resizeHit && !handleHit && !hit ? hitTestAnyLinkEndpoint(p) : null;
    const hoverLinkHit = !resizeHit && !handleHit && !hit && !hoverLinkEndHit ? hitTestLink(p) : null;

    const sel = getSelectionRect();
    const isOverSelection = Boolean(sel && pointInRect(p, sel));

    const nextHoverShapeId = hit ? hit.id : null;
    const nextHoverHandle = handleHit;
    const nextHoverResize = resizeHit;
    const nextHoverLinkId = hoverLinkEndHit ? hoverLinkEndHit.link.id : hoverLinkHit ? hoverLinkHit.id : null;
    const nextHoverLinkEnd = hoverLinkEndHit ? hoverLinkEndHit.end : null;
    const didHoverChange =
      nextHoverShapeId !== state.hoverShapeId ||
      nextHoverHandle?.shape?.id !== state.hoverHandle?.shape?.id ||
      nextHoverHandle?.side !== state.hoverHandle?.side ||
      nextHoverResize?.shape?.id !== state.hoverResize?.shape?.id ||
      nextHoverResize?.corner !== state.hoverResize?.corner ||
      nextHoverLinkId !== state.hoverLinkId ||
      nextHoverLinkEnd !== state.hoverLinkEnd;

    state.hoverShapeId = nextHoverShapeId;
    state.hoverHandle = nextHoverHandle;
    state.hoverResize = nextHoverResize;
    state.hoverLinkId = nextHoverLinkId;
    state.hoverLinkEnd = nextHoverLinkEnd;

    if (state.mode === 'hand') {
      setCursorMode('hand');
    } else if (nextHoverLinkId) {
      setCursorMode('hand');
    } else if (isOverSelection) {
      setCursorMode('hand');
    } else if (handleHit || hit) {
      setCursorMode('hand');
    } else {
      setCursorMode(null);
    }

    if (didHoverChange) renderAll();
  });

  function stopPointer(e) {
    if (e.pointerId !== state.activePointerId) return;

    const wasDrawing = state.isDrawing;
    const wasDragging = state.isDraggingShape;
    const wasPanning = state.isPanning;
    const wasLinking = state.isLinking;
    const dragSnapshot = state.drag;
    const wasResizing = state.isResizing;
    const resizeSnapshot = state.resize;
    const wasSelecting = state.isSelecting;
    const wasMovingSelection = state.isMovingSelection;
    const selectionMoveSnapshot = state.selectionMove;
    const wasRelinking = state.isRelinking;
    const relinkSnapshot = state.relinkDraft;

    state.isDrawing = false;
    state.isDraggingShape = false;
    state.isPanning = false;
    state.isResizing = false;
    state.isLinking = false;
    state.isSelecting = false;
    state.isMovingSelection = false;
    state.isRelinking = false;
    state.drag = null;
    state.pan = null;
    state.resize = null;
    state.selectionMove = null;
    state.relinkDraft = null;
    state.activePointerId = null;

    try {
      canvas.releasePointerCapture(e.pointerId);
    } catch {
      // ignore
    }

    let didTrash = false;
    if (wasDragging && state.activeShapeId) {
      const shape = state.shapes.find((s) => s.id === state.activeShapeId);
      if (shape && isShapeOverTrash(shape)) {
        if (state.editingShapeId === state.activeShapeId) hideShapeEditor(false);
        state.shapes = state.shapes.filter((s) => s.id !== state.activeShapeId);
        state.links = state.links.filter((l) => l?.from?.shapeId !== state.activeShapeId && l?.to?.shapeId !== state.activeShapeId);
        state.activeShapeId = null;
        didTrash = true;
        pushHistory();
      }
    }

    if (wasLinking && state.linkDraft) {
      const p = getPointFromEvent(e);
      const handleHit = hitTestHandle(p);
      if (handleHit && handleHit.shape.id !== state.linkDraft.from.shapeId) {
        const link = {
          id: crypto.randomUUID(),
          from: { shapeId: state.linkDraft.from.shapeId, side: state.linkDraft.from.side },
          to: { shapeId: handleHit.shape.id, side: handleHit.side }
        };
        state.links.push(link);
        pushHistory();
      }
      state.linkDraft = null;
    }

    if (wasRelinking && relinkSnapshot) {
      const p = getPointFromEvent(e);
      const handleHit = hitTestHandle(p);
      const link = state.links.find((l) => l.id === relinkSnapshot.linkId);
      if (link && handleHit) {
        if (relinkSnapshot.end === 'from') {
          link.from = { shapeId: handleHit.shape.id, side: handleHit.side };
        } else {
          link.to = { shapeId: handleHit.shape.id, side: handleHit.side };
        }
        pushHistory();
      }
      renderAll();
    }

    if (wasSelecting && state.selection) {
      const sel = normalizeRect(state.selection.start, state.selection.end);
      const min = 6;
      if (sel.w < min || sel.h < min) {
        state.selection = null;
      } else {
        state.selection = { start: { x: sel.x, y: sel.y }, end: { x: sel.x + sel.w, y: sel.y + sel.h } };
      }
      renderAll();
      updateSelectionAnimation();
    }

    if (wasMovingSelection && selectionMoveSnapshot) {
      setCursorMode('hand');
      const p = getPointFromEvent(e);
      const dx = p.x - selectionMoveSnapshot.startPointer.x;
      const dy = p.y - selectionMoveSnapshot.startPointer.y;
      if (dx !== 0 || dy !== 0) {
        pushHistory();
      }
      renderAll();
    }

    setTrashActive(false);

    if (wasDrawing) endStroke();
    if (wasPanning) {
      setCursorMode(state.mode === 'hand' ? 'hand' : null);
      e.preventDefault();
      return;
    }
    if (wasResizing && resizeSnapshot) {
      const shape = state.shapes.find((s) => s.id === resizeSnapshot.shapeId);
      if (
        shape &&
        (shape.x !== resizeSnapshot.startRect.x ||
          shape.y !== resizeSnapshot.startRect.y ||
          shape.w !== resizeSnapshot.startRect.w ||
          shape.h !== resizeSnapshot.startRect.h)
      ) {
        pushHistory();
      }
      renderAll();
    }

    if (wasDragging || wasLinking) {
      if (wasDragging && !didTrash && dragSnapshot) {
        const shape = state.shapes.find((s) => s.id === dragSnapshot.shapeId);
        if (shape && (shape.x !== dragSnapshot.startShape.x || shape.y !== dragSnapshot.startShape.y)) {
          pushHistory();
        }
      }
      renderAll();
    }

    if (!didTrash) {
      const p = getPointFromEvent(e);
      const handleHit = hitTestHandle(p);
      if (handleHit) {
        setCursorMode('hand');
        e.preventDefault();
        return;
      }
      const hit = hitTestShape(p);
      if (hit) {
        setCursorMode('hand');
      } else {
        setCursorMode(null);
      }
    } else {
      setCursorMode(null);
    }
    e.preventDefault();
  }

  canvas.addEventListener('pointerup', stopPointer);
  canvas.addEventListener('pointercancel', stopPointer);

  window.addEventListener('resize', () => {
    // Note: resizing clears the bitmap; in future we can re-render from state.strokes.
    resizeCanvas();
    if (state.view.fitMode) fitViewToWindow();
    renderAll();
    updateShapeEditorPosition();
    updateTextEditorPosition();
  });

  resizeCanvas();
  updateModeUi();

  loadLastExportFilename().catch(() => {
    // ignore
  });

  loadLastProjectFilename().catch(() => {
    // ignore
  });

  setSettingsOpen(false);

  pushHistory();
  lastAutosavedRevision = revision;

  if (autosaveIntervalId) clearInterval(autosaveIntervalId);
  autosaveIntervalId = setInterval(() => {
    runAutosaveIfNeeded().catch(() => {
      // ignore
    });
  }, 20000);
  ensureCurrentProjectLoaded().catch(() => {
    // ignore
  });

  Promise.resolve()
    .then(() => {
      if (state.view.fitMode) fitViewToWindow();
      updateZoomUi();
      renderAll();
      updateShapeEditorPosition();
      updateTextEditorPosition();
    })
    .catch(() => {
      // ignore
    });

  window.addEventListener('keydown', (e) => {
    const isUndo = (e.metaKey || e.ctrlKey) && !e.shiftKey && (e.key === 'z' || e.key === 'Z');
    if (!isUndo) return;
    if (shapeEditorEl && document.activeElement === shapeEditorEl) return;
    if (textEditorEl && document.activeElement === textEditorEl) return;
    undoLastAction();
    e.preventDefault();
  });

  window.addEventListener('keydown', (e) => {
    const isMeta = e.metaKey || e.ctrlKey;
    if (!isMeta || e.shiftKey) return;
    if (shapeEditorEl && document.activeElement === shapeEditorEl) return;
    if (textEditorEl && document.activeElement === textEditorEl) return;

    const isCopy = e.key === 'c' || e.key === 'C';
    const isPaste = e.key === 'v' || e.key === 'V';
    if (!isCopy && !isPaste) return;

    if (isCopy) {
      const shapes = getSelectedShapesForClipboard();
      if (shapes.length === 0) return;
      const shapeIds = new Set(shapes.map((s) => s.id));
      const links = state.links.filter((l) => shapeIds.has(l?.from?.shapeId) && shapeIds.has(l?.to?.shapeId));
      state.clipboard = {
        shapes: deepClone(shapes),
        links: deepClone(links)
      };
      e.preventDefault();
      return;
    }

    if (isPaste) {
      const clip = state.clipboard;
      if (!clip || !Array.isArray(clip.shapes) || clip.shapes.length === 0) return;

      hideShapeEditor(true);
      hideTextEditor(true);

      const idMap = new Map();
      const dx = 20;
      const dy = 20;

      const nextShapes = [];
      for (const s of clip.shapes) {
        const nextId = crypto.randomUUID();
        idMap.set(s.id, nextId);
        const ns = deepClone(s);
        ns.id = nextId;
        ns.x = (ns.x || 0) + dx;
        ns.y = (ns.y || 0) + dy;
        nextShapes.push(ns);
      }

      const nextLinks = [];
      for (const l of clip.links || []) {
        const fromId = idMap.get(l?.from?.shapeId);
        const toId = idMap.get(l?.to?.shapeId);
        if (!fromId || !toId) continue;
        nextLinks.push({
          id: crypto.randomUUID(),
          from: { shapeId: fromId, side: l.from.side },
          to: { shapeId: toId, side: l.to.side }
        });
      }

      state.shapes.push(...nextShapes);
      state.links.push(...nextLinks);
      let minX = Infinity;
      let minY = Infinity;
      let maxX = -Infinity;
      let maxY = -Infinity;
      for (const s of nextShapes) {
        if (!s) continue;
        minX = Math.min(minX, s.x);
        minY = Math.min(minY, s.y);
        maxX = Math.max(maxX, s.x + s.w);
        maxY = Math.max(maxY, s.y + s.h);
      }

      if (Number.isFinite(minX) && Number.isFinite(minY) && Number.isFinite(maxX) && Number.isFinite(maxY)) {
        state.selection = {
          start: { x: minX, y: minY },
          end: { x: maxX, y: maxY }
        };
      } else {
        state.selection = null;
      }
      updateSelectionAnimation();
      state.activeShapeId = nextShapes[nextShapes.length - 1].id;
      state.activeLinkId = null;
      renderAll();
      pushHistory();
      e.preventDefault();
    }
  });

  window.addEventListener('keydown', (e) => {
    if (e.key !== 'Escape') return;
    if (shapeEditorEl && document.activeElement === shapeEditorEl) return;
    if (textEditorEl && document.activeElement === textEditorEl) return;
    if (!state.selection && !state.isSelecting && !state.isMovingSelection) return;

    state.isSelecting = false;
    state.isMovingSelection = false;
    state.selectionMove = null;
    state.selection = null;
    state.selectionDashOffset = 0;
    updateSelectionAnimation();
    renderAll();
    e.preventDefault();
  });

  window.addEventListener('keydown', (e) => {
    const isDelete = e.key === 'Backspace' || e.key === 'Delete';
    if (!isDelete) return;
    if (shapeEditorEl && document.activeElement === shapeEditorEl) return;
    if (textEditorEl && document.activeElement === textEditorEl) return;

    if (state.selection) {
      hideShapeEditor(true);

      const sel = normalizeRect(state.selection.start, state.selection.end);

      const removedShapeIds = new Set();
      const nextShapes = [];
      for (const shape of state.shapes) {
        const r = { x: shape.x, y: shape.y, w: shape.w, h: shape.h };
        if (rectContainsRect(sel, r)) {
          removedShapeIds.add(shape.id);
        } else {
          nextShapes.push(shape);
        }
      }

      const nextStrokes = [];
      for (const stroke of state.strokes) {
        const pts = stroke?.points || [];
        const anyInside = pts.some((pt) => pointInRect(pt, sel));
        if (!anyInside) nextStrokes.push(stroke);
      }

      const nextLinks = state.links.filter((l) => !removedShapeIds.has(l?.from?.shapeId) && !removedShapeIds.has(l?.to?.shapeId));

      const didChange =
        nextShapes.length !== state.shapes.length || nextStrokes.length !== state.strokes.length || nextLinks.length !== state.links.length;
      if (!didChange) {
        state.selection = null;
        updateSelectionAnimation();
        renderAll();
        e.preventDefault();
        return;
      }

      state.shapes = nextShapes;
      state.strokes = nextStrokes;
      state.links = nextLinks;
      state.selection = null;
      updateSelectionAnimation();
      renderAll();
      pushHistory();
      e.preventDefault();
      return;
    }

    if (state.activeLinkId) {
      const beforeLen = state.links.length;
      state.links = state.links.filter((l) => l.id !== state.activeLinkId);
      if (state.links.length !== beforeLen) {
        state.activeLinkId = null;
        renderAll();
        pushHistory();
      }
      e.preventDefault();
      return;
    }

    if (state.activeShapeId) {
      hideShapeEditor(true);

      const id = state.activeShapeId;
      state.shapes = state.shapes.filter((s) => s.id !== id && s.attachedTo !== id);
      state.links = state.links.filter((l) => l?.from?.shapeId !== id && l?.to?.shapeId !== id);
      state.activeShapeId = null;
      renderAll();
      pushHistory();
      e.preventDefault();
    }
  });

  if (shapeEditorEl) {
    shapeEditorEl.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') {
        hideShapeEditor(true);
        e.preventDefault();
      }
      if (e.key === 'Escape') {
        hideShapeEditor(false);
        e.preventDefault();
      }
    });
    shapeEditorEl.addEventListener('blur', () => {
      hideShapeEditor(true);
    });
  }

  if (textEditorEl) {
    textEditorEl.addEventListener('keydown', (e) => {
      const isMeta = e.metaKey || e.ctrlKey;
      if (isMeta && !e.shiftKey && (e.key === 'b' || e.key === 'B')) {
        const start = textEditorEl.selectionStart || 0;
        const end = textEditorEl.selectionEnd || 0;
        const res = toggleBoldInText(textEditorEl.value || '', start, end);
        textEditorEl.value = res.text;
        try {
          textEditorEl.setSelectionRange(res.start, res.end);
        } catch {
          // ignore
        }
        e.preventDefault();
        return;
      }

      if (isMeta && !e.shiftKey && (e.key === 'i' || e.key === 'I')) {
        const start = textEditorEl.selectionStart || 0;
        const end = textEditorEl.selectionEnd || 0;
        const res = toggleBulletsForSelection(textEditorEl.value || '', start, end);
        textEditorEl.value = res.text;
        try {
          textEditorEl.setSelectionRange(res.start, res.end);
        } catch {
          // ignore
        }
        e.preventDefault();
        return;
      }

      if (e.key === 'Escape') {
        hideTextEditor(true);
        e.preventDefault();
      }
    });
    textEditorEl.addEventListener('blur', () => {
      hideTextEditor(true);
    });
  }

  window.__snapshape = {
    getStrokes: () => JSON.parse(JSON.stringify(state.strokes)),
    clear: clearAll,
    setTool
  };
})();
