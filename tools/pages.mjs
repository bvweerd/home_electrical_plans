// npm run pages: the pages for search engines, as plain HTML. The app itself is one page that shows nothing without a script.
//   index.html (English), nl/index.html, sv/index.html   the landing page
//   <language>/<slug>/index.html                          a room or a subject of pages-texts.mjs, with drawings of the example home
//   sitemap.xml
// --check only compares (npm run check). Drawings, points and groups are what the app makes of tools/pages-home.mjs; sizes come from rules/.
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { ROOT, loadData } from './lib.mjs';
import { exampleHome } from './pages-home.mjs';
import { PAGES, HEIGHTS, OWN_WORK } from './pages-texts.mjs';
import { analyse } from '../app/js/analysis/index.js';
import { explain } from '../app/js/core/why.js';
import { APPLIANCES, POINT_TYPES, ROOM_TYPES } from '../app/js/core/types.js';
import { DRAWING_CSS, legendSvg, linkLegend, renderFloor, roomText, usedSymbols } from '../app/js/output/drawing.js';
import { CODES as WALL_CODES, elevationsSvg, roomElevations } from '../app/js/output/elevation.js';
import { panelLayoutSVG } from '../app/js/output/panel.js';
import { scheduleRows } from '../app/js/output/schedule.js';
import { t, setLanguage, missing } from '../app/js/ui/i18n.js';

export const SITE = 'https://bvweerd.github.io/home_electrical_plans/';
const KOFI = 'https://ko-fi.com/bvweerd', PLANS = 'https://bvweerd.github.io/Buildplans/', GARDEN = 'https://bvweerd.github.io/moestuin_planner/', TIMBER = 'https://bvweerd.github.io/timber_frame_construction/';
const CODES = ['en', 'nl', 'sv'], NAMES = { en: 'English', nl: 'Nederlands', sv: 'Svenska' }, LOCALE = { en: 'en-GB', nl: 'nl-NL', sv: 'sv-SE' };
const ICON = "data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24'%3E%3Cpath d='M13 2 4 14h7l-1 8 9-12h-7z' fill='%230b6e4f'/%3E%3C/svg%3E";
let lang = 'en';
const L = (texts) => texts[CODES.indexOf(lang)];
const fill = (texts, v) => L(texts).replace(/\{(\w+)\}/g, (m, k) => { if (!(k in v)) throw new Error(`no value for ${m} in "${texts[0]}"`); return v[k]; });
const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const num = (x, d = 0) => x.toLocaleString(LOCALE[lang], { minimumFractionDigits: 0, maximumFractionDigits: d });
const homeOf = (l) => (l === 'en' ? '' : `${l}/`);
const folderOf = (l, x) => `${l}/${x.slug[CODES.indexOf(l)]}/`;
const appUrl = (up) => `${up}app/${lang === 'en' ? '' : `?lang=${lang}`}`;

const WARNING = ['<b>A planning basis, not a design you can build from.</b> The defaults follow Swedish standards and practice; other countries have rules of their own. In Sweden a registered electrical installation company does the fixed installation and decides.',
  '<b>Een basis om mee te plannen, geen ontwerp om naar te installeren.</b> De uitgangspunten volgen de Zweedse normen en praktijk; in Nederland (NEN 1010) en België (AREI) gelden andere regels. In Zweden doet een geregistreerd installatiebedrijf de vaste installatie, en dat beslist.',
  '<b>Ett planeringsunderlag, inte en färdig projektering.</b> Förslagen följer svensk standard och praxis. Fast installation görs av ett registrerat elinstallationsföretag, och det är elektrikern som beslutar.'];

