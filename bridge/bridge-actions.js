// Actions VoiceLoom shares with partner Open Agentic Web sites through its bridge.
// Runs in a hidden frame on this site's origin with no page DOM or private visitor state.
import { listProfiles } from "../core/access-profiles.js";
import { formatForSpeech } from "../core/speech-formatter.js";
import { auditVoiceReadiness } from "../core/voice-audit.js";
import { fetchPeerAudit, resolveAuditUrls } from "../core/peer-audit.js";

const string = { type: "string", maxLength: 4000 };
const strings = { type: "array", items: string, maxItems: 100 };
const object = properties => ({ type: "object", properties, additionalProperties: false });
const manifestSchema = object({
  brand: string,
  networks: { type: "array", items: object({ name: string, description: string, sample_queries: strings }), maxItems: 20 },
  actions: object({ bridge: string, agentTools: strings }),
  peer_policy: object({ mode: string }),
  allowed_peers: strings,
  deployment: object({ mode: string, direct_byok: { type: "boolean" } }),
});

/**
 * Shared read-only accessibility actions exposed to peer agentic websites.
 */
class BridgeActions {
  /**
   * All three shared reads expose only public accessibility helpers and read-only audits.
   */
  static EVERY_SITE = ["*"];

  /**
   * Register the three public read-only bridge actions.
   *
   * :param actions: The runtime registry facade with a register(definition) method.
   */
  static registerActions(actions) {
    actions.register(BridgeActions.listAccessProfilesAction());
    actions.register(BridgeActions.auditVoiceReadinessAction());
    actions.register(BridgeActions.formatForSpeechAction());
  }

  /**
   * Describe the read action returning VoiceLoom's four accessibility layout profiles.
   *
   * :return: The bridge action definition.
   */
  static listAccessProfilesAction() {
    return {
      name: "list_access_profiles",
      description: "Return VoiceLoom's four accessibility UI profiles (standard, motor-friendly, high-contrast, calm-focus) with target sizes, contrast, and speech rates. Changes nothing.",
      effect: "read",
      availability: "bridge",
      callerOrigins: BridgeActions.EVERY_SITE,
      inputSchema: {
        type: "object",
        properties: {},
        additionalProperties: false,
      },
      execute: () => ({
        ok: true,
        profiles: listProfiles(),
      }),
    };
  }

  /**
   * Describe the read-only voice-readiness audit action for an Open Agentic Web site.
   *
   * :return: The bridge action definition.
   */
  static auditVoiceReadinessAction() {
    return {
      name: "audit_voice_readiness",
      description: "Audit an Open Agentic Web site manifest or URL for voice-first readiness, plain-language clarity, bridge sharing, and safety boundaries. Fails closed on CORS errors without guessing.",
      effect: "read",
      availability: "bridge",
      callerOrigins: BridgeActions.EVERY_SITE,
      inputSchema: {
        type: "object",
        additionalProperties: false,
        properties: {
          url: {
            type: "string",
            maxLength: 500,
            description: "Base HTTPS URL of the Open Agentic Web site to audit.",
          },
          manifest: {
            ...manifestSchema,
            description: "Optional preloaded manifest fields used by the six audit checks.",
          },
          bridgeManifest: {
            ...object({ actions: object({ module: string }) }),
            description: "Optional preloaded bridge action module declaration.",
          },
        },
      },
      execute: BridgeActions.auditPeer,
    };
  }

  /**
   * Describe the read-only speech formatter action.
   *
   * :return: The bridge action definition.
   */
  static formatForSpeechAction() {
    return {
      name: "format_for_speech",
      description: "Convert dense markdown, URLs, or technical JSON text into short spoken sentences with pause markers, estimated duration, and cognitive load score.",
      effect: "read",
      availability: "bridge",
      callerOrigins: BridgeActions.EVERY_SITE,
      inputSchema: {
        type: "object",
        additionalProperties: false,
        required: ["text"],
        properties: {
          text: {
            type: "string",
            minLength: 1,
            maxLength: 4000,
            description: "Technical or markdown text to convert for spoken playback.",
          },
          maxWordsPerSentence: {
            type: "integer",
            minimum: 8,
            maximum: 35,
            description: "Maximum words per spoken sentence (default 20).",
          },
        },
      },
      execute: (args) => formatForSpeech(args.text, { maxWordsPerSentence: args.maxWordsPerSentence }),
    };
  }

  /**
   * Fetch public manifest artifacts over HTTPS when a URL is provided without preloaded JSON.
   *
   * :param args: Validated audit arguments.
   * :return: Structured voice-readiness audit result.
   */
  static async auditPeer(args) {
    if (args.manifest) {
      return auditVoiceReadiness({
        url: args.url || "provided-manifest",
        manifest: args.manifest,
        bridgeManifest: args.bridgeManifest || null,
      });
    }
    if (!args.url) {
      return {
        ok: false,
        reason: "Provide either a site url or a manifest object.",
        field: "url",
      };
    }
    const urls = resolveAuditUrls(args.url, import.meta.url);
    return urls.ok ? fetchPeerAudit(urls) : urls;
  }
}

export const registerActions = BridgeActions.registerActions;
