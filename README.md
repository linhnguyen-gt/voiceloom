# VoiceLoom

**Voice-first accessibility studio and Open Agentic Web voice-readiness auditor built to MVP Profile 0.3.**

- **Live site:** [https://linhnguyen-gt.github.io/voiceloom/](https://linhnguyen-gt.github.io/voiceloom/)
- **Source repository:** [https://github.com/linhnguyen-gt/voiceloom](https://github.com/linhnguyen-gt/voiceloom)
- **Public agent network:** `https://linhnguyen-gt.github.io/voiceloom/voiceloom`

VoiceLoom makes the Open Agentic Web usable hands-free. Visitors who rely on voice dictation, speech synthesis, single-switch scanning, high-contrast AAA typography, or simplified layouts can operate the entire workspace with zero API key, or connect their own BYOK provider inside Cognizant's official browser runtime.

![VoiceLoom default studio view](./docs/screenshots/voiceloom-default.png)

## Why VoiceLoom

Most agentic web demos assume a visitor can type, read dense technical JSON/Markdown, and click small desktop controls. VoiceLoom directly addresses two frontier areas named in Section 7 of the [Worldwide Agentic Web MVP Specification](https://github.com/cognizant-ai-labs/agentic-web/blob/main/docs/worldwide_agentic_web_mvp_spec.md):

1. **Accessibility & hands-free control:** Web Speech API dictation parser, adjustable `SpeechSynthesis` playback (`0.7x`–`1.4x`), single-switch auto-scanning (`Space` / `Enter` or single button tap), and custom spoken macros.
2. **Dynamic page redesign by user & agent:** Switching between `standard`, `motor-friendly` (72px hit targets + auto-scan), `high-contrast` (WCAG AAA contrast + 1.25x scale), and `calm-focus` (single-column, 0.85x pace) transforms the live DOM and CSS variables immediately via `App.page` and `website_apply_access_profile`.

| Motor Friendly (`72px` targets + switch scan) | High Contrast AAA (`7:1+` contrast) |
| --- | --- |
| ![Motor Friendly layout](./docs/screenshots/voiceloom-motor-friendly.png) | ![High Contrast AAA layout](./docs/screenshots/voiceloom-high-contrast.png) |

## Architecture

```mermaid
flowchart LR
    User["Voice / Single Switch / Keyboard"] --> UI["index.html + voice-engine.js"]
    UI --> Page["App.page (page-app.js)"]
    Page --> Core["core/ (profiles, speech-formatter, voice-audit, sly-data-guard)"]
    Actions["site-actions.js (7 website_* tools)"] --> Page
    Runtime["Cognizant runtime/ (BYOK Neuro SAN)"] --> Actions
    Runtime -->|Consent Card| Peers["Deadline Desk & Bounty Desk"]
    Bridge["bridge/bridge-actions.js (3 public reads)"] --> OtherSites["External Agentic Sites"]
```

## Open Agentic Web MVP Profile 0.3 Conformance

| Requirement | Implementation |
| --- | --- |
| Portable declarative network | [voiceloom.hocon](./voiceloom.hocon) compiles via `build_network.mjs` into [voiceloom.network.json](./voiceloom.network.json) |
| Browser runtime + BYOK | Official `runtime/` copied unchanged; visitor supplies key or uses local zero-key tools |
| Site actions & safety gates | 4 `read`, 2 `write`, and 1 `irreversible` (`reset_workspace_data`) tool with `expectedVersion` check & confirmation dialog |
| Cross-site read bridge | [bridge/bridge-actions.js](./bridge/bridge-actions.js) exports only 3 pure public reads (`list_access_profiles`, `audit_voice_readiness`, `format_for_speech`) with `callerOrigins: ["*"]` |
| Peer policy & discovery | `peer_policy.mode = "closed"`, `allowed_peers` scoped to `deadline-desk-agent.pages.dev` and `jdz-green.github.io`, plus `.well-known/nsdeploy*.json` |
| Private context (`sly_data`) | Browser-local `sly-data-guard.js` strips emails, phones, API keys, cards, and private notes before preview/outbound consent and creates a SHA-256 receipt |

## Local Verification & Quickstart

Requirements: Node.js 22+ (tested on Node `v24.18.0`).

```bash
# Run all unit, integration, and MVP Profile 0.3 conformance tests (28 tests)
node --test tests/*.test.mjs

# Validate generated network and discovery files against the official builder
node /path/to/agentic-web/skills/agentify-website/scripts/build_network.mjs voiceloom.hocon --manifest agent-manifest.json --check

# Serve locally with CORS headers
node /path/to/agentic-web/skills/agentify-website/scripts/serve_site.mjs . --port 8787
```

## License

Apache-2.0 for the copied `runtime/` components (see `runtime/LICENSE.txt`); MIT for VoiceLoom application modules.
