import { useEffect, useRef, useState } from 'react';
import { loadBitmap } from './images.js';

const PREVIEW_MAX = 1400; // lato massimo dell'anteprima (per non pesare sul telefono)
const EDIT_MAX = 2560; // lato massimo su cui si applica il ritaglio
const MIN_CROP = 0.08; // ritaglio minimo (8% del lato)

function canvasToJpeg(canvas, quality) {
  return new Promise((resolve, reject) => {
    canvas.toBlob(
      (blob) => (blob ? resolve(blob) : reject(new Error('Impossibile preparare la foto.'))),
      'image/jpeg',
      quality
    );
  });
}

export default function PhotoEditor({ file, onCancel, onSave }) {
  const [bitmap, setBitmap] = useState(null);
  const [rotation, setRotation] = useState(0);
  const [crop, setCrop] = useState({ x: 0, y: 0, w: 1, h: 1 });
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

  function startDrag(mode, event) {
    if (!bitmap || saving) return;
    event.preventDefault();
    event.stopPropagation();
    try {
      stageRef.current?.setPointerCapture?.(event.pointerId);
    } catch {
      // alcuni browser rifiutano la cattura su puntatori non attivi: il trascinamento funziona lo stesso
    }
    dragRef.current = { mode, start: pointToFraction(event), origin: { ...crop } };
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
    const origin = drag.origin;

    if (drag.mode === 'move') {
      setCrop({
        x: Math.min(1 - origin.w, Math.max(0, origin.x + dx)),
        y: Math.min(1 - origin.h, Math.max(0, origin.y + dy)),
        w: origin.w,
        h: origin.h,
      });
      return;
    }

    let left = origin.x;
    let top = origin.y;
    let right = origin.x + origin.w;
    let bottom = origin.y + origin.h;
    if (drag.mode.includes('w')) left = Math.min(right - MIN_CROP, Math.max(0, origin.x + dx));
    if (drag.mode.includes('e')) right = Math.max(left + MIN_CROP, Math.min(1, origin.x + origin.w + dx));
    if (drag.mode.includes('n')) top = Math.min(bottom - MIN_CROP, Math.max(0, origin.y + dy));
    if (drag.mode.includes('s')) bottom = Math.max(top + MIN_CROP, Math.min(1, origin.y + origin.h + dy));

    setCrop({ x: left, y: top, w: right - left, h: bottom - top });
  }

  function rotate(delta) {
    setRotation((previous) => (previous + delta + 360) % 360);
    setCrop({ x: 0, y: 0, w: 1, h: 1 });
  }

  /** Ritaglia il quadrato più grande possibile dentro il riquadro attuale. */
  function applySquareCrop() {
    if (!rotatedWidth || !rotatedHeight) return;
    const cropWidth = crop.w * rotatedWidth;
    const cropHeight = crop.h * rotatedHeight;
    const side = Math.min(cropWidth, cropHeight);
    const left = crop.x * rotatedWidth + (cropWidth - side) / 2;
    const top = crop.y * rotatedHeight + (cropHeight - side) / 2;
    setCrop({
      x: left / rotatedWidth,
      y: top / rotatedHeight,
      w: side / rotatedWidth,
      h: side / rotatedHeight,
    });
  }

  // La miniatura del foglio Inventario usa il quadrato centrale della foto: qui lo mostriamo.
  const squareGuide = bitmap && rotatedWidth && rotatedHeight
    ? (() => {
        const cropWidth = crop.w * rotatedWidth;
        const cropHeight = crop.h * rotatedHeight;
        const side = Math.min(cropWidth, cropHeight);
        return {
          left: ((crop.x * rotatedWidth + (cropWidth - side) / 2) / rotatedWidth) * 100,
          top: ((crop.y * rotatedHeight + (cropHeight - side) / 2) / rotatedHeight) * 100,
          width: (side / rotatedWidth) * 100,
          height: (side / rotatedHeight) * 100,
        };
      })()
    : null;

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

      // 2. ritaglio del riquadro scelto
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
      await onSave(blob);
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
              className="crop-box"
              style={{
                left: `${crop.x * 100}%`,
                top: `${crop.y * 100}%`,
                width: `${crop.w * 100}%`,
                height: `${crop.h * 100}%`,
              }}
              onPointerDown={(event) => startDrag('move', event)}
            >
              <span className="crop-handle nw" onPointerDown={(event) => startDrag('nw', event)} />
              <span className="crop-handle ne" onPointerDown={(event) => startDrag('ne', event)} />
              <span className="crop-handle sw" onPointerDown={(event) => startDrag('sw', event)} />
              <span className="crop-handle se" onPointerDown={(event) => startDrag('se', event)} />
            </div>
          )}
          {squareGuide && (
            <div
              className="square-guide"
              aria-hidden="true"
              style={{
                left: `${squareGuide.left}%`,
                top: `${squareGuide.top}%`,
                width: `${squareGuide.width}%`,
                height: `${squareGuide.height}%`,
              }}
            />
          )}
        </div>

        <div className="photo-editor-tools">
          <button type="button" className="btn secondary" onClick={() => rotate(-90)}>
            ↺ Ruota
          </button>
          <button type="button" className="btn secondary" onClick={() => rotate(90)}>
            Ruota ↻
          </button>
          <button
            type="button"
            className="btn secondary"
            onClick={applySquareCrop}
            title="Ritaglia un quadrato centrato, quello che si vede nella lista"
          >
            Quadrato
          </button>
        </div>
        <p className="photo-editor-hint">
          Trascina il riquadro per ritagliare, gli angoli per ridimensionarlo. Il tratteggio indica
          la parte che finisce nella miniatura quadrata della lista: usa «Quadrato» per inquadrare
          l&apos;oggetto senza tagliarlo.
        </p>
        {error && <p className="error">{error}</p>}
      </div>
    </div>
  );
}
