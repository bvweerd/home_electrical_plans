// The notes, photos and remarks, and the light per room, as a part of the report.
import { floorsOf, findById } from '../core/model.js';
import { POINT_TYPES, FIXTURE_TYPES, ROOM_TYPES } from '../core/types.js';
import { lightRooms } from '../analysis/light.js';
import { panelName } from './drawing.js';

const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);

function what(floor, kind, o, t) {
  const room = kind === 'rooms' ? null : floor.rooms.find((r) => r.id === o.roomId);
  const name = kind === 'rooms' ? o.name || t(ROOM_TYPES[o.type] ?? 'Room') : kind === 'panels' ? panelName(o, t) : t((kind === 'points' ? POINT_TYPES : FIXTURE_TYPES)[o.type]?.label ?? o.type);
  return [name, room && (room.name || t(ROOM_TYPES[room.type] ?? 'Room')), t(floor.name)].filter(Boolean).join(' · ');
}

/** HTML, or '' when there is nothing to tell. */
export function notesHTML(project, t) {
  const rows = [];
  for (const { floor } of floorsOf(project)) for (const kind of ['rooms', 'panels', 'points', 'fixtures']) for (const o of floor[kind]) {
    const photos = (o.photos ?? []).filter((x) => x.src);
    if (o.note || photos.length) rows.push(`<tr><td>${esc(what(floor, kind, o, t))}</td><td>${esc(o.note ?? '').replace(/\n/g, '<br>')}${photos.map((x) => `<img src="${esc(x.src)}" alt="" style="display:block;max-width:80mm;max-height:80mm;margin:4px 0">`).join('')}</td></tr>`);
  }
  const remarks = (project.comments ?? []).map((c) => {
    const f = c.object ? findById(project, c.object) : null;
    return `<tr><td>${esc(f ? what(f.floor, f.kind, f.obj, t) : t(c.object ? 'no longer on the plan' : 'the whole plan'))}</td><td>${esc(c.text)}<br><span class="note">${esc([c.by, c.date?.slice(0, 10), t(c.done ? 'Done' : 'open')].filter(Boolean).join(' · '))}</span></td></tr>`;
  });
  return (rows.length ? `<h2>${esc(t('Notes and photos'))}</h2><table>${rows.join('')}</table>` : '') + (remarks.length ? `<h2>${esc(t('Remarks'))}</h2><table>${remarks.join('')}</table>` : '');
}

/** The light per room with a lamp whose lumens are filled in; '' without any. */
export function lightHTML(project, rules, t) {
  const rows = lightRooms(project, rules).filter((r) => r.known);
  if (!rows.length) return '';
  const head = ['Room', 'Area (m²)', 'Lamps', 'Light (lumen)', 'Average (lux)', 'Usual (lux)'].map((h) => `<th>${esc(t(h))}</th>`).join('');
  return `<h2>${esc(t('Light per room'))}</h2><p class="note">${esc(t('Guidance, not a requirement: an average, not how the light is spread.'))}</p><table><tr>${head}</tr>${rows.map((r) => `<tr><td>${esc(t(r.name))}</td>`
    + `<td class="num">${r.m2.toFixed(1)}</td><td class="num">${r.known}/${r.lamps}</td><td class="num">${r.planned}</td><td class="num">${r.gives}</td><td class="num">${r.lux.join('–')}</td></tr>`).join('')}</table>`;
}
