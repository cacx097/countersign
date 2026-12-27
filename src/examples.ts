import { splitDraft } from './review'

export const examples = [
  {
    label: 'Invoice', title: 'Payment reminder',
    lines: [
      ['The outstanding balance is $4,800.', 'Invoice #1042', 'Balance due after deposit: $4,200.'],
      ['Payment is due on January 15.', 'Payment terms', 'Final payment due January 15.'],
      ['The deposit has already cleared.', 'Studio ledger', 'Deposit received and cleared.'],
    ],
  },
  {
    label: 'Launch', title: 'Launch announcement',
    lines: [
      ['The public beta opens on March 12.', 'Release calendar', 'Public beta opens on March 19.'],
      ['We have room for 80 teams.', 'Capacity plan', 'The pilot can support 80 teams.'],
      ['Invitations will go out by email.', 'Delivery plan', 'Send invitations by email.'],
    ],
  },
  {
    label: 'Report', title: 'Quarterly update',
    lines: [
      ['Repeat orders grew by 28%.', 'Retention report', 'Repeat orders grew by 18%.'],
      ['We shipped 640 orders.', 'Shipping log', 'Fulfilled 640 orders this quarter.'],
      ['Returns include prepaid postage.', 'Returns policy', 'We cover postage on returns.'],
    ],
  },
] as const

export function example(i: number) {
  const sample = examples[i]!
  const draft = splitDraft(sample.title, sample.lines.map(line => line[0]).join('\n'))
  draft.claims.forEach((c, j) => {
    c.source = sample.lines[j]![1]
    c.note = sample.lines[j]![2]
  })
  return draft
}
