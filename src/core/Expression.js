/**
 * A small, safe expression language for game content. It never calls `eval`.
 *
 * It lets designers write rules as *data* instead of code:
 *
 *   "1d20 + self.mod.str + self.prof >= target.ac"
 *   "max(1, 2d6 + self.might - target.armor)"
 *   "flags.met_king && !self.hasTag('outlaw')"
 *   "self.level >= 5 ? 3d8 : 2d8"
 *
 * Supported:
 *   numbers, 'strings', "strings", true/false/null
 *   dice:  2d6  d20  d%  4d6kh3 (keep highest)  2d20kl1 (keep lowest)  3d6! (exploding)
 *   math:  + - * / %  and unary -
 *   logic: == != < <= > >=  && || !  (and/or/not also work)  cond ? a : b  a ?? b
 *   paths: self.stats.str, target.hp, flags.quest_stage
 *   calls: min(a,b) max floor ceil round abs clamp(v,lo,hi) count(list, v) atLeast(list, v) sum(list)
 *          roll('2d6') dice(n, sides)
 *          plus any function you put in the scope, and method calls such as self.hasTag('x').
 *
 * Every die rolled is recorded in `trace.rolls`, so the UI can show
 * "rolled 1d20 → 17" the way tabletop players expect.
 */

const cache = new Map();

// ---------------------------------------------------------------- tokenizer

const DICE_RE = /^(\d*)d(\d+|%)(?:(kh|kl)(\d+))?(!)?/;

function tokenize(src) {
  const tokens = [];
  let i = 0;
  while (i < src.length) {
    const c = src[i];
    if (/\s/.test(c)) { i++; continue; }

    // dice literal: must start at a word boundary, e.g. "2d6", "d20", "4d6kh3"
    const prev = tokens[tokens.length - 1];
    const atBoundary = !prev || (prev.type !== 'ident' && !(prev.type === 'op' && prev.value === '.'));
    if (atBoundary && /[\dd]/.test(c)) {
      const m = DICE_RE.exec(src.slice(i));
      if (m && !/[A-Za-z_]/.test(src[i + m[0].length] ?? '')) {
        tokens.push({
          type: 'dice',
          count: m[1] === '' ? 1 : Number(m[1]),
          sides: m[2] === '%' ? 100 : Number(m[2]),
          keep: m[3] ? { mode: m[3], n: Number(m[4]) } : null,
          explode: !!m[5],
          text: m[0],
        });
        i += m[0].length;
        continue;
      }
    }

    if (/\d/.test(c) || (c === '.' && /\d/.test(src[i + 1]))) {
      const m = /^\d*\.?\d+/.exec(src.slice(i));
      tokens.push({ type: 'num', value: Number(m[0]) });
      i += m[0].length;
      continue;
    }
    if (/[A-Za-z_$]/.test(c)) {
      const m = /^[A-Za-z_$][\w$]*/.exec(src.slice(i));
      const word = m[0];
      if (word === 'true' || word === 'false') tokens.push({ type: 'lit', value: word === 'true' });
      else if (word === 'null') tokens.push({ type: 'lit', value: null });
      else if (word === 'and') tokens.push({ type: 'op', value: '&&' });
      else if (word === 'or') tokens.push({ type: 'op', value: '||' });
      else if (word === 'not') tokens.push({ type: 'op', value: '!' });
      else tokens.push({ type: 'ident', value: word });
      i += word.length;
      continue;
    }
    if (c === '"' || c === "'") {
      let j = i + 1;
      let s = '';
      while (j < src.length && src[j] !== c) {
        if (src[j] === '\\') j++;
        s += src[j++];
      }
      if (j >= src.length) throw new SyntaxError(`Unterminated string in: ${src}`);
      tokens.push({ type: 'str', value: s });
      i = j + 1;
      continue;
    }
    const two = src.slice(i, i + 2);
    if (['==', '!=', '<=', '>=', '&&', '||', '??'].includes(two)) {
      tokens.push({ type: 'op', value: two });
      i += 2;
      continue;
    }
    if ('+-*/%<>!?:(),.'.includes(c)) {
      tokens.push({ type: 'op', value: c });
      i++;
      continue;
    }
    throw new SyntaxError(`Unexpected character "${c}" in: ${src}`);
  }
  tokens.push({ type: 'eof' });
  return tokens;
}

