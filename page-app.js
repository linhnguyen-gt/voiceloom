// Shared page controller for VoiceLoom.
// Both manual controls, voice commands, and site-actions.js call the exact same App.page methods.
import { ACCESS_PROFILES, PROFILE_IDS, getProfile, listProfiles } from "./core/access-profiles.js";
import { formatForSpeech } from "./core/speech-formatter.js";
import { auditVoiceReadiness } from "./core/voice-audit.js";
import { sanitizeOutboundRequest } from "./core/sly-data-guard.js";
import { PEER_CATALOG, getPeerById } from "./core/peer-catalog.js";
import { fetchPeerAudit, resolveAuditUrls } from "./core/peer-audit.js";
import { VoiceController, parseVoiceCommand } from "./voice-engine.js";

const STORAGE_KEY = "voiceloom.workspace.v1";

function readWorkspace() {
  try {
    return globalThis.localStorage?.getItem(STORAGE_KEY);
  } catch {
    return undefined;
  }
}

function writeWorkspace(data) {
  try {
    if (globalThis.localStorage) {
      const raw = JSON.stringify(data);
      localStorage.setItem(STORAGE_KEY, raw);
      return raw;
    }
  } catch {
    // Ignore storage quota or private-mode restrictions.
  }
  return undefined;
}

/**
 * Manages VoiceLoom's adaptive UI state, voice/switch controls, peer audits, and privacy gate.
 */
export class VoiceLoomPage {
  constructor() {
    this.storedWorkspace = readWorkspace();
    let saved;
    try { saved = JSON.parse(this.storedWorkspace ?? "null"); } catch { saved = null; }
    const initialProfile = getProfile(saved?.profileId) ? saved.profileId : "standard";
    this.profileId = initialProfile;
    this.speechRate = Number.isFinite(saved?.speechRate)
      ? Math.min(1.4, Math.max(0.7, Number(saved.speechRate)))
      : ACCESS_PROFILES[initialProfile].defaultSpeechRate;
    this.scanMode = saved?.scanMode === true;
    this.macros = Array.isArray(saved?.macros) ? saved.macros.filter(m =>
      typeof m?.phrase === "string" && ["profile", "audit", "speak_summary"].includes(m.actionType)
      && typeof m.targetValue === "string").slice(0, 20) : [];
    this.receipts = Array.isArray(saved?.receipts) ? saved.receipts.filter(receipt =>
      typeof receipt?.receiptHash === "string" && /^[a-f0-9]{64}$/.test(receipt.receiptHash)
      && typeof receipt.sanitizedQuery === "string" && typeof receipt.peerOrigin === "string").slice(0, 10) : [];
    this.version = Number.isInteger(saved?.version) && saved.version >= 0 ? saved.version : 0;
    this.latestAudit = null;
    this.latestSpeech = null;
    this.pendingConsent = null;
    this.auditController = null;
    this.consentRequest = 0;

    // Browser-local private context (sly_data). Never sent to peers or published in manifests.
    this.privateSlyData = {
      email: "alex.rivera@example.org",
      phone: "+1-555-014-8821",
      medicalNote: "spinal cord injury hands-free voice dictation",
      apiKey: "sk-demo-private-998877",
    };

    this.voice = new VoiceController({
      onTranscript: (text, isFinal) => this.handleTranscript(text, isFinal),
      onStatus: (msg) => this.setVoiceStatus(msg),
      onListeningChange: (on) => this.renderListeningButton(on),
      onScanTarget: (label) => this.setVoiceStatus(`Switch scan highlighted: ${label}. Press Space or Switch Action to activate.`),
    });

    this.applyDomTheme();
    this.bindUi();
    this.renderAll();
    if (this.scanMode) this.voice.setScanMode(true);
  }

  persist() {
    this.storedWorkspace = writeWorkspace({
      profileId: this.profileId,
      speechRate: this.speechRate,
      scanMode: this.scanMode,
      macros: this.macros,
      receipts: this.receipts,
      version: this.version,
    }) ?? this.storedWorkspace;
  }

  checkWorkspaceStorage() {
    if (readWorkspace() !== this.storedWorkspace) {
      return { ok: false, reason: "Saved workspace data changed or became unavailable. Reload this tab before editing." };
    }
    return { ok: true };
  }

