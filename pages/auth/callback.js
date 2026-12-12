/* PrintLoop · the OAuth hop.
   Google was told to come back to this host (OAUTH_REDIRECT on the worker), because the consent screen prints the
   redirect URI's host whenever the app's brand is unverified — and a brand cannot be verified without a domain you
   own. Forwarding the query string unchanged keeps the exchange, the single-use state and the PKCE verifier exactly
   where they were: on the worker that holds the client secret. Nothing here reads the code. */
(function () {
  var api = (window.PL && window.PL.API) || "";
  var tip = document.getElementById("tip");
  // config.js sets window.PL.API. If it did not load, say which file is missing — "not configured" sent the owner
  // looking at the worker when the fault was a <script> tag on this page.
  if (!api) { if (tip) tip.textContent = "config.js did not load, so there is nowhere to send this sign-in."; return }
  // the error Google sends back (?error=access_denied) has to travel too, or a cancelled sign-in looks like a hang
  location.replace(api.replace(/\/$/, "") + "/api/auth/google/callback" + location.search);
})();
