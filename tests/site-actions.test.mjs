import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { ActionRegistry } from "../runtime/actions.js";
import { AgentNetwork } from "../runtime/kernel.js";
import { runAgent } from "../runtime/runner.js";
import { TraceBus } from "../runtime/trace.js";
import { ScriptedModel } from "./scripted_model.mjs";
import { StubDocument } from "./stub_document.mjs";
import { StubOption } from "./stub_option.mjs";

const BASE = "http://localhost:8080";
const CALL_BUDGET = 16000;
globalThis.document = StubDocument.fromHtml(await readFile(new URL("../index.html", import.meta.url), "utf8"), `${BASE}/`);
globalThis.Option = StubOption;
for (const selector of ["[data-profile-select]", "[data-audit-peer]", ".is-scan-active"]) {
  document.provide(selector, []);
}
document.provide("#ns-input", []);
const { registerActions } = await import("../site-actions.js");
const { AssistantMount } = await import("../site.js");
const { App } = await import("../page-app.js");
const { reviewPeerConsent } = await import("../site-consent.js");
const { parseVoiceCommand } = await import("../voice-engine.js");
const { registerActions: registerBridge } = await import("../bridge/bridge-actions.js");
const readJson = async path => JSON.parse(await readFile(new URL(path, import.meta.url), "utf8"));
const manifest = await readJson("../agent-manifest.json");
const primary = manifest.networks[0];
const network = new AgentNetwork(await readJson(`../${primary.hocon}`), primary.name);
const frontMan = network.findFrontMan();
const scope = { base: BASE, network: primary.name };
const localActions = ["get_workspace_state", "list_access_profiles", "audit_voice_readiness", "format_for_speech",
  "apply_access_profile", "save_voice_macro", "reset_workspace_data"];
function registryWith(register) {
  const registry = new ActionRegistry();
  register({ register: definition => registry.register(scope, definition) });
  return registry;
}
async function run(steps, confirm) {
  const llm = new ScriptedModel([...steps, { text: "Finished checking the workspace." }]);
  const result = await runAgent({ network, manifest, actions: registryWith(registerActions), baseOrigin: BASE,
    displayOrigin: new URL(BASE).host, trace: new TraceBus(), isTop: true, frontMan, history: [], llm,
    ...(confirm && { confirmWebsiteActions: confirm }),
  }, frontMan, "Check the VoiceLoom workspace.", null, []);
  assert.equal(result.text, "Finished checking the workspace.");
  return llm;
}
const step = (action, args) => ({ tool: `website_${action}`, arguments: args });
const reset = expectedVersion => step("reset_workspace_data", { expectedVersion });

test("all seven local-only tools register and fit the front-agent call budget", async t => {
  assert.deepEqual(manifest.actions.agentTools, localActions);
  const entries = registryWith(registerActions).catalog(scope);
  assert.deepEqual(entries.map(({ name, availability }) => [name, availability]),
    localActions.map(name => [name, "local-only"]));
  const llm = await run([], AssistantMount.review);
  const [{ messages, tools }] = llm.calls;
  assert.deepEqual(llm.toolNames(0).filter(name => name.startsWith("website_")).sort(),
    localActions.map(name => `website_${name}`).sort());
  const prompt = messages.filter(message => message.role === "system").map(message => message.content).join("");
  const total = prompt.length + JSON.stringify(tools).length;
  t.diagnostic(`Front-agent call budget: ${total} characters, limit ${CALL_BUDGET}.`);
  assert.ok(total < CALL_BUDGET);
});

