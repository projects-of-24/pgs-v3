"use client";

/**
 * In-page pop-ups in place of the browser's confirm / prompt, as OAS's ReasonDialog: a modal
 * <dialog> with a title, a line of text, an optional reason box and Cancel / confirm buttons.
 * The first field (or the confirm button) takes the focus; Escape or Cancel closes it and the
 * focus goes back to the button that opened it.
 *
 *   if (!(await lmsConfirm({ title: "Delete lesson?", confirm: "Delete", danger: true }))) return;
 *   const reason = await lmsAskReason({ title: "Archive course?", label: "Reason", min: 3 });
 */
import { useEffect, useId, useRef, useState } from "react";
import { createRoot } from "react-dom/client";

type Base = { title: string; text?: string; confirm?: string; cancel?: string; danger?: boolean };
export type LmsConfirmOptions = Base;
export type LmsReasonOptions = Base & { label: string; min?: number; optional?: boolean; max?: number; placeholder?: string; initial?: string };

type DialogProps = Base & {
  reason?: { label: string; min: number; optional: boolean; max: number; placeholder?: string; initial: string };
  onDone: (value: string | null) => void;
};

function LmsDialog({ title, text, confirm = "OK", cancel = "Cancel", danger = false, reason, onDone }: DialogProps) {
  const dialog = useRef<HTMLDialogElement>(null);
  const field = useRef<HTMLTextAreaElement>(null);
  const button = useRef<HTMLButtonElement>(null);
  const [value, setValue] = useState(reason?.initial ?? "");
  const [error, setError] = useState<string | null>(null);
  const titleId = useId();
  const textId = useId();
  const fieldId = useId();

  useEffect(() => {
    const el = dialog.current;
    if (el && !el.open) el.showModal?.();
    (field.current ?? button.current)?.focus();
  }, []);

  return (
    <dialog
      ref={dialog}
      className="ops-lms-dialog"
      aria-labelledby={titleId}
      aria-describedby={text ? textId : undefined}
      onCancel={(event) => {
        event.preventDefault();
        onDone(null);
      }}
    >
      <form
        className="ops-lms-dialog-card"
        noValidate
        onSubmit={(event) => {
          event.preventDefault();
          if (!reason) return onDone("");
          const words = value.trim();
          if (!reason.optional && words.length < reason.min) {
            setError(reason.min > 1 ? `Write at least ${reason.min} characters.` : "Write a reason first.");
            field.current?.focus();
            return;
          }
          onDone(words);
        }}
      >
        <h2 id={titleId} className="ops-lms-dialog-title">
          {title}
        </h2>
        {text ? (
          <p id={textId} className="ops-lms-dialog-text">
            {text}
          </p>
        ) : null}
        {reason ? (
          <div className="ops-lms-dialog-field">
            <label htmlFor={fieldId}>{reason.label}</label>
            <textarea
              id={fieldId}
              ref={field}
              className="ops-lms-input ops-lms-textarea"
              rows={4}
              maxLength={reason.max}
              placeholder={reason.placeholder}
              value={value}
              aria-invalid={error ? true : undefined}
              onChange={(event) => {
                setValue(event.target.value);
                setError(null);
              }}
            />
            {error ? (
              <p className="ops-lms-error" role="alert">
                {error}
              </p>
            ) : null}
          </div>
        ) : null}
        <div className="ops-lms-dialog-actions">
          <button type="button" className="ops-lms-btn ops-lms-btn--ghost" onClick={() => onDone(null)}>
            {cancel}
          </button>
          <button ref={button} type="submit" className={danger ? "ops-lms-btn ops-lms-btn--danger" : "ops-lms-btn"}>
            {confirm}
          </button>
        </div>
      </form>
    </dialog>
  );
}

/** Shows the pop-up inside the operations shell (so its styles apply) and resolves when it closes. */
function open(props: Omit<DialogProps, "onDone">): Promise<string | null> {
  return new Promise((resolve) => {
    const opener = document.activeElement as HTMLElement | null;
    const host = document.createElement("div");
    host.className = "ops-lms ops-lms-dialog-host";
    (document.querySelector(".operations-root") ?? document.body).appendChild(host);
    const root = createRoot(host);
    const done = (value: string | null) => {
      root.unmount();
      host.remove();
      if (opener?.isConnected) opener.focus();
      resolve(value);
    };
    root.render(<LmsDialog {...props} onDone={done} />);
  });
}

/** Yes / no. Resolves true when confirmed. */
export async function lmsConfirm(options: LmsConfirmOptions): Promise<boolean> {
  return (await open(options)) !== null;
}

/** Asks for a reason. Resolves the trimmed words, or null when cancelled. */
export function lmsAskReason({ label, min = 1, optional = false, max = 500, placeholder, initial = "", ...base }: LmsReasonOptions): Promise<string | null> {
  return open({ ...base, reason: { label, min, optional, max, placeholder, initial } });
}
