import { downloadBlob } from './download.js';
import { prepareExportThumbnail } from './images.js';

// ExcelJS viene caricato solo quando serve (circa 1 MB), così l'app resta leggera.
const EXCELJS_URL = 'exceljs.min.js';

// Foglio 1 (elenco): miniature quadrate, ritagliate al centro come nella lista dell'app.
const PHOTO_BOX_PX = 120;
const LIST_PHOTO_SOURCE = 280;

// Foglio 2 (schede di dettaglio): foto intera, in un riquadro abbastanza grande
// anche per le immagini verticali (che altrimenti restano strette).
const DETAIL_PHOTO_SOURCE = 800; // qualità più alta: nell'xlsx si vedono grandi
const DETAIL_IMAGE_MAX_HEIGHT = 340; // px dell'immagine più alta nella scheda
const DETAIL_IMAGE_MAX_WIDTH = 320;
const DETAIL_ROW_PX = 16; // altezza di una riga della scheda
const DETAIL_TEXT_CHARS = 56; // caratteri per riga nella colonna di testo (B:C)
const DETAIL_COLUMNS = 8; // A..H
const DETAIL_TEXT_COLS = [2, 3]; // B..C
const DETAIL_IMAGE_COLS = [5, 6]; // F, G come indici 0-based per ExcelJS

let excelJsPromise = null;

function loadExcelJs() {
  if (typeof window !== 'undefined' && window.ExcelJS) return Promise.resolve(window.ExcelJS);
  if (!excelJsPromise) {
    excelJsPromise = new Promise((resolve, reject) => {
      const script = document.createElement('script');
      script.src = new URL(EXCELJS_URL, document.baseURI).href;
      script.async = true;
      script.onload = () => {
        if (window.ExcelJS) resolve(window.ExcelJS);
        else reject(new Error('modulo XLSX non disponibile'));
      };
      script.onerror = () => {
        excelJsPromise = null;
        reject(new Error('impossibile caricare il modulo Excel (controlla la connessione)'));
      };
      document.head.appendChild(script);
    });
  }
  return excelJsPromise;
}

function estimateLines(text, charsPerLine) {
  return String(text || '')
    .split(/\r?\n/)
    .reduce((total, paragraph) => total + Math.max(1, Math.ceil(paragraph.length / charsPerLine)), 0);
}

const LABEL_FONT = { bold: true, size: 9, color: { argb: 'FF6B6257' } };
const BODY_FONT = { size: 11, color: { argb: 'FF2B2B2B' } };
const FIELD_LABEL_FONT = { bold: true, size: 10.5, color: { argb: 'FF3B3B3B' } };

/** Testo della colonna sinistra della scheda: descrizione + campi aggiuntivi. */
function buildDetailText(item, fields) {
  const richText = [];
  let plain = '';

  const description = String(item.descrizione || '').trim();
  richText.push({ font: LABEL_FONT, text: 'DESCRIZIONE\n' });
  plain += 'DESCRIZIONE\n';
  richText.push({ font: BODY_FONT, text: description || '—' });
  plain += description || '—';

  const filled = fields
    .map((field) => ({
      label: field.label || 'Campo',
      value: String(item.extras?.[field.id] ?? '').trim(),
    }))
    .filter((field) => field.value);

  if (filled.length) {
    richText.push({ text: '\n\n' });
    plain += '\n\n';
    richText.push({ font: LABEL_FONT, text: 'ALTRI DATI\n' });
    plain += 'ALTRI DATI\n';
    filled.forEach((field, index) => {
      richText.push({ font: FIELD_LABEL_FONT, text: `${field.label}: ` });
      richText.push({ font: BODY_FONT, text: index === filled.length - 1 ? field.value : `${field.value}\n` });
      plain += `${field.label}: ${field.value}\n`;
    });
  }

  return { richText, lines: estimateLines(plain, DETAIL_TEXT_CHARS) };
}

/** Riduce l'immagine dentro il riquadro della scheda mantenendone le proporzioni. */
function detailBox(width, height) {
  const ratio = width / height;
  let boxHeight = DETAIL_IMAGE_MAX_HEIGHT;
  let boxWidth = Math.round(boxHeight * ratio);
  if (boxWidth > DETAIL_IMAGE_MAX_WIDTH) {
    boxWidth = DETAIL_IMAGE_MAX_WIDTH;
    boxHeight = Math.round(boxWidth / ratio);
  }
  return { width: boxWidth, height: boxHeight };
}

/**
 * Crea un file .xlsx con due fogli:
 * - "Inventario": una riga per oggetto, foto piccole in riga e link alla scheda;
 * - "Schede": una scheda per oggetto con titolo grande, immagini grandi e testo a sinistra.
 */
