// Registers VoiceLoom's page operations as Open Agentic Web website_* tools.
import { App } from "./page-app.js";
import { PROFILE_IDS } from "./core/access-profiles.js";

function reviewWrite(name, args, execute, signal) {
  return App.reviewAssistantWrite?.(name, args, execute, signal)
    ?? { ok: false, reason: "This write requires an available confirmation dialog." };
}

/**
 * Wraps App.page methods so the voice bar, manual UI, and agent assistant share one logic path.
 */
class SiteActions {
  /**
   * Register all seven local site actions with the runtime.
   *
   * :param actions: Runtime registry facade with register(definition).
   */
  static registerActions(actions) {
    actions.register(SiteActions.getWorkspaceStateAction());
    actions.register(SiteActions.listAccessProfilesAction());
    actions.register(SiteActions.auditVoiceReadinessAction());
    actions.register(SiteActions.formatForSpeechAction());
    actions.register(SiteActions.applyAccessProfileAction());
    actions.register(SiteActions.saveVoiceMacroAction());
    actions.register(SiteActions.resetWorkspaceDataAction());
  }

  static getWorkspaceStateAction() {
    return {
      name: "get_workspace_state",
      description: "Read VoiceLoom's active accessibility profile, speech pace, switch-scan state, saved macro and receipt counts, latest audit score, and supported features. Call before answering about current page state.",
      effect: "read",
      inputSchema: {
        type: "object",
        properties: {},
        additionalProperties: false,
      },
      execute: () => App.page.getState(),
    };
  }

  static listAccessProfilesAction() {
    return {
      name: "list_access_profiles",
      description: "List VoiceLoom's four accessibility UI profiles (standard, motor-friendly, high-contrast, calm-focus) with target sizes and speech settings. Changes nothing.",
      effect: "read",
      inputSchema: {
        type: "object",
        properties: {},
        additionalProperties: false,
      },
      execute: () => App.page.listAccessProfiles(),
    };
  }

  static auditVoiceReadinessAction() {
    return {
      name: "audit_voice_readiness",
      description: "Audit an Open Agentic Web site by URL or catalog ID for voice readiness, plain-language descriptions, bridge sharing, and safety boundaries, updating the audit panel.",
      effect: "read",
      inputSchema: {
        type: "object",
        additionalProperties: false,
        properties: {
          url: {
            type: "string",
            maxLength: 500,
            description: "HTTPS URL of the Open Agentic Web site (or a catalog id like deadline-desk or rayo).",
          },
          catalogId: {
            type: "string",
            maxLength: 80,
            description: "Optional catalog peer id (deadline-desk, rayo, agent-atlas, bounty-desk).",
          },
        },
      },
      execute: (args) => App.page.auditPeerSite(args),
    };
  }

  static formatForSpeechAction() {
    return {
      name: "format_for_speech",
      description: "Format dense markdown, JSON, or technical text into short spoken sentences with duration and cognitive load score.",
      effect: "read",
      inputSchema: {
        type: "object",
        additionalProperties: false,
        required: ["text"],
        properties: {
          text: {
            type: "string",
            minLength: 1,
            maxLength: 4000,
            description: "Text to simplify for speech synthesis.",
          },
          maxWordsPerSentence: {
            type: "integer",
            minimum: 8,
            maximum: 35,
            description: "Maximum words per spoken sentence (default 20).",
          },
        },
      },
      execute: (args) => App.page.formatForSpeech(args),
    };
  }

  static applyAccessProfileAction() {
    return {
      name: "apply_access_profile",
      description: "Call when the visitor asks to adapt the page layout or speech pace. Applies one of standard, motor-friendly, high-contrast, or calm-focus, optionally sets speechRate or scanMode, and returns updated state.",
      effect: "write",
      inputSchema: {
        type: "object",
        additionalProperties: false,
        required: ["profileId"],
        properties: {
          profileId: {
            type: "string",
            enum: PROFILE_IDS,
            description: "Accessibility profile id from website_list_access_profiles.",
          },
          speechRate: {
            type: "number",
            minimum: 0.7,
            maximum: 1.4,
            description: "Optional speech synthesis rate from 0.7 to 1.4.",
          },
          scanMode: {
            type: "boolean",
            description: "Optional single-switch auto-scan mode toggle.",
          },
        },
      },
      execute: (args, context) => reviewWrite("apply_access_profile", args, input => App.page.applyAccessProfile(input), context?.signal),
    };
  }

  static saveVoiceMacroAction() {
    return {
      name: "save_voice_macro",
      description: "Save a custom spoken shortcut phrase that triggers an accessibility profile, peer audit, or spoken readback when dictated.",
      effect: "write",
      inputSchema: {
        type: "object",
        additionalProperties: false,
        required: ["phrase", "actionType", "targetValue"],
        properties: {
          phrase: {
            type: "string",
            minLength: 2,
            maxLength: 80,
            description: "Short spoken phrase such as 'comfort view' or 'check contests'.",
          },
          actionType: {
            type: "string",
            enum: ["profile", "audit", "speak_summary"],
            description: "Macro action kind: profile, audit, or speak_summary.",
          },
          targetValue: {
            type: "string",
            minLength: 1,
            maxLength: 200,
            description: "Profile id, peer id/url, or summary target.",
          },
        },
      },
      execute: (args, context) => reviewWrite("save_voice_macro", args, input => App.page.saveVoiceMacro(input), context?.signal),
    };
  }

  static resetWorkspaceDataAction() {
    return {
      name: "reset_workspace_data",
      description: "Clear all saved voice macros, privacy receipts, and audit history and reset to the standard profile. In the turn you call it, first call website_get_workspace_state so you know the current counts. Browser asks visitor to confirm.",
      effect: "irreversible",
      inputSchema: {
        type: "object",
        additionalProperties: false,
        required: ["expectedVersion"],
        properties: {
          expectedVersion: {
            type: "integer",
            minimum: 0,
            description: "Latest state version from website_get_workspace_state in this turn.",
          },
        },
      },
      execute: (args) => App.page.resetWorkspaceData(args),
    };
  }
}

export const registerActions = SiteActions.registerActions;
