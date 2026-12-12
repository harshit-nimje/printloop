/* PrintLoop · the OAuth hop.
   Google was told to come back to this host (OAUTH_REDIRECT on the worker), because the consent screen prints the
   redirect URI's host whenever the app's brand is unverified — and a brand cannot be verified without a domain you
   own. Forwarding the query string unchanged keeps the exchange, the single-use state and the PKCE verifier exactly
   where they were: on the worker that holds the client secret. Nothing here reads the code. */
(function () {
  var api = (window.PL && window.PL.API) || "";
  var tip = document.getElementById("tip");
  if (!api) { if (tip) tip.textContent = "Sign-in is not configured on this deployment."; return }
  // the error Google sends back (?error=access_denied) has to travel too, or a cancelled sign-in looks like a hang
  location.replace(api.replace(/\/$/, "") + "/api/auth/google/callback" + location.search);
})();
