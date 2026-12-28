# Resume

Static public resume site for Cristos Lianides-Chin, served with GitHub Pages at:

https://cristoslc.github.io/resume/

The page is plain HTML/CSS with a downloadable PDF. `index.html` is the public Network resume; `styles.css` is its local stylesheet; `Cristos-Lianides-Chin-Resume.pdf` is the print/download copy. `.nojekyll` disables Jekyll processing so files are served as-is.

## Theme selector

The Theme control offers Auto, Light, and Dark. Auto is the default and follows system changes. Light and Dark save a manual override in this origin's local storage; choosing Auto removes that override. `theme.js` is a same-origin script loaded in the head before the stylesheet, so it applies the saved or system theme before first paint. There are no packages, trackers, external fonts, or external scripts.

Theme controls and scripts are deployment-specific website chrome. They stay here rather than in the canonical resume document or its shared styling, which remain content-only sources for the downloadable PDF. The public `styles.css` is already this site's local copy; changes to it do not alter other resume variants.

## Checks

With Node.js 18 or newer, Python 3, Bash, Google Chrome, and the `playwright-cli` command installed, run:

```bash
node --test tests/theme.test.cjs
bash tests/browser-check.sh
```

The browser check starts and stops a local static server and an isolated Chrome session. It tests Auto system changes, manual persistence, keyboard selection, visible focus, contrast, desktop/mobile overflow, print, the unchanged download, console errors, and failed local assets. Screenshots and the generated browser runner go to a unique per-run directory under `${TMPDIR:-/tmp}`; set `RESUME_EVIDENCE_DIR` to choose another base directory. The Playwright CLI also writes page snapshots under the ignored `.playwright-cli/` directory in the working tree.
