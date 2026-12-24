// In Files of Nextcloud: a click on a plan opens it in its app. Nextcloud keeps its file actions in a list on the page; the
// function that adds one is only for apps with a build step.
(() => {
	const actions = ((window._nc_files_scope ??= {}).v4_0 ??= {}).fileActions ??= new Map();
	for (const el of document.querySelectorAll('input[id^="initial-state-"][id$="-planfile"]')) {
		const { id, ext, label, url, icon } = JSON.parse(new TextDecoder().decode(Uint8Array.from(atob(el.value), (c) => c.charCodeAt(0))));
		if (actions.has(id)) continue;
		actions.set(id, {
			id, order: -100, default: 'default', displayName: () => label, iconSvgInline: () => icon,
			enabled: ({ nodes }) => nodes.length === 1 && nodes[0].basename.endsWith(ext),
			exec: async ({ nodes }) => { window.location.assign(url + (nodes[0].id ?? nodes[0].fileid)); return null; },
		});
	}
})();
