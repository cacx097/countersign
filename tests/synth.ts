import { mkdtempSync, mkdirSync, readFileSync, readdirSync } from 'node:fs'
import { resolve } from 'node:path'
import assert from 'node:assert/strict'

// CDK can synthesize locally without the credentials or deployment step in ampx sandbox.
mkdirSync('.test', { recursive: true })
const out = mkdtempSync(resolve('.test/synth-'))
process.env.CDK_OUTDIR = out
process.env.CDK_CONTEXT_JSON = JSON.stringify({
  'amplify-backend-name': 'offline',
  'amplify-backend-namespace': 'countersign',
  'amplify-backend-type': 'sandbox',
})
process.env.AWS_EC2_METADATA_DISABLED = 'true'
await import('../amplify/backend')
process.emit('message', 'amplifySynth', undefined)
const templates = readdirSync(out).filter(f => f.endsWith('.template.json'))
const resources = templates.flatMap(f => Object.values(JSON.parse(readFileSync(resolve(out, f), 'utf8')).Resources) as {Type: string, Properties: Record<string, unknown>}[])
const ofType = (name: string) => resources.filter(item => item.Type === 'AWS::' + name)
for (const type of ['Cognito::UserPool', 'AppSync::GraphQLApi', 'Lambda::Function']) {
  assert.ok(ofType(type).length, type)
}
const tables = resources.filter(item => item.Type === 'Custom::AmplifyDynamoDBTable')
assert.equal(tables.length, 1)
assert.match(JSON.stringify(tables[0]!.Properties.tableName), /Receipt-/)
assert.deepEqual(tables[0]!.Properties.keySchema, [{ attributeName: 'id', keyType: 'HASH' }])
assert.ok(ofType('AppSync::Resolver').some(r => r.Properties.FieldName === 'getReceipt'))
assert.equal(ofType('Cognito::IdentityPool')[0]?.Properties.AllowUnauthenticatedIdentities, false)
assert.equal(ofType('AppSync::GraphQLApi')[0]?.Properties.AuthenticationType, 'AMAZON_COGNITO_USER_POOLS')
assert.ok(ofType('AppSync::Resolver').some(r => r.Properties.FieldName === 'recordReceipt'))
assert.ok(!ofType('AppSync::Resolver').some(r => r.Properties.FieldName === 'createReceipt'))
console.log('Offline synthesis passed:', templates.length, 'templates,', resources.length, 'resources')
