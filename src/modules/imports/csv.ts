// A small CSV reader (RFC 4180): quoted fields may hold commas, quotes ("") and line breaks (a review
// over several paragraphs). Pure, no I/O; the exports we read are UTF-8, perhaps with a BOM.

/** The file's rows as cells; empty lines are kept as `[""]` (a Letterboxd list separates parts with one). */
export function parseCsv(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = "";
  let quoted = false;
  const source = text.charCodeAt(0) === 0xfeff ? text.slice(1) : text;
  for (let i = 0; i < source.length; i++) {
    const char = source[i];
    if (quoted) {
      if (char === '"') {
        if (source[i + 1] === '"') {
          cell += '"';
          i++;
        } else quoted = false;
      } else cell += char;
      continue;
    }
    if (char === '"' && cell === "") quoted = true;
    else if (char === ",") {
      row.push(cell);
      cell = "";
    } else if (char === "\n" || char === "\r") {
      if (char === "\r" && source[i + 1] === "\n") i++;
      row.push(cell);
      rows.push(row);
      row = [];
      cell = "";
    } else cell += char;
  }
  if (cell !== "" || row.length > 0) {
    row.push(cell);
    rows.push(row);
  }
  return rows;
}

/** Rows under a header row, as records by column name (names compared without case or spaces). */
export type CsvTable = { has(name: string): boolean; rows: { get(...names: string[]): string }[] };

const columnName = (name: string) => name.trim().toLowerCase().replace(/\s+/g, " ");

/** Reads `rows` from `headerIndex` on: the header row, then each non-empty row until an empty line. */
export function tableAt(rows: readonly string[][], headerIndex = 0): CsvTable {
  const header = (rows[headerIndex] ?? []).map(columnName);
  const body: string[][] = [];
  for (const row of rows.slice(headerIndex + 1)) {
    if (row.length === 1 && row[0].trim() === "") break;
    body.push(row);
  }
  const index = (names: readonly string[]) => names.map((name) => header.indexOf(columnName(name))).find((at) => at >= 0) ?? -1;
  return {
    has: (name) => header.includes(columnName(name)),
    rows: body.map((row) => ({
      get: (...names: string[]) => {
        const at = index(names);
        return at >= 0 ? (row[at] ?? "").trim() : "";
      },
    })),
  };
}

/** The first table of a file whose header names `marker` (a Letterboxd list's items follow a preamble). */
export function findTable(rows: readonly string[][], marker: string): CsvTable | null {
  const at = rows.findIndex((row) => row.some((cell) => columnName(cell) === columnName(marker)));
  return at >= 0 ? tableAt(rows, at) : null;
}
