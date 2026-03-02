(() => {
  const ROOT_ID = 'snapshape-root';
  if (document.getElementById(ROOT_ID)) return;

  const root = document.createElement('div');
  root.id = ROOT_ID;

  const toolbar = document.createElement('div');
  toolbar.id = 'snapshape-toolbar';

  const penBtn = document.createElement('button');
  penBtn.className = 'snapshape-btn';
  penBtn.type = 'button';
  penBtn.textContent = 'Pen';
  penBtn.setAttribute('aria-pressed', 'true');

  const eraserBtn = document.createElement('button');
  eraserBtn.className = 'snapshape-btn';
  eraserBtn.type = 'button';
  eraserBtn.textContent = 'Eraser';
  eraserBtn.setAttribute('aria-pressed', 'false');

  const clearBtn = document.createElement('button');
  clearBtn.className = 'snapshape-btn';
  clearBtn.type = 'button';
  clearBtn.textContent = 'Clear';

  toolbar.appendChild(penBtn);
  toolbar.appendChild(eraserBtn);
  toolbar.appendChild(clearBtn);

  const canvas = document.createElement('canvas');
  canvas.id = 'snapshape-canvas';

  root.appendChild(toolbar);
  root.appendChild(canvas);
  document.documentElement.appendChild(root);

  const ctx = canvas.getContext('2d', { willReadFrequently: false });
  if (!ctx) return;

  const state = {
    tool: 'pen',
    isDrawing: false,
    activePointerId: null,
    strokes: [],
    currentStroke: null,
    pen: { color: '#ff3b30', width: 3 },
    eraser: { width: 16 }
  };

  function resizeCanvas() {
    const dpr = window.devicePixelRatio || 1;
    canvas.width = Math.floor(window.innerWidth * dpr);
    canvas.height = Math.floor(window.innerHeight * dpr);
    canvas.style.width = `${window.innerWidth}px`;
    canvas.style.height = `${window.innerHeight}px`;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  }

  function setTool(nextTool) {
    state.tool = nextTool;
    penBtn.setAttribute('aria-pressed', String(nextTool === 'pen'));
    eraserBtn.setAttribute('aria-pressed', String(nextTool === 'eraser'));
  }

  function getPointFromEvent(e) {
    return {
      x: e.clientX,
      y: e.clientY,
      t: Date.now()
    };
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
  }

  function clearAll() {
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    state.strokes = [];
    state.currentStroke = null;
  }

  penBtn.addEventListener('click', () => setTool('pen'));
  eraserBtn.addEventListener('click', () => setTool('eraser'));
  clearBtn.addEventListener('click', clearAll);

  canvas.addEventListener('pointerdown', (e) => {
    if (state.isDrawing) return;
    state.isDrawing = true;
    state.activePointerId = e.pointerId;
    canvas.setPointerCapture(e.pointerId);

    beginStroke(getPointFromEvent(e));
    e.preventDefault();
  });

  canvas.addEventListener('pointermove', (e) => {
    if (!state.isDrawing || e.pointerId !== state.activePointerId) return;
    extendStroke(getPointFromEvent(e));
    e.preventDefault();
  });

  function stopPointer(e) {
    if (!state.isDrawing || e.pointerId !== state.activePointerId) return;

    state.isDrawing = false;
    state.activePointerId = null;

    try {
      canvas.releasePointerCapture(e.pointerId);
    } catch {
      // ignore
    }

    endStroke();
    e.preventDefault();
  }

  canvas.addEventListener('pointerup', stopPointer);
  canvas.addEventListener('pointercancel', stopPointer);
  canvas.addEventListener('pointerleave', stopPointer);

  window.addEventListener('resize', () => {
    // Note: resizing clears the bitmap; in future we can re-render from state.strokes.
    resizeCanvas();
  });

  resizeCanvas();

  // Expose a minimal API for future Gemini integration (serialize strokes)
  window.__snapshape = {
    getStrokes: () => JSON.parse(JSON.stringify(state.strokes)),
    clear: clearAll,
    setTool
  };
})();
