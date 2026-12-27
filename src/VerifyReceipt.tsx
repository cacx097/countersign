import { useState } from 'react'
import { AlertTriangle, CheckCircle2, FileCheck2, ShieldCheck } from 'lucide-react'
import { verifyReceipt } from './receipt'

const messages = {
  empty: ['Ready to compare', 'Start with a receipt or document hash from a trusted source.'],
  invalid: ['Invalid receipt', 'Paste the exported JSON or a 64-character SHA-256 document hash.'],
  waiting: ['Receipt loaded', 'Paste the exact text, including spaces and line breaks.'],
  match: ['Exact text match', 'The text matches the supplied document hash.'],
  different: ['Text differs', 'Check for changed characters, spaces or line breaks. Confirm the version with the sender.'],
}

export function VerifyReceipt({ initial }: { initial: string }) {
  const [input, setInput] = useState(initial)
  const [text, setText] = useState('')
  const { status, expected, actual } = verifyReceipt(input, text)
  const [title, detail] = messages[status]
  const error = status === 'invalid' || status === 'different'
  const Icon = error ? AlertTriangle : status === 'match' ? CheckCircle2 : FileCheck2
  return <main className="shell verify">
    <div className="intro"><h1>Verify Receipt</h1>
      <p>Only the text’s SHA-256 hash is checked. Receipt metadata needs a separate signature.</p>
    </div>
    <div className="workspace">
      <section className="paper" aria-label="Received files">
        <label>Receipt JSON or document hash
          <textarea spellCheck={false} autoCapitalize="off" autoComplete="off" rows={3}
            value={input} onChange={e => setInput(e.target.value)} placeholder="Paste the receipt or its documentHash field"/>
        </label>
        <label>Final document text
          <textarea spellCheck={false} autoCapitalize="off" autoComplete="off" rows={5}
            value={text} onChange={e => setText(e.target.value)} placeholder="Paste the text as received"/>
        </label>
        <div className="row spread">
          <span className="row"><ShieldCheck/>Checked in this tab</span>
          <button className="plain" onClick={() => { setInput(''); setText('') }}>Clear both</button>
        </div>
      </section>
      <aside className="inspector" aria-label="Comparison">
        <div role="status">
          <h2 className={'row ' + (error ? 'danger' : 'green')}><Icon/>{title}</h2>
          <p className="explain">{detail}</p>
        </div>
        {expected && <div className="hash"><h3>Expected SHA-256</h3><code>{expected}</code></div>}
        {actual && <div className="hash"><h3>Received text SHA-256</h3><code>{actual}</code></div>}
        <p className="trust">A match cannot prove who approved the text or whether the receipt is genuine. Confirm the hash with the sender through a trusted channel.</p>
      </aside>
    </div>
  </main>
}
