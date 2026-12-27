import { sha256 } from '@noble/hashes/sha2.js'
import { bytesToHex } from '@noble/hashes/utils.js'
import { compareValues, continuesNotation, invisible, normalize, type Issue } from './values'
export { values } from './values'

export interface Claim {
  text: string
  gap: string
  source: string
  note: string
  held?: boolean
  approval?: { hash: string, at: string, reviewReason?: string }
}
export interface Draft {
  title: string
  original: string
  version: number
  claims: Claim[]
}

export function digest(text: string) {
  return bytesToHex(sha256(new TextEncoder().encode(text)))
}

// String.trim also discards U+FEFF. Preserve it for the notation check.
export const trimSpace = (text: string) => text.replace(/^\p{White_Space}+|\p{White_Space}+$/gu, '')

export function splitDraft(title: string, text: string): Draft {
  const original = trimSpace(text).replace(/\r\n?/g, '\n')
  if (!original || original.length > 12000) throw new Error('Enter 1 to 12,000 characters.')
  const claims: Claim[] = []
  const segmenter = new Intl.Segmenter('en', { granularity: 'sentence' })
  // Segment the comparison view so hidden marks cannot split a decimal.
  // Map boundaries back to the unedited text, including the original gaps.
  const { view, offset } = normalize(original)
  for (const { index, segment: span } of segmenter.segment(view)) {
    const segment = original.slice(offset(index), offset(index + span.length))
    const leading = segment.match(/^\p{White_Space}*/u)![0]
    if (claims.length) claims.at(-1)!.gap += leading
    const next = trimSpace(segment)
    if (!next) continue
    const previous = claims.at(-1)
    const gap = segment.match(/\p{White_Space}*$/u)![0]
    if (previous && (
      /\b(?:Mr|Mrs|Ms|Dr|Prof|Sr|Jr|e\.g|i\.e)\.$/i.test(previous.text) ||
      (/\bSt\.$/i.test(previous.text) && /^\p{Lu}/u.test(next) && !/^(?:I|We|It|The|They|He|She|Next|Then)\b/.test(next)) ||
      continuesNotation(previous.text, next) ||
      (/\b(?:U\.S|U\.K|U\.N)\.$/.test(previous.text) && !/^(?:I|We|It|The|They|He|She|Next|Then)\b/.test(next)) ||
      (/\b(?:Jan|Feb|Mar|Apr|Jun|Jul|Aug|Sept?|Oct|Nov|Dec)\.$/i.test(previous.text) && /^\d/.test(next))
    )) {
      previous.text += previous.gap + next
      previous.gap = gap
    } else claims.push({ text: next, gap, source: '', note: '' })
  }
  if (!claims.length || claims.length > 100) throw new Error('Review up to 100 sentences at a time.')
  return { title: title.trim() || 'Untitled draft', version: 1, original, claims }
}

export function body(draft: Draft) {
  return draft.claims.map(c => c.text + c.gap).join('')
}

export function inspect(c: Claim): Issue {
  if (!c.text.replace(invisible,'').trim()) return { problem: 'Empty claim', reason: 'Add a sentence to review.' }
  const excerpt = c.note.replace(invisible,'').trim()
  if (!excerpt || /^https?:\/\/\S+$/i.test(excerpt))
    return { problem: 'Add a source excerpt', reason: 'Paste the relevant words or figures. A link alone cannot confirm this claim.' }
  return compareValues(c.text, c.note)
}

export function change(draft: Draft, i: number, fields: Partial<Pick<Claim, 'text'|'source'|'note'>>): Draft {
  const old = draft.claims[i]!
  const next = { ...old, ...fields }
  const changedText = old.text !== next.text
  if (!changedText && old.source === next.source && old.note === next.note) return draft
  return {
    ...draft, version: draft.version + Number(changedText),
    claims: draft.claims.map((c, j) => j === i ? { ...next, approval: undefined }
      : changedText ? { ...c, approval: undefined } : c),
  }
}

const graphemes = new Intl.Segmenter('en', { granularity: 'grapheme' })
export function validReason(reason: unknown): reason is string {
  if (typeof reason !== 'string' || reason !== reason.trim()) return false
  const visible = reason.replace(invisible, '').trim()
  if (!/\p{L}/u.test(visible) || /^https?:\/\/\S+$/i.test(visible)) return false
  let count = 0
  for (const { segment } of graphemes.segment(visible))
    if (/[\p{L}\p{N}]/u.test(segment) && ++count === 2) return true
  return false
}

function binding(draft: Draft, i: number, at: string, documentHash: string, reviewReason?: string) {
  const c = draft.claims[i]!
  const fields = [draft.original, draft.version, documentHash, draft.claims.length, i, c.text, c.source, c.note, at]
  if (reviewReason !== undefined) fields.push(reviewReason)
  return digest(JSON.stringify(fields))
}

export function decide(draft: Draft, i: number, decision: 'approve'|'hold'|'reopen', reason?: string): Draft {
  const c = draft.claims[i]!
  let approval: Claim['approval']
  if (decision === 'approve') {
    const issue = inspect(c)
    if (c.held || issue.problem) throw new Error('Resolve the issue before approval.')
    const reviewReason = reason?.trim()
    if ((issue.needsReason || reason !== undefined) && !validReason(reviewReason))
      throw new Error('Explain why the source supports this claim. Use at least two visible letters or digits.')
    const at = new Date().toISOString()
    approval = { hash: binding(draft, i, at, digest(body(draft)), reviewReason), at, reviewReason }
  }
  return { ...draft, claims: draft.claims.map((claim, j) => i === j
    ? { ...claim, approval, held: decision === 'hold' } : claim) }
}

export function review(draft: Draft) {
  const documentHash = digest(body(draft))
  const rows = draft.claims.map((c, i) => {
    const issue = inspect(c)
    const reason = c.approval?.reviewReason
    const approved = !!c.approval && !c.held && !issue.problem &&
      (reason === undefined ? !issue.needsReason : validReason(reason)) &&
      c.approval.hash === binding(draft, i, c.approval.at, documentHash, reason)
    const status = c.held ? 'On hold' : approved ? (reason ? 'Approved with reason' : 'Approved')
      : issue.problem ?? issue.warning ?? 'Needs review'
    return { ...issue, approved, status }
  })
  const count = rows.filter(r => r.approved).length
  return { rows, count, documentHash, ready: rows.length > 0 && count === rows.length }
}

export function release(draft: Draft) {
  const check = review(draft)
  if (!check.ready) throw new Error('Every claim needs a current approval.')
  const ledger = {
    format: 'countersign/1', version: draft.version,
    originalHash: digest(draft.original), documentHash: check.documentHash,
    decisions: draft.claims.map((c,i) => ({
      position: i + 1, textHash: digest(c.text), evidenceHash: digest(JSON.stringify([c.source, c.note])),
      decision: 'approved', approvedAt: c.approval!.at, approvalHash: c.approval!.hash,
      ...(c.approval!.reviewReason && { reviewReason: c.approval!.reviewReason }),
    })),
  }
  const fingerprints = { documentHash: check.documentHash, ledgerHash: digest(JSON.stringify(ledger)), count: check.count }
  return { text: body(draft), ledger, fingerprints }
}