  /**
   * Return plain JSON snapshot of current workspace state (never exposing private sly_data).
   *
   * :return: Public workspace state object.
   */
  getState() {
    const activeProfile = getProfile(this.profileId) || getProfile("standard");
    return {
      ok: true,
      version: this.version,
      activeProfile,
      speechRate: this.speechRate,
      scanMode: this.scanMode,
      macroCount: this.macros.length,
      receiptCount: this.receipts.length,
      latestAudit: this.latestAudit ? {
        status: this.latestAudit.status, score: this.latestAudit.score, grade: this.latestAudit.grade,
      } : null,
      peerCatalog: PEER_CATALOG.map((p) => ({
        id: p.id,
        name: p.name,
        category: p.category,
        siteUrl: p.siteUrl,
        networkUrl: p.networkUrl,
      })),
      unsupported: [
        "Bypassing CAPTCHAs or human-verification gates",
        "Submitting forms or accounts on external platforms like Devpost",
        "Medical diagnosis or storing clinical records on a server",
      ],
    };
  }

  /**
   * Return all four accessibility layout profiles.
   *
   * :return: Plain JSON list of profiles.
   */
  listAccessProfiles() {
    return {
      ok: true,
      activeProfileId: this.profileId,
      profiles: listProfiles(),
    };
  }

  applyPageProfile(args) {
    const result = this.applyAccessProfile(args);
    if (!result.ok) {
      this.renderAll();
      this.setVoiceStatus(result.reason);
    }
  }

  /**
   * Apply an accessibility profile, optional speech rate, and optional single-switch scan mode.
   *
   * :param args: Object with profileId and optional speechRate, scanMode.
   * :return: Updated state or refusal object.
   */
  applyAccessProfile(args = {}) {
    const storage = this.checkWorkspaceStorage();
    if (!storage.ok) return storage;
    const profile = getProfile(args.profileId);
    if (!profile) {
      return {
        ok: false,
        reason: `Unknown profile "${args.profileId}". Choose one of: ${PROFILE_IDS.join(", ")}.`,
        field: "profileId",
      };
    }
    if (args.speechRate !== undefined) {
      const rate = Number(args.speechRate);
      if (!Number.isFinite(rate) || rate < 0.7 || rate > 1.4) {
        return {
          ok: false,
          reason: "Speech rate must be between 0.7 and 1.4.",
          field: "speechRate",
        };
      }
      this.speechRate = Math.round(rate * 100) / 100;
    } else {
      this.speechRate = profile.defaultSpeechRate;
    }
    if (args.scanMode !== undefined) this.scanMode = Boolean(args.scanMode);
    else if (profile.id !== this.profileId) this.scanMode = profile.autoScanDefault;
    this.profileId = profile.id;
    this.version += 1;
    this.persist();
    this.applyDomTheme();
    if (this.voice.scanning !== this.scanMode) this.voice.setScanMode(this.scanMode);
    this.renderAll();
    const announcement = `${profile.name} profile active. Speech rate ${this.speechRate}x. Single-switch scan ${this.scanMode ? "enabled" : "off"}.`;
    this.announce(announcement);
    return {
      ok: true,
      message: announcement,
      state: this.getState(),
    };
  }

  /**
   * Format text for calm, readable speech playback and update the speech preview panel.
   *
   * :param args: Object with text and optional maxWordsPerSentence.
   * :return: Formatted speech payload or refusal.
   */
  formatForSpeech(args = {}) {
    const result = formatForSpeech(args.text, {
      maxWordsPerSentence: args.maxWordsPerSentence,
    });
    if (!result.ok) {
      return result;
    }
    this.latestSpeech = result;
    this.renderSpeechPreview();
    return result;
  }

  /**
   * Audit an Open Agentic Web site URL or catalog peer for voice-first readiness.
   *
   * :param args: Object with url, catalogId, manifest, or bridgeManifest.
   * :return: Grounded voice-readiness audit result.
   */
  async auditPeerSite(args = {}) {
    const catalogPeer = args.catalogId ? getPeerById(args.catalogId) : null;
    const rawUrl = args.url || catalogPeer?.siteUrl || "";
    if (!args.manifest && !rawUrl) {
      return {
        ok: false,
        reason: "Provide a site URL, catalogId, or manifest object to audit.",
        field: "url",
      };
    }

    const resolved = args.manifest ? null : this.resolvePeerManifestUrl(rawUrl);
    if (resolved && !resolved.ok) return resolved;
    this.auditController?.abort();
    const controller = new AbortController();
    this.auditController = controller;
    let auditResult;
    if (args.manifest) {
      auditResult = auditVoiceReadiness({
        url: rawUrl || "provided-manifest",
        manifest: args.manifest,
        network: args.network,
        bridgeManifest: args.bridgeManifest || null,
      });
    } else {
      auditResult = await fetchPeerAudit(resolved, controller.signal);
    }

    if (controller.signal.aborted) return { ok: false, status: "superseded", reason: "This audit was superseded." };
    this.auditController = null;
    this.latestAudit = auditResult;
    this.renderAuditResult();
    if (auditResult.spokenBrief) {
      this.announce(auditResult.spokenBrief);
    }
    return auditResult;
  }

