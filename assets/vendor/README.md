# Vendored third-party scripts

This app has no build step (see the root `README.md`), so a browser
dependency that isn't hand-written for this repo gets vendored here as a
plain file and loaded via a `<script>` tag in `index.html`, rather than
pulled from a third-party CDN at runtime -- the whole gate shouldn't depend
on some other host staying up/unchanged just to load.

## msal-browser.min.js

`@azure/msal-browser` v5.19.0 (MIT license, see `msal-browser.LICENSE.txt`),
the UMD build (`lib/msal-browser.min.js` in the published npm package),
unmodified except for this note. Attaches `window.msal` (`PublicClientApplication`,
etc.) -- see `assets/js/offline/onedrive-library.js` for how it's used
(the OneDrive-folder-link gate source, PBE_2026_2027/AGENTS.md).

To update: `npm view @azure/msal-browser version`, download
`https://registry.npmjs.org/@azure/msal-browser/-/msal-browser-<version>.tgz`,
take `package/lib/msal-browser.min.js` and `package/LICENSE` from the
tarball, replace both files here.

## yjs-bundle.min.js

Yjs 13.6 built together with lib0 and y-indexeddb (MIT; license texts in `licenses/yjs/`,
`licenses/lib0/`, `licenses/y-indexeddb/` at the repo root), the same build Score Keeper uses.
It is a vendored copy from the pbefocus.com repo (`shared/vendor/`), put here with
`assets/js/teams/` and `assets/css/pbe-builders.css` by `node scripts/sync-teams.mjs` there --
don't edit any of them here. It loads after the page is up and keeps the team and block list
shared with the other PBEfocus.com sites.
