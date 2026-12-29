import { toJsonSchema } from '@valibot/to-json-schema'
import * as v from 'valibot'

/** For the command, that has no packages of its own. */
export * as v from 'valibot'

/** What comes from outside is described by a schema, and read here, once, at the border. */
type Any = v.GenericSchema
type ObjectSchema = Any & { entries: Readonly<Record<string, Any>> }

const isObject = (schema: Any): schema is ObjectSchema => 'entries' in schema
/** What has the names, also when something comes before it in a `pipe`. */
const namedOf = (schema: Any): Any => ('pipe' in schema ? (schema.pipe as Any[]).find((one) => 'entries' in one) ?? schema : schema)
const pathOf = (issue: v.BaseIssue<unknown>) => (issue.path ?? []).map(({ key }) => (typeof key === 'number' ? `[${key}]` : String(key))).join('.').replaceAll('.[', '[')
/** What a schema says about itself, also through `optional`. */
export const about = (schema: Any): string => v.getDescription(schema as never) ?? ('wrapped' in schema ? about(schema.wrapped as Any) : '')
/** Whether one can leave it out. */
export const canMiss = (schema: Any) => schema.type === 'optional' || schema.type === 'exact_optional'
/** What is in an `optional`. */
export const inside = (schema: Any): Any => ('wrapped' in schema ? inside(schema.wrapped as Any) : schema)

/** The schema of a field, however deep. */
const schemaAt = (whole: Any, [key, ...rest]: readonly unknown[]): Any | null => {
  const schema = namedOf(whole)
  if (key === undefined) return schema
  const next = isObject(schema) ? schema.entries[String(key)] : 'item' in schema ? schema.item as Any : null
  return next && schemaAt(inside(next), rest)
}

/** What valibot expects, as people call it. */
const KINDS: Readonly<Record<string, string>> = { string: 'a text', number: 'a number', boolean: 'true or false', Array: 'a list', Object: 'a list with names, like { "name": ... }', integer: 'a whole number' }

/** The first thing that is wrong, in a sentence for a person. A schema that has a sentence of its own says that. */
const sentence = (whole: Any, issue: v.BaseIssue<unknown>): string => {
  const schema = namedOf(whole)
  const [path, entries] = [pathOf(issue), isObject(schema) ? schema.entries : {}]
  if (issue.type === 'strict_object' && issue.expected === 'never') return `There is no "${path}" here, only: ${Object.keys(entries).join(', ') || 'nothing'}.`
  const missing = Object(schemaAt(whole, (issue.path ?? []).map(({ key }) => key))).message
  if (issue.received === 'undefined' && typeof missing === 'string') return missing
  if (issue.expected && issue.received === 'undefined') return [`Give "${path}"`, Object.hasOwn(entries, path) && about(entries[path])].filter(Boolean).join(': ')
  // The words of valibot are for programmers, those of our schemas are not.
  if (!issue.message.startsWith('Invalid ')) return path.includes('.') ? `${issue.message} That is at "${path}".` : issue.message
  if (issue.kind === 'schema' && ['picklist', 'literal', 'union'].includes(issue.type)) return `"${path}" must be one of: ${String(issue.expected).replace(/^\(|\)$/g, '').replaceAll(' | ', ', ').replaceAll('"', '')}.`
  const [first] = path.split(/[.[]/)
  const expected = String(issue.expected)
  const is = `"${path}" must be ${KINDS[expected] ?? expected}.`
  return first !== path && Object.hasOwn(entries, first) ? `${is} ${about(entries[first])}`.trim() : is
}

/** For who reads JSON Schema: agents over MCP, and editors. */
export const jsonSchemaOf = (schema: Any) => {
  const { $schema: _, ...rest } = toJsonSchema(schema)
  return rest
}

/** Names with anything, as people have them in files: what is no such list has no names, and nothing is taken out. */
export const LOOSELY = v.pipe(v.unknown(), v.transform((value): Readonly<Record<string, unknown>> => Object(value)))

/** For the files that Aplat writes itself: of all that is in one only what fits, as it is there. So one mistake never takes the rest along. */
export const eachOf = <const S extends Any>(schema: S, value: unknown): Readonly<Record<string, v.InferInput<S>>> => Object.fromEntries(Object.entries(Object(value)).filter(([, one]) => v.is(schema, one))) as Record<string, v.InferInput<S>>
/** The same one level deeper. */
export const eachInEach = <const S extends Any>(schema: S, value: unknown) => Object.fromEntries(Object.entries(Object(value)).map(([name, one]) => [name, eachOf(schema, one)]))
/** The same for a list. */
export const listOf = <const S extends Any>(schema: S, value: unknown): readonly v.InferInput<S>[] => (Array.isArray(value) ? value.filter((one) => v.is(schema, one)) : [])

/** Any JSON with names in it. */
export const NAMED = v.record(v.string(), v.unknown())

/**
 * A field in the answer of an app that we can do without: null when it is not there, or is something else than we know. An app gets new versions
 * without us, so only what a page cannot be without may stop it, and a field that nobody here knows is always passed over.
 */
export const maybe = <const S extends Any>(schema: S) => v.optional(v.fallback(v.nullable(schema), null), null)

/** A list in the answer of an app, without the rows that are something else than we know. */
export const whatFits = <const S extends Any>(schema: S) => v.pipe(v.array(v.unknown()), v.transform((rows) => rows.flatMap((one): v.InferOutput<S>[] => { const told = v.safeParse(schema, one); return told.success ? [told.output] : [] })))

/** The value as its schema says. Fails with what is wrong, or with `says` when that is of no use to a person, as in the answer of an app. */
export const read = <const S extends Any>(schema: S, value: unknown, says?: string): v.InferOutput<S> => {
  const told = v.safeParse(schema, value)
  if (told.success) return told.output
  throw new Error(says ?? sentence(schema, told.issues[0]))
}
/** The same for a text that has to be JSON. */
export const readJson = <const S extends Any>(schema: S, text: string, says?: string): v.InferOutput<S> => {
  const value = (() => {
    try {
      return JSON.parse(text)
    } catch {
      throw new Error(says ?? 'This is not valid JSON.')
    }
  })()
  return read(schema, value, says)
}
/** The same, and `other` for a text that cannot be read. */
export function readOr<const S extends Any>(schema: S, text: string, other: v.InferOutput<S>): v.InferOutput<S>
export function readOr<const S extends Any, T>(schema: S, text: string, other: T): v.InferOutput<S> | T
export function readOr(schema: Any, text: string, other: unknown) {
  try {
    return readJson(schema, text)
  } catch {
    return other
  }
}
