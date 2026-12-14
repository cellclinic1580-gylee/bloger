import type { ContactHistory } from '../db';
import type { RelevanceCustomer } from '../types';

export interface CustomerSendSummary {
  sentCount: number;
  sentDates: string[];
}

function parseDateMs(raw: string): number {
  const normalized = raw.trim().replace(/\./g, '-');
  const ms = Date.parse(normalized);
  return Number.isNaN(ms) ? 0 : ms;
}

export function getCustomerSendSummary(
  customer: Pick<RelevanceCustomer, 'username' | 'email' | 'sent_email' | 'is_sent' | 'sent_date'>,
  contactHistoryRecords: ContactHistory[],
  formatDateTime: (date: Date) => string
): CustomerSendSummary {
  const targetUsername = (customer.username || '').trim().toLowerCase();
  const targetEmails = new Set(
    [customer.email, customer.sent_email]
      .map((e) => (e || '').trim().toLowerCase())
      .filter((e) => e.includes('@'))
  );

  const matchedRecords = (contactHistoryRecords || []).filter((rec) => {
    const recBlogId = (rec.blogId || '').trim().toLowerCase();
    const recEmail = (rec.targetEmail || '').trim().toLowerCase();
    if (targetUsername && recBlogId && recBlogId === targetUsername) return true;
    if (recEmail && targetEmails.has(recEmail)) return true;
    return false;
  });

  const sortedRecords = [...matchedRecords].sort((a, b) => (a.sentAtMs || 0) - (b.sentAtMs || 0));
  const recordDates = sortedRecords.map((rec) => {
    const ms = rec.sentAtMs || Date.now();
    return {
      ms,
      label: formatDateTime(new Date(ms))
    };
  });

  const manualDates = (customer.sent_date || '')
    .split(/[\n,;]+/)
    .map((s) => s.trim())
    .filter((s) => s && s !== '-');

  const combined: Array<{ ms: number; label: string }> = [...recordDates];
  for (const label of manualDates) {
    const ms = parseDateMs(label);
    const alreadyCovered = combined.some(
      (item) =>
        item.label === label ||
        (ms > 0 && item.ms > 0 && Math.abs(item.ms - ms) <= 2 * 60 * 1000)
    );
    if (!alreadyCovered) {
      combined.push({ ms, label });
    }
  }

  combined.sort((a, b) => {
    if (a.ms && b.ms) return a.ms - b.ms;
    return 0;
  });

  const sentDates = combined.map((c) => c.label);
  const sentCount = Math.max(sentDates.length, customer.is_sent ? 1 : 0);

  return {
    sentCount,
    sentDates
  };
}
