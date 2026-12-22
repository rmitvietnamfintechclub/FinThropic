import {
  createUserRequestDtoSchema,
  type CreateUserRequestDto,
  type RosterRowDto,
} from "@/contracts/accounts.dto";

/** One line of a roster file: as the screen shows it, and the account it asks for when it is valid. */
export type RosterLine = { row: RosterRowDto; account: CreateUserRequestDto | null };

const COLUMNS = ["name", "email", "role", "semester"] as const;

const REASONS: Record<(typeof COLUMNS)[number], string> = {
  name: "The name is missing or too long.",
  email: "The email must be an @rmit.edu.vn address.",
  role: "The role must be member, ebmb or admin.",
  semester: "The semester must look like 2026C.",
};

/** Splits one CSV line; a quoted cell may hold commas and doubled quotes, but no line break. */
function cells(line: string): string[] {
  return [...line.matchAll(/("(?:[^"]|"")*"|[^,]*)(,|$)/g)]
    .slice(0, line.endsWith(",") ? undefined : -1)
    .map(([, cell]) => cell.trim().replace(/^"|"$/g, "").replace(/""/g, '"').trim());
}

/**
 * Reads the text of a roster CSV (#497). The first line names the columns, in any order; the rules of
 * a line are those of POST /api/users. Every valid line is "new" here: whether the email already has an
 * account is not in the file. Null when a column is missing.
 */
export function readRosterFile(csv: string): RosterLine[] | null {
  const lines = csv.replace(/^\uFEFF/, "").split(/\r?\n/);
  const header = cells(lines[0] ?? "").map((name) => name.toLowerCase());
  const at = COLUMNS.map((name) => header.indexOf(name));
  if (at.includes(-1)) return null;
  const seen = new Set<string>();
  return lines.slice(1).flatMap((text, index) => {
    if (!text.trim()) return [];
    const values = cells(text);
    const [name, email, roleText, semester] = at.map((column) => values[column] ?? "");
    const role = roleText.toLowerCase();
    const parsed = createUserRequestDtoSchema.safeParse({ name, email, role, semester });
    const shown = { line: index + 2, name, email, role };
    const invalid = (reason: string): RosterLine[] => [
      { row: { ...shown, state: "invalid", reason }, account: null },
    ];
    if (!parsed.success) {
      const field = COLUMNS.find((column) => column === parsed.error.issues[0]?.path[0]);
      return invalid(REASONS[field ?? "name"]);
    }
    if (seen.has(parsed.data.email)) return invalid("This email is on an earlier line.");
    seen.add(parsed.data.email);
    return [{ row: { ...shown, state: "new", reason: null }, account: parsed.data }];
  });
}
