"use client";

import { useEffect, useLayoutEffect, useRef, useState, type KeyboardEvent } from "react";

/** Letters typed within this time are read as one word: "ne" goes to Nepal. */
const TYPING_GAP_MS = 800;

/**
 * The yellow dropdown. Closed: the chosen option. Open: the list lies on top of the line and the
 * send button (Figma 0:860), so opening it never moves or grows the popup.
 * A native <select> list is drawn by the system and cannot look like this, so it is an ARIA listbox.
 */
export function PopupDropdown({ id, labelId, options, value, onChange }: {
  id: string;
  labelId: string;
  /** null while they load. */
  options: string[] | null;
  value: string;
  onChange: (value: string) => void;
}) {
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(-1);
  /** Figma opens with nothing marked; the black band shows once the visitor has chosen. */
  const [chosen, setChosen] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);
  const buttonRef = useRef<HTMLButtonElement>(null);
  const listRef = useRef<HTMLUListElement>(null);
  const typed = useRef({ text: "", at: -TYPING_GAP_MS });
  const list = options ?? [];

  useLayoutEffect(() => {
    const box = listRef.current;
    if (!open || !box) return;
    // Never longer than the room left inside the card.
    const card = box.closest(".pgs-popup__card");
    const rect = box.getBoundingClientRect();
    if (card && rect.height) {
      const room = (card.getBoundingClientRect().bottom - rect.top - 10) * (box.offsetHeight / rect.height);
      if (room < box.offsetHeight) box.style.maxHeight = `${room}px`;
    }
    box.focus({ preventScroll: true });
    // On a small phone the popup scrolls: bring the whole list into view.
    box.scrollIntoView({ block: "nearest" });
    const onPointer = (event: PointerEvent) => {
      if (!rootRef.current?.contains(event.target as Node)) setOpen(false);
    };
    document.addEventListener("pointerdown", onPointer);
    return () => document.removeEventListener("pointerdown", onPointer);
  }, [open]);

  // Opening a long list starts at the chosen option, not at the top.
  useEffect(() => {
    if (open && chosen) document.getElementById(`${id}-opt-${list.indexOf(value)}`)?.scrollIntoView({ block: "nearest" });
    // Only when it opens.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  function moveTo(index: number) {
    setActive(index);
    document.getElementById(`${id}-opt-${index}`)?.scrollIntoView({ block: "nearest" });
  }

  function show(withKeyboard: boolean) {
    if (!list.length) return;
    setActive(withKeyboard ? Math.max(0, list.indexOf(value)) : -1);
    setOpen(true);
  }

  function hide() {
    setOpen(false);
    requestAnimationFrame(() => buttonRef.current?.focus());
  }

  function choose(index: number) {
    const option = list[index];
    if (option) {
      onChange(option);
      setChosen(true);
    }
    hide();
  }

  function onListKey(event: KeyboardEvent<HTMLUListElement>) {
    const last = list.length - 1;
    const typing = event.timeStamp - typed.current.at < TYPING_GAP_MS;
    const moves: Record<string, number> = {
      ArrowDown: Math.min(last, active + 1),
      ArrowUp: Math.max(0, active - 1),
      Home: 0,
      End: last
    };
    const move = moves[event.key];
    if (move !== undefined) {
      event.preventDefault();
      moveTo(move);
    } else if (event.key === "Enter" || (event.key === " " && !typing)) {
      event.preventDefault();
      choose(active);
    } else if (event.key === "Escape") {
      // Close only the list, not the whole popup.
      event.preventDefault();
      event.stopPropagation();
      hide();
    } else if (event.key === "Tab") setOpen(false);
    else if (event.key.length === 1 && !event.ctrlKey && !event.metaKey && !event.altKey) {
      event.preventDefault();
      const text = (typing ? typed.current.text : "") + event.key.toLowerCase();
      typed.current = { text, at: event.timeStamp };
      const match = list.findIndex((option) => option.toLowerCase().startsWith(text));
      if (match >= 0) moveTo(match);
    }
  }

  return (
    <div className="pgs-popup__select" ref={rootRef}>
      <div className="pgs-popup__anchor">
        <button
          ref={buttonRef}
          id={id}
          type="button"
          className="pgs-popup__box pgs-popup__current"
          aria-haspopup="listbox"
          aria-expanded={open}
          aria-controls={open ? `${id}-list` : undefined}
          tabIndex={open ? -1 : undefined}
          aria-labelledby={`${labelId} ${id}`}
          disabled={!options}
          onClick={(event) => show(event.detail === 0)}
          onKeyDown={(event) => {
            if (event.key === "ArrowDown" || event.key === "ArrowUp") {
              event.preventDefault();
              show(true);
            }
          }}
        >
          {options ? value : "Loading…"}
        </button>
        {open ? (
          <ul
            ref={listRef}
            id={`${id}-list`}
            role="listbox"
            tabIndex={-1}
            aria-labelledby={labelId}
            aria-activedescendant={active >= 0 ? `${id}-opt-${active}` : undefined}
            className="pgs-popup__box pgs-popup__options"
            onKeyDown={onListKey}
          >
            {list.map((option, index) => (
              <li
                key={option}
                id={`${id}-opt-${index}`}
                role="option"
                aria-selected={option === value}
                className={`pgs-popup__option${index === active ? " is-active" : ""}${chosen && option === value ? " is-chosen" : ""}`}
                onPointerEnter={() => setActive(index)}
                onPointerLeave={() => setActive(-1)}
                onClick={() => choose(index)}
              >
                {option}
              </li>
            ))}
          </ul>
        ) : null}
      </div>
      <button type="button" className="pgs-popup__chev" tabIndex={-1} aria-hidden="true" onClick={() => (open ? hide() : show(false))}>
        <img src="/assets/img/popups/chevron.svg" alt="" />
      </button>
    </div>
  );
}
