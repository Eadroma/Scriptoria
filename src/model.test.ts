import { expect, it } from "vitest";
import { addScene, decode, initial, names, through, words } from "./model";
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
