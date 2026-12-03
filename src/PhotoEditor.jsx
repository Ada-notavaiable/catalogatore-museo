import { useEffect, useRef, useState } from 'react';
import { loadBitmap } from './images.js';

const PREVIEW_MAX = 1400; // lato massimo dell'anteprima (per non pesare sul telefono)
const EDIT_MAX = 2560; // lato massimo su cui si applica il ritaglio della foto
const MIN_CROP = 0.08; // ritaglio minimo della foto (8% del lato)

function canvasToJpeg(canvas, quality) {
  return new Promise((resolve, reject) => {
    canvas.toBlob(
      (blob) => (blob ? resolve(blob) : reject(new Error('Impossibile preparare la foto.'))),
      'image/jpeg',
      quality
    );
  });
}

/** Quadrato più grande possibile dentro il riquadro, in frazioni dell'immagine. */
function squareInside(rect, imageWidth, imageHeight) {
  const width = rect.w * imageWidth;
  const height = rect.h * imageHeight;
  const side = Math.max(1, Math.min(width, height));
  return {
    x: (rect.x * imageWidth + (width - side) / 2) / imageWidth,
    y: (rect.y * imageHeight + (height - side) / 2) / imageHeight,
    w: side / imageWidth,
    h: side / imageHeight,
  };
}

/** Riduce il quadrato perché stia dentro `bounds`, restando quadrato. */
function fitSquareInside(rect, bounds, imageWidth, imageHeight) {
  const r = {
    x: rect.x * imageWidth,
    y: rect.y * imageHeight,
    w: rect.w * imageWidth,
    h: rect.h * imageHeight,
  };
  const b = {
    x: bounds.x * imageWidth,
    y: bounds.y * imageHeight,
    w: bounds.w * imageWidth,
    h: bounds.h * imageHeight,
  };
  const left = Math.max(b.x, r.x);
  const top = Math.max(b.y, r.y);
  const right = Math.min(b.x + b.w, r.x + r.w);
  const bottom = Math.min(b.y + b.h, r.y + r.h);
  const side = Math.max(1, Math.min(right - left, bottom - top));
  const centerX = (left + right) / 2;
  const centerY = (top + bottom) / 2;
  const x = Math.min(Math.max(left, centerX - side / 2), right - side);
  const y = Math.min(Math.max(top, centerY - side / 2), bottom - side);
  return {
    x: x / imageWidth,
    y: y / imageHeight,
    w: side / imageWidth,
    h: side / imageHeight,
  };
}

/** Rende quadrato il riquadro, ancorandolo all'angolo che si sta trascinando. */
function makeSquare(rect, mode, imageWidth, imageHeight) {
  const side = Math.min(rect.w * imageWidth, rect.h * imageHeight);
  const width = side / imageWidth;
  const height = side / imageHeight;
  const x = mode.includes('w') ? rect.x + rect.w - width : rect.x;
  const y = mode.includes('n') ? rect.y + rect.h - height : rect.y;
  return {
    x: Math.max(0, Math.min(1 - width, x)),
    y: Math.max(0, Math.min(1 - height, y)),
    w: width,
    h: height,
  };
}

/** Sposta o ridimensiona il riquadro trascinato, senza uscire da `bounds`. */
function resizeRect(drag, dx, dy, bounds) {
  const origin = drag.origin;
  const limit = bounds || { x: 0, y: 0, w: 1, h: 1 };
  const minSize = Math.min(MIN_CROP, limit.w, limit.h);

  if (drag.mode === 'move') {
    return {
      x: Math.min(limit.x + limit.w - origin.w, Math.max(limit.x, origin.x + dx)),
      y: Math.min(limit.y + limit.h - origin.h, Math.max(limit.y, origin.y + dy)),
      w: origin.w,
      h: origin.h,
    };
  }

  let left = origin.x;
  let top = origin.y;
  let right = origin.x + origin.w;
  let bottom = origin.y + origin.h;
  if (drag.mode.includes('w')) left = Math.min(right - minSize, Math.max(limit.x, origin.x + dx));
  if (drag.mode.includes('e')) {
    right = Math.max(left + minSize, Math.min(limit.x + limit.w, origin.x + origin.w + dx));
  }
  if (drag.mode.includes('n')) top = Math.min(bottom - minSize, Math.max(limit.y, origin.y + dy));
  if (drag.mode.includes('s')) {
    bottom = Math.max(top + minSize, Math.min(limit.y + limit.h, origin.y + origin.h + dy));
  }
  return { x: left, y: top, w: right - left, h: bottom - top };
}

