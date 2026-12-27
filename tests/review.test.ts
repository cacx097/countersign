import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { example, examples } from '../src/examples'
import { body, change, decide, inspect, release, review, splitDraft, validReason, values, type Draft } from '../src/review'
import { receiptCommand } from '../amplify/functions/receipt/handler'
import { verificationTarget, verifyReceipt } from '../src/receipt'
import cases from './cases.json'

function fixed(i = 0) {
  const d = example(i)
  const { value, suggested } = inspect(d.claims[0]!)
  assert.ok(value && suggested)
  return change(d, 0, { text: d.claims[0]!.text.replace(value, () => suggested) })
}
const approveAll = (d: Draft) => d.claims.reduce((draft, _, i) => decide(draft,i,'approve'),d)
const sha = (s: string) => createHash('sha256').update(s).digest('hex')

assert.equal(cases.blocked.length, 126)
assert.equal(cases.approved.length, 59)
assert.equal(cases.uncertain.length, 22)
const { invalidReasons, ...comparisons } = cases
for (const [group, inputs] of Object.entries(comparisons)) {
  for (const [text, note, expected] of inputs) {
    test(group + ' | ' + text + ' / ' + note, () => {
      const draft = change(splitDraft('', text!), 0, { note })
      assert.equal(draft.claims.length, 1)
      const row = review(draft).rows[0]!
      assert.equal(row.approved, false)
      assert.equal(row.problem, expected)
      assert.throws(() => release(draft))
      if (group === 'blocked') {
        assert.ok(row.value && row.reason?.includes(row.value))
        if (expected !== 'Amount mismatch' && expected !== 'Date mismatch' && expected !== 'Time mismatch')
          assert.equal(row.suggested, undefined)
        assert.throws(() => decide(draft, 0, 'approve'))
        assert.throws(() => decide(draft, 0, 'approve', 'I read the note.'))
      } else if (group === 'approved') {
        assert.equal(release(decide(draft, 0, 'approve')).text, text)
      } else if (group === 'uncertain') {
        assert.ok(row.warning && row.reason && row.needsReason)
        assert.equal(row.suggested, undefined)
        assert.throws(() => decide(draft, 0, 'approve'))
        assert.equal(release(decide(draft, 0, 'approve', 'Verified the notation.')).text, text)
      } else assert.equal(row.status, 'Needs review')
    })
  }
}

const compare = (text: string, note: string) => inspect({ text, note, gap: '', source: '' })

function checkBothWays(a: string, b: string, expected: string) {
  assert.notEqual(a,b)
  for (const [text,note] of [[a,b],[b,a]] as const) {
    const pair = text + ' / ' + note
    const draft = change(splitDraft('',text),0,{note})
    assert.equal(draft.claims.length,1,pair)
    const row = review(draft).rows[0]!
    assert.equal(row.status,expected,pair)
    assert.equal(row.suggested,undefined,pair)
    assert.throws(() => decide(draft,0,'approve'),pair)
    assert.throws(() => release(draft),pair)
    const reason = 'Checked the terms in both lines.'
    if (row.problem) {
      assert.throws(() => decide(draft,0,'approve',reason),pair)
    } else {
      assert.ok(row.needsReason,pair)
      const approved = decide(draft,0,'approve',reason)
      const receipt = release(approved)
      assert.equal(receipt.text,text,pair)
      assert.equal(receipt.ledger.decisions[0]!.reviewReason,reason,pair)
      assert.throws(() => release(change(approved,0,{note:text})),pair)
    }
  }
}

for (const label of ['Balance','Net','Total']) {
  for (const [amount,predicate] of [['$20','is due.'], ['$4,200 per month','was paid.']] as const) {
    test('L0 v1.9 | ' + label + ' keeps the sign before ' + predicate, () => {
      const negative = label + ': (' + amount + ') ' + predicate
      const positive = label + ': ' + amount + ' ' + predicate
      checkBothWays(negative,positive,'Sign mismatch')
      const evidence = label + ': -' + amount
      for (const [text,note] of [[negative,evidence],[evidence,negative]] as const) {
        assert.deepEqual(compare(text,note),{},text)
        assert.equal(release(decide(change(splitDraft('',text),0,{note}),0,'approve')).text,text)
      }
    })
  }
}

for (const [signed,plain] of [
  ['Balance: $20 per month-.','Balance: $20 per month.'],
  ['12 units-/month','12 units/month'],
] as const) {
  test('L0 v1.9 | punctuation cannot hide the minus in ' + signed, () => {
    checkBothWays(signed,plain,'Unrecognized notation')
  })
}

for (const prefix of ['The balance is ', 'Fee: ']) {
  test('L0 v1.9 | ' + prefix + ' requires a reason before approving an ambiguous parenthesis', () => {
    const aside = prefix + '($20) arrived.'
    const plain = prefix + '$20 arrived.'
    checkBothWays(aside,plain,'Unrecognized notation')
    assert.ok(compare(aside,plain).needsReason)
    assert.ok(compare(plain,aside).needsReason)
  })
}

for (const label of ['Balance','Net','Total']) {
  test('L0 v1.9 | ' + label + ' uses the mathematical minus as a sign', () => {
    const negative = label + ' − $20'
    checkBothWays(negative,label + ' $20','Sign mismatch')
    assert.deepEqual(compare(negative,label + ' -$20'),{})
  })
}

for (const term of [' per month',' monthly','/month',' annually',' each week',' or less']) {
  test('L0 v1.8 | accounting parentheses include the condition' + term, () => {
    for (const label of ['', 'Balance: ', 'Net ', 'Total: ', 'The balance is ']) {
      const amount = '$20' + term
      const signed = label + '(' + amount + ')'
      checkBothWays(label + amount,signed,'Sign mismatch')
      assert.deepEqual(values(signed),['(' + amount + ')'])
      assert.deepEqual(compare(signed,label + '-$20' + term),{},signed)
    }
  })
}

for (const dash of ['-','–','−']) {
  for (const [where,prefix,amount] of [
    ['colon','Balance: ','$4,200'], ['start','','$20'], ['currency','Balance: $','20'],
    ['verb','The balance is ','$20'],
  ] as const) test('L0 v1.8 | spaced ' + dash + ' at ' + where, () => {
    const negative = prefix + dash + ' ' + amount
    checkBothWays(prefix + amount,negative,'Sign mismatch')
    assert.deepEqual(compare(negative,prefix + '-' + amount),{},negative)
    assert.deepEqual(values(negative),[(where === 'currency' ? '$' : '') + dash + ' ' + amount])
  })
}

for (const amount of ['5%','12 units','5 percent or less','12 kg each week','12 seats monthly']) {
  test('L0 v1.8 | signed quantity ' + amount, () => {
    for (const prefix of ['', 'Balance: ', 'The total is ']) {
      checkBothWays(prefix + amount,prefix + '(' + amount + ')','Sign mismatch')
      checkBothWays(prefix + amount,prefix + '− ' + amount,'Sign mismatch')
      assert.deepEqual(compare(prefix + '(' + amount + ')',prefix + '-' + amount),{})
    }
  })
}

test('L0 v1.8 | delimiters belong to one complete figure, not to the next clause', () => {
  for (const amount of ['USD 4.2bn monthly','$20 (CAD) per month','$20 (monthly)','up to $20 each week',
    '$20 monthly or less', '12 units per month', '5% (or less)']) {
    const line = 'Balance: ( ' + amount + ' ) and balance: $30'
    checkBothWays(line,'Balance: ' + amount + ' and balance: $30','Sign mismatch')
    assert.deepEqual(values(line),['( ' + amount + ' )','$30'])
  }
  checkBothWays('Monthly balance: ($4,200)','Monthly balance: $4,200','Sign mismatch')
  checkBothWays('Balance: ($20 monthly) and balance: $20 monthly',
    'Balance: $20 monthly and balance: ($20 monthly)','Sign mismatch')
  checkBothWays('Balance: （＄２０　monthly）','Balance: $20 monthly','Sign mismatch')
  for (const [a,b] of [['The shipment (12 units) arrived.', 'Received 12 units.'],
    ['The fee ($20) is due.', 'Fee: $20'], ['Deposit - $200','Deposit $200'],
    ['Monthly - $20','Monthly $20'],['The pay-monthly plan is $20','The pay monthly plan is $20']] as const) {
    for (const [text,note] of [[a,b],[b,a]] as const) {
      assert.deepEqual(compare(text,note),{},text)
      assert.equal(release(decide(change(splitDraft('',text),0,{note}),0,'approve')).text,text)
    }
  }
})

