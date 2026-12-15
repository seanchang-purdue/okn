import { marked, type Token, type Tokens } from "marked";

// A query can also arrive on a separate line or wrapped in emphasis or code.
export function safeText(value: unknown): string {
  if (typeof value !== "string" || /^[\s>*#_`~]*(?:select|with)\b/im.test(value)) return "";
  return value.trim();
}

// Dropping one operand of a filter could change what the map shows.
export function safeParams(value: unknown): boolean {
  if (typeof value === "string") return !value.trim() || !!safeText(value);
  if (value && typeof value === "object") {
    return Object.entries(value).every(([key, item]) => safeParams(key) && safeParams(item));
  }
  return true;
}

function paragraphs(tokens: Token[], bold: boolean): string {
  return tokens
    .map((token) => safeText(render(token, bold)))
    .filter(Boolean)
    .join("\n\n");
}

// Read the lexer output directly. HTML tokens remain ordinary text, and link
// destinations, images and markdown formatting cannot introduce HTML elements.
function render(token: Token, bold: boolean): string {
  switch (token.type) {
    case "space":
    case "hr":
    case "def":
    case "checkbox":
      return "";
    case "br":
      return " ";
    case "list":
      // A leading count like "4512. Of those, ..." looks like a one-item list.
      if (token.ordered && token.items.length === 1 && /^\d+\./.test(token.raw)) {
        return inline(marked.Lexer.lexInline(token.raw), bold);
      }
      return paragraphs(token.items, bold);
    case "list_item":
    case "blockquote":
      return paragraphs(token.tokens ?? [], bold);
    case "table":
      return [token.header, ...token.rows]
        .map((row: Tokens.TableCell[]) =>
          row
            .map((cell) => safeText(inline(cell.tokens, bold)))
            .filter(Boolean)
            .join(" · ")
        )
        .join("\n\n");
    case "strong": {
      const text = inline(token.tokens ?? [], false);
      return bold && text ? `**${text}**` : text;
    }
    case "code":
    case "codespan":
      return safeText(token.text);
    default:
      if ("tokens" in token && token.tokens) return inline(token.tokens, bold);
      return "text" in token ? token.text : "";
  }
}

function inline(tokens: Token[], bold: boolean) {
  return tokens.map((token) => render(token, bold)).join("");
}

// Only the citation pass may create [[id]] references.
function plain(text: string): string {
  return text
    .replace(/(?<!\n)\n(?!\n)/g, " ")
    .replace(/\[{2,}/g, "[")
    .replace(/\]{2,}/g, "]");
}

export function prose(markdown: string, bold = true): string {
  if (!markdown || typeof markdown !== "string") return "";
  return plain(paragraphs(marked.lexer(markdown), bold));
}

export interface ProseTable {
  columns: string[];
  rows: Array<Array<string | null>>;
}

/**
 * The first table of an answer's markdown, with the text of everything else.
 * The legacy route writes a table inside its text; the page draws it as the
 * answer's figure instead of as lines of text.
 */
export function takeTable(markdown: string): { text: string; table: ProseTable | null } {
  if (!markdown || typeof markdown !== "string") return { text: "", table: null };
  const tokens = marked.lexer(markdown);
  // A table inside a list or a quote belongs to its sentence and stays text.
  const at = tokens.findIndex((token) => token.type === "table" && token.rows.length > 0);
  if (at < 0) return { text: plain(paragraphs(tokens, true)), table: null };
  const table = tokens[at] as Tokens.Table;
  const cell = (item: Tokens.TableCell, bold: boolean) => plain(safeText(inline(item.tokens, bold)));
  return {
    // The same blocks without the table. Markdown that is put together again
    // and read a second time joins the blocks that stood around the table.
    text: plain(paragraphs(tokens.filter((_, index) => index !== at), true)),
    table: {
      columns: table.header.map((item) => cell(item, false)),
      rows: table.rows.map((row) => row.map((item) => cell(item, true) || null)),
    },
  };
}

export function measureName(column: string): string {
  const words = safeText(safeText(column).replace(/_+/g, " "));
  return words ? words[0].toUpperCase() + words.slice(1) : "Value";
}
