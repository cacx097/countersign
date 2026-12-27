import { digest, validReason } from './review'

const sha256 = (value: unknown): value is string =>
  typeof value === 'string' && /^[0-9a-f]{64}$/i.test(value)

function receiptHash(input: string): string | undefined {
  if (sha256(input)) return input.toLowerCase()
  try {
    const receipt = JSON.parse(input)
    if (receipt?.format !== 'countersign/1' || !Number.isSafeInteger(receipt.version) || receipt.version < 1 ||
        !sha256(receipt.originalHash) || !sha256(receipt.documentHash) || !Array.isArray(receipt.decisions) ||
        receipt.decisions.length < 1 || receipt.decisions.length > 100) return
    for (const [i, row] of receipt.decisions.entries()) {
      if (row?.position !== i + 1 || row.decision !== 'approved' || !sha256(row.textHash) ||
          (row.reviewReason !== undefined && !validReason(row.reviewReason)) ||
          !sha256(row.evidenceHash) || !sha256(row.approvalHash) || typeof row.approvedAt !== 'string' ||
          new Date(row.approvedAt).toISOString() !== row.approvedAt) return
    }
    return receipt.documentHash.toLowerCase()
  } catch { return }
}

// The only trust anchor is the reference the recipient independently obtained.
export function verifyReceipt(input: string, text: string) {
  const expected = receiptHash(input.trim())
  const actual = text.length ? digest(text) : undefined
  const status = !input.trim() ? 'empty' : !expected ? 'invalid' : !actual ? 'waiting'
    : actual === expected ? 'match' : 'different'
  return { status, expected, actual } as const
}

// Fragments stay client-side. Never put a document, notes or the full receipt in a link.
export function verificationTarget(fragment: string) {
  if (fragment === '#verify') return ''
  const target = /^#verify\/v1\/([a-f0-9]{64})$/i.exec(fragment)
  return target ? target[1]!.toLowerCase() : null
}
