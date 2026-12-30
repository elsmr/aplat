/** How a version is written for a person who looks at it. */

/** The build time stands at the end of a version, and the screen refuses what is not newer. */
export const builtAt = (version: string) => version.match(/\d{4}-\d\d-\d\d \d\d:\d\d$/)?.[0] ?? ''
/** The day that it was built, like "26 December", which says more than a commit. */
export const versionOf = (version: string) => (builtAt(version) ? new Date(builtAt(version).replace(' ', 'T')).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', ...(builtAt(version).startsWith(String(new Date().getFullYear())) ? {} : { year: 'numeric' }) }) : version)
