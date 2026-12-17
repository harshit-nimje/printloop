/* PrintLoop · the boot screen's tips.
   Same code, same position in the document — it reads #boot-tip, so it cannot move to <head>. It is its own file
   only so the CSP does not have to allow inline scripts. */
/* tips, and a way out if the app never arrives: a spinner that lies is worse than one that admits it */
(function(){
  var t=document.getElementById("boot-tip"), i=0, id=0;
  var stuck=0, tips=["Tip: +1 a print before the runner leaves.",
            "Tip: two-side saves a sheet and a rupee.",
            "Tip: the UPI note carries the bill, so an edited amount shows both numbers.",
            "Tip: long-press a card for the full details.",
            "Tip: the shop PC prints the whole run in one go.",
            "Tip: your file is only visible to your class.",
            "Tip: carrying a print earns nothing now — you just pay the xerox."];
  setTimeout(function(){
    if(window.plBootDone) return; // the app beat the first tip: nothing left to rotate
    t.textContent=tips[0]; i=1;
    id=setInterval(function(){ t.textContent=tips[i++%tips.length] },1900);
    window.plBootTipStop=function(){ clearInterval(id) };
  },1300);
  setTimeout(function(){ if(!window.plBootDone && !stuck) t.textContent="Still loading… this connection is slow. Hang on." },12000);
  /* 7.34.0 — the trap at the other end. If app.js never runs (a module 404 against a shell cached from an older
     deploy, a connection that dies mid-load) nothing ever sets plBootDone, and the bar sat at 88% with no way out.
     Nine seconds is past every honest path: after that the screen stops pretending and offers the one thing that
     fixes it — a reload, which fetches the current shell. */
  setTimeout(function(){
    if(window.plBootDone) return;
    var b=document.getElementById("boot"); if(!b) return;
    stuck=1; clearInterval(id);   // the tips must not talk over the way out
    b.setAttribute("data-stuck","1"); b.style.cursor="pointer";
    if(t) t.textContent="This is taking too long · tap to reload";
    b.addEventListener("click",function(){ location.reload() },{once:true});
  },9000);
})();