// ---------------------------------------------------------------- parser (Pratt)

const BINARY = {
  '??': 1, '||': 1, '&&': 2,
  '==': 3, '!=': 3,
  '<': 4, '<=': 4, '>': 4, '>=': 4,
  '+': 5, '-': 5,
  '*': 6, '/': 6, '%': 6,
};

function parse(src) {
  const tokens = tokenize(src);
  let pos = 0;
  const peek = () => tokens[pos];
  const next = () => tokens[pos++];
  const isOp = (v) => peek().type === 'op' && peek().value === v;
  const expect = (v) => {
    if (!isOp(v)) throw new SyntaxError(`Expected "${v}" in: ${src}`);
    next();
  };

  function primary() {
    const t = next();
    switch (t.type) {
      case 'num': case 'str': case 'lit':
        return { k: 'lit', v: t.value };
      case 'dice':
        return { k: 'dice', count: t.count, sides: t.sides, keep: t.keep, explode: t.explode, text: t.text };
      case 'ident':
        return { k: 'var', name: t.value };
      case 'op':
        if (t.value === '(') {
          const e = expr(0);
          expect(')');
          return e;
        }
        if (t.value === '-' || t.value === '!' || t.value === '+') {
          return { k: 'unary', op: t.value, a: expr(7) };
        }
    }
    throw new SyntaxError(`Unexpected token in: ${src}`);
  }

  function postfix(node) {
    for (;;) {
      if (isOp('.')) {
        next();
        const t = next();
        if (t.type !== 'ident') throw new SyntaxError(`Expected property name in: ${src}`);
        node = { k: 'get', obj: node, name: t.value };
      } else if (isOp('(')) {
        next();
        const args = [];
        if (!isOp(')')) {
          do { args.push(expr(0)); } while (isOp(',') && next());
        }
        expect(')');
        node = { k: 'call', fn: node, args };
      } else return node;
    }
  }

  function expr(minPrec) {
    let left = postfix(primary());
    for (;;) {
      const t = peek();
      if (t.type !== 'op') break;
      if (t.value === '?' && minPrec === 0) {
        next();
        const a = expr(0);
        expect(':');
        const b = expr(0);
        left = { k: 'cond', test: left, a, b };
        continue;
      }
      const prec = BINARY[t.value];
      if (!prec || prec <= minPrec) break;
      next();
      left = { k: 'bin', op: t.value, a: left, b: expr(prec) };
    }
    return left;
  }

  const ast = expr(0);
  if (peek().type !== 'eof') throw new SyntaxError(`Unexpected trailing input in: ${src}`);
  return ast;
}

export function compile(src) {
  let ast = cache.get(src);
  if (!ast) {
    ast = parse(String(src));
    cache.set(src, ast);
  }
  return ast;
}

// ---------------------------------------------------------------- evaluation

export const BUILTINS = {
  min: Math.min,
  max: Math.max,
  floor: Math.floor,
  ceil: Math.ceil,
  round: Math.round,
  abs: Math.abs,
  clamp: (v, lo, hi) => Math.min(hi, Math.max(lo, v)),
  /** count(list, value): how many entries equal value, e.g. count(dice, 6) */
  count: (list, value) => (list ?? []).filter((x) => x === value).length,
  sum: (list) => (list ?? []).reduce((a, b) => a + b, 0),
  /** How many values in the list are at least `value` (dice pools: hits). */
  atLeast: (list, value) => (list ?? []).filter((x) => x >= value).length,
};

/** Read one property, honouring the `resolveVar` protocol that entities implement. */
function readProp(obj, name) {
  if (obj == null) return undefined;
  if (typeof obj.resolveVar === 'function') {
    const v = obj.resolveVar(name);
    if (v !== undefined) return v;
  }
  const v = obj[name];
  return typeof v === 'function' ? v.bind(obj) : v;
}

/**
 * Roll dice using `rng` (anything with .die(sides)), recording into `trace`.
 */
