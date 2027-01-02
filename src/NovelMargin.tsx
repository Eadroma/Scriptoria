import {
  BookPlus,
  FilePlus2,
  ListTree,
  NotebookPen,
  Plus,
  PencilLine,
} from "lucide-react";
import { words, type Novel, type Scene } from "./model";

export type NovelAction =
  "chapter" | "renameChapter" | "renameScene" | "add" | "notes";

interface Props {
  data: Novel;
  scene: Scene;
  group: Scene[];
  count: number;
  show: (action: NovelAction) => void;
}

export function NovelMargin({ data, scene, group, count, show }: Props) {
  const notes = data.notes.filter((item) => item.scene === scene.id);
  const chapterWords = group.reduce(
    (sum, current) => sum + (current === scene ? count : words(current.text)),
    0,
  );
  return (
    <>
      <section className="progress">
        <h3>
          <ListTree />
          Écriture
        </h3>
        <dl>
          <div>
            <dt>Mots de la scène</dt>
            <dd>{count.toLocaleString("fr-FR")}</dd>
          </div>
          <div>
            <dt>Mots du chapitre</dt>
            <dd>{chapterWords.toLocaleString("fr-FR")}</dd>
          </div>
        </dl>
        <div className="row">
          <button
            onClick={() => show("renameChapter")}
            title="Renommer le chapitre"
          >
            <PencilLine />
            Renommer le chapitre
          </button>
          <button onClick={() => show("renameScene")} title="Renommer la scène">
            <PencilLine />
            Renommer la scène
          </button>
          <button onClick={() => show("add")}>
            <FilePlus2 />
            Ajouter une scène
          </button>
          <button onClick={() => show("chapter")}>
            <BookPlus />
            Ajouter un chapitre
          </button>
        </div>
      </section>
      <section className="ideas">
        <h3>
          <NotebookPen />
          Idées de la scène ({notes.length})
        </h3>
        <button className="action" onClick={() => show("notes")}>
          <Plus />
          Nouvelle idée
        </button>
        {notes.length === 0 ? (
          <p>Gardez une piste pour la suite, sans l’ajouter au texte.</p>
        ) : (
          notes.map((note, index) => <p key={index}>{note.body}</p>)
        )}
      </section>
    </>
  );
}
