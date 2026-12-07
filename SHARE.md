# Share — device to device files

The Share tab sends files straight from one device to another. It is **not** the shop flow: nothing is priced,
nothing is queued, and nothing is stored. The server hands out a six-digit code, relays the handshake, and then
gets out of the way — the bytes travel peer to peer.

## How it works

1. **Sender** taps Share → Send. `POST /api/share` mints a code (15 minutes, 30 an hour per account). The page
   shows it as digits and a QR, with a copy button.
2. **Receiver** either types the digits or scans the QR with the phone's own camera. The QR is a link,
   `https://printloop.pages.dev/#share=123456`, so scanning it opens the site on the Share page with the code
   already filled in — no in-app scanner needed, and it works from any camera app.
3. Both sides open a socket to the same room (`/ws/s`, room `s:<code>`). The sender offers a WebRTC data
   channel, the receiver answers, ICE candidates flow over the same socket.
4. Files go over the data channel in 16 KB chunks, framed as `meta → bytes → end`, and the receiver acks each
   one. The sender marks a file *received* only when that ack arrives. The receiver saves each file with a
   normal download, or shares them through the OS sheet.

The room holds exactly two sockets, so one receiver at a time. A receiver may open the same code up to
`SHARE_JOINS` (3) times, because a link that drops on a college network is not a reason to mint a new code.

## The engine

Both ends are phones on the same campus network, so the transfer is written to survive that rather than to
look simple:

| | |
|---|---|
| Chunks | 16 KB on the data channel (what every SCTP stack accepts); 64 KB over the relay |
| ICE | five STUN providers, one entry each, `iceCandidatePoolSize: 4`, `max-bundle`, end-of-candidates |
| Fallback | 9 s without a channel, or a failed connection after one ICE restart, switches to the relay |
| Backpressure | the pump waits for `bufferedamountlow` past 1 MB buffered instead of flooding the channel |
| Framing | `meta` (name, size, type) → binary chunks → `end`, so a short read is a failed file, not a corrupt one |
| Acks | the receiver acks every file; the sender says *sent* on the wire and *received* on the ack |
| Caps | the receiver refuses a file over 100 MB, and aborts the whole transfer past 200 MB — a sender does not get to decide how much memory this phone spends |
| Names | separators and control characters are stripped before a received name becomes a filename |
| Stop | cancels the pump, tells the other side, closes the channel |
| Re-offer | a second `peer` message never tears down a link that is already carrying a file |

## When the direct link cannot be made

STUN introduces two devices to each other. It cannot get through when **both** sides sit behind a symmetric
NAT, which is what a mobile carrier gives you: there is no port mapping to aim at, so there is nothing to punch.
No amount of STUN fixes that, and that is what TURN exists for.

Rather than make every transfer depend on a paid relay, the page has a second path that costs nothing: **the
worker's own socket**. The room that carried the handshake can carry bytes, because the Durable Object already
forwards every message from one socket to the other. So:

1. The sender offers a data channel and waits `RELAY_WAIT` (9 s) for it to open.
2. A connection that goes to `failed` gets one ICE restart first, because a NAT rebinding or a wifi blip
   usually recovers on the second try.
3. Still nothing? The sender sends `{t:"relay"}` and both ends switch to the socket. Same framing, same acks,
   same progress — just slower, and it works on any network.
4. The page says so: a **Relayed · slower** chip, and the receipt says the bytes went through the relay.

The relay is not free of cost, but it is not bandwidth: a Durable Object counts WebSocket messages as requests,
so a 40 MB file at 64 KB a message is ~640 requests. That is fractions of a paisa, against a TURN relay that
bills per gigabyte.

It is also not private in the same way. A direct transfer never touches the server; a relayed one passes
through it, one chunk at a time, forwarded and never stored. The pick screen says exactly that, and the chip
tells you which one you got.

## Backend

| Route | What it does | Limits |
|---|---|---|
| `POST /api/share` | mint a code, signed in only | 30/hour per account |
| `GET /api/share?code=` | `{ ok: true }` or `{ ok: false }`, nothing else | 3000/hour per IP |
| `GET /api/ice` | STUN always; a TURN credential only when the worker has a key | 300/hour per IP, TURN only |
| `/ws/s?code=&role=s` | the sender's socket; must be the account that minted the code | 12 failures / 5 min per code, 60 per IP |
| `/ws/s?code=&role=r` | the receiver's socket; no account needed, up to 3 joins per code | same |

Three things this deliberately does **not** say:

- **The GET returns one bit.** No expiry, no peer count, no difference between an unknown code, an expired one
  and a spent one. Anything more is an oracle for someone guessing six digits.
- **The code never reveals who is in the room.** The sender learns that a device connected, not who it is.
- **Nothing about the file.** Not the name, not the size, not a byte of it. The worker only carries the
  handshake: an offer, an answer and a handful of ICE candidates.

Expired rows are deleted by the hourly cron (`DELETE FROM shares WHERE exp < now`), so the table stays small.

## Why it costs nothing

The worker only carries JSON handshakes. A 40 MB scan never touches D1, KV or the worker's bandwidth. That is
also why there is no storage limit to hit and no cleanup job for file bytes.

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
| One file | 100 MB (both ends enforce it) |
| One session | 200 MB |
| Code lifetime | 15 minutes |
| Receivers | one at a time, three joins per code |
| Resume | none — a dropped link means sending again |

## What the server can see

That a code was minted by an account, when, and how many times a receiver joined. Not file names, not sizes,
not bytes. The same trust model as the shop pairing: the code is shown by the sender to someone standing next
to them.

## Checking it

```bash
node --test test/share.test.mjs
```

Seven tests: who may mint, that a receiver needs no account, that the sender must own the code, that a
receiver may rejoin while the code lives and not after three joins, that a spent code stops answering yes,
that an expired code is refused, and that a share code never collides with a shop code.
