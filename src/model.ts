export interface Scene {
  id: string;
  chapter: number;
  title: string;
  text: string;
}
export interface Note {
  scene: string;
  body: string;
}
interface Manuscript {
  scenes: Scene[];
  active: string;
  notes: Note[];
  guarded: boolean;
}
export type Novel = Manuscript & { version: 2; chapters: string[] };
export type Demo = Manuscript & { version: 1 };
export type Workspace = Demo | Novel;

export const chapters = [
  "Le dernier passeur",
  "La baie d’Argent",
  "Une lettre de sel",
  "Le phare",
  "Les îles muettes",
  "La nuit des cartes",
  "L’autre rive",
];
export const acts = [
  { title: "I · La traversée", chapters: [1, 2, 3] },
  { title: "II · Le retour", chapters: [4, 5] },
  { title: "III · Le large", chapters: [6, 7] },
];
export const initial: Demo = {
  version: 1,
  scenes: [
    {
      id: "1",
      chapter: 1,
      title: "Le départ",
      text: "Il n’y avait plus de bateau au port. Sur la grève, le passeur avait retourné sa barque et déposé ses rames en croix.",
    },
    {
      id: "2",
      chapter: 2,
      title: "Le nom des pierres",
      text: "Sur les cartes de Maëlle, chaque pierre avait un nom. Chacune, sauf celle qui affleurait dans la baie, à midi, les jours de grand vent.",
    },
    {
      id: "3",
      chapter: 3,
      title: "Le pli",
      text: "Une lettre attendait Maëlle sur le seuil. Du sel avait cristallisé entre les plis, et l’écriture s’était effacée, à l’exception de trois mots.\n\nReviens avant septembre.",
    },
    {
      id: "4a",
      chapter: 4,
      title: "Le sentier",
      text: "Au pied de la falaise, le sentier se séparait en deux. Le chemin des douaniers longeait la côte. L’autre montait droit vers le feu.",
    },
    {
      id: "4b",
      chapter: 4,
      title: "La carte oubliée",
      text: `Maëlle replia la carte avant que le gardien ne voie le tracé rouge. La pluie tambourinait contre les vitres de la lanterne et, loin en contrebas, la mer rongeait la falaise à petits coups réguliers.

— Vous avez mis du temps à revenir, dit-il.

Elle ne répondit pas. Dans la pièce ronde, rien n’avait changé. Le même tabouret de bois flotté, la même tasse ébréchée sur le rebord de la fenêtre. Même l’odeur de l’huile chaude et du sel lui était familière.

Le gardien posa une main sur la rampe de cuivre.

— Cette nuit, pour la première fois depuis vingt ans, j’ai vu une lumière au large de Sève.

Maëlle leva les yeux. À cet endroit précis, sur toutes les cartes de l’archipel, il n’y avait que du bleu.

Elle déplia lentement la feuille et la lissa du plat de la main. Le trait rouge s’arrêtait à trois milles de la côte.

— Montrez-moi.`,
    },
    {
      id: "4c",
      chapter: 4,
      title: "Un feu au large",
      text: "La nuit tombait quand ils éteignirent la lampe. Alors, au ras de la mer, une flamme minuscule apparut.",
    },
    {
      id: "5",
      chapter: 5,
      title: "La spirale",
      text: "Maëlle reconnut dans le dessin des îles la signature de sa mère. On n’apprenait plus à tracer ces spirales à l’école des cartes.",
    },
    {
      id: "6",
      chapter: 6,
      title: "Minuit",
      text: "À minuit, les cartes se couvrirent de buée.",
    },
    {
      id: "7",
      chapter: 7,
      title: "Le retour",
      text: "Au matin le passeur avait remis sa barque à l’eau.",
    },
  ],
  active: "4b",
  notes: [],
  guarded: true,
};

// Match the desktop format: Unicode scalars and no surrounding whitespace or BOM.
export function validTitle(value: unknown): value is string {
  return (
    typeof value === "string" &&
    value.length > 0 &&
    value.trim() === value &&
    !/[\p{Cc}\p{Cs}]/u.test(value) &&
    value.length <= 320 &&
    [...value].length <= 160
  );
}

// Check controls before trimming so a pasted tab cannot silently disappear.
export function cleanTitle(value: string) {
  if (/\p{Cc}/u.test(value)) return "";
  const trimmed = value.trim();
  return validTitle(trimmed) ? trimmed : "";
}

function sceneValid(value: unknown): value is Scene {
  return (
    typeof value === "object" &&
    value !== null &&
    Object.keys(value).length === 4 &&
    "id" in value &&
    typeof value.id === "string" &&
    value.id.length > 0 &&
    "title" in value &&
    typeof value.title === "string" &&
    "text" in value &&
    typeof value.text === "string" &&
    "chapter" in value &&
    typeof value.chapter === "number" &&
    Number.isInteger(value.chapter) &&
    value.chapter >= 1
  );
}

