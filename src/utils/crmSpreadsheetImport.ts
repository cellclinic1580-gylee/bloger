import { RelevanceCustomer, RelevanceLink } from '../types';

export const ATTACHED_CRM_SHEET_URL = '/assets/aistudio/Paste_November_25__2026_-_1_23PM_06367a2b';
export const ATTACHED_CRM_SYNC_VERSION = '2026-11-25-paste-1-23pm-v1';

export const AGE_GROUP_OPTIONS = ['10대', '20대', '30대', '40대', '50대', '60대 이상'] as const;

export const normalizeAgeGroup = (raw?: string): string => {
  const clean = String(raw || '').replace(/\u00A0/g, ' ').trim();
  if (!clean || clean === '-') return '';
  if ((AGE_GROUP_OPTIONS as readonly string[]).includes(clean)) return clean;
  if (/60대|70대|80대|90대|시니어/.test(clean)) return '60대 이상';
  const decadeMatch = clean.match(/(10|20|30|40|50)\s*대/);
  if (decadeMatch) return `${decadeMatch[1]}대`;
  const numMatch = clean.match(/^(\d{1,2})\s*세?$/);
  if (numMatch) {
    const num = Number(numMatch[1]);
    if (num >= 10 && num < 20) return '10대';
    if (num >= 20 && num < 30) return '20대';
    if (num >= 30 && num < 40) return '30대';
    if (num >= 40 && num < 50) return '40대';
    if (num >= 50 && num < 60) return '50대';
    if (num >= 60) return '60대 이상';
  }
  return clean.slice(0, 32);
};

const cleanCell = (value: unknown): string =>
  String(value ?? '')
    .replace(/\uFEFF/g, '')
    .replace(/\u00A0/g, ' ')
    .replace(/\r/g, '')
    .trim();