export default function PhotoEditor({ file, onCancel, onSave }) {
  const [bitmap, setBitmap] = useState(null);
  const [rotation, setRotation] = useState(0);
  const [crop, setCrop] = useState({ x: 0, y: 0, w: 1, h: 1 });
  const [square, setSquare] = useState(null);
  // 'thumb' = miniatura quadrata (predefinita), 'photo' = ritaglia la foto salvata
  const [mode, setMode] = useState('thumb');
  // In modalità foto il ritaglio parte quadrato; si può disattivare per ritagliare a piacere.
  const [squareCrop, setSquareCrop] = useState(true);
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);

  const canvasRef = useRef(null);
  const stageRef = useRef(null);
  const dragRef = useRef(null);

  useEffect(() => {
    let alive = true;
    let loaded = null;
    (async () => {
      try {
        const image = await loadBitmap(file);
        loaded = image;
        if (!alive) {
          image.close?.();
          return;
        }
        setBitmap(image);
      } catch {
        if (alive) setError('Non riesco ad aprire questa foto.');
      }
    })();
    return () => {
      alive = false;
      loaded?.close?.();
    };
  }, [file]);

  useEffect(() => {
    document.body.style.overflow = 'hidden';
    return () => {
      document.body.style.overflow = '';
    };
  }, []);

  const straight = rotation % 180 === 0;
  const rotatedWidth = bitmap ? (straight ? bitmap.width : bitmap.height) : 0;
  const rotatedHeight = bitmap ? (straight ? bitmap.height : bitmap.width) : 0;

  // Il quadrato della miniatura parte come il più grande quadrato centrale.
  useEffect(() => {
    if (!bitmap) return;
    setSquare(squareInside({ x: 0, y: 0, w: 1, h: 1 }, rotatedWidth, rotatedHeight));
  }, [bitmap, rotation, rotatedWidth, rotatedHeight]);

  // Anteprima: l'immagine ruotata viene disegnata su un canvas che mantiene le proporzioni.
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!bitmap || !canvas || !rotatedWidth || !rotatedHeight) return;
    const scale = Math.min(1, PREVIEW_MAX / Math.max(rotatedWidth, rotatedHeight));
    canvas.width = Math.max(1, Math.round(rotatedWidth * scale));
    canvas.height = Math.max(1, Math.round(rotatedHeight * scale));
    const ctx = canvas.getContext('2d');
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.save();
    ctx.translate(canvas.width / 2, canvas.height / 2);
    ctx.rotate((rotation * Math.PI) / 180);
    const width = bitmap.width * scale;
    const height = bitmap.height * scale;
    ctx.drawImage(bitmap, -width / 2, -height / 2, width, height);
    ctx.restore();
  }, [bitmap, rotation, rotatedWidth, rotatedHeight]);

  function pointToFraction(event) {
    const rect = canvasRef.current.getBoundingClientRect();
    return {
      x: Math.min(1, Math.max(0, (event.clientX - rect.left) / rect.width)),
      y: Math.min(1, Math.max(0, (event.clientY - rect.top) / rect.height)),
    };
  }

  function startDrag(target, mode, event) {
    if (!bitmap || saving) return;
    event.preventDefault();
    event.stopPropagation();
    try {
      stageRef.current?.setPointerCapture?.(event.pointerId);
    } catch {
      // alcuni browser rifiutano la cattura su puntatori non attivi: il trascinamento funziona lo stesso
    }
    dragRef.current = {
      target,
      mode,
      start: pointToFraction(event),
      origin: target === 'crop' ? { ...crop } : { ...(square || crop) },
    };
  }

  function endDrag() {
    dragRef.current = null;
  }

  function handlePointerMove(event) {
    const drag = dragRef.current;
    if (!drag) return;
    event.preventDefault();
    const point = pointToFraction(event);
    const dx = point.x - drag.start.x;
    const dy = point.y - drag.start.y;

    if (drag.target === 'crop') {
      const resized = resizeRect(drag, dx, dy, null);
      const next = squareCrop
        ? makeSquare(resized, drag.mode, rotatedWidth, rotatedHeight)
        : resized;
      setCrop(next);
      setSquare((current) =>
        current ? fitSquareInside(current, next, rotatedWidth, rotatedHeight) : current
      );
      return;
    }

    setSquare(fitSquareInside(resizeRect(drag, dx, dy, crop), crop, rotatedWidth, rotatedHeight));
  }

  function rotate(delta) {
    const next = (rotation + delta + 360) % 360;
    const straightNext = next % 180 === 0;
    const nextWidth = bitmap ? (straightNext ? bitmap.width : bitmap.height) : 0;
    const nextHeight = bitmap ? (straightNext ? bitmap.height : bitmap.width) : 0;
    setRotation(next);
    setCrop(
      squareCrop && mode === 'photo'
        ? squareInside({ x: 0, y: 0, w: 1, h: 1 }, nextWidth, nextHeight)
        : { x: 0, y: 0, w: 1, h: 1 }
    );
  }

  /** Cambia modalità: entrando nel ritaglio foto, il riquadro parte quadrato. */
  function selectMode(next) {
    if (next === 'photo' && squareCrop) {
      setCrop((current) => squareInside(current, rotatedWidth, rotatedHeight));
    }
    setMode(next);
  }

  function toggleSquareCrop() {
    if (!squareCrop) setCrop((current) => squareInside(current, rotatedWidth, rotatedHeight));
    setSquareCrop(!squareCrop);
  }

  /** Riporta il tratteggio al quadrato più grande dentro l'inquadratura attuale. */
  function alignSquare() {
    if (!bitmap) return;
    setSquare(squareInside(crop, rotatedWidth, rotatedHeight));
  }

  async function handleSave() {
    if (!bitmap || saving) return;
    setSaving(true);
    setError('');
    try {
      // 1. immagine ruotata, ridotta a EDIT_MAX per non occupare troppa memoria
      const rotScale = Math.min(1, EDIT_MAX / Math.max(rotatedWidth, rotatedHeight));
      const width = Math.max(1, Math.round(rotatedWidth * rotScale));
      const height = Math.max(1, Math.round(rotatedHeight * rotScale));
      const rotated = document.createElement('canvas');
      rotated.width = width;
      rotated.height = height;
      const rotatedCtx = rotated.getContext('2d');
      rotatedCtx.fillStyle = '#ffffff';
      rotatedCtx.fillRect(0, 0, width, height);
      rotatedCtx.save();
      rotatedCtx.translate(width / 2, height / 2);
      rotatedCtx.rotate((rotation * Math.PI) / 180);
      const drawWidth = bitmap.width * rotScale;
      const drawHeight = bitmap.height * rotScale;
      rotatedCtx.drawImage(bitmap, -drawWidth / 2, -drawHeight / 2, drawWidth, drawHeight);
      rotatedCtx.restore();

      // 2. la foto viene salvata intera: si ritaglia solo il riquadro scelto
      const sourceWidth = Math.max(1, Math.round(crop.w * width));
      const sourceHeight = Math.max(1, Math.round(crop.h * height));
      const sourceX = Math.min(width - sourceWidth, Math.round(crop.x * width));
      const sourceY = Math.min(height - sourceHeight, Math.round(crop.y * height));

      const outScale = Math.min(1, 1920 / Math.max(sourceWidth, sourceHeight));
      const outWidth = Math.max(1, Math.round(sourceWidth * outScale));
      const outHeight = Math.max(1, Math.round(sourceHeight * outScale));
      const output = document.createElement('canvas');
      output.width = outWidth;
      output.height = outHeight;
      const outputCtx = output.getContext('2d');
      outputCtx.fillStyle = '#ffffff';
      outputCtx.fillRect(0, 0, outWidth, outHeight);
      outputCtx.imageSmoothingEnabled = true;
      outputCtx.imageSmoothingQuality = 'high';
      outputCtx.drawImage(
        rotated,
        sourceX,
        sourceY,
        sourceWidth,
        sourceHeight,
        0,
        0,
        outWidth,
        outHeight
      );

      const blob = await canvasToJpeg(output, 0.95);

      // 3. il quadrato della miniatura, riferito alla foto salvata
      let list = null;
      if (square) {
        const relative = {
          x: (square.x - crop.x) / crop.w,
          y: (square.y - crop.y) / crop.h,
          w: square.w / crop.w,
          h: square.h / crop.h,
        };
        list = {
          x: Math.min(1, Math.max(0, relative.x)),
          y: Math.min(1, Math.max(0, relative.y)),
          w: Math.min(1, Math.max(0.02, relative.w)),
          h: Math.min(1, Math.max(0.02, relative.h)),
        };
      }

      await onSave(blob, list);
    } catch (err) {
      setError(`Non riesco a preparare la foto: ${err.message}`);
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="photo-editor" role="dialog" aria-modal="true" aria-label="Sistema la foto">
      <header className="photo-editor-bar">
        <button type="button" className="btn ghost" onClick={onCancel}>
          Annulla
        </button>
        <span className="photo-editor-title">Sistema la foto</span>
        <button type="button" className="btn primary" onClick={handleSave} disabled={!bitmap || saving}>
          {saving ? 'Preparo…' : 'Usa foto'}
        </button>
      </header>

      <div className="photo-editor-body">
        <div
          className="photo-editor-stage"
          ref={stageRef}
          onPointerMove={handlePointerMove}
          onPointerUp={endDrag}
          onPointerCancel={endDrag}
        >
          <canvas ref={canvasRef} className="photo-editor-canvas" />
          {bitmap && (
            <div
              className={mode === 'photo' ? 'crop-box' : 'crop-box preview'}
              style={{
                left: `${crop.x * 100}%`,
                top: `${crop.y * 100}%`,
                width: `${crop.w * 100}%`,
                height: `${crop.h * 100}%`,
              }}
              onPointerDown={mode === 'photo' ? (event) => startDrag('crop', 'move', event) : undefined}
            >
              {mode === 'photo' && (
                <>
                  <span className="crop-handle nw" onPointerDown={(event) => startDrag('crop', 'nw', event)} />
                  <span className="crop-handle ne" onPointerDown={(event) => startDrag('crop', 'ne', event)} />
                  <span className="crop-handle sw" onPointerDown={(event) => startDrag('crop', 'sw', event)} />
                  <span className="crop-handle se" onPointerDown={(event) => startDrag('crop', 'se', event)} />
                </>
              )}
            </div>
          )}
          {square && (
            <div
              className={mode === 'thumb' ? 'square-guide' : 'square-guide preview'}
              aria-hidden="true"
              style={{
                left: `${square.x * 100}%`,
                top: `${square.y * 100}%`,
                width: `${square.w * 100}%`,
                height: `${square.h * 100}%`,
              }}
              onPointerDown={mode === 'thumb' ? (event) => startDrag('square', 'move', event) : undefined}
            >
              {mode === 'thumb' && (
                <>
                  <span className="guide-handle nw" onPointerDown={(event) => startDrag('square', 'nw', event)} />
                  <span className="guide-handle ne" onPointerDown={(event) => startDrag('square', 'ne', event)} />
                  <span className="guide-handle sw" onPointerDown={(event) => startDrag('square', 'sw', event)} />
                  <span className="guide-handle se" onPointerDown={(event) => startDrag('square', 'se', event)} />
                </>
              )}
            </div>
          )}
        </div>

        <div className="photo-editor-tools">
          <button
            type="button"
            className={mode === 'photo' ? 'btn primary' : 'btn secondary'}
            onClick={() => selectMode('photo')}
          >
            Ritaglia foto
          </button>
          <button
            type="button"
            className={mode === 'thumb' ? 'btn primary' : 'btn secondary'}
            onClick={() => selectMode('thumb')}
          >
            Miniatura
          </button>
        </div>
        <div className="photo-editor-tools">
          <button type="button" className="btn secondary" onClick={() => rotate(-90)}>
            ↺ Ruota
          </button>
          <button type="button" className="btn secondary" onClick={() => rotate(90)}>
            Ruota ↻
          </button>
          {mode === 'photo' ? (
            <button
              type="button"
              className={squareCrop ? 'btn primary' : 'btn secondary'}
              onClick={toggleSquareCrop}
              title={
                squareCrop
                  ? 'Disattiva il ritaglio quadrato e ritaglia a piacere'
                  : 'Riattiva il ritaglio quadrato'
              }
            >
              Quadrato
            </button>
          ) : (
            <button
              type="button"
              className="btn secondary"
              onClick={alignSquare}
              title="Riporta la miniatura quadrata al centro e alla dimensione massima"
            >
              Quadrato
            </button>
          )}
        </div>
        <p className="photo-editor-hint">
          {mode === 'photo'
            ? squareCrop
              ? 'Ritaglio quadrato attivo: trascina il riquadro o i suoi angoli. Il pulsante «Quadrato» lo disattiva e ti lascia ritagliare a piacere.'
              : 'Ritaglio libero: trascina gli angoli per tagliare i bordi. «Quadrato» riattiva il ritaglio quadrato.'
            : 'Il tratteggio è la miniatura quadrata della lista: spostalo o ridimensionalo dagli angoli; la foto viene salvata intera.'}
        </p>
        {error && <p className="error">{error}</p>}
      </div>
    </div>
  );
}