function validPlan(scenes: Scene[], chapterCount: number): boolean {
  // A chapter may repeat or advance by exactly one. This single pass
  // checks that every chapter has a scene, without quadratic lookups.
  let previous = 0;
  for (const scene of scenes) {
    if (scene.chapter < previous || scene.chapter > previous + 1) return false;
    previous = scene.chapter;
  }
  return previous === chapterCount;
}

function workspace(value: unknown): value is Workspace {
  if (
    typeof value !== "object" ||
    !value ||
    !("scenes" in value) ||
    !Array.isArray(value.scenes) ||
    !value.scenes.every(sceneValid) ||
    !("active" in value) ||
    typeof value.active !== "string" ||
    !("notes" in value) ||
    !Array.isArray(value.notes) ||
    !("guarded" in value) ||
    typeof value.guarded !== "boolean" ||
    !("version" in value)
  )
    return false;
  const ids = new Set(value.scenes.map((s) => s.id));
  const validNote = (note: unknown): note is Note =>
    typeof note === "object" &&
    !!note &&
    Object.keys(note).length === 2 &&
    "scene" in note &&
    typeof note.scene === "string" &&
    ids.has(note.scene) &&
    "body" in note &&
    typeof note.body === "string";
  if (
    ids.size !== value.scenes.length ||
    !ids.has(value.active) ||
    !value.notes.every(validNote)
  )
    return false;
  if (value.version === 1) {
    return (
      Object.keys(value).length === 5 &&
      validPlan(value.scenes, chapters.length)
    );
  }
  return (
    value.version === 2 &&
    Object.keys(value).length === 6 &&
    "chapters" in value &&
    Array.isArray(value.chapters) &&
    value.chapters.length > 0 &&
    value.chapters.every(validTitle) &&
    validPlan(value.scenes, value.chapters.length) &&
    value.scenes.every((s) => validTitle(s.title))
  );
}

// Reject unknown schemas before the first write, including broken note references.
export function decode(raw: string | null): Workspace {
  if (raw === null) return initial;
  const data: unknown = JSON.parse(raw);
  if (!workspace(data)) throw new Error("Données locales incompatibles");
  return data;
}

export function through(data: Workspace) {
  return data.guarded
    ? data.scenes.slice(
        0,
        data.scenes.findIndex((s) => s.id === data.active) + 1,
      )
    : data.scenes;
}

export function addScene(
  data: Workspace,
  id: string,
  title: string,
): Workspace {
  const clean = data.version === 2 ? cleanTitle(title) : title.trim();
  const chapter = data.scenes.find((s) => s.id === data.active)?.chapter;
  if (!chapter || !id || data.scenes.some((s) => s.id === id) || !clean)
    return data;
  const index = data.scenes.map((s) => s.chapter).lastIndexOf(chapter) + 1;
  const scenes = [...data.scenes];
  scenes.splice(index, 0, { chapter, id, title: clean, text: "" });
  return { ...data, scenes, active: id };
}

export function addChapter(data: Novel, id: string, title: string): Novel {
  const clean = cleanTitle(title);
  if (!clean || !id || data.scenes.some((s) => s.id === id)) return data;
  const nextChapters = [...data.chapters, clean];
  const scene: Scene = {
    id,
    chapter: nextChapters.length,
    title: "Scène 1",
    text: "",
  };
  return {
    ...data,
    chapters: nextChapters,
    scenes: [...data.scenes, scene],
    active: id,
  };
}

export function rename(
  data: Novel,
  target: "chapter" | "scene",
  title: string,
): Novel {
  const clean = cleanTitle(title);
  const active = data.scenes.find((s) => s.id === data.active);
  if (!clean || !active) return data;
  if (target === "chapter") {
    const next = [...data.chapters];
    next[active.chapter - 1] = clean;
    return { ...data, chapters: next };
  }
  return {
    ...data,
    scenes: data.scenes.map((s) => (s === active ? { ...s, title: clean } : s)),
  };
}

export function search(data: Workspace, query: string) {
  const titles = data.version === 2 ? data.chapters : chapters;
  const needle = query.toLowerCase();
  return through(data).filter((s) =>
    [s.title, titles[s.chapter - 1] ?? "", s.text].some((text) =>
      text.toLowerCase().includes(needle),
    ),
  );
}

export function names(text: string) {
  return Array.from(
    text.matchAll(/(?<![\p{L}\p{M}])Maëlle(?![\p{L}\p{M}])/giu),
    (m) => m.index,
  );
}

export function words(text: string) {
  return text.match(/[\p{L}\p{N}]+(?:[-’'][\p{L}\p{N}]+)*/gu)?.length ?? 0;
}
