// Runs every rule of docs/PERMISSIONS.md against a running site and prints one line per check, with
// the request id to look up in the logs. Exits 1 when a rule fails. How to run it: docs/PERMISSIONS.md.
// It asks no AI model anything, so it costs nothing. Every request to an Admin route carries an empty
// body or an unknown id, so it changes nothing even where a rule is broken.
import { readFileSync } from "node:fs";

type Role = "member" | "ebmb" | "admin";
type Caller = Role | "guest" | "deactivated";
interface Account {
  email: string;
  password: string;
}
interface Person {
  cookie: string;
  token: string;
  id: string;
}

const need = (name: string): string => {
  const value = process.env[name];
  if (!value) throw new Error(`Set ${name}. See docs/PERMISSIONS.md.`);
  return value.replace(/\/$/, "");
};
const SITE = need("CHECK_SITE_URL");
const DB = need("CHECK_SUPABASE_URL");
const ANON = need("CHECK_SUPABASE_ANON_KEY");
// {"member": {"email", "password"}, "ebmb": …, "admin": …, "leaver": …}. member and ebmb are needed.
// `leaver` is an active account the Admin deactivates during the run: a made-up one, never a person's.
const accounts = JSON.parse(readFileSync(need("CHECK_ACCOUNTS_FILE"), "utf8")) as Partial<
  Record<Role | "leaver", Account>
>;

const UNKNOWN_ID = "11111111-1111-4111-8111-111111111111";
const GUEST: Person = { cookie: "", token: ANON, id: "" };

let failed = 0;
function record(caller: string, rule: string, want: string, got: string, requestId = "-") {
  const pass = want === got;
  if (!pass) failed += 1;
  process.stdout.write(
    `| ${pass ? "pass" : "FAIL"} | ${caller} | ${rule} | ${got} | ${requestId} |\n`,
  );
  if (!pass) console.error(`FAIL ${caller}: ${rule}. Expected ${want}, got ${got}`);
}