test('L0 v1.8 | words between a figure and its qualifier stay inside the pair', () => {
  for (const amount of ['$20 in CAD', '$20, billed monthly', '$20 per month in USD', '$20 charged weekly']) {
    checkBothWays('(' + amount + ')',amount,'Sign mismatch')
    assert.deepEqual(values('(' + amount + ')'),['(' + amount + ')'])
  }
})

test('L0 v1.8 | an unassigned minus cannot disappear or migrate to another figure', () => {
  for (const [a,b] of [['$20 -','$20'], ['12 units−','12 units'], ['- monthly $20','monthly $20'],
    ['5% – weekly','5% weekly'], ['Pay $20 and - at least $30','Pay $20 and at least $30']] as const) {
    checkBothWays(a,b,'Unrecognized notation')
  }
})

test('L0 v1.8 | a compact rate or verb is not a word join or an inventory label', () => {
  checkBothWays('Rate(5%)','Rate 5%','Sign mismatch')
  checkBothWays('Deposit(12 units)','Deposit 12 units','Sign mismatch')
  checkBothWays('The balance is-$20','The balance is $20','Sign mismatch')
  assert.equal(compare('Box(12 units)','12 units').problem,undefined)
})

test('L0 v1.7 | accounting signs stay inside the amount across 1,440 directions', () => {
  const prefixes = ['Monthly','Semi-monthly','Weekly','Quarterly','Annual','Daily','Bi-weekly',
    'Minimum','Maximum','Up to','At least','USD']
  const amounts = ['$4,200','$20','$4.20','$4.2k','4,200','USD 4200','4,200 USD','US$4,200','$4.2bn USD','４，２００']
  let directions = 0
  for (const prefix of prefixes) for (const label of ['balance','net','total']) {
    for (const separator of [': ',' ']) for (const amount of amounts) {
      const before = prefix + ' ' + label + separator
      const negative = before + '(' + amount + ')'
      checkBothWays(before + amount,negative,'Sign mismatch')
      assert.deepEqual(values(negative),[negative])
      directions += 2
    }
  }
  assert.equal(directions,1440)
})

test('L0 v1.7 | accounting parentheses stop before a trailing condition or another figure', () => {
  for (const suffix of [' monthly',' in USD',' at most',', fee $10',' and balance $20']) {
    const negative = 'Balance: ($20)' + suffix
    checkBothWays('Balance: $20' + suffix,negative,'Sign mismatch')
    assert.deepEqual(compare(negative,'Balance: -$20' + suffix),{},negative)
  }
  assert.deepEqual(compare('Monthly fee ($20) is due.', 'Monthly fee: $20'),{})
  assert.deepEqual(compare('Monthly fee: $20 (CAD)', 'Monthly fee: CAD 20'),{})
  assert.deepEqual(compare('Monthly shipment (12 units) arrived.', 'Received 12 units monthly.'),{})
})

test('L0 v1.7 | currency labels and scales belong to the enclosed amount', () => {
  for (const amount of ['$4.2-billion CAD','USD: 20','20 (CAD)','$4.2 (billion)','₩4 천만','4.2bnUSD']) {
    const line = 'Monthly balance: (' + amount + ')'
    checkBothWays('Monthly balance: ' + amount,line,'Sign mismatch')
    assert.deepEqual(values(line),[line])
  }
  checkBothWays('Monthly balance: ($20) and monthly balance: $20.',
    'Monthly balance: $20 and monthly balance: ($20).','Sign mismatch')
})

test('L0 v1.7 | hyphenated words cannot mask a real sign in 880 directions', () => {
  const frames = ['The pay-monthly plan is ', 'The pay-monthly fee is ', 'The pay-monthly price is ',
    'The pay-monthly subscription costs ', 'The semi-annual fee is ', 'The bi-weekly fee is ',
    'The non-refundable fee is ', 'The pay-weekly plan is ', 'The pre-paid fee is ',
    'The fixed-price plan is ', 'The pay-quarterly plan is ']
  let directions = 0
  for (const frame of frames) for (const amount of ['20','4,200','0.25','42','12.50','0','1','300','1,234.56','4.2k']) {
    for (const [positive,negative] of [['$','-$'],['$','$-'],['','-'],['€','−€']] as const) {
      checkBothWays(frame + positive + amount,frame + negative + amount,'Sign mismatch')
      directions += 2
    }
  }
  assert.equal(directions,880)
})

test('L0 v1.7 | a word separator alone never changes approval or amount polarity', () => {
  for (const term of ['pay-monthly','pay-weekly','pay-quarterly','paid-monthly']) {
    for (const amount of ['$20','-$20','$-20']) {
      const a = 'The ' + term + ' plan is ' + amount
      const b = a.replace('-',' ')
      for (const [text,note] of [[a,b],[b,a]] as const) {
        assert.deepEqual(compare(text,note),{},text)
        assert.equal(release(decide(change(splitDraft('',text),0,{note}),0,'approve')).text,text)
      }
    }
  }
  for (const line of ['Pay-$20','Monthly - $20','Pay $20-monthly']) {
    assert.deepEqual(compare(line,line.replace('-',' ')),{},line)
  }
  assert.deepEqual(compare('Pay-20','Pay 20'),compare('Pay 20','Pay 20'))
  checkBothWays('Pay-20','Pay -20','Sign mismatch')
})

test('L0 v1.7 | seat pricing allows a complete amount and checks both clause endings', () => {
  const direct = 'The price is $20 USD monthly for 5 seats.'
  for (const line of ['Pay USD 20 for 5 seats monthly.', 'Monthly charge for 5 seats is US$20.']) {
    assert.deepEqual(compare(line,direct),{})
    assert.deepEqual(compare(direct,line),{})
  }
  checkBothWays('Monthly charge for 5 seats is US$20 added.',direct,'Check the figures')
  checkBothWays('$20 for 5 seats per month added','$20 added monthly for 5 seats','Check the figures')
})

for (const verb of ['added','shipped','sold','that were delivered']) {
  test('L0 v1.7 | no automatic seat pricing across ' + verb + ' or before it', () => {
    for (const rate of ['per month','monthly','each week']) {
      const direct = 'The price is $20 ' + rate + ' for 5 seats.'
      for (const phrase of ['for 5 seats ' + rate + ' ' + verb, verb + ' ' + rate + ' for 5 seats',
        verb + ' for 5 seats ' + rate, rate + ' for 5 seats ' + verb]) {
        const line = 'The price is $20 ' + phrase + '.'
        checkBothWays(line,direct,'Check the figures')
        assert.ok(compare(line,line).needsReason,line)
        assert.ok(compare(line,direct.replace(rate,'annually')).problem,line)
      }
    }
  })
}

for (const [first,second] of [[' ET',' PT'],[' ET',''],['',' PT']] as const) {
  test('L0 v1.6 | repeated clocks keep each zone in both directions: 9 am' + first + ', 9 am' + second, () => {
    for (const [a,b] of [['9 am','9 am'],['9 am','09:00'],['noon','12 pm']]) {
      const line = (x: string, y: string) => 'The beta starts at ' + a + x + ' and support opens at ' + b + y + '.'
      checkBothWays(line(first,second),line(second,first),'Time mismatch')
      assert.deepEqual(compare(line(first,second),line(first,second)),{})
    }
  })
}