test("the real runner reads state and gates profile and macro writes on approval", async t => {
  const create = document.createElement.bind(document);
  const choices = ["confirm", "confirm", "decline"];
  const reviews = [];
  t.mock.method(document, "createElement", tag => {
    const element = create(tag);
    if (tag !== "dialog") return element;
    reviews.push(element);
    queueMicrotask(() => element.close(choices.shift()));
    return element;
  });
  App.page.formatForSpeech({ text: "Local fixture text." });
  const before = App.page.getState();
  const llm = await run([step("get_workspace_state"),
    step("apply_access_profile", { profileId: "motor-friendly", speechRate: 0.9, scanMode: false }),
    step("save_voice_macro", { phrase: "comfort view", actionType: "profile", targetValue: "calm-focus" }),
    step("apply_access_profile", { profileId: "standard" })]);
  const [read, applied, saved, declined] = llm.toolResults(4);
  assert.ok([read, applied, saved].every(receipt => receipt.status === "succeeded" && receipt.result.ok));
  assert.equal(declined.result.ok, false);
  assert.equal(reviews[0].children[2].children[1].textContent, BASE);
  assert.deepEqual(App.page.getState(), saved.result.state);
  assert.deepEqual(read.result, before);
  assert.equal(applied.result.state.activeProfile.id, "motor-friendly");
  assert.equal(applied.result.state.speechRate, 0.9);
  assert.equal(saved.result.state.macroCount, before.macroCount + 1);
  assert.doesNotMatch(JSON.stringify([read.result, applied.result.state, saved.result.state]), /Local fixture text|comfort view/);
  assert.equal(document.querySelector("#speech-rate-range").value, "0.9");
});

test("reset is hidden when the runner has no confirmation callback", async () => {
  const before = App.page.getState();
  const llm = await run([step("get_workspace_state")]);
  assert.ok(llm.toolNames(0).includes("website_get_workspace_state"));
  assert.ok(!llm.toolNames(0).includes("website_reset_workspace_data"));
  assert.deepEqual(App.page.getState(), before);
});

test("reset refuses stale versions, declines without changes, and resets only with approval", async () => {
  App.page.applyAccessProfile({ profileId: "calm-focus", scanMode: false });
  App.page.saveVoiceMacro({ phrase: "reset fixture", actionType: "speak_summary", targetValue: "summary" });
  await App.page.previewSpokenConsent({ query: "Find a local event." });
  App.page.resolveConsentPreview("decline");
  const before = App.page.getState();
  const dialogCount = document.body.children.length;
  for (const staleVersion of [before.version - 1, before.version + 1]) {
    const llm = await run([reset(staleVersion)], AssistantMount.review);
    const error = llm.calls[1].messages.find(message => message.role === "tool").content;
    assert.match(error, /Workspace state changed/);
    assert.equal(document.body.children.length, dialogCount);
    assert.deepEqual(App.page.getState(), before);
  }
  const decide = accepted => items => {
    const content = AssistantMount.dialogContent(items[0]);
    assert.deepEqual(content.details, { Site: BASE, "Active profile": before.activeProfile.id,
      "Saved voice macros": String(before.macroCount), "Privacy receipts": String(before.receiptCount),
      "Workspace version": String(before.version) });
    const decision = AssistantMount.review(items);
    const dialog = document.body.children.at(-1);
    assert.equal(dialog.open, true);
    assert.match(dialog.children[0].textContent, /Reset VoiceLoom workspace/);
    if (accepted) dialog.close("confirm");
    else dialog.pressEscape();
    return decision;
  };
  const declined = await run([reset(before.version)], decide(false));
  assert.equal(declined.toolResults(1)[0].status, "cancelled");
  assert.deepEqual(App.page.getState(), before);
  const approved = await run([step("get_workspace_state"), reset(before.version)], decide(true));
  const receipt = approved.toolResults(2).at(-1);
  assert.equal(receipt.status, "succeeded");
  assert.equal(receipt.result.reset, true);
  const after = App.page.getState();
  assert.deepEqual([after.activeProfile.id, after.macroCount, after.receiptCount, after.version],
    ["standard", 0, 0, before.version + 1]);
  assert.deepEqual(receipt.result.state, after);
});

