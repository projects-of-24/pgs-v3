"use client";

import { useRef } from "react";
import { CODE_LENGTH } from "@/lib/login-code-rules";

/** Six one-digit boxes. Typing moves on, Backspace moves back, pasting fills them all; phones offer the emailed code. */
export function CodeBoxes({ value, onChange, invalid, label }: { value: string; onChange: (value: string) => void; invalid: boolean; label: string }) {
  const boxes = useRef<Array<HTMLInputElement | null>>([]);
  // value keeps each box's place: an empty box is a space ("12 456").
  const digits = Array.from({ length: CODE_LENGTH }, (_, index) => (value[index] ?? "").trim());
  const send = (next: string[]) => onChange(next.map((digit) => digit || " ").join("").trimEnd());

  const put = (from: number, typed: string) => {
    const clean = typed.replace(/\D/g, "");
    if (!clean) return;
    const next = [...digits];
    clean.slice(0, CODE_LENGTH - from).split("").forEach((digit, offset) => { next[from + offset] = digit; });
    send(next);
    boxes.current[Math.min(from + clean.length, CODE_LENGTH - 1)]?.focus();
  };

  return (
    <div className="pgs-login__code" role="group" aria-label={label} data-invalid={invalid}>
      {digits.map((digit, index) => (
        <input
          key={index}
          ref={(element) => { boxes.current[index] = element; }}
          inputMode="numeric"
          autoComplete={index === 0 ? "one-time-code" : "off"}
          pattern="[0-9]*"
          maxLength={index === 0 ? CODE_LENGTH : 1}
          aria-label={`Digit ${index + 1} of ${CODE_LENGTH}`}
          aria-invalid={invalid}
          value={digit}
          autoFocus={index === 0}
          onFocus={(event) => event.target.select()}
          onChange={(event) => {
            const typed = event.target.value;
            if (!typed) {
              const next = [...digits];
              next[index] = "";
              send(next);
              return;
            }
            put(index, typed.length > 1 && typed.startsWith(digit) ? typed.slice(digit.length) : typed);
          }}
          onKeyDown={(event) => {
            if (event.key === "Backspace" && !digit && index > 0) {
              event.preventDefault();
              const next = [...digits];
              next[index - 1] = "";
              send(next);
              boxes.current[index - 1]?.focus();
            } else if (event.key === "ArrowLeft" && index > 0) boxes.current[index - 1]?.focus();
            else if (event.key === "ArrowRight" && index < CODE_LENGTH - 1) boxes.current[index + 1]?.focus();
          }}
          onPaste={(event) => {
            event.preventDefault();
            put(0, event.clipboardData.getData("text"));
          }}
        />
      ))}
    </div>
  );
}
