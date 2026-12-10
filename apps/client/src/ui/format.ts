import { getLanguage, t } from '../i18n/language.js';
export function formatDateTime(timestamp: number | null): string {
  if (timestamp === null || !Number.isFinite(timestamp)) {
    return t("尚未保存");
  }
  return new Date(timestamp).toLocaleString(getLanguage(), {
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: false,
  });
}

export function formatShortTime(timestamp: number): string {
  return new Date(timestamp).toLocaleTimeString(getLanguage(), {
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: false,
  });
}

export function getErrorMessage(err: unknown, fallback: string): string {
  if (err instanceof Error && err.message.trim().length > 0) {
    return err.message;
  }
  return fallback;
}

export const formatTimestamp = formatDateTime;
export const formatError = getErrorMessage;