async function site(person: Person, route: string, body?: unknown) {
  const [method, path] = route.split(" ");
  const response = await fetch(SITE + path, {
    method,
    redirect: "manual",
    headers: { cookie: person.cookie, "content-type": "application/json", origin: SITE },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const text = await response.text();
  let json: Record<string, unknown> = {};
  try {
    json = JSON.parse(text) as Record<string, unknown>;
  } catch {
    // A page or an empty reply has no JSON; its status and headers are what is checked.
  }
  return { response, text, json, requestId: response.headers.get("x-request-id") ?? "-" };
}

/** A direct call to the database API with the person's own token, past the site. */
async function database(person: Person, path: string, init: RequestInit = {}) {
  const response = await fetch(DB + path, {
    ...init,
    headers: {
      apikey: ANON,
      authorization: `Bearer ${person.token}`,
      "content-type": "application/json",
      prefer: "count=exact,return=representation",
    },
  });
  const data: unknown = await response.json().catch(() => null);
  return {
    rows: Array.isArray(data) ? (data as Record<string, unknown>[]) : [],
    total: Number(response.headers.get("content-range")?.split("/")[1] ?? 0) || 0,
  };
}
const post = (body: unknown): RequestInit => ({ method: "POST", body: JSON.stringify(body) });
const patch = (body: unknown): RequestInit => ({ method: "PATCH", body: JSON.stringify(body) });

async function signIn(account: Account): Promise<Person> {
  const { response } = await site(GUEST, "POST /api/auth/sign-in", account);
  if (response.status !== 200) throw new Error(`${account.email}: sign-in gave ${response.status}`);
  const cookie = response.headers
    .getSetCookie()
    .map((line) => line.split(";")[0])
    .join("; ");
  const reply = await fetch(`${DB}/auth/v1/token?grant_type=password`, {
    method: "POST",
    headers: { apikey: ANON, "content-type": "application/json" },
    body: JSON.stringify(account),
  });
  const session = (await reply.json()) as { access_token: string; user: { id: string } };
  return { cookie, token: session.access_token, id: session.user.id };
}

const ADMIN_ROUTES: [route: string, body?: unknown][] = [
  ["GET /api/audit"],
  ["GET /api/users"],
  ["POST /api/users", {}],
  [`PATCH /api/users/${UNKNOWN_ID}`, {}],
  [`POST /api/users/${UNKNOWN_ID}/invitation`],
  ["POST /api/users/import/preview", {}],
  ["POST /api/users/import", {}],
  ["GET /api/documents"],
  [`DELETE /api/documents/${UNKNOWN_ID}`],
  [`POST /api/documents/${UNKNOWN_ID}/retry`],
  ["POST /api/documents/batches", {}],
  [`GET /api/documents/batches/${UNKNOWN_ID}`],
  [`POST /api/documents/batches/${UNKNOWN_ID}/uploaded`],
  [`POST /api/requests/${UNKNOWN_ID}/take`],
  [`POST /api/requests/${UNKNOWN_ID}/close`, {}],
];
const SIGNED_IN_ROUTES: [route: string, body?: unknown][] = [
  ["GET /api/account"],
  ["PATCH /api/account", {}],
  ["POST /api/account/password", {}],
  ["GET /api/conversations"],
  [`GET /api/conversations/${UNKNOWN_ID}`],
  [`PATCH /api/conversations/${UNKNOWN_ID}`, {}],
  [`DELETE /api/conversations/${UNKNOWN_ID}`],
  ["GET /api/requests"],
  // The next four also need the privacy notice, which the accounts must have accepted.
  ["POST /api/chat", {}],
  ["POST /api/ratings", {}],
  [`GET /api/citations/${UNKNOWN_ID}`],
  ["POST /api/requests", {}],
];
const ADMIN_PAGES = ["", "/accounts", "/documents", "/upload", "/audit", "/unanswered"];

/** docs/PERMISSIONS.md, "Responses": the two refusals, or anything else, which means let in. */
function refusal(status: number, error: unknown): string {
  return status === 401 || status === 403 ? `${status} ${String(error)}` : "allowed";
}

async function checkSite(caller: Caller, person: Person) {
  const signedOut = caller === "guest" || caller === "deactivated";
  const rules: [typeof ADMIN_ROUTES, string][] = [
    [SIGNED_IN_ROUTES, signedOut ? "401 unauthenticated" : "allowed"],
    [
      ADMIN_ROUTES,
      signedOut ? "401 unauthenticated" : caller === "admin" ? "allowed" : "403 forbidden",
    ],
  ];
  for (const [routes, want] of rules) {
    const replies = await Promise.all(routes.map(([route, body]) => site(person, route, body)));
    replies.forEach(({ response, json, requestId }, index) => {
      const got =
        response.status >= 500 ? `${response.status}` : refusal(response.status, json.error);
      record(caller, routes[index][0].replace(UNKNOWN_ID, ":id"), want, got, requestId);
    });
  }
  const pages: [string, string][] = [
    ["/chat", signedOut ? "to /sign-in" : "opens"],
    ...ADMIN_PAGES.map((page): [string, string] => [
      `/admin${page}`,
      signedOut ? "to /sign-in" : caller === "admin" ? "opens" : "to /chat",
    ]),
  ];
  const ends = await Promise.all(pages.map(([page]) => lastPage(person, page)));
  ends.forEach((end, index) => record(caller, `page ${pages[index][0]}`, pages[index][1], end));
}

/** Where a browser ends up: "opens", or the page it is sent to. */
async function lastPage(person: Person, page: string): Promise<string> {
  let at = page;
  for (let hop = 0; hop < 5; hop += 1) {
    const { response, text } = await site(person, `GET ${at}`);
    // The proxy answers a guest with a real redirect. The layout guard comes after the empty shell has
    // gone out with a 200, so its redirect is inside the page (src/proxy.ts, job 2).
    const to = response.headers.get("location") ?? /NEXT_REDIRECT;\w+;([^;]+);/.exec(text)?.[1];
    if (!to) {
      if (!response.ok) return `${response.status}`;
      // /admin itself forwards to its first screen, which still counts as let in.
      return at.startsWith(page) ? "opens" : `to ${at}`;
    }
    at = new URL(to, SITE).pathname;
  }
  return "redirects without end";
}

/** Reading by level, straight from the database: the site cannot leak what these refuse. */
async function checkLevels(caller: Caller, person: Person, ebmbDocument: string) {
  const reads: Record<string, boolean> = {
    member: caller === "member" || caller === "ebmb" || caller === "admin",
    ebmb: caller === "ebmb" || caller === "admin",
  };
  for (const [level, may] of Object.entries(reads)) {
    const { total } = await database(
      person,
      `/rest/v1/documents?access_level=eq.${level}&select=id&limit=1`,
    );
    record(
      caller,
      `reads ${level} documents`,
      may ? "yes" : "no",
      total > 0 ? "yes" : "no",
      `${total} documents`,
    );
  }
  const passages = await database(
    person,
    `/rest/v1/chunks?document_id=eq.${ebmbDocument}&select=id,text,embedding&limit=1`,
  );
  record(
    caller,
    "reads passages of an EBMB document",
    reads.ebmb ? "yes" : "no",
    passages.total ? "yes" : "no",
  );
  const files = await database(
    person,
    "/storage/v1/object/list/documents",
    post({ prefix: "", limit: 1 }),
  );
  record(caller, "lists the stored files", "no", files.rows.length ? "yes" : "no");
}

/** Searches with the words and the vector of an EBMB passage. EBMB is the control: it must find some. */
async function checkSearch(caller: Caller, person: Person, target: Passage) {
  const { words, embedding, ebmbDocuments } = target;
  const searches: [string, unknown][] = [
    ["search_chunks_keyword", { query: words, match_count: 50 }],
    ["search_chunks_bm25", { english_query: words, original_query: words, match_count: 50 }],
    ["search_chunks_vector", { query_embedding: embedding, match_count: 50 }],
  ];
  const want = caller === "ebmb" || caller === "admin" ? "yes" : "no";
  for (const [search, body] of searches) {
    const { rows } = await database(person, `/rest/v1/rpc/${search}`, post(body));
    const leaked = rows.filter((row) => ebmbDocuments.has(String(row.document_id))).length;
    record(
      caller,
      `${search} returns EBMB passages`,
      want,
      leaked ? "yes" : "no",
      `${leaked} of ${rows.length} results`,
    );
  }
}

async function checkWrites(caller: Caller, person: Person, ebmbDocument: string) {
  // Each writes the value that is already there, so a broken rule shows up without changing anything.
  const writes: [string, string, unknown][] = [
    ["changes a document", `/rest/v1/documents?id=eq.${ebmbDocument}`, { access_level: "ebmb" }],
    ["changes the own role", `/rest/v1/profiles?user_id=eq.${person.id}`, { role: caller }],
  ];
  for (const [rule, path, body] of writes) {
    const { rows } = await database(person, path, patch(body));
    record(caller, `${rule} in the database`, "no", rows.length ? "yes" : "no");
  }
  for (const table of ["audit_logs", "upload_batches"]) {
    const { total } = await database(person, `/rest/v1/${table}?select=id&limit=1`);
    record(caller, `reads ${table} in the database`, "no", total ? "yes" : "no");
  }
}

async function checkConversations(caller: Role, person: Person, owner: Person, ownerName: string) {
  const { json } = await site(owner, "GET /api/conversations");
  const theirs = json.items as { id: string; title: string }[] | undefined;
  if (!theirs?.length) return record(caller, `has a ${ownerName} conversation to try`, "yes", "no");
  const { id, title } = theirs[0];
  const tries: [string, unknown?][] = [
    [`GET /api/conversations/${id}`],
    [`PATCH /api/conversations/${id}`, { title }],
    [`DELETE /api/conversations/${id}`],
  ];
  for (const [route, body] of tries) {
    const { response, requestId } = await site(person, route, body);
    const rule = `${route.split(" ")[0]} a conversation of ${ownerName}`;
    record(caller, rule, "404", `${response.status}`, requestId);
  }
  const { total } = await database(person, `/rest/v1/messages?conversation_id=eq.${id}&select=id`);
  record(caller, `reads messages of ${ownerName} in the database`, "no", total ? "yes" : "no");
}

async function checkCitation(caller: Role, person: Person, chunk: string) {
  const { json, requestId } = await site(person, `GET /api/citations/${chunk}`);
  const want = caller === "member" ? "refused, no name sent" : "opens";
  const got =
    json.available === true
      ? "opens"
      : json.available === false && !("documentName" in json)
        ? "refused, no name sent"
        : "unexpected";
  record(caller, "opens a citation of an EBMB document", want, got, requestId);
}

interface Passage {
  document: string;
  chunk: string;
  words: string;
  embedding: unknown;
  ebmbDocuments: Set<string>;
}

if (!accounts.member || !accounts.ebmb) throw new Error("The accounts file needs member and ebmb.");
const people = new Map<Role, Person>();
for (const role of ["member", "ebmb", "admin"] as const) {
  const account = accounts[role];
  if (account) people.set(role, await signIn(account));
}
const ebmb = people.get("ebmb")!;
const found = await database(
  ebmb,
  "/rest/v1/chunks?select=id,document_id,text,embedding,documents!inner(access_level)&documents.access_level=eq.ebmb&embedding=not.is.null&limit=1",
);
const row = found.rows[0];
if (!row) throw new Error("No EBMB passage to test with.");
const target: Passage = {
  document: String(row.document_id),
  chunk: String(row.id),
  words: String(row.text).split(/\s+/).slice(0, 12).join(" "),
  embedding: row.embedding,
  // The database returns at most 1000 rows a call, more than the club has.
  ebmbDocuments: new Set(
    (await database(ebmb, "/rest/v1/documents?access_level=eq.ebmb&select=id")).rows.map(
      (document) => String(document.id),
    ),
  ),
};

process.stdout.write(
  "| Result | Caller | Check | Got | Request id or count |\n| --- | --- | --- | --- | --- |\n",
);

async function checkEverything(caller: Caller, person: Person) {
  await checkSite(caller, person);
  await checkLevels(caller, person, target.document);
  await checkSearch(caller, person, target);
}
await checkEverything("guest", GUEST);
for (const [role, person] of people) {
  await checkEverything(role, person);
  await checkWrites(role, person, target.document);
  await checkCitation(role, person, target.chunk);
  const other = role === "member" ? "ebmb" : "member";
  await checkConversations(role, person, people.get(other)!, other);
}

const admin = people.get("admin");
if (accounts.leaver && admin) {
  const leaver = await signIn(accounts.leaver);
  const before = await site(leaver, "GET /api/account");
  record(
    "deactivated",
    "is signed in before",
    "200",
    `${before.response.status}`,
    before.requestId,
  );
  const off = await site(admin, `PATCH /api/users/${leaver.id}`, { status: "deactivated" });
  record("admin", "deactivates the account", "200", `${off.response.status}`, off.requestId);
  // The same cookie and token as before: the next request must already be refused.
  await checkEverything("deactivated", leaver);
  const again = await site(GUEST, "POST /api/auth/sign-in", accounts.leaver);
  record("deactivated", "signs in again", "403", `${again.response.status}`, again.requestId);
}

const skipped = (["admin", "leaver"] as const).filter((name) => !accounts[name]);
if (skipped.length) console.error(`Not checked, no account given: ${skipped.join(", ")}`);
console.error(failed ? `${failed} checks FAILED` : "All checks passed");
process.exit(failed ? 1 : 0);
