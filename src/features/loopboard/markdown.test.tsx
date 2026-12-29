import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { CardMarkdown, safeHref } from "./markdown";

const html = (text: string, mentions?: string[], compact = false) =>
  renderToStaticMarkup(<CardMarkdown text={text} mentions={mentions} compact={compact} />);

describe("Loopboard card markdown (B10)", () => {
  it("renders bold, italic and code", () => {
    expect(html("**Due** *Friday* `v2`")).toBe('<div class="lb-md"><p><strong>Due</strong> <em>Friday</em> <code>v2</code></p></div>');
  });

  it("keeps snake_case and maths as plain text", () => {
    expect(html("file_name_v2 and 2*3*4")).toBe('<div class="lb-md"><p>file_name_v2 and 2*3*4</p></div>');
  });

  it("makes bullet and numbered lists", () => {
    expect(html("Steps:\n- Outline\n- Draft\n\n1. Send\n2. Wait")).toBe(
      '<div class="lb-md"><p>Steps:</p><ul><li>Outline</li><li>Draft</li></ul><ol><li>Send</li><li>Wait</li></ol></div>'
    );
  });

  it("keeps line breaks and paragraphs", () => {
    expect(html("one\ntwo\n\nthree")).toBe('<div class="lb-md"><p>one<br/>two</p><p>three</p></div>');
  });

  it("links https only, in a new tab without referrer", () => {
    expect(html("[UCAS](https://www.ucas.com/apply)")).toBe(
      '<div class="lb-md"><p><a href="https://www.ucas.com/apply" target="_blank" rel="noopener noreferrer nofollow">UCAS</a></p></div>'
    );
    expect(html("see https://example.org/x.")).toContain('<a href="https://example.org/x" target="_blank" rel="noopener noreferrer nofollow">https://example.org/x</a>.');
  });

  it("never links javascript:, data:, http: or credentials", () => {
    for (const bad of ["javascript:alert(1)", "data:text/html,hi", "http://example.org", "https://user:pw@example.org"]) {
      const out = html(`[click](${bad})`);
      expect(out).not.toContain("<a");
      expect(out).toContain("[click]");
    }
    expect(safeHref("JAVASCRIPT:alert(1)")).toBeNull();
  });

  it("shows HTML as text, never as markup", () => {
    const out = html('<script>alert(1)</script><img src=x onerror="alert(1)">');
    expect(out).not.toContain("<script");
    expect(out).not.toContain("<img");
    expect(out).toContain("&lt;script&gt;");
  });

  it("has no images, even in markdown syntax", () => {
    expect(html("![x](https://example.org/a.png)")).not.toContain("<img");
  });

  it("shows mention chips inside formatted text", () => {
    expect(html("**@Priya D** please check", ["Priya D"])).toBe(
      '<div class="lb-md"><p><strong><mark class="lb-mention">@Priya D</mark></strong> please check</p></div>'
    );
  });

  it("compact mode flattens lists for the card face", () => {
    expect(html("Do:\n- **one**\n- two", undefined, true)).toBe("Do: • <strong>one</strong> • two");
  });

  it("compact mode shows link text only (no control inside the drag handle)", () => {
    expect(html("See [UCAS](https://www.ucas.com) or https://example.org", undefined, true)).toBe("See UCAS or https://example.org");
  });
});
