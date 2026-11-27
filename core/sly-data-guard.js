const EMAIL = /[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g;
const API_KEY = /\b(?:(?:sk|otk|ghp|gho)[-_][-_A-Za-z0-9]{5,}|AKIA[-_A-Za-z0-9]{6,})/g;
const DOTTED_PHONE = /(?<!\d)(?:\+?\d{1,3}[. ])?\d{3}\.\d{3}\.\d{4}(?!\d)/g;
const NUMBER_SEQUENCE = /(?<!\d)(?:\+[ \t]*)?\(?\d(?:[ \t()-]*\d)+\)?/g;

function numberLabel(value) {
  const digitCount = value.replace(/\D/g, "").length;
  const hasPhoneFormatting = /^[+(]/.test(value);
  if (digitCount >= 13 && digitCount <= 19 && (!hasPhoneFormatting || digitCount > 15)) return "CARD";
  if (digitCount >= 8 && digitCount <= 15) return "PHONE";
  // Adjacent sensitive numbers can form one longer run through shared separators.
  if (digitCount > 19 && /\d[ \t()-]+\d/.test(value)) return "CARD";
  return null;
}

function redactMatches(query, matches) {
  const spans = [];
  // Merge overlaps so neither redaction can expose part of another match.
  for (const match of matches.sort((a, b) => a.start - b.start || b.end - a.end)) {
    const previous = spans.at(-1);
    if (!previous || match.start >= previous.end) {
      spans.push(match);
      continue;
    }
    previous.end = Math.max(previous.end, match.end);
    for (const label of match.labels) previous.labels.add(label);
  }

  const pieces = [];
  let offset = 0;
  for (const { start, end, labels } of spans) {
    const privateLabels = [...labels].filter(label => label.startsWith("SLY_"));
    const markers = privateLabels.length ? privateLabels : [[...labels][0]];
    pieces.push(query.slice(offset, start), ...markers.map(label => `[REDACTED:${label}]`));
    offset = end;
  }
  pieces.push(query.slice(offset));
  return pieces.join("");
}

export async function sanitizeOutboundRequest(query, slyData = {}) {
  if (typeof query !== "string" || !query.trim()) {
    return { ok: false, reason: "Outbound query cannot be empty.", field: "query" };
  }

  const deniedSlyKeys = Object.keys(slyData || {});
  const strippedFields = [];
  const matches = [];
  const addMatch = (start, length, label) => {
    matches.push({ start, end: start + length, labels: new Set([label]) });
  };

  for (const [pattern, label] of [[EMAIL, "EMAIL"], [API_KEY, "API_KEY"], [DOTTED_PHONE, "PHONE"]]) {
    for (const match of query.matchAll(pattern)) addMatch(match.index, match[0].length, label);
  }
  for (const match of query.matchAll(NUMBER_SEQUENCE)) {
    const label = numberLabel(match[0]);
    if (label) addMatch(match.index, match[0].length, label);
  }

  for (const key of deniedSlyKeys) {
    const value = slyData[key];
    if (typeof value !== "string" || value.length < 4) continue;
    const pattern = new RegExp(`(?=(${RegExp.escape(value)}))`, "giu");
    const label = `SLY_${key.toUpperCase()}`;
    let found = false;
    for (const match of query.matchAll(pattern)) {
      addMatch(match.index, match[1].length, label);
      found = true;
    }
    if (found) strippedFields.push(key);
  }

  const sanitizedQuery = redactMatches(query, matches);
  const canonical = JSON.stringify({ sanitizedQuery, strippedFields, deniedSlyKeys });
  const digest = await globalThis.crypto.subtle.digest("SHA-256", new TextEncoder().encode(canonical));
  const receiptHash = Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2, "0")).join("");

  return {
    ok: true,
    originalLength: query.length,
    sanitizedQuery,
    strippedFields,
    allowedSlyKeys: [],
    deniedSlyKeys,
    exceedsConsentPreviewLimit: sanitizedQuery.length > 140,
    receiptHash,
  };
}
