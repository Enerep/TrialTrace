"use client";

import { useRouter } from "next/navigation";
import { useEffect, useId, useRef, useState } from "react";
import { ArrowRight, Search } from "lucide-react";

type Kind = "drug" | "condition";

/** A suggestion. Targets carry their full name, shown beside the symbol. */
interface Item {
  label: string;
  target?: { symbol: string; name: string };
}

const key = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, "");

/**
 * Suggestions from /api/suggest. The drug field also offers targets: they arrive separately
 * (Open Targets is slower than the registry's dictionary), below the drugs, except a target
 * whose symbol is exactly what was typed, which goes first.
 */
function useSuggestions(kind: Kind, q: string, enabled: boolean) {
  const [items, setItems] = useState<{ q: string; names: string[]; targets: Item["target"][] }>({ q: "", names: [], targets: [] });
  useEffect(() => {
    const text = q.trim();
    if (!enabled || text.length < 2) return;
    const ctrl = new AbortController();
    const get = <T,>(k: string) =>
      fetch(`/api/suggest?kind=${k}&q=${encodeURIComponent(text)}`, { signal: ctrl.signal })
        .then((r) => (r.ok ? r.json() : []))
        .catch(() => []) as Promise<T[]>;
    const t = setTimeout(() => {
      get<string>(kind).then((names) => !ctrl.signal.aborted && setItems((s) => ({ q: text, names, targets: s.q === text ? s.targets : [] })));
      if (kind === "drug") get<NonNullable<Item["target"]>>("target").then((targets) => !ctrl.signal.aborted && setItems((s) => ({ q: text, names: s.q === text ? s.names : [], targets })));
    }, 140);
    return () => {
      clearTimeout(t);
      ctrl.abort();
    };
  }, [kind, q, enabled]);
  if (!enabled || q.trim().length < 2) return [];
  const want = key(q);
  const targets = items.targets.filter((x): x is NonNullable<Item["target"]> => !!x).map((t) => ({ label: t.symbol, target: t }));
  const exact = targets.filter((t) => key(t.label) === want);
  const names = items.names.map((label) => ({ label })).slice(0, targets.length ? 6 : 8);
  return [...exact, ...names, ...targets.filter((t) => !exact.includes(t))] as Item[];
}

function AutoField({
  kind,
  value,
  onChange,
  placeholder,
  size,
  inputRef,
  onSubmit,
  onPickTarget,
  badge,
}: {
  kind: Kind;
  value: string;
  onChange: (v: string) => void;
  /** Drug field: a target suggestion was picked. */
  onPickTarget?: (t: { symbol: string; name: string }) => void;
  /** Shown inside the field, e.g. "target". */
  badge?: string;
  placeholder: string;
  size: "hero" | "compact";
  inputRef?: React.RefObject<HTMLInputElement | null>;
  onSubmit: () => void;
}) {
  const id = useId();
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(-1);
  const items = useSuggestions(kind, value, open);
  const show = open && items.length > 0;

  const pick = (item: Item) => {
    onChange(item.label);
    if (item.target) onPickTarget?.(item.target);
    setOpen(false);
    setActive(-1);
  };

  const hero = size === "hero";

  return (
    <span className={hero ? "relative inline-grid max-w-full align-baseline" : "relative inline-block min-w-0 flex-1"}>
      {hero && (
        // Invisible sizer: the grid cell takes the width of the text, the input fills it.
        <span aria-hidden className="invisible col-start-1 row-start-1 whitespace-pre border-b-2 px-2 font-serif italic">
          {value || placeholder}
        </span>
      )}
      <input
        ref={inputRef}
        id={id}
        role="combobox"
        aria-expanded={show}
        aria-controls={`${id}-list`}
        aria-autocomplete="list"
        aria-label={kind === "drug" ? "Drug or target" : "Disease or condition"}
        autoComplete="off"
        spellCheck={false}
        size={1}
        value={value}
        placeholder={placeholder}
        className={
          hero
            ? "col-start-1 row-start-1 w-full min-w-0 border-b-2 border-dashed border-line-2 bg-transparent px-2 text-center font-serif italic text-ink placeholder:text-muted/60 focus:border-solid focus:border-accent focus:outline-none"
            : "w-full min-w-0 rounded-md bg-transparent px-2 py-1.5 text-sm placeholder:text-muted focus:outline-none"
        }
        onChange={(e) => {
          onChange(e.target.value);
          setOpen(true);
          setActive(-1);
        }}
        onFocus={() => setOpen(true)}
        onBlur={() => setTimeout(() => setOpen(false), 120)}
        onKeyDown={(e) => {
          if (e.key === "ArrowDown" && show) {
            e.preventDefault();
            setActive((a) => Math.min(items.length - 1, a + 1));
          } else if (e.key === "ArrowUp" && show) {
            e.preventDefault();
            setActive((a) => Math.max(-1, a - 1));
          } else if (e.key === "Enter") {
            if (show && active >= 0) {
              e.preventDefault();
              pick(items[active]);
            } else {
              e.preventDefault();
              setOpen(false);
              onSubmit();
            }
          } else if (e.key === "Escape") {
            setOpen(false);
          }
        }}
      />
      {badge && (
        <span className={`pointer-events-none select-none rounded bg-accent/10 font-sans text-[10px] font-semibold uppercase not-italic tracking-wide text-accent ${hero ? "absolute -top-1 right-0 px-1 py-px" : "absolute right-1.5 top-1/2 -translate-y-1/2 px-1 py-0.5"}`}>
          {badge}
        </span>
      )}
      {show && (
        <ul
          id={`${id}-list`}
          role="listbox"
          className={`absolute left-0 top-full z-40 mt-2 min-w-[16rem] overflow-hidden rounded-xl border border-line bg-card py-1 text-left font-sans not-italic shadow-xl shadow-black/5 ${hero ? "text-base" : "text-sm"}`}
        >
          {items.map((s, i) => (
            <li
              key={`${s.target ? "t" : "n"}:${s.label}`}
              role="option"
              aria-selected={i === active}
              onMouseDown={(e) => {
                e.preventDefault();
                pick(s);
              }}
              onMouseEnter={() => setActive(i)}
              className={`flex cursor-pointer items-baseline gap-2 px-3 py-2 ${i === active ? "bg-paper-2 text-ink" : "text-ink-2"}`}
            >
              <span className="shrink-0">{s.label}</span>
              {s.target && (
                <>
                  <span className="min-w-0 truncate text-xs text-muted">{s.target.name}</span>
                  <span className="ml-auto shrink-0 rounded bg-accent/10 px-1 py-px text-[10px] font-semibold uppercase tracking-wide text-accent">Target</span>
                </>
              )}
            </li>
          ))}
        </ul>
      )}
    </span>
  );
}

