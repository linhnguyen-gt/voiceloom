import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { test } from "node:test";
import { ACCESS_PROFILES, PROFILE_IDS, getProfile, listProfiles } from "../core/access-profiles.js";
import { PEER_CATALOG, getPeerById } from "../core/peer-catalog.js";
import { formatForSpeech } from "../core/speech-formatter.js";
import { sanitizeOutboundRequest } from "../core/sly-data-guard.js";
import { auditVoiceReadiness } from "../core/voice-audit.js";

const words = count => Array(count).fill("word").join(" ");
const wordCount = text => text.split(/\s+/).length;

test("access profiles preserve order and expose the configured accessibility settings", () => {
  assert.deepEqual(PROFILE_IDS, ["standard", "motor-friendly", "high-contrast", "calm-focus"]);
  const profiles = listProfiles();
  assert.deepEqual(profiles.map(profile => profile.id), PROFILE_IDS);
  assert.deepEqual(profiles.map(profile => profile.hitTargetPx), [44, 72, 56, 60]);
  assert.deepEqual(profiles.map(profile => profile.fontScale), [1, 1.15, 1.25, 1.12]);
  assert.deepEqual(profiles.map(profile => profile.defaultSpeechRate), [1, 0.95, 1, 0.85]);
  assert.deepEqual(profiles.map(profile => profile.confirmPauseMs), [0, 600, 250, 400]);
  assert.equal(getProfile("motor-friendly").autoScanDefault, true);
  assert.equal(getProfile("high-contrast").highContrast, true);
  assert.equal(getProfile("calm-focus").calmMode, true);
});

test("access profile copies are independent and invalid IDs return null", () => {
  const profile = getProfile("standard");
  const profiles = listProfiles();
  assert.notStrictEqual(profile, ACCESS_PROFILES.standard);
  assert.notStrictEqual(profiles[0], profile);
  profile.name = "Edited";
  profiles[0].hitTargetPx = 100;
  profiles.pop();
  assert.equal(getProfile("standard").name, "Standard Balanced");
  assert.equal(listProfiles()[0].hitTargetPx, 44);
  assert.equal(listProfiles().length, 4);
  for (const id of ["unknown", "constructor", "__proto__", ["standard"], null]) {
    assert.equal(getProfile(id), null);
  }
});

test("speech formatter cleans markdown and replaces bare links with the hostname", () => {
  const text = "# Release notes\n- **Read** [the guide](https://example.com/path).\n"
    + "1. _Visit_ https://foo.example/bar?secret=sample.\n"
    + "* Try *this* `command`.\n```js\ncheck status\n```";
  const result = formatForSpeech(text);
  assert.deepEqual(result.sentences, [
    "Release notes.", "Read the guide.", "Visit link to foo.example.", "Try this command.", "check status.",
  ]);
  assert.equal(result.spokenText, result.sentences.join(" "));
  assert.equal(result.spokenSummary, result.sentences.slice(0, 3).join(" "));
  assert.equal(result.wordCount, 14);
  assert.equal(result.estimatedSeconds, 6);
  assert.equal(formatForSpeech('> [Guide](https://example.com/path "Title") and <https://foo.example/path>.').spokenText,
    "Guide and link to foo.example.");
});

test("speech formatter expands each acronym once", () => {
  const result = formatForSpeech("CORS and BYOK. MCP loads HOCON and handles PII. CORS BYOK MCP HOCON PII.");
  assert.deepEqual(result.sentences, [
    "cross-origin resource sharing (CORS) and bring your own key (BYOK).",
    "Model Context Protocol (MCP) loads HOCON config and handles personal information.",
    "CORS BYOK MCP HOCON PII.",
  ]);
});

test("speech formatter clamps sentence limits and caps the summary at 60 words", () => {
  for (const [maximum, expected] of [[0, 8], ["12", 12], [12.8, 12], ["bad", 20], [undefined, 20], [100, 35]]) {
    const result = formatForSpeech(words(130), { maxWordsPerSentence: maximum });
    assert.equal(wordCount(result.sentences[0]), expected);
    assert.ok(result.sentences.every(sentence => wordCount(sentence) <= expected));
    assert.equal(wordCount(result.spokenSummary), Math.min(3 * expected, 60));
    assert.equal(result.wordCount, 130);
  }
});