test("the manual reset dialog also refuses a change after confirmation opens", async () => {
  const button = document.querySelector("#btn-reset-workspace");
  const completion = button.handlers.click[0]();
  const dialog = document.body.children.at(-1);
  assert.equal(dialog.open, true);
  App.page.applyAccessProfile({ profileId: "high-contrast" });
  const changed = App.page.getState();
  dialog.close("confirm");
  await completion;
  assert.deepEqual(App.page.getState(), changed);
});

test("peer consent rejects hidden text and private data before offering approval", async () => {
  const info = { kind: "network", peerOrigin: "example.org" };
  const unused = () => assert.fail("Unsafe request reached the consent card");
  for (const requestText of ["x".repeat(141), "Find user@example.com", "Call 202.555.0148"]) {
    assert.equal(await reviewPeerConsent({ ...info, requestText }, unused, App.page), "decline");
  }
  document.provide("#ns-msgs .ns-consent", []);
  assert.equal(await reviewPeerConsent({ ...info, requestText: "Find grants for an accessibility skillset." }, () => "always", App.page), "allow");
});

test("bridge exports only three public reads and returns no private context", async () => {
  const bridge = registryWith(registerBridge);
  assert.deepEqual([...bridge.entries.values()].map(({ name, availability, effect, callerOrigins }) =>
    [name, availability, effect, callerOrigins]),
  ["list_access_profiles", "audit_voice_readiness", "format_for_speech"].map(name => [name, "bridge", "read", ["*"]]));
  const before = App.page.getState();
  const input = { list_access_profiles: {}, audit_voice_readiness: { manifest: { brand: "Fixture" } },
    format_for_speech: { text: "A short technical note." } };
  for (const entry of bridge.entries.values()) {
    const plan = bridge.prepare({ kind: "action", action: entry.ref, arguments: input[entry.name] });
    const [receipt] = await bridge.execute(plan, () => true, "bridge-read");
    assert.deepEqual([receipt.status, receipt.result.ok], ["succeeded", true]);
    const serialized = JSON.stringify([entry.inputSchema, receipt.result]);
    assert.doesNotMatch(serialized, /sly_data|privateSlyData/);
    for (const value of Object.values(App.page.privateSlyData)) assert.ok(!serialized.includes(value));
  }
  assert.deepEqual(App.page.getState(), before);
});

test("voice parser classifies profiles, speech, scan, audits, consent, macros, and chat", () => {
  const macro = { phrase: "comfort view", actionType: "profile", targetValue: "calm-focus" };
  const cases = [["Motor friendly!", { type: "profile", value: "motor-friendly" }],
    ["high contrast", { type: "profile", value: "high-contrast" }], ["calm focus", { type: "profile", value: "calm-focus" }],
    ["standard", { type: "profile", value: "standard" }], ["stop speaking", { type: "stop_speaking" }],
    ["read aloud", { type: "speak_summary" }], ["speak slower", { type: "speech_rate", delta: -0.1 }],
    ["speed up", { type: "speech_rate", delta: 0.1 }], ["enable scan", { type: "scan", enabled: true }],
    ["stop scan", { type: "scan", enabled: false }], ["audit Rayo", { type: "audit", target: "rayo" }],
    ["check https://example.org/", { type: "audit_url", target: "https://example.org/" }],
    ["confirm allow", { type: "consent", decision: "allow" }], ["decline transfer", { type: "consent", decision: "decline" }],
    ["Comfort view.", { type: "macro", macro }], ["What events are open?", { type: "chat", text: "What events are open?" }]];
  for (const [raw, expected] of cases) assert.deepEqual(parseVoiceCommand(raw, [macro]), { ...expected, raw });
  assert.deepEqual(parseVoiceCommand(" "), { type: "noop", text: "" });
  assert.equal(parseVoiceCommand("stop switch scan").enabled, false);
  assert.equal(parseVoiceCommand("What are contrast guidelines?").type, "chat");
});
