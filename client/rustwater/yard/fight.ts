// A fight, and the Quiet that charges it. (docs/STORY.md: "Every time he uses an Art, the world
// stops ... In it come flashes: one tiny thing to see or do, about two seconds each ... How many he
// gets through before the Quiet ends is how strong the power comes out." Felix, 2026-11-29:
// "powering up mgiht be solving as many math problems or minipuzzles in a given about of time. in
// real life to the character this is a split second".)
//
// This is the nearer view he steps into when something stands in the road. It is the first and
// plainest version: one Art (the Hand), one kind of flash (two piles of stones: take the bigger),
// one Echo. He takes a turn, then it does. A wrong flash costs only its time; he cannot lose, only
// be knocked back and get up. The flashes get harder as he gets quicker and easier when he misses.

const el = <T extends HTMLElement>(id: string): T => document.getElementById(id) as T;
const wait = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms));

type Pile = { count: number; rows?: [number, number] };
type State = { phase: "choose" | "quiet" | "show"; left: Pile; right: Pile; got: number; echo: number; hearts: number; level: number };
const st: State = { phase: "show", left: { count: 1 }, right: { count: 2 }, got: 0, echo: 14, hearts: 5, level: 0 };

/** Two piles, one bigger. Early on the difference is plain; later it is one stone, and the piles come in rows. */
const deal = (): void => {
  const lv = st.level;
  const gap = Math.max(1, 4 - Math.floor(lv / 2));
  const small = 2 + Math.floor(Math.random() * (3 + Math.min(lv, 6)));
  const big = small + gap + (Math.random() < 0.3 ? 1 : 0);
  const pile = (n: number): Pile => {
    // from the fourth step on, some piles are laid in rows: three rows of four is read faster than twelve loose stones
    if (lv >= 3 && Math.random() < 0.6) for (const r of [2, 3, 4]) if (n % r === 0 && n / r >= 2 && n / r <= 6) return { count: n, rows: [r, n / r] };
    return { count: n };
  };
  const flip = Math.random() < 0.5;
  st.left = pile(flip ? big : small);
  st.right = pile(flip ? small : big);
  draw("pile-left", st.left);
  draw("pile-right", st.right);
};

const draw = (id: string, p: Pile): void => {
  const c = el<HTMLCanvasElement>(id), g = c.getContext("2d")!;
  const S = c.width;
  g.clearRect(0, 0, S, S);
  const spots: [number, number][] = [];
  const r = p.count > 12 ? S * 0.058 : S * 0.07;
  if (p.rows) {
    const [rows, cols] = p.rows, step = Math.min((S * 0.8) / cols, (S * 0.8) / rows, r * 2.6);
    for (let i = 0; i < rows; i++) for (let j = 0; j < cols; j++) spots.push([S / 2 + (j - (cols - 1) / 2) * step, S / 2 + (i - (rows - 1) / 2) * step]);
  } else {
    for (let tries = 0; spots.length < p.count && tries < 4000; tries++) {
      const x = r * 1.4 + Math.random() * (S - r * 2.8), y = r * 1.4 + Math.random() * (S - r * 2.8);
      if (spots.every(([a, b]) => Math.hypot(a - x, b - y) > r * 2.15)) spots.push([x, y]);
    }
  }
  for (const [x, y] of spots) {
    const tone = 0.8 + Math.random() * 0.3;
    g.fillStyle = `rgb(${Math.round(150 * tone)},${Math.round(128 * tone)},${Math.round(108 * tone)})`;
    g.beginPath();
    g.ellipse(x, y, r, r * 0.86, Math.random() * 3, 0, Math.PI * 2);
    g.fill();
    g.fillStyle = "rgba(255,240,210,0.5)";
    g.beginPath();
    g.ellipse(x - r * 0.28, y - r * 0.3, r * 0.4, r * 0.24, -0.5, 0, Math.PI * 2);
    g.fill();
  }
};

const bars = (): void => {
  el("echo-bar").style.width = `${Math.max(0, (st.echo / 14) * 100)}%`;
  el("hearts").textContent = "♥".repeat(Math.max(0, st.hearts)) + "♡".repeat(Math.max(0, 5 - st.hearts));
};
const say = (text: string): void => void (el("fight-say").textContent = text);

