import { invoke, isTauri } from "@tauri-apps/api/core";
import { cleanTitle, type Workspace } from "./model";

export interface Project {
  id: string;
  title: string;
}

export const original: Project = {
  id: "default",
  title: "Les Marées de verre",
};

export type SaveStatus = "ready" | "saving" | "saved" | "error";

// Only the desktop shell may open a file chooser. A browser preview has one
// independent, local-only workspace and never pretends that an export succeeded.
export function listProjects(): Promise<Project[]> {
  return isTauri() ? invoke("list_projects") : Promise.resolve([original]);
}

export async function createProject(value: string) {
  if (!isTauri()) throw new Error("Création réservée à Scriptoria Desktop.");
  const title = cleanTitle(value);
  if (!title)
    throw "Saisissez un titre de 1 à 160 caractères, sans caractère de contrôle.";
  return invoke<Project>("create_project", { title });
}

export async function exportProject(projectId: string, workspace: Workspace) {
  if (!isTauri()) throw new Error("Export réservé à Scriptoria Desktop.");
  return invoke<boolean>("export_project", {
    projectId,
    data: JSON.stringify(workspace),
  });
}

export async function importProject() {
  if (!isTauri()) throw new Error("Import réservé à Scriptoria Desktop.");
  return invoke<Project | null>("import_project");
}

export function projectLock(status: SaveStatus, hasDraft: boolean) {
  if (status === "saving") return "Enregistrement en cours…";
  if (status === "error")
    return "Échec de sauvegarde. Réessayez depuis la barre d’état avant de changer de projet. Conservez une copie de votre texte avant de fermer Scriptoria.";
  if (hasDraft)
    return "Une idée attend dans le coffre. Rangez-la ou effacez votre brouillon avant de continuer.";
  return null;
}
