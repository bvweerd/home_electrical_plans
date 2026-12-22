// Shared helpers for the Node tools: load the YAML data and PNG images without a browser.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { load } from 'js-yaml';
import { PNG } from 'pngjs';

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
export const readYaml = (rel) => load(fs.readFileSync(path.join(ROOT, rel), 'utf8'));
export const readPng = (rel) => PNG.sync.read(fs.readFileSync(path.join(ROOT, rel)));
export function loadData() {
  return {
    rooms: readYaml('rules/room_types.yaml'),
    placement: readYaml('rules/placement.yaml'),
    catalog: readYaml('catalog/materials_se.yaml'),
    why: readYaml('rules/why.yaml'),
    labour: readYaml('rules/labour.yaml'),
  };
}
