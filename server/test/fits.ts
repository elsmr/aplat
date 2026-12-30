import assert from 'node:assert/strict'
import * as v from 'valibot'
import { SEEN, THING } from '@elsmr/aplat-kit'
import type { News } from '../src/things/connection.ts'

const allFit = (schema: v.GenericSchema, things: object) => { for (const [id, thing] of Object.entries(things)) assert.deepEqual(v.parse(schema, thing), thing, id) }
/** Gives back what a connection said, when it is all as the schema of the kit says, with nothing that it does not know. */
export const said = (news: News) => { allFit(THING, news.things); return news }
/** The same for what a page gets. */
export const seen = <T extends object>(things: T) => { allFit(SEEN, things); return things }
