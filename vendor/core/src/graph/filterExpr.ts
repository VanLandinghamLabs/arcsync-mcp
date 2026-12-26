export type BoolExpr =
  | { kind: "eq"; key: string; value: string }
  | { kind: "neq"; key: string; value: string }
  | { kind: "prefix"; key: string; value: string }
  | { kind: "has"; key: string }
  | { kind: "and"; children: BoolExpr[] }
  | { kind: "or"; children: BoolExpr[] }
  | { kind: "not"; child: BoolExpr };

type Token =
  | { t: "lparen" | "rparen" | "comma" | "eq" | "neq" | "and" | "or" | "not" | "like" }
  | { t: "str"; v: string }
  | { t: "ident"; v: string };

class ParseFail extends Error {}

interface Lexicon {
  quote: string;
  /** Longest first: `!=` must be tried before `!`. */
  symbols: [string, Exclude<Token["t"], "str" | "ident">][];
  /** Sticky, so it matches only at the scan position. */
  word: RegExp;
}

const CEL: Lexicon = {
  quote: '"',
  symbols: [
    ["!=", "neq"],
    ["&&", "and"],
    ["||", "or"],
    ["(", "lparen"],
    [")", "rparen"],
    [",", "comma"],
    ["=", "eq"],
    ["!", "not"],
  ],
  word: /[A-Za-z_][A-Za-z0-9_.:-]*/y,
};

const SQL: Lexicon = {
  quote: "'",
  symbols: [
    ["<>", "neq"],
    ["!=", "neq"],
    ["(", "lparen"],
    [")", "rparen"],
    ["=", "eq"],
  ],
  word: /[A-Za-z_][A-Za-z0-9_.]*/y,
};

function tokenize(src: string, { quote, symbols, word }: Lexicon): Token[] {
  const tokens: Token[] = [];
  let i = 0;
  while (i < src.length) {
    if (/\s/.test(src[i])) {
      i++;
      continue;
    }
    const symbol = symbols.find(([text]) => src.startsWith(text, i));
    if (symbol) {
      tokens.push({ t: symbol[1] });
      i += symbol[0].length;
      continue;
    }
    if (src[i] === quote) {
      const end = src.indexOf(quote, i + 1);
      if (end === -1) throw new ParseFail();
      tokens.push({ t: "str", v: src.slice(i + 1, end) });
      i = end + 1;
      continue;
    }
    word.lastIndex = i;
    const v = word.exec(src)?.[0];
    if (!v) throw new ParseFail();
    const lower = v.toLowerCase();
    if (lower === "and" || lower === "or" || lower === "not" || lower === "like") {
      tokens.push({ t: lower });
    } else tokens.push({ t: "ident", v });
    i += v.length;
  }
  return tokens;
}

/** attributes.key -> key; attributes:key handled at parse level. */
function celKey(ident: string): string {
  if (!ident.startsWith("attributes.")) throw new ParseFail();
  const key = ident.slice("attributes.".length);
  if (!key) throw new ParseFail();
  return key;
}

interface ParserCtx {
  next(): Token;
  parseOr(): BoolExpr;
}

/** Shared precedence climb (or > and > unary-not) for both CEL and SQL grammars. */
function parseBool(tokens: Token[], parsePrimary: (ctx: ParserCtx) => BoolExpr): BoolExpr {
  let pos = 0;
  const peek = () => tokens[pos];
  const next = () => {
    const tok = tokens[pos++];
    if (!tok) throw new ParseFail();
    return tok;
  };

  function parseOr(): BoolExpr {
    const children = [parseAnd()];
    while (peek()?.t === "or") {
      pos++;
      children.push(parseAnd());
    }
    return children.length === 1 ? children[0] : { kind: "or", children };
  }
  function parseAnd(): BoolExpr {
    const children = [parseUnary()];
    while (peek()?.t === "and") {
      pos++;
      children.push(parseUnary());
    }
    return children.length === 1 ? children[0] : { kind: "and", children };
  }
  function parseUnary(): BoolExpr {
    if (peek()?.t === "not") {
      pos++;
      return { kind: "not", child: parseUnary() };
    }
    return parsePrimary(ctx);
  }

  const ctx: ParserCtx = { next, parseOr };

  const expr = parseOr();
  if (pos !== tokens.length) throw new ParseFail();
  return expr;
}

function parseCelPrimary(ctx: ParserCtx): BoolExpr {
  const tok = ctx.next();
  if (tok.t === "lparen") {
    const inner = ctx.parseOr();
    if (ctx.next().t !== "rparen") throw new ParseFail();
    return inner;
  }
  if (tok.t !== "ident") throw new ParseFail();
  const word = tok.v;
  const lower = word.toLowerCase();
  if (lower === "hasprefix" || lower === "has") {
    if (ctx.next().t !== "lparen") throw new ParseFail();
    const arg = ctx.next();
    if (arg.t !== "ident") throw new ParseFail();
    const key = celKey(arg.v);
    if (lower === "has") {
      if (ctx.next().t !== "rparen") throw new ParseFail();
      return { kind: "has", key };
    }
    if (ctx.next().t !== "comma") throw new ParseFail();
    const val = ctx.next();
    if (val.t !== "str") throw new ParseFail();
    if (ctx.next().t !== "rparen") throw new ParseFail();
    return { kind: "prefix", key, value: val.v };
  }
  if (word.includes(":")) {
    const [ns, key] = word.split(":");
    if (ns !== "attributes" || !key) throw new ParseFail();
    return { kind: "has", key };
  }
  const key = celKey(word);
  const op = ctx.next();
  if (op.t !== "eq" && op.t !== "neq") throw new ParseFail();
  const val = ctx.next();
  if (val.t !== "str") throw new ParseFail();
  return { kind: op.t === "eq" ? "eq" : "neq", key, value: val.v };
}

