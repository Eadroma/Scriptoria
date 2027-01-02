import { isTauri } from "@tauri-apps/api/core";
import {
  BookOpen,
  ChevronRight,
  Download,
  FileArchive,
  NotebookPen,
  Plus,
  Upload,
  X,
} from "lucide-react";
import { useEffect, useRef, useState } from "react";
import type { Scene, Workspace } from "./model";
import { load } from "./persistence";
import {
  type Project,
  type SaveStatus,
  createProject,
  exportProject,
  importProject,
  listProjects,
  projectLock,
} from "./projects";
import "./projects.css";

interface Props {
  project: Project;
  data: Workspace;
  status: SaveStatus;
  draft: Scene | undefined;
  onDraft: (scene: Scene) => void;
  onOpen: (project: Project, workspace: Workspace) => void;
  onClose: () => void;
}

type Task = "create" | "list" | "open" | "import" | "export";
const progress = {
  create: "Création du roman…",
  list: "Chargement de la bibliothèque…",
  open: "Ouverture du projet…",
  import: "Import de la copie en cours…",
  export: "Export en cours…",
};
const failures = {
  create: "Impossible de créer ce roman. Le projet en cours reste ouvert.",
  list: "Impossible de charger la bibliothèque. Fermez puis rouvrez cette fenêtre.",
  open: "Impossible d’ouvrir ce projet. Le projet en cours reste ouvert.",
  import:
    "Impossible d’importer cette archive. Vérifiez le fichier .scriptoria et l’espace disponible.",
  export:
    "Échec de l’export. Vérifiez les droits d’écriture et l’espace disponible.",
};

