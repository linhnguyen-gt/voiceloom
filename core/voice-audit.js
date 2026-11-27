import { formatForSpeech } from "./speech-formatter.js";

const BRIDGE_PATH = "./bridge/action-bridge.html";
const CHECKS = [
  ["plain_language_description", "Plain-language description", 20,
    "Write a plain-language description of 35 words or fewer in networks[0].description."],
  ["bridge_read_sharing", "Bridge read sharing", 20,
    `Set actions.bridge to ${BRIDGE_PATH} and publish bridge/agent-manifest.json with an actions.module path for shared reads.`],
  ["safety_action_boundaries", "Safety and action boundaries", 15,
    "List approved site action names in actions.agentTools or publish explicit per-agent tools lists in the resolved network."],
  ["speech_brevity", "Speech brevity", 15,
    "Add at least two sample queries to networks[0].sample_queries and keep the average at 20 words or fewer."],
  ["peer_policy_transparency", "Peer policy transparency", 15,
    "Declare peer_policy.mode and list permitted peer origins in allowed_peers. Use an empty array if none are permitted."],
  ["static_byok_sovereignty", "Static BYOK deployment", 15,
    "Publish a static deployment with deployment.mode set to static and direct BYOK enabled for browser inference."],
];

function isRecord(value) {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function hasText(value) {
  return typeof value === "string" && value.trim().length > 0;
}

function countWords(text) {
  return typeof text === "string" ? (text.match(/\S+/g)?.length ?? 0) : 0;
}

function hasNetworkBoundaries(network) {
  const agents = (network?.config ?? network)?.tools;
  if (!Array.isArray(agents) || !agents.some(agent => Array.isArray(agent?.tools))) return false;

  return agents.every(agent => hasText(agent?.name) && (
    !Object.hasOwn(agent, "tools") || (Array.isArray(agent.tools) &&
      agent.tools.every(ref => hasText(ref) || hasText(ref?.url)))
  ));
}

export function auditVoiceReadiness({ url, manifest, network, bridgeManifest, fetchError } = {}) {
  const siteUrl = String(url || "");
  if (!isRecord(manifest)) {
    return {
      ok: true,
      status: "unavailable",
      url: siteUrl,
      siteName: "Unknown site",
      score: 0,
      grade: "Unavailable",
      reason: fetchError || "Could not load agent-manifest.json (CORS blocked or unreachable).",
      checks: CHECKS.map(([id, label, maxPoints]) => ({
        id, label, status: "unavailable", points: 0, maxPoints, evidence: "Site manifest unavailable.",
      })),
      concreteFixes: ["Serve agent-manifest.json over HTTPS with Access-Control-Allow-Origin: *."],
      spokenBrief: formatForSpeech("Voice readiness is unavailable. The site manifest could not be loaded. Serve the manifest over HTTPS and allow cross-origin reads.").spokenText,
    };
  }

  const primary = manifest.networks?.[0];
  const descriptionWords = countWords(primary?.description);
  const queries = primary?.sample_queries;
  const validQueries = Array.isArray(queries) && queries.every(hasText);
  const queryCount = validQueries ? queries.length : 0;
  const averageQueryWords = queryCount ? queries.reduce((sum, query) => sum + countWords(query), 0) / queryCount : 0;
  const hasBridgeModule = isRecord(bridgeManifest) && hasText(bridgeManifest.actions?.module);
  const hasBridgePath = manifest.actions?.bridge === BRIDGE_PATH;
  const actions = manifest.actions?.agentTools;
  const actionCount = Array.isArray(actions) ? actions.length : 0;
  const networkDeclaresTools = actionCount === 0 && hasNetworkBoundaries(network);
  const hasPeerMode = typeof manifest.peer_policy?.mode === "string";
  const hasPeerList = Array.isArray(manifest.allowed_peers);
  const isStatic = manifest.deployment?.mode === "static";
  const permitsByok = manifest.deployment?.direct_byok !== false;

  const results = [
    [descriptionWords > 0 && descriptionWords <= 35,
      `The first network's description has ${descriptionWords} words.`],
    [hasBridgeModule && hasBridgePath,
      `Bridge module declared in the supplied bridge manifest: ${hasBridgeModule ? "yes" : "no"}. Expected bridge path declared: ${hasBridgePath ? "yes" : "no"}.`],
    [actionCount > 0 || networkDeclaresTools, actionCount
      ? `The manifest lists ${actionCount} entries in actions.agentTools.`
      : networkDeclaresTools ? "The resolved network declares per-agent tool lists." : "No action list or declarative tool boundaries were found."],
    [queryCount >= 2 && averageQueryWords <= 20,
      `The first network has ${queryCount} usable sample queries averaging ${Number(averageQueryWords.toFixed(2))} words.`],
    [hasPeerMode && hasPeerList,
      `Peer policy mode declared: ${hasPeerMode ? "yes" : "no"}. Allowed peer array declared: ${hasPeerList ? "yes" : "no"}.`],
    [isStatic && permitsByok,
      `Static deployment declared: ${isStatic ? "yes" : "no"}. Direct BYOK explicitly disabled: ${permitsByok ? "no" : "yes"}.`],
  ];

  const concreteFixes = [];
  const checks = CHECKS.map(([id, label, maxPoints, fix], index) => {
    const [passes, evidence] = results[index];
    if (!passes) concreteFixes.push(fix);
    return { id, label, status: passes ? "pass" : "fail", points: passes ? maxPoints : 0, maxPoints, evidence };
  });
  const score = checks.reduce((sum, check) => sum + check.points, 0);
  const grade = score >= 85 ? "A" : score >= 70 ? "B" : score >= 55 ? "C" : score >= 40 ? "D" : "F";
  const passed = checks.length - concreteFixes.length;
  const brief = `Voice readiness scored ${score} out of 100. The site passed ${passed} of ${checks.length} checks. The overall grade is ${grade}.`;

  return {
    ok: true,
    status: "audited",
    url: siteUrl,
    siteName: [manifest.brand, primary?.name].find(hasText)?.trim() ?? "Unknown site",
    score,
    grade,
    checks,
    concreteFixes,
    spokenBrief: formatForSpeech(brief).spokenText,
  };
}