export function parseCelFilter(src: string): BoolExpr | null {
  if (typeof src !== "string" || !src.trim()) return null;
  try {
    return parseBool(tokenize(src, CEL), parseCelPrimary);
  } catch {
    return null;
  }
}

/** sys./user. namespace prefixes strip to the bare key; any other dotted ident is invalid. */
function sqlKey(ident: string): string {
  const lower = ident.toLowerCase();
  let key: string;
  if (lower.startsWith("sys.")) key = ident.slice(4);
  else if (lower.startsWith("user.")) key = ident.slice(5);
  else if (ident.includes(".")) throw new ParseFail();
  else key = ident;
  if (!key) throw new ParseFail();
  return key;
}

function parseSqlPrimary(ctx: ParserCtx): BoolExpr {
  const tok = ctx.next();
  if (tok.t === "lparen") {
    const inner = ctx.parseOr();
    if (ctx.next().t !== "rparen") throw new ParseFail();
    return inner;
  }
  if (tok.t !== "ident") throw new ParseFail();
  const key = sqlKey(tok.v);
  const op = ctx.next();
  if (op.t === "eq" || op.t === "neq") {
    const val = ctx.next();
    if (val.t !== "str") throw new ParseFail();
    return { kind: op.t === "eq" ? "eq" : "neq", key, value: val.v };
  }
  if (op.t === "like") {
    const val = ctx.next();
    if (val.t !== "str") throw new ParseFail();
    if (!/^[^%_]+%$/.test(val.v)) throw new ParseFail();
    return { kind: "prefix", key, value: val.v.slice(0, -1) };
  }
  throw new ParseFail();
}

export function parseSqlFilter(src: string): BoolExpr | null {
  if (typeof src !== "string" || !src.trim()) return null;
  try {
    return parseBool(tokenize(src, SQL), parseSqlPrimary);
  } catch {
    return null;
  }
}

const DNF_CAP = 32;
const NAME_CAP = 10;

function toNnf(ast: BoolExpr, negate = false): BoolExpr {
  switch (ast.kind) {
    case "not":
      return toNnf(ast.child, !negate);
    case "and":
    case "or": {
      const kind = negate ? (ast.kind === "and" ? "or" : "and") : ast.kind;
      return { kind, children: ast.children.map((c) => toNnf(c, negate)) } as BoolExpr;
    }
    case "eq":
      return negate ? { kind: "neq", key: ast.key, value: ast.value } : ast;
    case "neq":
      return negate ? { kind: "eq", key: ast.key, value: ast.value } : ast;
    default:
      return negate ? { kind: "not", child: ast } : ast;
  }
}

function toDnf(ast: BoolExpr): BoolExpr[][] | null {
  switch (ast.kind) {
    case "or": {
      const out: BoolExpr[][] = [];
      for (const child of ast.children) {
        const sub = toDnf(child);
        if (!sub) return null;
        out.push(...sub);
        if (out.length > DNF_CAP) return null;
      }
      return out;
    }
    case "and": {
      let acc: BoolExpr[][] = [[]];
      for (const child of ast.children) {
        const sub = toDnf(child);
        if (!sub) return null;
        const next: BoolExpr[][] = [];
        for (const a of acc) {
          for (const s of sub) {
            next.push([...a, ...s]);
            if (next.length > DNF_CAP) return null;
          }
        }
        acc = next;
      }
      return acc;
    }
    default:
      return [[ast]];
  }
}

export function deriveEventNames(ast: BoolExpr): { names: string[]; summarized: boolean } {
  const SUMMARIZED = { names: [] as string[], summarized: true };
  const dnf = toDnf(toNnf(ast));
  if (!dnf) return SUMMARIZED;
  const names = new Set<string>();
  // Every named disjunct must constrain the SAME key: `t = "a" OR region = "eu"`
  // would otherwise present the region value `eu` as an event type.
  const keys = new Set<string>();
  for (const disjunct of dnf) {
    const eqs = disjunct.filter((l) => l.kind === "eq") as Array<{ key: string; value: string }>;
    const prefixes = disjunct.filter((l) => l.kind === "prefix") as Array<{
      key: string;
      value: string;
    }>;
    const named = eqs.length > 0 ? eqs : prefixes;
    if (named.length === 0) return SUMMARIZED;
    for (const l of named) keys.add(l.key);
    if (keys.size !== 1 || new Set(named.map((l) => l.value)).size !== 1) return SUMMARIZED;
    names.add(eqs.length > 0 ? named[0].value : `${named[0].value}*`);
  }
  if (names.size === 0 || names.size > NAME_CAP) return SUMMARIZED;
  return { names: [...names], summarized: false };
}
