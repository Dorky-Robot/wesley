// "Look here": where a friend watching my game or lesson has pointed. Drawn
// straight onto the activity, so I see it and so does everyone else watching.

interface Ping { x: number; y: number; name: string; age: number }

const pings: Ping[] = [];
const LIFE = 2.6;

/** for the proof: what is pointed at right now */
export const pingList = (): Array<{ x: number; y: number; name: string }> => pings.map((p) => ({ x: p.x, y: p.y, name: p.name }));

export function addPing(x: number, y: number, name: string): void {
  pings.push({ x, y, name, age: 0 });
  if (pings.length > 8) pings.shift();
}

/** x and y are fractions of the picture; called after the activity has drawn its frame */
export function drawPings(g: CanvasRenderingContext2D, w: number, h: number, dt: number): void {
  for (let i = pings.length - 1; i >= 0; i--) {
    const p = pings[i]!;
    p.age += dt;
    if (p.age > LIFE) {
      pings.splice(i, 1);
      continue;
    }
    const x = p.x * w;
    const y = p.y * h;
    const fade = Math.min(1, (LIFE - p.age) / 0.6);
    const r = Math.min(w, h) * 0.05 * (1 + 0.35 * Math.sin(p.age * 9));
    g.save();
    g.globalAlpha = fade;
    g.lineWidth = 5;
    g.strokeStyle = "#ff4fa3";
    g.shadowColor = "#ff4fa3";
    g.shadowBlur = 16;
    g.beginPath();
    g.arc(x, y, r, 0, Math.PI * 2);
    g.stroke();
    g.shadowBlur = 0;
    g.font = `800 ${Math.max(13, Math.min(w, h) * 0.034)}px ui-rounded, "SF Pro Rounded", "Trebuchet MS", system-ui, sans-serif`;
    g.textAlign = "center";
    g.textBaseline = "bottom";
    const label = `${p.name}: here!`;
    const tw = g.measureText(label).width + 16;
    const ty = Math.max(30, y - r - 8);
    g.fillStyle = "rgba(8,12,24,0.88)";
    g.beginPath();
    g.roundRect(x - tw / 2, ty - 24, tw, 28, 8);
    g.fill();
    g.fillStyle = "#ffd3ea";
    g.fillText(label, x, ty);
    g.restore();
  }
}
