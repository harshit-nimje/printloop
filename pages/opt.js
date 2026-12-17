// Optimistic writes: the screen moves on the tap, the request goes out behind it, and a refusal puts the
// old screen back with the reason. No DOM and no state in here, so node --test can hold it to that promise.
//
// Why this is safe on a phone on college wifi: the server is still the referee. Every guess here is
// corrected by the reply, and — for everyone else in the group — by the socket within 260 ms. A guess that
// loses the race is put back, and the reason is said out loud, which is the one thing a silent optimistic
// UI must never skip.

export function createWrites({ snap, put, paint, say, after, clone }) {
  const flying = new Set();
  let n = 0;
  const cp = clone || (v => (v == null ? v : structuredClone(v)));

  // true while any write is in the air: the caller holds its background refresh on this, so a refresh that
  // left before the tap cannot land after it and undo the guess on screen
  const busy = () => flying.size > 0;

  async function write(apply, send, label) {
    const before = cp(snap()), key = "w" + ++n;
    flying.add(key);
    try {
      apply();
      paint();
    } catch (_) { /* a bad apply must not lose the request */ }
    try {
      return await send();
    } catch (e) {
      // the refusal: old screen back first, then the reason. Never the other way round, or the toast points
      // at a screen that has already changed.
      // 7.28.0 — only when this write is the only one in the air. `before` is the screen from before THIS tap, so
      // putting it back while a second write is still outstanding also undoes that write's change — which the
      // server has already accepted. With a sibling in flight the snapshot is stale, so it is left alone and the
      // refresh `after()` asks for is the authority; it lands in about 260 ms plus a round trip.
      try { if (flying.size === 1) { put(before); paint() } } catch (_) { }
      const why = (e && e.message) || "Something went wrong";
      try { say(label ? `${label} — ${why}` : why) } catch (_) { }
      return null;
    } finally {
      flying.delete(key);
      try { if (after) after() } catch (_) { }
    }
  }

  return { write, busy };
}
