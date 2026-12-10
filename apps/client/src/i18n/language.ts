import { bootEnglish } from './boot-en.js';

const english: Record<string, string> = { ...bootEnglish };

export function registerEnglish(catalog: Readonly<Record<string, string>>): void {
  Object.assign(english, catalog);
}

export type Language = 'zh-CN' | 'en';
const key = 'drift_language_v1';
const listeners = new Set<() => void>();

function initialLanguage(): Language {
  try {
    return localStorage.getItem(key) === 'en' ? 'en' : 'zh-CN';
  } catch {
    return 'zh-CN';
  }
}

let language = initialLanguage();

export function getLanguage(): Language {
  return language;
}

export function subscribeLanguage(listener: () => void): () => void {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}

export function syncDocumentLanguage(): void {
  document.documentElement.lang = language;
  document.title = language === 'en' ? 'Drift' : '浮木 · Drift';
}

export function setLanguage(next: Language): void {
  if (next === language) return;
  language = next;
  try {
    localStorage.setItem(key, next);
  } catch {
    // Switching still works for this page when storage is unavailable.
  }
  syncDocumentLanguage();
  for (const notify of listeners) notify();
}

/** Chinese is the source locale; all user-supplied values go through numbered placeholders. */
export function t(source: string, ...values: (string | number)[]): string {
  const pattern = language === 'en' && Object.hasOwn(english, source) ? english[source] ?? source : source;
  return values.length === 0 ? pattern : pattern.replace(/\{(\d+)\}/g, (placeholder, index: string) =>
    String(values[Number(index)] ?? placeholder));
}
