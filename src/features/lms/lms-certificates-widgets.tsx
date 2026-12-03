"use client";

import { useRouter } from "next/navigation";
import { useRef, useState, type FormEvent, type ReactNode } from "react";
import { Upload } from "lucide-react";
import {
  completionSummary,
  LMS_SIGNATURE_MAX_BYTES,
  LMS_SIGNATURE_TYPES,
  LmsCertificatePaper,
  type LmsCertificateTemplate,
  type LmsCompletionRules
} from "@/features/lms/lms-certificates";
import { teachApi } from "@/features/lms/lms-teach-client";
import { lmsAskReason } from "@/features/lms/lms-dialog";

type Status = { kind: "ok" | "error"; text: string } | null;

function StatusLine({ status }: { status: Status }) {
  return (
    <p className={`ops-lms-status ${status ? `ops-lms-status--${status.kind}` : ""}`} role={status?.kind === "error" ? "alert" : "status"} aria-live="polite">
      {status?.text ?? ""}
    </p>
  );
}

function Row({ label, hint, children }: { label: string; hint?: string; children: ReactNode }) {
  return (
    <div className="ops-lms-rule-row">
      <div>
        <p className="ops-lms-rule-label">{label}</p>
        {hint ? <p className="ops-lms-hint">{hint}</p> : null}
      </div>
      <div className="ops-lms-rule-controls">{children}</div>
    </div>
  );
}

/** Admin: what counts as completed, certificate on/off and ID prefix, access length (as OAS). */
export function LmsCompletionRulesForm({ initial, saved }: { initial: LmsCompletionRules; saved: boolean }) {
  const router = useRouter();
  const [form, setForm] = useState<LmsCompletionRules>(initial);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<Status>(null);
  const set = <K extends keyof LmsCompletionRules>(key: K, value: LmsCompletionRules[K]) => {
    setMessage(null);
    setForm((now) => ({ ...now, [key]: value }));
  };

  async function save(event: FormEvent) {
    event.preventDefault();
    const months = Number(form.access_months);
    if (!Number.isInteger(months) || months < 1 || months > 120) return setMessage({ kind: "error", text: "A fixed period is 1 to 120 months." });
    if (!/^[A-Z0-9]{1,12}$/.test(form.certificate_prefix.trim())) return setMessage({ kind: "error", text: "The ID prefix is 1 to 12 letters or numbers." });
    setBusy(true);
    const result = await teachApi("/api/lms/admin/completion/rules", "PUT", { ...form, access_months: months, certificate_prefix: form.certificate_prefix.trim() });
    setBusy(false);
    if (!result.ok) return setMessage({ kind: "error", text: result.message });
    const changed = Array.isArray(result.data.changed) ? result.data.changed.length : 0;
    setMessage({ kind: "ok", text: changed ? "Rules saved. Every learner's progress follows them now." : "Saved. Nothing had changed." });
    router.refresh();
  }

  const lessons = form.progress_counts === "all" ? "of all lessons" : "of required lessons";
  return (
    <form className="ops-lms-rules" onSubmit={save} aria-label="Completion rules" noValidate>
      <Row label="What counts toward progress" hint="Used for the % learners see.">
        <fieldset className="ops-lms-radios">
          <legend className="ops:sr-only">What counts toward progress</legend>
          <label className="ops-lms-radio">
            <input type="radio" name="progress_counts" checked={form.progress_counts === "required"} disabled={busy} onChange={() => set("progress_counts", "required")} />
            <span>
              Required lessons only
              <small>Optional lessons don&apos;t change the %. Creators mark lessons required in the builder.</small>
            </span>
          </label>
          <label className="ops-lms-radio">
            <input type="radio" name="progress_counts" checked={form.progress_counts === "all"} disabled={busy} onChange={() => set("progress_counts", "all")} />
            <span>
              Every lesson
              <small>Optional lessons count too.</small>
            </span>
          </label>
        </fieldset>
      </Row>
      <Row label="Complete at" hint="When the course counts as finished.">
        <div className="ops-lms-range">
          <input
            type="range"
            min={50}
            max={100}
            step={5}
            aria-label="Complete at, in percent"
            value={form.complete_at}
            disabled={busy}
            onChange={(event) => set("complete_at", Number(event.target.value))}
          />
          <strong>{form.complete_at}%</strong>
          <span className="ops-lms-hint">{lessons}</span>
        </div>
      </Row>
      <Row label="Certificate" hint="Issued on completion. Wording below; creators only upload their signature.">
        <label className="ops-lms-radio">
          <input type="checkbox" checked={form.certificate_enabled} disabled={busy} onChange={(event) => set("certificate_enabled", event.target.checked)} />
          <span>Issue a certificate when a learner completes a course</span>
        </label>
        <label className="ops-lms-inline">
          <span>ID prefix</span>
          <input
            className="ops-lms-input ops-lms-input--short"
            maxLength={12}
            value={form.certificate_prefix}
            disabled={busy || !form.certificate_enabled}
            onChange={(event) => set("certificate_prefix", event.target.value.toUpperCase().replace(/[^A-Z0-9]/g, ""))}
          />
          <small className="ops-lms-hint">e.g. {form.certificate_prefix || "PGS"}-1A2B-3C4D</small>
        </label>
      </Row>
      <Row label="Access length" hint="How long a learner keeps the course.">
        <fieldset className="ops-lms-radios">
          <legend className="ops:sr-only">Access length</legend>
          <label className="ops-lms-radio">
            <input type="radio" name="access_length" checked={form.access_length === "lifetime"} disabled={busy} onChange={() => set("access_length", "lifetime")} />
            <span>
              Lifetime
              <small>Never expires.</small>
            </span>
          </label>
          <label className="ops-lms-radio">
            <input type="radio" name="access_length" checked={form.access_length === "fixed"} disabled={busy} onChange={() => set("access_length", "fixed")} />
            <span className="ops-lms-inline">
              Fixed period
              <input
                className="ops-lms-input ops-lms-input--short"
                type="number"
                inputMode="numeric"
                min={1}
                max={120}
                aria-label="Fixed period, in months"
                value={form.access_months}
                disabled={busy}
                onChange={(event) => set("access_months", Number(event.target.value))}
              />
              months
            </span>
          </label>
          <label className="ops-lms-radio">
            <input type="radio" name="access_length" checked={form.access_length === "teacher"} disabled={busy} onChange={() => set("access_length", "teacher")} />
            <span>
              Creator picks per course
              <small>The creator chooses lifetime or 1 to 120 months on Pricing and access.</small>
            </span>
          </label>
        </fieldset>
      </Row>
      <div className="ops-lms-note" role="note">
        <strong>What learners get</strong>
        <br />
        {completionSummary(form)}
        <br />
        <small className="ops-lms-hint">
          Progress and certificate rules apply to everyone straight away, learners already on a course too. Access length applies to courses created from now on.
        </small>
      </div>
      <div className="ops-lms-actions" style={{ justifyContent: "flex-start" }}>
        <button type="submit" className="ops-lms-btn" disabled={busy}>
          Save rules
        </button>
        {!saved && message?.kind !== "ok" ? <span className="ops-lms-hint">Not saved yet: these are the defaults.</span> : null}
      </div>
      <StatusLine status={message} />
    </form>
  );
}

