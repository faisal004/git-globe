import { GROUND_Y, INNER_R, type City } from "./city";

/** The same city seen flat from the front, as an SVG for link previews. */
export function postcard(city: City) {
  const S = 50;
  const [cx, cy] = [260, 262];
  const px = (x: number) => cx + x * S;
  const py = (y: number) => cy - y * S;
  const ground = py(GROUND_Y);
  const rim = Math.sqrt(INNER_R ** 2 - GROUND_Y ** 2) * S;
  let art = "";

  for (const b of [...city.buildings].sort((p, q) => p.z - q.z)) {
    // Buildings further back sit a little higher and fade towards the sky.
    const lift = (3.6 - b.z) * 3.2;
    const [x, w, h] = [px(b.x) - (b.w * S) / 2, b.w * S, b.h * S];
    const y = ground - lift - h;
    const fade = 0.62 + ((b.z + 3.6) / 7.2) * 0.38;
    art += `<g opacity="${b.style === "frosted" ? fade * 0.75 : 1}"><rect x="${x}" y="${y}" width="${w}" height="${h + lift}" fill="${b.color}"/>`;
    art += `<rect x="${x}" y="${y}" width="${w}" height="${h + lift}" fill="#1c1c4a" opacity="${(1 - fade) * 0.9 + 0.12}"/>`;
    if (b.style === "spire") art += `<path d="M${x - 3} ${y}L${x + w / 2} ${y - 30}L${x + w + 3} ${y}z" fill="#2f6b5e"/>`;
    else if (b.style === "house") art += `<path d="M${x - 2} ${y}L${x + w / 2} ${y - 11}L${x + w + 2} ${y}z" fill="#f4f8ff"/>`;
    else art += `<rect x="${x - 1}" y="${y - 3}" width="${w + 2}" height="4" fill="#f4f8ff"/>`;
    if (b.style !== "frosted") {
      const cols = Math.max(2, Math.floor(w / 9));
      for (let row = 0; row * 11 + 14 < h; row++) {
        for (let col = 0; col < cols; col++) {
          if ((b.seed + row * 7 + col * 13 + row * col) % 5 < 2) continue;
          art += `<rect x="${x + (w / cols) * (col + 0.5) - 2}" y="${y + 7 + row * 11}" width="4" height="6" fill="#ffd58a"/>`;
        }
      }
    }
    art += "</g>";
  }
  let flakes = "";
  for (let i = 0; i < 90; i++) {
    const a = i * 2.39996;
    const r = Math.sqrt((i + 0.5) / 90) * 225;
    const y = cy + Math.sin(a) * r;
    if (y < ground) flakes += `<circle cx="${cx + Math.cos(a) * r}" cy="${y}" r="${1.6 + (i % 3) * 0.7}" fill="#fff" opacity=".85"/>`;
  }
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 520 580" width="520" height="580">
    <defs><linearGradient id="sky" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#2b2a66"/><stop offset=".72" stop-color="#e58a80"/></linearGradient><clipPath id="c"><circle cx="${cx}" cy="${cy}" r="244"/></clipPath></defs>
    <circle cx="${cx}" cy="${cy}" r="250" fill="url(#sky)"/>
    <g clip-path="url(#c)">${art}<ellipse cx="${cx}" cy="${ground + 10}" rx="${rim + 14}" ry="13" fill="#eef3fa"/><rect y="${ground + 10}" width="520" height="250" fill="#eef3fa"/>${flakes}</g>
    <circle cx="${cx}" cy="${cy}" r="248" fill="none" stroke="#a9c6e2" stroke-width="4" opacity=".7"/>
    <path d="M66 158A220 220 0 0 1 128 82" fill="none" stroke="#fff" stroke-width="16" stroke-linecap="round" opacity=".5"/>
    <path d="M52 392H468L484 470L500 560H20L36 470z" fill="#0d5450"/><rect x="46" y="386" width="428" height="12" rx="6" fill="#d9a441"/><rect x="14" y="554" width="492" height="16" rx="8" fill="#d9a441"/>
  </svg>`;
}