const normalizeDateYmd = (raw: string): string => {
  const clean = cleanCell(raw);
  if (!clean || clean === '-' || clean === '0') return '';
  const m = clean.match(/^(\d{4})[-./](\d{1,2})[-./](\d{1,2})/);
  if (!m) return '';
  const y = Number(m[1]);
  const mo = Number(m[2]);
  const d = Number(m[3]);
  if (y < 2000 || y > 2100 || mo < 1 || mo > 12 || d < 1 || d > 31) return '';
  return `${y}-${String(mo).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
};

const isValidEmail = (raw: string): boolean => {
  const clean = cleanCell(raw).toLowerCase();
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(clean);
};

const isPhoneLike = (raw: string): boolean => {
  const clean = cleanCell(raw);
  if (!clean) return false;
  const digits = clean.replace(/\D/g, '');
  return digits.length >= 8 && /^[\d\s\-().+]+$/.test(clean);
};

const normalizePhoneDigits = (raw?: string): string => String(raw || '').replace(/\D/g, '');

const extractUsernameFromUrl = (url: string): string => {
  const clean = cleanCell(url);
  if (!clean) return '';
  const blogIdMatch = clean.match(/[?&]blogId=([a-zA-Z0-9._-]+)/i);
  if (blogIdMatch) return blogIdMatch[1].toLowerCase();
  const blogPathMatch = clean.match(/(?:m\.)?blog\.naver\.com\/([a-zA-Z0-9._-]+)/i);
  if (blogPathMatch) {
    const candidate = blogPathMatch[1].toLowerCase();
    if (!['postview.naver', 'postlist.naver', 'prologue', 'myblog.naver'].includes(candidate)) {
      return candidate;
    }
  }
  const inMatch = clean.match(/in\.naver\.com\/([a-zA-Z0-9._-]+)/i);
  if (inMatch) return inMatch[1].toLowerCase();
  return '';
};

const extractUsername = (idCell: string, urls: string[], emailCell: string): string => {
  const cleanId = cleanCell(idCell);
  if (cleanId && cleanId !== '-' && /^[a-zA-Z0-9._-]+$/.test(cleanId)) {
    return cleanId.toLowerCase();
  }
  for (const url of urls) {
    const fromUrl = extractUsernameFromUrl(url);
    if (fromUrl) return fromUrl;
  }
  const cleanEmail = cleanCell(emailCell);
  const naverEmailMatch = cleanEmail.match(/^([a-zA-Z0-9._-]+)@naver\.com$/i);
  if (naverEmailMatch) return naverEmailMatch[1].toLowerCase();
  return '';
};

export const parseDelimitedMatrix = (rawText: string): string[][] => {
  const text = String(rawText || '').replace(/^\uFEFF/, '');
  const firstLine = text.split(/\r?\n/, 1)[0] || '';
  const tabCount = (firstLine.match(/\t/g) || []).length;
  const commaCount = (firstLine.match(/,/g) || []).length;
  const delimiter = tabCount >= commaCount && tabCount > 0 ? '\t' : commaCount > 0 ? ',' : '\t';

  const rows: string[][] = [];
  let row: string[] = [];
  let field = '';
  let inQuotes = false;

  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (inQuotes) {
      if (ch === '"') {
        if (text[i + 1] === '"') {
          field += '"';
          i++;
        } else {
          inQuotes = false;
        }
      } else {
        field += ch;
      }
    } else {
      if (ch === '"' && field.length === 0) {
        inQuotes = true;
      } else if (ch === delimiter) {
        row.push(field);
        field = '';
      } else if (ch === '\n') {
        row.push(field);
        rows.push(row);
        row = [];
        field = '';
      } else if (ch !== '\r') {
        field += ch;
      }
    }
  }

  if (field.length > 0 || row.length > 0) {
    row.push(field);
    rows.push(row);
  }

  return rows;
};

export interface ParsedCrmImportRecord {
  key: string;
  username: string;
  blog_name: string;
  author: string;
  email: string;
  search_keyword: string;
  grade: string;
  total_score: number;
  category: string;
  followers: string;
  total_posts: string;
  real_name: string;
  age: string;
  phone: string;
  visit_dates: string[];
  sent_dates: string[];
  result_status: string;
  memo_parts: string[];
  review_links: RelevanceLink[];
  hasCrmInfo: boolean;
}

const appendUnique = (arr: string[], val: string) => {
  const clean = cleanCell(val);
  if (!clean) return;
  if (!arr.includes(clean)) arr.push(clean);
};

export const parseCrmSheetMatrix = (matrix: string[][]): ParsedCrmImportRecord[] => {
  if (!Array.isArray(matrix) || matrix.length < 2) return [];
  const headers = matrix[0].map((h) => cleanCell(h).toLowerCase());

  const findSingleCol = (predicates: Array<(h: string) => boolean>, fallback = -1): number => {
    for (const pred of predicates) {
      const idx = headers.findIndex(pred);
      if (idx >= 0) return idx;
    }
    return fallback;
  };

  const findAllCols = (pred: (h: string) => boolean): number[] => {
    const out: number[] = [];
    headers.forEach((h, idx) => {
      if (pred(h)) out.push(idx);
    });
    return out;
  };

  const colGrade = findSingleCol([(h) => h.includes('섭외 등급') || h.includes('등급')], 1);
  const colScore = findSingleCol([(h) => h.includes('최종 점수') || h === '점수'], 3);
  const colCategory = findSingleCol([(h) => h.includes('카테고리')], 8);
  const colFollowers = findSingleCol([(h) => h.includes('이웃수')], 9);
  const colPosts = findSingleCol([(h) => h.includes('전체글')], 10);
  const colBlogName = findSingleCol([(h) => h.includes('블로그명')], 11);
  const colNick = findSingleCol([(h) => h.includes('닉네임')], 12);
  const colId = findSingleCol([(h) => h === '아이디' || h.includes('블로그 아이디')], 13);
  const colEmail = findSingleCol([(h) => h.includes('이메일') && !h.includes('발송')], 14);
  const colPostTitle = findSingleCol([(h) => h.includes('포스팅 제목')], 15);
  const colBlogUrl = findSingleCol([(h) => h.includes('블로그 url') || h === 'url'], 18);
  const colKeyword = findSingleCol([(h) => h.includes('검색 키워드') || h.includes('연관성키워드')], 19);
  const colRealName = findSingleCol([(h) => h.includes('블로거이름') || h === '이름' || h === '성함'], 20);
  const colAge = findSingleCol([(h) => h === '나이' || h.includes('연령') || h.includes('세대')], -1);
  const colPhone = findSingleCol([(h) => h.includes('연락처') || h.includes('전화번호') || h.includes('휴대폰')], 21);
  const colResult = findSingleCol([(h) => h === '결과' || h.includes('진행결과')], 22);
  const colMemo = findSingleCol([(h) => h === '메모' || h.includes('비고') || h.includes('특이사항')], -1);

  const contactCols = findAllCols((h) => h.includes('연락일') || h.includes('발송일'));
  const visitCols = findAllCols((h) => h.includes('방문일'));
  const reviewCols = findAllCols((h) => h.includes('방문 리뷰') || h.includes('리뷰'));

  const getCell = (row: string[], idx: number): string => (idx >= 0 && idx < row.length ? cleanCell(row[idx]) : '');

  const aggregated = new Map<string, ParsedCrmImportRecord>();
  const rowSecondaryNames = new Map<string, Array<{ name: string; phone: string; visit: string }>>();

  for (let rIdx = 1; rIdx < matrix.length; rIdx++) {
    const row = matrix[rIdx];
    if (!row || !row.some((c) => cleanCell(c) !== '')) continue;

    const rawBlogName = getCell(row, colBlogName);
    const rawNick = getCell(row, colNick);
    const rawId = getCell(row, colId);
    const rawEmail = getCell(row, colEmail);
    const rawBlogUrl = getCell(row, colBlogUrl);
    const rawKeyword = getCell(row, colKeyword);
    const rawName = getCell(row, colRealName);
    const rawAge = normalizeAgeGroup(getCell(row, colAge));
    const rawPhone = getCell(row, colPhone);
    const rawResult = getCell(row, colResult);
    const rawMemo = getCell(row, colMemo);
    const rawGrade = getCell(row, colGrade);
    const rawScoreStr = getCell(row, colScore);
    const rawCategory = getCell(row, colCategory);
    const rawFollowers = getCell(row, colFollowers);
    const rawPosts = getCell(row, colPosts);
    const rawPostTitle = getCell(row, colPostTitle);

    const rawVisits: string[] = [];
    for (const cIdx of visitCols) {
      const val = getCell(row, cIdx);
      if (!val || val === '-') continue;
      for (const part of val.split(/[,;\n]+/)) {
        const ymd = normalizeDateYmd(part);
        if (ymd) rawVisits.push(ymd);
      }
    }

    const rawContacts: string[] = [];
    for (const cIdx of contactCols) {
      const val = getCell(row, cIdx);
      if (!val || val === '-') continue;
      for (const part of val.split(/[,;\n]+/)) {
        const ymd = normalizeDateYmd(part);
        if (ymd) rawContacts.push(ymd);
      }
    }

    const rawReviews: string[] = [];
    for (const cIdx of reviewCols) {
      const val = getCell(row, cIdx);
      if (val && val !== '-' && val !== '0') rawReviews.push(val);
    }

    const username = extractUsername(rawId, [rawBlogUrl, ...rawReviews], rawEmail);
    const validEmail = isValidEmail(rawEmail) ? rawEmail.toLowerCase() : '';
    const phone = isPhoneLike(rawPhone) ? rawPhone : '';
    const nonPhoneNote = rawPhone && !phone && rawPhone !== '-' && rawPhone !== '0' ? rawPhone : '';

    const normalizedPhoneDigits = normalizePhoneDigits(phone);
    const key =
      username ||
      validEmail ||
      (normalizedPhoneDigits.length >= 8 ? `phone:${normalizedPhoneDigits}` : '') ||
      (rawName ? `name:${rawName}` : '') ||
      (rawNick ? `nick:${rawNick.toLowerCase()}` : '');

    if (!key) continue;

    let record = aggregated.get(key);
    if (!record) {
      record = {
        key,
        username,
        blog_name: '',
        author: '',
        email: '',
        search_keyword: '',
        grade: '',
        total_score: 0,
        category: '',
        followers: '',
        total_posts: '',
        real_name: '',
        age: '',
        phone: '',
        visit_dates: [],
        sent_dates: [],
        result_status: '',
        memo_parts: [],
        review_links: [],
        hasCrmInfo: false
      };
      aggregated.set(key, record);
    }

    if (username && !record.username) record.username = username;
    if (rawBlogName && rawBlogName !== '-' && !record.blog_name) record.blog_name = rawBlogName;
    if (rawNick && rawNick !== '-' && !record.author) record.author = rawNick;
    if (validEmail && !record.email) record.email = validEmail;
    if (rawKeyword && rawKeyword !== '-' && !record.search_keyword) record.search_keyword = rawKeyword;
    if (rawGrade && /^[SABC]등급/.test(rawGrade) && !record.grade) record.grade = rawGrade.slice(0, 3);
    const parsedScore = Number(rawScoreStr.replace(/[^\d.]/g, ''));
    if (Number.isFinite(parsedScore) && parsedScore > record.total_score && parsedScore <= 100) {
      record.total_score = Math.round(parsedScore);
    }
    if (rawCategory && rawCategory !== '-' && !record.category) record.category = rawCategory;
    if (rawFollowers && rawFollowers !== '-' && !record.followers) record.followers = rawFollowers;
    if (rawPosts && rawPosts !== '-' && !record.total_posts) record.total_posts = rawPosts;
    if (rawAge && !record.age) record.age = rawAge;

    // Handle multiple visits with different visitor names/phones on the same blog (e.g. totosieun)
    if (rawName && rawName !== '-') {
      if (!record.real_name) {
        record.real_name = rawName;
      } else if (record.real_name !== rawName) {
        const extras = rowSecondaryNames.get(key) || [];
        // Keep shorter/main blogger name as primary if previous had parenthesis (e.g. 남편)
        if (record.real_name.includes('(') && !rawName.includes('(')) {
          extras.push({ name: record.real_name, phone: record.phone, visit: record.visit_dates[0] || '' });
          record.real_name = rawName;
          if (phone) record.phone = phone;
        } else {
          extras.push({ name: rawName, phone, visit: rawVisits[0] || '' });
        }
        rowSecondaryNames.set(key, extras);
      }
    }

    if (phone && !record.phone) {
      record.phone = phone;
    }

    for (const v of rawVisits) appendUnique(record.visit_dates, v);
    for (const c of rawContacts) appendUnique(record.sent_dates, c);

    if (rawResult && rawResult !== '0' && rawResult !== '-') {
      if (rawResult === '방문' || !record.result_status) {
        record.result_status = rawResult;
      }
      if (rawResult !== '방문' && rawResult !== '답변x') {
        appendUnique(record.memo_parts, rawResult);
      }
    }

    if (rawEmail && !validEmail && rawEmail !== '정보 없음' && rawEmail !== '-' && rawEmail !== '0') {
      if (rawEmail === '리뷰노트') {
        appendUnique(record.memo_parts, '채널: 리뷰노트');
      } else if (rawVisits.length > 0 || rawName || phone) {
        appendUnique(record.memo_parts, `연락채널: ${rawEmail}`);
      }
    }

    if (nonPhoneNote) {
      appendUnique(record.memo_parts, nonPhoneNote);
    }

    if (rawMemo && rawMemo !== '-') {
      appendUnique(record.memo_parts, rawMemo);
    }

    for (const rev of rawReviews) {
      if (/먹튀/.test(rev)) {
        appendUnique(record.memo_parts, `[주의] ${rev}`);
      } else if (/^https?:\/\//i.test(rev)) {
        if (!record.review_links.some((l) => l.link === rev)) {
          record.review_links.push({
            title: rawPostTitle || `${record.author || record.real_name || record.username || '블로거'} 방문 리뷰`,
            link: rev,
            ...(rawVisits[0] ? { postDate: rawVisits[0] } : {})
          });
        }
        appendUnique(record.memo_parts, `리뷰: ${rev}`);
      } else {
        appendUnique(record.memo_parts, `리뷰: ${rev}`);
      }
    }

    if (
      rawVisits.length > 0 ||
      Boolean(rawName) ||
      Boolean(phone) ||
      Boolean(nonPhoneNote) ||
      Boolean(rawAge) ||
      Boolean(rawMemo) ||
      rawResult === '방문' ||
      (rawResult !== '' && rawResult !== '0' && rawResult !== '답변x') ||
      rawReviews.length > 0
    ) {
      record.hasCrmInfo = true;
    }
  }

  // Finalize secondary visitor notes & sort dates
  for (const [key, record] of aggregated.entries()) {
    const extras = rowSecondaryNames.get(key);
    if (extras && extras.length > 0) {
      for (const ex of extras) {
        const parts = [ex.name, ex.phone, ex.visit ? `(${ex.visit})` : ''].filter(Boolean).join(' ');
        if (parts) appendUnique(record.memo_parts, `추가방문자: ${parts}`);
      }
    }
    record.visit_dates.sort();
    record.sent_dates.sort();
  }

  return Array.from(aggregated.values());
};

export interface CrmUpdateItem {
  existing: RelevanceCustomer;
  record: ParsedCrmImportRecord;
  mergedData: Omit<RelevanceCustomer, 'id' | 'userId'>;
  changedFields: string[];
}

export interface CrmCreateItem {
  record: ParsedCrmImportRecord;
  createData: Omit<RelevanceCustomer, 'id' | 'userId'>;
}

export interface CrmImportPlan {
  totalParsedRows: number;
  crmInfoRowCount: number;
  updates: CrmUpdateItem[];
  alreadyUpToDateCount: number;
  newCandidates: CrmCreateItem[];
}

const getExistingVisitDates = (c: RelevanceCustomer): string[] => {
  const raw =
    Array.isArray(c.visit_dates) && c.visit_dates.length > 0
      ? c.visit_dates
      : c.visit_date
      ? [c.visit_date]
      : [];
  return Array.from(new Set(raw.map((d) => String(d || '').trim()).filter(Boolean))).sort();
};

const mergeMemoText = (existingMemo: string, additions: string[]): string => {
  const base = cleanCell(existingMemo);
  const toAdd = additions.filter((part) => {
    const clean = cleanCell(part);
    if (!clean) return false;
    return !base.includes(clean);
  });
  if (toAdd.length === 0) return base;
  const combined = base ? `${base} / ${toAdd.join(' / ')}` : toAdd.join(' / ');
  return combined.slice(0, 1000);
};

export const buildCrmImportPlan = (
  records: ParsedCrmImportRecord[],
  existingCustomers: RelevanceCustomer[],
  defaultStoreKeyword: string
): CrmImportPlan => {
  const byUsername = new Map<string, RelevanceCustomer>();
  const byEmail = new Map<string, RelevanceCustomer>();
  const byPhone = new Map<string, RelevanceCustomer>();
  const byNameNick = new Map<string, RelevanceCustomer>();

  for (const c of existingCustomers) {
    const u = cleanCell(c.username).toLowerCase();
    if (u && !byUsername.has(u)) byUsername.set(u, c);

    const e = cleanCell(c.email).toLowerCase();
    if (e && isValidEmail(e) && !byEmail.has(e)) byEmail.set(e, c);

    const p = normalizePhoneDigits(c.phone);
    if (p.length >= 9 && !byPhone.has(p)) byPhone.set(p, c);

    const rn = cleanCell(c.real_name);
    const au = cleanCell(c.author).toLowerCase();
    if (rn && au) {
      byNameNick.set(`${rn}::${au}`, c);
    } else if (rn) {
      byNameNick.set(`${rn}::`, c);
    }
  }

  const primaryStoreKeyword =
    String(defaultStoreKeyword || '')
      .split(/[\n,;]+/)
      .map((k) => k.trim())
      .find(Boolean) || '매장방문';

  const updates: CrmUpdateItem[] = [];
  const newCandidates: CrmCreateItem[] = [];
  let alreadyUpToDateCount = 0;
  let crmInfoRowCount = 0;

  const matchedCustomerIds = new Set<string>();

  for (const rec of records) {
    if (rec.hasCrmInfo) crmInfoRowCount++;

    const phoneDigits = normalizePhoneDigits(rec.phone);
    const matched =
      (rec.username ? byUsername.get(rec.username) : undefined) ||
      (rec.email ? byEmail.get(rec.email) : undefined) ||
      (phoneDigits.length >= 9 ? byPhone.get(phoneDigits) : undefined) ||
      (rec.real_name && rec.author ? byNameNick.get(`${rec.real_name}::${rec.author.toLowerCase()}`) : undefined) ||
      (rec.real_name && !rec.username ? byNameNick.get(`${rec.real_name}::`) : undefined);

    if (matched && matched.id) {
      if (matchedCustomerIds.has(matched.id)) continue;
      matchedCustomerIds.add(matched.id);

      const changedFields: string[] = [];

      const existingVisits = getExistingVisitDates(matched);
      const mergedVisits = Array.from(new Set([...existingVisits, ...rec.visit_dates])).sort();
      if (mergedVisits.length !== existingVisits.length || mergedVisits.some((d, i) => d !== existingVisits[i])) {
        changedFields.push('방문이력');
      }

      const nextRealName = cleanCell(matched.real_name) || rec.real_name;
      if (nextRealName !== cleanCell(matched.real_name)) {
        changedFields.push('이름');
      }

      const nextAge = cleanCell(matched.age) || rec.age;
      if (nextAge !== cleanCell(matched.age)) {
        changedFields.push('세대');
      }

      const nextPhone = cleanCell(matched.phone) || rec.phone;
      if (nextPhone !== cleanCell(matched.phone)) {
        changedFields.push('연락처');
      }

      const nextMemo = mergeMemoText(matched.memo || '', rec.memo_parts);
      if (nextMemo !== cleanCell(matched.memo)) {
        changedFields.push('메모');
      }

      const nextSentDate = cleanCell(matched.sent_date) || rec.sent_dates[rec.sent_dates.length - 1] || '';
      const nextIsSent = Boolean(matched.is_sent) || rec.sent_dates.length > 0;
      const nextSentEmail =
        cleanCell(matched.sent_email) ||
        (nextIsSent ? cleanCell(matched.email) || rec.email || (matched.username ? `${matched.username}@naver.com` : '') : '');
      if (nextIsSent !== Boolean(matched.is_sent) || nextSentDate !== cleanCell(matched.sent_date)) {
        changedFields.push('연락이력');
      }

      // Merge review URLs into relevance_links if not already present
      const existingLinks = Array.isArray(matched.relevance_links) ? matched.relevance_links : [];
      const mergedLinksMap = new Map<string, RelevanceLink>();
      for (const l of existingLinks) {
        if (l?.link) mergedLinksMap.set(l.link, l);
      }
      let linksAdded = false;
      for (const l of rec.review_links) {
        if (l.link && !mergedLinksMap.has(l.link)) {
          mergedLinksMap.set(l.link, l);
          linksAdded = true;
        }
      }
      if (linksAdded) {
        changedFields.push('리뷰링크');
      }

      const nextBlogName = cleanCell(matched.blog_name) || rec.blog_name;
      const nextAuthor = cleanCell(matched.author) || rec.author;
      const nextEmail = cleanCell(matched.email) || rec.email;

      if (changedFields.length === 0) {
        if (rec.hasCrmInfo) alreadyUpToDateCount++;
        continue;
      }

      const mergedData: Omit<RelevanceCustomer, 'id' | 'userId'> = {
        blog_name: nextBlogName,
        author: nextAuthor,
        username: matched.username || rec.username,
        email: nextEmail,
        relevance_keyword: matched.relevance_keyword || primaryStoreKeyword,
        search_keyword: matched.search_keyword || rec.search_keyword || '',
        grade: matched.grade || rec.grade || 'B등급',
        total_score: matched.total_score || rec.total_score || 0,
        category: matched.category || rec.category || '',
        followers: matched.followers || rec.followers || '0',
        total_posts: matched.total_posts || rec.total_posts || '0',
        is_sent: nextIsSent,
        sent_date: nextSentDate,
        sent_email: nextSentEmail,
        visit_date: mergedVisits[mergedVisits.length - 1] || '',
        visit_dates: mergedVisits,
        real_name: nextRealName,
        age: nextAge,
        phone: nextPhone,
        memo: nextMemo,
        relevance_links: Array.from(mergedLinksMap.values()).slice(0, 20),
        source: matched.source
      };

      updates.push({
        existing: matched,
        record: rec,
        mergedData,
        changedFields
      });
    } else if (rec.hasCrmInfo) {
      const latestVisit = rec.visit_dates[rec.visit_dates.length - 1] || '';
      const latestSent = rec.sent_dates[rec.sent_dates.length - 1] || '';
      const resolvedEmail = rec.email || (rec.username ? `${rec.username}@naver.com` : '');

      const createData: Omit<RelevanceCustomer, 'id' | 'userId'> = {
        blog_name: rec.blog_name || rec.author || rec.real_name || rec.username || '방문 블로거',
        author: rec.author || rec.real_name || rec.username || '',
        username: rec.username || '',
        email: resolvedEmail,
        relevance_keyword: primaryStoreKeyword,
        search_keyword: rec.search_keyword || '',
        grade: rec.grade || 'B등급',
        total_score: rec.total_score || 0,
        category: rec.category || '',
        followers: rec.followers || '0',
        total_posts: rec.total_posts || '0',
        is_sent: Boolean(latestSent),
        sent_date: latestSent,
        sent_email: latestSent ? resolvedEmail : '',
        visit_date: latestVisit,
        visit_dates: rec.visit_dates,
        real_name: rec.real_name || '',
        age: rec.age || '',
        phone: rec.phone || '',
        memo: rec.memo_parts.join(' / ').slice(0, 1000),
        relevance_links: rec.review_links.slice(0, 20),
        source: 'manual'
      };

      newCandidates.push({ record: rec, createData });
    }
  }

  return {
    totalParsedRows: records.length,
    crmInfoRowCount,
    updates,
    alreadyUpToDateCount,
    newCandidates
  };
};