export function ProjectLibrary({
  project,
  data,
  status,
  draft,
  onDraft,
  onOpen,
  onClose,
}: Props) {
  const ref = useRef<HTMLDialogElement>(null);
  const list = useRef<HTMLDivElement>(null);
  const [creating, setCreating] = useState(false);
  const [title, setTitle] = useState("");
  const [created, setCreated] = useState<Project | null>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const [imported, setImported] = useState<Project | null>(null);
  const [library, setLibrary] = useState<Project[]>([]);
  const [task, setTask] = useState<Task | null>("list");
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const lock = projectLock(status, draft !== undefined);
  const blocked = task !== null || lock !== null;

  useEffect(() => {
    const modal = ref.current!;
    modal.showModal();
    let active = true;
    void listProjects()
      .then((items) => {
        if (active) setLibrary(items);
      })
      .catch(() => {
        if (active) setError(failures.list);
      })
      .finally(() => {
        if (active) setTask(null);
      });
    return () => {
      active = false;
      modal.close();
    };
  }, []);

  async function run(
    action: Exclude<Task, "list">,
    operation: () => Promise<void>,
  ) {
    if (blocked) return;
    setTask(action);
    setError("");
    setNotice("");
    setImported(null);
    try {
      await operation();
    } catch (reason) {
      // Rust supplies user-facing messages. Keep internal exceptions private.
      setError(
        typeof reason === "string" && reason.trim() ? reason : failures[action],
      );
    } finally {
      setTask(null);
    }
  }

  function cancelCreation() {
    setCreating(false);
    setTitle("");
    setCreated(null);
    setError("");
    requestAnimationFrame(() => trigger.current?.focus());
  }

  async function createAndOpen() {
    const entry = await createProject(title);
    setCreated(entry);
    setLibrary((items) => [entry, ...items]);
    setTask("open");
    try {
      onOpen(entry, await load(entry.id));
    } catch {
      setError(
        "Roman créé, mais impossible de l’ouvrir. Réessayez ou retrouvez-le dans Mes projets.",
      );
    }
  }

  async function addCopy() {
    const copy = await importProject();
    if (!copy) {
      setNotice("Import annulé.");
      return;
    }
    setLibrary((items) => [copy, ...items]);
    setImported(copy);
    if (list.current) list.current.scrollTop = 0;
  }

  function openProject(entry: Project) {
    void run("open", async () => {
      const workspace = await load(entry.id);
      onOpen(entry, workspace);
    });
  }

  async function exportCurrent() {
    const written = await exportProject(project.id, data);
    setNotice(written ? "Archive .scriptoria enregistrée." : "Export annulé.");
  }

  return (
    <dialog
      ref={ref}
      aria-label="Mes projets"
      className="library"
      onCancel={(event) => {
        if (task || creating) event.preventDefault();
        if (task) return;
        if (creating) cancelCreation();
        else onClose();
      }}
    >
      <div className="row">
        <h2>{creating ? "Nouveau roman" : "Mes projets"}</h2>
        <button
          aria-label="Fermer"
          disabled={!!task}
          onClick={creating ? cancelCreation : onClose}
        >
          <X />
        </button>
      </div>
      {creating ? (
        <form
          onSubmit={(event) => {
            event.preventDefault();
            if (created) openProject(created);
            else void run("create", createAndOpen);
          }}
        >
          <label htmlFor="novel-title">Titre du roman</label>
          <input
            id="novel-title"
            autoFocus
            value={title}
            readOnly={!!task || !!created}
            aria-describedby="title-help"
            onChange={(event) => {
              setTitle(event.target.value);
              setError("");
            }}
          />
          <small id="title-help">
            De 1 à 160 caractères. Choisissez un titre unique.
          </small>
          <div className="transfers">
            <button
              type="submit"
              className="solid"
              disabled={blocked || !title.trim()}
            >
              {created ? "Réessayer l’ouverture" : "Créer le roman"}
            </button>
            <button type="button" disabled={!!task} onClick={cancelCreation}>
              {created ? "Retour à Mes projets" : "Annuler"}
            </button>
          </div>
        </form>
      ) : (
        <>
          <div className="row">
            <h3>Sur cet appareil</h3>
            {isTauri() && (
              <button
                className="solid"
                ref={trigger}
                disabled={blocked}
                onClick={() => {
                  setError("");
                  setNotice("");
                  setImported(null);
                  setCreating(true);
                }}
              >
                <Plus /> Nouveau roman
              </button>
            )}
          </div>
          <div className="library-list" ref={list}>
            {library.map((entry) => (
              <button
                key={entry.id}
                aria-current={entry.id === project.id ? "true" : undefined}
                disabled={blocked || entry.id === project.id}
                onClick={() => openProject(entry)}
              >
                <BookOpen />
                <span>{entry.title}</span>
                {entry.id === project.id ? (
                  <small>Ouvert</small>
                ) : (
                  <ChevronRight />
                )}
              </button>
            ))}
          </div>
          {isTauri() ? (
            <section>
              <h3>
                <FileArchive />
                Archive .scriptoria
              </h3>
              <p className="target">
                Projet ouvert à exporter · <strong>{project.title}</strong>
              </p>
              <p>
                Archive <strong>non chiffrée</strong> avec textes, notes et
                jusqu’à dix états, y compris les passages masqués et certains
                textes supprimés. Choisissez un dossier privé non synchronisé.
              </p>
              <p>
                Chaque import crée une copie indépendante et conserve
                l’original.
              </p>
              <div className="transfers">
                <button
                  disabled={blocked}
                  className="solid"
                  onClick={() => void run("export", exportCurrent)}
                >
                  <Download />
                  Exporter le projet
                </button>
                <button
                  disabled={blocked}
                  onClick={() => void run("import", addCopy)}
                >
                  <Upload />
                  Importer une copie
                </button>
              </div>
            </section>
          ) : (
            <p>
              Le manuscrit reste dans ce navigateur. La démo web ne permet ni
              l’export ni le transfert automatique vers Scriptoria Desktop.
            </p>
          )}
        </>
      )}
      <div role="status">
        {task
          ? progress[task]
          : (lock ??
            (imported ? (
              <div className="row">
                <span>
                  Copie importée · <strong>{imported.title}</strong>
                </span>
                <button className="solid" onClick={() => openProject(imported)}>
                  Ouvrir la copie <ChevronRight />
                </button>
              </div>
            ) : (
              notice
            )))}
      </div>
      {!creating &&
        draft &&
        !task &&
        status !== "error" &&
        status !== "saving" && (
          <button className="action" onClick={() => onDraft(draft)}>
            <NotebookPen />
            Reprendre le brouillon · {draft.title}
          </button>
        )}
      {error && (
        <p role="alert" className="error">
          {error}
        </p>
      )}
    </dialog>
  );
}
