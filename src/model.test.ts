import { expect, it } from "vitest";
import {
  addChapter,
  addScene,
  decode,
  initial,
  names,
  through,
  words,
  rename,
  search,
  validTitle,
  type Novel,
} from "./model";
import { createWriter } from "./persistence";

it("restaure les accents, la ponctuation et la scène courante", () => {
  expect(decode(JSON.stringify(initial))).toEqual(initial);
  expect(words("— L’eau, peut-être ?")).toBe(2);
  expect(names("Maëlle et Maëllea, puis maëlle")).toEqual([0, 24]);
});
it("refuse les sauvegardes illisibles avant de les écraser", () => {
  for (const sample of [
    "",
    "null",
    JSON.stringify({ ...initial, version: 2 }),
    JSON.stringify({ ...initial, active: "gone" }),
    JSON.stringify({ ...initial, notes: [{ scene: "gone", body: "texte" }] }),
  ]) {
    expect(() => decode(sample)).toThrow();
  }
});
it("arrête les références à la scène courante et insère dans le bon chapitre", () => {
  const next = addScene(initial, "4d", " Nuages ");
  expect(through(next).at(-1)?.title).toBe("Nuages");
  expect(through(initial).some((s) => s.id === "4c")).toBe(false);
  expect(through({ ...initial, guarded: false })).toHaveLength(
    initial.scenes.length,
  );
});
it("sérialise les écritures et préserve le dernier état", async () => {
  const calls: string[] = [];
  const reports: boolean[] = [];
  const save = createWriter(async (data) => {
    calls.push(data);
    if (data === "a") throw new Error();
  });
  const report = (ok: boolean) => reports.push(ok);
  await Promise.all(["a", "b", "c"].map((s) => save(s, report)));
  expect(calls).toEqual(["a", "c"]);
  expect(reports).toEqual([true]);
});
it("masque les informations du chapitre 5 jusqu'à sa lecture", () => {
  expect(through(initial).some((s) => s.id === "5")).toBe(false);
  expect(
    through({ ...initial, guarded: false }).some((s) => s.id === "5"),
  ).toBe(true);
  expect(through({ ...initial, active: "5" }).some((s) => s.id === "5")).toBe(
    true,
  );
});
it("refuse une scène manquante qui empêcherait la navigation", () => {
  expect(() =>
    decode(JSON.stringify({ ...initial, scenes: initial.scenes.slice(1) })),
  ).toThrow();
});

const blank: Novel = {
  version: 2,
  chapters: ["Chapitre 1"],
  scenes: [{ id: "1", chapter: 1, title: "Scène 1", text: "" }],
  active: "1",
  notes: [],
  guarded: true,
};

it("ouvre le roman vierge puis conserve huit chapitres indépendamment de la démo", () => {
  expect(decode(JSON.stringify(blank))).toEqual(blank);
  let book = blank;
  for (let n = 2; n <= 8; n++) {
    book = addChapter(book, String(n), "Chapitre " + n);
    expect(book.scenes.at(-1)).toEqual({
      id: String(n),
      chapter: n,
      title: "Scène 1",
      text: "",
    });
    expect(book.active).toBe(String(n));
  }
  expect(book.chapters).toHaveLength(8);
  expect(decode(JSON.stringify(book))).toEqual(book);
  const expanded = addScene({ ...book, active: "3" }, "3b", " Transition ");
  expect(expanded.scenes[3]).toEqual({
    id: "3b",
    chapter: 3,
    title: "Transition",
    text: "",
  });
  expect(expanded.active).toBe("3b");
  expect(decode(JSON.stringify(expanded))).toEqual(expanded);
  expect(blank.scenes).toHaveLength(1);
});

it("renomme la scène et son chapitre sans détacher le texte ni les idées", () => {
  const book = addChapter(blank, "2", "Deux");
  book.notes = [{ scene: "2", body: "Une idée" }];
  book.scenes[1]!.text = "Une nuit froide.";
  const renamed = rename(
    rename(book, "chapter", " Les marais "),
    "scene",
    " Le pont ",
  );
  expect(renamed.chapters).toEqual(["Chapitre 1", "Les marais"]);
  expect(renamed.scenes[1]).toEqual({ ...book.scenes[1], title: "Le pont" });
  expect(renamed.notes).toEqual(book.notes);
  expect(renamed.active).toBe("2");
  expect(book.chapters[1]).toBe("Deux");
  expect(decode(JSON.stringify(renamed))).toEqual(renamed);
  for (const term of ["MARAIS", "pont", "nuit"]) {
    expect(search(renamed, term)).toEqual([renamed.scenes[1]]);
    expect(search({ ...renamed, active: "1" }, term)).toHaveLength(0);
    expect(search({ ...renamed, active: "1", guarded: false }, term)).toEqual([
      renamed.scenes[1],
    ]);
  }
});

it("rejette les plans discontinus et les liens invalides", () => {
  const book = addChapter(blank, "2", "Deux");
  const [first, second] = book.scenes;
  for (const patch of [
    { version: 3 },
    { extra: true },
    { chapters: [] },
    { chapters: ["Un"] },
    { chapters: ["Un", "Deux", "Trois"] },
    { active: "missing" },
    { notes: [{ scene: "missing", body: "Idée" }] },
    { scenes: [] },
    { scenes: [second, first] },
    { scenes: [first, second, { ...first, id: "1b" }] },
    { scenes: [first, { ...second, id: "1" }] },
    { scenes: [first, { ...second, id: "" }] },
    ...[0, 1.5, 3, "2"].map((chapter) => ({
      scenes: [first, { ...second, chapter }],
    })),
  ])
    expect(() => decode(JSON.stringify({ ...book, ...patch }))).toThrow();
  expect(addChapter(book, "2", "Bis")).toBe(book);
  expect(addScene(book, "1", "Bis")).toBe(book);
});

it("valide les titres v2 en scalaires Unicode sans durcir les anciennes scènes", () => {
  const long = "🌙".repeat(160);
  expect(validTitle(long)).toBe(true);
  for (const title of [
    "",
    " ",
    " Avant",
    "Après ",
    "\uFEFFAvant",
    "Après\uFEFF",
    "A\tB",
    "A\n",
    "A\u0085B",
    "\uD800",
    long + "!",
  ]) {
    expect(validTitle(title)).toBe(false);
    expect(() =>
      decode(JSON.stringify({ ...blank, chapters: [title] })),
    ).toThrow();
    expect(() =>
      decode(
        JSON.stringify({ ...blank, scenes: [{ ...blank.scenes[0], title }] }),
      ),
    ).toThrow();
  }
  for (const title of ["\nFin", "Début\t", " ", long + "!"]) {
    expect(addChapter(blank, "2", title)).toBe(blank);
    expect(addScene(blank, "2", title)).toBe(blank);
    expect(rename(blank, "scene", title)).toBe(blank);
  }
  const legacy = addScene(initial, "legacy", long + "!");
  expect(legacy.active).toBe("legacy");
  expect(decode(JSON.stringify(legacy))).toEqual(legacy);
});