  resolvePeerManifestUrl(input) {
    const trimmed = String(input || "").trim();
    const byId = getPeerById(trimmed.toLowerCase());
    return resolveAuditUrls(byId?.siteUrl || trimmed, globalThis.document?.URL || import.meta.url);
  }

  /**
   * Save a custom spoken macro into browser localStorage.
   *
   * :param args: Macro { phrase, actionType, targetValue }.
   * :return: Updated state or validation refusal.
   */
  saveVoiceMacro(args = {}) {
    const storage = this.checkWorkspaceStorage();
    if (!storage.ok) return storage;
    const phrase = String(args.phrase || "").trim();
    const actionType = String(args.actionType || "").trim();
    const targetValue = String(args.targetValue || "").trim();
    if (phrase.length < 2 || phrase.length > 80) {
      return { ok: false, reason: "Macro phrase must be 2 to 80 characters.", field: "phrase" };
    }
    if (!["profile", "audit", "speak_summary"].includes(actionType)) {
      return { ok: false, reason: "Action type must be profile, audit, or speak_summary.", field: "actionType" };
    }
    if (actionType === "profile" && !getProfile(targetValue)) {
      return { ok: false, reason: `Unknown target profile "${targetValue}".`, field: "targetValue" };
    }
    if (targetValue.length < 1 || targetValue.length > 200) {
      return { ok: false, reason: "Target value must be 1 to 200 characters.", field: "targetValue" };
    }

    if (actionType === "audit" && !this.resolvePeerManifestUrl(targetValue).ok) {
      return { ok: false, reason: "Choose a catalog peer or a valid HTTPS audit URL.", field: "targetValue" };
    }

    const normalizedPhrase = phrase.toLowerCase();
    const filtered = this.macros.filter((m) => m.phrase.toLowerCase() !== normalizedPhrase);
    const created = { id: `macro-${Date.now()}`, phrase, actionType, targetValue };
    this.macros = [created, ...filtered].slice(0, 20);
    this.version += 1;
    this.persist();
    this.renderMacros();
    this.announce(`Saved voice macro "${phrase}".`);
    return {
      ok: true,
      macro: created,
      state: this.getState(),
    };
  }

  /**
   * Preview outbound request sanitization against browser-local sly_data before user consent.
   *
   * :param args: Object with peerOrigin and query.
   * :return: Sanitized preview and SHA-256 privacy receipt.
   */
  async previewSpokenConsent(args = {}) {
    const peerOrigin = String(args.peerOrigin || "https://deadline-desk-agent.pages.dev").trim();
    this.invalidateConsentPreview();
    const request = this.consentRequest;
    const result = await sanitizeOutboundRequest(args.query, this.privateSlyData).catch(() => ({
      ok: false, reason: "The browser could not create a private consent receipt. Use HTTPS or localhost.", field: "query",
    }));
    if (request !== this.consentRequest) return { ok: false, status: "superseded", reason: "This preview was superseded." };
    if (!result.ok) {
      return result;
    }
    this.pendingConsent = {
      peerOrigin,
      ...result,
      decision: "pending",
      createdAt: new Date().toISOString(),
    };
    this.renderConsentPreview();
    const spokenCard = `Simulated peer consent preview for ${peerOrigin}. ${result.strippedFields.length} private fields were stripped before preview. Say confirm allow or deny transfer to record a demo receipt.`;
    this.announce(spokenCard);
    return {
      ok: true,
      preview: this.pendingConsent,
    };
  }

  invalidateConsentPreview() {
    this.consentRequest += 1;
    this.pendingConsent = null;
    this.renderConsentPreview();
  }

