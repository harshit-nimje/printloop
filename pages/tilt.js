// The phone's tilt as a light. watchTilt(cb) calls cb(fx, fy), fractions 0..1 of the viewport, as the phone moves, so the
// glass engines can aim their specular highlight with it. A finger or mouse that moved in the last 1.5s keeps priority, and
// reduced motion turns it off. iPhones only send tilt after a tap that says yes: the first tap asks once.
const clamp = v => Math.max(0, Math.min(1, v));
export function watchTilt(cb) {
  if (!window.DeviceOrientationEvent || matchMedia("(prefers-reduced-motion: reduce)").matches) return () => { };
  let last = 0, sx = .5, sy = .25;
  const mark = () => { last = performance.now() };
  const onTilt = e => {
    if (e.gamma == null || e.beta == null || performance.now() - last < 1500) return;
    // leaning right slides the light left; held upright (beta about 60) it sits high, like a lamp overhead
    sx += (clamp(.5 - e.gamma / 60) - sx) * .25;
    sy += (clamp(.25 + (e.beta - 60) / 90) - sy) * .25;
    cb(sx, sy);
  };
  const ask = () => DeviceOrientationEvent.requestPermission().then(r => { if (r === "granted") addEventListener("deviceorientation", onTilt) }).catch(() => { });
  addEventListener("pointermove", mark, { passive: true });
  addEventListener("touchmove", mark, { passive: true });
  addEventListener("deviceorientation", onTilt);
  const needAsk = typeof DeviceOrientationEvent.requestPermission === "function";
  if (needAsk) addEventListener("click", ask, { once: true });
  return () => {
    removeEventListener("pointermove", mark); removeEventListener("touchmove", mark);
    removeEventListener("deviceorientation", onTilt); removeEventListener("click", ask);
  };
}
