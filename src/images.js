// Le foto vengono salvate sul telefono a 1920px lato lungo (buona qualità ma peso contenuto)
// e per il foglio Excel vengono ridotte a miniature leggere, così le righe restano compatte.
const STORED_MAX_SIDE = 1920;
const STORED_QUALITY = 0.9;
const THUMB_MAX_SIDE = 360;

export async function loadBitmap(source) {
  try {
    return await createImageBitmap(source, { imageOrientation: 'from-image' });
  } catch {
    return await createImageBitmap(source);
  }
}

function drawToBlob(bitmap, maxSide, quality) {
  const scale = Math.min(1, maxSide / Math.max(bitmap.width, bitmap.height));
  const width = Math.max(1, Math.round(bitmap.width * scale));
  const height = Math.max(1, Math.round(bitmap.height * scale));
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, width, height);
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(bitmap, 0, 0, width, height);
  return new Promise((resolve, reject) => {
    canvas.toBlob(
      (blob) => (blob ? resolve({ blob, width, height }) : reject(new Error('Impossibile elaborare la foto.'))),
      'image/jpeg',
      quality
    );
  });
}

/** Ridimensiona la foto scelta e crea anche la miniatura per la lista. */
export async function prepareImage(file) {
  const bitmap = await loadBitmap(file);
  try {
    const full = await drawToBlob(bitmap, STORED_MAX_SIDE, STORED_QUALITY);
    const thumb = await drawToBlob(bitmap, THUMB_MAX_SIDE, 0.82);
    return {
      id: typeof crypto.randomUUID === 'function' ? crypto.randomUUID() : `${Date.now()}-${Math.random()}`,
      name: file.name || 'foto.jpg',
      full: full.blob,
      thumb: thumb.blob,
      width: full.width,
      height: full.height,
    };
  } finally {
    bitmap.close?.();
  }
}

/**
 * Miniatura JPEG in base64 da inserire nelle celle del foglio Excel.
 * Con square=true ritaglia al centro un quadrato (come la lista dell'app): la foto
 * riempie il riquadro senza deformazioni, invece di diventare una striscia stretta.
 */
export async function prepareExportThumbnail(blob, maxSide = 240, quality = 0.85, square = false) {
  if (!blob) return null;
  const bitmap = await loadBitmap(blob);
  try {
    let sourceX = 0;
    let sourceY = 0;
    let sourceWidth = bitmap.width;
    let sourceHeight = bitmap.height;

    if (square) {
      const side = Math.min(bitmap.width, bitmap.height);
      sourceX = Math.round((bitmap.width - side) / 2);
      sourceY = Math.round((bitmap.height - side) / 2);
      sourceWidth = side;
      sourceHeight = side;
    }

    const scale = Math.min(1, maxSide / Math.max(sourceWidth, sourceHeight));
    const width = Math.max(1, Math.round(sourceWidth * scale));
    const height = Math.max(1, Math.round(sourceHeight * scale));
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d');
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, width, height);
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(bitmap, sourceX, sourceY, sourceWidth, sourceHeight, 0, 0, width, height);
    const dataUrl = canvas.toDataURL('image/jpeg', quality);
    return { base64: dataUrl.slice(dataUrl.indexOf(',') + 1), width, height };
  } finally {
    bitmap.close?.();
  }
}
