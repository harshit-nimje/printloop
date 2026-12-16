/* PrintLoop · the boot screen's tips.
   Same code, same position in the document — it reads #boot-tip, so it cannot move to <head>. It is its own file
   only so the CSP does not have to allow inline scripts. */
/* tips, and a way out if the app never arrives: a spinner that lies is worse than one that admits it */
(function(){
  var t=document.getElementById("boot-tip"), i=0, id=0;
  var tips=["Tip: +1 a print before the runner leaves.",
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
  setTimeout(function(){ if(!window.plBootDone) t.textContent="Still loading… this connection is slow. Hang on." },12000);
})();