const TEMPLATE_FIELDS: [keyof LmsCertificateTemplate, string, number][] = [
  ["title", "Title", 40],
  ["subtitle", "Subtitle", 60],
  ["name_line", "Line above the name", 60],
  ["course_line", "Course line", 120],
  ["signature_role", "Role under the signature", 60]
];

/** Admin: the one certificate wording every course uses, with a live preview. */
export function LmsCertificateTemplateForm({ initial, saved }: { initial: LmsCertificateTemplate; saved: boolean }) {
  const router = useRouter();
  const [lines, setLines] = useState<LmsCertificateTemplate>(initial);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<Status>(null);

  async function save(event: FormEvent) {
    event.preventDefault();
    if (!lines.title.trim()) return setMessage({ kind: "error", text: "Give the certificate a title." });
    setBusy(true);
    const result = await teachApi("/api/lms/admin/completion/template", "PUT", lines);
    setBusy(false);
    if (!result.ok) return setMessage({ kind: "error", text: result.message });
    const changed = Array.isArray(result.data.changed) ? result.data.changed.length : 0;
    setMessage({ kind: "ok", text: changed ? "Certificate wording saved. Every certificate uses it now." : "Saved. Nothing had changed." });
    router.refresh();
  }

  return (
    <form className="ops-lms-cert-grid" onSubmit={save} aria-label="Certificate template" noValidate>
      <div className="ops-lms-form-grid" style={{ gridTemplateColumns: "1fr", alignContent: "start" }}>
        {TEMPLATE_FIELDS.map(([key, label, max]) => (
          <label key={key} className="ops-lms-field">
            <span>{label}</span>
            <input
              className="ops-lms-input"
              value={lines[key]}
              maxLength={max}
              disabled={busy}
              onChange={(event) => {
                setMessage(null);
                setLines((now) => ({ ...now, [key]: event.target.value }));
              }}
            />
            {key === "course_line" ? <small>{"{course}"} becomes the course title.</small> : null}
          </label>
        ))}
        <div className="ops-lms-actions" style={{ justifyContent: "flex-start" }}>
          <button type="submit" className="ops-lms-btn" disabled={busy}>
            Save certificate wording
          </button>
          {!saved && message?.kind !== "ok" ? <span className="ops-lms-hint">Not saved yet: these are the defaults.</span> : null}
        </div>
        <StatusLine status={message} />
      </div>
      <div>
        <p className="ops-lms-hint" style={{ marginTop: 0 }}>
          Preview with sample details
        </p>
        <LmsCertificatePaper template={lines} />
      </div>
    </form>
  );
}

