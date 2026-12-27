type Value = {
  raw: string, unit: string, amount: string, negative: boolean, currency?: string, zone?: string, year?: string,
  issue?: 'Unrecognized notation' | 'Conflicting currencies' | 'Conflicting modifiers',
  boundary?: string, rate?: string, zeroScale?: number, detached?: boolean, multipleTerms?: boolean, occurrence?: number
}
export type Issue = { problem?: string, warning?: string, reason?: string, value?: string, suggested?: string, needsReason?: boolean }

const months = 'January February March April May June July August September October November December'.split(' ')
const monthPattern = months.map(m => m.slice(0, 3) + '(?:' + m.slice(3) + ')?').join('|') + '|Sept'
const codes = Intl.supportedValuesOf('currency')
const currencies = new Map<string,string>([
  ...codes.map(code => [code, code] as [string,string]),
  ['$', '$'], ['₩', 'KRW'], ['원', 'KRW'], ['€', 'EUR'], ['£', 'GBP'], ['¥', 'JPY'], ['₹', 'INR'],
  ['DOLLAR', '$'], ['DOLLARS', '$'], ['WON', 'KRW'], ['EURO', 'EUR'], ['EUROS', 'EUR'],
  ['YEN', 'JPY'], ['YUAN', 'CNY'], ['STERLING', 'GBP'], ['RUPEE', 'INR'], ['RUPEES', 'INR'],
])
const regions = new Map(Object.entries({
  US: 'USD', AMERICAN: 'USD', CA: 'CAD', C: 'CAD', CANADIAN: 'CAD', AU: 'AUD', A: 'AUD',
  AUSTRALIAN: 'AUD', SG: 'SGD', S: 'SGD', HK: 'HKD', NZ: 'NZD', NT: 'TWD',
}))
const dollars = new Set(regions.values())
const shifts: Record<string, number> = {
  hundred: 2, k: 3, thousand: 3, m: 6, mn: 6, mil: 6, mln: 6, million: 6,
  b: 9, bn: 9, bil: 9, bln: 9, billion: 9, t: 12, tn: 12, trillion: 12,
}
const small = 'zero one two three four five six seven eight nine ten eleven twelve thirteen fourteen fifteen sixteen seventeen eighteen nineteen'.split(' ')
const tens = 'twenty thirty forty fifty sixty seventy eighty ninety'.split(' ')
const digit = '(?:' + small.slice(1, 10).join('|') + ')'
const pair = '(?:(?:' + tens.join('|') + ')(?:[ -]' + digit + ')?|' + small.join('|') + ')'
const group = '(?:(?:' + digit + '|a) +hundred(?: +(?:and +)?' + pair + ')?|' + pair + ')'
// "One and two" names two values. Only join groups connected by a scale word.
const scaleWord = '(?:thousand|million|billion|trillion)'
const words = '\\b(?:' + group + '|a(?= +' + scaleWord + '\\b))(?: +' + scaleWord + ' +(?:and +)?' + group + ')*(?: +' + scaleWord + ')?\\b'
const number = /(?:\d+(?:,\d{3})*(?:\.\d+)?|\.\d+)/.source + '|' + words
const counts = /units?|seats?|orders?|kits?|people|teams?/.source
const units = /per *cent|kg|mg|g|km|cm|mm|ml|lbs?|pounds?|oz|ounces?|hours?|days?|weeks?|minutes?|months?|years?/.source
const knownUnit = new RegExp('^(?:' + units + '|' + counts + '|%)$', 'i')
// Use the same vocabulary for tokenization, spelling variants and diagnostics.
const compoundPeriods = new Map<string,string>()
for (const prefix of ['bi','semi']) for (const base of ['weekly','monthly','annually']) {
  const rate = '/' + prefix + base
  compoundPeriods.set(prefix + '-' + base,rate).set(prefix + base,rate)
}
const compoundRates = new Set(compoundPeriods.values())
const period = /(?:\/ *|(?:per|each|every|a) +)(?:hrs?|hours?|days?|weeks?|fortnights?|mos?|months?|quarters?|yrs?|years?)\b|(?:hourly|daily|weekly|fortnightly|monthly|quarterly|yearly|annually|annual)\b|[월연]/.source +
  '|(?:' + [...compoundPeriods.keys()].join('|') + ')\\b'
const boundary = /(?:no +more +than|or +less|at +most|up +to(?! +date\b)|maximum|no +less +than|or +more|at +least|minimum|plus|less +than|more +than|under|over)\b|<=|>=|[<>≤≥]/.source
const weekday = /(?:Mon(?:day)?|Tue(?:s(?:day)?)?|Wed(?:nesday)?|Thu(?:rs?(?:day)?)?|Fri(?:day)?|Sat(?:urday)?|Sun(?:day)?)\b/.source
const zone = /(?:[PECM](?:[DS])?T|UTC|GMT|KST|JST|CET|CEST|BST|IST|HST|AK[DS]T|A[EW]ST|AEDT|EEST|EET)\b/.source
const followsClock = new RegExp('^(?:' + weekday + '|' + zone + ')', 'i')

