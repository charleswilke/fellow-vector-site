# Mind Reader Lab

Use a laptop as the projector and a phone as the remote for **AI Isn’t a Mind Reader**. The hosted version runs at [fellowvector.com/lab](https://fellowvector.com/lab). A standalone Node 24 version also runs on private Wi-Fi without an install or deployment.

## Host a workshop online

1. Open the [facilitator](https://fellowvector.com/lab/facilitator) and sign in with the facilitator key. Choose **Pair phone** and scan that QR privately. The remote works over cellular or Wi-Fi.
2. Choose **Open projector** and use the separate projector key. Share only the [projector window](https://fellowvector.com/lab/projector). Both staff sign-ins expire after eight hours or when their keys are rotated and redeployed.
3. Choose **Open room** and have attendees scan the displayed ticket. Anyone typing the URL can use the workshop word. After five wrong attempts the host can choose **Show word for 30s** to allow another set of attempts. QR entry stays available.
4. Written contributions start in private review. Voting is live. **End room** revokes attendee access. **Clear session data** deletes saved material and unpairs the phone. Clear between groups to keep earlier observations off the next wall.

The hosted lab has one room for the site. It keeps the queue, votes and room controls in Neon Postgres. Each Vercel environment uses a separate schema. The local SQLite rehearsal stays independent.

## Hosted configuration

Vercel rewrites `/lab` and its subpaths to `api/lab.js`. Connect a Neon database with prefix `LAB` for `LAB_DATABASE_URL`. Configure `LAB_FACILITATOR_KEY` and `LAB_PROJECTOR_KEY` as independent, random Vercel secrets of at least 24 characters in each environment. Keep copies securely outside the repository. Use separate keys for preview and production. Redeploy after rotating either key.

The first request initializes the schema. The production origin is `https://fellowvector.com`. The preview uses its Vercel deployment URL, subject to Vercel's preview protection. The hosted app requires no connection to the local server.

## Start a local rehearsal with a phone

Connect the laptop and phones to the same trusted private Wi-Fi. From the repository root, run

```sh
npm run lab
```

The server finds a single private IPv4 address. If you have multiple adapters or a VPN, specify the Wi-Fi address, for example `LAB_LAN_IP=192.168.1.23 node workshop/mind-reader-lab/server.mjs`. You can also put `LAB_LAN_IP=192.168.1.23` in `workshop/mind-reader-lab/.env.local`. An explicit address enables network access even without the flag.

1. Before sharing your screen, open [Facilitator](http://127.0.0.1:3210/facilitator) on the laptop. Enter the facilitator key printed in the terminal.
2. Choose **Pair phone** and scan the private QR with your own phone. It works once for two minutes. The laptop should confirm **Phone paired**. Pairing another phone replaces the previous one. Use **Disconnect phone** to revoke access. The remote expires after two hours or a server restart.
3. Choose **Open projector** and enter the separate projector key. Share **only the projector window**. Keep the terminal and facilitator view private. The projector starts blank.
4. Optionally check **Review new observations before posting**, then tap **Open room**. Ask attendees to scan once and keep that browser tab open. If someone types the displayed `/lab` address, give them the **Workshop word** on your remote or tap **Show word for 30s** to display it briefly.
5. Tap **Launch a question**, preview the choices, then tap **Launch question**. Joined phones and the projector update automatically. People joining late see the current question.

## Manage the room

- **Lock room** hides the QR and blocks new arrivals. Everyone already in can keep participating. **Unlock room** issues a fresh QR and word. The QR rotates every two minutes with 20 seconds of overlap for scans in progress. Five wrong words in one minute pause word entry for the room. Scanning still works.
- **Pause submissions** stops votes, notes and examples without removing anyone. Resume to continue. The connected count tracks browsers seen in the last 20 seconds. A sleeping phone can drop from the count and return with its pass.
- **End room** stops the live question and revokes browser passes. Stored contributions and results stay available until cleared. The room also ends after 75 minutes or a restart. With the server running and no room open, `/lab` shows a standby page and waits for the next session.

## Run the locksmith demo

Choose **Start demo** on the facilitator or paired phone. Share only the projector. The demo works with the room closed, and the controls show private discussion cues. Use **Next** and **Back** at your own pace. Nothing advances on a timer.

With the room open, **Open A/B vote** is available at steps 2 and 4. Opening a vote ends any previous question. People choose one of the two passages on their phones and tap **Cast my vote**. They can change their vote until you close it. The remote shows the number of responses. Tap **Close vote & show results** to show the final counts beside each passage before advancing. Either vote can be skipped for a show of hands.

1. **Steps 1–3** introduce the fictional Papillion locksmith. Show the bare-bones request and then the downpour story. At step 2, open the vote to replace the prompt and response with the two complete introductions, **A · Bare-bones** and **B · Rainstorm**. After closing, ask what swayed the vote. Tap **Next** and let “Context matters” sit for a moment.
2. **Step 4** shows just the final sentences of two recorded ChatGPT drafts. Open a fresh vote on **Version A** and **Version B**. After closing, ask what people think changed in the prompt.
3. Choose **Show shared prompt** when you’re ready for **step 5**. Tap **Reveal bakery** for **step 6** to uncover the paragraph that came before B. Ask whether admiring a website counts as asking for its tone.
4. **Steps 7–9** return to the same excerpts with highlights, show the recorded counts, then pair an excerpt from a separate draft with ChatGPT’s comment on it. The bars count drafts, independent of any audience votes.
5. **Step 10** asks “Would you have noticed?” Invite participants to name a detail they added on purpose, one they mentioned in passing, and a choice AI made for them.

**Blank**, **Wall**, **Join**, polls and examples can interrupt the demo. Choose **Resume demo** to return to the same step. **Back** restores each comparison with its own results. **Finish demo** closes any open A/B vote, clears the bookmark and shows the join screen if the room is open, otherwise a blank screen. Other live questions and contributions stay intact. Both tallies remain in **Previous results**.

### What the bakery test measured

[The recorded prompts and drafts](./bakery-trials.json) came from 20 fresh, unpersonalized temporary ChatGPT chats with Latest and Medium selected. Each round shuffled five prompts with the bakery paragraph and five without. The second round also requested two specific examples. A and B are the endings from trials 17 and 20. The later comment and homepage excerpt both come from trial 10.

| Drafts using “neighbor,” “neighbors,” or “neighborly” | Without bakery | With bakery |
| --- | --- | --- |
| Original request | 1/5 | 4/5 |
| Two examples requested | 0/5 | 5/5 |
| Combined | 1/10 | 9/10 |

The lab counts each draft once, including its headline and excluding chat comments. We noticed the wording during the first round, before checking the prompt labels. This small exploratory test illustrates a possible influence. Trial 1 used “neighbors” without the bakery. The demo runs locally from the saved text and makes no AI requests.

## Run the polls

| Moment | Question | Response |
| --- | --- | --- |
| Opening | How often does AI give you something you can use? | Pick one |
| Locksmith demo | Which intro would you put on the locksmith’s website? | Pick one |
| Your experiment | What changed when you added context? | Pick any |
| Closing | What will you do differently next time you use AI? | Pick any |

**Next question** previews the following preset. Pick any other question from the menu or choose **Write my own**. Enter a prompt of up to 96 characters and 2–8 distinct choices of up to 38 characters each, one per line. Launching starts a fresh tally and ends voting on the previous question. **End question** stops voting and keeps the audience connected. Keep the room open between questions.

Attendees choose an answer and tap **Share my reaction**. No typing or AI account is required. A browser cookie lets them change their answer without increasing the response count. Separate browsers count separately. Percentages use the number of responses as the denominator, so totals can exceed 100% on multi-select questions.

**Results** returns to the latest chart from an example, the wall or the join screen. It shows up to two approved notes for that question at a time. **Previous results** can show an earlier chart while the current question stays live on phones. Responses and notes are stored separately. The projector gets aggregate counts and published notes.

**Add a note** and **Share an example** are optional. People can paste short excerpts, leave the task label blank and skip the note when sharing an example. Notes allow 180 characters and each answer allows 3,200. Sharing text requires consent. If the next question arrives mid-draft, the form stays below the new question and keeps the original question attached.

## Run the discussion

- **Join** shows the large audience QR and connected browser count. **Wall** displays up to four handwritten notes at once. More notes rotate every 12 seconds. Match the number on a note to the same number on the remote.
- In local rehearsals, observations post automatically by default. Use **Hide from wall** or **Post to wall** at any time. Review mode holds new observations until you post them. Changing the setting leaves earlier decisions intact.
- Tap **Examples** to filter out standalone observations. **Preview** opens both answers privately. **Show example** puts the answers side by side on the projector. Use the arrows to page through long answers. **Reveal observation** shows the contributor’s note beneath the answers, independently of its wall status. Tap **Wall** or **Results** to return. The audience QR stays up while joining is unlocked.
- **Blank** hides everything while leaving submissions unchanged. **End room** stops intake and removes the invitation. You can still discuss existing examples.
- The laptop can also load a fictional example or remove a contribution. **Clear session data** deletes the queue, questions and reactions, closes submissions, disconnects the phone, resets review mode and blanks the projector. The queue, wall selections and past results survive a restart until cleared. Stop the server with Ctrl+C.

## Local rehearsal and limits

Use fictional data. The local network listener uses HTTP. The default setup has no public or cellular access. The facilitator and projector stay on the laptop. A paired phone can read submissions, moderate the wall and control the show. It cannot erase the queue or pair another phone. Test with a second device before a session because some venues block connections between devices.

For a laptop-only rehearsal, omit `--wifi` and leave `LAB_LAN_IP` unset. Use the facilitator's join link on that computer. For an offline fallback use **Load fictional example**, then **Show example**. The fictional example follows the same wall rules as a contribution.

Run the isolated tests with `node --test workshop/mind-reader-lab/lab.test.mjs`. They use a temporary database on loopback. To check the network setup, pair the phone, join from a different browser via the audience QR and launch two questions in a row. Check the same browser gets both. Submit a fictional example and confirm that the comparison stays private until shown. Confirm **Disconnect phone** returns the remote to the pairing instructions.

## Optional reverse proxy for a standalone server

The Vercel version above already handles the public address. This optional listener applies only to the standalone server. For an HTTPS integration, route only `/lab` and `/lab/*` to the dedicated loopback listener at `127.0.0.1:3211` through a trusted reverse proxy. Preserve the path, query, browser Origin and cookies. Set the upstream Host to `127.0.0.1:3211`, bypass caching, and keep the staff and pairing listener on port 3210 private.

Set `LAB_PUBLIC_ORIGIN=https://fellowvector.com` only when that route is available. This enables the attendee listener and changes the projected link and QR. Adjust `LAB_PUBLIC_PORT` if needed. The word is a convenience for a supervised room. Keep testing private and use fictional data.

The QR encoder is the MIT-licensed [Project Nayuki v1.8.0 ES6 release](https://github.com/nayuki/QR-Code-generator/releases/tag/v1.8.0), bundled locally with an ES module export.
