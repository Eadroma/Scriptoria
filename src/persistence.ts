import { invoke, isTauri } from "@tauri-apps/api/core";
import { decode } from "./model";

const key = "scriptoria.preview.v1";

export async function load() {
  return decode(
    isTauri()
      ? await invoke<string | null>("load_workspace")
      : localStorage.getItem(key),
  );
}

async function persist(data: string) {
  if (isTauri()) await invoke("save_workspace", { data });
  else localStorage.setItem(key, data);
}

// Keep the latest version behind an in-flight write. Only report the newest result.
export function createWriter(save: (data: string) => Promise<void> = persist) {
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