export async function exportItemsToXlsx({ items, fields, fileName }) {
  const ExcelJS = await loadExcelJs();
  const workbook = new ExcelJS.Workbook();
  workbook.creator = 'Inventario Museo';
  workbook.created = new Date();

  const sheet = workbook.addWorksheet('Inventario', {
    views: [{ state: 'frozen', ySplit: 1 }],
    pageSetup: { orientation: 'landscape', fitToPage: true, fitToWidth: 1, fitToHeight: 0 },
  });

  const detail = workbook.addWorksheet('Schede', {
    views: [{ showGridLines: false }],
    pageSetup: { orientation: 'landscape', fitToPage: true, fitToWidth: 1, fitToHeight: 0 },
  });

  const maxPhotos = Math.max(1, ...items.map((item) => (item.images ? item.images.length : 0)));
  const headers = ['ID', 'Nome', 'Anno', 'Descrizione', 'Prezzo (€)', 'Scheda'];
  for (let i = 1; i <= maxPhotos; i += 1) headers.push(`Foto ${i}`);
  fields.forEach((field) => headers.push(field.label || 'Campo'));

  sheet.addRow(headers);

  const widths = [7, 30, 10, 52, 14, 14];
  for (let i = 0; i < maxPhotos; i += 1) widths.push(20);
  fields.forEach(() => widths.push(26));
  widths.forEach((width, index) => {
    sheet.getColumn(index + 1).width = width;
  });

  const headerRow = sheet.getRow(1);
  headerRow.height = 28;
  headerRow.eachCell((cell) => {
    cell.font = { bold: true, size: 11, color: { argb: 'FFFFFFFF' } };
    cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF1F3D33' } };
    cell.alignment = { vertical: 'middle', horizontal: 'center', wrapText: true };
  });

  // Colonne del foglio schede: testo a sinistra (B:C), immagini a destra (F, G).
  const detailWidths = [2, 34, 30, 2, 2, 46, 46, 3];
  detailWidths.forEach((width, index) => {
    detail.getColumn(index + 1).width = width;
  });

  const photoColumnsStart = 6; // indice 0-based della prima colonna "Foto"
  const linkColumn = 6; // colonna "Scheda"
  let photoCount = 0;
  let detailCursor = 1; // prima riga libera del foglio schede

  for (const item of items) {
    const values = [
      item.id,
      item.nome || '',
      item.anno || '',
      item.descrizione || '',
      typeof item.prezzo === 'number' && Number.isFinite(item.prezzo) ? item.prezzo : null,
      null, // colonna "Scheda": contiene il link
    ];
    for (let i = 0; i < maxPhotos; i += 1) values.push(null);
    fields.forEach((field) => values.push(item.extras?.[field.id] ?? ''));

    const row = sheet.addRow(values);
    row.alignment = { vertical: 'top', wrapText: true };
    row.getCell(1).alignment = { vertical: 'top', horizontal: 'center' };
    if (typeof item.prezzo === 'number' && Number.isFinite(item.prezzo)) {
      row.getCell(5).numFmt = '#,##0.00 "€"';
    }
    row.getCell(5).alignment = { vertical: 'top', horizontal: 'right' };

    const photos = item.images || [];

    // --- Foglio 2: scheda di dettaglio ---
    const detailImages = [];
    for (const photo of photos) {
      const prepared = await prepareExportThumbnail(photo.full, DETAIL_PHOTO_SOURCE, 0.87);
      if (prepared) detailImages.push({ prepared, box: detailBox(prepared.width, prepared.height) });
    }

    const groups = [];
    for (let index = 0; index < detailImages.length; index += 2) {
      groups.push(detailImages.slice(index, index + 2));
    }
    const groupRows = groups.map((group) =>
      Math.ceil((Math.max(...group.map((image) => image.box.height)) + 14) / DETAIL_ROW_PX)
    );
    const imageRows = groupRows.reduce((total, count) => total + count, 0);

    const text = buildDetailText(item, fields);
    const textRows = Math.ceil((text.lines * 15 + 12) / DETAIL_ROW_PX);
    const contentRows = Math.max(textRows, imageRows, 6);

    const titleRow = detailCursor;
    const subtitleRow = titleRow + 1;
    const contentStart = titleRow + 2;
    const contentEnd = contentStart + contentRows - 1;

    detail.mergeCells(titleRow, 1, titleRow, DETAIL_COLUMNS);
    const titleCell = detail.getCell(titleRow, 1);
    titleCell.value = item.nome || 'Senza nome';
    titleCell.font = { bold: true, size: 18, color: { argb: 'FF1F3D33' } };
    titleCell.alignment = { vertical: 'middle', horizontal: 'left' };
    detail.getRow(titleRow).height = 30;

    const subtitleParts = [`#${item.id}`];
    if (item.anno) subtitleParts.push(`Anno ${item.anno}`);
    if (typeof item.prezzo === 'number' && Number.isFinite(item.prezzo)) {
      subtitleParts.push(item.prezzo.toLocaleString('it-IT', { style: 'currency', currency: 'EUR' }));
    }
    detail.mergeCells(subtitleRow, 1, subtitleRow, DETAIL_COLUMNS);
    const subtitleCell = detail.getCell(subtitleRow, 1);
    subtitleCell.value = subtitleParts.join('  ·  ');
    subtitleCell.font = { size: 10.5, italic: true, color: { argb: 'FF6B6257' } };
    subtitleCell.alignment = { vertical: 'middle', horizontal: 'left' };
    subtitleCell.border = { bottom: { style: 'thin', color: { argb: 'FFD6D0C4' } } };
    detail.getRow(subtitleRow).height = 20;

    detail.mergeCells(contentStart, DETAIL_TEXT_COLS[0], contentEnd, DETAIL_TEXT_COLS[1]);
    const textCell = detail.getCell(contentStart, DETAIL_TEXT_COLS[0]);
    textCell.value = { richText: text.richText };
    textCell.alignment = { vertical: 'top', horizontal: 'left', wrapText: true };

    for (let rowIndex = contentStart; rowIndex <= contentEnd; rowIndex += 1) {
      detail.getRow(rowIndex).height = DETAIL_ROW_PX * 0.75;
    }

    if (detailImages.length) {
      let rowsBeforeGroup = 0;
      detailImages.forEach((image, index) => {
        const groupIndex = Math.floor(index / 2);
        if (index % 2 === 0 && groupIndex > 0) {
          rowsBeforeGroup += groupRows[groupIndex - 1];
        }
        const imageId = workbook.addImage({ base64: image.prepared.base64, extension: 'jpeg' });
        detail.addImage(imageId, {
          tl: { col: DETAIL_IMAGE_COLS[index % 2] + 0.05, row: contentStart - 1 + rowsBeforeGroup + 0.05 },
          ext: { width: image.box.width, height: image.box.height },
          editAs: 'oneCell',
        });
      });
    }

    // Link "Apri scheda" nella prima riga della scheda
    const linkCell = row.getCell(linkColumn);
    linkCell.value = {
      formula: `HYPERLINK("#Schede!B${titleRow}","Apri scheda")`,
      result: 'Apri scheda',
    };
    linkCell.font = { size: 11, color: { argb: 'FF1F5FA8' }, underline: true };
    linkCell.alignment = { vertical: 'top', horizontal: 'center' };

    const spacerRow = contentEnd + 1;
    detail.getRow(spacerRow).height = 12;
    detailCursor = spacerRow + 1;

    // --- Foglio 1: foto piccole nella riga ---
    if (photos.length) {
      row.height = 96;
      for (let index = 0; index < photos.length; index += 1) {
        const thumb = await prepareExportThumbnail(
          photos[index].full,
          LIST_PHOTO_SOURCE,
          0.85,
          photos[index].list || 'center'
        );
        if (!thumb) continue;
        const imageId = workbook.addImage({ base64: thumb.base64, extension: 'jpeg' });
        sheet.addImage(imageId, {
          tl: { col: photoColumnsStart + index + 0.08, row: row.number - 1 + 0.06 },
          ext: { width: PHOTO_BOX_PX, height: PHOTO_BOX_PX },
          editAs: 'oneCell',
        });
        photoCount += 1;
      }
    }
  }

  const lastRow = Math.max(1, items.length + 1);
  const lastColumn = headers.length;
  for (let rowIndex = 1; rowIndex <= lastRow; rowIndex += 1) {
    for (let columnIndex = 1; columnIndex <= lastColumn; columnIndex += 1) {
      sheet.getCell(rowIndex, columnIndex).border = {
        top: { style: 'thin', color: { argb: 'FFD6D0C4' } },
        left: { style: 'thin', color: { argb: 'FFD6D0C4' } },
        bottom: { style: 'thin', color: { argb: 'FFD6D0C4' } },
        right: { style: 'thin', color: { argb: 'FFD6D0C4' } },
      };
    }
  }
  sheet.autoFilter = {
    from: { row: 1, column: 1 },
    to: { row: 1, column: lastColumn },
  };

  const buffer = await workbook.xlsx.writeBuffer();
  const blob = new Blob([buffer], {
    type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  });
  downloadBlob(blob, fileName);

  return {
    rows: items.length,
    photos: photoCount,
    columns: lastColumn,
    detailSheets: items.length,
  };
}
