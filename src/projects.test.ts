import { invoke, isTauri } from "@tauri-apps/api/core";
import { beforeEach, expect, it, vi } from "vitest";
import { initial } from "./model";
import { load, writerFor } from "./persistence";
import {
  createProject,
  exportProject,
  importProject,
  listProjects,
  original,
  projectLock,
} from "./projects";

vi.mock("@tauri-apps/api/core", () => ({
  invoke: vi.fn(),
  isTauri: vi.fn(),
}));

const rpc = vi.mocked(invoke);
const copy = { id: "123", title: "Les Marées de verre · Copie" };

beforeEach(() => {
  rpc.mockReset();
  vi.mocked(isTauri).mockReturnValue(true);
});

it("liste les projets, importe sans ouvrir et transmet le bon manuscrit à l’export", async () => {
  rpc
    .mockResolvedValueOnce([original])
    .mockResolvedValueOnce(copy)
    .mockResolvedValueOnce(true);
  expect(await listProjects()).toEqual([original]);
  expect(await importProject()).toEqual(copy);
  expect(await exportProject(original.id, initial)).toBe(true);
  expect(rpc.mock.calls).toEqual([
    ["list_projects"],
    ["import_project"],
    ["export_project", { projectId: "default", data: JSON.stringify(initial) }],
  ]);
});

it("distingue l’annulation du rejet d’une archive", async () => {
  rpc
    .mockResolvedValueOnce(null)
    .mockResolvedValueOnce(false)
    .mockRejectedValueOnce("Archive invalide");
  expect(await importProject()).toBeNull();
  expect(await exportProject(copy.id, initial)).toBe(false);
  await expect(importProject()).rejects.toBe("Archive invalide");
});

it("enregistre chaque projet sous son propre identifiant", async () => {
  const text = JSON.stringify({ ...initial, active: "1" });
  rpc.mockResolvedValueOnce(text).mockResolvedValueOnce(undefined);
  const loaded = await load(copy.id);
  expect(loaded.active).toBe("1");
  const report = vi.fn();
  await writerFor(copy.id)(text, report);
  expect(report).toHaveBeenCalledWith(true);
  expect(rpc.mock.calls).toEqual([
    ["load_workspace", { projectId: copy.id }],
    ["save_workspace", { projectId: copy.id, data: text }],
  ]);
});

it("refuse de remplacer une copie absente ou corrompue par la démo", async () => {
  rpc
    .mockResolvedValueOnce(null)
    .mockResolvedValueOnce(null)
    .mockResolvedValueOnce("{}");
  expect(await load(original.id)).toEqual(initial);
  await expect(load(copy.id)).rejects.toThrow("Copie introuvable");
  await expect(load(copy.id)).rejects.toThrow("Données locales incompatibles");
});

it("bloque les transferts pendant une sauvegarde, une erreur ou une note inachevée", () => {
  expect(projectLock("saving", false)).toMatch(/en cours/);
  expect(projectLock("error", false)).toMatch(/Échec/);
  expect(projectLock("saved", true)).toMatch(/brouillon/);
  expect(projectLock("saved", false)).toBeNull();
  expect(projectLock("ready", false)).toBeNull();
});

it("garde l’aperçu navigateur isolé du bureau", async () => {
  vi.mocked(isTauri).mockReturnValue(false);
  expect(await listProjects()).toEqual([original]);
  await expect(load(copy.id)).rejects.toThrow();
  await expect(exportProject(original.id, initial)).rejects.toThrow();
  await expect(createProject("Roman")).rejects.toThrow();
  await expect(importProject()).rejects.toThrow();
  expect(rpc).not.toHaveBeenCalled();
});

it("nettoie le titre et compte les scalaires Unicode avant création", async () => {
  const title = "🌙".repeat(160);
  const project = { id: "novel", title };
  rpc.mockResolvedValueOnce(project);
  expect(await createProject("  " + title + " ")).toEqual(project);
  expect(rpc.mock.calls).toEqual([["create_project", { title }]]);
});

it.each(["  ", "🌙".repeat(161), "a\u0000b", "a\u0085b", "\ud800"])(
  "rejette un titre invalide avant toute écriture",
  async (title) => {
    await expect(createProject(title)).rejects.toMatch(/160/);
    expect(rpc).not.toHaveBeenCalled();
  },
);

it.each(["\tRoman", "Roman\t", "\nRoman", "Roman\n"])(
  "refuse les contrôles en bordure avant de nettoyer le titre (%j)",
  async (title) => {
    await expect(createProject(title)).rejects.toMatch(/contrôle/);
    expect(rpc).not.toHaveBeenCalled();
  },
);

it("transmet le refus de doublon sans ouvrir de projet", async () => {
  rpc.mockRejectedValueOnce("Titre déjà utilisé.");
  await expect(createProject(original.title)).rejects.toBe(
    "Titre déjà utilisé.",
  );
  expect(rpc).toHaveBeenCalledTimes(1);
});
