import assert from 'node:assert/strict'
import { existsSync, readFileSync } from 'node:fs'
import { test } from 'node:test'
import { transformSync } from 'esbuild'
import { compareValues, type Issue } from '../src/values'

const revision = '6540e0c0c30f2936c55a4aa8e68f40944917b250'
async function loadBaseline(): Promise<typeof compareValues> {
  // Compile the exact, self-contained module in memory. Never check out files
  // over the working tree or resolve any dependencies from the candidate.
  const source = readFileSync(new URL('./baseline/values-v1.6.ts', import.meta.url))
  const { code } = transformSync(source,{loader:'ts',format:'esm',target:'node22'})
  return (await import('data:text/javascript;base64,' + Buffer.from(code).toString('base64'))).compareValues
}

// A warning alone (e.g. a bare number) still permits an ordinary approval.
const guarded = (issue: Issue) => !!(issue.problem || issue.needsReason)

function matrix(check: (group: string, a: string, b: string) => void) {
  const amounts = ['$20','$4,200','$4.20','$4.2k','4,200','USD 4200','4,200 USD','US$4,200',
    '$4.2bn USD','４，２００','€20','₩4 천만','5%','12 units','12 kg']
  const labels = ['Balance','Net','Total','Amount','Price','Fee','Deposit','Payment','Budget']
  const terms = [' per month',' monthly','/month',' annually',' each week',' or less',
    ' or more',' at most',' weekly','/year',' every quarter',' monthly or less',
    ' in USD',' billed annually',' charged monthly',' paid monthly',' per month in CAD',
    ', monthly',' (monthly)',' (CAD) per month']
  const headings = ['', 'The balance is ', 'The price was ', 'Pay ']
  for (const label of labels) headings.push(label + ': ',label + ' ')
  for (const prefix of ['Monthly','Semi-monthly','Weekly','Quarterly','Annual','Daily','Bi-weekly',
    'Minimum','Maximum','Up to','At least','USD']) {
    for (const label of ['balance','net','total']) for (const separator of [': ',' ']) {
      headings.push(prefix + ' ' + label + separator)
    }
  }
  for (const head of headings) for (const n of amounts) {
    check('heading',head + n,head + '(' + n + ')')
    for (const term of terms) {
      const plain = head + n + term
      check('enclosed',plain,head + '(' + n + term + ')')
      check('outside',plain,head + '(' + n + ')' + term)
    }
  }

  const compounds = ['pay-monthly','pay-weekly','pay-quarterly','paid-monthly','semi-annual',
    'non-refundable','pre-paid','fixed-price','bi-weekly']
  const verbs = ['is','was','costs','pays','owes','grew','fell','rose','paid','billed','charged']
  const starts = ['', ...labels.map(l => l + ': '), ...verbs.map(v => 'The balance ' + v + ' '),
    ...compounds.map(c => 'The ' + c + ' plan is '),
    ...headings.filter(h => h.endsWith(' balance: '))]
  for (const head of starts) for (const sign of ['-','–','−']) {
    for (const n of amounts) {
      check('spaced',head + n,head + sign + ' ' + n)
      check('adjacent',head + n,head + sign + n)
    }
    for (const currency of ['$','US$','€','₩','USD ','CAD ']) for (const n of ['20','4,200','4.2k']) {
      check('currency',head + currency + n,head + currency + sign + ' ' + n)
    }
  }
  for (const verb of verbs) for (const sign of ['-','–','−']) {
    for (const n of ['$20','€20','4,200','5%','12 units']) {
      const head = 'The balance ' + verb
      check('verb',head + ' ' + n,head + sign + n)
      check('verb',head + ' ' + n,head + sign + ' ' + n)
    }
  }
  for (const label of labels) for (const n of ['5%','12 units','12 kg']) {
    check('compact',label + ' ' + n,label + '(' + n + ')')
  }
  for (const label of ['Balance','Net','Total']) {
    for (const separator of [': ',' ']) for (const n of ['$20','$20 per month','$4,200 per month','12 units per month']) {
      for (const predicate of [' is due.',' was paid.',' arrived.']) {
        const head = label + separator
        check('accountingPredicate',head + n + predicate,head + '(' + n + ')' + predicate)
      }
    }
    for (const n of ['$20','$4,200','USD 4200','12 units'])
      check('mathematicalMinus',label + ' ' + n,label + ' − ' + n)
  }
  for (const head of ['The balance is ','Fee: ','The fee ']) {
    for (const n of ['$20','$4,200','$20 per month'])
      check('ambiguousPredicate',head + n + ' arrived.',head + '(' + n + ') arrived.')
  }
  for (const head of ['', 'Balance: ']) for (const n of ['$20 per month','12 units']) {
    for (const sign of ['-','–','−']) for (const suffix of ['.','/month'])
      check('minusBeforePunctuation',head + n + suffix,head + n + sign + suffix)
  }
  for (const head of ['', 'Balance: ', 'The balance is ', 'The pay-monthly plan is ']) {
    for (const n of amounts) for (const sign of ['-','–','−']) {
      for (const term of ['monthly','at least','per month']) {
        check('detached',head + term + ' ' + n,head + sign + ' ' + term + ' ' + n)
        check('detached',head + n + ' ' + term,head + n + ' ' + sign + ' ' + term)
      }
      check('trailing',head + n,head + n + ' ' + sign)
      check('trailing',head + n,head + n + sign)
    }
  }
  for (const word of compounds) for (const n of amounts) {
    const a = 'The ' + word + ' plan is '
    check('compound',a + n,a.replace('-',' ') + '-' + n)
    check('compound',a + '-' + n,a.replace('-',' ') + n)
  }
  for (const n of amounts) {
    for (const label of ['Balance: ', 'Total: ', 'The balance is ']) {
      for (const sign of ['-','–','−']) {
        check('repeated',label + n + ' and balance: ' + sign + ' ' + n,
          label + sign + ' ' + n + ' and balance: ' + n)
      }
    }
  }
  for (const rate of ['per month','monthly','each week','annually','bi-weekly']) {
    for (const n of ['5','12']) for (const verb of ['added','sold','shipped','that were delivered']) {
      const price = 'The price is $20 ', seats = 'for ' + n + ' seats'
      const direct = price + rate + ' ' + seats
      for (const phrase of [[seats,verb,rate],[rate,verb,seats],[verb,seats,rate],[verb,rate,seats],
        [seats,rate,verb],[rate,seats,verb]]) check('seats',direct,price + phrase.join(' '))
    }
  }
  for (const time of ['9 am','09:00','noon','12 pm','3:30 PM']) {
    for (const zone of [' ET',' KST',' UTC']) for (const other of [' PT',' JST','']) {
      check('clock',time + zone + ' and ' + time + other,time + other + ' and ' + time + zone)
    }
  }
  for (const day of ['January 15','15 Jan','March 19','January']) for (const year of ['2027','2028']) {
    for (const other of ['', ' 2029']) {
      check('date',day + ' ' + year + ' and ' + day + other,day + other + ' and ' + day + ' ' + year)
    }
  }
}

