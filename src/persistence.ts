import { invoke, isTauri } from "@tauri-apps/api/core";
import { decode } from "./model";
import { original } from "./projects";

const key = "scriptoria.preview.v1";

export async function load(projectId: string) {
  if (!isTauri() && projectId !== original.id)
    throw new Error("Projet inconnu.");
  const raw = isTauri()
    ? await invoke<string | null>("load_workspace", { projectId })
    : localStorage.getItem(key);
  // Only an untouched demo has a valid empty state. A missing copy must
  // never be overwritten with the default text.
  if (raw === null && projectId !== original.id)
    throw new Error("Copie introuvable.");
  return decode(raw);
}

export function writerFor(projectId: string) {
  return createWriter(async (data) => {
    if (isTauri()) await invoke("save_workspace", { projectId, data });
    else if (projectId === original.id) localStorage.setItem(key, data);
    else throw new Error("Projet inconnu.");
  });
}

// Keep the latest version behind an in-flight write. Only report the newest result.
export function createWriter(save: (data: string) => Promise<void>) {
  let pending: string | undefined;
  let writing = false;
  return async (data: string, report: (success: boolean) => void) => {
    pending = data;
    if (writing) return;
    writing = true;
    while (pending !== undefined) {
      const snapshot = pending;
      pending = undefined;
      try {
        await save(snapshot);
        if (pending === undefined) report(true);
      } catch {
        if (pending === undefined) report(false);
      }
    }
    writing = false;
  };
}
