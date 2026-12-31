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
export interface Workspace {
  version: 1;
  scenes: Scene[];
  active: string;
  notes: Note[];
  guarded: boolean;
}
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
export const initial: Workspace = {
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

function sceneValid(value: unknown): value is Scene {
  return (
    typeof value === "object" &&
    value !== null &&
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
    value.chapter >= 1 &&
    value.chapter <= chapters.length
  );
}

// Reject unknown schemas before the first write, including broken note references.
export function decode(raw: string | null): Workspace {
  if (raw === null) return initial;
  const data: unknown = JSON.parse(raw);
  if (
    typeof data === "object" &&
    data !== null &&
    "version" in data &&
    data.version === 1 &&
    "scenes" in data &&
    Array.isArray(data.scenes) &&
    data.scenes.every(sceneValid) &&
    "active" in data &&
    typeof data.active === "string" &&
    "guarded" in data &&
    typeof data.guarded === "boolean" &&
    "notes" in data &&
    Array.isArray(data.notes)
  ) {
    const scenes: Scene[] = data.scenes;
    const ids = new Set(scenes.map((s) => s.id));
    const valid = (v: unknown): v is Note =>
      typeof v === "object" &&
      v !== null &&
      "scene" in v &&
      typeof v.scene === "string" &&
      ids.has(v.scene) &&
      "body" in v &&
      typeof v.body === "string";
    if (
      ids.size === scenes.length &&
      ids.has(data.active) &&
      chapters.every((_, i) => scenes.some((s) => s.chapter === i + 1)) &&
      scenes.every((s, i) => s.chapter >= (scenes[i - 1]?.chapter ?? 1)) &&
      data.notes.every(valid)
    ) {
      return {
        version: 1,
        scenes,
        active: data.active,
        guarded: data.guarded,
        notes: data.notes,
      };
    }
  }
  throw new Error("Données locales incompatibles");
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
  const chapter = data.scenes.find((s) => s.id === data.active)?.chapter;
  if (!chapter || data.scenes.some((s) => s.id === id) || !title.trim())
    return data;
  const index = data.scenes.map((s) => s.chapter).lastIndexOf(chapter) + 1;
  const scenes = [...data.scenes];
  scenes.splice(index, 0, { chapter, id, title: title.trim(), text: "" });
  return { ...data, scenes, active: id };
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
