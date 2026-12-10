import { test } from 'node:test';
import assert from 'node:assert/strict';
import { getLanguage, registerEnglish, setLanguage, subscribeLanguage, syncDocumentLanguage, t } from '../src/i18n/language.js';
import { english } from '../src/i18n/en.js';
import { developerEnglish } from '../src/i18n/developer-en.js';
import { localizeServerText } from '../src/i18n/server-text.js';

test('Chinese defaults, English changes immediately and persists, and Chinese can be restored', async () => {
  const contents = new Map<string, string>();
  const fakeDocument = { documentElement: { lang: '' }, title: '' };
  const oldStorage = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');
  const oldDocument = Object.getOwnPropertyDescriptor(globalThis, 'document');
  Object.defineProperty(globalThis, 'localStorage', {
    configurable: true,
    value: { getItem: (key: string) => contents.get(key) ?? null, setItem: (key: string, value: string) => contents.set(key, value) },
  });
  Object.defineProperty(globalThis, 'document', { configurable: true, value: fakeDocument });

  let renders = 0;
  const unsubscribe = subscribeLanguage(() => { renders += 1; });
  try {
    registerEnglish(english);
    registerEnglish(developerEnglish);
    syncDocumentLanguage();
    assert.equal(getLanguage(), 'zh-CN');
    assert.equal(t('游戏设置'), '游戏设置');
    assert.equal(fakeDocument.documentElement.lang, 'zh-CN');
    setLanguage('en');
    assert.equal(renders, 1);
    assert.equal(t('游戏设置'), 'Settings');
    assert.equal(t('木板'), 'Plank');
    assert.equal(t('本地存档 {0} 个 · 支持导入导出', 0), 'Local worlds: 0 · Import and export available');
    assert.equal(t('已导入世界「{0}」', '东海 {0}'), 'Imported “东海 {0}”');
    assert.equal(localizeServerText('背包已满，无法拾取'), 'Backpack full. Cannot pick up the item.');
    assert.equal(localizeServerText('小王 加入了海域'), '小王 joined the waters');
    assert.equal(localizeServerText('未知来源文案'), '未知来源文案');
    assert.equal(fakeDocument.documentElement.lang, 'en');
    assert.equal(fakeDocument.title, 'Drift');
    assert.equal(contents.get('drift_language_v1'), 'en');
    setLanguage('zh-CN');
    assert.equal(renders, 2);
    assert.equal(t('游戏设置'), '游戏设置');
    assert.equal(contents.get('drift_language_v1'), 'zh-CN');
  } finally {
    unsubscribe();
    if (oldStorage) Object.defineProperty(globalThis, 'localStorage', oldStorage);
    else Reflect.deleteProperty(globalThis, 'localStorage');
    if (oldDocument) Object.defineProperty(globalThis, 'document', oldDocument);
    else Reflect.deleteProperty(globalThis, 'document');
  }
});
