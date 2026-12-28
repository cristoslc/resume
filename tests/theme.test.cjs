'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { createHash } = require('node:crypto');
const test = require('node:test');

const ROOT = path.resolve(__dirname, '..');
const {
  createThemeController,
  resolveTheme,
  savedThemeChoice,
} = require('../theme.js');

function createHarness({ saved = null, dark = false, readyState = 'loading', storageError = null } = {}) {
  const values = new Map();
  const warnings = [];
  const failStorage = () => {
    if (storageError) throw new DOMException('Storage denied for test', storageError);
  };
  if (saved !== null) values.set('resume-theme', saved);
  const media = {
    matches: dark,
    listeners: new Set(),
    addEventListener(type, listener) {
      assert.equal(type, 'change');
      this.listeners.add(listener);
    },
    removeEventListener(type, listener) {
      assert.equal(type, 'change');
      this.listeners.delete(listener);
    },
    emit(nextDark) {
      this.matches = nextDark;
      for (const listener of this.listeners) listener({ matches: nextDark });
    },
  };
  const storage = {
    getItem(key) {
      failStorage();
      assert.equal(key, 'resume-theme');
      return values.has(key) ? values.get(key) : null;
    },
    setItem(key, value) {
      failStorage();
      assert.equal(key, 'resume-theme');
      values.set(key, value);
    },
    removeItem(key) {
      failStorage();
      assert.equal(key, 'resume-theme');
      values.delete(key);
    },
  };
  const root = { dataset: {}, style: {} };
  const selector = {
    value: '',
    listener: null,
    addEventListener(type, listener) {
      assert.equal(type, 'change');
      this.listener = listener;
    },
    removeEventListener(type, listener) {
      assert.equal(type, 'change');
      assert.equal(this.listener, listener);
      this.listener = null;
    },
  };
  const document = {
    documentElement: root,
    readyState,
    listeners: new Map(),
    addEventListener(type, listener) {
      this.listeners.set(type, listener);
    },
    removeEventListener(type, listener) {
      if (this.listeners.has(type)) assert.equal(this.listeners.get(type), listener);
      this.listeners.delete(type);
    },
    getElementById(id) {
      assert.equal(id, 'theme-selector');
      return selector;
    },
    finishLoading() {
      this.readyState = 'interactive';
      const listener = this.listeners.get('DOMContentLoaded');
      if (listener) listener();
    },
  };
  const controller = createThemeController({ document, media, storage,
    warn: message => warnings.push(message) });
  return { controller, document, media, root, selector, storage, values, warnings };
}

test('Auto is the default and resolves against both system preferences', () => {
  assert.equal(resolveTheme('auto', false), 'light');
  assert.equal(resolveTheme('auto', true), 'dark');
  for (const dark of [false, true]) {
    const { root, document, selector } = createHarness({ dark });
    assert.equal(root.dataset.themeChoice, 'auto');
    assert.equal(root.dataset.theme, dark ? 'dark' : 'light');
    assert.equal(root.style.colorScheme, dark ? 'dark' : 'light');
    document.finishLoading();
    assert.equal(selector.value, 'auto');
  }
});

test('Saved Light and Dark selections override the opposite system preference', () => {
  const light = createHarness({ saved: 'light', dark: true, readyState: 'complete' });
  assert.equal(light.root.dataset.theme, 'light');
  assert.equal(light.selector.value, 'light');
  const dark = createHarness({ saved: 'dark', dark: false, readyState: 'complete' });
  assert.equal(dark.root.dataset.theme, 'dark');
  assert.equal(dark.selector.value, 'dark');
});

test('Auto follows live system changes, while a manual selection stays fixed', () => {
  const { controller, media, root } = createHarness();
  assert.equal(root.dataset.theme, 'light');
  media.emit(true);
  assert.equal(root.dataset.theme, 'dark');
  media.emit(false);
  assert.equal(root.dataset.theme, 'light');
  controller.select('dark');
  assert.equal(root.dataset.themeChoice, 'dark');
  media.emit(true);
  assert.equal(root.dataset.theme, 'dark');
  media.emit(false);
  assert.equal(root.dataset.theme, 'dark');
  media.emit(true);
});

