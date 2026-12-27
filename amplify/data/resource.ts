import { a, defineData, type ClientSchema } from '@aws-amplify/backend'
import { recordReceipt } from '../functions/receipt/resource'

const schema = a.schema({
  Receipt: a.model({
    owner: a.string().required(),
    documentHash: a.string().required(),
    ledgerHash: a.string().required(),
    count: a.integer().required(),
  }).authorization(allow => [allow.ownerDefinedIn('owner').identityClaim('sub').to(['read'])])
    .disableOperations(['create', 'update', 'delete', 'subscriptions']),
  recordReceipt: a.mutation().arguments({
    documentHash: a.string().required(),
    ledgerHash: a.string().required(),
    count: a.integer().required(),
  }).returns(a.id().required())
    .authorization(allow => [allow.authenticated()])
    .handler(a.handler.function(recordReceipt)),
})

export type Schema = ClientSchema<typeof schema>
export const data = defineData({ schema, authorizationModes: { defaultAuthorizationMode: 'userPool' } })
