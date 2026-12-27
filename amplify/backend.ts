import { defineBackend } from '@aws-amplify/backend'
import { auth } from './auth/resource'
import { data } from './data/resource'
import { recordReceipt } from './functions/receipt/resource'

const backend = defineBackend({ auth, data, recordReceipt })
backend.auth.resources.cfnResources.cfnIdentityPool.allowUnauthenticatedIdentities = false
const table = backend.data.resources.tables['Receipt']!
table.grant(backend.recordReceipt.resources.lambda, 'dynamodb:PutItem')
backend.recordReceipt.addEnvironment('RECEIPT_TABLE', table.tableName)
