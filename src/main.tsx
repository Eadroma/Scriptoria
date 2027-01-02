import { useState, useEffect, useRef, type ReactNode } from "react";
import { createRoot } from "react-dom/client";
import {
  BookOpen,
  Bookmark,
  CheckCheck,
  ChevronDown,
  ChevronRight,
  PanelLeft,
  PanelRight,
  LockKeyhole,
  Plus,
  Search,
  EyeOff,
  Eye,
  Feather,
  Library,
  Expand,
  Shrink,
  Maximize2,
  X,
  ArrowUpRight,
  MapPin,
  NotebookPen,
  Archive,
  TextCursor,
  UserRound,
  Compass,
} from "lucide-react";
import { NovelMargin, type NovelAction } from "./NovelMargin";
import { Outline } from "./Outline";
import { load, writerFor } from "./persistence";
import { ProjectLibrary } from "./ProjectLibrary";
import { original, type Project, type SaveStatus } from "./projects";
import {
  type Workspace,
  type Scene,
  acts,
  chapters,
  addScene,
  addChapter,
  rename,
  cleanTitle,
  search,
  names,
  through,
  words,
} from "./model";
import "./styles.css";

type Panel = NovelAction | "map" | "search" | "bio" | "library" | null;

function Modal({
  title,
  children,
  close,
}: {
  title: string;
  children: ReactNode;
  close: () => void;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const dialog = ref.current!;
    dialog.showModal();
    dialog.querySelector<HTMLElement>("input,textarea")?.focus();
    return () => dialog.close();
  }, []);
  return (
    <dialog ref={ref} aria-label={title} onCancel={close}>
      <div className="row">
        <h2>{title}</h2>
        <button aria-label="Fermer" onClick={close}>
          <X />
        </button>
      </div>
      {children}
    </dialog>
  );
}

interface Manuscript {
  project: Project;
  workspace: Workspace;
}

function App({ initial }: { initial: Workspace }) {
  const [opened, setOpened] = useState<Manuscript>({
    project: original,
    workspace: initial,
  });
  // Remount the editor only once the next document has loaded and validated.
  // This isolates the writer, selections and undo history of each project.
  return (
    <Studio
      key={opened.project.id}
      {...opened}
      onOpen={(project, workspace) => setOpened({ project, workspace })}
    />
  );
}

