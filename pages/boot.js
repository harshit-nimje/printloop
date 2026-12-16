/* PrintLoop · first paint.
   These two blocks were inline in index.html, which is why the CSP had to allow 'unsafe-inline' for scripts —
   a backstop that stops nothing. They are a classic blocking script in <head> now, so they still run before the
   stylesheet paints and before app.js, and script-src can be 'self' alone.
   Keep them in this order: the look class first (glass.css is appended from it), then the theme and wallpaper. */
try{var R=document.documentElement,q=/[?&]lg=([01])/.exec(location.search);if(q)localStorage.setItem("pl-lg",q[1]);var q2=/[?&]lite=([01])/.exec(location.search);if(q2)localStorage.setItem("pl-lite",q2[1]);var LI=localStorage.getItem("pl-lite")==="1",G=localStorage.getItem("pl-lg")==="1"&&!LI;if(LI){localStorage.removeItem("pl-lg");R.classList.add("lite")}if(G){R.classList.add("lg");var l=document.createElement("link");l.rel="stylesheet";l.href="glass.css?v="+((new URL(document.currentScript.src,location.href)).searchParams.get("v")||"");document.head.appendChild(l)}if(localStorage.getItem("pl-hr")==="1")R.classList.add("hr")}catch(_){}

try{var d=document.documentElement,t=localStorage.getItem("pl-t");if(t)d.dataset.theme=t;if(localStorage.getItem("pl-amoled"))d.classList.add("amoled");var w=localStorage.getItem("pl-wall"),u="";if(w){if(w.indexOf("u:")===0){try{var L=JSON.parse(localStorage.getItem("pl-wall-own")||"[]"),f=L.filter(function(x){return "u:"+x.id===w})[0];u=f&&f.d||""}catch(_){}}else if(w==="own"){u=localStorage.getItem("pl-wall-own")||""}else if(/^\w+$/.test(w)){u="wall/"+w+".jpg"}if(u){d.classList.add("wall");d.style.setProperty("--wall",'url("'+u+'")')}var wa=parseFloat(localStorage.getItem("pl-wall-a"));if(isFinite(wa))d.style.setProperty("--wall-a",String(Math.min(1,Math.max(.25,wa))))}if(/Android/i.test(navigator.userAgent)){d.classList.add("md");var c=localStorage.getItem("pl-seed");if(c)d.style.setProperty("--seed",c)}}catch(_){}

/* The stylesheet is not render-blocking: it arrives with media="print" and is flipped to "all" here, which is what
   used to be an onload= attribute on the link. An inline handler is an inline script, and script-src is 'self'
   alone now. `sheet` is checked first because a warm cache can load the sheet before this line runs. */
try {
  var css = document.getElementById("plcss");
  if (css) {
    var shown = function () { css.media = "all"; if (window.plCssReady) window.plCssReady() };
    if (css.sheet) shown(); else css.addEventListener("load", shown, { once: true });
  }
  /* 6.11.2 — the To-Do sheet rides with the shell now (see index.html), so it is applied before that tab can be
     tapped. Nothing waits on it: if it is slow the app is already on screen and the tab is not open yet. */
  var tcss = document.getElementById("todocss");
  if (tcss) {
    var tshow = function () { tcss.media = "all" };
    if (tcss.sheet) tshow(); else tcss.addEventListener("load", tshow, { once: true });
  }
} catch (_) { }
