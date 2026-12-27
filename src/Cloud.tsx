import { useState } from 'react'
import { Amplify } from 'aws-amplify'
import { generateClient } from 'aws-amplify/data'
import { Authenticator } from '@aws-amplify/ui-react'
import '@aws-amplify/ui-react/styles.css'
import type { Schema } from '../amplify/data/resource'
import type { Fingerprints } from '../amplify/functions/receipt/handler'

const config = import.meta.glob('../amplify_outputs.json', { import: 'default', eager: true })
const outputs = config['../amplify_outputs.json']
if (outputs) Amplify.configure(outputs as Parameters<typeof Amplify.configure>[0])
const client = outputs ? generateClient<Schema>() : null

function Save({ value }: { value: Fingerprints }) {
  const [status, setStatus] = useState('')
  const [busy, setBusy] = useState(false)
  const [id, setId] = useState('')
  async function save() {
    setBusy(true)
    try {
      if (!client) throw new Error('Cloud configuration unavailable')
      const { data, errors } = await client.mutations.recordReceipt(value)
      if (!data || errors?.length) throw new Error()
      setId(data)
      const echo = await client.models.Receipt.get({ id: data })
      if (echo.errors?.length || echo.data?.ledgerHash !== value.ledgerHash ||
          echo.data.documentHash !== value.documentHash || echo.data.count !== value.count) {
        setStatus('Saved. Read back failed. Keep your local receipt.')
      } else setStatus('Saved and matched to this receipt.')
    } catch {
      setStatus('Could not confirm the save. Keep your local receipt.')
    } finally { setBusy(false) }
  }
  return <>
    <p>Save two SHA-256 fingerprints and the approved claim count to your account. Matching a fingerprint may identify known text.</p>
    <button className="primary" onClick={save} disabled={busy || !!id}>{busy ? 'Saving…' : 'Save fingerprints'}</button>
    <p role="status">{status} {id}</p>
  </>
}

export default function Cloud({ value }: { value: Fingerprints }) {
  if (!outputs) return <p>Cloud storage is unavailable. Your local files still work.</p>
  return <Authenticator loginMechanisms={['email']}>
    {({ signOut }) => <><Save value={value}/><button className="plain" onClick={signOut}>Sign out</button></>}
  </Authenticator>
}
