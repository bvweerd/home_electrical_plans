// The drawing set on A3 sheets: installation drawings, conduit routes, wall elevations, consumer units with their single-line
// diagram. Every sheet has its number, "sheet n/of" and the same title block (sheet.js); it prints at 100 % on A3.
import { renderSheet, panelName, roomText, withTerm } from './drawing.js';
import { sheetSVG, AREA, LEGEND_BOX } from './sheet.js';
import { elevationsSvg, elevationRooms, CODES } from './elevation.js';
import { panelLayoutSVG, singleLineSVG, deviceLegend } from './panel.js';

const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
const ident = (s) => s;
const n2 = (v) => (Math.round(v * 100) / 100).toString();
const GAP = 6;
/** Groups in one row of the single-line diagram on A3: its texts stay about 2 mm high. */
const PER_ROW = 18;
/** Drawing numbers: E60 = electricity and telecom together, as in the numbering of Swedish construction documents (docs/swedish-standards.md § 7). */
const number = (n) => `E60-${String(n).padStart(2, '0')}`;

/** An SVG string as a view with its size on paper: mmPer = mm per unit of its viewBox. */
function view(svg, mmPer) {
  const [, x, y, w, h] = /viewBox="([-\d.]+) ([-\d.]+) ([-\d.]+) ([-\d.]+)"/.exec(svg).map(Number);
  const attrs = /^<svg([^>]*)>/.exec(svg)[1].replace(/ (xmlns|class|viewBox|width|height)="[^"]*"/g, '');
  return { w: w * mmPer, h: h * mmPer, at: (px, py) => `<svg x="${n2(px)}" y="${n2(py)}" width="${n2(w * mmPer)}" height="${n2(h * mmPer)}" viewBox="${x} ${y} ${w} ${h}"${attrs}>${svg.replace(/^<svg[^>]*>/, '').replace(/<\/svg>\s*$/, '')}</svg>` };
}
/** mm per unit so that a drawing without a scale fills the area, at most `most`. */
const fill = (svg, most) => { const v = view(svg, 1); return view(svg, Math.min(most, AREA.w / v.w, AREA.h / v.h)); };

/** Views under each other, on as many sheets as they need: the bodies. */
function stack(views) {
  const pages = [];
  let y = Infinity;
  for (const v of views) {
    if (y + v.h > AREA.y + AREA.h + 0.01) { pages.push(''); y = AREA.y; }
    pages[pages.length - 1] += v.at(AREA.x, y);
    y += v.h + GAP;
  }
  return pages;
}

function elevationSheets(project, building, floor, rules, t) {
  const svgs = elevationRooms(floor).map((r) => elevationsSvg(project, floor, r, rules, { t, title: r.name ? t(r.name) : roomText(r.type ?? '', t) }));
  if (!svgs.length) return [];
  // one scale for the floor: the first at which every room fits a sheet
  const scale = [50, 100].find((s) => svgs.every((x) => { const v = view(x, 1000 / s); return v.w <= AREA.w + 0.5 && v.h <= AREA.h; })) ?? 100;
  const legend = CODES.map(([code, label], i) => `<text x="${LEGEND_BOX.x}" y="${n2(LEGEND_BOX.y + 2 + i * 4.6)}" font-size="2.4"><tspan font-weight="700">${code}</tspan><tspan x="${LEGEND_BOX.x + 9}">${esc(t(label))}</tspan></text>`).join('');
  return stack(svgs.map((x) => view(x, 1000 / scale))).map((body) => ({ kind: 'elevation', title: withTerm(t('Wall elevations'), t('väggvyer')), place: `${t(building.name)} · ${t(floor.name)}`, scale, body, legend }));
}

function boardSheets(project, analysis, board, t) {
  const single = fill(singleLineSVG(project, analysis.plan, board, t, { perRow: PER_ROW }), 0.36);
  // the consumer unit under the diagram when it stays readable there, else on its own sheet
  const front = panelLayoutSVG(analysis.plan, board, t), left = (AREA.h - single.h - GAP) / view(front, 1).h;
  const layout = fill(front, left >= 0.3 ? Math.min(0.62, left) : 0.62);
  const legend = deviceLegend(t).map(([symbol, label], i) => `<g transform="translate(${LEGEND_BOX.x} ${LEGEND_BOX.y + i * 13}) scale(0.35)">${symbol}</g><text x="${LEGEND_BOX.x + 11}" y="${LEGEND_BOX.y + 7 + i * 13}" font-size="2.4">${esc(label)}</text>`).join('');
  return stack([single, layout]).map((body) => ({ kind: 'board', title: t('Single-line diagram and consumer unit'), place: panelName(board.panel, t), scale: null, body, legend }));
}

/**
 * The set of a project: [{ id, kind: 'plan' | 'routes' | 'elevation' | 'board', title, svg }].
 */
export function drawingSet(project, analysis, rules, { t = ident, date = new Date().toISOString().slice(0, 10) } = {}) {
  const floors = project.buildings.flatMap((b) => b.floors.filter((f) => f.rooms.length || f.points.length).map((f) => [b, f]));
  const plan = (kind, sheet) => floors.map(([b, f]) => ({ kind, title: t(sheet ? 'Conduit routes' : 'Installation drawing'), make: (m) => renderSheet(project, b, f, { analysis, t, date, sheet, ...m }) }));
  const made = (v) => ({ kind: v.kind, title: v.title, make: (m) => sheetSVG(project, { ...v, ...m, date }, t) });
  const list = [
    ...plan('plan'), ...plan('routes', 'trace'),
    ...floors.flatMap(([b, f]) => elevationSheets(project, b, f, rules, t)).map(made),
    ...analysis.plan.boards.filter((b) => b.circuits.length).flatMap((b) => boardSheets(project, analysis, b, t)).map(made),
  ];
  return list.map(({ kind, title, make }, i) => ({ id: number(i + 1), kind, title, svg: make({ id: number(i + 1), n: i + 1, of: list.length }) }));
}

/** The set as one HTML document that prints as A3 landscape pages without a margin (the frame has its own). */
export function printableSet(sheets, title, t = ident) {
  return `<!DOCTYPE html><html><head><meta charset="utf-8"><title>${esc(title)}</title><style>
@page{size:420mm 297mm;margin:0}body{margin:0}.page{width:420mm;height:297mm;overflow:hidden;break-after:page}.page:last-child{break-after:auto}.page>svg{display:block}
.noprint{font-family:system-ui,sans-serif;font-size:14px;padding:8px 16px;margin:0;color:#fff}
@media screen{body{background:#666}.page{margin:12px auto;box-shadow:0 0 6px #222}}@media print{.noprint{display:none}}
</style></head><body><p class="noprint">${esc(t('Print on A3 at 100 % (actual size): only then is the scale true. Smaller? Measure with the scale bar.'))}</p>
${sheets.map((s) => `<div class="page">${s.svg}</div>`).join('\n')}</body></html>`;
}
