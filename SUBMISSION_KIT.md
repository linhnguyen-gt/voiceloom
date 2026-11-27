# Devpost Submission Kit — Open Agentic Web Challenge

Target hackathon: [Open Agentic Web Challenge](https://cognizant-agenticweb.devpost.com/)
Submission deadline: **January 11, 2027 (8:00 PM PT)**
Prizes: $5,000 / $3,000 / $2,000 USD cash + Mozilla Otari credits

---

## 1. Ready-to-Paste Devpost Fields

- **Project Name:** `VoiceLoom`
- **Tagline (max 60 chars):** `Hands-free voice & switch studio for the Open Agentic Web`
- **Live Project URL:** `https://linhnguyen-gt.github.io/voiceloom/`
- **GitHub Repository URL:** `https://github.com/linhnguyen-gt/voiceloom`
- **Built With Tags:** `javascript`, `html5`, `css3`, `web-speech-api`, `neuro-san`, `open-agentic-web`, `accessibility`, `wcag`

### Inspiration
Most agentic web experiences assume visitors can type long prompts, read dense JSON or Markdown replies, and click small desktop buttons. Section 7 of the Open Agentic Web MVP Profile 0.3 specification explicitly calls out both **accessibility** and **agents redesigning a web page as it is used**. VoiceLoom was created to make Open Agentic Web sites usable by people who rely on speech-to-text dictation, screen reading, or single-switch scanning—and to let any other agentic site audit and simplify its replies through a public action bridge.

### What it does
- **Hands-Free Voice & Single-Switch Control:** Parses imperfect speech-to-text commands (plus custom spoken macros) and offers a single-switch auto-scanner (`Space` / `Enter` or single button tap) across every control.
- **Dynamic Adaptive Layout Profiles:** Instantly switches the live UI and speech synthesis pace between `Standard`, `Motor Friendly` (`72px` hit targets + switch scanning), `High Contrast AAA` (`7:1+` ink contrast + `1.25x` typography), and `Calm Focus` (single column, `0.85x` speech pace)—controllable by voice, manual UI, or the Neuro SAN agent (`website_apply_access_profile`).
- **Live Peer Voice-Readiness Auditor:** Fetches `agent-manifest.json`, `.network.json`, and `bridge/agent-manifest.json` over HTTPS (fail-closed on CORS/HTTP errors, zero fabricated results) and scores sites `0–100` across 6 plain-language, bridge, safety, and BYOK checks.
- **Spoken Consent & `sly_data` Privacy Gate Lab:** Strips emails, phone numbers, API keys, card runs, and browser-local `sly_data` notes before previewing outbound peer calls, generating a verifiable SHA-256 privacy receipt.
- **Peer-Callable Action Bridge:** Shares three pure read-only tools (`list_access_profiles`, `audit_voice_readiness`, `format_for_speech`) with any Open Agentic Web site via `bridge/action-bridge.html`, and links to **Deadline Desk** and **Bounty Desk** under a closed peer policy.

### How we built it
VoiceLoom uses zero-dependency ES modules (`core/`, `page-app.js`, `voice-engine.js`, `site-actions.js`, `bridge/bridge-actions.js`) paired with Cognizant's official `agentify-website` browser runtime (`runtime/` unchanged) and compiled with `build_network.mjs` from `voiceloom.hocon` + `agent-manifest.json`. All 28 automated tests (unit, real `runAgent` + `ScriptedModel` tool execution, and MVP Profile 0.3 conformance) pass on Node 24.

### Challenges we ran into
- Keeping browser-local `sly_data` strictly isolated while letting users verify outbound redaction and enforcing the 140-character consent preview boundary.
- Tuning voice-command matching so natural questions passed to the assistant never accidentally trigger profile changes, while short spoken commands work reliably even with imperfect speech-to-text transcripts.

### Accomplishments that we're proud of
- Zero-API-key immediate usability for all core accessibility, auditing, and speech tools, plus full BYOK Neuro SAN multi-agent + CRUSE support.
- Real headless Chrome verification across `Standard`, `Motor Friendly`, and `High Contrast AAA` modes with 0 console errors and 100/100 live peer audit of Deadline Desk.

### What's next
- Adding multi-language Web Speech recognition profiles (Vietnamese, Japanese, Spanish) and exporting community voice-readiness badges for Open Agentic Web directories.

---

## 2. Ready-to-Upload Demo Video (`docs/voiceloom-demo.mp4`)

A narrated 66.5-second 1280x720 HD MP4 walkthrough is already generated at `docs/voiceloom-demo.mp4` (`2.1 MB`, under the 2-minute limit) directly from the live deployed site. You can upload `docs/voiceloom-demo.mp4` straight to YouTube without recording manually, or re-record using this script:

- **0:00 – 0:15 (Intro & Zero-Key Studio):** Open `https://linhnguyen-gt.github.io/voiceloom/`. Show the sticky Voice & Single-Switch Command Bar and explain that VoiceLoom runs as an Open Agentic Web MVP Profile 0.3 site with zero backend.
- **0:15 – 0:35 (Live Adaptive UI & Single-Switch Scan):** Type or speak `"motor friendly"` in the command bar -> show buttons expanding to 72px targets and Single-Switch Scan highlighting controls. Then click **High Contrast AAA** to show instant 7:1+ contrast adaptation. Return to **Standard**.
- **0:35 – 0:55 (Live Peer Voice-Readiness Auditor):** Click **Audit Deadline Desk** -> show the live CORS fetch scoring `100/100 (A)` across 6 checks, then click **Read Summary Aloud** to demonstrate speech-first playback.
- **0:55 – 1:15 (Speech Simplifier & `sly_data` Privacy Gate):** Click **Format & Speak Aloud** on the markdown/URL snippet. Then click **Preview & Guard Request** in Section 3 to show `[REDACTED:SLY_EMAIL]`, `[REDACTED:SLY_PHONE]`, and `[REDACTED:SLY_APIKEY]` stripped before peer consent with a SHA-256 receipt.
- **1:15 – 1:30 (Open Agentic Web Runtime & Bridge):** Scroll to Section 5 showing the mounted Neuro SAN assistant, BYOK model settings, connected `website_*` tools, and linked partner networks (`Deadline Desk` & `Bounty Desk`), plus `agent-manifest.json` and `bridge/agent-manifest.json` links in the footer.

---

## 3. Optional PR Snippet for `cognizant-ai-labs/agentic-web`

If you want VoiceLoom listed in `docs/agentic_websites.md` (not opened automatically—submit only when you decide):

```markdown
|https://linhnguyen-gt.github.io/voiceloom/|VoiceLoom|Voice-first accessibility studio and Open Agentic Web voice-readiness auditor: adapts page layout for motor/contrast/calm needs, simplifies dense replies for speech, runs single-switch scanning, and guards local sly_data before peer calls. Callable by peers: shares three read-only accessibility actions.|linhnguyen-gt|[Link](https://linhnguyen-gt.github.io/voiceloom/voiceloom.network.json)|
```

---

## 4. Final Human Submission Checklist

1. Open [https://cognizant-agenticweb.devpost.com/](https://cognizant-agenticweb.devpost.com/) and sign in / click **Join Hackathon**.
2. Verify the official rules page confirms eligibility for your region and tax details.
3. Record the 90-second screen walkthrough above (unlisted or public YouTube video, under 2 minutes).
4. Paste the fields from Section 1 into the Devpost submission form, attach screenshots from `docs/screenshots/`, add the YouTube video link, and submit before **January 11, 2027**.
