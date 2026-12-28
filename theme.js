(function () {
  'use strict';

  const STORAGE_KEY = 'resume-theme';
  const CHOICES = ['auto', 'light', 'dark'];

  function assertChoice(choice) {
    if (!CHOICES.includes(choice)) {
      throw new RangeError(`Theme choice must be auto, light, or dark; received ${choice}`);
    }
  }

  function savedThemeChoice(value) {
    return CHOICES.includes(value) ? value : 'auto';
  }

  function resolveTheme(choice, systemDark) {
    assertChoice(choice);
    return choice === 'auto' ? (systemDark ? 'dark' : 'light') : choice;
  }

  function createThemeController({ document, media, storage, warn = console.warn }) {
    const root = document.documentElement;
    let warnedAboutStorage = false;

    function storageOperation(operation) {
      try {
        return operation();
      } catch (error) {
        if (!warnedAboutStorage) {
          warn('Theme persistence is unavailable; selections will last only for this page.', error);
          warnedAboutStorage = true;
        }
        return null;
      }
    }

    const saved = storageOperation(() => storage.getItem(STORAGE_KEY));
    let choice = savedThemeChoice(saved);
    let selector = null;

    if (saved !== null && saved !== choice) {
      storageOperation(() => storage.removeItem(STORAGE_KEY));
    }

    function apply() {
      const resolved = resolveTheme(choice, media.matches);
      root.dataset.themeChoice = choice;
      root.dataset.theme = resolved;
      root.style.colorScheme = resolved;
      if (selector) selector.value = choice;
    }

    function select(nextChoice) {
      assertChoice(nextChoice);
      storageOperation(() => {
        if (nextChoice === 'auto') {
          storage.removeItem(STORAGE_KEY);
        } else {
          storage.setItem(STORAGE_KEY, nextChoice);
        }
      });
      choice = nextChoice;
      apply();
    }

    function onSystemChange() {
      if (choice === 'auto') apply();
    }

    function onSelection() {
      select(selector.value);
    }

    function bindSelector() {
      selector = document.getElementById('theme-selector');
      if (!selector) throw new Error('Missing #theme-selector');
      selector.addEventListener('change', onSelection);
      apply();
    }

    if (document.readyState === 'loading') {
      document.addEventListener('DOMContentLoaded', bindSelector, { once: true });
    } else {
      bindSelector();
    }
    media.addEventListener('change', onSystemChange);
    apply();

    return {
      select,
      destroy() {
        document.removeEventListener('DOMContentLoaded', bindSelector);
        media.removeEventListener('change', onSystemChange);
        if (selector) {
          selector.removeEventListener('change', onSelection);
          selector = null;
        }
      },
    };
  }

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = { createThemeController, resolveTheme, savedThemeChoice };
  } else {
    createThemeController({
      document,
      media: window.matchMedia('(prefers-color-scheme: dark)'),
      storage: {
        getItem: key => window.localStorage.getItem(key),
        setItem: (key, value) => window.localStorage.setItem(key, value),
        removeItem: key => window.localStorage.removeItem(key),
      },
    });
  }
}());
