import { Component, lazy, Suspense, useEffect, useRef, useState, type ReactNode } from 'react'
import { createRoot } from 'react-dom/client'
import {
  AlertTriangle, ArrowRight, ArrowRightLeft, Check, CheckCircle2, ChevronLeft, ChevronRight,
  Circle, CirclePause, CloudUpload, Copy, Download, FileCheck2, FileText, Files, LockKeyhole,
  Megaphone, Pause, Pencil, Plus, ReceiptText, RotateCcw, ShieldCheck, X, ChartNoAxesColumn,
} from 'lucide-react'
import { change, decide, digest, release, review, splitDraft, trimSpace, type Draft } from './review'
import { example, examples } from './examples'
import { Postage } from './Postage'
import { VerifyReceipt } from './VerifyReceipt'
import { verificationTarget } from './receipt'
import './style.css'

const Cloud = import.meta.env.AMPLIFY_CONFIGURED ? lazy(() => import('./Cloud')) : null
const icons = [ReceiptText, Megaphone, ChartNoAxesColumn]
const num = (n: number) => String(n).padStart(2, '0')

class CloudBoundary extends Component<{children: ReactNode}> {
  state = { failed: false }
  static getDerivedStateFromError() { return { failed: true } }
  render() {
    return this.state.failed ? <p>Cloud access failed. Close this window to download locally.</p> : this.props.children
  }
}

function Modal({ title, close, children }: { title: string, close: () => void, children: ReactNode }) {
  const ref = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    const el = ref.current!
    el.showModal()
    return () => el.close()
  }, [])
  return <dialog ref={ref} aria-labelledby="dialog-title" onCancel={close}>
    <div className="row spread"><h2 id="dialog-title">{title}</h2>
      <button className="icon" aria-label="Close" onClick={close}><X/></button>
    </div>
    {children}
  </dialog>
}

function Editor({ draft, index, mode, submit }: {
  draft: Draft, index: number, mode: 'new'|'edit'|'source', submit: (next: Draft) => void
}) {
  const [error, setError] = useState('')
  const claim = draft.claims[index]!
  return <form onSubmit={e => {
    e.preventDefault()
    const form = new FormData(e.currentTarget)
    const read = (key: string) => trimSpace(String(form.get(key) ?? ''))
    try {
      if (mode === 'new') submit(splitDraft(read('title'), read('text')))
      else if (mode === 'source') submit(change(draft, index, { source: read('source'), note: read('note') }))
      else {
        if (!read('text')) throw new Error('Enter a claim.')
        if (splitDraft('', read('text')).claims.length !== 1) throw new Error('Keep this to one sentence. Use New draft for multiple claims.')
        submit(change(draft, index, { text: read('text') }))
      }
    } catch (err) { setError((err as Error).message) }
  }}>
    {mode === 'new' && <>
      <p>Paste a draft to review one sentence at a time. This replaces the open review. Refreshing clears your work.</p>
      <label>Title<input name="title" maxLength={90} placeholder="Untitled draft"/></label>
    </>}
    {mode === 'source' ? <>
      <p>Paste the relevant line from a record you trust. A link alone cannot support a claim. Changing evidence clears this approval.</p>
      <label>Source name or link<input name="source" maxLength={250} defaultValue={claim.source}/></label>
      <label>Source excerpt or note<textarea name="note" rows={4} maxLength={2000} defaultValue={claim.note} placeholder="Include the value and its unit."/></label>
    </> : <>
      {mode === 'edit' && <p>Editing the draft resets all approvals. Source notes stay in place.</p>}
      <label>{mode === 'new' ? 'Draft text' : 'Claim text'}
        <textarea name="text" required rows={mode === 'new' ? 6 : 3} maxLength={12000}
          defaultValue={mode === 'edit' ? claim.text : ''} placeholder="Paste up to 100 sentences…"/></label>
    </>}
    {error && <p className="danger" role="alert">{error}</p>}
    <button className="primary" type="submit">{mode === 'new' ? 'Start review' : 'Save changes'}<ArrowRight/></button>
  </form>
}

