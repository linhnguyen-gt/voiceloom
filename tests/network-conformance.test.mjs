import assert from "node:assert/strict";
import { access, readFile } from "node:fs/promises";
import { test } from "node:test";
import { getPeerById } from "../core/peer-catalog.js";
import { manifestAllowsPeer } from "../runtime/engine.js";
import { parseHocon } from "../runtime/hocon.js";
import { AgentNetwork, validateNetwork } from "../runtime/kernel.js";

const site = new URL("../", import.meta.url);
const manifestPath = "agent-manifest.json";
const networkPath = "voiceloom.network.json";
const hoconPath = "voiceloom.hocon";
const bridgePath = "bridge/agent-manifest.json";
const linkDiscoveryPath = ".well-known/nsdeploy.json";
const mcpDiscoveryPath = ".well-known/nsdeploy-agent.json";
const mcpPath = "agent-mcp.json";
const linksPath = "links.json";
const name = "voiceloom";
const frontMan = "voiceloom_conductor";

const readText = path => readFile(new URL(path, site), "utf8");
const readJson = async path => JSON.parse(await readText(path));

test("the manifest points to a portable network with the declared front agent", async () => {
  const manifest = await readJson(manifestPath);
  assert.equal(manifest.networks.length, 1);
  const [entry] = manifest.networks;
  assert.equal(entry.name, name);
  assert.equal(entry.front_man, frontMan);
  assert.equal(entry.hocon, `./${networkPath}`);

  const config = await readJson(entry.hocon);
  const network = new AgentNetwork(config, entry.name);
  assert.deepEqual(validateNetwork(network).errors, []);
  assert.equal(network.findFrontMan(), entry.front_man);
  assert.ok(config.llm_config.model_name.trim());
  assert.ok(entry.description.trim());
  assert.equal(config.metadata.description, entry.description);
  assert.equal(new Set(config.tools.map(agent => agent.name)).size, config.tools.length);
  for (const agent of config.tools) {
    assert.ok(agent.function.description.trim());
    assert.ok(agent.instructions.trim());
    assert.equal(agent.function.parameters.type, "object");
    assert.ok(Array.isArray(agent.tools));
    assert.ok(!agent.class && !agent.toolbox);
    assert.ok(!agent.allow?.to_downstream?.sly_data?.length);
    assert.ok(!agent.allow?.to_upstream?.sly_data?.length);
  }
});

test("published sample queries match the HOCON source", async () => {
  const [source, config, manifest] = await Promise.all([
    readText(hoconPath), readJson(networkPath), readJson(manifestPath),
  ]);
  const authored = parseHocon(source.replace(/\r\n/g, "\n"));
  const queries = authored.metadata.sample_queries;
  assert.ok(Array.isArray(queries) && queries.length >= 4 && queries.length <= 6);
  assert.ok(queries.every(query => typeof query === "string" && query.trim()));
  assert.deepEqual(config.metadata.sample_queries, queries);
  assert.deepEqual(manifest.networks[0].sample_queries, queries);
  assert.deepEqual(config, authored, "the resolved JSON must match the HOCON source");
});

test("closed peer policy covers the published network's outbound origins", async () => {
  const [manifest, config, links] = await Promise.all([
    readJson(manifestPath), readJson(networkPath), readJson(linksPath),
  ]);
  const { externals, mcps } = validateNetwork(new AgentNetwork(config, name));
  const expectedPeers = ["deadline-desk", "bounty-desk"].map(id => getPeerById(id).networkUrl);
  assert.deepEqual(new Set(externals), new Set(expectedPeers));
  assert.equal(manifest.peer_policy.mode, "closed");
  assert.equal(links.version, 1);
  assert.deepEqual(links.networks, { [name]: {} });

  const origins = new Set();
  for (const url of [...externals, ...mcps]) {
    const target = new URL(url);
    assert.equal(target.protocol, "https:");
    assert.ok(manifestAllowsPeer(url, manifest), "a declared capability must pass the peer policy");
    origins.add(target.origin);
  }
  assert.deepEqual([...manifest.allowed_peers].sort(), [...origins].sort());
  assert.equal(manifestAllowsPeer("https://unlisted.example/other", manifest), false);
});