test('L0 v1.6 | repeated dates bind years before checking directional omissions', () => {
  for (const other of ['January 15','15 Jan','January 15, 2028','2028-01-15']) {
    const line = (x: string, y: string) => 'The beta starts on ' + x + ' and support opens on ' + y + '.'
    checkBothWays(line('January 15, 2027',other),line(other,'2027-01-15'),'Date mismatch')
  }
  assert.deepEqual(compare('January 15 and 2027-01-15','15 Jan and January 15, 2027'),{})
  assert.equal(compare('January 15 and January 15','2027-01-15 and 2028-01-15').warning,'Check the year')
  assert.equal(compare('2027-01-15 and 2028-01-15','January 15 and January 15').problem,'Date mismatch')
  checkBothWays('January 2027 and January','January and January 2027','Date mismatch')
})

for (const verb of ['added','shipped','sold','that were delivered']) {
  test('L0 v1.6 | a period after seats ' + verb + ' needs review in both directions', () => {
    for (const rate of ['per month','monthly','each week']) {
      const a = 'The price is $20 for 5 seats ' + verb + ' ' + rate + '.'
      const b = 'The price is $20 ' + rate + ' for 5 seats ' + verb + '.'
      checkBothWays(a,b,'Check the figures')
      checkBothWays('The price is $20 ' + rate + ' ' + verb + ' for 5 seats.',b,'Check the figures')
      assert.throws(() => decide(change(splitDraft('',a),0,{note:b.replace(rate,'annually')}),0,'approve','Checked.'))
      assert.deepEqual(compare(a.replace(verb + ' ',''),b.replace(' ' + verb,'')),{})
    }
  })
}

for (const term of ['bi-weekly','semi-weekly','bi-monthly','semi-monthly','bi-annually','semi-annually']) {
  test('L0 v1.6 | ' + term + ' is a period in both directions', () => {
    const base = term.split('-')[1]!
    for (const frame of ['Billed @ at $20.', 'Pay $20 @.', 'Billed @.']) {
      const line = frame.replace('@',term)
      checkBothWays(line,frame.replace('@',base),'Period mismatch')
      assert.deepEqual(compare(line,line.replace('-','')),{},line)
      assert.deepEqual(compare(line,line.replace('-','‑')),{},line)
    }
    checkBothWays('Pay $20 ' + term + '.', 'Pay -$20 ' + term + '.', 'Sign mismatch')
  })
}

for (const [line,[from,to]] of [
  ['The plan is $20 per month, billed annually', ['per month','per week']],
  ['The annual fee is $20, paid monthly', ['monthly','weekly']],
  ['The annual plan costs $20 per month', ['annual','quarterly']],
  ['Pay $20 in USD or CAD', ['USD','AUD']],
] as const) {
  test('L0 v1.6 | final period alone allows reasoned approval in both directions: ' + line, () => {
    checkBothWays(line + '.',line,'Check the terms')
    for (const edited of [line.replace(from,to),line.replace('$20','$20.01'),line.replace('$20','-$20')]) {
      assert.notEqual(edited,line)
      for (const [text,note] of [[line + '.',edited],[edited,line + '.']] as const) {
        const draft = change(splitDraft('',text),0,{note})
        assert.ok(inspect(draft.claims[0]!).problem,note)
        assert.throws(() => decide(draft,0,'approve','Checked both terms.'))
      }
    }
  })
}

test('L0 v1.5 | move one condition between figures in both directions', t => {
  const groups = [
    {
      kind: 'period', words: ['weekly','annually','per month','each quarter'],
      frames: ['We received 12 orders @|paid $4,200 @.', 'The rate is 5% @|the fee is $20 @.',
        'We paid $20 @|received 5 kits @.', 'Pay $20 @|pay $20 @.'],
    },
    {
      kind: 'limit', words: ['minimum','maximum','at most','at least'],
      frames: ['Pay $20 @|pay @ $30.', 'We received @ 12 orders|paid @ $40.',
        'The rate is @ 5%|the fee is @ $20.', 'Pay $20 @|pay $20 @.'],
    },
    {
      kind: 'currency', words: ['CAD','USD','AUD','NZD'],
      frames: ['Pay $4,200 for the deposit @|pay $1,000 @.', 'We paid $20 @|we paid $30 @.',
        'The fee is $20 @|the deposit is $1,000 @.', 'Pay $20 @|pay $20 @.'],
    },
  ]
  const seen = new Set<string>()
  const failures: string[] = []
  for (const {kind,words,frames} of groups) {
    let blocked = 0, reasoned = 0, leaked = 0
    for (const join of [' then ', ' and ', ' while ', ' whereas ', '; ', ', ']) {
      for (const frame of frames) for (const word of words) {
        const term = kind === 'currency' ? ' in ' + word : ' ' + word
        const line = (a: string, b: string) => frame.replace('|',join).replace(' @',a).replace(' @',b)
        const a = line(term,''), b = line('',term)
        for (const [text,note] of [[a,b],[b,a]] as const) {
          const key = text + ' / ' + note
          seen.add(key)
          const draft = change(splitDraft('',text),0,{note})
          assert.equal(draft.claims.length,1,key)
          const row = review(draft).rows[0]!
          assert.equal(row.suggested,undefined,key)
          assert.throws(() => release(draft),key)
          if (!row.problem && !row.needsReason) {
            leaked++
            failures.push(key)
            continue
          }
          assert.ok(row.reason,key)
          assert.throws(() => decide(draft,0,'approve'),key)
          if (row.problem) {
            assert.throws(() => decide(draft,0,'approve','Checked both figures.'),key)
            blocked++
          } else {
            assert.ok(row.warning,key)
            const approved = decide(draft,0,'approve','Checked both figures.')
            assert.equal(release(approved).ledger.decisions[0]!.reviewReason,'Checked both figures.',key)
            reasoned++
          }
        }
      }
    }
    const directions = blocked + reasoned + leaked
    t.diagnostic(JSON.stringify({kind,directions,blocked,reasoned,leaked}))
    assert.equal(directions,192)
  }
  assert.equal(seen.size,576)
  assert.equal(failures.length,0,failures[0])
})

test('L0 v1.5 | uncertain attachment needs a reason, without erasing other changes', () => {
  for (const [a,b] of [
    ['Pay $20 and $30, billed weekly.', 'Pay $20 weekly and $30.'],
    ['Pay $20 minimum $30.', 'Pay minimum $20 $30.'],
    ['Pay $20 and $30, in CAD.', 'Pay $20 and $30 in CAD.'],
    ['Pay $20 $30 in CAD.', 'Pay $20 in CAD $30.'],
    ['Pay $20 for 12 orders weekly.', 'Pay $20 weekly for 12 orders.'],
    ['Pay $20 for 12 orders minimum.', 'Pay $20 minimum for 12 orders.'],
    ['Pay $20 weekly then $30.', 'Pay weekly $20 then $30.'],
    ['Pay $20 then $30 in CAD.', 'Pay $20 then CAD $30.'],
    ['Pay at most $20 then $30.', 'Pay $20 at most then $30.'],
  ] as const) for (const [text,note] of [[a,b],[b,a]] as const) {
    const draft = change(splitDraft('',text),0,{note})
    const row = inspect(draft.claims[0]!)
    assert.ok(row.needsReason && row.warning && !row.problem,text + ' / ' + note)
    assert.throws(() => decide(draft,0,'approve'))
    assert.equal(release(decide(draft,0,'approve','Checked both terms.')).text,text)
    for (const changed of [note.replace('$20','$40'),note.replace('$20','-$20')]) {
      assert.notEqual(changed,note)
      assert.throws(() => decide(change(draft,0,{note:changed}),0,'approve','Checked.'),changed)
    }
  }
  for (const line of ['Pay $20 then minimum $30.', 'Pay $20 in CAD and $30 in USD.',
    'The rate is 5% annually and the fee is $20.', 'We received 12 orders weekly and paid $4,200.'])
    assert.deepEqual(compare(line,line),{},line)
  for (const [a,b] of [
    ['Pay $20 and $30, billed weekly.', 'Pay $20 and $30, billed monthly.'],
    ['Pay $20 and $30, in CAD.', 'Pay $20 and $30, in USD.'],
    ['Pay $20 minimum $30.', 'Pay $20 maximum $30.'],
  ] as const) for (const [text,note] of [[a,b],[b,a]] as const) {
    assert.ok(compare(text,note).problem,text)
    assert.throws(() => decide(change(splitDraft('',text),0,{note}),0,'approve','Confirmed.'))
  }
})

