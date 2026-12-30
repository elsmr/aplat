/** Where a dashboard from others is from. Also for a browser, so nothing of Node is here. */
import * as v from 'valibot'

const MAYBE = v.optional(v.nullable(v.string()))
/** A public repository of someone else, and the commit that was taken. `folder` is "" for the repository itself. `version` is the tag, null or left out without one. `branch` is there when somebody chose another than the main one, or one commit. `tree` is what git calls the contents of the folder. */
export const ORIGIN = v.looseObject({ address: v.string(), folder: v.string(), commit: v.string(), version: MAYBE, branch: MAYBE, tree: v.optional(v.string()) })
export type Origin = v.InferOutput<v.ObjectSchema<typeof ORIGIN.entries, undefined>>
/** A version of a dashboard in its repository. `version` is null for the newest commit of one without tags. */
export type Release = { version: string | null, commit: string }
/** A repository or zip with several dashboards. One of its `folders` has to be chosen, by its `folder`. */
export type Several = { address: string, folders: readonly { folder: string, name: string, about: string }[] }