export function SearchSentence({
  initialDrug = "",
  initialTarget = "",
  initialCondition = "",
  size = "hero",
}: {
  initialDrug?: string;
  initialTarget?: string;
  initialCondition?: string;
  size?: "hero" | "compact";
}) {
  const router = useRouter();
  const [drug, setDrug] = useState(initialTarget || initialDrug);
  // The first field holds a target when its text is still the symbol that was picked (or came from the URL).
  const [picked, setPicked] = useState<{ symbol: string; name: string | null } | null>(initialTarget ? { symbol: initialTarget, name: null } : null);
  const isTarget = !!picked && key(drug) === key(picked.symbol);
  const [condition, setCondition] = useState(initialCondition);
  const [nudge, setNudge] = useState(false);
  const drugRef = useRef<HTMLInputElement>(null);

  // "/" focuses search from anywhere
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const el = e.target as HTMLElement;
      if (e.key === "/" && !["INPUT", "TEXTAREA"].includes(el.tagName) && !el.isContentEditable) {
        e.preventDefault();
        drugRef.current?.focus();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  const submit = () => {
    const d = drug.trim();
    const c = condition.trim();
    if (!d && !c) {
      setNudge(true);
      drugRef.current?.focus();
      setTimeout(() => setNudge(false), 900);
      return;
    }
    const p = new URLSearchParams();
    if (d) p.set(isTarget ? "target" : "drug", d);
    if (c) p.set("condition", c);
    router.push(`/search?${p}`);
  };

  if (size === "compact") {
    return (
      <form
        onSubmit={(e) => {
          e.preventDefault();
          submit();
        }}
        className="flex w-full max-w-2xl items-center gap-1 rounded-lg border border-line bg-card pl-2 shadow-sm focus-within:border-accent"
      >
        <Search size={15} className="shrink-0 text-muted" />
        <AutoField
          kind="drug"
          value={drug}
          onChange={setDrug}
          onPickTarget={setPicked}
          badge={isTarget ? "target" : undefined}
          placeholder="Drug or target"
          size="compact"
          inputRef={drugRef}
          onSubmit={submit}
        />
        <span className="shrink-0 text-xs text-muted">×</span>
        <AutoField kind="condition" value={condition} onChange={setCondition} placeholder="Disease" size="compact" onSubmit={submit} />
        <button type="submit" className="m-1 shrink-0 rounded-md bg-ink px-3 py-1 text-xs font-medium text-paper hover:opacity-90">
          Trace
        </button>
      </form>
    );
  }

  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        submit();
      }}
      className="w-full"
    >
      <div className={`font-serif text-[clamp(2rem,5.4vw,4.25rem)] leading-[1.25] tracking-tight text-ink transition-transform ${nudge ? "animate-pulse" : ""}`}>
        Has{" "}
        <AutoField
          kind="drug"
          value={drug}
          onChange={setDrug}
          onPickTarget={setPicked}
          badge={isTarget ? "target" : undefined}
          placeholder="any drug"
          size="hero"
          inputRef={drugRef}
          onSubmit={submit}
        />{" "}
        been tried for{" "}
        <AutoField kind="condition" value={condition} onChange={setCondition} placeholder="any disease" size="hero" onSubmit={submit} />?
      </div>
      <div className="mt-8 flex flex-wrap items-center justify-center gap-x-6 gap-y-3">
        <button
          type="submit"
          className="group inline-flex items-center gap-2 rounded-full bg-ink px-6 py-3 text-base font-medium text-paper shadow-lg shadow-black/10 transition hover:-translate-y-0.5 hover:shadow-xl"
        >
          Trace the evidence
          <ArrowRight size={18} className="transition group-hover:translate-x-0.5" />
        </button>
        <p className="max-w-md text-left text-sm text-muted">
          {isTarget ? (
            <>Searching every drug that acts on {picked?.name ? `${picked.symbol} (${picked.name})` : picked?.symbol}. </>
          ) : (
            <>Fill in one or both. A drug alone maps every indication it was tried in; type a target like PCSK9 to cover every drug acting on it. A disease alone lists every drug tried for it. </>
          )}
          <kbd className="rounded border border-line bg-card px-1.5 py-0.5 font-mono text-[11px]">/</kbd> focuses search.
        </p>
      </div>
    </form>
  );
}
