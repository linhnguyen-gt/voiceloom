export const PEER_CATALOG = [
  {
    id: "deadline-desk",
    name: "Deadline Desk",
    category: "Contests & Grants",
    siteUrl: "https://deadline-desk-agent.pages.dev/",
    networkSlug: "deadline_desk",
    description: "Finds open hackathons, grants, and writing prizes and plans backward from deadlines.",
  },
  {
    id: "rayo",
    name: "Rayo Search",
    category: "Agent Directory",
    siteUrl: "https://akshit9162.github.io/rayo/",
    networkSlug: "rayo",
    description: "Search engine for open agentic websites ranked by spec checks and safety scans.",
  },
  {
    id: "agent-atlas",
    name: "Agent Atlas",
    category: "Trust Checker",
    siteUrl: "https://agent-atlas-phi.vercel.app/",
    networkSlug: "agent_atlas",
    description: "Directory and conformance checker for open agentic websites.",
  },
  {
    id: "bounty-desk",
    name: "Bounty Desk",
    category: "Agent Bounties",
    siteUrl: "https://jdz-green.github.io/bounty-desk/",
    networkSlug: "bounty_desk",
    description: "Live board of machine-payable bounties with settlement rails.",
  },
].map(({ id, name, category, siteUrl, networkSlug, description }) => ({
  id,
  name,
  category,
  siteUrl,
  manifestUrl: `${siteUrl}agent-manifest.json`,
  networkUrl: `${siteUrl}${networkSlug}`,
  description,
  offlineSnapshot: null,
}));

export function getPeerById(id) {
  return PEER_CATALOG.find((peer) => peer.id === id) ?? null;
}