export function rollDice({ count, sides, keep = null, explode = false, text }, rng, trace) {
  const dice = [];
  for (let i = 0; i < count; i++) {
    let r = rng.die(sides);
    let total = r;
    while (explode && r === sides && sides > 1) {
      r = rng.die(sides);
      total += r;
    }
    dice.push(total);
  }
  let kept = dice;
  if (keep) {
    const sorted = [...dice].sort((a, b) => (keep.mode === 'kh' ? b - a : a - b));
    kept = sorted.slice(0, keep.n);
  }
  const total = kept.reduce((s, x) => s + x, 0);
  trace?.rolls.push({ expr: text ?? `${count}d${sides}`, dice, kept, total });
  return total;
}

/** Parse a standalone dice string such as "4d6kh3". */
export function parseDice(text) {
  const m = DICE_RE.exec(text.trim());
  if (!m || m[0].length !== text.trim().length) throw new SyntaxError(`Not a dice expression: ${text}`);
  return {
    count: m[1] === '' ? 1 : Number(m[1]),
    sides: m[2] === '%' ? 100 : Number(m[2]),
    keep: m[3] ? { mode: m[3], n: Number(m[4]) } : null,
    explode: !!m[5],
    text,
  };
}

const num = (v) => (v === undefined || v === null ? 0 : v);

function run(node, scope, rng, trace) {
  switch (node.k) {
    case 'lit':
      return node.v;
    case 'dice':
      if (!rng) throw new Error('Expression rolls dice but no rng was provided');
      return rollDice(node, rng, trace);
    case 'var': {
      if (node.name in scope) return scope[node.name];
      const v = readProp(scope, node.name);
      if (v !== undefined) return v;
      if (node.name in BUILTINS) return BUILTINS[node.name];
      if (node.name === 'roll') {
        return (text) => rollDice(parseDice(String(text)), rng, trace);
      }
      if (node.name === 'dice') {
        return (count, sides) => rollDice({ count, sides, text: `${count}d${sides}` }, rng, trace);
      }
      throw new ReferenceError(`Unknown variable "${node.name}"`);
    }
    case 'get':
      return readProp(run(node.obj, scope, rng, trace), node.name);
    case 'call': {
      const fn = run(node.fn, scope, rng, trace);
      if (typeof fn !== 'function') throw new TypeError('Tried to call something that is not a function');
      return fn(...node.args.map((a) => run(a, scope, rng, trace)));
    }
    case 'unary': {
      const v = run(node.a, scope, rng, trace);
      if (node.op === '-') return -num(v);
      if (node.op === '+') return +num(v);
      return !v;
    }
    case 'cond':
      return run(node.test, scope, rng, trace) ? run(node.a, scope, rng, trace) : run(node.b, scope, rng, trace);
    case 'bin': {
      if (node.op === '&&') return run(node.a, scope, rng, trace) && run(node.b, scope, rng, trace);
      if (node.op === '||') return run(node.a, scope, rng, trace) || run(node.b, scope, rng, trace);
      if (node.op === '??') return run(node.a, scope, rng, trace) ?? run(node.b, scope, rng, trace);
      const a = run(node.a, scope, rng, trace);
      const b = run(node.b, scope, rng, trace);
      switch (node.op) {
        case '+': return typeof a === 'string' || typeof b === 'string' ? `${a ?? ''}${b ?? ''}` : num(a) + num(b);
        case '-': return num(a) - num(b);
        case '*': return num(a) * num(b);
        case '/': return num(a) / num(b);
        case '%': return num(a) % num(b);
        case '==': return a == b; // eslint-disable-line eqeqeq
        case '!=': return a != b; // eslint-disable-line eqeqeq
        case '<': return num(a) < num(b);
        case '<=': return num(a) <= num(b);
        case '>': return num(a) > num(b);
        case '>=': return num(a) >= num(b);
      }
    }
  }
  throw new Error(`Bad expression node ${node.k}`);
}

/**
 * Evaluate an expression.
 * @param {string|number|boolean} src  the expression. Non-strings pass straight through.
 * @param {object} scope   variables and functions visible to the expression
 * @param {{rng?: any, trace?: {rolls: any[]}}} [opts]
 */
export function evaluate(src, scope = {}, { rng, trace } = {}) {
  if (typeof src !== 'string') return src;
  return run(compile(src), scope, rng, trace);
}