test('Manual selection persists, and choosing Auto removes the override', () => {
  const { controller, document, values, root, selector } = createHarness();
  document.finishLoading();
  controller.select('light');
  assert.equal(values.get('resume-theme'), 'light');
  controller.select('dark');
  assert.equal(values.get('resume-theme'), 'dark');
  controller.select('auto');
  assert.equal(values.has('resume-theme'), false);
  assert.equal(root.dataset.themeChoice, 'auto');
  assert.equal(root.dataset.theme, 'light');
  selector.value = 'light';
  selector.listener();
  assert.equal(values.get('resume-theme'), 'light');
});

test('Invalid stored values cannot create an unsupported theme', () => {
  const { root, values } = createHarness({ saved: 'sepia', dark: true });
  assert.equal(savedThemeChoice('sepia'), 'auto');
  assert.equal(root.dataset.themeChoice, 'auto');
  assert.equal(root.dataset.theme, 'dark');
  assert.equal(values.has('resume-theme'), false);
});

test('Invalid programmatic choices throw and leave persistence unchanged', () => {
  const { controller, root, values } = createHarness({ saved: 'light' });
  assert.throws(() => controller.select('sepia'), /auto, light, or dark/);
  assert.equal(root.dataset.themeChoice, 'light');
  assert.equal(values.get('resume-theme'), 'light');
});

test('Destroying the controller detaches system and selector listeners', () => {
  const { controller, media, selector } = createHarness({ readyState: 'complete' });
  assert.equal(media.listeners.size, 1);
  assert.equal(typeof selector.listener, 'function');
  controller.destroy();
  assert.equal(media.listeners.size, 0);
  assert.equal(selector.listener, null);
});

test('Storage denial keeps Auto and manual choices functional with an explicit warning', () => {
  const { controller, media, root, warnings } = createHarness({ dark: true, storageError: 'SecurityError' });
  assert.equal(root.dataset.themeChoice, 'auto');
  assert.equal(root.dataset.theme, 'dark');
  assert.equal(warnings.length, 1);
  media.emit(false);
  assert.equal(root.dataset.theme, 'light');
  controller.select('dark');
  assert.equal(root.dataset.themeChoice, 'dark');
  assert.equal(root.dataset.theme, 'dark');
  controller.select('auto');
  assert.equal(root.dataset.themeChoice, 'auto');
  assert.equal(root.dataset.theme, 'light');
  assert.ok(warnings.length >= 1);
});

test('Destroying before DOMContentLoaded detaches the deferred selector listener', () => {
  const { controller, document, media, selector } = createHarness();
  assert.equal(document.listeners.has('DOMContentLoaded'), true);
  controller.destroy();
  assert.equal(document.listeners.has('DOMContentLoaded'), false);
  document.finishLoading();
  assert.equal(selector.listener, null);
  assert.equal(media.listeners.size, 0);
});

test('The browser harness waits for its server and safely quotes configured paths', () => {
  const script = fs.readFileSync(path.join(ROOT, 'tests/browser-check.sh'), 'utf8');
  assert.ok(script.includes('Static server did not become ready'));
  assert.ok(script.includes('mktemp -d'));
  assert.ok(script.includes('json.dumps(url)'));
  assert.ok(script.includes('json.dumps(evidence)'));
  const browser = fs.readFileSync(path.join(ROOT, 'tests/browser-check.js'), 'utf8');
  assert.ok(browser.includes('failure?.errorText'));
});

test('Generated browser snapshots are excluded from commits', () => {
  const ignore = fs.readFileSync(path.join(ROOT, '.gitignore'), 'utf8');
  assert.ok(ignore.split(/\r?\n/).includes('.playwright-cli/'));
});

test('The early theme script is local and precedes the stylesheet', () => {
  const html = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
  const script = '<script src="theme.js"></script>';
  assert.ok(html.includes(script));
  assert.ok(html.indexOf(script) < html.indexOf('<link rel="stylesheet"'));
  assert.ok(html.includes('<label for="theme-selector">Theme</label>'));
  assert.ok(!/<script[^>]+src="https?:/i.test(html));
});

test('The existing downloadable PDF is unchanged', () => {
  const pdf = fs.readFileSync(path.join(ROOT, 'Cristos-Lianides-Chin-Resume.pdf'));
  assert.equal(createHash('sha256').update(pdf).digest('hex'),
    '007eca8457b2962cba2be7f1fae5a648c01b9f8d22e1d250eef8bafce2f08272');
});
