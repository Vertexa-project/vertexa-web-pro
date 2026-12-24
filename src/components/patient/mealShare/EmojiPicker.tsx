// Seletor limitado ao conjunto Twemoji embutido (biblioteca do cliente).
import { useState } from "react";

import { Button } from "@/components/ui/button";
import { useListInView } from "@/hooks/useListInView";
import { TWEMOJI_SET } from "@/lib/domain/mealShare/emojiSet";
import { Emoji } from "./Emoji";

export function EmojiPicker({ value, onChange, label }: { value: string; onChange: (e: string) => void; label: string }) {
  const [open, setOpen] = useState(false);
  const listRef = useListInView<HTMLDivElement>(open, 0);
  return (
    <div className="relative" onKeyDown={(e) => { if (e.key === "Escape") setOpen(false); }} onBlur={(e) => { if (!e.currentTarget.contains(e.relatedTarget)) setOpen(false); }}>
      <Button type="button" variant="outline" size="icon" aria-label={`${label}: ${value || "escolher"}`} aria-haspopup="listbox" aria-expanded={open} onClick={() => setOpen((o) => !o)} className="text-xl">
        <Emoji value={value} />
      </Button>
      {open ? (
        <div ref={listRef} role="listbox" aria-label={label} onMouseDown={(e) => e.preventDefault()} className="absolute left-0 top-11 z-30 grid w-[17.5rem] max-w-[80vw] grid-cols-7 gap-1 rounded-md border bg-popover p-2 shadow-md">
          {TWEMOJI_SET.map((e) => (
            <button
              key={e}
              type="button"
              role="option"
              aria-selected={e === value}
              aria-label={e}
              onClick={() => {
                onChange(e);
                setOpen(false);
              }}
              className={`flex h-9 w-9 items-center justify-center rounded text-xl hover:bg-accent ${e === value ? "bg-accent" : ""}`}
            >
              <Emoji value={e} />
            </button>
          ))}
        </div>
      ) : null}
    </div>
  );
}
