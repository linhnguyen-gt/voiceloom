export const ACCESS_PROFILES = Object.freeze({
  standard: Object.freeze({
    id: "standard",
    name: "Standard Balanced",
    description: "Default comfortable spacing, 44px touch targets, and normal 1.0x speech pace.",
    hitTargetPx: 44,
    fontScale: 1.0,
    highContrast: false,
    calmMode: false,
    defaultSpeechRate: 1.0,
    autoScanDefault: false,
    confirmPauseMs: 0,
  }),
  "motor-friendly": Object.freeze({
    id: "motor-friendly",
    name: "Motor Friendly",
    description: "Extra-large 72px hit targets, wide gaps, confirmation pause, and single-switch scanning ready.",
    hitTargetPx: 72,
    fontScale: 1.15,
    highContrast: false,
    calmMode: false,
    defaultSpeechRate: 0.95,
    autoScanDefault: true,
    confirmPauseMs: 600,
  }),
  "high-contrast": Object.freeze({
    id: "high-contrast",
    name: "High Contrast AAA",
    description: "High-contrast 7:1+ ink and surface colors with 1.25x typography and thick focus borders.",
    hitTargetPx: 56,
    fontScale: 1.25,
    highContrast: true,
    calmMode: false,
    defaultSpeechRate: 1.0,
    autoScanDefault: false,
    confirmPauseMs: 250,
  }),
  "calm-focus": Object.freeze({
    id: "calm-focus",
    name: "Calm Voice Focus",
    description: "Single-column distraction-free layout with slower 0.85x spoken playback.",
    hitTargetPx: 60,
    fontScale: 1.12,
    highContrast: false,
    calmMode: true,
    defaultSpeechRate: 0.85,
    autoScanDefault: false,
    confirmPauseMs: 400,
  }),
});

export const PROFILE_IDS = Object.freeze(Object.keys(ACCESS_PROFILES));

export function getProfile(profileId) {
  if (typeof profileId !== "string" || !Object.hasOwn(ACCESS_PROFILES, profileId)) {
    return null;
  }
  return structuredClone(ACCESS_PROFILES[profileId]);
}

export function listProfiles() {
  return PROFILE_IDS.map(getProfile);
}