  /**
   * Record user consent decision ("allow" or "decline") for the pending preview.
   *
   * :param decision: "allow" or "decline".
   * :return: Recorded receipt object or refusal.
   */
  resolveConsentPreview(decision) {
    const storage = this.checkWorkspaceStorage();
    if (!storage.ok) {
      this.setVoiceStatus(storage.reason);
      return storage;
    }
    if (!this.pendingConsent) {
      return { ok: false, reason: "No pending consent preview to decide.", field: "consent" };
    }
    if (decision !== "allow" && decision !== "decline") {
      return { ok: false, reason: "Choose allow or decline.", field: "consent" };
    }
    const status = decision === "allow" ? "approved_sanitized" : "declined";
    const entry = {
      peerOrigin: this.pendingConsent.peerOrigin,
      status,
      sanitizedQuery: this.pendingConsent.sanitizedQuery,
      strippedFields: this.pendingConsent.strippedFields,
      receiptHash: this.pendingConsent.receiptHash,
      decidedAt: new Date().toISOString(),
    };
    this.receipts = [entry, ...this.receipts].slice(0, 10);
    this.pendingConsent = null;
    this.version += 1;
    this.persist();
    this.renderConsentPreview();
    this.announce(status === "approved_sanitized"
      ? "Demo approval recorded locally. No request was sent."
      : "Demo decline recorded locally.");
    return { ok: true, receipt: entry };
  }

  /**
   * Read-only pre-flight check for resetWorkspaceData (used by confirmation dialog and execution).
   *
   * :param args: Object containing expectedVersion.
   * :return: Validation result and readable summary for the dialog.
   */
  checkReset(args = {}) {
    const storage = this.checkWorkspaceStorage();
    if (!storage.ok) return { ...storage, field: "expectedVersion" };
    const expected = args.expectedVersion;
    if (!Number.isInteger(expected) || expected !== this.version) {
      return {
        ok: false,
        reason: `Workspace state changed (expected version ${expected}, current version ${this.version}). Read workspace state again.`,
        field: "expectedVersion",
      };
    }
    return {
      ok: true,
      activeProfile: this.profileId,
      macroCount: this.macros.length,
      receiptCount: this.receipts.length,
      version: this.version,
    };
  }

  /**
   * Irreversible workspace reset: clears macros, receipts, and audit results and reverts to standard.
   *
   * :param args: Object with expectedVersion matching current state version.
   * :return: Reset confirmation or refusal when version is stale.
   */
  resetWorkspaceData(args = {}) {
    const check = this.checkReset(args);
    if (!check.ok) {
      return check;
    }
    const cleared = {
      profileId: "standard", speechRate: ACCESS_PROFILES.standard.defaultSpeechRate,
      scanMode: false, macros: [], receipts: [], version: this.version + 1,
    };
    const saved = writeWorkspace(cleared);
    if (saved === undefined && typeof this.storedWorkspace === "string") {
      return { ok: false, reason: "The saved workspace could not be cleared. Check browser storage and try again." };
    }
    this.storedWorkspace = saved ?? this.storedWorkspace;
    Object.assign(this, cleared);
    this.latestAudit = null;
    this.latestSpeech = null;
    this.pendingConsent = null;
    this.auditController?.abort();
    this.auditController = null;
    this.consentRequest += 1;
    this.applyDomTheme();
    this.voice.setScanMode(false);
    this.renderAll();
    this.announce("Workspace reset to standard defaults. Saved voice macros and receipts cleared.");
    return {
      ok: true,
      reset: true,
      state: this.getState(),
    };
  }

