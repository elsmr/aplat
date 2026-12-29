/** The schema of a package.json for editors, made from the one that reads it. After a change there: `node server/src/dashboards/schema.ts`. */
import { writeFileSync } from 'node:fs'
import { toJsonSchema } from '@valibot/to-json-schema'
import { PACKAGE } from './dashboard.ts'

export const SCHEMA_FILE = new URL('../../../kit/package.schema.json', import.meta.url)

/** An editor marks what Aplat does not know, because most of that is a mistake. */
const inAplat = toJsonSchema(PACKAGE.entries.aplat, {
  typeMode: 'input', errorMode: 'ignore',
  overrideSchema: ({ valibotSchema, jsonSchema }) => (valibotSchema.type === 'object' ? { ...jsonSchema, additionalProperties: false } : undefined),
})
export const schemaForEditors = () => {
  const { $schema, ...aplat } = inAplat
  const { $schema: _, ...description } = toJsonSchema(PACKAGE.entries.description, { typeMode: 'input' })
  return `${JSON.stringify({
    $schema, title: 'The package.json of a dashboard for Aplat', description: 'See docs/15-packages.md. All that npm knows is still allowed.', allOf: [{ $ref: 'https://json.schemastore.org/package.json' }], required: ['aplat'], properties: { description, aplat },
  }, null, 2)}\n`
}

if (import.meta.main) writeFileSync(SCHEMA_FILE, schemaForEditors())