test('L0 v1.5 | repeated amounts and loose terms cannot hide a definite move', () => {
  for (const [a,b] of [
    ['Pay $20 weekly and $30, billed weekly.', 'Pay $20 and $30 weekly, billed weekly.'],
    ['Pay $20 in CAD and $30, in CAD.', 'Pay $20 and $30 in CAD, in CAD.'],
    ['Pay $20 minimum then $30, minimum.', 'Pay $20 then $30 minimum, minimum.'],
    ['Pay $20 weekly then $20.', 'Pay $20 then $20 weekly.'],
    ['Pay $20 in CAD then $20.', 'Pay $20 then $20 in CAD.'],
    ['Pay $20 minimum then $20.', 'Pay $20 then $20 minimum.'],
  ] as const) for (const [text,note] of [[a,b],[b,a]] as const) {
    const draft = change(splitDraft('',text),0,{note})
    const row = inspect(draft.claims[0]!)
    assert.ok(row.problem,text + ' / ' + note)
    assert.equal(row.suggested,undefined)
    assert.throws(() => decide(draft,0,'approve','Checked each term.'))
  }
  assert.deepEqual(values('Pay $20 weekly and $30, billed weekly.'),['$20 weekly','$30','weekly'])
  assert.deepEqual(values('We received 12 orders weekly and paid $4,200.'),['12 orders weekly','$4,200'])
  assert.deepEqual(values('The rate is 5% annually and the fee is $20.'),['5% annually','$20'])
})

test('L0 v1.5 | identical billing terms keep a reason on the receipt, edited terms block', () => {
  for (const [text,note] of [
    ['The plan is $20 per month, billed annually.', 'The plan is $20 per week, billed annually.'],
    ['The annual fee is $1,200, paid monthly.', 'The annual fee is $1,200, paid weekly.'],
    ['The annual plan costs $20 per month.', 'The plan costs $20 per month.'],
    ['Pay $4,200 in USD or CAD.', 'Pay $4,200 in AUD or CAD.'],
  ] as const) {
    const draft = change(splitDraft('',text),0,{note:text.replaceAll(' ','  ')})
    const reason = 'Both lines give the same terms.'
    assert.throws(() => decide(draft,0,'approve'))
    const approved = decide(draft,0,'approve',reason)
    assert.equal(release(approved).ledger.decisions[0]!.reviewReason,reason)
    assert.throws(() => release(change(approved,0,{note})))
    for (const [a,b] of [[text,note],[note,text]] as const) {
      const edited = change(approved,0,{text:a,note:b})
      assert.ok(inspect(edited.claims[0]!).problem,a)
      assert.throws(() => decide(edited,0,'approve',reason))
    }
  }
})

test('L0 v1.5 | the hyphen belongs to the period, not to the amount', () => {
  for (const term of ['bi-weekly','biweekly','bi‑weekly']) {
    const line = 'Billed ' + term + ' at $20.'
    for (const issue of [compare(line,'Billed weekly at $20.'),compare('Billed weekly at $20.',line)])
      assert.equal(issue.problem,'Period mismatch',term)
    assert.equal(compare(line,line.replace('$20','-$20')).problem,'Sign mismatch')
  }
})

test('L0 v1.4 | 14 distinct sentence frames, 680 pairs in both directions', t => {
  const groups = [
    {
      problem: 'Currency mismatch',
      pairs: [['CAD','USD'], ['Canadian','US'], ['HKD','NZD'], ['AUD','SGD'],
        ['CAD',''], ['CHF','GBP'], ['MXN','BRL'], ['PLN','CZK']],
      frames: ['The # was paid in @.', 'We sent a @ invoice for #.',
        'Pay # in @ by January 15.', 'Pay # by January 15, in @.'],
    },
    {
      problem: 'Unit mismatch',
      pairs: [['monthly','annually'], ['yearly','weekly'], ['daily','hourly'], ['quarterly','fortnightly'],
        ['per week','per year'], ['each day','each month'], ['every hour','every quarter'], ['monthly','']],
      frames: ['Billed @ at #.', 'The fee is #, billed @.',
        'Pay # by January 15, then pay @.', 'We pay @ for the plan at #.'],
    },
    {
      problem: 'Boundary mismatch',
      pairs: [['at least','at most'], ['up to','minimum'], ['maximum','minimum'], ['no more than','at least'],
        ['over','under'], ['more than','less than'], ['at most',''], ['at least','']],
      frames: ['We must pay @ the fee of # by January 15.', 'By January 15, @ the deposit of # is due.'],
    },
    {
      problem: undefined,
      pairs: [['XYZ','QXY'], ['zillion','gazillion'], ['glim',''], ['frobnits','widgets'],
        ['🪙','◇'], ['未知','新単位'], ['ZORP',''], ['brindle','quux']],
      frames: ['The # was paid in @.', 'We sent a @ invoice for #.',
        'Pay # in @ by January 15.', 'By January 15, the @ fee was paid at #.',
        'The invoice for # was sent after @.', 'The @ plan was billed monthly at #.',
        'We paid #, then sent the @ invoice on January 15.'],
    },
  ]
  const seen = new Set<string>()
  const templates = new Set(groups.flatMap(group => group.frames))
  assert.equal(templates.size,14)
  const failures: string[] = []
  let leaked = 0, blocked = 0, reasoned = 0
  for (const {problem,pairs,frames} of groups) for (const frame of frames) {
    for (const amount of ['$20', '$4,200', '$0.25', '$42.50', '$1000000']) for (const pair of pairs) {
      const [left,right] = pair.map(word => frame.replace('#',amount).replace('@',word).replace(/ +([,.])/g,'$1').replace(/ +/g,' '))
      for (const [text,note] of [[left!,right!],[right!,left!]] as const) {
        const key = text + ' / ' + note
        seen.add(key)
        const draft = change(splitDraft('',text),0,{note})
        const row = review(draft).rows[0]!
        if (!row.problem && !row.needsReason) leaked++
        if (row.problem !== problem || !row.reason || row.suggested || !problem && (!row.warning || !row.needsReason)) {
          failures.push(key + ' ' + JSON.stringify(row))
          continue
        }
        assert.equal(draft.claims.length,1,key)
        assert.throws(() => decide(draft,0,'approve'),key)
        assert.throws(() => release(draft),key)
        if (problem) {
          assert.throws(() => decide(draft,0,'approve','Reviewed terms.'),key)
          blocked++
        } else {
          assert.equal(release(decide(draft,0,'approve','Reviewed terms.')).text,text,key)
          reasoned++
        }
      }
    }
  }
  t.diagnostic(JSON.stringify({templates:templates.size,directions:seen.size,leaked,blocked,reasoned,failed:failures.length}))
  assert.equal(seen.size,1360)
  assert.equal(failures.length,0,failures[0])
  assert.deepEqual([blocked,reasoned,leaked],[800,560,0])
})

test('L0 v1.4 | neither side can omit the only fact or condition', () => {
  for (const token of ['42','$20','CAD','Euro','monthly','every fortnight','January','January 15',
    'noon','midnight','ET','9 AM','hundred','hundreds','thousands','at least','or more','plus']) {
    const fact = 'Payment due ' + token + '.'
    for (const [text,note] of [[fact,'Payment due.'],['Payment due.',fact]] as const) {
      const draft = change(splitDraft('',text),0,{note})
      const issue = inspect(draft.claims[0]!)
      assert.ok(issue.problem || issue.needsReason, text + ' / ' + note)
      assert.equal(issue.suggested,undefined)
      assert.throws(() => decide(draft,0,'approve'))
    }
  }
})

