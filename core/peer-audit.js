import { auditVoiceReadiness } from "./voice-audit.js";
import { parseHocon } from "../runtime/hocon.js";

function isLoopback(url) {
  return ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname);
}

export function resolveAuditUrls(input, caller = import.meta.url) {
  const invalid = reason => ({ ok: false, reason, field: "url" });
  let url;
  try {
    url = new URL(input);
  } catch {
    return invalid("Enter a valid HTTPS site or manifest URL.");
  }
  const local = isLoopback(url) && isLoopback(new URL(caller));
  if (url.username || url.password || (url.protocol !== "https:" && !(local && url.protocol === "http:"))
      || (isLoopback(url) && !local)) {
    return invalid("Use an HTTPS URL without credentials, or HTTP loopback during local development.");
  }
  url.hash = "";
  const isManifest = url.pathname.endsWith("/agent-manifest.json");
  const base = isManifest ? new URL(".", url) : new URL(url);
  base.search = "";
  if (!base.pathname.endsWith("/")) base.pathname += "/";
  return {
    ok: true,
    baseUrl: base.href,
    manifestUrl: isManifest ? url.href : new URL("agent-manifest.json", base).href,
    bridgeUrl: new URL("bridge/agent-manifest.json", base).href,
  };
}

async function readArtifact(url, signal) {
  const response = await fetch(url, { credentials: "omit", redirect: "error", signal });
  if (!response.ok) throw new Error(`HTTP ${response.status} loading audit artifact.`);
  if (new URL(url).pathname.endsWith(".hocon")) return parseHocon(await response.text());
  return response.json();
}

export async function fetchPeerAudit({ baseUrl, manifestUrl, bridgeUrl }, cancellation) {
  const timeout = AbortSignal.timeout(10000);
  const signal = cancellation ? AbortSignal.any([cancellation, timeout]) : timeout;
  let manifest;
  try {
    manifest = await readArtifact(manifestUrl, signal);
  } catch (error) {
    return auditVoiceReadiness({ url: baseUrl, fetchError: error.message });
  }

  const optional = async reference => {
    if (signal.aborted || typeof reference !== "string" || !reference.trim()) return null;
    try {
      const url = new URL(reference, baseUrl);
      const base = new URL(baseUrl);
      if (url.origin !== base.origin || url.protocol !== base.protocol || url.username || url.password) return null;
      return await readArtifact(url.href, signal);
    } catch {
      return null;
    }
  };
  if (!manifest || typeof manifest !== "object" || Array.isArray(manifest)) {
    return auditVoiceReadiness({ url: baseUrl, manifest });
  }
  const [network, bridgeManifest] = await Promise.all([optional(manifest.networks?.[0]?.hocon), optional(bridgeUrl)]);
  return auditVoiceReadiness({ url: baseUrl, manifest, network, bridgeManifest });
}
