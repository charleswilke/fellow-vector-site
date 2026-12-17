# Mind Reader Lab: build brief

A companion for Fellow Vector’s 60-minute **AI Isn’t a Mind Reader** workshop. Start with the guided Papillion locksmith example, then have people try a bare-bones prompt and a context-rich version on a task of their own. The lab puts the two answers side by side so the room can see which detail made a difference and what the AI still couldn’t know.

## Build tonight

- Keep the lab in a standalone `workshop/mind-reader-lab/` folder, outside Astro’s `src/` and `public/`. Don’t change the marketing site, its navigation, dependencies, or deployment. This branch is excluded from Vercel’s Git deployments.
- Start with Node 24, a small HTTP server, plain HTML/CSS/JS, and SQLite via `node:sqlite`. Run locally, bind to loopback by default, and gitignore the database and local config. Document a single startup command and the local URLs. Keep this first pass local and use fictional examples.
- Text pasting only. Participants run prompts in ChatGPT or Claude themselves; the lab doesn't call an AI provider, require an attendee account, or accept files. Borrow Fellow Vector’s amber-terminal palette, but favor large, readable type over CRT effects.

## Three views

| View | What it needs |
| --- | --- |
| **Submit** `/join` | Phone-first form: short task label, **Bare-bones output**, **Context-rich output**, optional **What changed?** No names. Remind people to remove personal and confidential details, and require a checkbox agreeing that their example may be discussed and shown. Confirm receipt without revealing the queue. |
| **Facilitator** `/facilitator` | A private queue. Preview both answers, then explicitly **Show on projector**, **Clear projector**, or **Remove example**. Selecting an entry for review must not put it on screen. Include **Load fictional example** for rehearsal. |
| **Projector** `/projector` | Separate tab/window, with two large labeled columns and no facilitator controls. Blank at startup; show a QR code and short join URL when attendee access is ready. When the facilitator chooses an entry, show only that pair. Poll every 2–3 seconds to start; clear the display on request and don’t leave old text up if the connection drops. |

## Data and access

Store an entry ID, task label, both outputs, optional observation, and creation time. Store the currently displayed entry separately. Render submissions as plain text, cap field and request sizes, and use parameterized queries. Keep answers out of logs. Include a way for the facilitator to close submissions and clear the session’s data after rehearsal or the workshop.

Before enabling attendee access, enforce roles **on the server**: the attendee link should allow submissions during an open session but never let people read the queue, publish, or delete examples. Use a time-limited join link or code; keep the facilitator behind separate authentication and the projector behind its own read-only access. Test cross-device access with fictional data before using real submissions. Don’t make the current private prototype public to test this.

## First rehearsal

1. Open the submission form and projector in separate windows. Submit a fictional pair on one device; confirm it appears in the queue but not on the projector.
2. Preview it, then show it. Confirm both answers appear side by side; clear the projector without deleting the pair. Reload both views and check they agree. Verify a second entry cannot replace the selected pair on its own.
3. Check the form on a phone, including consent and long text. Before any shared rehearsal, verify the attendee link cannot read the queue or call facilitator actions. Keep a saved fictional pair to project if Wi-Fi fails.

**Starter pair:** Ask for a short homepage intro for a locksmith in Papillion, Nebraska. Run the same request in a fresh chat with one added detail: the owner remembers being locked out in a downpour as a kid, and that’s why helping people get back inside matters. Close with: *What did you know all along that the AI had no way of knowing?*
