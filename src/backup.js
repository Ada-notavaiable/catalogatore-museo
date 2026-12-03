import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate';
import { downloadBlob } from './download.js';

// Copia di sicurezza completa in un unico .zip: inventario.json + le foto come file.
// Le foto sono già JPEG, quindi vengono archiviate senza ricompressione (veloce, nessuna perdita).
const FORMAT = 'inventario-museo-backup';
const VERSION = 2;
const MANIFEST = 'inventario.json';

function mimeFromName(name) {
  const lower = String(name || '').toLowerCase();
  if (lower.endsWith('.png')) return 'image/png';
  if (lower.endsWith('.webp')) return 'image/webp';
  if (lower.endsWith('.gif')) return 'image/gif';
  return 'image/jpeg';
}

function parseJson(text, label) {
  try {
    return JSON.parse(text);
  } catch {
    throw new Error(`il file ${label} non è leggibile`);
  }
}

async function blobToBytes(blob) {
  return new Uint8Array(await blob.arrayBuffer());
}

async function dataUrlToBlob(dataUrl) {
  if (typeof dataUrl !== 'string' || !dataUrl.startsWith('data:')) return null;
  try {
    const response = await fetch(dataUrl);
    return await response.blob();
  } catch {
    return null;
  }
}

async function sourceToBlob(source, entries) {
  if (typeof source !== 'string' || !source) return null;
  // Backup vecchi (.json): le foto erano salvate come data URL dentro il file.
  if (source.startsWith('data:')) return dataUrlToBlob(source);
  if (!entries) return null;
  const bytes = entries[source];
  if (!bytes) return null;
  return new Blob([bytes], { type: mimeFromName(source) });
}

/** Crea un file .zip con inventario.json, campi aggiuntivi e tutte le foto. */
export async function exportBackup({ items, fields, fileName }) {
  const entries = {};
  const exportedItems = [];
  let photoCount = 0;

  for (let index = 0; index < items.length; index += 1) {
    const item = items[index];
    const folder = `foto/${String(index + 1).padStart(3, '0')}`;
    const images = [];

    for (let imageIndex = 0; imageIndex < (item.images || []).length; imageIndex += 1) {
      const image = item.images[imageIndex];
      if (!image || !image.full) continue;

      const base = `${folder}/${imageIndex + 1}`;
      entries[`${base}.jpg`] = await blobToBytes(image.full);
      if (image.thumb) entries[`${base}-thumb.jpg`] = await blobToBytes(image.thumb);

      images.push({
        id: image.id,
        name: image.name || 'foto.jpg',
        width: image.width || 0,
        height: image.height || 0,
        full: `${base}.jpg`,
        thumb: image.thumb ? `${base}-thumb.jpg` : `${base}.jpg`,
      });
      photoCount += 1;
    }

    exportedItems.push({
      id: item.id,
      nome: item.nome || '',
      anno: item.anno || '',
      descrizione: item.descrizione || '',
      prezzo: typeof item.prezzo === 'number' && Number.isFinite(item.prezzo) ? item.prezzo : null,
      extras: item.extras || {},
      images,
      createdAt: item.createdAt || null,
      updatedAt: item.updatedAt || null,
    });
  }

  entries[MANIFEST] = strToU8(
    JSON.stringify({
      format: FORMAT,
      version: VERSION,
      exportedAt: new Date().toISOString(),
      photoCount,
      fields,
      items: exportedItems,
    })
  );

  const zip = zipSync(entries, { level: 0 });
  downloadBlob(new Blob([zip], { type: 'application/zip' }), fileName);

  return { items: exportedItems.length, photos: photoCount };
}

/** Legge un backup .zip (o un vecchio .json) e restituisce oggetti e campi pronti da salvare. */
export async function readBackup(file) {
  const bytes = new Uint8Array(await file.arrayBuffer());
  const isZip = bytes.length > 3 && bytes[0] === 0x50 && bytes[1] === 0x4b;
  let entries = null;
  let manifest;

  if (isZip) {
    try {
      entries = unzipSync(bytes);
    } catch {
      throw new Error('lo zip non è leggibile o è danneggiato');
    }
    const manifestBytes = entries[MANIFEST];
    if (!manifestBytes) throw new Error(`nello zip manca il file ${MANIFEST}`);
    manifest = parseJson(strFromU8(manifestBytes), MANIFEST);
  } else {
    manifest = parseJson(new TextDecoder().decode(bytes), 'di backup');
  }

  if (!manifest || manifest.format !== FORMAT) {
    throw new Error('il file non è un backup di Inventario Museo');
  }
  if (!Array.isArray(manifest.items)) {
    throw new Error('nel backup manca l\u2019elenco degli oggetti');
  }

  const items = [];
  for (let index = 0; index < manifest.items.length; index += 1) {
    const raw = manifest.items[index] || {};
    const numericId = Number(raw.id);
    const images = [];

    for (const image of raw.images || []) {
      const full = await sourceToBlob(image?.full, entries);
      if (!full) continue;
      const thumb = image?.thumb ? await sourceToBlob(image.thumb, entries) : null;
      images.push({
        id: image?.id || `rip-${index}-${images.length}`,
        name: image?.name || 'foto.jpg',
        full,
        thumb: thumb || full,
        width: Number(image?.width) || 0,
        height: Number(image?.height) || 0,
      });
    }

    items.push({
      id: Number.isFinite(numericId) && numericId > 0 ? numericId : index + 1,
      nome: String(raw.nome || ''),
      anno: String(raw.anno || ''),
      descrizione: String(raw.descrizione || ''),
      prezzo: typeof raw.prezzo === 'number' && Number.isFinite(raw.prezzo) ? raw.prezzo : null,
      extras: raw.extras && typeof raw.extras === 'object' ? raw.extras : {},
      images,
      createdAt: Number(raw.createdAt) || Date.now(),
      updatedAt: Number(raw.updatedAt) || Date.now(),
    });
  }

  items.sort((a, b) => a.id - b.id);

  const fields = Array.isArray(manifest.fields)
    ? manifest.fields
        .filter((field) => field && field.id && field.label)
        .map((field) => ({ id: String(field.id), label: String(field.label) }))
    : [];

  return {
    items,
    fields,
    exportedAt: typeof manifest.exportedAt === 'string' ? manifest.exportedAt : '',
  };
}
