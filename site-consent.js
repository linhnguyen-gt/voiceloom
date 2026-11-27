import { sanitizeOutboundRequest } from "./core/sly-data-guard.js";

export async function reviewPeerConsent(info, askVisitor, page) {
  if (info.kind === "network") {
    let preview;
    try {
      preview = await sanitizeOutboundRequest(info.requestText, page.privateSlyData);
    } catch {
      page.setVoiceStatus("Peer request stopped because the privacy check could not run.");
      return "decline";
    }
    if (!preview.ok || preview.sanitizedQuery !== info.requestText || preview.exceedsConsentPreviewLimit) {
      page.setVoiceStatus("Peer request stopped. Use a short request without private information.");
      return "decline";
    }
  }

  const answer = askVisitor(info);
  const cards = document.querySelectorAll("#ns-msgs .ns-consent");
  const card = cards[cards.length - 1];
  // Each network request must pass a fresh privacy check before any approval.
  card?.querySelector('button[data-d="always"]')?.remove();
  card?.setAttribute("data-scan-scope", "");
  for (const button of card?.querySelectorAll(".ns-consent-actions button") ?? []) {
    button.setAttribute("data-scan-target", "");
  }
  const title = card?.querySelector(".ns-consent-title");
  if (title) {
    card.setAttribute("role", "group");
    card.setAttribute("aria-label", title.textContent);
    const active = document.activeElement;
    if (!active || active === document.body || active.closest("#agent-app")) {
      title.tabIndex = -1;
      title.focus();
    }
  }
  try {
    const decision = await answer;
    return decision === "allow" || decision === "always" ? "allow" : "decline";
  } finally {
    card?.removeAttribute("data-scan-scope");
  }
}