function Studio({
  project,
  workspace,
  onOpen,
}: Manuscript & { onOpen: (project: Project, workspace: Workspace) => void }) {
  const [data, setData] = useState(workspace);
  const [status, setStatus] = useState<SaveStatus>("ready");
  useEffect(() => {
    document.title = "Scriptoria · " + project.title;
  }, [project.title]);
  const [focus, setFocus] = useState(false);
  const [left, setLeft] = useState(innerWidth >= 1180);
  const [right, setRight] = useState(innerWidth >= 960);
  const [panel, setPanel] = useState<Panel>(null);
  const [open, setOpen] = useState(acts.map(() => true));
  const [query, setQuery] = useState("");
  // Keep unsent notes local to the scene where they were started.
  const [drafts, setDrafts] = useState<Map<string, string>>(() => new Map());
  const note = drafts.get(data.active) ?? "";
  function setNote(value: string) {
    setDrafts((current) => new Map(current).set(data.active, value));
  }
  const [name, setName] = useState("");
  const [size, setSize] = useState(20);
  const editor = useRef<HTMLTextAreaElement>(null);
  const [save] = useState(() => writerFor(project.id));
  const scene = data.scenes.find((s) => s.id === data.active)!;
  const group = data.scenes.filter((s) => s.chapter === scene.chapter);
  const number = group.indexOf(scene) + 1;
  const visible = through(data);
  const known = new Set(visible.map((s) => s.id));
  const demo = data.version === 1;
  const titles = data.version === 2 ? data.chapters : chapters;
  const chapterTitle = titles[scene.chapter - 1]!;
  const mentions = demo ? visible.filter((s) => names(s.text).length) : [];
  const prior = mentions.filter((s) => s !== scene).at(-1);
  const count = words(scene.text);

  useEffect(() => {
    if (
      workspace.version === 2 &&
      workspace.scenes.find((s) => s.id === workspace.active)?.text === ""
    ) {
      editor.current?.focus({ preventScroll: true });
    }
  }, [workspace]);

  function update(next: Workspace) {
    setData(next);
    setStatus("saving");
    void save(JSON.stringify(next), (ok) => setStatus(ok ? "saved" : "error"));
  }
  function jump(s: Scene, needle = "") {
    setPanel(null);
    if (innerWidth < 1180) setLeft(false);
    if (innerWidth < 960) setRight(false);
    update({ ...data, active: s.id });
    setOpen((o) =>
      o.map((v, i) => v || !!acts[i]?.chapters.includes(s.chapter)),
    );
    requestAnimationFrame(() => {
      const input = editor.current;
      if (!input) return;
      input.focus();
      const offset = Math.max(
        0,
        s.text.toLowerCase().indexOf(needle.toLowerCase()),
      );
      input.setSelectionRange(offset, offset + needle.length);
      if (!offset) input.scrollTop = 0;
    });
  }
  function show(target: Panel) {
    setPanel(target);
    setQuery("");
    if (target === "renameChapter") setName(chapterTitle);
    else if (target === "renameScene") setName(scene.title);
    else setName("");
  }
  const acceptableTitle = demo ? !!name.trim() : !!cleanTitle(name);
  function applyTitle() {
    if (!acceptableTitle) return;
    if (panel === "add") update(addScene(data, crypto.randomUUID(), name));
    else if (data.version === 2) {
      if (panel === "chapter")
        update(addChapter(data, crypto.randomUUID(), name));
      else
        update(
          rename(data, panel === "renameChapter" ? "chapter" : "scene", name),
        );
    }
    if (innerWidth < 1180) setLeft(false);
    setPanel(null);
    requestAnimationFrame(() => editor.current?.focus());
  }
  useEffect(() => {
    function shortcuts(e: KeyboardEvent) {
      if (e.key === "Escape" && !panel) setFocus(false);
      if (panel) return;
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        show("search");
      }
      if (e.ctrlKey && e.shiftKey && e.key.toLowerCase() === "i") {
        e.preventDefault();
        show("notes");
      }
    }
    window.addEventListener("keydown", shortcuts);
    return () => window.removeEventListener("keydown", shortcuts);
  }, [panel]);

  const details = demo && (
    <>
      <div className="bio">
        <img src="./maelle.svg" alt="" />
        <div>
          <h2>Maëlle</h2>
          <span>Cartographe</span>
        </div>
      </div>
      <p>
        Elle dessine les côtes de l’archipel et connaît le nom de chaque récif.
        {known.has("5") ? " Sa mère lui a légué le secret des spirales." : ""}
      </p>
    </>
  );
  return (
    <div className="shell">
      <header>
        <div className="brand">
          <span>
            <Feather />
          </span>
          Scriptoria
        </div>
        <button
          aria-pressed={left && !focus}
          aria-label="Plan du roman"
          title="Plan du roman"
          onClick={() => {
            setFocus(false);
            if (innerWidth < 960) setRight(false);
            setLeft(!left || focus);
          }}
        >
          <PanelLeft />
        </button>
        <button
          className="project-switch"
          title={"Mes projets · " + project.title}
          aria-label={"Mes projets · " + project.title}
          aria-haspopup="dialog"
          onClick={() => show("library")}
        >
          <Library />
          <b>{project.title}</b>
          <ChevronDown />
        </button>
        <div className="crumb">
          <ChevronRight />
          <span>Chapitre {scene.chapter}</span>
        </div>
        <nav>
          <button
            title="Rechercher (Ctrl+K)"
            aria-label="Rechercher"
            onClick={() => show("search")}
          >
            <Search /> <span>Rechercher</span>
          </button>
          <button
            title="Mode concentration"
            onClick={() => setFocus(!focus)}
            aria-pressed={focus}
            aria-label="Mode concentration"
          >
            {focus ? <Shrink /> : <Expand />}
            <span>{focus ? "Quitter" : "Concentration"}</span>
          </button>
          <button
            className="solid"
            onClick={() => show("notes")}
            aria-label="Ouvrir le coffre"
            title="Ouvrir le coffre"
          >
            <Archive />
            <span>Coffre à idées</span>
          </button>
          <button
            aria-pressed={right && !focus}
            aria-label="Références"
            title="Références"
            onClick={() => {
              setFocus(false);
              if (innerWidth < 960) setLeft(false);
              setRight(!right || focus);
            }}
          >
            <PanelRight />
          </button>
        </nav>
      </header>
      <main>
        {left && !focus && (
          <aside className="outline">
            <h3>
              <BookOpen />
              Manuscrit
            </h3>
            <Outline
              data={data}
              scene={scene}
              jump={jump}
              open={open}
              toggle={(i) =>
                setOpen((o) => o.map((v, n) => (n === i ? !v : v)))
              }
            />
            {!demo && (
              <button
                className="add chapter-add"
                onClick={() => show("chapter")}
              >
                <Plus />
                Ajouter un chapitre
              </button>
            )}
            <button className="add" onClick={() => show("add")}>
              <Plus />
              Ajouter une scène
            </button>
          </aside>
        )}
        <article key={scene.id}>
          <div className="paper">
            <div className="topline">
              <span>Chapitre {String(scene.chapter).padStart(2, "0")}</span>
              <i />
              <span>Scène {number}</span>
            </div>
            <h1 className={chapterTitle.length > 30 ? "long-title" : undefined}>
              {chapterTitle}
            </h1>
            <div className="subtitle">{scene.title}</div>
            <div className="flourish">
              <span>✦</span>
            </div>
            <div className="writing" style={{ fontSize: size }}>
              {demo && names(scene.text).length > 0 && (
                <button
                  className="mark"
                  onClick={() => show("bio")}
                  title="Voir la fiche de Maëlle"
                  aria-label="Voir la fiche de Maëlle"
                >
                  <Bookmark fill="currentColor" />
                </button>
              )}
              <div className="copy" aria-hidden="true">
                {demo
                  ? scene.text
                      .split(/((?<![\p{L}\p{M}])Maëlle(?![\p{L}\p{M}]))/giu)
                      .map((part, i) => (i % 2 ? <u key={i}>{part}</u> : part))
                  : scene.text}
                {"\n"}
              </div>
              <textarea
                ref={editor}
                aria-label="Texte de la scène"
                spellCheck={false}
                value={scene.text}
                placeholder="Commencez à écrire…"
                onClick={(e) => {
                  const input = e.currentTarget;
                  if (
                    demo &&
                    input.selectionStart === input.selectionEnd &&
                    names(scene.text).some(
                      (pos) =>
                        input.selectionStart >= pos &&
                        input.selectionStart < pos + 6,
                    )
                  )
                    show("bio");
                }}
                onKeyDown={(e) => {
                  if (
                    demo &&
                    e.altKey &&
                    e.key === "Enter" &&
                    names(scene.text).length
                  ) {
                    e.preventDefault();
                    show("bio");
                  }
                }}
                onChange={(e) =>
                  update({
                    ...data,
                    scenes: data.scenes.map((s) =>
                      s === scene ? { ...s, text: e.target.value } : s,
                    ),
                  })
                }
              />
            </div>
          </div>
        </article>
        {right && !focus && (
          <aside className="margin">
            <button
              className={"spoiler " + (data.guarded ? "enabled" : "")}
              aria-pressed={data.guarded}
              onClick={() => update({ ...data, guarded: !data.guarded })}
            >
              {data.guarded ? <EyeOff /> : <Eye />}
              <span>
                <b>Anti-spoiler {data.guarded ? "actif" : "inactif"}</b>
                <small>
                  {data.guarded ? "Jusqu’à cette scène" : "Tout le manuscrit"}
                </small>
              </span>
              <i />
            </button>
            {data.version === 2 && (
              <NovelMargin
                data={data}
                scene={scene}
                group={group}
                count={count}
                show={show}
              />
            )}
            {mentions.length > 0 && (
              <section>
                <div className="row">
                  <h3>
                    <UserRound />
                    Personnage
                  </h3>
                  <button
                    title="Ouvrir la fiche"
                    aria-label="Ouvrir la fiche"
                    onClick={() => show("bio")}
                  >
                    <ArrowUpRight />
                  </button>
                </div>
                {details}
                {prior && (
                  <>
                    <small>
                      {data.guarded ? "Mention précédente" : "Autre mention"}
                    </small>
                    <button
                      className="action"
                      onClick={() => jump(prior, "Maëlle")}
                    >
                      Chapitre {prior.chapter} · {chapters[prior.chapter - 1]}
                      <ArrowUpRight />
                    </button>
                  </>
                )}
              </section>
            )}
            {demo && known.has("4a") && (
              <section className="location">
                <h3>
                  <Compass />
                  {scene.chapter === 4
                    ? "Lieu de la scène"
                    : "Repère sur la carte"}
                </h3>
                <button
                  className="map"
                  onClick={() => show("map")}
                  aria-label="Agrandir la carte"
                >
                  <img alt="Carte du littoral" src="./littoral.svg" />
                  <Maximize2 />
                </button>
                <div className="pin">
                  <MapPin />
                  Phare de Sève
                </div>
              </section>
            )}
          </aside>
        )}
      </main>
      <footer>
        <span>
          <TextCursor />
          {count} mot{count !== 1 ? "s" : ""} <i /> Scène {number} sur{" "}
          {group.length}
        </span>
        <div>
          <button
            disabled={size <= 16}
            title="Réduire le texte"
            onClick={() => setSize(size - 2)}
          >
            A−
          </button>
          {size * 5} %
          <button
            disabled={size >= 30}
            title="Agrandir le texte"
            onClick={() => setSize(size + 2)}
          >
            A+
          </button>
        </div>
        <span role="status">
          {status === "error" ? (
            <button className="error" onClick={() => update(data)}>
              Échec de sauvegarde · Réessayer
            </button>
          ) : status === "saving" ? (
            "Enregistrement en cours…"
          ) : status === "ready" ? (
            <>
              <LockKeyhole />
              Espace local
            </>
          ) : (
            <>
              <CheckCheck />
              Enregistré sur cet appareil
            </>
          )}
        </span>
      </footer>
      {panel === "library" && (
        <ProjectLibrary
          project={project}
          data={data}
          status={status}
          draft={data.scenes.find((s) => drafts.get(s.id)?.trim())}
          onOpen={onOpen}
          onClose={() => setPanel(null)}
          onDraft={(target) => {
            update({ ...data, active: target.id });
            show("notes");
          }}
        />
      )}
      {panel && panel !== "library" && (
        <Modal
          title={
            {
              notes: "Coffre à idées",
              add: "Ajouter une scène",
              chapter: "Ajouter un chapitre",
              renameChapter: "Renommer le chapitre",
              renameScene: "Renommer la scène",
              search: "Rechercher",
              bio: "Fiche du personnage",
              map: "Phare de Sève",
            }[panel]
          }
          close={() => setPanel(null)}
        >
          {panel === "map" && (
            <img
              className="bigmap"
              src="./littoral.svg"
              alt="Carte du littoral et du phare de Sève"
            />
          )}
          {panel === "bio" && (
            <>
              {details}
              <h3>Mentions</h3>
              {mentions.map((s) => (
                <button
                  key={s.id}
                  className="result"
                  onClick={() => jump(s, "Maëlle")}
                >
                  Chapitre {s.chapter} · {s.title}
                  <ChevronRight />
                </button>
              ))}
            </>
          )}
          {(panel === "add" ||
            panel === "chapter" ||
            panel === "renameChapter" ||
            panel === "renameScene") && (
            <form
              onSubmit={(e) => {
                e.preventDefault();
                applyTitle();
              }}
            >
              <label>
                {panel === "chapter" || panel === "renameChapter"
                  ? "Titre du chapitre"
                  : "Titre de la scène"}
                <input
                  autoFocus
                  required
                  value={name}
                  onFocus={(e) => e.target.select()}
                  onChange={(e) => setName(e.target.value)}
                />
              </label>
              {!demo && name && !acceptableTitle && (
                <p role="alert" className="error">
                  Saisissez un titre de 1 à 160 caractères, sans caractère de
                  contrôle.
                </p>
              )}
              {panel === "chapter" && (
                <p>
                  Le chapitre sera ajouté à la fin du roman avec une première
                  scène vide.
                </p>
              )}
              <button className="solid" disabled={!acceptableTitle}>
                {panel === "add"
                  ? "Créer la scène"
                  : panel === "chapter"
                    ? "Créer le chapitre"
                    : "Enregistrer le titre"}
              </button>
            </form>
          )}
          {panel === "search" && (
            <>
              <input
                aria-label="Rechercher"
                autoFocus
                placeholder="Chercher dans les scènes…"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
              />
              {search(data, query).map((s) => (
                <button
                  key={s.id}
                  className="result"
                  onClick={() =>
                    jump(
                      s,
                      s.text.toLowerCase().includes(query.toLowerCase())
                        ? query
                        : "",
                    )
                  }
                >
                  {demo ? "Chapitre " + s.chapter : titles[s.chapter - 1]} ·{" "}
                  {s.title}
                  <ChevronRight />
                </button>
              ))}
              <p className="empty">Aucun résultat.</p>
            </>
          )}
          {panel === "notes" && (
            <>
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  if (!note.trim()) return;
                  update({
                    ...data,
                    notes: [
                      { scene: scene.id, body: note.trim() },
                      ...data.notes,
                    ],
                  });
                  setNote("");
                }}
              >
                <label>
                  Nouvelle idée · Ch. {scene.chapter} · {scene.title}
                  <textarea
                    autoFocus
                    value={note}
                    rows={4}
                    onChange={(e) => setNote(e.target.value)}
                    placeholder="Une piste pour la suite…"
                  />
                </label>
                <button className="solid" disabled={!note.trim()}>
                  <NotebookPen />
                  Ranger dans le coffre
                </button>
              </form>
              {data.notes.map((item, i) => {
                const s = visible.find((v) => v.id === item.scene);
                return (
                  s && (
                    <section key={i}>
                      <p>{item.body}</p>
                      <button className="action" onClick={() => jump(s)}>
                        Chapitre {s.chapter} · {s.title}
                        <ArrowUpRight />
                      </button>
                    </section>
                  )
                );
              })}
            </>
          )}
        </Modal>
      )}
    </div>
  );
}

async function start() {
  try {
    const initial = await load(original.id);
    root.render(<App initial={initial} />);
  } catch {
    root.render(
      <div className="failed">
        <h2>Impossible d’ouvrir le manuscrit</h2>
        <p>
          Vos données sont préservées. Aucune modification n’a été effectuée.
        </p>
        <button className="solid" onClick={() => void start()}>
          Réessayer
        </button>
      </div>,
    );
  }
}
const root = createRoot(document.getElementById("root")!);
void start();
