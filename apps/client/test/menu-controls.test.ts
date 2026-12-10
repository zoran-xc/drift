import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { DxMenuTabs, menuTabKeyIndex } from '../src/ui/kit/MenuTabs.js';
import { DxSelect, selectKeyAction } from '../src/ui/kit/Select.js';

test('menu listbox previews keys without committing until Enter or Space', () => {
  assert.deepEqual(selectKeyAction('ArrowDown', null, 1, 4), { type: 'highlight', index: 1 });
  assert.deepEqual(selectKeyAction('ArrowDown', 1, 1, 4), { type: 'highlight', index: 2 });
  assert.deepEqual(selectKeyAction('ArrowDown', 3, 1, 4), { type: 'highlight', index: 3 });
  assert.deepEqual(selectKeyAction('ArrowUp', 0, 1, 4), { type: 'highlight', index: 0 });
  assert.deepEqual(selectKeyAction('Home', 2, 1, 4), { type: 'highlight', index: 0 });
  assert.deepEqual(selectKeyAction('End', 0, 1, 4), { type: 'highlight', index: 3 });
  assert.deepEqual(selectKeyAction('Enter', 2, 1, 4), { type: 'choose', index: 2 });
  assert.deepEqual(selectKeyAction(' ', 0, 1, 4), { type: 'choose', index: 0 });
  assert.deepEqual(selectKeyAction('Escape', 2, 1, 4), { type: 'close', consume: true });
  assert.deepEqual(selectKeyAction('Tab', 2, 1, 4), { type: 'close', consume: false });
  assert.equal(selectKeyAction('Escape', null, 1, 4), null);
});

test('the top tab key navigation wraps, but leaves vertical arrows alone', () => {
  assert.equal(menuTabKeyIndex('ArrowLeft', 0, 5), 4);
  assert.equal(menuTabKeyIndex('ArrowRight', 4, 5), 0);
  assert.equal(menuTabKeyIndex('Home', 2, 5), 0);
  assert.equal(menuTabKeyIndex('End', 2, 5), 4);
  assert.equal(menuTabKeyIndex('ArrowUp', 2, 5), null);
});

test('the shared controls render combobox and tab roles with selected values', () => {
  const menu = renderToStaticMarkup(createElement(DxSelect<string>, {
    label: 'Language', value: 'en', options: [{ label: 'English', value: 'en', lang: 'en' }],
    onChange() {},
  }));
  assert.match(menu, /role="combobox".*aria-label="Language".*aria-expanded="false"/);
  assert.match(menu, /lang="en">English/);
  assert.doesNotMatch(menu, /<select/);

  const tabs = renderToStaticMarkup(createElement(DxMenuTabs<string>, {
    id: 'settings', label: 'Settings', value: 'interface', onChange() {},
    tabs: [{ label: 'Interface', value: 'interface' }, { label: 'Version', value: 'version' }],
  }));
  assert.match(tabs, /role="tablist" aria-label="Settings"/);
  assert.match(tabs, /id="settings-interface"[^>]*aria-selected="true"[^>]*tabindex="0"/);
  assert.match(tabs, /id="settings-version"[^>]*aria-selected="false"[^>]*tabindex="-1"/);
});
