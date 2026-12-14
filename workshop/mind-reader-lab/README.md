# Mind Reader Lab

A local companion for Fellow Vector’s **AI Isn’t a Mind Reader** workshop.

## Start a rehearsal

Run this command from the repository root with Node.js 24.

```sh
node workshop/mind-reader-lab/server.mjs
```

- [Facilitator](http://127.0.0.1:3210/facilitator) signs in with the facilitator access key printed in the terminal.
- [Projector](http://127.0.0.1:3210/projector) signs in with its own access key. Open it in a separate window and move it to the projector.
- [Join](http://127.0.0.1:3210/join) accepts a join code after the facilitator opens submissions. In a loopback rehearsal, use the facilitator’s join link or copy the code into the form on the same computer.

Submissions start closed. Opening them issues an eight-digit code for 75 minutes. Closing and reopening issues a fresh code. The projector starts blank each time the server starts. The queue survives a restart until you clear session data.

## Rehearse the workshop flow

1. Open submissions and submit a fictional comparison through Join. Verify the receipt, then find the pair in the private queue.
2. Select the pair to preview it. Use **Show on projector** to display it, then use **Clear projector** to take it down. Reload both views during the rehearsal. The same pair should stay on display until you clear it or remove it.
3. Keep a fictional pair ready using **Load fictional example**. Try asking for a short homepage intro for a locksmith in Papillion, Nebraska. In a fresh chat, add that the owner remembers being locked out in a downpour as a kid and that’s why helping people get back inside matters. Ask the room, *What did you know all along that the AI had no way of knowing?*
4. Use **Clear session data** when you finish. This closes submissions, clears the projector, and deletes all queued pairs from the local SQLite database.

## Rehearse with a phone

Put the facilitator computer and phone on the same private Wi-Fi. Find the computer’s private IPv4 address in its network settings. Use it when creating `workshop/mind-reader-lab/.env.local`.

```dotenv
LAB_LAN_IP=192.168.1.23
```

Restart using the same startup command. The terminal prints the attendee URL. Open submissions to show that URL, the current code, and a QR on the projector. The QR and code stay visible while an example is being shown. Scan the QR from a phone and submit a fictional pair. Confirm that the phone can submit but cannot open the facilitator or projector views. Close submissions and confirm the previous invitation stops working.

Use fictional data for this prototype. The optional attendee listener uses HTTP on the configured private interface. The two staff views stay on loopback. The database and local configuration are ignored by Git. Keep a saved fictional pair available for the workshop if the venue Wi-Fi cannot connect devices to one another.

The QR encoder is the MIT-licensed [Project Nayuki v1.8.0 ES6 release](https://github.com/nayuki/QR-Code-generator/releases/tag/v1.8.0), bundled locally with an ES module export. No install step is needed.
