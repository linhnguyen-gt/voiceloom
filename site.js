// Boots the Open Agentic Web browser runtime in VoiceLoom's assistant mount.
import { App } from "./page-app.js";
import { openConfirmationDialog } from "./site-confirmation-dialog.js";
import { reviewPeerConsent } from "./site-consent.js";

export class AssistantMount {
  static GREETING = "I can switch VoiceLoom accessibility profiles, audit Open Agentic Web sites for voice readiness, format technical replies for speech, or ask Deadline Desk and Bounty Desk about open calls.";

  static DIALOGS = {
    apply_access_profile: {
      title: "Change accessibility settings?",
      sentence: "Review the settings the assistant wants to apply to this page.",
      confirm: "Apply settings",
      decline: "Keep current settings",
    },
    save_voice_macro: {
      title: "Save a voice macro?",
      sentence: "Review the voice shortcut the assistant wants to save.",
      confirm: "Save macro",
      decline: "Cancel",
    },
    reset_workspace_data: {
      title: "Reset VoiceLoom workspace?",
      sentence: "This clears your saved voice macros, privacy receipts, and audit history and returns to the standard layout.",
      confirm: "Reset workspace",
      decline: "Keep my data",
    },
  };

  static async start() {
    const status = document.querySelector("#assistant-status");
    const siteBase = new URL("./", import.meta.url).href;
    try {
      const { boot } = await import("./runtime/index.js");
      const booted = await boot("#agent-app", {
        originUrl: siteBase,
        sandboxWorkerUrl: new URL("runtime/sandbox-worker.js", siteBase).href,
      });
      AssistantMount.engine = booted.engine;
      AssistantMount.defaultReview = booted.engine.onActionConfirm;
      booted.engine.onActionConfirm = AssistantMount.reviewRuntimeActions;
      AssistantMount.defaultConsent = booted.engine.onConsent;
      booted.engine.onConsent = AssistantMount.consent;

      const needsKey = !booted.engine.mockLLM
        && (!booted.engine.byokKey || booted.engine.byokKey === "demo");
      status.textContent = needsKey
        ? "Assistant needs your AI provider key in AI model settings below. Voice controls, peer auditing, and speech formatting above already work with no key."
        : "Assistant connected to VoiceLoom.";
      if (!needsKey) {
        AssistantMount.greet();
      }
      return booted.engine;
    } catch (error) {
      status.textContent = "The assistant could not load. Voice controls, peer auditing, and speech formatting above still work.";
      console.error("Assistant startup failed", error);
      return null;
    }
  }

  static greet() {
    const first = document.querySelector("#ns-msgs .ns-msg.bot");
    if (first) {
      first.textContent = AssistantMount.GREETING;
    }
  }

  static reviewRuntimeActions(items) {
    const [item] = items;
    if (items.length === 1 && item.effect === "write" && item.origin === new URL(document.URL).origin
        && Object.hasOwn(AssistantMount.DIALOGS, item.action)) {
      return true; // The site action will present the exact write before it changes state.
    }
    return AssistantMount.review(items);
  }

  static async review(items, signal) {
    const pageOrigin = new URL(document.URL).origin;
    if (items.length > 1) {
      for (const item of items) {
        if (item.origin === pageOrigin && Object.hasOwn(AssistantMount.DIALOGS, item.action)) {
          throw new Error(`Nothing ran. "${AssistantMount.DIALOGS[item.action].confirm}" needs its own confirmation, so ask the assistant to do that on its own.`);
        }
      }
    }
    const item = items[0];
    let confirmed;
    if (items.length === 1 && item.origin === pageOrigin && Object.hasOwn(AssistantMount.DIALOGS, item.action)) {
      const content = AssistantMount.dialogContent(item);
      if (content.refusal) {
        throw new Error(content.refusal);
      }
      if (AssistantMount.dialogOpen) throw new Error("Finish the current confirmation first.");
      AssistantMount.dialogOpen = true;
      try {
        confirmed = await new Promise(resolve => openConfirmationDialog(content, resolve, signal));
      } finally {
        AssistantMount.dialogOpen = false;
      }
    } else {
      confirmed = await AssistantMount.defaultReview(items);
    }
    AssistantMount.keepFocusInChat();
    return confirmed;
  }

  static async consent(info) {
    const decision = await reviewPeerConsent(info, AssistantMount.defaultConsent, App.page);
    AssistantMount.keepFocusInChat();
    return decision;
  }

  static reviewLocalWrite(action, args, execute, signal) {
    const expectedVersion = App.page.version;
    return AssistantMount.confirmLocalWrite(action, args, signal).then(approved => {
      if (signal?.aborted) return { ok: false, reason: "Confirmation expired." };
      if (!approved) return { ok: false, reason: "You declined the change." };
      const check = App.page.checkReset({ expectedVersion });
      return check.ok ? execute(args) : check;
    });
  }

  static confirmLocalWrite(action, args, signal) {
    return AssistantMount.review([{
      action, origin: new URL(document.URL).origin, effect: action === "reset_workspace_data" ? "irreversible" : "write",
      arguments: args,
    }], signal);
  }

  static async resetFromPage() {
    const args = { expectedVersion: App.page.version };
    try {
      const approved = await AssistantMount.confirmLocalWrite("reset_workspace_data", args);
      if (!approved) return;
      const result = App.page.resetWorkspaceData(args);
      if (!result.ok) App.page.setVoiceStatus(result.reason);
    } catch (error) {
      App.page.setVoiceStatus(error.message);
    }
  }

  static dialogContent(item) {
    let details;
    try {
      details = AssistantMount.reviewDetails(item.action, item.arguments) || {};
    } catch (error) {
      console.error("Could not add details to the confirmation dialog", error);
      details = { refusal: "Could not verify the current workspace for confirmation." };
    }
    return {
      ...AssistantMount.DIALOGS[item.action],
      details: { Site: item.origin, ...details },
      refusal: details.refusal,
      exact: `${item.action} on ${item.origin} (${item.effect})\n${JSON.stringify(item.arguments, null, 2)}`,
    };
  }

  static reviewDetails(action, args) {
    if (action === "reset_workspace_data") {
      const check = App.page.checkReset(args);
      if (!check.ok) {
        return { refusal: check.reason };
      }
      return {
        "Active profile": check.activeProfile,
        "Saved voice macros": String(check.macroCount),
        "Privacy receipts": String(check.receiptCount),
        "Workspace version": String(check.version),
      };
    }
    if (action === "apply_access_profile") {
      return {
        Profile: args.profileId,
        ...(args.speechRate !== undefined && { "Speech pace": args.speechRate }),
        ...(args.scanMode !== undefined && { "Switch scan": args.scanMode ? "On" : "Off" }),
      };
    }
    if (action === "save_voice_macro") {
      return { Phrase: args.phrase, Action: args.actionType, Target: args.targetValue };
    }
    return {};
  }

  static keepFocusInChat() {
    if (document.activeElement === document.body || document.activeElement === null) {
      document.querySelector("#ns-input")?.focus();
    }
  }
}

if (typeof document !== "undefined") {
  App.reviewAssistantWrite = AssistantMount.reviewLocalWrite;
  document.querySelector("#btn-reset-workspace")?.addEventListener("click", AssistantMount.resetFromPage);
}
if (typeof window !== "undefined") {
  await AssistantMount.start();
}
