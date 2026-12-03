import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { exportBackup, readBackup } from './backup.js';
import { createItem, deleteItem, getMeta, listItems, peekNextId, replaceAllItems, saveItem, setMeta } from './db.js';
import { exportItemsToXlsx } from './exportXlsx.js';
import Thumb from './Thumb.jsx';
import EditScreen from './EditScreen.jsx';
import FieldsScreen from './FieldsScreen.jsx';
import PreviewScreen from './PreviewScreen.jsx';

const FIELDS_KEY = 'customFields';

function formatPrice(value) {
  if (typeof value !== 'number' || !Number.isFinite(value)) return '';
  return `${value.toLocaleString('it-IT', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} €`;
}

export default function App() {
  const [items, setItems] = useState([]);
  const [fields, setFields] = useState([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [view, setView] = useState({ name: 'list' });
  const [query, setQuery] = useState('');
  const [toast, setToast] = useState(null);
  const [exporting, setExporting] = useState(false);
  const [backupBusy, setBackupBusy] = useState(false);
  const [restoreBusy, setRestoreBusy] = useState(false);
  const restoreInputRef = useRef(null);

  useEffect(() => {
    let alive = true;
    (async () => {
      try {
        const [rows, savedFields] = await Promise.all([listItems(), getMeta(FIELDS_KEY, [])]);
        if (!alive) return;
        setItems(rows);
        setFields(Array.isArray(savedFields) ? savedFields : []);
      } catch (error) {
        if (alive) setLoadError(error?.message || 'Impossibile aprire il database locale del telefono.');
      } finally {
        if (alive) setLoading(false);
      }
    })();
    return () => {
      alive = false;
    };
  }, []);

  useEffect(() => {
    if (!toast) return undefined;
    const timer = setTimeout(() => setToast(null), 4500);
    return () => clearTimeout(timer);
  }, [toast]);

  const refresh = useCallback(async () => {
    setItems(await listItems());
  }, []);

  const filtered = useMemo(() => {
    const needle = query.trim().toLowerCase();
    if (!needle) return items;
    return items.filter((item) => {
      const haystack = [
        String(item.id),
        item.nome,
        item.anno,
        item.descrizione,
        formatPrice(item.prezzo),
        ...Object.values(item.extras || {}),
      ]
        .join(' ')
        .toLowerCase();
      return haystack.includes(needle);
    });
  }, [items, query]);

  async function startCreate() {
    try {
      const suggestedId = await peekNextId();
      setView({ name: 'edit', id: null, suggestedId });
    } catch (error) {
      setToast({ type: 'err', text: `Impossibile creare l'oggetto: ${error.message}` });
    }
  }

  async function handleSave(data) {
    const saved = data.id ? (await saveItem(data), data) : await createItem(data);
    await refresh();
    setView({ name: 'preview', id: saved.id });
    setToast({ type: 'ok', text: `Oggetto #${saved.id} salvato.` });
  }

  async function handleDelete(id) {
    await deleteItem(id);
    await refresh();
    setView({ name: 'list' });
    setToast({ type: 'ok', text: `Oggetto #${id} eliminato.` });
  }

  async function handleFieldsChange(next) {
    setFields(next);
    await setMeta(FIELDS_KEY, next);
  }

  async function handleExport() {
    if (!items.length) {
      setToast({ type: 'err', text: 'Non ci sono oggetti da esportare.' });
      return;
    }
    setExporting(true);
    try {
      const fileName = `inventario-museo-${new Date().toISOString().slice(0, 10)}.xlsx`;
      const result = await exportItemsToXlsx({ items, fields, fileName });
      setToast({
        type: 'ok',
        text: `File Excel creato: ${result.rows} oggetti, ${result.photos} foto, con una scheda per ogni pezzo.`,
      });
    } catch (error) {
      setToast({ type: 'err', text: `Esportazione non riuscita: ${error.message}` });
    } finally {
      setExporting(false);
    }
  }

  async function handleBackup() {
    if (!items.length && !fields.length) {
      setToast({ type: 'err', text: 'Non ci sono oggetti da salvare.' });
      return;
    }
    setBackupBusy(true);
    try {
      const fileName = `inventario-museo-backup-${new Date().toISOString().slice(0, 10)}.zip`;
      const result = await exportBackup({ items, fields, fileName });
      setToast({
        type: 'ok',
        text: `Backup ZIP creato: ${result.items} oggetti, ${result.photos} foto.`,
      });
    } catch (error) {
      setToast({ type: 'err', text: `Backup non riuscito: ${error.message}` });
    } finally {
      setBackupBusy(false);
    }
  }

  async function handleRestoreFile(event) {
    const file = event.target.files && event.target.files[0];
    event.target.value = '';
    if (!file) return;

    setRestoreBusy(true);
    try {
      const data = await readBackup(file);
      const photos = data.items.reduce(
        (total, item) => total + (item.images ? item.images.length : 0),
        0
      );
      const confirmed = window.confirm(
        `Ripristinare «${file.name}»?\n\n${data.items.length} oggetti e ${photos} foto sostituiranno l'inventario attuale (${items.length} oggetti). L'operazione non è reversibile.`
      );
      if (!confirmed) return;

      await replaceAllItems(data.items);
      await setMeta(FIELDS_KEY, data.fields);
      setFields(data.fields);
      await refresh();
      setView({ name: 'list' });
      setToast({
        type: 'ok',
        text: `Backup ZIP ripristinato: ${data.items.length} oggetti, ${photos} foto.`,
      });
    } catch (error) {
      setToast({ type: 'err', text: `Importazione non riuscita: ${error.message}` });
    } finally {
      setRestoreBusy(false);
    }
  }

  if (view.name === 'fields') {
    return (
      <FieldsScreen
        fields={fields}
        onChange={handleFieldsChange}
        onClose={() => setView({ name: 'list' })}
      />
    );
  }

  if (view.name === 'preview') {
    const item = items.find((entry) => entry.id === view.id);
    if (item) {
      return (
        <>
          <PreviewScreen
            item={item}
            fields={fields}
            onEdit={() => setView({ name: 'edit', id: item.id, from: 'preview' })}
            onBack={() => setView({ name: 'list' })}
          />
          {toast && <div className={`toast ${toast.type}`}>{toast.text}</div>}
        </>
      );
    }
  }

  if (view.name === 'edit') {
    const editing = items.find((item) => item.id === view.id);
    return (
      <EditScreen
        initial={editing}
        suggestedId={view.suggestedId}
        fields={fields}
        onSave={handleSave}
        onDelete={handleDelete}
        onClose={() =>
          view.from === 'preview'
            ? setView({ name: 'preview', id: view.id })
            : setView({ name: 'list' })
        }
      />
    );
  }

  return (
    <div className="app">
      <header className="topbar">
        <div className="topbar-text">
          <h1>Inventario Museo</h1>
          <p className="sub">
            {items.length} {items.length === 1 ? 'oggetto' : 'oggetti'}
            {fields.length ? ` · ${fields.length} campi extra` : ''}
          </p>
        </div>
        <div className="topbar-actions">
          <button
            type="button"
            className="btn ghost"
            onClick={handleBackup}
            disabled={backupBusy || loading}
            title="Salva una copia completa di oggetti, campi e foto in un file zip"
          >
            {backupBusy ? 'Backup…' : 'Backup ZIP'}
          </button>
          <button
            type="button"
            className="btn ghost"
            onClick={() => restoreInputRef.current?.click()}
            disabled={restoreBusy || loading}
            title="Ricarica l'inventario da un file zip di backup"
          >
            {restoreBusy ? 'Importo…' : 'Importa ZIP'}
          </button>
          <button type="button" className="btn ghost" onClick={() => setView({ name: 'fields' })}>
            Campi
          </button>
          <button
            type="button"
            className="btn primary"
            onClick={handleExport}
            disabled={exporting || loading}
          >
            {exporting ? 'Preparo…' : 'Esporta XLSX'}
          </button>
        </div>
        <span className="app-version" title={`Build del ${__APP_BUILT__}`}>
          v{__APP_VERSION__}
        </span>
      </header>

      <input
        ref={restoreInputRef}
        className="visually-hidden"
        type="file"
        accept=".zip,.json,application/zip,application/x-zip-compressed,application/json"
        onChange={handleRestoreFile}
      />

      <main className="content">
        <input
          className="search"
          type="search"
          value={query}
          placeholder="Cerca per nome, anno, id, descrizione…"
          onChange={(event) => setQuery(event.target.value)}
          aria-label="Cerca nell'inventario"
        />

        {loading && <p className="muted">Caricamento dell'inventario…</p>}
        {loadError && <p className="error">{loadError}</p>}

        {!loading && !loadError && items.length === 0 && (
          <div className="empty">
            <h2>Inventario vuoto</h2>
            <p>
              Tocca «Nuovo oggetto» per catalogare il primo pezzo: nome, anno, foto, descrizione,
              prezzo e tutti i campi extra che ti servono.
            </p>
          </div>
        )}

        {!loading && items.length > 0 && filtered.length === 0 && (
          <p className="muted">Nessun oggetto trovato per «{query}».</p>
        )}

        <ul className="cards">
          {filtered.map((item) => (
            <li key={item.id}>
              <button
                type="button"
                className="card"
                onClick={() => setView({ name: 'preview', id: item.id })}
              >
                <span className="card-thumb">
                  {item.images && item.images[0] ? (
                    <Thumb blob={item.images[0].thumb} alt={item.nome} />
                  ) : (
                    <span className="card-thumb-empty">foto</span>
                  )}
                </span>
                <span className="card-body">
                  <span className="card-title">{item.nome || 'Senza nome'}</span>
                  <span className="card-meta">
                    #{item.id}
                    {item.anno ? ` · ${item.anno}` : ''}
                    {formatPrice(item.prezzo) ? ` · ${formatPrice(item.prezzo)}` : ''}
                  </span>
                  {item.descrizione && <span className="card-desc">{item.descrizione}</span>}
                </span>
                {item.images && item.images.length > 1 && (
                  <span className="badge">{item.images.length} foto</span>
                )}
              </button>
            </li>
          ))}
        </ul>
      </main>

      <button type="button" className="fab" onClick={startCreate} aria-label="Nuovo oggetto">
        <span aria-hidden="true">+</span>
      </button>

      {toast && <div className={`toast ${toast.type}`}>{toast.text}</div>}
    </div>
  );
}
