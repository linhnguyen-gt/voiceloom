// Voice dictation parser, speech synthesis wrapper, and single-switch auto-scan controller.

/**
 * Parse a raw speech-to-text transcript into a structured VoiceLoom command or chat fallback.
 *
 * :param transcript: Raw text from Web Speech API or manual command box.
 * :param customMacros: User-defined macros with phrase, actionType, and targetValue.
 * :return: Parsed command descriptor.
 */
export function parseVoiceCommand(transcript, customMacros = []) {
  const raw = String(transcript || "").trim();
  if (!raw) {
    return { type: "noop", text: "" };
  }
  const normalized = raw.toLowerCase().replace(/[.,!?;:]+$/g, "").trim();

  if (/^(confirm allow|approve transfer|allow peer|confirm transfer)$/.test(normalized)) {
    return { type: "consent", decision: "allow", raw };
  }
  if (/^(deny transfer|decline transfer|block peer|reject transfer)$/.test(normalized)) {
    return { type: "consent", decision: "decline", raw };
  }

  for (const macro of customMacros) {
    const phrase = String(macro?.phrase || "").toLowerCase().trim().replace(/[.,!?;:]+$/g, "");
    if (phrase && normalized === phrase) {
      return {
        type: "macro",
        macro,
        raw,
      };
    }
  }

  const layout = normalized.replace(/^(?:switch to|use|enable|set)(?: the)? /, "").replace(/ (?:profile|mode|layout)$/, "");
  if (/^(motor(?:[- ]friendly)?|large buttons?|tremor|big targets?)$/.test(layout)) {
    return { type: "profile", value: "motor-friendly", raw };
  }
  if (/^(?:high[- ]contrast(?: aaa)?|dark text)$/.test(layout)) {
    return { type: "profile", value: "high-contrast", raw };
  }
  if (/^(calm(?:[- ]focus)?|focus|gentle|slow)$/.test(layout)) {
    return { type: "profile", value: "calm-focus", raw };
  }
  if (/^(standard|default|normal)$/.test(layout)) {
    return { type: "profile", value: "standard", raw };
  }

  if (/^(stop speaking|be quiet|silence|mute voice|stop audio)$/.test(normalized)) {
    return { type: "stop_speaking", raw };
  }
  if (/^(read (?:the )?summary(?: aloud)?|speak summary|read aloud|(?:read|speak) audit)$/.test(normalized)) {
    return { type: "speak_summary", raw };
  }
  if (/^(speak slower|slower voice|slow down)$/.test(normalized)) {
    return { type: "speech_rate", delta: -0.1, raw };
  }
  if (/^(speak faster|faster voice|speed up)$/.test(normalized)) {
    return { type: "speech_rate", delta: 0.1, raw };
  }

  if (/^(?:start |enable )?(?:switch |auto )?scan$/.test(normalized)) {
    return { type: "scan", enabled: true, raw };
  }
  if (/^(stop|disable|exit) (?:switch |auto )?scan$/.test(normalized)) {
    return { type: "scan", enabled: false, raw };
  }

  if (/^(audit|check|scan) (deadline[- ]desk)$/.test(normalized)) {
    return { type: "audit", target: "deadline-desk", raw };
  }
  if (/^(audit|check|scan) rayo$/.test(normalized)) {
    return { type: "audit", target: "rayo", raw };
  }
  if (/^(audit|check|scan) (agent[- ]atlas|atlas)$/.test(normalized)) {
    return { type: "audit", target: "agent-atlas", raw };
  }
  if (/^(audit|check|scan) (bounty[- ]desk|bounty)$/.test(normalized)) {
    return { type: "audit", target: "bounty-desk", raw };
  }

  const urlMatch = raw.match(/^(?:audit|check) (https?:\/\/\S+)$/i);
  if (urlMatch) {
    return { type: "audit_url", target: urlMatch[1].replace(/[.,!;]+$/, ""), raw };
  }

  return { type: "chat", text: raw, raw };
}

/**
 * Browser controller for Web Speech dictation, TTS playback, and single-switch scanning.
 */
export class VoiceController {
  /**
   * Initialize voice and switch controllers.
   *
   * :param handlers: Callbacks for command execution, status updates, and announcements.
   */
  constructor(handlers) {
    this.handlers = handlers;
    this.recognition = null;
    this.listening = false;
    this.scanning = false;
    this.scanTimer = null;
    this.scanIndex = -1;
    this.scanIntervalMs = 1800;
  }

  /**
   * Check whether browser speech recognition is available.
   *
   * :return: True if SpeechRecognition or webkitSpeechRecognition exists.
   */
  supportsRecognition() {
    if (typeof window === "undefined") {
      return false;
    }
    return Boolean(window.SpeechRecognition || window.webkitSpeechRecognition);
  }

  /**
   * Check whether browser speech synthesis is available.
   *
   * :return: True if speechSynthesis exists.
   */
  supportsSynthesis() {
    return typeof window !== "undefined" && "speechSynthesis" in window;
  }

  /**
   * Toggle continuous dictation on or off.
   *
   * :return: Updated listening state.
   */
  toggleListening() {
    if (this.listening) {
      this.stopListening();
      return false;
    }
    this.startListening();
    return this.listening;
  }