/** Admin: approve, or reject with a reason the creator sees. */
export function LmsSignatureDecision({ id, name }: { id: string; name: string }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function decide(approve: boolean) {
    let reason = "";
    if (!approve) {
      const words = await lmsAskReason({
        title: `Reject ${name}'s signature?`,
        text: "They see your reason and can upload a new one.",
        label: "Reason",
        confirm: "Reject",
        danger: true
      });
      if (words === null) return;
      reason = words;
    }
    setBusy(true);
    const result = await teachApi(`/api/lms/admin/signatures/${id}/${approve ? "approve" : "reject"}`, "POST", { reason });
    setBusy(false);
    if (!result.ok) return setError(result.message);
    router.refresh();
  }

  return (
    <span className="ops-lms-actions">
      <button type="button" className="ops-lms-btn" disabled={busy} aria-label={`Approve ${name}'s signature`} onClick={() => void decide(true)}>
        Approve
      </button>
      <button type="button" className="ops-lms-icon-btn ops-lms-icon-btn--danger" disabled={busy} aria-label={`Reject ${name}'s signature`} onClick={() => void decide(false)}>
        Reject
      </button>
      {error ? (
        <span className="ops-lms-error" role="alert">
          {error}
        </span>
      ) : null}
    </span>
  );
}

/** Creator: upload a signature picture (PNG, JPEG or WebP, up to 250 KB). */
export function LmsSignatureUpload({ hasAny }: { hasAny: boolean }) {
  const router = useRouter();
  const input = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<Status>(null);

  async function upload(file: File | undefined) {
    if (input.current) input.current.value = "";
    if (!file) return;
    if (!(LMS_SIGNATURE_TYPES as readonly string[]).includes(file.type)) return setMessage({ kind: "error", text: "Choose a PNG, JPEG or WebP picture." });
    if (file.size > LMS_SIGNATURE_MAX_BYTES) return setMessage({ kind: "error", text: "This signature is too big: 250 KB at most." });
    setBusy(true);
    setMessage(null);
    const form = new FormData();
    form.append("file", file);
    let answer: { ok?: boolean; message?: string } = {};
    try {
      const response = await fetch("/api/lms/teach/signature", { method: "POST", body: form, credentials: "same-origin" });
      answer = await response.json().catch(() => ({}));
      if (!response.ok) answer.ok = false;
    } catch {
      answer = { ok: false, message: "The upload stopped. Check your connection and try again." };
    }
    setBusy(false);
    if (!answer.ok) return setMessage({ kind: "error", text: answer.message || "Couldn't upload the signature." });
    setMessage({ kind: "ok", text: "Uploaded. An LMS admin checks it before it goes on your certificates." });
    router.refresh();
  }

  return (
    <div style={{ display: "grid", gap: 8 }}>
      <input
        ref={input}
        type="file"
        className="ops:sr-only"
        accept={LMS_SIGNATURE_TYPES.join(",")}
        aria-label="Signature picture"
        tabIndex={-1}
        onChange={(event) => void upload(event.target.files?.[0])}
      />
      <div>
        <button type="button" className="ops-lms-btn" disabled={busy} onClick={() => input.current?.click()}>
          <Upload aria-hidden="true" width={16} height={16} />
          {busy ? "Uploading…" : hasAny ? "Upload a new signature" : "Upload signature"}
        </button>
      </div>
      <small className="ops-lms-hint">A PNG with a transparent background works best. Up to 250 KB.</small>
      <StatusLine status={message} />
    </div>
  );
}
