// Floor-plan import in the browser: image or PDF → pixels → detection; optional OCR of the room names and
// fixture abbreviations. pdf.js and Tesseract.js are loaded from a CDN only when needed.
import { floorFromImage } from '../import/plan.js';

const PDFJS = 'https://cdn.jsdelivr.net/npm/pdfjs-dist@4.10.38/build/pdf.min.mjs';
const PDFJS_WORKER = 'https://cdn.jsdelivr.net/npm/pdfjs-dist@4.10.38/build/pdf.worker.min.mjs';
const TESSERACT = 'https://cdn.jsdelivr.net/npm/tesseract.js@5.1.1/dist/tesseract.esm.min.js';
const TESSERACT_WORKER = 'https://cdn.jsdelivr.net/npm/tesseract.js@5.1.1/dist/worker.min.js';
const TESSERACT_CORE = 'https://cdn.jsdelivr.net/npm/tesseract.js-core@5.1.1/';
const MAX_SIDE = 2400;

/** File → canvas (images directly, PDFs: first page at ~200 dpi). */
export async function fileToCanvas(file, { page = 1 } = {}) {
  if (file.type === 'application/pdf' || /\.pdf$/i.test(file.name)) {
    const pdfjs = await import(PDFJS);
    pdfjs.GlobalWorkerOptions.workerSrc = PDFJS_WORKER;
    const doc = await pdfjs.getDocument({ data: await file.arrayBuffer() }).promise;
    const pg = await doc.getPage(Math.min(page, doc.numPages));
    const v0 = pg.getViewport({ scale: 1 });
    const scale = Math.min(200 / 72, MAX_SIDE / Math.max(v0.width, v0.height));
    const vp = pg.getViewport({ scale });
    const c = document.createElement('canvas');
    c.width = Math.round(vp.width); c.height = Math.round(vp.height);
    const ctx = c.getContext('2d');
    ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, c.width, c.height);
    await pg.render({ canvasContext: ctx, viewport: vp }).promise;
    return c;
  }
  const bmp = await createImageBitmap(file);
  const k = Math.min(1, MAX_SIDE / Math.max(bmp.width, bmp.height));
  const c = document.createElement('canvas');
  c.width = Math.round(bmp.width * k); c.height = Math.round(bmp.height * k);
  const ctx = c.getContext('2d');
  ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, c.width, c.height);
  ctx.drawImage(bmp, 0, 0, c.width, c.height);
  return c;
}

/** OCR words with their centre in pixels. Returns [] when the text recognition cannot be loaded or fails (offline). */
export async function ocrLabels(canvas, onProgress = () => {}) {
  let worker = null;
  try {
    const { createWorker } = (await import(TESSERACT)).default;
    worker = await createWorker(['swe', 'eng'], 1, {
      workerPath: TESSERACT_WORKER, corePath: TESSERACT_CORE, logger: (m) => m.progress != null && onProgress(m.status, m.progress),
    });
    const { data } = await worker.recognize(canvas);
    const words = (data.words ?? []).filter((w) => w.confidence > 55 && /\p{L}/u.test(w.text));
    return words.map((w) => ({ text: w.text, x: (w.bbox.x0 + w.bbox.x1) / 2, y: (w.bbox.y0 + w.bbox.y1) / 2 }));
  } catch (e) {
    console.warn('Text recognition failed; the import goes on without room names.', e);
    return [];
  } finally {
    await worker?.terminate();
  }
}

/** Background image as a compact data URL (JPEG). */
export function canvasToDataUrl(canvas, maxSide = 2000) {
  const k = Math.min(1, maxSide / Math.max(canvas.width, canvas.height));
  if (k === 1) return canvas.toDataURL('image/jpeg', 0.8);
  const c = document.createElement('canvas');
  c.width = Math.round(canvas.width * k); c.height = Math.round(canvas.height * k);
  c.getContext('2d').drawImage(canvas, 0, 0, c.width, c.height);
  return c.toDataURL('image/jpeg', 0.8);
}

/** Full import: returns { floor, det, labels }. */
export async function importPlan(file, rules, { ocr = true, onProgress = () => {} } = {}) {
  onProgress('Reading the file', 0);
  const canvas = await fileToCanvas(file);
  const img = canvas.getContext('2d').getImageData(0, 0, canvas.width, canvas.height);
  let labels = [];
  if (ocr) { onProgress('Reading the text (OCR)', 0); labels = await ocrLabels(canvas, onProgress); }
  onProgress('Finding walls and rooms', 0.9);
  const src = canvasToDataUrl(canvas);
  const { floor, det } = floorFromImage(img, { labels, rules, src });
  // the background was downscaled: keep metres right
  const k = Math.min(1, 2000 / Math.max(canvas.width, canvas.height));
  floor.background.scale = det.scale * k;
  floor.background.w = Math.round(canvas.width * k);
  floor.background.h = Math.round(canvas.height * k);
  return { floor, det, labels };
}
