import { useEffect, useRef, useState } from 'react';
import Thumb from './Thumb.jsx';

function formatPrice(value) {
  if (typeof value !== 'number' || !Number.isFinite(value)) return '';
  return `${value.toLocaleString('it-IT', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} €`;
}

export default function PreviewScreen({ item, fields, onEdit, onBack }) {
  const images = item?.images ?? [];
  const galleryRef = useRef(null);
  const [index, setIndex] = useState(0);

  useEffect(() => {
    setIndex(0);
    if (galleryRef.current) galleryRef.current.scrollLeft = 0;
  }, [item?.id]);

  if (!item) return null;

  function goTo(target) {
    const next = Math.max(0, Math.min(images.length - 1, target));
    const gallery = galleryRef.current;
    if (gallery) {
      gallery.scrollTo({ left: next * gallery.clientWidth, behavior: 'auto' });
    }
    setIndex(next);
  }

  function handleScroll() {
    const gallery = galleryRef.current;
    if (!gallery || !gallery.clientWidth) return;
    const next = Math.round(gallery.scrollLeft / gallery.clientWidth);
    setIndex(Math.max(0, Math.min(images.length - 1, next)));
  }

  const filledFields = fields.map((field) => ({
    id: field.id,
    label: field.label,
    value: String(item.extras?.[field.id] ?? '').trim(),
  }));
  const price = formatPrice(item.prezzo);

  return (
    <div className="app">
      <header className="topbar">
        <button type="button" className="btn ghost" onClick={onBack}>
          ‹ Indietro
        </button>
        <span className="topbar-title">Oggetto #{item.id}</span>
        <button type="button" className="btn ghost" onClick={onEdit}>
          Modifica
        </button>
      </header>

      <main className="content">
        {images.length > 0 ? (
          <div className="gallery-wrap">
            <div className="gallery" ref={galleryRef} onScroll={handleScroll}>
              {images.map((image) => (
                <div className="gallery-item" key={image.id}>
                  <Thumb blob={image.full} alt={item.nome || `Foto di #${item.id}`} eager />
                </div>
              ))}
            </div>
            {images.length > 1 && (
              <>
                <button
                  type="button"
                  className="gallery-nav prev"
                  onClick={() => goTo(index - 1)}
                  disabled={index === 0}
                  aria-label="Foto precedente"
                >
                  ‹
                </button>
                <button
                  type="button"
                  className="gallery-nav next"
                  onClick={() => goTo(index + 1)}
                  disabled={index === images.length - 1}
                  aria-label="Foto successiva"
                >
                  ›
                </button>
                <span className="gallery-counter">
                  {index + 1} / {images.length}
                </span>
              </>
            )}
          </div>
        ) : (
          <div className="hero-empty">Nessuna foto</div>
        )}

        <h1 className="preview-title">{item.nome || 'Senza nome'}</h1>
        <div className="preview-meta">
          <span className="chip plain">#{item.id}</span>
          {item.anno && <span className="chip">Anno {item.anno}</span>}
          {price && <span className="chip">Prezzo {price}</span>}
        </div>

        {item.descrizione && (
          <section className="card-section">
            <h2>Descrizione</h2>
            <p className="preview-text">{item.descrizione}</p>
          </section>
        )}

        {filledFields.length > 0 && (
          <section className="card-section">
            <h2>Campi aggiuntivi</h2>
            <dl className="facts">
              {filledFields.map((field) => (
                <div key={field.id}>
                  <dt>{field.label}</dt>
                  <dd>{field.value || '—'}</dd>
                </div>
              ))}
            </dl>
          </section>
        )}

        <div className="actions">
          <button type="button" className="btn primary wide" onClick={onEdit}>
            Modifica oggetto
          </button>
        </div>
      </main>
    </div>
  );
}