function Exports({ draft, cloud }: { draft: Draft, cloud: () => void }) {
  const { text, fingerprints } = release(draft)
  const [notice, setNotice] = useState('')
  function download(type: 'txt'|'json') {
    const result = release(draft)
    const payload = type === 'txt' ? result.text : JSON.stringify(result.ledger)
    const a = document.createElement('a')
    a.href = URL.createObjectURL(new Blob([payload], { type: type === 'txt' ? 'text/plain' : 'application/json' }))
    a.download = 'countersign-v' + draft.version + '.' + type
    a.click()
    setTimeout(() => URL.revokeObjectURL(a.href), 1000)
  }
  return <>
    <p className="final-text">{text}</p>
    <button className="primary" onClick={() => download('txt')}><Download/> Download text</button>
    <div className="row export-options">
      <button className="outline" onClick={() => download('json')}><FileCheck2/> JSON receipt</button>
      <button className="outline" onClick={async () => {
        try { await navigator.clipboard.writeText(release(draft).text); setNotice('Copied to clipboard.') }
        catch { setNotice('Copy unavailable. Download the text file instead.') }
      }}><Copy/> Copy text</button>
    </div>
    <p role="status">{notice}</p>
    <p>The receipt records approvals, timestamps and SHA-256 fingerprints. It leaves out the draft and source notes.</p>
    {draft.claims.map((claim,i) => claim.approval?.reviewReason &&
      <p key={i}>Claim {num(i+1)} reason in JSON receipt: {claim.approval.reviewReason}</p>)}
    <p>Recipients can open Verify Receipt and paste both files. Confirm the document hash through a trusted channel.</p>
    <details>
      <summary>Compare a text file with this draft</summary>
      <label>Text file<input type="file" accept=".txt,text/plain" onChange={async e => {
        const file = e.target.files?.[0]
        if (!file) return
        try {
          if (file.size > 100000) throw new Error()
          setNotice(digest(await file.text()) === fingerprints.documentHash ? 'Exact text match.' : 'Text differs from this approval.')
        } catch { setNotice('Choose a text file under 100 KB.') }
      }}/></label>
    </details>
    {Cloud && <button className="plain" onClick={cloud}><CloudUpload/> Save fingerprints to AWS</button>}
  </>
}

function Highlight({ text, value }: { text: string, value?: string }) {
  if (!value || !text.includes(value)) return <>{text}</>
  const at = text.indexOf(value)
  return <>{text.slice(0,at)}<mark>{value}</mark>{text.slice(at + value.length)}</>
}

type Mode = 'new'|'edit'|'source'|'export'|'cloud'|'switch'|'privacy'|'confirm'
const titles = { new: 'New draft', edit: 'Edit claim', source: 'Edit evidence', export: 'Approved draft',
  cloud: 'Private receipt', switch: 'Replace this review?', privacy: 'Local review', confirm: 'Review with reason' }

