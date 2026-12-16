# Self-hosting PrintLoop with Docker

The same `src/worker.js` that runs on Cloudflare, run by [Miniflare](https://github.com/cloudflare/workers-sdk/tree/main/packages/miniflare)
(the local Workers runtime) in one container. The database, the files and the live updates are kept in `./data`.
The app and the API share one port, so there is no API URL to set.

## Run it

```sh
cp .env.example .env      # set PUBLIC_URL and DESK_PIN at least
docker compose up -d --build
```

Open `http://localhost:7420`. The counter screen is `http://localhost:7420/desk.html`. The port is `PORT` in `.env`.

`compose.yml` publishes the port on this machine only (`127.0.0.1`). Other devices come in through a tunnel or
proxy, which is also where the https comes from. To open it to your network directly, drop `127.0.0.1:` from
`ports`.

To try it alone on your machine, put `DEV_OTP=1` in `.env` and a line like
`you@student.sfit.ac.in,SE-COMP-A,1` in `data/roster.csv`, then restart. The sign-in code then shows up in the
page instead of an email. It works only while `PUBLIC_URL` is a `localhost` address, and while it is on, anyone who
can reach the port can sign in as anyone: never leave it on with the port open to a network.

## What you need for real use

1. **HTTPS.** Installing the app, scanning QR codes and push notifications need it. A free way:
   `cloudflared tunnel --url http://localhost:7420` gives a public https address; put it in `PUBLIC_URL`, and set
   `TRUST_PROXY=1` so each visitor's own address (sent by the tunnel) is used for the rate limits.
2. **A way to sign in.** Either Google (an OAuth client of your own, redirect URI `PUBLIC_URL/auth/callback`)
   or an email sender (Brevo, Gmail or Mailjet). Emailed codes go only to addresses that already signed up or are
   in `data/roster.csv` (`email,class,batch` per line, loaded on every start).
3. **Optional:** VAPID keys for push (see `PUSH.md`) and TURN keys for Share across two networks. Without TURN,
   Share works only when both devices are on the same Wi-Fi.

## Backups and updates

Everything lives in `./data`. Stop the container, copy the folder. To update: `git pull`, then
`docker compose up -d --build`. Tables are created on start and the worker adds new columns itself.

## Limits

- The college is still SFIT: only `@student.sfit.ac.in` addresses can sign in.
- Without `TRUST_PROXY=1`, everyone coming through a tunnel or proxy counts as one address, so the rate limits
  (sign-in codes, desk PIN tries) are shared: ten wrong PINs from anyone lock the counter out for ten minutes.
  Set it only when the port is reachable through your proxy and nothing else, or a client can fake its address.
- One container, one machine. Fine for a college; not built to scale out.
