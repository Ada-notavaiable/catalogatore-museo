import { useRef, useState } from 'react';
import { prepareImage } from './images.js';
import PhotoEditor from './PhotoEditor.jsx';
import Thumb from './Thumb.jsx';

function parsePrice(raw) {
  const text = String(raw).trim();
  if (!text) return null;
  let normalized = text.replace(/[\s€]/g, '');
  if (normalized.includes(',') && normalized.includes('.')) {
    normalized = normalized.replace(/\./g, '').replace(',', '.');
  } else {
    normalized = normalized.replace(',', '.');
  }
  const value = Number(normalized);
  if (!Number.isFinite(value)) return Number.NaN;
  return Math.round(value * 100) / 100;
}

export default function EditScreen({ initial, suggestedId, fields, onSave, onDelete, onClose }) {
  const id = initial?.id ?? null;
  const [nome, setNome] = useState(initial?.nome ?? '');
  const [anno, setAnno] = useState(initial?.anno ?? '');
  const [descrizione, setDescrizione] = useState(initial?.descrizione ?? '');
  const [prezzo, setPrezzo] = useState(
    typeof initial?.prezzo === 'number' ? String(initial.prezzo).replace('.', ',') : ''
  );
  const [extras, setExtras] = useState(initial?.extras ?? {});
  const [images, setImages] = useState(initial?.images ?? []);
  const [imageBusy, setImageBusy] = useState('');
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);
  const [photoToEdit, setPhotoToEdit] = useState(null);
  const cameraInputRef = useRef(null);
  const galleryInputRef = useRef(null);

  async function addFiles(files, list = null) {
    if (!files.length) return;
    setError('');
    setImageBusy(files.length > 1 ? `Preparo ${files.length} foto…` : 'Preparo la foto…');
    try {
      const prepared = [];
      for (const file of files) {
        prepared.push(await prepareImage(file));
      }
      // Il quadrato scelto nell'editor serve solo alla miniatura della lista.
      if (list && prepared.length === 1) prepared[0].list = list;
      setImages((previous) => [...previous, ...prepared]);
    } catch (err) {
      setError(`Non riesco a leggere una delle immagini: ${err.message}`);
    } finally {
      setImageBusy('');
    }
  }

  function handleCameraFile(event) {
    const file = event.target.files && event.target.files[0];
    event.target.value = '';
    if (file) setPhotoToEdit({ file, name: file.name });
  }

  function handleGalleryFiles(event) {
    const files = Array.from(event.target.files || []);
    event.target.value = '';
    if (!files.length) return;
    // Con una sola foto si apre l'editor; con più foto si aggiungono direttamente.
    if (files.length === 1) {
      setPhotoToEdit({ file: files[0], name: files[0].name });
      return;
    }
    addFiles(files);
  }

  async function handlePhotoReady(blob, list = null) {
    const name = photoToEdit?.name || 'foto.jpg';
    setPhotoToEdit(null);
    await addFiles([new File([blob], name, { type: 'image/jpeg' })], list);
  }

  function removeImage(imageId) {
    setImages((previous) => previous.filter((image) => image.id !== imageId));
  }

  async function handleSubmit(event) {
    event.preventDefault();
    if (saving || imageBusy) return;
    if (!nome.trim()) {
      setError('Il nome dell\'oggetto è obbligatorio.');
      return;
    }
    const parsedPrice = parsePrice(prezzo);
    if (Number.isNaN(parsedPrice)) {
      setError('Il prezzo non è un numero valido (usa per esempio 1250,50).');
      return;
    }
    setError('');
    setSaving(true);
    try {
      await onSave({
        ...(id ? { id } : {}),
        nome: nome.trim(),
        anno: anno.trim(),
        descrizione: descrizione.trim(),
        prezzo: parsedPrice,
        extras,
        images,
        createdAt: initial?.createdAt ?? Date.now(),
        updatedAt: Date.now(),
      });
    } catch (err) {
      setError(`Salvataggio non riuscito: ${err.message}`);
      setSaving(false);
    }
  }

  function handleDelete() {
    const label = nome.trim() ? `«${nome.trim()}»` : `#${id}`;
    if (!window.confirm(`Eliminare l'oggetto ${label} con le sue foto? L'operazione non è reversibile.`)) {
      return;
    }
    onDelete(id);
  }

  return (
    <div className="app">
      <header className="topbar">
        <button type="button" className="btn ghost" onClick={onClose}>
          ‹ Indietro
        </button>
        <span className="topbar-title">
          {initial ? `Oggetto #${id}` : suggestedId ? `Nuovo oggetto · #${suggestedId}` : 'Nuovo oggetto'}
        </span>
        <span className="topbar-spacer" />
      </header>

      <form className="content form" onSubmit={handleSubmit}>
        <label className="field">
          <span>Nome *</span>
          <input
            value={nome}
            onChange={(event) => setNome(event.target.value)}
            autoComplete="off"
          />
        </label>

        <div className="row">
          <label className="field">
            <span>Anno</span>
            <input
              value={anno}
              onChange={(event) => setAnno(event.target.value)}
              inputMode="numeric"
              autoComplete="off"
            />
          </label>
          <label className="field">
            <span>Prezzo (€)</span>
            <input
              value={prezzo}
              onChange={(event) => setPrezzo(event.target.value)}
              inputMode="decimal"
              autoComplete="off"
            />
          </label>
        </div>

        <label className="field">
          <span>Descrizione</span>
          <textarea
            value={descrizione}
            onChange={(event) => setDescrizione(event.target.value)}
            rows={4}
          />
        </label>

        <section className="section">
          <div className="section-head">
            <h2>Foto</h2>
            <div className="photo-actions">
              <button
                type="button"
                className="btn primary"
                onClick={() => cameraInputRef.current?.click()}
                disabled={Boolean(imageBusy)}
              >
                Scatta foto
              </button>
              <button
                type="button"
                className="btn secondary"
                onClick={() => galleryInputRef.current?.click()}
                disabled={Boolean(imageBusy)}
              >
                Galleria
              </button>
            </div>
          </div>
          <input
            ref={cameraInputRef}
            className="visually-hidden"
            type="file"
            accept="image/*"
            capture="environment"
            onChange={handleCameraFile}
          />
          <input
            ref={galleryInputRef}
            className="visually-hidden"
            type="file"
            accept="image/*"
            multiple
            onChange={handleGalleryFiles}
          />
          {imageBusy && <p className="muted small">{imageBusy}</p>}
          {images.length === 0 ? (
            <p className="muted small">
              Nessuna foto. Puoi scattarle con la fotocamera o sceglierle dalla galleria; verranno
              ridimensionate in automatico.
            </p>
          ) : (
            <ul className="image-grid">
              {images.map((image) => (
                <li key={image.id}>
                  <Thumb blob={image.thumb} alt={image.name} />
                  <button
                    type="button"
                    className="image-remove"
                    onClick={() => removeImage(image.id)}
                    aria-label="Rimuovi foto"
                  >
                    ×
                  </button>
                </li>
              ))}
            </ul>
          )}
        </section>

        {fields.length > 0 && (
          <section className="section">
            <h2>Campi aggiuntivi</h2>
            {fields.map((field) => (
              <label className="field" key={field.id}>
                <span>{field.label}</span>
                <input
                  value={extras[field.id] ?? ''}
                  onChange={(event) =>
                    setExtras((previous) => ({ ...previous, [field.id]: event.target.value }))
                  }
                  autoComplete="off"
                />
              </label>
            ))}
          </section>
        )}

        {error && <p className="error">{error}</p>}

        <div className="actions">
          <button type="submit" className="btn primary wide" disabled={saving || Boolean(imageBusy)}>
            {saving ? 'Salvo…' : 'Salva oggetto'}
          </button>
          {initial && (
            <button type="button" className="btn danger wide" onClick={handleDelete}>
              Elimina oggetto
            </button>
          )}
        </div>
      </form>

      {photoToEdit && (
        <PhotoEditor
          file={photoToEdit.file}
          onCancel={() => setPhotoToEdit(null)}
          onSave={handlePhotoReady}
        />
      )}
    </div>
  );
}
