// What the tools that every app shares (npm run common) have to know about this one.
import { newProject } from '../app/js/core/model.js';

export default {
  repo: 'home_electrical_plans', home: 'app', js: 'app/js', main: 'js/ui/main.js',
  /** What belongs to the site, and so to the copy for offline use and to the package for Nextcloud. */
  folders: ['app', 'rules', 'catalog'],
  // tools/layers.mjs: a module imports only from its own layer or from these
  layers: {
    allow: { core: [], import: ['core'], suggest: ['core'], analysis: ['core', 'import', 'suggest'], output: ['core', 'import', 'suggest', 'analysis'], ui: ['core', 'import', 'suggest', 'analysis', 'output'] },
    browser: ['ui'], lines: 150, chars: 15000, large: ['runChecks', 'detectPlan', 'field'],
  },
  nextcloud: {
    id: 'home_electrical_plans',
    page: (/** @type {string} */ html) => html.replace('href="../index.html"', 'href="https://bvweerd.github.io/home_electrical_plans/" target="_blank" rel="noopener"'),
    /** The picture of the example, which the site has in docs/ (EXAMPLE_PICTURE in ui/main.js). */
    /** The plan of + in the Nextcloud app of a phone (nextcloud/lib/Direct/Creator.php). */
    empty: () => newProject(),
  },
};