  async handleTranscript(text, isFinal) {
    const transcriptEl = typeof document !== "undefined" ? document.querySelector("#voice-transcript") : null;
    if (transcriptEl) {
      transcriptEl.textContent = text;
    }
    if (!isFinal) {
      return;
    }
    const cmd = parseVoiceCommand(text, this.macros);
    if (cmd.type === "macro") {
      if (cmd.macro.actionType === "profile") {
        this.applyPageProfile({ profileId: cmd.macro.targetValue });
      } else if (cmd.macro.actionType === "audit") {
        await this.auditPeerSite({ url: cmd.macro.targetValue });
      } else if (cmd.macro.actionType === "speak_summary") {
        this.speakCurrentSummary();
      }
      return;
    }
    if (cmd.type === "profile") {
      this.applyPageProfile({ profileId: cmd.value });
      return;
    }
    if (cmd.type === "speak_summary") {
      this.speakCurrentSummary();
      return;
    }
    if (cmd.type === "stop_speaking") {
      this.voice.stopSpeaking();
      this.setVoiceStatus("Speech output stopped.");
      return;
    }
    if (cmd.type === "speech_rate") {
      this.applyPageProfile({ profileId: this.profileId, speechRate: Math.min(1.4, Math.max(0.7, this.speechRate + cmd.delta)) });
      return;
    }
    if (cmd.type === "scan") {
      this.applyPageProfile({ profileId: this.profileId, speechRate: this.speechRate, scanMode: cmd.enabled });
      return;
    }
    if (cmd.type === "consent") {
      this.resolveConsentPreview(cmd.decision);
      return;
    }
    if (cmd.type === "audit") {
      await this.auditPeerSite({ catalogId: cmd.target });
      return;
    }
    if (cmd.type === "audit_url") {
      await this.auditPeerSite({ url: cmd.target });
      return;
    }
    if (cmd.type === "chat") {
      const chatInput = typeof document !== "undefined" ? document.querySelector("#ns-input") : null;
      if (!chatInput) {
        this.setVoiceStatus("The assistant input is unavailable. Try a local voice command.");
        return false;
      }
      chatInput.value = cmd.text;
      chatInput.dispatchEvent(new Event("input", { bubbles: true }));
      this.setVoiceStatus("Your transcript is in the assistant input.");
    }
  }

  speakCurrentSummary() {
    const text = this.latestAudit?.spokenBrief
      || this.latestSpeech?.spokenSummary
      || `VoiceLoom ${ACCESS_PROFILES[this.profileId].name} profile is active at ${this.speechRate}x speed. ${this.macros.length} voice macros saved.`;
    this.voice.speak(text, this.speechRate);
  }

  announce(message) {
    this.setVoiceStatus(message);
    this.voice.speak(message, this.speechRate);
  }

  setVoiceStatus(message) {
    if (typeof document !== "undefined") {
      const el = document.querySelector("#voice-status");
      if (el) {
        el.textContent = message;
      }
    }
  }

  renderListeningButton(listening) {
    if (typeof document === "undefined") {
      return;
    }
    const btn = document.querySelector("#btn-voice-listen");
    if (btn) {
      btn.setAttribute("aria-pressed", String(listening));
      btn.textContent = listening ? "Listening (Stop Mic)" : "Start Voice Dictation";
    }
  }

  applyDomTheme() {
    if (typeof document === "undefined") {
      return;
    }
    const root = document.documentElement;
    if (!root || !root.setAttribute) {
      return;
    }
    root.setAttribute("data-access-profile", this.profileId);
    root.setAttribute("data-scan-mode", String(this.scanMode));
  }