/** The world stops for `ms`. Flashes come until it starts again; what comes back is how many he got. */
const quiet = (ms: number, words: string): Promise<number> =>
  new Promise((done) => {
    st.phase = "quiet";
    st.got = 0;
    say(words);
    el("fight").classList.add("quiet");
    el("tray").textContent = "";
    deal();
    const clock = el("quiet-clock");
    clock.style.transition = "none";
    clock.style.transform = "scaleX(1)";
    void clock.offsetWidth;
    clock.style.transition = `transform ${ms}ms linear`;
    clock.style.transform = "scaleX(0)";
    let locked = false;
    const take = (side: "left" | "right"): void => {
      if (st.phase !== "quiet" || locked) return;
      const card = el(side === "left" ? "pile-left" : "pile-right");
      const right = (side === "left" ? st.left.count : st.right.count) > (side === "left" ? st.right.count : st.left.count);
      if (right) {
        st.got++;
        st.level++;
        el("tray").textContent = "●".repeat(st.got);
        card.classList.add("yes");
        locked = true;
        setTimeout(() => {
          card.classList.remove("yes");
          locked = false;
          if (st.phase === "quiet") deal();
        }, 170);
      } else {
        // nothing is marked wrong: the pile only shakes, and the time it took is gone
        st.level = Math.max(0, st.level - 1);
        card.classList.add("no");
        locked = true;
        setTimeout(() => {
          card.classList.remove("no");
          locked = false;
          if (st.phase === "quiet") deal();
        }, 420);
      }
    };
    const key = (e: KeyboardEvent): void => {
      const k = e.key.toLowerCase();
      if (k === "arrowleft" || k === "a") take("left");
      else if (k === "arrowright" || k === "d") take("right");
      else return;
      e.preventDefault();
    };
    const tapL = (): void => take("left"), tapR = (): void => take("right");
    addEventListener("keydown", key);
    el("pile-left").addEventListener("pointerdown", tapL);
    el("pile-right").addEventListener("pointerdown", tapR);
    taker = take;
    setTimeout(() => {
      st.phase = "show";
      removeEventListener("keydown", key);
      el("pile-left").removeEventListener("pointerdown", tapL);
      el("pile-right").removeEventListener("pointerdown", tapR);
      el("fight").classList.remove("quiet");
      taker = null;
      done(st.got);
    }, ms);
  });
let taker: ((side: "left" | "right") => void) | null = null;

/** His turn begins when he says so: the one Art he has, on a button, or Space. */
const choose = (): Promise<void> =>
  new Promise((done) => {
    st.phase = "choose";
    const b = el<HTMLButtonElement>("fight-hand");
    b.hidden = false;
    const go = (): void => {
      b.hidden = true;
      b.removeEventListener("click", go);
      removeEventListener("keydown", key);
      done();
    };
    const key = (e: KeyboardEvent): void => {
      if (e.key === " " || e.key === "Enter") {
        e.preventDefault();
        go();
      }
    };
    b.addEventListener("click", go);
    addEventListener("keydown", key);
  });

export async function fight(): Promise<void> {
  Object.assign(st, { echo: 14, hearts: 5, level: 0, got: 0, phase: "show" });
  const box = el("fight");
  box.hidden = false;
  box.classList.remove("won");
  bars();
  say("Something stands in the road. It is made of one shape, said over and over.");
  await wait(2600);
  for (;;) {
    say("His turn.");
    await choose();
    const n = Math.max(1, await quiet(7000, "The world stops. Take the bigger pile, as many times as you can!"));
    st.echo -= n;
    bars();
    box.classList.add("hit");
    say(n === 1 ? "One stone flies!" : `${n} stones fly!`);
    await wait(1500);
    box.classList.remove("hit");
    if (st.echo <= 0) break;
    say("It lifts its arm, the same way it always does...");
    await wait(1700);
    const guard = await quiet(4000, "The world stops. Take the bigger pile to build a wall!");
    const hurt = Math.max(0, 3 - guard);
    st.hearts -= hurt;
    bars();
    say(hurt === 0 ? "The wall holds. Not a scratch!" : hurt === 1 ? "The wall cracks. A scratch." : "It gets through. Ow!");
    await wait(1500);
    if (st.hearts <= 0) {
      // he cannot lose: he is knocked back, gets up, and it has had time to mend a little
      st.hearts = 5;
      st.echo = Math.min(14, st.echo + 3);
      bars();
      say("He is knocked flat. He gets up. He always gets up.");
      await wait(2200);
    }
  }
  box.classList.add("won");
  say("It comes apart into a thousand little cubes, and every one of them is the same.");
  await wait(3200);
  box.hidden = true;
}

// for the proof, and for whoever is looking over its shoulder
(window as unknown as { __fight: unknown }).__fight = {
  state: () => ({ ...st }),
  bigger: (): "left" | "right" => (st.left.count > st.right.count ? "left" : "right"),
  take: (side: "left" | "right") => taker?.(side),
};
