async page => {
  const assert = (condition, message) => {
    if (!condition) throw new Error(message);
  };
  const baseURL = '__RESUME_TEST_URL__';
  const evidence = '__RESUME_EVIDENCE_DIR__';
  assert(baseURL.startsWith('http://127.0.0.1:') || baseURL.startsWith('https://'),
    'A local or public HTTPS test URL is required');
  assert(evidence.startsWith('/'), 'An absolute evidence directory is required');
  const consoleErrors = [];
  const failedRequests = [];
  const httpErrors = [];
  const observations = [];
  page.on('console', message => {
    if (message.type() === 'error') consoleErrors.push(message.text());
  });
  page.on('pageerror', error => consoleErrors.push(error.message));
  page.on('requestfailed', request => {
    const failure = request.failure();
    failedRequests.push(`${request.url()}: ${failure?.errorText ?? 'unknown error'}`);
  });
  page.on('response', response => {
    if (response.url().startsWith(baseURL) && response.status() >= 400) {
      httpErrors.push(`${response.status()} ${response.url()}`);
    }
  });

  const state = async () => page.evaluate(() => ({
    choice: document.documentElement.dataset.themeChoice,
    resolved: document.documentElement.dataset.theme,
    colorScheme: document.documentElement.style.colorScheme,
    selected: document.getElementById('theme-selector').value,
    stored: localStorage.getItem('resume-theme'),
  }));
  const waitForTheme = async expected => {
    await page.waitForFunction(theme => document.documentElement.dataset.theme === theme, expected);
  };
  const select = async value => {
    await page.getByRole('combobox', { name: 'Theme', exact: true }).selectOption(value);
    const current = await state();
    assert(current.choice === value, `Selecting ${value} produced ${current.choice}`);
    assert(current.selected === value, `The selector did not retain ${value}`);
  };
  const screenshot = async name => {
    await page.screenshot({ path: `${evidence}/${name}.png`, fullPage: true });
  };

  await page.emulateMedia({ colorScheme: 'dark' });
  await page.goto(`${baseURL}/index.html`);
  await page.getByRole('combobox', { name: 'Theme', exact: true }).waitFor();
  assert((await page.getByRole('combobox', { name: 'Theme', exact: true }).count()) === 1,
    'Exactly one selector with the accessible name Theme must exist');
  assert(JSON.stringify(await page.locator('#theme-selector option').allTextContents()) ===
    JSON.stringify(['Auto', 'Light', 'Dark']), 'The selector must offer Auto, Light, and Dark');
  assert(await page.locator('label[for="theme-selector"]').isVisible(), 'The Theme label must be visible');
  assert(consoleErrors.length === 0 && httpErrors.length === 0,
    `Initial assets must load cleanly: ${[...consoleErrors, ...httpErrors].join(' | ')}`);
  let current = await state();
  assert(current.choice === 'auto' && current.resolved === 'dark' && current.colorScheme === 'dark' &&
    current.stored === null, 'Fresh Auto must resolve against a dark system before first paint');

  await page.emulateMedia({ colorScheme: 'light' });
  await waitForTheme('light');
  current = await state();
  assert(current.resolved === 'light' && current.colorScheme === 'light', 'Auto must follow dark to light');
  await page.emulateMedia({ colorScheme: 'dark' });
  await waitForTheme('dark');
  current = await state();
  assert(current.resolved === 'dark' && current.colorScheme === 'dark', 'Auto must follow light to dark');
  observations.push({ case: 'Auto live system changes', result: 'light ↔ dark passed' });

  await page.emulateMedia({ colorScheme: 'light' });
  await select('dark');
  await page.reload();
  current = await state();
  assert(current.choice === 'dark' && current.resolved === 'dark' && current.stored === 'dark',
    'Dark must survive reload under a light system');
  await page.emulateMedia({ colorScheme: 'light' });
  assert((await state()).resolved === 'dark', 'Manual Dark must ignore system light');
  await page.emulateMedia({ colorScheme: 'dark' });
  assert((await state()).resolved === 'dark', 'Manual Dark must remain stable under system dark');

  await select('light');
  await page.reload();
  current = await state();
  assert(current.choice === 'light' && current.resolved === 'light' && current.stored === 'light',
    'Light must survive reload under a dark system');
  await page.emulateMedia({ colorScheme: 'light' });
  assert((await state()).resolved === 'light', 'Manual Light must ignore system light');
  await page.emulateMedia({ colorScheme: 'dark' });
  assert((await state()).resolved === 'light', 'Manual Light must ignore system dark');
  observations.push({ case: 'Manual persistence and system override', result: 'Light and Dark passed' });

  await select('auto');
  current = await state();
  assert(current.resolved === 'dark' && current.stored === null, 'Auto must be reselectable after a manual choice');
  await page.emulateMedia({ colorScheme: 'light' });
  await waitForTheme('light');
  assert((await state()).resolved === 'light', 'Reselected Auto must resume system changes');

  const selector = page.getByRole('combobox', { name: 'Theme', exact: true });
  await selector.focus();
  await page.keyboard.press('d');
  await page.waitForFunction(() => document.documentElement.dataset.themeChoice === 'dark');
  assert((await state()).choice === 'dark', 'Typing D must select Dark');
  await page.waitForTimeout(1100);
  await page.keyboard.press('l');
  await page.waitForFunction(() => document.documentElement.dataset.themeChoice === 'light');
  assert((await state()).choice === 'light', 'Typing L must select Light');
  await page.waitForTimeout(1100);
  await page.keyboard.press('a');
  await page.waitForFunction(() => document.documentElement.dataset.themeChoice === 'auto');
  assert((await state()).choice === 'auto', 'Typing A must select Auto');
  const focus = await selector.evaluate(element => {
    const style = getComputedStyle(element);
    return { focused: document.activeElement === element, style: style.outlineStyle,
      width: parseFloat(style.outlineWidth), color: style.outlineColor };
  });
  assert(focus.focused && focus.style !== 'none' && focus.width >= 2,
    'Keyboard interaction must retain a clear visible focus indicator');
  observations.push({ case: 'Keyboard accessibility', focus });

  function contrast(first, second) {
    const rgb = value => value.match(/[\d.]+/g).slice(0, 3).map(Number);
    const luminance = value => rgb(value).map(channel => {
      const linear = channel / 255;
      return linear <= 0.04045 ? linear / 12.92 : ((linear + 0.055) / 1.055) ** 2.4;
    }).reduce((sum, channel, index) => sum + channel * [0.2126, 0.7152, 0.0722][index], 0);
    const a = luminance(first);
    const b = luminance(second);
    return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
  }

  for (const theme of ['light', 'dark']) {
    await select(theme);
    for (const [label, width] of [['desktop', 1440], ['mobile', 375]]) {
      await page.setViewportSize({ width, height: 900 });
      await page.waitForTimeout(50);
      const layout = await page.evaluate(() => {
        const viewportWidth = document.documentElement.clientWidth;
        const selectors = 'body, .headline, section h2, .dates, .contact, .contact a, .skills strong, .action, .theme-control, #theme-selector';
        const bodyBackground = getComputedStyle(document.body).backgroundColor;
        return {
          viewportWidth,
          scrollWidth: document.documentElement.scrollWidth,
          overflowing: [...document.querySelectorAll('body *')].filter(element => {
            const rect = element.getBoundingClientRect();
            return rect.right > viewportWidth + 1 || rect.left < -1;
          }).map(element => element.tagName + '.' + element.className),
          colors: [...document.querySelectorAll(selectors)].map(element => ({
            selector: element.tagName + '.' + element.className,
            color: getComputedStyle(element).color,
            background: getComputedStyle(element).backgroundColor,
            bodyBackground,
          })),
        };
      });
      assert(layout.scrollWidth <= layout.viewportWidth + 1 && layout.overflowing.length === 0,
        `${theme} ${label} has horizontal overflow: ${layout.overflowing.join(', ')}`);
      const contrastResults = layout.colors.map(item => ({
        element: item.selector,
        ratio: contrast(item.color, item.background === 'rgba(0, 0, 0, 0)' ? item.bodyBackground : item.background),
      })).filter(item => item.ratio < 4.5);
      assert(contrastResults.length === 0,
        `${theme} ${label} contrast failures: ${JSON.stringify(contrastResults)}`);
      await selector.focus();
      const focusStyle = await selector.evaluate(element => ({
        style: getComputedStyle(element).outlineStyle,
        width: parseFloat(getComputedStyle(element).outlineWidth),
        color: getComputedStyle(element).outlineColor,
        background: getComputedStyle(document.body).backgroundColor,
      }));
      assert(focusStyle.style !== 'none' && focusStyle.width >= 2 &&
        contrast(focusStyle.color, focusStyle.background) >= 3,
        `${theme} ${label} selector focus must have at least 3:1 contrast`);
      await screenshot(`${theme}-${label}`);
      observations.push({ case: `${theme} ${label}`, layout: 'no overflow', contrast: '4.5:1 minimum passed' });
    }
  }

  await select('dark');
  await page.emulateMedia({ media: 'print', colorScheme: 'dark' });
  const print = await page.evaluate(() => ({
    bodyColor: getComputedStyle(document.body).color,
    bodyBackground: getComputedStyle(document.body).backgroundColor,
    htmlColorScheme: getComputedStyle(document.documentElement).colorScheme,
    toolbarDisplay: getComputedStyle(document.querySelector('.resume-actions')).display,
    selectorVisible: !!document.getElementById('theme-selector').offsetParent,
  }));
  assert(print.bodyColor === 'rgb(34, 34, 34)' && print.bodyBackground === 'rgb(255, 255, 255)' &&
    print.htmlColorScheme === 'light' && print.toolbarDisplay === 'none' && !print.selectorVisible,
    `Dark-screen print must be light without toolbar: ${JSON.stringify(print)}`);
  await page.pdf({ path: `${evidence}/browser-print.pdf`, format: 'Letter', printBackground: true });
  observations.push({ case: 'Print after manual Dark', print });
  await page.emulateMedia({ media: 'screen', colorScheme: 'light' });

  const download = await page.evaluate(async base => {
    const response = await fetch(`${base}/Cristos-Lianides-Chin-Resume.pdf`);
    const bytes = new Uint8Array(await response.arrayBuffer());
    const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', bytes));
    return { status: response.status, size: bytes.length,
      pdf: new TextDecoder().decode(bytes.slice(0, 5)),
      sha256: [...digest].map(byte => byte.toString(16).padStart(2, '0')).join('') };
  }, baseURL);
  assert(download.status === 200 && download.pdf === '%PDF-' && download.size === 29813 &&
    download.sha256 === '007eca8457b2962cba2be7f1fae5a648c01b9f8d22e1d250eef8bafce2f08272',
    `The download must be the unchanged PDF: ${JSON.stringify(download)}`);
  observations.push({ case: 'Download', download });

  await page.evaluate(() => localStorage.setItem('resume-theme', 'sepia'));
  await page.reload();
  current = await state();
  assert(current.choice === 'auto' && current.stored === null, 'Invalid persisted data must return to Auto');
  const resumeText = await page.locator('body').innerText();
  assert(resumeText.includes("Designed financial-transparency reporting with BI at central finance's request by integrating project backlogs with timesheet data."),
    'The exact finance bullet must remain');
  assert(!/\b\d{3}-\d{3}-\d{4}\b/.test(resumeText),
    'Private phone content must stay absent');

  const deniedPage = await page.context().newPage();
  const deniedErrors = [];
  deniedPage.on('pageerror', error => deniedErrors.push(error.message));
  deniedPage.on('console', message => {
    if (message.type() === 'error') deniedErrors.push(message.text());
  });
  await deniedPage.addInitScript(() => {
    Object.defineProperty(window, 'localStorage', {
      configurable: true,
      get() { throw new DOMException('Storage denied for browser test', 'SecurityError'); },
    });
  });
  await deniedPage.emulateMedia({ colorScheme: 'dark' });
  await deniedPage.goto(baseURL);
  const deniedState = () => deniedPage.evaluate(() => ({
    choice: document.documentElement.dataset.themeChoice,
    resolved: document.documentElement.dataset.theme,
    selected: document.getElementById('theme-selector').value,
  }));
  assert(JSON.stringify(await deniedState()) === JSON.stringify({ choice: 'auto', resolved: 'dark', selected: 'auto' }),
    'Denied storage must still start in Auto under the dark system preference');
  await deniedPage.getByRole('combobox', { name: 'Theme', exact: true }).selectOption('light');
  assert(JSON.stringify(await deniedState()) === JSON.stringify({ choice: 'light', resolved: 'light', selected: 'light' }),
    'Denied storage must not break manual Light selection');
  await deniedPage.getByRole('combobox', { name: 'Theme', exact: true }).selectOption('auto');
  await deniedPage.emulateMedia({ colorScheme: 'light' });
  await deniedPage.waitForFunction(() => document.documentElement.dataset.theme === 'light');
  assert(deniedErrors.length === 0, `Storage denial must not produce console errors: ${deniedErrors.join(' | ')}`);
  observations.push({ case: 'Denied local storage', result: 'Auto and Light remain functional with explicit warning' });
  await deniedPage.close();
  assert(consoleErrors.length === 0, `Console errors: ${consoleErrors.join(' | ')}`);
  assert(failedRequests.length === 0, `Failed requests: ${failedRequests.join(' | ')}`);
  assert(httpErrors.length === 0, `Broken local assets: ${httpErrors.join(' | ')}`);
  return { result: 'passed', consoleErrors, failedRequests, httpErrors, observations };
}