// Each match is either a value, a grammatical modifier, or a whole unclassified
// word/symbol. The last branch is essential: no non-space input is skipped.
const pattern = new RegExp([
  /\b(?<pronoun>no[ -]+one)\b/.source,
  /\b(?<institution>U\.S\. +Treasury)\b/.source,
  /\b(?<usa>U\.S\.)/.source,
  /\b(?<clock>noon|midnight)\b/.source,
  '(?<boundary>' + boundary + ')',
  /(?<iso>\b\d{4}-\d{2}-\d{2}\b)/.source,
  '\\b(?<month>' + monthPattern + ')\\.? +(?:(?<monthYear>\\d{4})\\b|(?<day>\\d{1,2})(?:st|nd|rd|th)?\\b(?:,? +(?<year>\\d{4})\\b)?)',
  '\\b(?<firstDay>\\d{1,2})(?:st|nd|rd|th)? +(?<lastMonth>' + monthPattern + ')\\b(?:\\.?,? +(?<lastYear>\\d{4})\\b)?',
  '\\b(?<weekday>' + weekday + ')',
  /\b(?<hour>[01]?\d|2[0-3])(?::(?<minute>[0-5]\d)(?=\b|[ap]\.?m\b)|(?= *[ap]\.?m\b))(?: *(?<meridiem>[ap])\.?m\b)?/.source,
  '\\b(?<onlyMonth>' + monthPattern + ')\\b',
  '\\b(?<zone>' + zone + ')',
  /(?<id>(?:\binvoice\b *(?:(?:number|no\.?) *)?:? *#? *|# *)\d+)(?!\d)/.source,
  '(?<number>' + number + ')',
  /(?<unsupported>\p{N}+)/u.source,
  '(?<period>' + period + ')',
  '(?<count>' + counts + ')(?: +(?:shipped|received|delivered|sold))? *:',
  /(?<word>per +cent\b|[\p{L}\p{M}]+|[^ ])/u.source,
].join('|'), 'giu')

function cardinal(input: string) {
  let total = 0, group = 0
  for (const part of input.toLowerCase().split(/[ -]+/)) {
    if (part === 'and') continue
    if (part === 'a') group = 1
    else if (part === 'hundred') group *= 100
    else if (shifts[part]) {
      total += group * 10 ** shifts[part]
      group = 0
    } else if (tens.includes(part)) group += 10 * (2 + tens.indexOf(part))
    else group += small.indexOf(part)
  }
  return String(total + group)
}

// Shift the decimal point as text to preserve large and fractional amounts exactly.
function magnitude(input: string, shift: number) {
  const decimal = /^[a-z]/i.test(input) ? cardinal(input) : input.replaceAll(',', '')
  const [whole = '', fraction = ''] = decimal.split('.')
  const digits = whole + fraction.padEnd(shift, '0')
  const point = whole.length + shift
  const integer = digits.slice(0, point).replace(/^0+/, '') || '0'
  const rest = digits.slice(point).replace(/0+$/, '')
  return rest ? integer + '.' + rest : integer
}

function unitName(label: string) {
  if (/^per *cent$/.test(label)) return '%'
  if (/^(?:pounds?|lbs?)$/.test(label)) return 'lb'
  if (/^(?:ounces?|oz)$/.test(label)) return 'oz'
  return label.replace(/s$/, '')
}

// White_Space is folded first so ordinary line breaks and tabs never count
// as hidden controls. Keep UTF-16 offsets even for supplementary characters.
export const invisible = /[\p{Default_Ignorable_Code_Point}\p{Cf}\p{Cc}\u2800]/gu
export function normalize(text: string) {
  const offsets: number[] = []
  const folded = text.replace(/\p{White_Space}/gu, ' ')
    .replace(/[！-～]/g, ch => String.fromCharCode(ch.charCodeAt(0) - 0xfee0))
    .replace(/￦/g, '₩').replace(/[−–‐‑﹣]/g, '-')
  let cursor = 0, view = ''
  for (const m of folded.matchAll(invisible)) {
    view += folded.slice(cursor, m.index)
    while (cursor < m.index) offsets.push(cursor++)
    cursor += m[0].length
  }
  view += folded.slice(cursor)
  while (cursor < text.length) offsets.push(cursor++)
  const original = (start: number, end: number) =>
    text.slice(start ? offsets[start-1]! + 1 : 0, offsets[end] ?? text.length)
  const offset = (i: number) => i === 0 ? 0 : offsets[i] ?? text.length
  return { view, original, offset, hidden: view.length !== text.length }
}

type Token = { start: number, end: number, word: string, g: Record<string,string>, core?: Value }

function anchor(g: Token['g']): Value | undefined {
  let unit: string, amount: string, year: string | undefined
  if (g.unsupported) {
    return { raw: '', unit: 'unsupported', amount: g.unsupported, negative: false, issue: 'Unrecognized notation' }
  } else if (g.number) {
    unit = ''
    amount = magnitude(g.number, 0)
  } else if (g.id) {
    unit = 'identifier'
    amount = g.id.replace(/\D/g, '')
  } else if (g.iso) {
    unit = 'date'
    year = g.iso.slice(0,4)
    amount = g.iso.slice(5)
  } else if (g.onlyMonth || g.monthYear) {
    unit = 'month'
    year = g.monthYear
    amount = (g.onlyMonth ?? g.month)!.slice(0,3).toLowerCase()
  } else if (g.month || g.lastMonth) {
    unit = 'date'
    const name = (g.month ?? g.lastMonth)!.slice(0,3).toLowerCase()
    const month = String(months.findIndex(m => m.toLowerCase().startsWith(name)) + 1).padStart(2,'0')
    year = g.year ?? g.lastYear
    amount = month + '-' + (g.day ?? g.firstDay)!.padStart(2,'0')
  } else if (g.weekday) {
    unit = 'weekday'
    amount = g.weekday.slice(0,3).toLowerCase()
  } else if (g.clock) {
    unit = 'time'
    amount = g.clock.toLowerCase() === 'noon' ? '12:00' : '0:00'
  } else if (g.hour) {
    unit = 'time'
    const hour = g.meridiem ? Number(g.hour) % 12 + (g.meridiem.toLowerCase() === 'p' ? 12 : 0) : Number(g.hour)
    amount = hour + ':' + (g.minute ?? '00')
  } else return
  return { raw: '', unit, amount, negative: false, year }
}

function periodUnit(word: string) {
  const compound = compoundPeriods.get(word)
  if (compound) return compound
  const base = word.replace(/^(?:\/|each|every|per|a\b) */, '')
  if (/^h/.test(base)) return '/hour'
  if (/^d/.test(base)) return '/day'
  if (/^w/.test(base)) return '/week'
  if (/^f/.test(base)) return '/fortnight'
  if (/^q/.test(base)) return '/quarter'
  if (/^[m월]/.test(base)) return '/month'
  return '/year'
}

// Combined affixes such as bnUSD or 천만원 must be consumed in full.
const compound = new RegExp('^(.+?)(' + codes.join('|') + '|원)$', 'i')
const koreanPowers = new Map(Object.entries({ 십: 1, 백: 2, 천: 3, 만: 4, 억: 8, 조: 12 }))
function power(word: string) {
  const scale = word.replace(/^(hundred|thousand|million|billion|trillion)s$/, '$1')
  if (Object.hasOwn(shifts,scale)) return shifts[scale]
  if (/^(?:[십백천]?[만억조]|[십백천])$/.test(scale))
    return [...scale].reduce((sum,ch) => sum + koreanPowers.get(ch)!, 0)
}

// Intl may end a sentence at an abbreviation. A detached fragment can
// contain a qualifier of any length or script, even one we cannot decode.
export function continuesNotation(previous: string, next: string) {
  const before = normalize(previous).view
  const after = normalize(next).view
  const clock = /\b[ap]\.m\.$/i.test(before)
  if (clock && followsClock.test(after)) return true
  const scale = /\d[ -]*(\p{L}+)\.$/u.exec(before)
  if (!clock && (!scale || power(scale[1]!.toLowerCase()) === undefined)) return false
  return /^(?:\(|\[)/u.test(after) || /^[\p{L}\p{M}\p{Sc}]+(?: +dollars?)?\.?$/iu.test(after)
}

function lex(view: string) {
  const tokens: Token[] = []
  for (const m of view.matchAll(pattern)) {
    const g = m.groups!
    const word = m[0].toLowerCase()
    const start = m.index, end = start + m[0].length
    const parts = g.word && compound.exec(word)
    if (parts && power(parts[1]!) !== undefined) {
      const join = start + parts[1]!.length
      tokens.push({ word: parts[1]!, start, end: join, g: {} }, { word: parts[2]!, start: join, end, g: {} })
    } else tokens.push({ start, end, word, g, core: anchor(g) })
  }
  return tokens
}

// Classification is sentence-wide. Prose can affect which of two figures a
// qualifier belongs to, but can never stop the collection of later tokens.
type Kind = 'currency' | 'rate' | 'zone' | 'boundary' | 'scale' | 'unit' | 'affix'
type Modifier = { kind: Kind, key: string }
const prose = new Set((
  'a an the we it they this that and or is was were be been has have will must can of in by to from on at for after until with then while whereas ' +
  'owe owes pay pays paid payable bill billed charge charged sent send shipped received delivered sold added fulfilled ' +
  'starts meet weighs costs says arrived grew rose fell support opens due applies ' +
  'outstanding fee price payment cost rate plan subscription amount total balance net budget forecast revenue sales ' +
  'shipment dispatch count box deposit discount invoice final public beta room pilot private test item record'
).split(' '))

function bound(word: string) {
  if (/^(?:or less|at most|up to|no more than|maximum|<=|≤)$/.test(word)) return '<='
  if (/^(?:or more|at least|no less than|minimum|plus|\+|>=|≥)$/.test(word)) return '>='
  return /^(?:less than|under|<)$/.test(word) ? '<' : '>'
}

function currencyOf(t: Token, next?: Token) {
  const key = t.word.toUpperCase()
  if (t.g.usa) return 'USD'
  if (t.word === 'us' && t.g.word === 'us' && !/^(?:\$|dollars?)$/.test(next?.word ?? '')) return
  // Some ISO codes are also ordinary words (ALL, TRY, ...).
  if (/^(?:ALL|TRY|TOP|MAD|PEN|GEL|COP|RUB|BOB|SOS|BAM)$/.test(key) && t.g.word !== key) return
  return currencies.get(key) ?? (key.length > 1 || next?.word === '$' && t.end === next.start
    ? regions.get(key) : undefined)
}

const clauseBreak = /^(?:and|or|then|while|whereas|,|;)$/
const balanceHeading = /^(?:balance|net|total)$/
function classify(list: Token[], source: ReturnType<typeof normalize>) {
  const modifiers = new Map<number,Modifier>()
  const signs = new Set<number>()
  const residual: string[] = [], names: string[] = []
  const clauses: number[] = []
  let clause = 0, numberSeen = false
  for (const [i,t] of list.entries()) {
    const { word, g, start, end } = t
    const prev = list[i-1], next = list[i+1]
    const prior = prev?.word ?? '', following = next?.word ?? ''
    if (clauseBreak.test(word)) clause++
    clauses.push(clause)
    if (g.number) numberSeen = true
    if (t.core || g.institution || g.pronoun) continue
    const currency = currencyOf(t,next)
    const exponent = power(word)
    const left = prev?.end === start, right = next?.start === end
    const add = (kind: Kind, key: string) => modifiers.set(i,{ kind, key })
    if (g.zone) add('zone',word.toUpperCase())
    else if (g.period) add('rate',periodUnit(word))
    else if (g.boundary) add('boundary',bound(word.replace(/ +/g,' ')))
    else if (currency) add('currency',currency)
    else if (exponent !== undefined) {
      // A scale with no coefficient is a fact in its own right. Plurals
      // describe an order of magnitude, not an exact count.
      const independent = !numberSeen || clauseBreak.test(prior) || following === 'of'
      if (independent && /^(?:hundred|thousand|million|billion|trillion)s?$/.test(word)) {
        g.number = magnitude('1',exponent)
        t.core = anchor(g)!
        if (word.endsWith('s')) t.core.boundary = 'approximate'
        numberSeen = true
      } else add('scale',String(exponent))
    } else if (word === '+') {
      if (prev?.g.number || modifiers.get(i-1)?.kind === 'currency' && numberSeen && !next?.g.number)
        add('boundary','>=')
      else if (right && (next?.g.number || next && currencyOf(next,list[i+2]))) signs.add(i)
      else add('boundary','>=')
    } else if (word === '-') {
      // Keep every possible minus until a figure consumes it. Word joins
      // (pay-monthly, Pay-$20, 4.2-billion) and label separators are neutral.
      const leadsAmount = next?.g.number || next && currencyOf(next,list[i+2])
      const joined = left && right && (
        prior === 'pay' && leadsAmount ||
        /^\p{L}/u.test(following) && (
          /\p{L}$/u.test(prior) && !prev?.core && modifiers.get(i-1)?.kind !== 'currency' && !leadsAmount ||
          prev?.g.number && (next?.g.period || power(following) !== undefined)))
      const separator = !left && !right && leadsAmount &&
        !(balanceHeading.test(prior) && source.original(start,end).includes('−')) &&
        (i === 1 && prev?.g.period || /^(?:deposit|fee|price|payment|balance|total|amount|budget|net)$/.test(prior))
      if (!joined && !separator) signs.add(i)
    } else if (word === 'negative' || word === 'minus') signs.add(i)
    else if (g.count) add('unit',unitName(g.count.toLowerCase()))
    else if ((knownUnit.test(word) || word === 'customers') &&
      (prev?.g.number || prior === '+' || modifiers.get(i-1)?.kind === 'scale' ||
        prior === 'of' && list[i-2]?.core?.boundary === 'approximate'))
      add('unit',unitName(word))
    else if (/^[.,;:!?()[\]{}]$/.test(word)) continue
    else {
      // A hyphenated unknown suffix (4.2-qq) is still attached to its number.
      const joined = prior === '-' && list[i-2]?.g.number && list[i-2]!.end === prev?.start
      const attached = left && (prev?.core || modifiers.has(i-1) || joined) ||
        right && (next?.core || next && currencyOf(next,list[i+2]))
      const wrapped = prior === '(' && following === ')'
      const code = /^\p{Lu}{2,}$/u.test(g.word ?? '')
      if (!attached && !wrapped && !code) {
        if (prose.has(word) || word === 'year' && following === 'is' ||
          word === 'quarter' && prior === 'this' || word === 'repeat' && following === 'orders' ||
          word === 'orders' && prior === 'repeat') continue
        if (/^(?:mr|ms|mrs|dr|prof)$/.test(word) && following === '.') continue
        if (/^\p{Lu}\p{Ll}+$/u.test(g.word ?? '') && (prior === 'pays' || following === 'pays' ||
          prior === '.' && /^(?:mr|ms|mrs|dr|prof)$/.test(list[i-2]?.word ?? ''))) {
          names.push(g.word!)
          continue
        }
      }
      const raw = source.original(start,end)
      residual.push(raw)
      if (attached) add('affix',raw)
    }
  }
  return { modifiers, signs, clauses, residual, names }
}

type Fact = {
  index: number, token: Token, value: Value, start: number, end: number,
  currencies?: Set<string>, rates?: Set<string>, scale?: number
}
type Amount = Fact & { first: number, last: number }

// A balanced pair can contain connecting words ("$20 billed monthly") or
// nested qualifiers ("$20 (CAD)"), but must start and end with parts of
// the same figure. Tracking the last two anchors rules out a second value.
function enclosedAmounts(list: Token[], { modifiers, signs }: ReturnType<typeof classify>) {
  const stack: number[] = []
  const spans = new Map<number,{open: number, close: number}>()
  const part = (i: number) => {
    const kind = modifiers.get(i)?.kind
    return list[i]!.g.number || signs.has(i) || kind && kind !== 'affix' && kind !== 'zone'
  }
  let figure = -1, previous = -1
  for (const [i,t] of list.entries()) {
    if (t.word === '(') stack.push(i)
    else if (t.word === ')') {
      const open = stack.pop()
      if (open === undefined || previous >= open || figure <= open || !list[figure]!.g.number) continue
      if ((part(open+1) || list[open+1]!.word === '(') && (part(i-1) || list[i-1]!.word === ')'))
        spans.set(figure,{open,close:i})
    } else if (t.core) {
      previous = figure
      figure = i
    }
  }
  return spans
}

// first/last delimit the local amount in tokens. Later associations may
// widen start/end for display, but cannot change these edges or the sign.
function readAmount(fact: Fact, list: Token[], source: ReturnType<typeof normalize>,
  { modifiers, signs, residual }: ReturnType<typeof classify>, span?: {open: number, close: number}): Amount {
  let first = fact.index, last = fact.index
  const currency = (i: number) => modifiers.get(i)?.kind === 'currency'
  const suffixOfAmount = (i: number) => currency(i) || modifiers.get(i)?.kind === 'scale'
  while (first > 0) {
    const prev = list[first-1]!
    if (currency(first-1) || prev.word === ':' && currency(first-2)) {
      first -= prev.word === ':' ? 2 : 1
      continue
    }
    if (!signs.delete(first-1)) break
    fact.value.negative ||= prev.word !== '+'
    fact.start = prev.start
    first--
  }
  // Include forms like 4.2-billion, 4.2bn CAD and $20 (CAD).
  while (list[last+1]) {
    const next = list[last+1]!.word
    if (suffixOfAmount(last+1)) last++
    else if (next === '-' && modifiers.get(last+2)?.kind === 'scale') last += 2
    else if (next === '(' && suffixOfAmount(last+2) && list[last+3]?.word === ')') last += 3
    else break
  }
  // A trailing bookkeeping sign ($20-, 20 USD-) must end the token.
  const suffix = list[last+1]
  if (suffix?.word === '-' && suffix.start === list[last]!.end &&
    !/[\p{L}\p{N}\p{Sc}]/u.test(source.view[suffix.end] ?? '')) {
    signs.delete(last+1)
    fact.value.negative = true
    fact.end = suffix.end
    last++
  }

  if (span) {
    const { open, close } = span
    const previous = list[open-1]
    const before = previous?.word === ':' ? list[open-2] : previous
    const predicate = list[close+1]?.word ?? ''
    const hasUnit = modifiers.get(fact.index+1)?.kind === 'unit'
    // Preserve explanatory asides ("The fee ($20) is due", "The shipment
    // (12 units) arrived") and compact count labels such as Box(12 units).
    const aside = before?.g.word && /^\p{L}/u.test(before.word) && !balanceHeading.test(before.word) &&
      (/^(?:is|was|has|will|must|arrived)$/.test(predicate) ||
        before.word === 'box' && before.end === list[open]!.start && hasUnit)
    if (!aside) fact.value.negative = true
    // An arriving quantity can be an aside. An arriving monetary or bare
    // amount leaves the parentheses ambiguous, so keep them for review.
    else if (predicate === 'arrived' && !hasUnit)
      residual.push(source.original(list[open]!.start,list[close]!.end))
    fact.start = Math.min(fact.start,list[open]!.start)
    fact.end = Math.max(fact.end,list[close]!.end)
    first = Math.min(first,open)
    last = Math.max(last,close)
  }
  return { ...fact, first, last }
}

// Local affixes, clocks and single-figure sentences. Multi-figure terms
// are resolved separately, without a nearest-number fallback.
function associate(list: Token[], clauses: number[], candidates: Fact[], modifiers: Map<number,Modifier>, kinds: Kind[]) {
  if (!candidates.length) return
  let cursor = 0
  for (const [i,m] of modifiers) {
    if (!kinds.includes(m.kind)) continue
    while (cursor < candidates.length && candidates[cursor]!.index < i) cursor++
    const before = candidates[cursor-1], after = candidates[cursor]
    let owner = before ?? after!
    if (before && after) {
      const t = list[i]!
      const prefix = t.end === after.token.start
      const suffix = before.token.end === t.start || /^(?:or |\+)/.test(t.word)
      const withBefore = clauses[before.index] === clauses[i]
      const withAfter = clauses[after.index] === clauses[i]
      if (withBefore !== withAfter) owner = withAfter ? after : before
      else if (!suffix && (prefix || after.index - i < i - before.index)) owner = after
    }
    apply(owner,m,list[i]!)
    modifiers.delete(i)
  }
}

function apply(fact: Fact, m: Modifier, t: Token) {
  const v = fact.value
  fact.start = Math.min(fact.start,t.start)
  fact.end = Math.max(fact.end,t.end)
  if (m.kind === 'currency') (fact.currencies ??= new Set()).add(m.key)
  else if (m.kind === 'rate') (fact.rates ??= new Set()).add(m.key)
  else if (m.kind === 'scale') {
    if (fact.scale || /(?:thousand|million|billion|trillion)$/i.test(fact.token.g.number!))
      v.issue = 'Conflicting modifiers'
    fact.scale = Number(m.key)
  } else if (m.kind === 'affix') v.issue ??= 'Unrecognized notation'
  else {
    if (v[m.kind] && v[m.kind] !== m.key) v.issue = 'Conflicting modifiers'
    v[m.kind] = m.key
  }
}

function finish(fact: Fact, source: ReturnType<typeof normalize>,
  identical: boolean, alternatives: Set<string>) {
  const { value: v, token } = fact
  const { start } = fact
  let end = fact.end
  if (token.g.number) {
    if (fact.rates) {
      v.rate = [...fact.rates].join(' ')
      if (fact.rates.size > 1) {
        if (identical) v.multipleTerms = true
        else v.issue = 'Conflicting modifiers'
      }
    }
    if (fact.scale) v.amount = magnitude(v.amount,fact.scale)
    // Decimal normalization alone would erase every scale attached to zero.
    if (v.amount === '0') v.zeroScale = fact.scale ?? power(token.g.number.toLowerCase().split(' ').at(-1)!)
    if (fact.currencies) {
      const codes = fact.currencies
      if ([...codes].some(c => dollars.has(c))) codes.delete('$')
      if (codes.size > 1) {
        // "USD or CAD" offers a choice. "US$42 CAD" contradicts itself.
        if (identical && [...codes].every(code => alternatives.has(code))) v.multipleTerms = true
        else v.issue = 'Conflicting currencies'
      }
      v.currency = [...codes].sort().join(' ')
    }
    if (v.currency && v.unit) v.issue ??= 'Unrecognized notation'
    if (v.currency) v.unit = 'money'
    // Include the closing punctuation of a modifier such as "$20 (CAD)".
    const inner = source.view.slice(start,end)
    if (inner.lastIndexOf('(') > inner.lastIndexOf(')')) end += /^ *\)/.exec(source.view.slice(end))?.[0].length ?? 0
  }
  v.raw = source.original(start,end)
  return v
}

// A condition between two figures can point either way. Only bind it
// inside its own clause, using explicit syntax when that clause has peers.
function localOwner(list: Token[], i: number, m: Modifier, before?: Fact, after?: Fact) {
  const prior = list[i-1]?.word, next = list[i+1]?.word
  if (m.kind === 'currency') {
    const prefix = after && (list[i]!.end === after.token.start ||
      next === '$' && after.index === i+2 || /^\p{Sc}$/u.test(list[i]!.word) && after.index === i+1)
    const suffix = before && (before.token.end === list[i]!.start || prior === 'in' && next === 'for')
    if (prefix && !suffix && !(before && prior === 'in')) return after
    if (suffix && !prefix) return before
  }
  if (m.kind === 'boundary') {
    if (before && (next === 'for' || /^(?:or |\+)/.test(list[i]!.word))) return before
    if (after && (prior === 'for' || !before && (after.index === i+1 || next === '$'))) return after
  }
  if (m.kind === 'rate' && before && next === 'for') return before
}

// Repeating a figure or a term does not make its occurrences interchangeable.
function occurrence(counts: Map<string,number>, key: string) {
  const n = (counts.get(key) ?? 0) + 1
  counts.set(key,n)
  return n
}

// Match the whole price/capacity phrase, so a verb on either side of the
// period cannot silently turn an activity count into a subscription price.
function directSeatRate(list: Token[], price: Amount, seats: Fact, rate: number) {
  const n = seats.index
  const endsAt = (i: number) => !list[i+1] || /^[.!?]$/.test(list[i+1]!.word)
  if (price.index < n) {
    // "$20 monthly for 5 seats" or "$20 for 5 seats per month".
    return price.last+1 === rate && rate === n-2 && endsAt(n+1) ||
      price.last === n-2 && rate === n+2 && endsAt(rate)
  }
  // "Monthly charge for 5 seats is $20".
  return rate === n-3 && /^(?:charge|fee|price)$/.test(list[rate+1]!.word) &&
    /^(?:is|was)$/.test(list[n+2]!.word) && price.first === n+3 && endsAt(price.last)
}

function prepare(text: string) {
  const source = normalize(text), list = lex(source.view)
  const classified = classify(list,source)
  const spans = enclosedAmounts(list,classified)
  const { modifiers, clauses, residual, names, signs } = classified
  const facts: Fact[] = [], numbers: Amount[] = []
  for (const [index,token] of list.entries()) if (token.core) {
    const fact = { index, token, value: token.core, start: token.start, end: token.end }
    if (token.g.number) {
      const amount = readAmount(fact,list,source,classified,spans.get(index))
      numbers.push(amount)
      facts.push(amount)
    } else facts.push(fact)
  }
  for (const i of signs) residual.push(source.original(list[i]!.start,list[i]!.end))
  associate(list,clauses,numbers,modifiers,['unit','scale'])
  const links = []
  const positions: string[] = []
  const ambiguous = new Set<string>(), alternatives = new Set<string>()
  if (numbers.length < 2) {
    for (const [i,m] of modifiers) {
      const previous = modifiers.get(i-2)
      if (m.kind === 'currency' && list[i-1]?.word === 'or' && previous?.kind === 'currency')
        alternatives.add(previous.key).add(m.key)
    }
    associate(list,clauses,numbers,modifiers,['currency','rate'])
    associate(list,clauses,facts,modifiers,['boundary'])
  } else {
    const byClause = new Map<number,Fact[]>()
    for (const f of numbers) {
      const clause = clauses[f.index]!
      if (!byClause.has(clause)) byClause.set(clause,[])
      byClause.get(clause)!.push(f)
    }
    // Only a literal "for N seats" can describe the capacity of one price.
    const seats = numbers.find(f => f.value.unit === 'seat' && list[f.index-1]?.word === 'for' &&
      /^seats?$/.test(list[f.index+1]?.word ?? ''))
    const seatPrice = numbers.length === 2 && byClause.size === 1 &&
      list.some(t => /^(?:pay|paid|charge|fee|price|costs)$/.test(t.word)) &&
      numbers.find(f => !f.value.unit)
    const terms = new Map<string,number>()
    let slot = 0
    for (const [i,m] of modifiers) {
      if (m.kind !== 'currency' && m.kind !== 'rate' && m.kind !== 'boundary') continue
      while (slot < numbers.length && numbers[slot]!.index < i) slot++
      const clause = clauses[i]!, local = byClause.get(clause) ?? []
      const before = numbers[slot-1], after = numbers[slot]
      const seatRate = local.length === 2 && seats && m.kind === 'rate'
      const priceTerm = local.length === 2 && seats && seatPrice &&
        (m.kind === 'currency' || seatRate && directSeatRate(list,seatPrice,seats,i))
      // A rejected seat phrase must not fall back to the generic "rate for" rule.
      let owner: Fact | undefined
      if (local.length <= 1) owner = local[0]
      else if (priceTerm) owner = seatPrice
      else if (!seatRate) owner = localOwner(list,i,m,
        before && clauses[before.index] === clause ? before : undefined,
        after && clauses[after.index] === clause ? after : undefined)
      const term = m.kind + ':' + m.key
      const key = term + ':' + occurrence(terms,term)
      if (!owner) ambiguous.add(key)
      // Keep the slot even for equal-valued figures. Multiset comparison
      // alone cannot see a term move between two occurrences of $20.
      if (!priceTerm) positions.push([key,clause,slot,owner && (owner === before ? 'after' : 'before')].join(':'))
      links.push({i,m,key,owner})
    }
  }
  const clocks = facts.filter(f => f.value.unit === 'time')
  associate(list,clauses,clocks,modifiers,['zone'])
  associate(list,clauses,facts,modifiers,['affix'])
  return { source, list, facts, modifiers, residual, names, links, positions, ambiguous, alternatives }
}

function sentence(parsed: ReturnType<typeof prepare>, identical = false, uncertain = parsed.ambiguous) {
  const { source, list, facts, modifiers, residual, names, links, alternatives } = parsed
  for (const {i,m,key,owner} of links) {
    // Compare an unresolved term as a separate fact on both sides. Its
    // absence or a different term still blocks even a reasoned approval.
    if (!owner || uncertain.has(key)) continue
    apply(owner,m,list[i]!)
    modifiers.delete(i)
  }
  for (const [i,m] of modifiers) {
    const t = list[i]!
    // Never discard an unbound condition. A currency, period, bound or
    // time zone can be the entire claim even if there are no digits.
    if (m.kind === 'affix') continue
    if (m.kind === 'currency' && m.key === '$' && dollars.has(modifiers.get(i-1)?.key ?? '')) continue
    const value = { raw: '', unit: m.kind, amount: m.key, negative: false }
    facts.push({ index: i, token: t, value, start: t.start, end: t.end })
  }
  const figures = new Map<string,number>()
  const result = facts.sort((a,b) => a.index-b.index).map(f => {
    if (source.view.slice(f.start,f.end).split(' ').some(w => prose.has(w.toLowerCase()))) f.value.detached = true
    const value = finish(f,source,identical,alternatives)
    // A year qualifies a calendar day just as a zone qualifies a clock.
    // Count the underlying value before comparing any of its qualifiers.
    value.occurrence = occurrence(figures,value.unit + ':' + value.amount)
    return value
  })
  return { facts: result, residual, hidden: source.hidden, names: names.sort().join(' ') }
}

export const values = (text: string) => sentence(prepare(text)).facts.map(v => v.raw)
const sameKind = (a: Value, b: Value) => a.occurrence === b.occurrence && a.unit === b.unit && a.currency === b.currency &&
  a.zone === b.zone && a.rate === b.rate && a.boundary === b.boundary && a.zeroScale === b.zeroScale
const omittedYear = (a: Value, b: Value) => a.unit === 'date' && a.amount === b.amount && !a.year && !!b.year
const sameValue = (a: Value, b: Value) => sameKind(a,b) && a.negative === b.negative &&
  a.amount === b.amount && a.year === b.year && (!a.issue && !b.issue ||
    a.issue === 'Unrecognized notation' && b.issue === a.issue && a.raw === b.raw)

function mismatch(a: Value, b: Value | undefined, unknown: boolean) {
  if (a.issue === 'Conflicting currencies' && b?.issue === a.issue && a.currency !== b.currency)
    return 'Currency mismatch'
  if (a.issue || b?.issue) return a.issue ?? b!.issue!
  if (b && a.negative !== b.negative && (sameKind(a,b) || a.amount === b.amount)) return 'Sign mismatch'
  if (b && unknown && a.currency !== b.currency && (!a.unit || !b.unit)) return 'Unrecognized notation'
  if (a.unit === 'currency' || b && a.currency !== b.currency && (a.unit === b.unit || !a.unit || !b.unit)) return 'Currency mismatch'
  if (a.unit === 'boundary' || b && a.boundary !== b.boundary) return 'Boundary mismatch'
  const first = a.unit === 'rate' ? a.amount : a.rate
  const second = b?.unit === 'rate' ? b.amount : b?.rate
  if (first !== second && (compoundRates.has(first ?? '') || compoundRates.has(second ?? ''))) return 'Period mismatch'
  if (a.unit === 'rate' || b && (a.unit !== b.unit || a.rate !== b.rate)) return 'Unit mismatch'
  if (a.unit === 'date' || a.unit === 'weekday' || a.unit === 'month') return 'Date mismatch'
  if (a.unit === 'time' || a.unit === 'zone') return 'Time mismatch'
  return 'Amount mismatch'
}

// Consume a multiset, not a membership test: a single source value cannot
// confirm two draft values. Only the documented year omission is directional.
function difference(draft: Value[], evidence: Value[]) {
  const extra = [...evidence]
  const missing = draft.filter(a => {
    const i = extra.findIndex(b => sameValue(a,b))
    if (i < 0) return true
    extra.splice(i,1)
    return false
  })
  let partial: Value | undefined
  for (const a of missing) {
    const i = extra.findIndex(b => !a.issue && !b.issue && sameKind(a,b) && omittedYear(a,b))
    if (i < 0) return { missing: a, extra }
    partial = a
    extra.splice(i,1)
  }
  return { partial, extra }
}

// Only the multiple-term review gate ignores a final full stop. Parse the
// complete lines and keep their original spans for decisions and receipts.
const billingLine = (view: string) => view.trim().replace(/ +/g,' ').replace(/ ?\.$/,'')

export function compareValues(text: string, note: string): Issue {
  const a = prepare(text), b = prepare(note)
  const identical = billingLine(a.source.view) === billingLine(b.source.view)
  const uncertain = new Set([...a.ambiguous,...b.ambiguous])
  const left = sentence(a,identical,uncertain), right = sentence(b,identical,uncertain)
  const draft = left.facts, evidence = right.facts
  if (!draft.length && !evidence.length) return {}
  const context = ' Draft: ' + text + ' Source: ' + note
  if (!draft.length || !evidence.length)
    return { problem: 'Missing value', reason: 'Only one line states the value or condition.' + context,
      value: draft[0]?.raw ?? text }

  const { missing, extra, partial } = difference(draft,evidence)
  const unknown = !!(left.residual.length || right.residual.length)
  const hidden = left.hidden || right.hidden
  const changedNames = left.names !== right.names
  if (missing) {
    const peers = extra.filter(b => sameKind(missing,b))
    const sameAmount = extra.filter(b => missing.amount === b.amount && missing.occurrence === b.occurrence &&
      (missing.unit === b.unit || missing.currency && missing.currency === b.currency))
    const other = sameAmount.length === 1 ? sameAmount[0] : peers.length === 1 ? peers[0]
      : extra.length === 1 ? extra[0] : undefined
    const problem = mismatch(missing,other,unknown)
    const single = draft.length === 1 && evidence.length === 1
    const suggested = other && single && !unknown && !hidden && !changedNames &&
      !missing.issue && !other.issue && !missing.detached && !other.detached &&
      !!missing.unit && sameKind(missing,other) && missing.negative === other.negative &&
      /^(?:Amount|Date|Time) mismatch$/.test(problem) ? other.raw : undefined
    const reason = other && !unknown && single
      ? 'The draft says ' + missing.raw + '. The source says ' + other.raw + '.'
      : 'Check the values and conditions.' + context
    if (other && !missing.issue && !other.issue && single &&
        missing.amount === other.amount && missing.negative === other.negative &&
        missing.boundary === other.boundary && missing.rate === other.rate && (!missing.unit || !other.unit) &&
        /^(?:unit|seat|order|kit|people|team)$/.test(missing.unit || other.unit)) {
      return { warning: 'Check the unit', reason: reason + ' One count has no label.', needsReason: true }
    }
    return { problem, reason, value: missing.raw, suggested }
  }
  if (extra.length) return { problem: 'Missing value', value: text,
    reason: 'The source contains an additional value or condition.' + context }
  if (draft.some(v => v.multipleTerms) || evidence.some(v => v.multipleTerms))
    return { warning: 'Check the terms', needsReason: true,
      reason: 'Both lines list multiple periods or currencies. Confirm how they apply.' + context }
  if (uncertain.size || a.positions.join('|') !== b.positions.join('|'))
    return { warning: 'Check the figures', needsReason: true,
      reason: 'Confirm which figure each period, currency or limit applies to.' + context }
  // Even identical unknown notation needs a reason. Never silently trust a
  // token merely because the same unsupported spelling occurs in both lines.
  if (hidden || unknown || changedNames || draft.some(v => v.issue) || evidence.some(v => v.issue)) {
    const changed = JSON.stringify(left.residual) !== JSON.stringify(right.residual)
    const detail = hidden ? 'Check hidden characters.' : changedNames ? 'Confirm the names beside the amount.' :
      changed ? 'The unrecognized terms differ. Check both lines.' : 'Check the notation in both lines.'
    return { warning: hidden ? 'Check hidden characters' : 'Unrecognized notation', needsReason: true,
      reason: detail + context }
  }
  if (partial) return { warning: 'Check the year', reason: partial.raw + ' matches the month and day. The draft omits the year.' }
  const bare = draft.find(v => !v.unit || v.unit === 'customer')
  if (bare) return { warning: 'Check the number', reason: bare.amount + ' matches. Confirm what it refers to before approving.' }
  return {}
}