test("static deployment declares direct BYOK and publishes matching discovery documents", async () => {
  const [manifest, linkDiscovery, mcpDiscovery, agentMcp] = await Promise.all([
    readJson(manifestPath), readJson(linkDiscoveryPath), readJson(mcpDiscoveryPath), readJson(mcpPath),
  ]);
  const deployment = manifest.deployment;
  assert.equal(deployment.mode, "static");
  assert.equal(deployment.self_contained_runtime, true);
  assert.equal(deployment.browser_mock, false);
  assert.equal(deployment.direct_byok, true);
  assert.equal(deployment.direct_mcp_requires_cors, true);
  assert.equal(deployment.public_mcp_facade, false);
  assert.equal(manifest.llm_router.mock, false);
  for (const field of ["base_url", "byok_router"]) {
    assert.equal(new URL(manifest.llm_router[field]).protocol, "https:");
  }

  assert.deepEqual(linkDiscovery, manifest.linking);
  assert.equal(linkDiscovery.protocol, "nsdeploy-link/v1");
  assert.equal(linkDiscovery.link_updates.mode, "browser-local");
  assert.deepEqual(linkDiscovery.imports, []);
  const [entry] = linkDiscovery.exports;
  assert.equal(entry.network, name);
  assert.equal(entry.front_man, frontMan);
  assert.equal(entry.url, name);

  assert.deepEqual(agentMcp, manifest.agent_mcp);
  assert.deepEqual(mcpDiscovery, agentMcp);
  assert.equal(agentMcp.protocol, "nsdeploy-agent-mcp/v1");
  assert.equal(agentMcp.network, name);
  assert.equal(agentMcp.front_man, frontMan);
  assert.equal(agentMcp.available, false);
  assert.ok(agentMcp.reason.trim());
});

test("the manifest locates the action bridge and its separate action module", async () => {
  const [manifest, bridge] = await Promise.all([readJson(manifestPath), readJson(bridgePath)]);
  assert.equal(manifest.actions.version, 1);
  assert.equal(manifest.actions.bridge, "./bridge/action-bridge.html");
  assert.deepEqual(bridge.networks, [{ name }]);
  assert.equal(bridge.actions.version, 1);
  assert.equal(bridge.actions.module, "./bridge-actions.js");
  await access(new URL(manifest.actions.module, site));
  await access(new URL(manifest.actions.bridge, site));
  await access(new URL(bridge.actions.module, new URL(bridgePath, site)));
});

test("published artifacts contain no embedded credentials", async () => {
  const credentialPatterns = [
    /\b(?:sk-|otk_|gh[pousr]_|github_pat_|xox[baprs]-)[\w-]{16,}/,
    /\b(?:AKIA|ASIA)[0-9A-Z]{16}\b/,
    /-----BEGIN (?:[A-Z]+ )*PRIVATE KEY-----/,
    /\bBearer\s+[\w.~-]{12,}/i,
    /https?:\/\/[^/\s"@]+:[^/\s"@]+@/i,
    /[?&](?:api[_-]?key|access[_-]?token|token|password)=[^&\s"]+/i,
    /"(?:api[_-]?key|byok[_-]?key|access[_-]?token|client[_-]?secret|password|authorization)"\s*:\s*"[^"\s]+/i,
  ];
  for (const path of [manifestPath, networkPath, hoconPath, bridgePath, "bridge/action-bridge.html",
    linkDiscoveryPath, mcpDiscoveryPath, mcpPath, linksPath]) {
    const content = await readText(path);
    assert.equal(credentialPatterns.some(pattern => pattern.test(content)), false,
      `Potential credential material in ${path}`);
  }
});