  /**
   * Start Web Speech API recognition and dispatch transcripts to handlers.onTranscript.
   */
  startListening() {
    if (!this.supportsRecognition()) {
      this.handlers.onStatus?.("Speech recognition is unavailable in this browser. Use the command input or single-switch scan instead.");
      return;
    }
    const RecognitionCtor = window.SpeechRecognition || window.webkitSpeechRecognition;
    if (!this.recognition) {
      this.recognition = new RecognitionCtor();
      this.recognition.lang = "en-US";
      this.recognition.continuous = true;
      this.recognition.interimResults = true;
      this.recognition.onresult = (event) => {
        if (!this.listening) return;
        let interim = "";
        for (let i = event.resultIndex; i < event.results.length; i += 1) {
          const item = event.results[i];
          const text = item[0]?.transcript || "";
          if (item.isFinal) {
            this.handlers.onTranscript?.(text.trim(), true);
          } else {
            interim += text;
          }
        }
        if (interim.trim()) {
          this.handlers.onTranscript?.(interim.trim(), false);
        }
      };
      this.recognition.onerror = (event) => {
        if (!this.listening) return;
        this.handlers.onStatus?.(`Voice input warning: ${event.error || "microphone unavailable"}.`);
        this.listening = false;
        this.handlers.onListeningChange?.(false);
      };
      this.recognition.onend = () => {
        if (this.listening) {
          try {
            this.recognition.start();
          } catch {
            this.listening = false;
            this.handlers.onListeningChange?.(false);
          }
        }
      };
    }
    try {
      this.recognition.start();
      this.listening = true;
      this.handlers.onListeningChange?.(true);
      this.handlers.onStatus?.("Listening for voice commands or questions...");
    } catch (error) {
      this.handlers.onStatus?.(`Could not start microphone: ${error?.message || "permission needed"}.`);
    }
  }

  /**
   * Stop voice recognition.
   */
  stopListening() {
    this.listening = false;
    if (this.recognition) {
      try {
        this.recognition.abort();
      } catch {
        // Ignore already-stopped recognition instances.
      }
    }
    this.handlers.onListeningChange?.(false);
    this.handlers.onStatus?.("Microphone paused.");
  }

  /**
   * Speak text aloud using browser speechSynthesis at the requested rate.
   *
   * :param text: Plain text to speak.
   * :param rate: Playback rate between 0.7 and 1.4.
   */
  speak(text, rate = 1.0) {
    const clean = String(text || "").trim();
    if (!clean || !this.supportsSynthesis()) {
      return false;
    }
    window.speechSynthesis.cancel();
    const utterance = new SpeechSynthesisUtterance(clean);
    utterance.rate = Math.min(1.4, Math.max(0.7, Number(rate) || 1.0));
    utterance.lang = "en-US";
    window.speechSynthesis.speak(utterance);
    return true;
  }

  /**
   * Immediately cancel active speech playback.
   */
  stopSpeaking() {
    if (this.supportsSynthesis()) {
      window.speechSynthesis.cancel();
    }
  }

  /**
   * Enable or disable single-switch auto-scanning across [data-scan-target] controls.
   *
   * :param enabled: Desired scan mode state.
   */
  setScanMode(enabled) {
    this.scanning = Boolean(enabled);
    if (this.scanTimer) {
      clearInterval(this.scanTimer);
      this.scanTimer = null;
    }
    this.clearScanHighlight();
    if (!this.scanning || typeof document === "undefined") {
      return false;
    }
    this.scanIndex = -1;
    this.advanceScan();
    this.scanTimer = setInterval(() => this.advanceScan(), this.scanIntervalMs);
    return true;
  }

  /**
   * Move visual scan highlight to the next focusable scan target.
   */
  advanceScan() {
    if (typeof document === "undefined") {
      return;
    }
    const scope = this.scanScope();
    const targets = Array.from(scope.querySelectorAll("[data-scan-target]")).filter(
      (el) => !el.disabled && el.offsetParent !== null,
    );
    this.clearScanHighlight();
    if (!targets.length) {
      return;
    }
    this.scanIndex = (this.scanIndex + 1) % targets.length;
    const current = targets[this.scanIndex];
    current.classList.add("is-scan-active");
    current.scrollIntoView?.({ block: "nearest", behavior: "instant" });
    this.handlers.onScanTarget?.(current.getAttribute("data-scan-label") || current.textContent?.trim() || "Control");
  }

  /**
   * Activate the currently highlighted scan target via a single switch press.
   *
   * :return: True if a target was activated.
   */
  activateCurrentScanTarget() {
    if (typeof document === "undefined") {
      return false;
    }
    const scope = this.scanScope();
    const current = scope.querySelector("[data-scan-target].is-scan-active");
    if (!current || current.disabled || current.offsetParent === null) {
      return false;
    }
    current.click();
    return true;
  }

  scanScope() {
    return document.querySelector("dialog[open]") || document.querySelector("[data-scan-scope]") || document;
  }

  clearScanHighlight() {
    if (typeof document === "undefined") {
      return;
    }
    for (const node of document.querySelectorAll(".is-scan-active")) {
      node.classList.remove("is-scan-active");
    }
  }
}
