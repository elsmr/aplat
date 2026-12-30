import assert from 'node:assert/strict'
import { test } from 'node:test'
import * as v from 'valibot'
import { devices, known } from '../devices.ts'
import { DEVICE, EMULATED } from '../schema.ts'

test('each device is as the schema says, with nothing that it does not know', () => {
  for (const [name, device] of Object.entries(devices)) assert.deepEqual(v.parse(Object.hasOwn(known, name) ? EMULATED : DEVICE, device), device, name)
})
