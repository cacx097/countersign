import { defineFunction } from '@aws-amplify/backend'

export const recordReceipt = defineFunction({
  name: 'record-receipt',
  entry: './handler.ts',
  runtime: 22,
  resourceGroupName: 'data',
})
