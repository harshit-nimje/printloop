# Share — device to device files

The Share tab sends files straight from one device to another. It is **not** the shop flow: nothing is priced,
nothing is queued, and nothing is stored. The server hands out a six-digit code, relays the handshake, and then
gets out of the way — the bytes travel peer to peer.

## How it works

1. **Sender** taps Share → Send. `POST /api/share` mints a code (15 minutes, one per attempt, 30 an hour per
   account). The page shows it as digits and a QR.
2. **Receiver** either types the digits or scans the QR with the phone's own camera. The QR is a link,
   `https://printloop.pages.dev/#share=123456`, so scanning it opens the site on the Share page with the code
   already filled in — no in-app scanner needed, and it works from any camera app.
3. Both sides open a socket to the same room (`/ws/s`, room `s:<code>`). The sender offers a WebRTC data
   channel, the receiver answers, ICE candidates flow over the same socket.
4. Files go over the data channel in chunks. The receiver saves each one with a normal download.

The code is spent by the first receiver (`shares.used`), so exactly two devices are ever in the room.

## Why it costs nothing

The worker only carries JSON handshakes — an offer, an answer and a handful of ICE candidates. A 40 MB scan
never touches D1, KV or the worker's bandwidth. That is also why there is no storage limit to hit and no
cleanup job.

## TURN (needed on some networks)

STUN alone connects two devices on the same network or on friendly NATs. College wifi, mobile hotspots and
symmetric NAT will fail without a relay. The repo already supports Cloudflare's TURN service through
`/api/ice`:

```bash
npx wrangler secret put TURN_KEY_ID
npx wrangler secret put TURN_KEY_TOKEN
```

Without those two secrets the app falls back to STUN (`stun.cloudflare.com`, `stun.l.google.com`) and the
Share page says "the direct link failed" when a relay was needed. That message is the signal to set them.

## Limits

| | |
|---|---|
| One file | 100 MB |
| One session | 200 MB |
| Code lifetime | 15 minutes |
| Receivers | one |
| Resume | none — a dropped link means sending again |

## What the server can see

That a code was minted by an account, when, and whether a receiver joined. Not file names, not sizes, not
bytes. The same trust model as the shop pairing: the code is shown by the sender to someone standing next to
them.

## Checking it

```bash
node --test test/share.test.mjs
```

Six tests: who may mint, that a receiver needs no account, that the sender must own the code, that only one
receiver gets in, that an expired code is refused, and that a share code never collides with a shop code.
