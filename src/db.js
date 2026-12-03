const DB_NAME = 'catalogatore-museo';
const DB_VERSION = 1;

let dbPromise = null;

function openDb() {
  if (!dbPromise) {
    dbPromise = new Promise((resolve, reject) => {
      const request = indexedDB.open(DB_NAME, DB_VERSION);
      request.onupgradeneeded = () => {
        const db = request.result;
        if (!db.objectStoreNames.contains('items')) {
          db.createObjectStore('items', { keyPath: 'id' });
        }
        if (!db.objectStoreNames.contains('meta')) {
          db.createObjectStore('meta', { keyPath: 'key' });
        }
      };
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
      request.onblocked = () => reject(new Error('Database locale bloccato da un\'altra scheda aperta.'));
    });
  }
  return dbPromise;
}

function requestResult(request) {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

async function withStore(name, mode, fn) {
  const db = await openDb();
  const tx = db.transaction(name, mode);
  const done = new Promise((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error || new Error('Operazione annullata.'));
  });
  const result = await fn(tx.objectStore(name));
  await done;
  return result;
}

export function listItems() {
  return withStore('items', 'readonly', (store) => requestResult(store.getAll())).then((rows) =>
    rows.sort((a, b) => a.id - b.id)
  );
}

export function getItem(id) {
  return withStore('items', 'readonly', (store) => requestResult(store.get(Number(id))));
}

export function saveItem(item) {
  return withStore('items', 'readwrite', (store) => requestResult(store.put(item)));
}

export function deleteItem(id) {
  return withStore('items', 'readwrite', (store) => requestResult(store.delete(Number(id))));
}

export function getMeta(key, fallback) {
  return withStore('meta', 'readonly', (store) => requestResult(store.get(key))).then((row) =>
    row === undefined ? fallback : row.value
  );
}

export function setMeta(key, value) {
  return withStore('meta', 'readwrite', (store) => requestResult(store.put({ key, value })));
}

function lastItemId(store) {
  return requestResult(store.openCursor(null, 'prev')).then((cursor) =>
    cursor ? Number(cursor.value.id) || 0 : 0
  );
}

/** Id che verrebbe assegnato al prossimo oggetto (solo per mostrarlo nel form). */
export function peekNextId() {
  return withStore('items', 'readonly', (store) => lastItemId(store)).then((lastId) => lastId + 1);
}

/** Salva un nuovo oggetto assegnandogli l'id progressivo successivo. */
export function createItem(data) {
  return withStore('items', 'readwrite', (store) =>
    lastItemId(store).then((lastId) => {
      const item = { ...data, id: lastId + 1 };
      store.put(item);
      return item;
    })
  );
}

/** Sostituisce tutto l'inventario con gli oggetti di un backup. */
export function replaceAllItems(items) {
  return withStore('items', 'readwrite', (store) =>
    requestResult(store.clear()).then(() => {
      items.forEach((item) => store.put(item));
      return items.length;
    })
  );
}
