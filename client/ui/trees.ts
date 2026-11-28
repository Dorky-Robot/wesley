import type { Profile } from "../../shared/protocol";
import { type SkillDef, type Tree, BRANCH_NAME, SKILLS, has, points, whyNot } from "../../shared/skills";

// The two trees, as he sees them: Skills, fed by fighting, and Tech, fed by
// the pages he finds. Each branch is a row of three, left to right; a thing
// he can learn now is lit, one he has is gold, the rest wait. He taps one to
// read what it does, and learns it with a second, deliberate tap.

const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;

const TREES: Array<{ tree: Tree; title: string; from: string }> = [
  { tree: "skill", title: "Skills", from: "Every level you gain is a point." },
  { tree: "tech", title: "Tech", from: "Every page you find is a point." },
];

export class Trees {
  onLearn: (id: string) => void = () => {};
  private profile: Profile | null = null;
  private picked = "";

  constructor() {
    $("skills-close").onclick = () => this.close();
  }

  get open(): boolean {
    return !$("skills").hidden;
  }

  show(): void {
    $("skills").hidden = false;
    this.draw();
  }

  close(): void {
    $("skills").hidden = true;
  }

  /** How many points he could spend right now, across both trees: the number on the button. */
  set(profile: Profile): number {
    this.profile = profile;
    if (this.open) this.draw();
    return points(profile, "skill").left + points(profile, "tech").left;
  }

  private draw(): void {
    const p = this.profile;
    if (!p) return;
    const body = $("skills-body");
    body.replaceChildren();
    const el = (tag: string, cls: string, text = "") => {
      const e = document.createElement(tag);
      if (cls) e.className = cls;
      if (text) e.textContent = text;
      return e;
    };
    for (const t of TREES) {
      const pts = points(p, t.tree);
      const head = el("div", "tree-head");
      head.append(el("h3", "", t.title), el("b", pts.left ? "pts some" : "pts", `${pts.left} ${pts.left === 1 ? "point" : "points"} to spend`));
      body.append(head, el("p", "tree-from", t.from));
      const branches = [...new Set(SKILLS.filter((s) => s.tree === t.tree).map((s) => s.branch))];
      for (const branch of branches) {
        const rowEl = el("div", "branch");
        rowEl.append(el("span", "branch-name", BRANCH_NAME[branch] ?? branch));
        SKILLS.filter((s) => s.branch === branch).forEach((s, i) => {
          if (i) rowEl.append(el("i", has(p, s.needs ?? "") ? "link on" : "link"));
          rowEl.append(this.node(p, s));
        });
        body.append(rowEl);
      }
      const chosen = SKILLS.find((s) => s.id === this.picked && s.tree === t.tree);
      if (chosen) body.append(this.detail(p, chosen));
    }
  }

  private node(p: Profile, s: SkillDef): HTMLElement {
    const b = document.createElement("button");
    b.type = "button";
    b.dataset.skill = s.id;
    const state = has(p, s.id) ? "has" : whyNot(p, s.id) === null ? "can" : "wait";
    b.className = `node ${state}${this.picked === s.id ? " picked" : ""}`;
    const name = document.createElement("b");
    name.textContent = s.name;
    const cost = document.createElement("span");
    cost.textContent = state === "has" ? "learned" : `${s.cost} ${s.cost === 1 ? "point" : "points"}`;
    b.append(name, cost);
    b.onclick = () => {
      this.picked = this.picked === s.id ? "" : s.id;
      this.draw();
    };
    return b;
  }

  private detail(p: Profile, s: SkillDef): HTMLElement {
    const box = document.createElement("div");
    box.className = "node-detail";
    const title = document.createElement("b");
    title.textContent = s.name;
    const what = document.createElement("p");
    what.textContent = s.blurb;
    box.append(title, what);
    const no = whyNot(p, s.id);
    if (has(p, s.id)) {
      const done = document.createElement("span");
      done.className = "done";
      done.textContent = "You know this.";
      box.append(done);
    } else if (no) {
      const why = document.createElement("span");
      why.className = "why";
      why.textContent = no;
      box.append(why);
    } else {
      const learn = document.createElement("button");
      learn.type = "button";
      learn.className = "primary";
      learn.id = "skill-learn";
      learn.textContent = `Learn it · ${s.cost} ${s.cost === 1 ? "point" : "points"}`;
      learn.onclick = () => this.onLearn(s.id);
      box.append(learn);
    }
    return box;
  }
}