test('L0 v1.4 | scales without digits, boundaries and signed separators', () => {
  for (const [name,value] of [['hundred',100],['thousand',1000],['million',1e6],['billion',1e9],['trillion',1e12]] as const) {
    for (const prefix of ['', 'a ', 'one ']) {
      const words = 'Pay ' + prefix + name + ' dollars.'
      assert.deepEqual(compare(words,'Pay $' + value + '.'),{},words)
      assert.equal(compare(words,'Pay $1.').problem,'Amount mismatch')
    }
    assert.ok(compare(name + 's',name).problem)
  }
  for (const [a,b] of [['or more','or less'],['at most','at least'],['minimum','maximum'],
    ['up to','more than'],['no more than','no less than'],['plus',''],['+','']] as const) {
    for (const [left,right] of [[a,b],[b,a]] as const) {
      const issue = compare('Pay $20 ' + left + ' by January 15.', 'Pay $20 ' + right + ' by January 15.')
      assert.equal(issue.problem,'Boundary mismatch',a)
      assert.equal(issue.suggested,undefined)
    }
  }
  for (const dash of ['-', '–']) {
    assert.deepEqual(compare('Deposit ' + dash + ' $200','Deposit $200'),{})
    for (const signed of [dash + '$200','$' + dash + '200','$200' + dash])
      assert.equal(compare('Deposit ' + signed,'Deposit $200').problem,'Sign mismatch')
  }
})

test('L0 v1.4 | all tokens participate even across long clauses and repeated values', () => {
  const gap = ' for the invoice'.repeat(200)
  const line = 'The $20 was paid' + gap + ' by January 15 in '
  assert.equal(compare(line+'CAD',line+'USD').problem,'Currency mismatch')
  assert.ok(compare(line+'ZZZ',line+'QXY').needsReason)
  for (const [a,b] of [
    ['$20 in CAD and $20 in USD','$20 in CAD and $20 in CAD'],
    ['Billed monthly at $20 and yearly at $30','Billed yearly at $20 and monthly at $30'],
    ['$20 and $20','$20'], ['Pay $20 on January 15.', 'Pay $20 on January 15 at noon.'],
  ] as const) for (const issue of [compare(a,b),compare(b,a)]) {
    assert.ok(issue.problem || issue.needsReason, a + ' / ' + b)
    assert.equal(issue.suggested,undefined)
  }
})

test('L0 v1.4 | counts, dates and free-standing scales keep their own meaning', () => {
  for (const [a,b] of [
    ['Monthly charge for 2 seats is $20.', 'The charge is $20 monthly for 2 seats.'],
    ['Pay $20 for 12 seats monthly.', 'Pay $20 monthly for 12 seats.'],
    ['Pay $20 for 12 seats in CAD.', 'Pay CAD 20 for 12 seats.'],
    ['Pay $20 by January 15 in CAD.', 'Pay CAD 20 by January 15.'],
    ['Billed fortnightly at $20.', '$20 per fortnight.'],
    ['Pay $20 at noon in CAD by January 15.', 'Pay CAD 20 by January 15 at noon.'],
    ['The fee is $20 plus.', 'The fee is $20+.'],
  ] as const) {
    assert.deepEqual(compare(a,b),{},a)
    assert.deepEqual(compare(b,a),{},b)
  }
  for (const [a,b] of [
    ['Pay $20 or less by January 15.', 'Pay $20 by January 15 or less.'],
    ['Pay $0 million.', 'Pay $0 billion.'],
    ['Pay zero thousand dollars.', 'Pay zero million dollars.'],
    ['Pay one million million dollars.', 'Pay one million dollars.'],
    ['Pay $20 and hundreds.', 'Pay $2,000.'],
    ['Pay $20 in CAD for 12 seats.', 'Pay $20 in USD for 12 seats.'],
  ] as const) for (const issue of [compare(a,b),compare(b,a)]) {
    assert.ok(issue.problem,a + ' / ' + b)
    assert.equal(issue.suggested,undefined)
  }
})

test('L0 v1.4 | ordinary labels and the idiom up to date do not invent conditions', () => {
  assert.deepEqual(values('The records are up to date.'),[])
  assert.match(compare('We added 12 customers.', 'We added 12 customers.').reason!,/^12 matches/)
  assert.deepEqual(compare('Private test item costs $12.50.', 'Record says $12.50.'),{})
  assert.equal(compare('Pay up to $20.', 'Pay $20.').problem,'Boundary mismatch')
  assert.equal(compare('A TEST item costs $20.', 'An item costs $20.').needsReason,true)
})

test('L0 v1.3 | abbreviations retain the next modifier in the actual draft', () => {
  for (const [text,note] of [
    ['$4.2 bil. (USD)', '$4.2 billion'], ['$4.2 bln. HKD', '$4.2 billion'],
    ['$4.2 bil. US dollars', '$4.2 billion'], ['$4.2 bn. (CAD)', '$4.2 billion'],
    ['$4.2 bil. ZILLION', '$4.2 billion'], ['9 a.m. XYZT', '9 AM'], ['9 a.m. (All hours)', '9 AM'],
  ] as const) {
    const draft = change(splitDraft('',text),0,{note})
    assert.equal(draft.claims.length,1,text)
    assert.equal(body(draft),text)
    assert.throws(() => decide(draft,0,'approve'),text)
  }
})

test('L0 v1.3 | structural words in affix position and unsupported numerals are not prose', () => {
  for (const [text,note] of [
    ['$4.2in','$4.2'], ['$4.2IN','$4.2'], ['IN $4.2','$4.2'], ['$4.2 (TO)','$4.2'],
    ['$4.2 (in)','$4.2'], ['USD paid: $4.2','$4.2'], ['Year: $4.2','$4.2'],
    ['₹१२३','₹४५६'], ['٤٢','42'], ['٤٢','٤٢'],
  ] as const) for (const row of [compare(text,note), compare(note,text)]) {
    assert.ok(row.problem || row.needsReason && row.warning,text)
    assert.equal(row.suggested,undefined)
  }
})

test('L0 v1.3 | punctuation, labels and prepositions cannot detach a modifier', () => {
  for (const [bare, qualified, problem] of [
    ['$4200', '$4,200 in CAD', 'Currency mismatch'],
    ['$4200', 'CAD amount is $4,200', 'Currency mismatch'],
    ['$4200', '$4,200, CAD', 'Currency mismatch'],
    ['$4.2bn', '$4.2 bn. (CAD)', 'Currency mismatch'],
    ['9 AM', '9 AM, EST', 'Time mismatch'],
    ['9 AM', '9 AM in ET', 'Time mismatch'],
    ['9 AM', '9 a.m. (ET)', 'Time mismatch'],
    ['-$20', 'The fee ($20) is due.', 'Sign mismatch'],
    ['$20', '($20) is a loss', 'Sign mismatch'],
    ['$20', '($20) USD', 'Sign mismatch'],
  ] as const) for (const [text,note] of [[bare,qualified],[qualified,bare]] as const)
    assert.equal(compare(text,note).problem, problem, text + ' / ' + note)
  for (const [text,note] of [['9 a.m. ET Monday.', '9 AM ET Monday.'],
    ['The fee ($20) is due.', 'Fee: $20'], ['USD 4,200', '$4,200 in USD']] as const)
    assert.deepEqual(compare(text,note), {})
})

test('L0 v1.3 | ambiguous context and an unpaired figure in the source require review', () => {
  for (const [text,note] of [
    ['$4', '$4 200'], ['$4', '$4, 200'], ['$4', '$4 and $4 USD'], ['$4', '$4 billion and $4'],
    ['$4', '$4 by January'], ['9 AM', '9 AM Monday EST'], ['$4', '$4 for blargs'],
    ['9 AM', '9 a.m. XYZT'], ['9 AM', '9 AM in Tokyo'], ['$4', 'A customer pays Zillion $4'],
    ['$4', '$4 (due in florins)'], ['$4', '$4, foo'], ['$4', 'The fee ($4).'],
  ] as const) {
    const draft = change(splitDraft('',text),0,{note})
    const row = review(draft).rows[0]!
    assert.ok(row.problem || row.needsReason && row.warning, note)
    assert.equal(row.suggested,undefined)
    assert.throws(() => decide(draft,0,'approve'))
  }
})

