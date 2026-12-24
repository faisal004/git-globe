/** Clockwise from twelve, in radians, for the viewer's own time. The second hand ticks; the others creep. */
export function handAngles(time: Date) {
  const second = time.getSeconds();
  const minute = time.getMinutes() + second / 60;
  const hour = (time.getHours() % 12) + minute / 60;
  const full = Math.PI * 2;
  return { hour: (hour / 12) * full, minute: (minute / 60) * full, second: (second / 60) * full };
}