function App() {
  const [verify, setVerify] = useState(() => verificationTarget(location.hash))
  useEffect(() => {
    const navigate = () => { setVerify(verificationTarget(location.hash)); setMode(null) }
    window.addEventListener('hashchange', navigate)
    return () => window.removeEventListener('hashchange', navigate)
  }, [])
  const [draft, setDraft] = useState(() => example(0))
  const [sample, setSample] = useState<number | null>(0)
  const [index, setIndex] = useState(0)
  const [mode, setMode] = useState<Mode | null>(null)
  const [target, setTarget] = useState(0)
  const [dirty, setDirty] = useState(false)
  const [notice, setNotice] = useState('')
  const list = useRef<HTMLDivElement>(null)
  const samples = useRef(new Map<number, { draft: Draft, index: number }>())
  const check = review(draft)
  const current = draft.claims[index]!
  const row = check.rows[index]!
  const total = draft.claims.length
  const hasPatch = !!row.suggested && !!row.value
  const status = row.status === 'Needs review' ? 'Ready for review' : row.status
  const close = () => setMode(null)

  function load(i: number) {
    const previous = samples.current.get(i)
    setDraft(previous?.draft ?? example(i)); setSample(i); setIndex(previous?.index ?? 0)
    setNotice(''); setDirty(!!previous); close()
  }
  function choose(i: number, reset = false) {
    if (i === sample && !reset) return
    if (dirty && (reset || sample === null)) { setTarget(i); setMode('switch'); return }
    if (sample !== null && dirty) samples.current.set(sample, { draft, index })
    load(i)
  }
  function move(i: number) {
    setIndex((i + total) % total)
    setNotice('')
  }
  useEffect(() => {
    const el = list.current
    const selected = el?.children[index] as HTMLElement | undefined
    if (el && selected && el.scrollHeight > el.clientHeight) el.scrollTop = selected.offsetTop - 12
  }, [index, draft, verify])
  function update(next: Draft) {
    if (mode === 'new') { setIndex(0); setSample(null) }
    setDirty(true)
    setNotice(mode !== 'new' && next.version !== draft.version
      ? check.count ? 'Draft changed. Review all claims again.' : 'Draft updated. Check the new wording.' : '')
    setDraft(next); close()
  }
  function approve(reason?: string) {
    const next = decide(draft, index, 'approve', reason)
    update(next)
    const rows = review(next).rows
    for (let d = 1; d < total; d++) {
      if (!rows[(index + d) % total]!.approved) { move(index + d); break }
    }
  }
  function primary() {
    if (row.approved) { update(decide(draft,index,'reopen')); return }
    if (current.held) { update(decide(draft,index,'reopen')); return }
    if (hasPatch) {
      update(change(draft, index, { text: current.text.replace(row.value!, () => row.suggested!) }))
      return
    }
    if (row.problem) { setMode(!current.note.trim() || row.problem.includes('excerpt') ? 'source' : 'edit'); return }
    if (row.needsReason) { setMode('confirm'); return }
    approve()
  }
  const action = row.approved ? 'Reopen claim' : current.held ? 'Resume review' :
    hasPatch ? 'Use ' + row.suggested : row.problem ? (row.problem.includes('excerpt') ? 'Add evidence' : 'Edit claim') :
    row.needsReason ? 'Review with reason' : 'Approve claim'
  const caution = !row.approved && (row.problem || row.warning)
  return <>
    <header>
      <div className="shell row spread">
        <div className="brand row"><img src="/nib.svg" alt=""/>Countersign</div>
        <div className="row tools">
          {verify === null ? <>
            <button className="plain privacy" onClick={() => setMode('privacy')} aria-label="Local only, review details"><ShieldCheck/><span>Local only</span></button>
            <button className="plain verify-link" onClick={() => { location.hash = 'verify' }}><FileCheck2/>Verify Receipt</button>
            <button className="outline new" aria-label="New draft" onClick={() => setMode('new')}><Plus/><span>New draft</span></button>
          </> : <button className="outline" onClick={() => { location.hash = '' }}><ChevronLeft/>Review desk</button>}
        </div>
      </div>
    </header>
    {verify !== null ? <VerifyReceipt key={verify} initial={verify}/> : <main className="shell">
      <section className="intro row spread" aria-label="Examples">
        <div><h1>Review desk</h1><p>Check each claim against its source before you send.</p></div>
        <nav aria-label="Sample drafts">
          <span className="eyebrow">Try a sample</span>
          <div className="tabs row">{examples.map((s, i) => {
            const Icon = icons[i]!
            return <button key={s.label} aria-pressed={sample === i} onClick={() => choose(i)}><Icon/>{s.label}</button>
          })}</div>
        </nav>
      </section>

      <div className="workspace">
        <article className="paper">
          <div className="paper-head">
            <div className="eyebrow row"><FileText/> {sample === null ? 'Your draft' : 'Sample draft'} <span>/</span> v{draft.version}</div>
            <h2>{draft.title}</h2><Postage/>
          </div>
          <div className="claims" ref={list} role="group" aria-label="Claims">
            {draft.claims.map((claim,i) => {
              const r = check.rows[i]!
              const Icon = claim.held ? CirclePause : r.approved ? CheckCircle2 : r.problem || r.warning ? AlertTriangle : Circle
              return <button className={'claim' + (index === i ? ' selected' : '')} key={i}
                aria-pressed={index === i} onClick={() => move(i)}>
                <span className="number">{num(i+1)}</span>
                <span><Highlight text={claim.text} value={r.value}/></span>
                <Icon className={r.approved ? 'green' : r.problem || r.warning || claim.held ? 'danger' : ''}/>
                <span className="sr">{r.status}</span>
              </button>
            })}
          </div>
          <div className="foot row spread">
            <div className="progress">
              <span role="status">{check.count} of {total} approved</span>
              <progress aria-label="Approval progress" value={check.count} max={total}/>
            </div>
            <button className="primary export" disabled={!check.ready} onClick={() => setMode('export')}>
              {check.ready ? <Download/> : <LockKeyhole/>} Export
            </button>
          </div>
        </article>
        <aside aria-label="Claim review" className="inspector">
          <div className="row spread">
            <span className="eyebrow row"><Files/> Claim {num(index+1)} of {num(total)}</span>
            <div className="row">
              <button className="icon" aria-label="Previous claim" disabled={total === 1} onClick={() => move(index-1)}><ChevronLeft/></button>
              <button className="icon" aria-label="Next claim" disabled={total === 1} onClick={() => move(index+1)}><ChevronRight/></button>
            </div>
          </div>
          <div aria-live="polite" className="feedback">
            <h2 className={'row ' + (current.held || caution ? 'danger' : 'green')}>
              {current.held ? <CirclePause/> : caution ? <AlertTriangle/> : <CheckCircle2/>}
              {status}
            </h2>
            {hasPatch && !current.held && <div className="values row">
              <div><span>In draft</span><strong>{row.value}</strong></div>
              <ArrowRightLeft/>
              <div><span>In source</span><strong>{row.suggested}</strong></div>
            </div>}
            <p className="explain">{current.held ? 'Resume review to decide on this claim.' :
              row.approved ? current.approval?.reviewReason ?? 'Your approval covers this version and its evidence.' :
              row.reason ?? 'Check who did what. Matching figures cannot confirm the meaning.'}</p>
          </div>
          <section className="source">
            <div className="row spread"><h3 className="row"><ReceiptText/>{current.source || 'Source note'}</h3>
              <button className="icon" onClick={() => setMode('source')} aria-label="Edit evidence"><Pencil/></button></div>
            <blockquote>{current.note || 'Add a relevant excerpt to begin.'}</blockquote>
          </section>
          <div className="action-stack">
            {notice && <p className="notice" role="status">{notice}</p>}
            <div className="actions row">
              <button className="primary" onClick={primary}>{!row.problem && !current.held && !row.approved && <Check/>}{action}{hasPatch && !current.held && <ArrowRight/>}</button>
              {!current.held && <button className="outline" onClick={() => update(decide(draft,index,'hold'))}><Pause/> Hold</button>}
            </div>
            {row.warning && !row.needsReason && !row.approved && !current.held &&
              <button className="plain edit" onClick={() => setMode('confirm')}>Review with reason</button>}
            {action !== 'Edit claim' && <button className="plain edit" onClick={() => setMode('edit')}><Pencil/> Edit claim</button>}
          </div>
        </aside>
      </div>
      <footer className="row spread"><span className="row"><ShieldCheck/> Reviews stay in this tab. Refreshing clears them.</span>
        {sample !== null && <button className="plain" onClick={() => choose(sample, true)}><RotateCcw/> Reset sample</button>}
      </footer>
    </main>}
    {mode && <Modal title={titles[mode]} close={close}>
      {(mode === 'edit' || mode === 'source' || mode === 'new') && <Editor draft={draft} index={index} mode={mode} submit={update}/>}
      {mode === 'confirm' && <ReasonForm claim={current} approve={approve}/>}
      {mode === 'switch' && <>
        <p>Opening the {examples[target]!.label.toLowerCase()} sample clears the current draft, notes and approvals.</p>
        <button className="primary" onClick={() => {
          if (target === sample) samples.current.delete(target)
          load(target)
        }}>Open sample</button>
        <button className="plain" onClick={close}>Keep reviewing</button>
      </>}
      {mode === 'privacy' && <>
        <p>Your draft and evidence stay in this tab. Closing or refreshing clears them. The samples are fictional.</p>
        <p>Countersign compares written values. It cannot check whether a source is true. Read it before you approve.</p>
        <p>Check the payer, recipient and direction of each change yourself. Matching amounts can hide a reversal.</p>
        <p>Editing any claim resets all approvals. Editing one source resets that claim. Export becomes available when every claim has a current approval.</p>
      </>}
      {mode === 'export' && check.ready && <Exports draft={draft} cloud={() => setMode('cloud')}/>}
      {mode === 'cloud' && Cloud && check.ready && <CloudBoundary><Suspense fallback={<p>Loading sign in…</p>}><Cloud value={release(draft).fingerprints}/></Suspense></CloudBoundary>}
    </Modal>}
  </>
}

function ReasonForm({ claim, approve }: { claim: Draft['claims'][number], approve: (reason: string) => void }) {
  const [error, setError] = useState('')
  return <form onSubmit={e => {
    e.preventDefault()
    try { approve(String(new FormData(e.currentTarget).get('reason') ?? '')) }
    catch (err) { setError((err as Error).message) }
  }}>
    <h3>Draft</h3><blockquote>{claim.text}</blockquote>
    <h3>Source excerpt</h3><blockquote>{claim.note}</blockquote>
    <label>Reason for approval<textarea name="reason" rows={3} required aria-describedby="reason-privacy" onChange={() => setError('')}/></label>
    <p id="reason-privacy">Anyone with the JSON receipt can read this reason. Leave out private details.</p>
    {error && <p className="danger" role="alert">{error}</p>}
    <button className="primary" type="submit">Approve with reason<Check/></button>
  </form>
}

createRoot(document.getElementById('root')!).render(<App/>)