// Whitelist pairs by construction, never by a substring in the claim.
function controls(check: (a: string, b: string) => void) {
  check('Deposit - $200','Deposit $200')
  check('Monthly - $20','Monthly $20')
  check('Pay-$20','Pay $20')
  check('Pay $20-monthly','Pay $20 monthly')
  for (const word of ['pay-monthly','pay-weekly','pay-quarterly','paid-monthly']) {
    for (const n of ['$20','-$20','$-20']) {
      const line = 'The ' + word + ' plan is ' + n
      check(line,line.replace('-',' '))
    }
  }
}

test('L0 v1.9 | no ordinary approval of a v1.6 protected pair in either direction', async t => {
  // A standalone Amplify source export has no parent repository. It must still
  // reject EVERY risky pair. The explicit diff command always requires Git.
  const live = process.env.npm_lifecycle_event === 'test:diff' || existsSync(new URL('../../../.git',import.meta.url))
  const baseline = live ? await loadBaseline() : undefined
  if (live) assert.equal(typeof baseline,'function')
  const seen = new Set<string>()
  const groups: Record<string,number> = {}
  let blocked = 0, reasons = 0, regressions = 0, unsafe = 0, intentional = 0
  const examples = new Map<string,string>()
  matrix((group,a,b) => {
    assert.notEqual(a,b)
    for (const [text,note] of [[a,b],[b,a]] as const) {
      const key = JSON.stringify([text,note])
      assert.ok(!seen.has(key),key)
      seen.add(key)
      groups[group] = (groups[group] ?? 0) + 1
      const old = baseline?.(text,note)
      if (old?.problem) blocked++
      else if (old?.needsReason) reasons++
      if (guarded(compareValues(text,note))) continue
      if (old && guarded(old)) regressions++
      unsafe++
      if (!examples.has(group)) examples.set(group,key)
    }
  })
  controls((a,b) => {
    for (const [text,note] of [[a,b],[b,a]] as const) {
      const key = JSON.stringify([text,note])
      assert.ok(!seen.has(key),key)
      seen.add(key)
      groups.controls = (groups.controls ?? 0) + 1
      if (baseline && guarded(baseline(text,note))) intentional++
      assert.deepEqual(compareValues(text,note),{},key)
    }
  })
  t.diagnostic(JSON.stringify({baseline:live ? revision : 'standalone',pairs:seen.size,groups,
    blocked,reasons,intentional,regressions,unsafe,examples:Object.fromEntries(examples)}))
  assert.ok(seen.size >= 132754)
  assert.equal(groups.accountingPredicate,144)
  assert.equal(groups.ambiguousPredicate,18)
  assert.equal(groups.mathematicalMinus,24)
  assert.equal(groups.minusBeforePunctuation,48)
  if (live) assert.ok(blocked > 0 && reasons > 0)
  assert.equal(regressions,0,'v1.6 protected pairs now allowing ordinary approval')
  assert.equal(unsafe,0,'sign, seat, clock or date changes allowing ordinary approval')
})
