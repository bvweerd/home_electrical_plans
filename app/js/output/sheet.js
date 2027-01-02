// An A3 sheet (420 × 297 mm, landscape): the frame with a binding margin on the left, the drawing area, and a column on the
// right with the legend, the scale bar and the title block. The same frame for every drawing of the set (sheets.js).
const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
const ident = (s) => s;
const n2 = (v) => (Math.round(v * 100) / 100).toString();

export const A3 = { w: 420, h: 297 };
const FRAME = { x: 20, y: 10, w: 390, h: 277 }, COL = 72;
/** Where the drawing goes, and the column beside it (mm). */
export const AREA = { x: FRAME.x + 3, y: FRAME.y + 3, w: FRAME.w - COL - 6, h: FRAME.h - 6 };
const TB = { x: FRAME.x + FRAME.w - COL, w: COL, h: 86 };
TB.y = FRAME.y + FRAME.h - TB.h;
export const LEGEND_BOX = { x: TB.x + 4, y: FRAME.y + 13, w: COL - 7, h: TB.y - FRAME.y - 13 - 16 };
/** The scales of Swedish plans: 1:50, 1:100 and 1:200 (NBF, Ritningsanvisning § 7.2); 1:20 for a small room, 1:500 at most. */
export const PLAN_SCALES = [50, 100, 200, 500];

const STATUS = {
  planning: 'Planning basis, not a drawing for execution.',
  construction: 'For construction: checked by the installer.',
  asbuilt: 'As built (relationsritning).',
};

/** Text at (x, y), squeezed to the width when it would be longer and cut when it would become unreadable. */
function fitted(x, y, s, size, width, extra = '') {
  const most = Math.floor(width / (size * 0.36)), text = String(s).length > most ? `${String(s).slice(0, most - 1)}…` : String(s);
  return `<text x="${n2(x)}" y="${n2(y)}" font-size="${size}"${text.length * size * 0.56 > width ? ` textLength="${n2(width)}" lengthAdjust="spacingAndGlyphs"` : ''}${extra}>${esc(text)}</text>`;
}

/** A scale bar of about 40 mm: also on a print that is not at true size the drawing can be measured. */
function scaleBar(scale, x, y) {
  const m = [0.5, 1, 2, 5, 10, 20].find((v) => (v * 1000) / scale >= 24) ?? 20, w = (m * 1000) / scale;
  return `<g class="scalebar">${[0, 1, 2, 3].map((k) => `<rect x="${n2(x + (k * w) / 4)}" y="${n2(y)}" width="${n2(w / 4)}" height="1.6" fill="${k % 2 ? '#fff' : '#000'}" stroke="#000" stroke-width="0.2"/>`).join('')}`
    + `<text x="${n2(x)}" y="${n2(y - 1)}" font-size="2.4">0</text><text x="${n2(x + w)}" y="${n2(y - 1)}" font-size="2.4" text-anchor="middle">${m} m</text></g>`;
}

/** The north arrow, turned by the project's north (degrees clockwise from up). */
const northArrow = (x, y, north, t) => `<g class="north" transform="translate(${n2(x)} ${n2(y)}) rotate(${north})"><title>${esc(t('North'))}</title><circle r="5" fill="#fff" stroke="#000" stroke-width="0.25"/><path d="M 0 -4.4 L 2 2.6 L 0 1.2 L -2 2.6 Z"/><text y="-5.8" font-size="3" font-weight="700" text-anchor="middle">N</text></g>`;

function titleBlock(project, { id, n, of, title, place, scale, date, note }, t) {
  const d = project.details ?? {}, join = (...v) => v.filter(Boolean).join(' · ') || '–';
  const lab = 17, val = TB.w - lab - 4;
  const row = (y, label, value, size = 2.7) => fitted(TB.x + 2, TB.y + y, label, 1.9, lab - 2, ' fill="#444"') + fitted(TB.x + lab + 2, TB.y + y, value, size, val);
  const rule = (y) => `<path d="M ${TB.x} ${TB.y + y} h ${TB.w}" stroke="#000" stroke-width="0.2"/>`;
  return `<g class="tb"><rect x="${TB.x}" y="${TB.y}" width="${TB.w}" height="${TB.h}" fill="#fff" stroke="#000" stroke-width="0.4"/>
${fitted(TB.x + 2, TB.y + 4.4, t(STATUS[project.drawingStatus] ?? STATUS.planning), 2.7, TB.w - 4, ' font-weight="700"')}${rule(6.5)}
${row(11, t('Project'), t(project.name))}${row(16, t('Address'), d.address || '–')}${row(21, t('Property'), d.property || '–')}${row(26, t('Client'), d.client || '–')}${rule(28.5)}
${row(33, t('Installer'), join(d.company, d.person))}${row(38, t('Registration'), d.registration || '–')}${row(43, t('Drawn by'), d.designer || '–')}${rule(45.5)}
${fitted(TB.x + 2, TB.y + 51, title, 4, TB.w - 4, ' font-weight="700"')}${fitted(TB.x + 2, TB.y + 56, place || '', 3, TB.w - 4)}${fitted(TB.x + 2, TB.y + 60, note || '', 2.1, TB.w - 4)}${rule(62)}
${row(66.5, t('Scale'), scale ? `1:${scale} (A3)` : t('not to scale'))}${row(71.5, t('Date'), date)}${row(76.5, t('Revision'), project.revisions?.at(-1)?.rev ?? '–')}
<text x="${TB.x + TB.w - 2}" y="${TB.y + 71.5}" font-size="6" font-weight="700" text-anchor="end">${esc(id ?? '')}</text>
<text x="${TB.x + TB.w - 2}" y="${TB.y + 76.5}" font-size="2.3" text-anchor="end">${of ? `${esc(t('sheet'))} ${n}/${of}` : ''}</text>${rule(78.5)}
${fitted(TB.x + 2, TB.y + 82.8, t('The registered electrical installer decides.'), 2.2, TB.w - 4)}</g>`;
}

/**
 * One sheet. body: SVG in paper mm inside AREA; legend: SVG in paper mm inside LEGEND_BOX; meta: { id, n, of, title, place,
 * scale (null = not to scale), date, note, north: show the arrow }; css for the drawing.
 */
export function sheetSVG(project, { body, legend = '', css = '', ...meta }, t = ident) {
  const north = meta.north && Number.isFinite(project.north) ? project.north : null;
  return `<svg xmlns="http://www.w3.org/2000/svg" class="a3" data-sheet="${esc(meta.id ?? '')}" width="${A3.w}mm" height="${A3.h}mm" viewBox="0 0 ${A3.w} ${A3.h}" font-family="system-ui,-apple-system,Segoe UI,Roboto,sans-serif">
<style>${css}</style>
<rect width="${A3.w}" height="${A3.h}" fill="#fff"/>
${body}
<rect class="frame" x="${FRAME.x}" y="${FRAME.y}" width="${FRAME.w}" height="${FRAME.h}" fill="none" stroke="#000" stroke-width="0.5"/>
<path d="M ${TB.x} ${FRAME.y} v ${FRAME.h}" stroke="#000" stroke-width="0.3"/>
${legend ? `<text x="${LEGEND_BOX.x}" y="${FRAME.y + 7}" font-size="4.2" font-weight="700">${esc(t('Legend'))}</text>` : ''}
${legend}
${meta.scale ? scaleBar(meta.scale, TB.x + 5, TB.y - 6) : ''}${north == null ? '' : northArrow(TB.x + TB.w - 9, TB.y - 9, north, t)}
${titleBlock(project, /** @type {any} */ (meta), t)}
</svg>`;
}