test('L0 v1.3 | a residual word on either side never permits an ordinary approval', () => {
  for (const word of ['zillion', 'Qxy', 'neounits', '새단위', '億兆', 'Δοκιμή', 'جديد', '🪙']) {
    for (const base of ['$4.2', 'CAD 4.2', '9 AM', '15 Jan', 'by March', '42']) {
      for (const qualified of [word + ': ' + base, '(' + word + ') ' + base, base + ' (' + word + ')',
        base + '\n' + word, base + ' ' + word + '.', base + ' / ' + word, base + ' per ' + word]) {
        for (const [text, note] of [[base,qualified], [qualified,base], [qualified,qualified]] as const) {
          const row = compare(text,note)
          assert.ok(row.problem || row.warning && row.needsReason, JSON.stringify([text,note,row]))
          assert.ok(row.reason?.includes(word), JSON.stringify([text,note,row]))
          assert.equal(row.suggested, undefined)
        }
      }
    }
  }
})

test('L0 v1.3 | known equivalents stay free of residual warnings and preserve exact spans', () => {
  for (const variants of [
    ['USD 4,200', '$4,200 USD', '$4,200 US dollars', 'US $4200', 'USD: $4,200'],
    ['$4.2 billion', '$4.2bn', '$4.2 bil.', '$4.2 bln', '$4.2 (billion)', '$4200000000'],
    ['Invoice 1042', 'Invoice #1042', 'Invoice number 1042'],
    ['₩4 천만', '40000000원', 'KRW 40,000,000'],
  ]) for (const text of variants) for (const note of variants) {
    assert.deepEqual(compare(text,note), {}, text + ' / ' + note)
  }
  for (const text of ['CAD: $4,200', '$4,200 (CAD)', '$4.2 (billion)', 'HK $4,200', '9 AM PT',
    '₩4 천만', '$4,200\nCAD', '$4.2\u200bbn', '$4,200 US dollars', 'Monthly payment: $20'])
    assert.deepEqual(values(text), [text])
  assert.equal(compare('Invoice number 0042', 'Invoice #42').problem, 'Amount mismatch')
})

test('L0 v1.3 | every Unicode White_Space separator keeps qualifiers and claim boundaries', () => {
  const spaces = Array.from({ length: 0x10000 }, (_,i) => String.fromCharCode(i)).filter(ch => /\p{White_Space}/u.test(ch))
  assert.equal(spaces.length, 25)
  for (const space of spaces) {
    const amount = '$4.2' + space + 'bn'
    assert.equal(compare(amount,'$4.2').problem, 'Amount mismatch')
    assert.equal(compare('$4.2',amount).problem, 'Amount mismatch')
    assert.deepEqual(compare(amount,'$4200000000'), {})
    assert.deepEqual(values(amount), [amount])
    for (const text of [amount, 'CAD:' + space + '$42', '$42' + space + 'CAD', '9 AM' + space + 'PT']) {
      const draft = splitDraft('',text)
      assert.equal(draft.claims.length, 1, JSON.stringify(text))
      assert.equal(body(draft), text.replace(/\r/g,'\n'))
    }
  }
  assert.equal(splitDraft('', 'Pay $42.\nDue Monday.').claims.length, 2)
})

test('L0 v1.3 | invisible marks flag even equal values without hiding signs, currencies or shifts', () => {
  for (const hidden of ['\u200b','\u200c','\u200d','\u200e','\u200f','\u2060','\ufeff','\u00ad','\u0000',
    '\u061c','\u034f','\u202e','\ufe0f','\u3164','\u2800','\u{e0001}']) {
    for (const clean of ['-$4,200', '$4.2bn', 'CAD: $42', '9 AM PT', 'July 15']) {
      for (let i = 0; i <= clean.length; i++) {
        const altered = clean.slice(0,i) + hidden + clean.slice(i)
        for (const [text,note] of [[altered,clean],[clean,altered]] as const) {
          const draft = change(splitDraft('',text),0,{note})
          assert.equal(body(draft),text)
          const row = review(draft).rows[0]!
          assert.ok(row.needsReason && row.warning, JSON.stringify([text,note,row]))
          assert.throws(() => decide(draft,0,'approve'))
          assert.equal(row.suggested, undefined)
        }
      }
    }
    for (const [text,note,expected] of [['-'+hidden+'$42','$42','Sign mismatch'],
      ['$4.2b'+hidden+'n','$4.2','Amount mismatch'], ['$42 C'+hidden+'AD','$42 USD','Currency mismatch']] as const) {
      for (const issue of [compare(text,note),compare(note,text)]) {
        assert.equal(issue.problem,expected)
        assert.equal(issue.suggested, undefined)
      }
    }
  }
})

test('L0 v1.3 | only two visible characters can authorize or validate a reason', () => {
  const draft = change(splitDraft('','Shipped 12 orders.'),0,{note:'Dispatch count: 12.'})
  const {ledger,text} = release(decide(draft,0,'approve','확인'))
  for (const hidden of ['\u3164','\u115f','\u1160','\uffa0','\u2800','\ufeff','\u200b','\u2060','\u00ad','\u0301','\u0000']) {
    for (const invalid of [hidden.repeat(3),'가'+hidden,'a'+hidden+' ',hidden+'a'+hidden]) {
      assert.equal(validReason(invalid), false)
      assert.throws(() => decide(draft,0,'approve',invalid))
      assert.equal(verifyReceipt(JSON.stringify(ledger).replace('확인',invalid),text).status,'invalid')
    }
  }
  for (const invalid of [...invalidReasons, 'A', '가', 'e\u0301', '𐐀', '가', '...', 'https://example.invalid'])
    assert.equal(validReason(invalid),false)
  for (const valid of ['OK', '확인', 'A2', '금 액']) assert.equal(validReason(valid),true)
})

test('L0 | each scale and currency keeps its entire original span', () => {
  for (const [suffixes, zeros] of [['k thousand',3], ['m mn million',6], ['b bn billion',9], ['t tn trillion',12]] as const) {
    for (const scale of suffixes.split(' ')) for (const join of ['',' ','-']) {
      const text = '$4.2' + join + scale + ' CAD'
      assert.deepEqual(values(text), [text])
      const note = 'CAD 42' + '0'.repeat(zeros - 1)
      assert.equal(inspect({ text, note, source:'', gap:'' }).problem, undefined, text)
      assert.equal(inspect({ text, note:'CAD 4.2', source:'', gap:'' }).problem, 'Amount mismatch', text)
    }
  }
  for (const prefix of ['A$', 'S$', 'C$', 'HK$', 'NZ$', 'US$', 'CA$', 'AU$']) {
    const text = prefix + '4,200'
    assert.deepEqual(values(text), [text])
    assert.equal(inspect({text,note:'$4,200',gap:'',source:''}).problem, 'Currency mismatch', text)
  }
})

test('L0 | unknown affixes on either side cannot disappear or trigger a suggested patch', () => {
  for (const unknown of ['4.2qq', '4.2-qq', 'qq4.2', '4.2件', '₿4.2', 'ZZ$4.2', '$4.2qq', '$4.2 ZZZ']) {
    for (const [text,note] of [[unknown,'4.2'], ['4.2',unknown]] as const) {
      const row = inspect({ text, note, source:'', gap:'' })
      assert.equal(row.problem, 'Unrecognized notation', unknown)
      assert.equal(row.suggested, undefined)
      assert.match(row.reason!, /4\.2/)
    }
  }
})

test('L0 | explicit dollar regions are distinct in both directions, including a bare dollar', () => {
  const regions = ['$', 'A$', 'S$', 'C$', 'HK$', 'NZ$', 'US$']
  for (const a of regions) for (const b of regions) {
    const issue = inspect({text:a+'4200',note:b+'4,200.00',gap:'',source:''})
    assert.equal(issue.problem, a === b ? undefined : 'Currency mismatch', a + ' vs ' + b)
  }
  for (const sign of ['-', '–', '−']) for (const [text,note] of [
    [sign+'$4,200','$4,200'], ['$'+sign+'4,200','$4,200'], ['$4,200'+sign,'$4,200'],
    ['USD 4200','USD '+sign+'4,200'], ['4200 USD','4,200 USD'+sign],
  ] as const) assert.equal(inspect({text,note,gap:'',source:''}).problem,'Sign mismatch',text)
})

