# Mind Reader Lab

Use a laptop as the projector and a phone as the remote for **AI Isn’t a Mind Reader**. This branch runs a standalone Node 24 rehearsal server. No install or site deployment is needed.

## Start with a phone

Connect the laptop and phones to the same trusted private Wi-Fi. From the repository root on the `mind-reader-lab` branch, run

```sh
node workshop/mind-reader-lab/server.mjs --wifi
```

The server finds a single private IPv4 address. If you have multiple adapters or a VPN, specify the Wi-Fi address, for example `LAB_LAN_IP=192.168.1.23 node workshop/mind-reader-lab/server.mjs`. You can also put `LAB_LAN_IP=192.168.1.23` in `workshop/mind-reader-lab/.env.local`. An explicit address enables network access even without the flag.

1. Before sharing your screen, open [Facilitator](http://127.0.0.1:3210/facilitator) on the laptop. Enter the facilitator key printed in the terminal.
2. Choose **Pair phone** and scan the private QR with your own phone. It works once for two minutes. The laptop should confirm **Phone paired**. Pairing another phone replaces the previous one. Use **Disconnect phone** to revoke access. The remote expires after two hours or a server restart.
3. Choose **Open projector** and enter the separate projector key. Share **only the projector window**. Keep the terminal and facilitator view private. The projector starts blank.
4. On the phone, optionally check **Review new observations before posting**, then tap **Open submissions**. The audience QR opens the form with a join code filled in. The invitation lasts 75 minutes. Closing and reopening issues a new code.
5. Tap **Wall**. People can share an observation alone or choose **Compare answers** to add a task and two outputs. Observations are limited to 180 characters. Each answer can be up to 3,200 characters. Consent is required.

## Run the discussion

- **Join** shows the large audience QR and live contribution count. **Wall** displays up to four handwritten notes at once. More notes rotate every 12 seconds. Match the number on a note to the same number on the remote.
- Observations post automatically by default. Use **Hide from wall** or **Post to wall** at any time. Review mode holds new observations until you post them. Changing the setting leaves earlier decisions intact.
- Tap **Examples** to filter out standalone observations. **Preview** opens both answers privately. **Show example** puts the answers side by side on the projector. Use the arrows to page through long answers. **Reveal observation** shows the contributor’s note beneath the answers, independently of its wall status. Tap **Back to wall** to return. The audience QR stays up while submissions are open.
- **Blank** hides everything while leaving submissions unchanged. **Close submissions** stops intake and removes the invitation. You can still discuss existing examples.
- The laptop can also load a fictional example or remove a contribution. **Clear session data** deletes the queue, closes submissions, disconnects the phone, resets review mode and blanks the projector. Otherwise the queue and wall selections survive a restart. Stop the server with Ctrl+C.

## Rehearsal and limits

Use fictional data. The local network listener uses HTTP. There is no public or cellular access. The facilitator and projector stay on the laptop. A paired phone can read submissions, moderate the wall and control the show. It cannot erase the queue or pair another phone. Test with a second device before a session because some venues block connections between devices.

For a laptop-only rehearsal, omit `--wifi` and leave `LAB_LAN_IP` unset. Use the facilitator's join link on that computer. For an offline fallback use **Load fictional example**, then **Show example**. The fictional example follows the same wall rules as a contribution.

Run the isolated tests with `node --test workshop/mind-reader-lab/lab.test.mjs`. They use a temporary database on loopback. To check the network setup, pair the phone, submit a fictional example from a different browser via the audience QR, and confirm that the example stays private until shown. Confirm **Disconnect phone** returns the remote to the pairing instructions.

The QR encoder is the MIT-licensed [Project Nayuki v1.8.0 ES6 release](https://github.com/nayuki/QR-Code-generator/releases/tag/v1.8.0), bundled locally with an ES module export.