  bindUi() {
    if (typeof document === "undefined" || typeof document.querySelector !== "function") {
      return;
    }
    const listenBtn = document.querySelector("#btn-voice-listen");
    if (!listenBtn || !listenBtn.addEventListener) {
      return;
    }
    listenBtn.addEventListener("click", () => this.voice.toggleListening());
    document.querySelector("#btn-speak-summary")?.addEventListener("click", () => this.speakCurrentSummary());
    document.querySelector("#btn-stop-speech")?.addEventListener("click", () => this.voice.stopSpeaking());
    document.querySelector("#btn-toggle-scan")?.addEventListener("click", () => {
      this.applyPageProfile({ profileId: this.profileId, speechRate: this.speechRate, scanMode: !this.scanMode });
    });
    document.querySelector("#btn-scan-activate")?.addEventListener("click", () => {
      this.voice.activateCurrentScanTarget();
    });

    for (const btn of document.querySelectorAll("[data-profile-select]")) {
      btn.addEventListener("click", () => {
        this.applyPageProfile({ profileId: btn.getAttribute("data-profile-select") });
      });
    }

    document.querySelector("#speech-rate-range")?.addEventListener("change", (e) => {
      this.applyPageProfile({ profileId: this.profileId, speechRate: Number(e.target.value) });
    });

    document.querySelector("#voice-command-form")?.addEventListener("submit", async (e) => {
      e.preventDefault();
      const input = document.querySelector("#voice-command-input");
      const val = input?.value?.trim();
      if (val && await this.handleTranscript(val, true) !== false && input.value.trim() === val) input.value = "";
    });

    for (const btn of document.querySelectorAll("[data-audit-peer]")) {
      btn.addEventListener("click", () => {
        this.auditPeerSite({ catalogId: btn.getAttribute("data-audit-peer") });
      });
    }

    document.querySelector("#audit-form")?.addEventListener("submit", async (e) => {
      e.preventDefault();
      const urlInput = document.querySelector("#audit-url-input");
      const out = await this.auditPeerSite({ url: urlInput?.value || "" });
      if (!out.ok && out.status !== "superseded") {
        this.setVoiceStatus(out.reason);
      }
    });

    document.querySelector("#speech-format-form")?.addEventListener("submit", (e) => {
      e.preventDefault();
      const text = document.querySelector("#speech-raw-input")?.value || "";
      const out = this.formatForSpeech({ text });
      if (!out.ok) {
        this.setVoiceStatus(out.reason);
      } else {
        this.voice.speak(out.spokenText, this.speechRate);
      }
    });

    document.querySelector("#consent-query-input")?.addEventListener("input", () => this.invalidateConsentPreview());
    document.querySelector("#consent-peer-select")?.addEventListener("change", () => this.invalidateConsentPreview());
    document.querySelector("#consent-lab-form")?.addEventListener("submit", async (e) => {
      e.preventDefault();
      const query = document.querySelector("#consent-query-input")?.value || "";
      const origin = document.querySelector("#consent-peer-select")?.value || "https://deadline-desk-agent.pages.dev";
      const out = await this.previewSpokenConsent({ peerOrigin: origin, query });
      if (!out.ok && out.status !== "superseded") {
        this.setVoiceStatus(out.reason);
      }
    });

    document.querySelector("#btn-consent-allow")?.addEventListener("click", () => this.resolveConsentPreview("allow"));
    document.querySelector("#btn-consent-decline")?.addEventListener("click", () => this.resolveConsentPreview("decline"));

    document.querySelector("#macro-form")?.addEventListener("submit", (e) => {
      e.preventDefault();
      const phrase = document.querySelector("#macro-phrase-input")?.value || "";
      const actionType = document.querySelector("#macro-type-select")?.value || "profile";
      const targetValue = document.querySelector("#macro-target-input")?.value || "";
      const out = this.saveVoiceMacro({ phrase, actionType, targetValue });
      if (!out.ok) {
        this.setVoiceStatus(out.reason);
      } else {
        document.querySelector("#macro-phrase-input").value = "";
      }
    });

    document.querySelector("#btn-speak-last-reply")?.addEventListener("click", () => {
      const msgs = document.querySelectorAll("#ns-msgs .ns-msg.bot");
      const last = msgs[msgs.length - 1];
      if (!last?.textContent?.trim()) {
        this.setVoiceStatus("No assistant reply to read yet.");
        return;
      }
      const formatted = this.formatForSpeech({ text: last.textContent.trim() });
      if (formatted.ok) {
        this.voice.speak(formatted.spokenText, this.speechRate);
      }
    });

    if (typeof window !== "undefined") {
      window.addEventListener("keydown", (event) => {
        if (!this.scanMode || event.defaultPrevented || event.repeat || event.altKey || event.ctrlKey
            || event.metaKey || event.shiftKey || !["Space", "Enter"].includes(event.code)) return;
        const interactive = "button, a[href], summary, input, textarea, select, [contenteditable], [role=button]";
        if (event.target?.closest?.(interactive)) return;
        if (this.voice.activateCurrentScanTarget()) event.preventDefault();
      });
    }
  }

  renderAll() {
    if (typeof document === "undefined") {
      return;
    }
    const versionEl = document.querySelector("#state-version");
    if (versionEl) {
      versionEl.textContent = String(this.version);
    }
    const rateLabel = document.querySelector("#speech-rate-label");
    if (rateLabel) {
      rateLabel.textContent = `${this.speechRate.toFixed(2).replace(/\.00$/, ".0")}x`;
    }
    const rateRange = document.querySelector("#speech-rate-range");
    if (rateRange) {
      rateRange.value = String(this.speechRate);
    }
    const scanBtn = document.querySelector("#btn-toggle-scan");
    if (scanBtn) {
      scanBtn.setAttribute("aria-pressed", String(this.scanMode));
      scanBtn.textContent = this.scanMode ? "Single-Switch Scan: ON" : "Single-Switch Scan: OFF";
    }
    const scanActionBtn = document.querySelector("#btn-scan-activate");
    if (scanActionBtn) {
      scanActionBtn.disabled = !this.scanMode;
    }
    for (const btn of document.querySelectorAll("[data-profile-select]")) {
      const id = btn.getAttribute("data-profile-select");
      btn.setAttribute("aria-pressed", String(id === this.profileId));
    }
    this.renderAuditResult();
    this.renderSpeechPreview();
    this.renderConsentPreview();
    this.renderMacros();
  }