test('L0 | pronouns do not consume a cardinal, and an omitted draft year is one-way', () => {
  assert.deepEqual(values('No one, someone, anyone, everyone. No-one was late.'), [])
  assert.deepEqual(values('One person ordered one kit.'), ['One','one kit'])
  const row = inspect({text:'Due January 15.',note:'Due January 15, 2027.',gap:'',source:''})
  assert.equal(row.warning, 'Check the year')
  assert.equal(inspect({text:'Due January 15.',note:'Due January 16, 2027.',gap:'',source:''}).problem, 'Date mismatch')
})

test('L0 | qualified dollars, rates and dates retain context in the review message', () => {
  const check = (text: string, note: string) => inspect({text,note,gap:'',source:''})
  for (const [monthly,annual] of [['Monthly $20', 'Annual $20'], ['월 $20','연 $20'],
    ['$20 a month','$20 a year'], ['Monthly fee is $20', 'Yearly fee is $20']] as const) {
    const issue = check(monthly,annual)
    assert.equal(issue.problem,'Unit mismatch')
    assert.equal(issue.value,monthly)
    assert.ok(issue.reason?.includes(annual))
    assert.equal(check(monthly,'$20/mo').problem,undefined)
  }
  assert.equal(check('US$42 CAD', 'US$42 CAD').problem, 'Conflicting currencies')
  assert.equal(check('USD$4.2bn','US$4,200,000,000').problem,undefined)
  assert.equal(check('4.2bnUSD','US$4,200,000,000').problem,undefined)
  assert.equal(check('($4.2bn CAD)','-CAD 4200000000').problem,undefined)
  assert.equal(check('$4,200- USD','USD 4200').problem,'Sign mismatch')
  assert.equal(check('$4.2-billion CAD','CAD 4200000000').problem,undefined)
  assert.equal(check('(4200)','4200').problem,'Sign mismatch')
  assert.equal(check('Box(12 units)','12 units').problem,undefined)
  assert.equal(check('9:30pm','21:30').problem,undefined)
  assert.equal(check('Jan 2027','January 2027').problem,undefined)
  assert.equal(check('Invoice #42qq','Invoice #42').problem,'Unrecognized notation')
  assert.deepEqual(values('12 $40 vouchers at US$5.'),['12','$40','US$5'])
})

test('L0 | abbreviations preserve the sentence and leave the next boundary intact', () => {
  const lines = ['Meet in St. Louis at 9:30 a.m. Monday.', 'Use a spreadsheet, e.g. Excel.', 'We leave at 9 p.m.', 'Next stop.']
  const draft = splitDraft('', lines.join('  '))
  assert.deepEqual(draft.claims.map(c => c.text), lines)
  assert.equal(body(draft), lines.join('  '))
})

test('sentence boundaries retain honorifics, initials and the exact intervening spaces', () => {
  const text = 'Mr.  Kim called Dr. Lee. The U.S. Treasury paid.\nDr. Han left. We work in the U.S. Next steps follow.'
  const draft = splitDraft('', text)
  assert.equal(body(draft), text)
  assert.deepEqual(draft.claims.map(c => c.text), [
    'Mr.  Kim called Dr. Lee.', 'The U.S. Treasury paid.', 'Dr. Han left.', 'We work in the U.S.', 'Next steps follow.',
  ])
})

test('exact arithmetic, scales, negative signs, and original full-width edit spans', () => {
  for (const [text, note] of [
    ['$4.2 billion','$4,200,000,000'], ['$4.2k','$4,200.00'], ['($4,200.00)','$-4.2k'],
    ['4.2B','4,200M'], ['USD −4,200','-4200 USD'], ['CA$4,200', 'CAD 4200'],
    ['12:01 AM','00:01'], ['12:01 PM','12:01'], ['18 percent','18 percent'],
    ['USD 4,200','USD 4,200'], ['₩4,800','₩4,800'], ['9:30 AM','9:30 AM'], ['Jan 15','Jan 15'],
  ] as const) assert.equal(inspect({text,note,gap:'',source:''}).problem, undefined, text)
  const issue = inspect({text:'Fee ＄４，２００.',note:'$4,800',gap:'',source:''})
  assert.equal(issue.value, '＄４，２００')
  assert.equal(issue.suggested, '$4,800')
  assert.equal(inspect({text:'$9007199254740993',note:'$9007199254740992',gap:'',source:''}).problem,'Amount mismatch')
})

test('L0 | a manual decision needs a reason and stays bound to the claim, evidence and receipt', () => {
  const reason = 'The packing slip counts orders.'
  for (const [text,note] of [['Shipped 12 orders.', 'Dispatch count: 12.'], ['Sent 12qx.', 'Packed 12qx.']] as const) {
    const draft = change(splitDraft('',text), 0, { note, source:'Private record' })
    assert.equal(inspect(draft.claims[0]!).needsReason, true)
    for (const bad of [undefined, '', '   ', '...', 'https://example.invalid'])
      assert.throws(() => decide(draft,0,'approve',bad))
    assert.throws(() => decide(decide(draft,0,'hold'),0,'approve',reason))
    const approved = decide(draft,0,'approve','  ' + reason + '  ')
    const { ledger, fingerprints } = release(approved)
    assert.equal(review(approved).rows[0]!.status, 'Approved with reason')
    assert.equal(ledger.decisions[0]!.reviewReason, reason)
    const json = JSON.stringify(ledger)
    assert.equal(fingerprints.ledgerHash, sha(json))
    assert.ok(!json.includes(note) && !json.includes('Private record') && !json.includes(text))
    assert.equal(verifyReceipt(json,text).status,'match')
    assert.equal(verifyReceipt(json,text+' ').status,'different')
    assert.equal(verifyReceipt(json.replace(reason,'   '),text).status,'invalid')
    assert.equal(verifyReceipt(json.replace(reason,'Changed metadata.'),text).status,'match')
    for (const fields of [{note:note+' Checked.'},{source:'Different label'},{text:text+'!'}])
      assert.throws(() => release(change(approved,0,fields)))
    for (const updated of [undefined, '', 'Changed reason']) {
      const copy = structuredClone(approved)
      copy.claims[0]!.approval!.reviewReason = updated
      assert.throws(() => release(copy))
    }
  }
  for (const note of ['', 'https://example.invalid', 'Shipped 11.', 'Received 12 kits.', 'Received -12.']) {
    const draft = change(splitDraft('','Shipped 12 orders.'),0,{note})
    assert.throws(() => decide(draft,0,'approve',reason))
  }
})

test('L0 | original receipts stay compatible and single-character edits change the verdict', t => {
  let edits = 0
  for (const [i] of examples.entries()) {
    const { ledger, text } = release(approveAll(fixed(i)))
    assert.ok(ledger.decisions.every(row => !('reviewReason' in row)))
    const json = JSON.stringify(ledger)
    for (let j = 0; j <= text.length; j++) {
      const head = text.slice(0,j), tail = text.slice(j)
      for (const symbol of [' ', '\n', '0', '9', ',', '.', '-', '₩', '가']) {
        assert.equal(verifyReceipt(json,head + symbol + tail).status,'different')
        edits++
        if (tail && symbol !== tail[0]) {
          assert.equal(verifyReceipt(json,head + symbol + tail.slice(1)).status,'different')
          edits++
        }
      }
      if (tail) {
        assert.equal(verifyReceipt(json,head + tail.slice(1)).status,'different')
        edits++
      }
    }
  }
  assert.equal(edits, 5173)
  t.diagnostic(edits + ' single-character edits detected')
})

