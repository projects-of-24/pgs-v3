/**
 * B10 (2026-12-29, owner pick "small own renderer"): markdown for Loopboard card text and thread replies.
 *
 * Safe by construction: it only ever returns React elements and text (React escapes all text),
 * never raw HTML, so pasted <script> or <img onerror> shows as plain text.
 * Supported: **bold**, *italic* / _italic_, `code`, "- " / "* " bullet lists, "1. " numbered lists,
 * [text](https://…) links, bare https:// links, blank line = new paragraph, line break = <br>.
 * Links: https only, no user:password@, open in a new tab with noopener/noreferrer/nofollow.
 * Not supported on purpose: headings, tables, images (no remote images), HTML.
 */
import { Fragment, type ReactNode } from "react";

const MAX_DEPTH = 3;

/** https only, a real host, no credentials. Anything else renders as plain text. */
export function safeHref(raw: string): string | null {
  try {
    const url = new URL(raw);
    if (url.protocol !== "https:" || !url.hostname || url.username || url.password) return null;
    return url.toString();
  } catch {
    return null;
  }
}

const escapeRe = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** Plain text with mentioned "@Name" shown as chips (R3). */
function withMentions(text: string, names: string[] | undefined, key: string): ReactNode {
  if (!names?.length || !text.includes("@")) return text;
  const pattern = new RegExp(`(${[...names].sort((a, b) => b.length - a.length).map((n) => `@${escapeRe(n)}`).join("|")})`, "g");
  return text.split(pattern).map((part, i) =>
    i % 2 === 1 ? <mark key={`${key}-m${i}`} className="lb-mention">{part}</mark> : <Fragment key={`${key}-t${i}`}>{part}</Fragment>
  );
}

// One pass over a line: the earliest match wins. Groups:
// 1 code · 2 bold · 3/4 [text](url) · 5 bare https url · 6 *italic* · 7 _italic_
const INLINE =
  /`([^`\n]+)`|\*\*(?=\S)([^\n]*?\S)\*\*|\[([^\]\n]{1,300})\]\(([^)\s]{1,2000})\)|(https:\/\/[^\s<>()[\]]*[^\s<>()[\].,;:!?'"])|(?<![\w*])\*(?=\S)([^*\n]*?\S)\*(?![\w*])|(?<![\w])_(?=\S)([^_\n]*?\S)_(?![\w])/g;

/** `links: false` = link text only (the card face is one drag handle; a link inside it would be a nested control). */
function inline(text: string, mentions: string[] | undefined, key: string, depth = 0, links = true): ReactNode[] {
  if (depth > MAX_DEPTH) return [withMentions(text, mentions, key)];
  const out: ReactNode[] = [];
  let last = 0;
  let i = 0;
  for (const m of text.matchAll(INLINE)) {
    const at = m.index ?? 0;
    if (at > last) out.push(<Fragment key={`${key}-p${i}`}>{withMentions(text.slice(last, at), mentions, `${key}-p${i}`)}</Fragment>);
    const k = `${key}-${i}`;
    if (m[1] !== undefined) out.push(<code key={k}>{m[1]}</code>);
    else if (m[2] !== undefined) out.push(<strong key={k}>{inline(m[2], mentions, k, depth + 1, links)}</strong>);
    else if (m[3] !== undefined && !links) out.push(<Fragment key={k}>{inline(m[3], mentions, k, depth + 1, links)}</Fragment>);
    else if (m[5] !== undefined && !links) out.push(<Fragment key={k}>{m[5]}</Fragment>);
    else if (m[3] !== undefined) {
      const href = safeHref(m[4]);
      out.push(
        href ? (
          <a key={k} href={href} target="_blank" rel="noopener noreferrer nofollow">
            {inline(m[3], mentions, k, depth + 1)}
          </a>
        ) : (
          <Fragment key={k}>{m[0]}</Fragment>
        )
      );
    } else if (m[5] !== undefined) {
      const href = safeHref(m[5]);
      out.push(href ? <a key={k} href={href} target="_blank" rel="noopener noreferrer nofollow">{m[5]}</a> : <Fragment key={k}>{m[5]}</Fragment>);
    } else if (m[6] !== undefined) out.push(<em key={k}>{inline(m[6], mentions, k, depth + 1, links)}</em>);
    else if (m[7] !== undefined) out.push(<em key={k}>{inline(m[7], mentions, k, depth + 1, links)}</em>);
    last = at + m[0].length;
    i += 1;
  }
  if (last < text.length) out.push(<Fragment key={`${key}-end`}>{withMentions(text.slice(last), mentions, `${key}-end`)}</Fragment>);
  return out;
}

type Block = { kind: "p"; lines: string[] } | { kind: "ul" | "ol"; items: string[] };

const BULLET = /^\s*[-*]\s+(.*)$/;
const NUMBERED = /^\s*\d{1,3}[.)]\s+(.*)$/;

function blocks(text: string): Block[] {
  const out: Block[] = [];
  for (const line of text.replace(/\r\n?/g, "\n").split("\n")) {
    const bullet = BULLET.exec(line);
    const numbered = bullet ? null : NUMBERED.exec(line);
    const prev = out[out.length - 1];
    if (bullet || numbered) {
      const kind = bullet ? "ul" : "ol";
      const item = (bullet ?? numbered)![1];
      if (prev && prev.kind === kind) prev.items.push(item);
      else out.push({ kind, items: [item] });
    } else if (!line.trim()) {
      out.push({ kind: "p", lines: [] }); // paragraph break marker
    } else if (prev && prev.kind === "p" && prev.lines.length) {
      prev.lines.push(line);
    } else {
      out.push({ kind: "p", lines: [line] });
    }
  }
  return out.filter((b) => (b.kind === "p" ? b.lines.length > 0 : true));
}

/**
 * Full rendering for the card panel and the thread.
 * `compact` = one short run of inline text for the card face (list markers and breaks become spaces,
 * links become their text: the face is a drag handle, and the full card panel has the real links).
 */
export function CardMarkdown({ text, mentions, compact = false }: { text: string; mentions?: string[]; compact?: boolean }) {
  if (compact) {
    const flat = text
      .replace(/\r\n?/g, "\n")
      .split("\n")
      .map((line) => line.replace(BULLET, "• $1").replace(NUMBERED, "$1").trim())
      .filter(Boolean)
      .join(" ");
    return <>{inline(flat, mentions, "c", 0, false)}</>;
  }
  return (
    <div className="lb-md">
      {blocks(text).map((b, bi) => {
        const key = `b${bi}`;
        if (b.kind !== "p") {
          const List = b.kind;
          return (
            <List key={key}>
              {b.items.map((item, ii) => (
                <li key={`${key}-${ii}`}>{inline(item, mentions, `${key}-${ii}`)}</li>
              ))}
            </List>
          );
        }
        return (
          <p key={key}>
            {b.lines.map((line, li) => (
              <Fragment key={`${key}-${li}`}>
                {li ? <br /> : null}
                {inline(line, mentions, `${key}-${li}`)}
              </Fragment>
            ))}
          </p>
        );
      })}
    </div>
  );
}
