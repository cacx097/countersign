import { DynamoDBClient, PutItemCommand } from '@aws-sdk/client-dynamodb'
import { randomUUID } from 'node:crypto'
import type { Schema } from '../../data/resource'

const db = new DynamoDBClient({})

export type Fingerprints = { documentHash: string, ledgerHash: string, count: number }

export function receiptCommand(input: Fingerprints, owner: string, table?: string) {
  const { documentHash, ledgerHash, count } = input
  if (!table || !owner || !Number.isInteger(count) || count < 1 || count > 100 ||
      ![documentHash, ledgerHash].every(x => typeof x === 'string' && /^[0-9a-f]{64}$/.test(x))) {
    throw new Error('Invalid receipt')
  }
  const now = { S: new Date().toISOString() }
  return new PutItemCommand({
    TableName: table,
    ConditionExpression: 'attribute_not_exists(id)',
    Item: {
      id: { S: randomUUID() }, owner: { S: owner }, documentHash: { S: documentHash },
      ledgerHash: { S: ledgerHash }, count: { N: String(count) },
      createdAt: now, updatedAt: now, __typename: { S: 'Receipt' },
    },
  })
}

export const handler: Schema['recordReceipt']['functionHandler'] = async event => {
  const identity = event.identity
  if (!identity || !('sub' in identity)) throw new Error('Sign in first')
  const command = receiptCommand(event.arguments, identity.sub, process.env.RECEIPT_TABLE)
  await db.send(command)
  return command.input.Item!.id!.S!
}