test('recipient compares exact UTF-8 text with a receipt or an independent hash', () => {
  const draft = change(splitDraft('', 'Kim paid.\n영수증 확인.'), 0, { note: 'Paid.' })
  const { text, ledger } = release(approveAll(change(draft,1,{note:'확인.'})))
  const hash = sha(text)
  for (const input of [JSON.stringify(ledger), ' ' + hash.toUpperCase() + '\n']) {
    assert.equal(verifyReceipt(input,'').status,'waiting')
    assert.equal(verifyReceipt(input,text).status,'match')
    for (const edit of [text + ' ', text + '\n', text.replace('K','J'), text.replace('확','미'),text.replace('\n','\r\n')])
      assert.equal(verifyReceipt(input,edit).status,'different')
  }
  assert.equal(verificationTarget('#verify/v1/' + hash),hash)
  assert.equal(verificationTarget('#verify'), '')
  assert.equal(verificationTarget('#verify/v1/' + hash + '?extra'), null)
  assert.equal(verifyReceipt('',text).status,'empty')
  for (const invalid of ['{', 'null', hash.slice(1), 'z'.repeat(64), JSON.stringify({documentHash:hash}),
    ...[{format:'unknown'}, {version:0}, {documentHash:hash+'x'}, {decisions:[]},
      {decisions:[{...ledger.decisions[0],decision:'held'}]}, {decisions:[{...ledger.decisions[0],approvedAt:'never'}]}]
      .map(fields => JSON.stringify({...ledger,...fields}))]) {
    assert.equal(verifyReceipt(invalid,text).status,'invalid')
  }
})

for (const [i, { label }] of examples.entries()) {
  test(label + ' flags a single seeded error, makes a correction and requires approval', () => {
    const d = example(i)
    assert.equal(review(d).rows.filter(r => r.problem).length, 1)
    assert.throws(() => decide(d,0,'approve'))
    assert.throws(() => release(fixed(i)))
    const approved = approveAll(fixed(i))
    const result = release(approved)
    assert.equal(result.ledger.documentHash, sha(result.text))
    assert.equal(result.ledger.originalHash, sha(d.original))
    assert.notEqual(result.text, d.original)
    assert.equal(result.fingerprints.ledgerHash, sha(JSON.stringify(result.ledger)))
    assert.equal(result.ledger.decisions.length, 3)
    assert.ok(!JSON.stringify(result.ledger).includes(d.claims[0]!.source))
    assert.ok(!JSON.stringify(result.ledger).includes(d.claims[0]!.note))
    assert.deepEqual(Object.keys(result.fingerprints).sort(),['count','documentHash','ledgerHash'])
  })
}

test('holds, reopening and missing decisions block output', () => {
  const d = approveAll(fixed())
  for (const mode of ['hold','reopen'] as const) {
    const next = decide(d,1,mode)
    assert.equal(review(next).count,2)
    assert.throws(() => release(next))
  }
  assert.throws(() => release({...d,claims:[]}))
  assert.throws(() => release({...d,claims:d.claims.slice(0,-1)}))
})

test('even undoing a body edit cannot restore previous approvals', () => {
  const d = approveAll(fixed())
  const edited = change(d, 2, { text: 'An edited claim.' })
  const restored = change(edited, 2, { text: d.claims[2]!.text })
  assert.equal(restored.version, d.version + 2)
  assert.equal(review(restored).count, 0)
  assert.throws(() => release({...restored,claims:d.claims}))
})

test('a source change invalidates just its claim, including the source label', () => {
  const d = approveAll(fixed())
  for (const fields of [{source:'New label'}, {note:'New evidence.'}]) {
    const edited = change(d, 2, fields)
    assert.equal(review(edited).count, 2)
    assert.throws(() => release(edited))
  }
})

test('release recomputes the binding even if stale approval data is present', () => {
  const d = approveAll(fixed())
  for (const mutation of [
    (copy: Draft) => { copy.claims[1]!.text = 'The date is January 15.' },
    (copy: Draft) => { copy.original = 'Changed.' },
    (copy: Draft) => { copy.claims[2]!.note = 'Revised evidence' },
    (copy: Draft) => { copy.claims[0]!.approval = copy.claims[1]!.approval },
    (copy: Draft) => { copy.claims[0]!.approval!.at = 'later' },
    (copy: Draft) => { copy.claims.reverse() },
  ]) {
    const copy = structuredClone(d)
    mutation(copy)
    assert.throws(() => release(copy))
  }
})

test('preserves spacing, decimals, line breaks and Korean text', () => {
  const input = 'Cost: $12.50.  Due on May 7.\n\n주문이 발송되었습니다.\n배송비는 무료입니다.'
  const d = splitDraft('', input)
  assert.equal(d.claims.length, 4)
  assert.equal(body(d), input)
  assert.deepEqual(values(input), ['$12.50','May 7'])
  assert.deepEqual(values('2027-01-12, 37.5%, £4,800 and 10 kg'), ['2027-01-12','37.5%','£4,800','10 kg'])
})

test('rejects blank, oversized or ambiguous input without dropping excess claims', () => {
  for (const invalid of ['  ', 'x'.repeat(12001), 'This is a sentence.\n'.repeat(101)]) {
    assert.throws(() => splitDraft('test', invalid))
  }
  const d = splitDraft('test', 'Payment due $19.')
  for (const note of ['', 'https://example.com/bill', 'The amount is $92 or $99.']) {
    const next = change(d,0,{note})
    assert.ok(inspect(next.claims[0]!).problem)
    assert.equal(inspect(next.claims[0]!).suggested, undefined)
    assert.throws(() => decide(next,0,'approve'))
  }
  const number = inspect({text:'Total 42.',gap:'',source:'',note:'42'})
  assert.equal(number.problem, undefined)
  assert.equal(number.warning, 'Check the number')
  assert.equal(inspect({text:'Total 42.',gap:'',source:'',note:'24'}).problem, 'Amount mismatch')
})

test('does not offer one-click swaps across currencies, dates or unrelated units', () => {
  for (const [note, expected] of [
    ['Paid £25.', 'Currency mismatch'], ['Due on January 15.', 'Unit mismatch'],
    ['Discount of 8%.', 'Unit mismatch'], ['Total 20.', 'Currency mismatch'],
  ] as const) {
    const check = inspect({text:'Balance $27.',gap:'',note,source:''})
    assert.equal(check.problem,expected)
    assert.equal(check.suggested,undefined)
  }
})

test('keeps independent numbers separate and explains conflicts in longer excerpts', () => {
  const check = (text: string, note: string) => inspect({text,note,gap:'',source:''})
  assert.deepEqual(values('one and two, fifty-five, seven hundred and four'), ['one','two','fifty-five','seven hundred and four'])
  assert.equal(check('Two million dollars.', '$2M').problem, undefined)
  assert.equal(check('Fifty-five thousand dollars.', '$55,000').problem, undefined)
  assert.equal(check('US$4,200.', 'Invoice #1042 is CA$4,200.').problem, 'Currency mismatch')
  assert.equal(check('$4,200.', 'Balance ($4,200), fee $10.').problem, 'Sign mismatch')
  assert.equal(check('$4,200.', 'Balance ($4,200), fee $10.').suggested, undefined)
})

test('a formatting change can preserve the amount but changes the approved document', () => {
  const original = change(splitDraft('', 'Pay $4,200.'), 0, {note:'Pay $4200.00.'})
  const approved = release(decide(original, 0, 'approve'))
  const input = JSON.stringify(approved.ledger)
  assert.equal(verifyReceipt(input,approved.text).status,'match')
  assert.equal(verifyReceipt(input,approved.text.replace(',','')).status,'different')
})

test('the Lambda writes only approved metadata and server-derived fields', () => {
  const result = release(approveAll(fixed()))
  const extra = {...result.fingerprints,owner:'other',text:result.text,note:'private'}
  const { Item, ConditionExpression } = receiptCommand(extra, 'subject', 'local').input
  assert.equal(Item!.owner!.S,'subject')
  assert.equal(Item!.ledgerHash!.S,sha(JSON.stringify(result.ledger)))
  assert.equal(ConditionExpression,'attribute_not_exists(id)')
  assert.deepEqual(Object.keys(Item!).sort(),['__typename','count','createdAt','documentHash','id','ledgerHash','owner','updatedAt'])
})

test('rejects missing identity, bad fingerprints and out of range counts', () => {
  const input = release(approveAll(fixed())).fingerprints
  assert.throws(() => receiptCommand(input,'','x'))
  assert.throws(() => receiptCommand(input,'user',undefined))
  for (const change of [{documentHash:'a'}, {ledgerHash:'z'.repeat(64)}, {count:0}, {count:101}, {count:1.2}]) {
    assert.throws(() => receiptCommand({...input,...change},'user','x'))
  }
})
