import { useState } from 'react';

function makeId() {
  return typeof crypto.randomUUID === 'function' ? crypto.randomUUID() : `f-${Date.now()}-${Math.random()}`;
}

export default function FieldsScreen({ fields, onChange, onClose }) {
  const [label, setLabel] = useState('');
  const [message, setMessage] = useState('');

  async function commit(next) {
    setMessage('');
    await onChange(next);
  }

  async function addField(event) {
    event.preventDefault();
    const text = label.trim();
    if (!text) return;
    if (fields.some((field) => field.label.toLowerCase() === text.toLowerCase())) {
      setMessage('Esiste già un campo con questo nome.');
      return;
    }
    setLabel('');
    await commit([...fields, { id: makeId(), label: text }]);
  }

  async function removeField(id) {
    await commit(fields.filter((field) => field.id !== id));
  }

  async function move(index, direction) {
    const target = index + direction;
    if (target < 0 || target >= fields.length) return;
    const next = [...fields];
    const [moved] = next.splice(index, 1);
    next.splice(target, 0, moved);
    await commit(next);
  }

  return (
    <div className="app">
      <header className="topbar">
        <button type="button" className="btn ghost" onClick={onClose}>
          ‹ Indietro
        </button>
        <span className="topbar-title">Campi aggiuntivi</span>
        <span className="topbar-spacer" />
      </header>

      <main className="content">
        <p className="muted small">
          Sono le colonne extra che compaiono in ogni oggetto e nel file Excel (per esempio:
          materiale, epoca, provenienza, collocazione). L&apos;ordine qui è l&apos;ordine delle
          colonne esportate.
        </p>

        <form className="inline-form" onSubmit={addField}>
          <input
            value={label}
            onChange={(event) => {
              setLabel(event.target.value);
              setMessage('');
            }}
            placeholder="Nome del nuovo campo"
            autoComplete="off"
          />
          <button type="submit" className="btn primary" disabled={!label.trim()}>
            Aggiungi
          </button>
        </form>
        {message && <p className="error">{message}</p>}

        {fields.length === 0 ? (
          <p className="muted">Nessun campo aggiuntivo impostato.</p>
        ) : (
          <ul className="plain-list">
            {fields.map((field, index) => (
              <li key={field.id}>
                <span className="plain-list-label">{field.label}</span>
                <span className="plain-list-actions">
                  <button
                    type="button"
                    className="btn tiny"
                    onClick={() => move(index, -1)}
                    disabled={index === 0}
                    aria-label="Sposta su"
                  >
                    ↑
                  </button>
                  <button
                    type="button"
                    className="btn tiny"
                    onClick={() => move(index, 1)}
                    disabled={index === fields.length - 1}
                    aria-label="Sposta giù"
                  >
                    ↓
                  </button>
                  <button
                    type="button"
                    className="btn tiny danger"
                    onClick={() => removeField(field.id)}
                    aria-label="Rimuovi campo"
                  >
                    ×
                  </button>
                </span>
              </li>
            ))}
          </ul>
        )}

        <p className="muted small">
          Rimuovendo un campo i valori già inseriti restano salvati ma non vengono più mostrati né
          esportati; se ricrei un campo con lo stesso nome tornano visibili.
        </p>
      </main>
    </div>
  );
}
