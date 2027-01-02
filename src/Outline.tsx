import { AlignLeft, Bookmark, ChevronDown, ChevronRight } from "lucide-react";
import { useEffect, useRef } from "react";
import { acts, chapters, type Scene, type Workspace } from "./model";

interface OutlineProps {
  data: Workspace;
  scene: Scene;
  jump: (scene: Scene) => void;
  open: boolean[];
  toggle: (index: number) => void;
}

export function Outline({ data, scene, jump, open, toggle }: OutlineProps) {
  const active = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    active.current?.scrollIntoView({ block: "nearest" });
  }, [scene.id]);

  // Group once so a manuscript with many short chapters stays linear.
  const titles = data.version === 2 ? data.chapters : chapters;
  const groups = titles.map((): Scene[] => []);
  for (const item of data.scenes) groups[item.chapter - 1]!.push(item);
  function chapterRow(ch: number) {
    const list = groups[ch - 1]!;
    const current = ch === scene.chapter;
    return (
      <div key={ch}>
        <button
          className={"chapter " + (current ? "selected" : "")}
          onClick={() => jump(list[0]!)}
          title={titles[ch - 1]}
        >
          <span>{String(ch).padStart(2, "0")}</span>
          <b>{titles[ch - 1]}</b>
        </button>
        {current &&
          list.map((s) => (
            <button
              key={s.id}
              ref={s === scene ? active : null}
              aria-current={s === scene ? "page" : undefined}
              className="scene"
              onClick={() => jump(s)}
              title={s.title}
            >
              {s === scene ? <Bookmark fill="currentColor" /> : <AlignLeft />}
              <span>{s.title}</span>
            </button>
          ))}
      </div>
    );
  }
  return (
    <div className="tree">
      {data.version === 2
        ? titles.map((_, i) => chapterRow(i + 1))
        : acts.map((act, i) => (
            <section key={act.title}>
              <button
                className="act"
                aria-expanded={open[i]}
                onClick={() => toggle(i)}
              >
                {open[i] ? <ChevronDown /> : <ChevronRight />}
                {act.title}
              </button>
              {open[i] && act.chapters.map(chapterRow)}
            </section>
          ))}
    </div>
  );
}
