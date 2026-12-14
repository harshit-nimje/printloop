// One rate limiter for the worker and the To-Do room.
//
// A call is recorded only if it fits: a single INSERT ... SELECT that checks the count and writes in the same
// statement, so two requests at the same moment still cannot both slip under the cap, and a refused request
// writes nothing. The old shape (insert, then count) wrote a row for every refused request too, which made the
// limiter itself the cheapest way to burn D1's daily write allowance from an endpoint that needs no sign-in.
// Resolves true when the caller is OVER the limit.
export async function overLimit(env, k, max, win, now = Date.now()) {
  const r = await env.DB.prepare("INSERT INTO rl(k,ts) SELECT ?,? WHERE (SELECT COUNT(*) FROM rl WHERE k=? AND ts>?) < ?")
    .bind(k, now, k, now - win, max).run();
  return r.meta.changes === 0;
}
