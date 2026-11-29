// A film, for now: paintings shown one after another, each drifting a little, with what is said
// under it. (The paintings are the storyboard's, public/concept/. Voices are to come: every line
// here is to be spoken ahead of time by scripts/voice.ts, never while he plays.)
// A tap, a click, Space or Enter goes on to the next line; "Skip" leaves the film.

export type Shot = { picture: string; who?: string; line?: string; title?: string };

const el = <T extends HTMLElement>(id: string): T => document.getElementById(id) as T;

export function playFilm(shots: Shot[]): Promise<void> {
  const film = el("film"), img = el<HTMLImageElement>("film-picture"), who = el("film-who"), line = el("film-line"), title = el("film-title");
  return new Promise((done) => {
    let k = -1;
    const show = (): void => {
      const s = shots[k];
      if (img.getAttribute("src") !== s.picture) {
        img.classList.remove("drift");
        img.src = s.picture;
        void img.offsetWidth; // start the drift again for a new picture
        img.classList.add("drift");
        img.style.transformOrigin = `${30 + ((k * 37) % 40)}% ${35 + ((k * 23) % 30)}%`;
      }
      who.textContent = s.who ?? "";
      who.hidden = !s.who;
      line.textContent = s.line ?? "";
      el("film-words").hidden = !s.line;
      title.textContent = s.title ?? "";
      title.hidden = !s.title;
      const next = shots[k + 1];
      if (next) new Image().src = next.picture; // the next painting is fetched while this one is read
    };
    const end = (): void => {
      film.hidden = true;
      removeEventListener("keydown", key, true);
      film.removeEventListener("click", click);
      done();
    };
    const on = (): void => {
      if (++k >= shots.length) return end();
      show();
    };
    const key = (e: KeyboardEvent): void => {
      if (e.key === " " || e.key === "Enter" || e.key === "ArrowRight") {
        e.preventDefault();
        e.stopPropagation();
        on();
      } else if (e.key === "Escape") end();
    };
    const click = (e: MouseEvent): void => ((e.target as HTMLElement).id === "film-skip" ? end() : on());
    addEventListener("keydown", key, true);
    film.addEventListener("click", click);
    film.hidden = false;
    on();
  });
}