function layout({ folders, title, description, image, crumbs = [], body }) {
  const here = folders[lang], up = '../'.repeat(here.split('/').length - 1);
  const content = body(up);
  const trail = crumbs.map(([name, folder], i) => ({ '@type': 'ListItem', position: i + 1, name, item: SITE + folder }));
  return `<!DOCTYPE html>
<html lang="${lang}">
<head>
<meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(title)}</title>
<meta name="description" content="${esc(description)}">
<link rel="canonical" href="${SITE}${here}">
${CODES.map((c) => `<link rel="alternate" hreflang="${c}" href="${SITE}${folders[c]}">`).join('\n')}
<link rel="alternate" hreflang="x-default" href="${SITE}${folders.en}">
<meta property="og:type" content="website"><meta property="og:site_name" content="Home Electrical Plans"><meta property="og:title" content="${esc(title)}">
<meta property="og:description" content="${esc(description)}"><meta property="og:url" content="${SITE}${here}"><meta property="og:image" content="${SITE}${image}">
<meta name="twitter:card" content="summary_large_image">
${trail.length ? `<script type="application/ld+json">${JSON.stringify({ '@context': 'https://schema.org', '@type': 'BreadcrumbList', itemListElement: trail }).replace(/</g, '\\u003c')}</script>\n` : ''}<link rel="icon" href="${ICON}"><link rel="stylesheet" href="${up}site/pages.css">${/class="drawing/.test(content) ? `<style>${DRAWING_CSS.replace(/\/\*.*?\*\//g, '').trim()}</style>` : ''}
</head>
<body>
<header><a class="mark" href="${up}${homeOf(lang) || './'}">Home Electrical Plans</a>
<nav aria-label="${L(['Site', 'Site', 'Webbplats'])}"><a href="${appUrl(up)}">${L(['Open the app', 'Open de app', 'Öppna appen'])}</a><a href="${KOFI}" target="_blank" rel="noopener">${L(['Support on Ko-fi', 'Steun via Ko-fi', 'Stöd via Ko-fi'])}</a></nav>
<nav class="languages" aria-label="${L(['Language', 'Taal', 'Språk'])}">${CODES.map((c) => (c === lang ? `<span aria-current="true">${NAMES[c]}</span>` : `<a href="${up}${folders[c] || './'}" hreflang="${c}" lang="${c}">${NAMES[c]}</a>`)).join('')}</nav></header>
<main>
${crumbs.length ? `<nav class="crumbs" aria-label="${L(['You are here', 'Je bent hier', 'Du är här'])}">${crumbs.map(([name, folder], i) => (i < crumbs.length - 1 ? `<a href="${up}${folder || './'}">${esc(name)}</a> › ` : `<span aria-current="page">${esc(name)}</span>`)).join('')}</nav>\n` : ''}${content}
<aside class="support"><h2>${L(['Free, without ads', 'Gratis en zonder reclame', 'Gratis och utan reklam'])}</h2><p>${L(['The app is free for personal use, without an account, and your plan stays in your browser. Is it useful to you? A coffee helps to keep it going.', 'De app is gratis voor eigen gebruik, zonder account, en je plan blijft in je eigen browser. Heb je er iets aan? Met een kop koffie help je hem in de lucht te houden.', 'Appen är gratis för privat bruk, utan konto, och din plan stannar i din webbläsare. Har du nytta av den? En kopp kaffe hjälper den att leva vidare.'])}</p>
<p><a class="button" href="${KOFI}" target="_blank" rel="noopener">${L(['Buy me a coffee on Ko-fi', 'Trakteer me op een koffie via Ko-fi', 'Bjud mig på en kaffe via Ko-fi'])}</a></p></aside>
</main>
<footer><p>${L(['Also by the same maker:', 'Ook van dezelfde maker:', 'Också från samma upphovsperson:'])} <a href="${TIMBER}${homeOf(lang)}">${L(['timber frame house design', 'houtskeletbouw ontwerpen', 'rita hus med regelstomme'])}</a> · <a href="${PLANS}${homeOf(lang)}">${L(['building plans for furniture, sheds and greenhouses', 'bouwtekeningen voor meubels, schuren en kassen', 'ritningar för möbler, förråd och växthus'])}</a> · <a href="${GARDEN}${homeOf(lang)}">${L(['kitchen garden planner', 'moestuinplanner', 'planera köksträdgården'])}</a></p>
<p>© 2026 bvweerd – ${L(['personal, non-commercial use allowed, see', 'eigen, niet-commercieel gebruik toegestaan, zie', 'privat, icke-kommersiellt bruk tillåtet, se'])} <a href="${up}LICENSE">LICENSE</a> · <a href="https://github.com/bvweerd/home_electrical_plans">${L(['Source and documentation', 'Broncode en documentatie', 'Källkod och dokumentation'])}</a></p></footer>
</body>
</html>
`;
}


// ---------- the example home ----------
const data = loadData(), cl = data.placement.clearances;
const home = exampleHome(data), an = analyse(home, data), house = home.buildings[0], floor = house.floors[0], garage = home.buildings[1].floors[0];
const areaOf = (f) => { const xs = f.walls.flatMap((w) => [w.a.x, w.b.x]), ys = f.walls.flatMap((w) => [w.a.y, w.b.y]); return (Math.max(...xs) - Math.min(...xs)) * (Math.max(...ys) - Math.min(...ys)); };
const h = (key) => Math.round(data.placement.heights[key].default * 1000);
const dataPoints = floor.points.filter((p) => p.type === 'data');
/** The numbers in the texts. */
const VALUES = {
  worktop: h('worktop_outlet'), dishwasher: h('dishwasher'), fridge: h('fridge'), bedside: h('bedside'), mirror: h('mirror_outlet'), washer: h('washing_machine'), switch: h('switch'),
  keepout: cl.hob_sink_keepout * 1000, frame: cl.switch_from_door_frame * 1000, corner: cl.from_inside_corner * 1000, wall: cl.furnishable_wall_min, smoke: cl.smoke_from_wall,
  large: data.placement.counts.living_second_ceiling_m2, hall: data.placement.counts.ceiling_per_hall_length, feed: data.placement.circuits.sub_panel.ground_cable, boxes: data.placement.circuits.general.max_boxes, spare: data.placement.panel.spare_share * 100, link: data.placement.limits.data_link_m,
  fuse: home.settings.mainFuse, left: Math.floor(an.load.evWithBalancingA), area: Math.round(areaOf(floor)), n: an.plan.boards[0].circuits.length,
  data: dataPoints.reduce((n, p) => n + (p.ports ?? POINT_TYPES.data.ports), 0), rooms: new Set(dataPoints.map((p) => p.roomId)).size, ap: floor.points.filter((p) => p.type === 'ap').length,
};
const values = () => Object.fromEntries(Object.entries(VALUES).map(([k, v]) => [k, typeof v === 'number' ? (v >= 1000 ? String(v) : num(v, 1)) : v]));
/** What is wrong in the example home: only that groups lie close together, which holds for every consumer unit. */
const problems = () => an.checks.filter((c) => c.level === 'error' || (c.level === 'warn' && c.code !== 'iz_group')).map((c) => `${c.code}: ${c.text}`);

/** A drawing without the ids of this run, in a frame that scrolls sideways on a small screen. */
const frame = (svg, name, caption, wide = 0) => `<figure><div class="drawing" tabindex="0" role="group" aria-label="${esc(name)}">${svg.replace(/ data-(id|link)="[^"]*"/g, '').replace(/>\s*\n\s*</g, '><').replace('<svg ', `<svg role="img" aria-label="${esc(name)}"${wide ? ` style="min-width:${wide}px"` : ''} `)}</div><figcaption>${caption}</figcaption></figure>`;
const LAYERS = ['rooms', 'fixtures', 'points', 'labels'];
/** The floor with only the points that `keep` wants. */
function plan(building, f, { keep = () => true, panels = true, rooms = null, layers = [...LAYERS, 'links'], margin = 1.15, wide = 720 }, name, caption) {
  const part = { ...f, points: f.points.filter(keep), panels: panels ? f.panels : [], ...(rooms ? { rooms: f.rooms.filter((r) => rooms.has(r.id)), fixtures: f.fixtures.filter((x) => rooms.has(x.roomId)) } : {}) };
  const around = rooms ? part.rooms.flatMap((r) => r.poly) : f.walls.flatMap((w) => [w.a, w.b]);
  for (const p of part.points) around.push(p);
  const xs = around.map((q) => q.x), ys = around.map((q) => q.y), x = Math.min(...xs) - margin, y = Math.min(...ys) - margin, w = Math.max(...xs) + margin - x, d = Math.max(...ys) + margin - y;
  const body = renderFloor(home, { ...building, offset: { x: 0, y: 0 } }, part, { analysis: an, t, print: true, layers: new Set(layers) });
  return frame(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="${[x, y, w, d].map((v) => Math.round(v * 100) / 100).join(' ')}" width="${Math.round(Math.min(1060, w * 105))}">${body}</svg>`, name, caption, wide);
}
const NUMBERS = ['The number at a point is its group; a dashed line runs from a switch to its lights.', 'Het nummer bij een punt is de groep; een stippellijn loopt van een schakelaar naar zijn lampen.', 'Siffran vid en punkt är gruppen; en streckad linje går från strömbrytaren till lamporna.'];

const SOURCE = { practice: ['Swedish practice', 'Zweedse praktijk', 'svensk praxis'], 'Hager recommendation': ['recommended by Hager', 'aanbevolen door Hager', 'rekommenderas av Hager'], 'manufacturer instructions; practice': ['manufacturer; practice', 'fabrikant; praktijk', 'tillverkaren; praxis'], 'network company': ['grid operator', 'netbeheerder', 'nätägaren'], 'SS-EN 50173; older SS 437 01 46': ['SS-EN 50173', 'SS-EN 50173', 'SS-EN 50173'] };
const sourceText = (e) => (SOURCE[e.source] ? L(SOURCE[e.source]) : e.source.replace(' (Voltimum summary)', '')) + (e.verify ? ` ${L(['(to be confirmed)', '(nog te bevestigen)', '(ej bekräftat)'])}` : '');
/** The points of some rooms, equal ones together. */
function pointTable(points) {
  const rows = new Map();
  for (const p of points) {
    const e = explain(p.origin === 'rule:lights.hall' && garage.points.includes(p) ? 'rule:lights.centre' : p.origin, data.why), mm = p.h == null || POINT_TYPES[p.type].mount === 'ceiling' ? null : Math.round(p.h * 1000), key = [p.type, p.appliance, mm, e?.text].join('|');
    if (!rows.has(key)) rows.set(key, { p, e, mm, n: 0 });
    rows.get(key).n++;
  }
  return `<table class="points"><thead><tr><th>${L(['Point', 'Punt', 'Punkt'])}</th><th>${L(['Height (mm)', 'Hoogte (mm)', 'Höjd (mm)'])}</th><th>${L(['Why there', 'Waarom daar', 'Varför där'])}</th></tr></thead><tbody>${[...rows.values()].map(({ p, e, mm, n }) => `<tr><td>${n > 1 ? `${n} × ` : ''}${esc(p.type === 'ev_charger' ? t(APPLIANCES.ev.label) : [POINT_TYPES[p.type].label, APPLIANCES[p.appliance]?.label].filter(Boolean).map((q) => t(q)).join(': '))}</td><td>${mm ?? L(['ceiling', 'plafond', 'tak'])}</td><td>${e ? `${esc(t(e.text))} <span class="src">${esc(sourceText(e))}</span>` : ''}</td></tr>`).join('')}</tbody></table>
<p class="small">${L(['Heights from the finished floor to the middle of the box. An outlet is a double earthed one.', 'Hoogte van de afgewerkte vloer tot het midden van de doos. Een wandcontactdoos is dubbel en geaard.', 'Höjd från färdigt golv till dosans mitt. Ett uttag är ett jordat dubbeluttag.'])}</p>`;
}
const rowsOf = () => scheduleRows(home, an, t), circuitOf = new Map(an.plan.boards.flatMap((b) => b.circuits.map((c) => [c.key, c])));
function groupTable(rows, name) {
  const rcd = (r) => (r.rcd === 'RCBO' ? `${L(['own RCBO', 'eigen aardlekautomaat', 'egen personskyddsautomat'])}${r.rcdType ? `, ${L(['type', 'type', 'typ'])} ${r.rcdType}` : ''}` : r.rcd.replace('JFB', L(['RCD ', 'aardlek ', 'JFB '])));
  return `<div class="scroll" tabindex="0" role="group" aria-label="${esc(name)}"><table><thead><tr><th>${L(['No.', 'Nr.', 'Nr'])}</th><th>${L(['Group', 'Groep', 'Grupp'])}</th><th>${L(['Rooms', 'Ruimtes', 'Rum'])}</th><th>${L(['Breaker', 'Automaat', 'Säkring'])}</th><th>${L(['Residual current', 'Aardlek', 'Jordfel'])}</th><th>${L(['Cable', 'Kabel', 'Kabel'])}</th></tr></thead><tbody>${rows.map((r) => `<tr><td class="no">${r.board === 'C' ? '' : `${r.board}:`}${r.no}</td><td>${esc(r.label)}</td><td>${esc(r.rooms)}</td><td>${r.poles === '3P' ? '3 × ' : ''}${r.prot}</td><td>${esc(rcd(r))}</td><td>${r.cable}</td></tr>`).join('')}</tbody></table></div>`;
}

// ---------- the parts of a page that are no text ----------
const SHOW = {
  zones: () => { const z = data.placement.bathroom_zones, r1 = num(z.zone1_radius, 2), zh = num(z.zone_height, 2), z2 = num(z.zone2_extra, 2); return `<h2>${L(['The zones', 'De zones', 'Zonerna'])}</h2><div class="scroll" tabindex="0" role="group" aria-label="${L(['The zones', 'De zones', 'Zonerna'])}"><table><thead><tr><th>${L(['Zone', 'Zone', 'Zon'])}</th><th>${L(['Where', 'Waar', 'Var'])}</th><th>${L(['Protection', 'Bescherming', 'Kapsling'])}</th></tr></thead><tbody>
<tr><td>0</td><td>${L(['Inside the bath or the shower tray', 'In het bad of de douchebak', 'I badkaret eller duschkaret'])}</td><td>${z.ip.zone0}</td></tr>
<tr><td>1</td><td>${fill(['Above zone 0, up to {h} m; for a shower without a tray within {r} m of the shower head', 'Boven zone 0, tot {h} m hoog; bij een douche zonder bak binnen {r} m van de douchekop', 'Ovanför zon 0, upp till {h} m; för dusch utan kar inom {r} m från duschmunstycket'], { h: zh, r: r1 })}</td><td>${z.ip.zone1}</td></tr>
<tr><td>2</td><td>${fill(['{d} m beyond zone 1', '{d} m buiten zone 1', '{d} m utanför zon 1'], { d: z2 })}</td><td>${z.ip.zone2}</td></tr></tbody></table></div>
<p class="small">${fill(['Where water jets can reach: {ip}. The app keeps zone 2 beside a shower without a tray too, as a margin: editions of the standard differ there, and your electrician has the current one.', 'Waar waterstralen kunnen komen: {ip}. De app houdt zone 2 ook aan naast een douche zonder bak, als marge: de uitgaven van de norm verschillen daar, en je elektricien heeft de geldende.', 'Där vattenstrålar kan träffa: {ip}. Appen räknar med zon 2 även vid dusch utan kar, som marginal: utgåvorna av standarden skiljer sig där, och elektrikern har den gällande.'], { ip: z.ip.water_jets })}</p>`; },
  heights: () => { const H = data.placement.heights, sill = 0.8 + H.window_outlet.relative_to_sill; return `<h2>${L(['Heights in millimetres', 'Hoogtes in millimeters', 'Höjder i millimeter'])}</h2><table><thead><tr><th>${L(['Point', 'Punt', 'Punkt'])}</th><th>${L(['Usual', 'Gebruikelijk', 'Vanligt'])}</th><th>${L(['Range', 'Bereik', 'Spann'])}</th></tr></thead><tbody>${HEIGHTS.map(([k, name]) => { const q = H[k]; return `<tr><td>${esc(L(name))}</td><td>${k === 'window_outlet' ? fill(['{h} (100 below the sill)', '{h} (100 onder de vensterbank)', '{h} (100 under fönsterbänken)'], { h: Math.round(sill * 1000) }) : Math.round(q.default * 1000)}</td><td>${q.min ? `${Math.round(q.min * 1000)}–${Math.round(q.max * 1000)}` : ''}</td></tr>`; }).join('')}</tbody></table>
<p class="small">${L(['The starting values of the app, from Swedish practice.', 'De beginwaarden van de app, uit de Zweedse praktijk.', 'Appens utgångsvärden, från svensk praxis.'])}</p>
${wallsOf(floor.rooms.find((r) => r.type === 'kitchen'), L(['Example: the walls of a kitchen', 'Voorbeeld: de wanden van een keuken', 'Exempel: väggarna i ett kök']))}`; },
  panel: () => `<h2>${L(['The consumer unit', 'De groepenkast', 'Elcentralen'])}</h2>${frame(panelLayoutSVG(an.plan, an.plan.boards[0], t).replace(/ width="[\d.]+" height="[\d.]+"/, ' width="640"'), L(['Layout of the consumer unit', 'Indeling van de groepenkast', 'Elcentralens layout']), L(['Blue: RCDs. Green: groups with their own RCBO. Yellow: surge protection.', 'Blauw: aardlekschakelaars. Groen: groepen met een eigen aardlekautomaat. Geel: overspanningsbeveiliging.', 'Blått: jordfelsbrytare. Grönt: grupper med egen personskyddsautomat. Gult: överspänningsskydd.']), 480)}`,
  groups: () => { const name = L(['Group schedule', 'Groepenschema', 'Gruppförteckning']); return `<h2>${name}</h2>${groupTable(rowsOf(), name)}<p class="small">${L(['U1 is the sub-panel in the garage. Groups whose cables lie bundled for some length heat each other; the app says where a thicker cable or more space is needed, and the electrician checks it.', 'U1 is de onderverdeelkast in de garage. Groepen waarvan de kabels over enige lengte gebundeld liggen, verwarmen elkaar; de app zegt waar een dikkere kabel of meer ruimte nodig is, en de elektricien controleert dat.', 'U1 är undercentralen i garaget. Grupper vars kablar ligger buntade en sträcka värmer varandra; appen visar var grövre kabel eller mer avstånd behövs, och elektrikern kontrollerar det.'])}</p>`; },
  ev: () => { const name = L(['The group of the charger in the example', 'De groep van de laadpaal in het voorbeeld', 'Laddboxens grupp i exemplet']); return `<h2>${name}</h2>${groupTable(rowsOf().filter((r) => /^ev:/.test(r.key) || (r.board === 'C' && circuitOf.get(r.key)?.kind === 'feed')), name)}<p class="small">${L(['The charger hangs on the wall of the garage, which has a sub-panel (U1) of its own. Without a garage it gets a group in the consumer unit of the house.', 'De laadpaal hangt aan de garage, die een eigen onderverdeelkast (U1) heeft. Zonder garage krijgt hij een groep in de groepenkast van het huis.', 'Laddboxen sitter på garaget, som har en egen undercentral (U1). Utan garage får den en grupp i husets elcentral.'])}</p>${plan(home.buildings[1], garage, { keep: (p) => p.type === 'ev_charger', layers: LAYERS, margin: 1.1, wide: 0 }, L(['Garage with the charger outside', 'Garage met de laadpaal buiten', 'Garage med laddboxen utanpå']), L(['The charger (EV) at the parking place, the sub-panel inside.', 'De laadpaal (EV) bij de parkeerplaats, de onderverdeelkast binnen.', 'Laddboxen (EV) vid parkeringen, undercentralen inne.']))}`; },
  windows: () => plan(house, floor, { keep: (p) => p.type === 'window_outlet' || p.rule === 'switch.window_outlets', panels: false }, L(['Plan with the window outlets', 'Plattegrond met de raamcontactdozen', 'Planritning med fönsteruttagen']), L(['Only the window outlets, and the switch at the front door that turns them on.', 'Alleen de raamcontactdozen, en de schakelaar bij de voordeur die ze aanzet.', 'Bara fönsteruttagen, och strömbrytaren vid ytterdörren som tänder dem.'])),
  network: () => plan(house, { ...floor, panels: floor.panels.filter((p) => p.kind === 'media') }, { keep: (p) => ['data', 'ap'].includes(p.type), layers: LAYERS }, L(['Plan with the network points', 'Plattegrond met de netwerkpunten', 'Planritning med nätverkspunkterna']), L(['2×RJ: a double network outlet. AP: access point in the ceiling. IT: the media cabinet.', '2×RJ: een dubbele netwerkaansluiting. AP: accesspoint in het plafond. IT: de mediakast.', '2×RJ: dubbelt datauttag. AP: accesspunkt i taket. IT: mediacentralen.'])),
  plan: () => wholePlan(),
  legend: () => { const used = usedSymbols([floor, garage]), n = used.size, H = n * 0.55 + 0.6, name = L(['Symbols on the drawing', 'Symbolen op de tekening', 'Symboler på ritningen']); return `<h2>${name}</h2>${frame(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="-0.1 -0.4 7.2 ${Math.round(H * 100) / 100}" width="560">${legendSvg(t, 0, 0, used)}${linkLegend(t, 0, n * 0.55)}</svg>`, name, L(['Based on IEC 60617 (SS-EN 60617), as Swedish installation drawings use them.', 'Gebaseerd op IEC 60617 (SS-EN 60617), zoals op Zweedse installatietekeningen.', 'Baserade på IEC 60617 (SS-EN 60617), som på svenska installationsritningar.']))}`; },
  own: () => `<div class="cols"><div class="card"><h2>${L(['You may', 'Dit mag je', 'Det här får du göra'])}</h2><ul>${OWN_WORK.may.map((x) => `<li>${L(x)}</li>`).join('')}</ul><p class="small">${L(['Only if you know how, and when the work can be checked properly afterwards. In doubt: hire a company.', 'Alleen als je weet hoe het moet, en als het werk achteraf goed te controleren is. Bij twijfel: een bedrijf inschakelen.', 'Bara om du vet hur man gör och arbetet kan kontrolleras ordentligt efteråt. Är du osäker: anlita ett företag.'])}</p></div><div class="card"><h2>${L(['Only a registered company may', 'Dit mag alleen een geregistreerd bedrijf', 'Det här får bara ett registrerat företag göra'])}</h2><ul>${OWN_WORK.not.map((x) => `<li>${L(x)}</li>`).join('')}</ul></div></div>`,
};
const wholePlan = () => plan(house, floor, {}, L(['Electrical plan of the example home', 'Elektrische tekening van het voorbeeldhuis', 'Elritning av exempelhuset']), `${fill(['Example home of {a} m²: everything on it is a suggestion of the app.', 'Voorbeeldhuis van {a} m²: alles wat erop staat is een voorstel van de app.', 'Exempelhus på {a} m²: allt på ritningen är appens förslag.'], { a: num(VALUES.area) })} ${L(NUMBERS)}`);
function wallsOf(room, title) {
  const used = new Set(roomElevations(home, floor, room, data).flatMap((e) => e.boxes.map((b) => b.p.type)));
  const codes = WALL_CODES.filter(([, label]) => [...used].some((type) => POINT_TYPES[type].label === label)).map(([code, label]) => `${code} ${esc(t(label).toLowerCase())}`).join(', ');
  return `<h2>${title}</h2>${frame(elevationsSvg(home, floor, room, data, { t }), title, `${codes}. ${L(['Sizes in mm.', 'Maten in mm.', 'Mått i mm.'])}`, 900)}`;
}

function subjectPage(x) {
  const title = L(x.h1), here = folderOf(lang, x), lead = fill(x.lead, values()), outside = x.room === 'garage';
  const f = outside ? garage : floor, rooms = x.room ? [f.rooms.find((r) => r.type === x.room), ...(x.also ? [f.rooms.find((r) => r.type === x.also)] : [])] : [], ids = new Set(rooms.map((r) => r.id));
  const points = f.points.filter((p) => ids.has(p.roomId)), pids = new Set(points.map((p) => p.id)), groups = L(['The groups behind it', 'De groepen erachter', 'Grupperna bakom']);
  const first = lead.match(/^.*?[.:?!](?= |$)(?: .*?[.:?!](?= |$))?/)?.[0] ?? lead;
  return layout({
    folders: Object.fromEntries(CODES.map((c) => [c, folderOf(c, x)])), image: 'site/preview.png', title,
    description: first.length <= 165 ? first : first.match(/^.*?[.:?!](?= |$)/)[0], crumbs: [['Home Electrical Plans', homeOf(lang)], [L(x.name), here]],
    body: (up) => `<h1>${esc(title)}</h1>
<p class="lead">${esc(lead)}</p>
<h2>${L(['What to think of', 'Waar je aan moet denken', 'Att tänka på'])}</h2>
<ul class="think">${x.points.map((p) => `<li>${esc(fill(p, values()))}</li>`).join('')}</ul>
<p class="note">${L(WARNING)}</p>
${rooms.length ? `<h2>${fill(['An example: {a} m²', 'Een voorbeeld: {a} m²', 'Ett exempel: {a} m²'], { a: num(rooms.reduce((s, r) => s + roomArea(r), 0), 1) })}</h2>
${plan(outside ? home.buildings[1] : house, f, { keep: (p) => ids.has(p.roomId), rooms: ids, margin: outside ? 1.1 : 0.7, wide: 0, panels: outside || x.room === 'laundry' }, fill(['Electrical plan: {n}', 'Elektrische tekening: {n}', 'Elritning: {n}'], { n: L(x.name) }), L(NUMBERS))}
<h2>${L(['Every point, and why it is there', 'Elk punt, en waarom het daar zit', 'Varje punkt, och varför den sitter där'])}</h2>
${pointTable(points)}
${x.walls ? wallsOf(rooms[0], L(['The walls, with heights', 'De wanden, met hoogtes', 'Väggarna, med höjder'])) : ''}` : ''}
${(x.show ?? []).map((s) => SHOW[s]()).join('\n')}
${rooms.length ? `<h2>${groups}</h2>${groupTable(rowsOf().filter((r) => { const c = an.plan.boards.find((b) => b.circuits.some((q) => q.key === r.key && q.numberLabel === r.no))?.circuits.find((q) => q.key === r.key); return c?.points.some((id) => pids.has(id)) || (outside && c?.kind === 'feed'); }), groups)}` : ''}
<h2>${L(['Plan it for your own house', 'Plan het voor je eigen huis', 'Planera ditt eget hus'])}</h2>
<p>${L(['Upload your floor plan or draw it, and the app places the points, divides them over groups and makes the drawings and a shopping list. You can move, add and delete everything.', 'Upload je plattegrond of teken hem, en de app plaatst de punten, verdeelt ze over groepen en maakt de tekeningen en een boodschappenlijst. Je kunt alles verplaatsen, toevoegen en weghalen.', 'Ladda upp planritningen eller rita den, så placerar appen punkterna, delar in dem i grupper och gör ritningar och inköpslista. Allt går att flytta, lägga till och ta bort.'])}</p>
<p><a class="button" href="${appUrl(up)}">${L(['Open the app', 'Open de app', 'Öppna appen'])}</a></p>
<h2>${L(['Sources', 'Bronnen', 'Källor'])}</h2><ul class="sources">${x.sources.map(([n, url]) => `<li><a href="${url}" rel="noopener">${esc(n)}</a></li>`).join('')}</ul>
<h2>${L(['More about the installation', 'Meer over de installatie', 'Mer om elinstallationen'])}</h2><ul class="links">${PAGES.filter((y) => y !== x).map((y) => `<li><a href="${up}${folderOf(lang, y)}">${esc(L(y.name))}</a></li>`).join('')}</ul>`,
  });
}
const roomArea = (r) => Math.abs(r.poly.reduce((s, p, i) => { const q = r.poly[(i + 1) % r.poly.length]; return s + p.x * q.y - q.x * p.y; }, 0)) / 2;

// ---------- the landing page ----------
const STEPS = [
  [['The floor plan', 'De plattegrond', 'Planritningen'], ['Upload a picture or PDF and set the scale, or draw the rooms. The app reads walls, doors, windows and room names; you correct them.', 'Upload een afbeelding of pdf en stel de schaal in, of teken de kamers. De app leest wanden, deuren, ramen en kamernamen; jij verbetert ze.', 'Ladda upp en bild eller PDF och ställ in skalan, eller rita rummen. Appen läser in väggar, dörrar, fönster och rumsnamn; du rättar.']],
  [['The suggestion', 'Het voorstel', 'Förslaget'], ['One click places outlets, switches, lights, network and the consumer unit the Swedish way, and says why each one is there.', 'Eén klik plaatst stopcontacten, schakelaars, lampen, netwerk en de groepenkast op z’n Zweeds, en vertelt bij elk punt waarom het daar zit.', 'Ett klick placerar uttag, strömbrytare, belysning, nätverk och elcentral enligt svensk praxis, och förklarar varför varje punkt sitter där.']],
  [['Your choices', 'Jouw keuzes', 'Dina val'], ['Move, add and delete. Your own changes stay through every new suggestion, and the checks warn without undoing anything.', 'Verplaats, voeg toe en haal weg. Je eigen wijzigingen blijven bij elk nieuw voorstel staan, en de controles waarschuwen zonder iets terug te draaien.', 'Flytta, lägg till och ta bort. Dina egna ändringar ligger kvar vid varje nytt förslag, och kontrollerna varnar utan att ångra något.']],
  [['The documents', 'De documenten', 'Handlingarna'], ['A3 drawings at a true scale, wall elevations, group schedule, single-line diagram, cable lengths and a shopping list with prices of Swedish stores.', 'A3-tekeningen op schaal, wandaanzichten, groepenschema, eenlijnschema, kabellengtes en een boodschappenlijst met prijzen van Zweedse winkels.', 'Skalenliga A3-ritningar, väggvyer, gruppförteckning, enlinjeschema, kabellängder och en inköpslista med priser från svenska butiker.']],
];
function homePage() {
  const card = (up) => (x) => `<li><a href="${up}${folderOf(lang, x)}"><strong>${esc(L(x.name))}</strong></a>${x.short ? `<span>${esc(L(x.short))}</span>` : `<span>${esc(L(x.h1).split(': ').slice(1).join(': '))}</span>`}</li>`;
  return layout({
    folders: Object.fromEntries(CODES.map((c) => [c, homeOf(c)])), image: 'site/preview.png',
    title: L(['Electrical plan for your house: free planner with drawings', 'Elektra in huis tekenen: gratis planner met groepenkast', 'Elritning till huset: gratis elplanerare med elcentral']),
    description: L(['Plan the electrical installation of a Swedish house, free in your browser: floor plan in; outlets, circuits, consumer unit, drawings and shopping list out.', 'Plan de elektra van een huis in Zweden, gratis in je browser: plattegrond erin; stopcontacten, groepen, groepenkast, tekeningen en boodschappenlijst eruit.', 'Planera elen i huset gratis i webbläsaren: planritning in; eluttag, grupper, elcentral, ritningar och inköpslista ut. Enligt svensk standard och praxis.']),
    body: (up) => `<h1>${L(['Plan the electrical installation of your house', 'Plan de elektra van je huis', 'Planera elen i ditt hus'])}</h1>
<p class="lead">${L(['From floor plan to electrical drawing, the Swedish way: the app suggests outlets, switches, lights, network and the consumer unit, room by room. You change what you like, and get drawings, a group schedule and a shopping list to discuss with your electrician.', 'Van plattegrond naar elektrische tekening, zoals ze dat in Zweden doen: de app stelt per kamer stopcontacten, schakelaars, lampen, netwerk en de groepenkast voor. Jij verandert wat je wilt en krijgt tekeningen, een groepenschema en een boodschappenlijst om met je elektricien te bespreken.', 'Från planritning till elritning: appen föreslår uttag, strömbrytare, belysning, nätverk och elcentral, rum för rum. Du ändrar det du vill och får ritningar, gruppförteckning och inköpslista att gå igenom med elektrikern.'])}</p>
<p><a class="button" href="${appUrl(up)}">${L(['Open the app', 'Open de app', 'Öppna appen'])}</a></p>
<p class="note">${L(WARNING)}</p>
${wholePlan()}
<h2>${L(['Room by room', 'Kamer voor kamer', 'Rum för rum'])}</h2><ul class="cards">${PAGES.filter((x) => x.room).map(card(up)).join('')}</ul>
<h2>${L(['The installation', 'De installatie', 'Installationen'])}</h2><ul class="cards">${PAGES.filter((x) => !x.room).map(card(up)).join('')}</ul>
<h2>${L(['How it works', 'Hoe het werkt', 'Så fungerar det'])}</h2>
<ol class="steps">${STEPS.map(([a, b]) => `<li><b>${L(a)}</b>${L(b)}</li>`).join('')}</ol>`,
  });
}

/** Every file (relative to the root) → content, the texts without a translation, and the problems in the example home. */
export function makePages() {
  const files = new Map(), lacking = [];
  const add = (folder, html) => { if (files.has(`${folder}index.html`)) throw new Error(`Two pages at ${folder}`); files.set(`${folder}index.html`, html); };
  for (lang of CODES) {
    setLanguage(lang, lang === 'en' ? {} : JSON.parse(fs.readFileSync(path.join(ROOT, `app/i18n/${lang}.json`), 'utf8')));
    add(homeOf(lang), homePage());
    for (const x of PAGES) add(folderOf(lang, x), subjectPage(x));
    lacking.push(...missing().map((s) => `${lang}: ${s}`));
  }
  lang = 'en'; setLanguage('en');
  files.set('sitemap.xml', `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
${[...files.keys()].map((f) => `<url><loc>${SITE}${f.replace('index.html', '')}</loc></url>`).join('\n')}
</urlset>
`);
  files.set('en/index.html', `<!DOCTYPE html>
<html lang="en"><head><meta charset="utf-8"><title>Home Electrical Plans</title><link rel="canonical" href="${SITE}"><meta http-equiv="refresh" content="0; url=../"></head><body><a href="../">Home Electrical Plans</a></body></html>
`);
  return { files, lacking, wrong: problems() };
}
/** The files in the repository that differ from the pages, and those in the language folders that are no page. */
export function stale(files) {
  const read = (f) => (fs.existsSync(path.join(ROOT, f)) ? fs.readFileSync(path.join(ROOT, f), 'utf8').replace(/\r\n/g, '\n') : '');
  const there = CODES.filter((l) => fs.existsSync(path.join(ROOT, l))).flatMap((l) => fs.readdirSync(path.join(ROOT, l), { recursive: true, withFileTypes: true }).filter((e) => e.isFile()).map((e) => path.relative(ROOT, path.join(e.parentPath, e.name)).split(path.sep).join('/')));
  return { old: [...files].filter(([f, text]) => read(f) !== text).map(([f]) => f), extra: there.filter((f) => !files.has(f)) };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const check = process.argv.includes('--check'), { files, lacking, wrong } = makePages(), { old, extra } = stale(files);
  for (const s of lacking) console.log(`no translation: ${s}`);
  for (const s of wrong) console.log(`a problem in the example home: ${s}`);
  if (check) for (const f of [...old, ...extra]) console.log(`${f} is old: npm run pages`);
  else {
    for (const f of old) { fs.mkdirSync(path.dirname(path.join(ROOT, f)), { recursive: true }); fs.writeFileSync(path.join(ROOT, f), files.get(f)); }
    for (const f of extra) fs.unlinkSync(path.join(ROOT, f));
  }
  console.log(`pages: ${files.size} files${check ? '' : `, ${old.length} written, ${extra.length} removed`}`);
  process.exit(lacking.length || wrong.length || (check && old.length + extra.length) ? 1 : 0);
}
