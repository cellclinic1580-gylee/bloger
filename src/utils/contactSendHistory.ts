import type { ContactHistory } from '../db';
import type { OutreachThreadSummary } from '../gmailOutreach';
import type { RelevanceCustomer, SearchHistoryItem } from '../types';

export interface CustomerSendSummary {
  sentCount: number;
  sentDates: string[];
}

export interface SendHistoryRowLike {
  username?: string;
  contact?: string;
  sent_email?: string;
  sent_date?: string;
  is_sent?: boolean;
}

export interface ExtraSendHistorySources {
  outreachThreads?: OutreachThreadSummary[];
  dbRows?: SendHistoryRowLike[];
  searchHistory?: SearchHistoryItem[];
}

interface RawSendEntry {
  ms: number;
  label: string;
  ymd: string;
  hasTime: boolean;
}

export interface SendHistoryIndex {
  entriesByKey: Map<string, RawSendEntry[]>;
  sentFlagKeys: Set<string>;
}

const DATE_TIME_RE = /(\d{4})[-./](\d{1,2})[-./](\d{1,2})(?:[T\s]+(\d{1,2}):(\d{1,2})(?::(\d{1,2}))?)?/;

function parseSendDateInfo(raw: string): RawSendEntry | null {
  const trimmed = String(raw || '').trim();
  if (!trimmed || trimmed === '-') return null;

  const match = trimmed.match(DATE_TIME_RE);
  if (match) {
    const year = Number(match[1]);
    const month = Number(match[2]);
    const day = Number(match[3]);
    const hasTime = match[4] !== undefined && match[5] !== undefined;
    const hour = hasTime ? Number(match[4]) : 0;
    const minute = hasTime ? Number(match[5]) : 0;
    const second = hasTime && match[6] !== undefined ? Number(match[6]) : 0;

    const d = new Date(year, month - 1, day, hour, minute, second);
    const ms = Number.isNaN(d.getTime()) ? 0 : d.getTime();
    const ymd = `${String(year).padStart(4, '0')}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
    const label = hasTime
      ? `${ymd} ${String(hour).padStart(2, '0')}:${String(minute).padStart(2, '0')}:${String(second).padStart(2, '0')}`
      : ymd;

    return { ms, label, ymd, hasTime };
  }

  const parsedMs = Date.parse(trimmed.replace(/\./g, '-'));
  if (!Number.isNaN(parsedMs)) {
    const d = new Date(parsedMs);
    const ymd = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
    return {
      ms: parsedMs,
      label: trimmed,
      ymd,
      hasTime: /\d{1,2}:\d{2}/.test(trimmed)
    };
  }

  return {
    ms: 0,
    label: trimmed,
    ymd: '',
    hasTime: false
  };
}

function resolveRecordMs(rec: ContactHistory): number {
  if (typeof rec.sentAtMs === 'number' && Number.isFinite(rec.sentAtMs) && rec.sentAtMs > 0) {
    return rec.sentAtMs;
  }
  const raw = rec.sentAt;
  if (!raw) return 0;
  if (typeof raw.toMillis === 'function') {
    const ms = raw.toMillis();
    if (Number.isFinite(ms) && ms > 0) return ms;
  }
  if (typeof raw.seconds === 'number' && Number.isFinite(raw.seconds) && raw.seconds > 0) {
    return raw.seconds * 1000;
  }
  if (typeof raw.toDate === 'function') {
    const d = raw.toDate();
    if (d instanceof Date && !Number.isNaN(d.getTime())) return d.getTime();
  }
  const parsed = Date.parse(String(raw));
  return Number.isFinite(parsed) && parsed > 0 ? parsed : 0;
}

function collectEntityKeys(username?: string, emails?: Array<string | undefined>): string[] {
  const keys = new Set<string>();
  const cleanUser = (username || '').trim().toLowerCase();
  if (cleanUser) {
    keys.add(`u:${cleanUser}`);
    keys.add(`e:${cleanUser}@naver.com`);
  }
  for (const rawEmail of emails || []) {
    const cleanEmail = (rawEmail || '').trim().toLowerCase();
    if (!cleanEmail || !cleanEmail.includes('@')) continue;
    keys.add(`e:${cleanEmail}`);
    const naverMatch = cleanEmail.match(/^([^@]+)@naver\.com$/);
    if (naverMatch && naverMatch[1]) {
      keys.add(`u:${naverMatch[1]}`);
    }
  }
  return Array.from(keys);
}

function splitDateLabels(raw?: string): string[] {
  if (!raw) return [];
  return String(raw)
    .split(/[\n,;]+/)
    .map((s) => s.trim())
    .filter((s) => Boolean(s) && s !== '-');
}

function addEntryToIndex(
  index: SendHistoryIndex,
  keys: string[],
  entry: RawSendEntry | null,
  markSentFlag: boolean
) {
  for (const key of keys) {
    if (markSentFlag) {
      index.sentFlagKeys.add(key);
    }
    if (entry) {
      const list = index.entriesByKey.get(key);
      if (list) {
        list.push(entry);
      } else {
        index.entriesByKey.set(key, [entry]);
      }
    }
  }
}

export function buildSendHistoryIndex(
  contactHistoryRecords: ContactHistory[],
  extraSources: ExtraSendHistorySources | undefined,
  formatDateTime: (date: Date) => string
): SendHistoryIndex {
  const index: SendHistoryIndex = {
    entriesByKey: new Map<string, RawSendEntry[]>(),
    sentFlagKeys: new Set<string>()
  };

  // 1. Firestore contactHistory records
  for (const rec of contactHistoryRecords || []) {
    const keys = collectEntityKeys(rec.blogId, [rec.targetEmail]);
    if (keys.length === 0) continue;
    const ms = resolveRecordMs(rec);
    const entry = ms > 0 ? parseSendDateInfo(formatDateTime(new Date(ms))) : null;
    addEntryToIndex(index, keys, entry, true);
  }

  // 2. Gmail synced outreach threads
  for (const thread of extraSources?.outreachThreads || []) {
    const keys = collectEntityKeys(undefined, [thread.recipientEmail]);
    if (keys.length === 0) continue;
    const ms =
      typeof thread.sentAtMs === 'number' && Number.isFinite(thread.sentAtMs) && thread.sentAtMs > 0
        ? thread.sentAtMs
        : thread.sentAt
        ? Date.parse(thread.sentAt) || 0
        : 0;
    const entry = ms > 0 ? parseSendDateInfo(formatDateTime(new Date(ms))) : null;
    addEntryToIndex(index, keys, entry, true);
  }

  // 3. Saved DB rows (allDbRows)
  const ingestRow = (row: SendHistoryRowLike) => {
    const dateLabels = splitDateLabels(row.sent_date);
    if (dateLabels.length === 0 && !row.is_sent) return;
    const keys = collectEntityKeys(row.username, [row.contact, row.sent_email]);
    if (keys.length === 0) return;
    if (dateLabels.length === 0) {
      addEntryToIndex(index, keys, null, true);
      return;
    }
    for (const label of dateLabels) {
      addEntryToIndex(index, keys, parseSendDateInfo(label), true);
    }
  };

  for (const row of extraSources?.dbRows || []) {
    ingestRow(row);
  }

  // 4. Search history results
  for (const hist of extraSources?.searchHistory || []) {
    for (const row of hist.results || []) {
      ingestRow(row);
    }
  }

  return index;
}

function deduplicateAndSortEntries(rawEntries: RawSendEntry[]): string[] {
  // Process timed entries first so date-only duplicates on the same day are suppressed
  const ordered = [...rawEntries].sort((a, b) => {
    if (a.hasTime !== b.hasTime) return a.hasTime ? -1 : 1;
    return b.ms - a.ms;
  });

  const unique: RawSendEntry[] = [];
  for (const candidate of ordered) {
    const isDuplicate = unique.some((existing) => {
      if (existing.label === candidate.label) return true;
      if (candidate.hasTime && existing.hasTime && candidate.ms > 0 && existing.ms > 0) {
        return Math.abs(existing.ms - candidate.ms) <= 2 * 60 * 1000;
      }
      if (!candidate.hasTime && candidate.ymd && existing.ymd && candidate.ymd === existing.ymd) {
        return true;
      }
      return false;
    });
    if (!isDuplicate) {
      unique.push(candidate);
    }
  }

  unique.sort((a, b) => {
    if (a.ms !== b.ms) return b.ms - a.ms;
    return b.label.localeCompare(a.label);
  });

  return unique.map((item) => item.label);
}

export function getCustomerSendSummaryFromIndex(
  customer: Pick<RelevanceCustomer, 'username' | 'email' | 'sent_email' | 'is_sent' | 'sent_date'>,
  index: SendHistoryIndex
): CustomerSendSummary {
  const keys = collectEntityKeys(customer.username, [customer.email, customer.sent_email]);
  const collected: RawSendEntry[] = [];
  let hasSentFlag = Boolean(customer.is_sent);

  for (const key of keys) {
    if (index.sentFlagKeys.has(key)) {
      hasSentFlag = true;
    }
    const entries = index.entriesByKey.get(key);
    if (entries && entries.length > 0) {
      collected.push(...entries);
    }
  }

  for (const label of splitDateLabels(customer.sent_date)) {
    const parsed = parseSendDateInfo(label);
    if (parsed) {
      collected.push(parsed);
      hasSentFlag = true;
    }
  }

  const sentDates = deduplicateAndSortEntries(collected);
  const sentCount = Math.max(sentDates.length, hasSentFlag ? 1 : 0);

  return {
    sentCount,
    sentDates
  };
}

export function getCustomerSendSummary(
  customer: Pick<RelevanceCustomer, 'username' | 'email' | 'sent_email' | 'is_sent' | 'sent_date'>,
  contactHistoryRecords: ContactHistory[],
  formatDateTime: (date: Date) => string,
  extraSources?: ExtraSendHistorySources
): CustomerSendSummary {
  const index = buildSendHistoryIndex(contactHistoryRecords, extraSources, formatDateTime);
  return getCustomerSendSummaryFromIndex(customer, index);
}