test("speech formatter rejects empty input and scores listening effort", () => {
  for (const input of [null, 0, "", " \t\n"]) {
    assert.deepEqual(formatForSpeech(input), {
      ok: false, reason: "Text is required for speech formatting.", field: "text",
    });
  }
  assert.ok(formatForSpeech("**Short words.**").cognitiveLoadScore > formatForSpeech("Short words.").cognitiveLoadScore);
  assert.ok(formatForSpeech("Go. ".repeat(10)).cognitiveLoadScore > formatForSpeech("Go ".repeat(10)).cognitiveLoadScore);
  assert.equal(formatForSpeech(words(1000)).cognitiveLoadScore, 100);
  assert.equal(formatForSpeech("Go").estimatedSeconds, 1);
});

const bridgeManifest = { actions: { module: "./bridge-actions.js" } };
const manifest = {
  brand: "Sample site",
  networks: [{ description: words(35), sample_queries: [words(19), words(21)] }],
  actions: { bridge: "./bridge/action-bridge.html", agentTools: ["lookup"] },
  peer_policy: { mode: "closed" },
  allowed_peers: [],
  deployment: { mode: "static", direct_byok: true },
};

test("voice audit reports CORS-blocked or missing evidence as unavailable", () => {
  const url = "https://audit.example/";
  const result = auditVoiceReadiness({ url, bridgeManifest, manifest: null, fetchError: "CORS blocked" });
  assert.deepEqual([result.ok, result.status, result.url, result.siteName, result.score, result.grade, result.reason],
    [true, "unavailable", url, "Unknown site", 0, "Unavailable", "CORS blocked"]);
  assert.deepEqual(result.checks.map(check => check.maxPoints), [20, 20, 15, 15, 15, 15]);
  assert.ok(result.checks.every(check => check.status === "unavailable" && check.points === 0));
  assert.ok(result.checks.every(check => check.label && check.evidence === "Site manifest unavailable."));
  assert.deepEqual(result.concreteFixes, ["Serve agent-manifest.json over HTTPS with Access-Control-Allow-Origin: *."]);
  assert.equal(formatForSpeech(result.spokenBrief).sentences.length, 3);
  assert.equal(auditVoiceReadiness().reason, "Could not load agent-manifest.json (CORS blocked or unreachable).");
});

test("voice audit awards all 100 points with evidence for each passing check", () => {
  const result = auditVoiceReadiness({ manifest, bridgeManifest });
  assert.deepEqual([result.score, result.grade, result.siteName], [100, "A", "Sample site"]);
  assert.ok(result.checks.every(check => check.status === "pass" && check.points === check.maxPoints));
  assert.match(result.checks[0].evidence, /35 words/);
  assert.match(result.checks[3].evidence, /2 usable sample queries averaging 20 words/);
  assert.deepEqual(result.concreteFixes, []);
  assert.equal(formatForSpeech(result.spokenBrief).sentences.length, 3);
});

test("voice audit reports actionable fixes and accepts explicit network tool boundaries", () => {
  const result = auditVoiceReadiness({ manifest: { networks: [{ description: "Find local events." }] } });
  assert.deepEqual([result.score, result.grade, result.concreteFixes.length], [20, "F", 5]);
  for (const field of ["actions.bridge", "actions.agentTools", "sample_queries", "allowed_peers", "deployment.mode"]) {
    assert.ok(result.concreteFixes.some(fix => fix.includes(field)));
  }
  const input = { manifest: { ...manifest, actions: { bridge: manifest.actions.bridge } }, bridgeManifest };
  assert.equal(auditVoiceReadiness(input).score, 85);
  assert.equal(auditVoiceReadiness({ ...input, network: { tools: [{ name: "entry", tools: [] }] } }).score, 100);
  assert.equal(auditVoiceReadiness({ ...input, network: { tools: [{ name: "entry" }] } }).score, 85);
  const malformed = { tools: [{ name: "entry", tools: [] }, { name: "other", tools: "*" }] };
  assert.equal(auditVoiceReadiness({ ...input, network: malformed }).score, 85);
  const noByok = { ...input.manifest, deployment: { mode: "static", direct_byok: false } };
  assert.equal(auditVoiceReadiness({ ...input, manifest: noByok }).grade, "B");
});