  renderAuditResult() {
    if (typeof document === "undefined") {
      return;
    }
    const box = document.querySelector("#audit-result");
    if (!box) {
      return;
    }
    if (!this.latestAudit) {
      box.textContent = "Choose a verified Open Agentic Web site above or paste any HTTPS URL to run a live voice-readiness audit.";
      return;
    }
    const a = this.latestAudit;
    box.replaceChildren();
    const header = document.createElement("div");
    header.className = "audit-summary";
    const title = document.createElement("h3");
    title.textContent = `${a.siteName || a.url} — Score ${a.score}/100 (${a.grade})`;
    const brief = document.createElement("p");
    brief.textContent = a.spokenBrief || a.reason || "";
    header.append(title, brief);
    box.append(header);

    const list = document.createElement("ul");
    list.className = "audit-checks";
    for (const chk of a.checks || []) {
      const li = document.createElement("li");
      li.className = `audit-check status-${chk.status}`;
      li.textContent = `[${chk.status.toUpperCase()} ${chk.points}/${chk.maxPoints}] ${chk.label}: ${chk.evidence}`;
      list.append(li);
    }
    box.append(list);

    if (a.concreteFixes?.length) {
      const fixes = document.createElement("p");
      fixes.className = "audit-fixes";
      fixes.textContent = `Fixes: ${a.concreteFixes.join(" ")}`;
      box.append(fixes);
    }
  }

  renderSpeechPreview() {
    if (typeof document === "undefined") {
      return;
    }
    const box = document.querySelector("#speech-preview");
    if (!box) {
      return;
    }
    if (!this.latestSpeech) {
      box.textContent = "Paste markdown, JSON, or technical notes to simplify into calm spoken sentences.";
      return;
    }
    box.textContent = `${this.latestSpeech.spokenText} (${this.latestSpeech.wordCount} words, ~${this.latestSpeech.estimatedSeconds}s, load ${this.latestSpeech.cognitiveLoadScore}/100)`;
  }

  renderConsentPreview() {
    if (typeof document === "undefined") {
      return;
    }
    const box = document.querySelector("#consent-lab-result");
    if (!box) {
      return;
    }
    const allowBtn = document.querySelector("#btn-consent-allow");
    const declineBtn = document.querySelector("#btn-consent-decline");
    if (allowBtn) {
      allowBtn.disabled = !this.pendingConsent;
    }
    if (declineBtn) {
      declineBtn.disabled = !this.pendingConsent;
    }
    if (this.pendingConsent) {
      const p = this.pendingConsent;
      box.textContent = `Simulated transfer to ${p.peerOrigin}. Sanitized query: "${p.sanitizedQuery}". Stripped fields: ${p.strippedFields.length ? p.strippedFields.join(", ") : "none"}. Denied sly_data keys: ${p.deniedSlyKeys.join(", ")}. Receipt SHA-256: ${p.receiptHash.slice(0, 16)}...`;
      return;
    }
    if (this.receipts.length) {
      const latest = this.receipts[0];
      box.textContent = `Latest decision (${latest.status}) for ${latest.peerOrigin}: "${latest.sanitizedQuery}" | Receipt ${latest.receiptHash.slice(0, 16)}...`;
      return;
    }
    box.textContent = "Browser-local sly_data vault holds demo contact & accessibility notes. Preview an outbound peer query to see deny-by-default stripping.";
  }

  renderMacros() {
    if (typeof document === "undefined") {
      return;
    }
    const list = document.querySelector("#macro-list");
    if (!list) {
      return;
    }
    list.replaceChildren();
    if (!this.macros.length) {
      const empty = document.createElement("li");
      empty.textContent = "No custom voice macros saved yet.";
      list.append(empty);
      return;
    }
    for (const macro of this.macros) {
      const li = document.createElement("li");
      li.textContent = `"${macro.phrase}" -> ${macro.actionType}: ${macro.targetValue}`;
      list.append(li);
    }
  }
}

export class App {
  static page = new VoiceLoomPage();
}
if (typeof window !== "undefined") {
  window.App = App;
}