test("outbound guard redacts contact details, API keys, a test card, and private context", async () => {
  const query = "Email user@example.com, phone +1 (202) 555-0148, card 4111-1111-1111-1111, "
    + "keys sk-example-only and otk_example_only, note FICTIONAL NOTE.";
  const slyData = { medicalNote: "Fictional Note", unused: "keep private", short: "yes", number: 72 };
  const result = await sanitizeOutboundRequest(query, slyData);
  assert.equal(result.ok, true);
  assert.equal(result.originalLength, query.length);
  assert.equal(result.sanitizedQuery, "Email [REDACTED:EMAIL], phone [REDACTED:PHONE], card [REDACTED:CARD], "
    + "keys [REDACTED:API_KEY] and [REDACTED:API_KEY], note [REDACTED:SLY_MEDICALNOTE].");
  assert.deepEqual(result.strippedFields, ["medicalNote"]);
  assert.deepEqual(result.allowedSlyKeys, []);
  assert.deepEqual(result.deniedSlyKeys, Object.keys(slyData));
});

test("outbound guard fully redacts overlapping and case-varied literal private values", async () => {
  const slyData = { contact: "USER@", memo: "A+B (private)", repeat: "abab" };
  const result = await sanitizeOutboundRequest("user@example.com plus a+b (PRIVATE) and ababab.", slyData);
  assert.equal(result.sanitizedQuery, "[REDACTED:SLY_CONTACT] plus [REDACTED:SLY_MEMO] and [REDACTED:SLY_REPEAT].");
  assert.deepEqual(result.strippedFields, Object.keys(slyData));
});

test("outbound guard masks adjacent numbers when their separators form one long run", async () => {
  for (const sequence of ["2025550148 4155550123", "202 555 0148 415 555 0123", "4111 1111 1111 1111 4012 8888 8888 1881"]) {
    const result = await sanitizeOutboundRequest(`Numbers ${sequence}.`);
    assert.match(result.sanitizedQuery, /^Numbers (?:\[REDACTED:(?:PHONE|CARD)\] ?)+\.$/);
  }
  assert.equal((await sanitizeOutboundRequest("ID 20000000000000000000")).sanitizedQuery, "ID 20000000000000000000");
});

test("outbound guard hashes canonical JSON and measures the sanitized consent preview", async () => {
  const query = "x".repeat(140);
  const slyData = { unused: "private value" };
  const result = await sanitizeOutboundRequest(query, slyData);
  const { sanitizedQuery, strippedFields, deniedSlyKeys } = result;
  const expectedHash = createHash("sha256").update(JSON.stringify({ sanitizedQuery, strippedFields, deniedSlyKeys })).digest("hex");
  assert.match(result.receiptHash, /^[a-f0-9]{64}$/);
  assert.equal(result.receiptHash, expectedHash);
  assert.equal((await sanitizeOutboundRequest(query, slyData)).receiptHash, expectedHash);
  assert.equal(result.exceedsConsentPreviewLimit, false);
  assert.equal((await sanitizeOutboundRequest(`${query}y`, null)).exceedsConsentPreviewLimit, true);
  assert.equal((await sanitizeOutboundRequest(`${"x".repeat(125)} note`, { private: "note" })).exceedsConsentPreviewLimit, true);
  for (const input of [null, 12, "", " \n"]) {
    assert.deepEqual(await sanitizeOutboundRequest(input), { ok: false, reason: "Outbound query cannot be empty.", field: "query" });
  }
});

test("peer catalog provides four HTTPS destinations without offline claims", () => {
  assert.deepEqual(PEER_CATALOG.map(peer => peer.id), ["deadline-desk", "rayo", "agent-atlas", "bounty-desk"]);
  for (const peer of PEER_CATALOG) {
    for (const url of [peer.siteUrl, peer.manifestUrl, peer.networkUrl]) assert.equal(new URL(url).protocol, "https:");
    assert.equal(peer.manifestUrl, new URL("agent-manifest.json", peer.siteUrl).href);
    assert.equal(peer.offlineSnapshot, null);
    assert.deepEqual(getPeerById(peer.id), peer);
  }
  assert.equal(getPeerById("rayo").name, "Rayo Search");
  assert.equal(getPeerById("unknown"), null);
});
