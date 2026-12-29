/** What a list has under this name, and never what each object in JavaScript has, like `constructor`: names come from pages. */
export const own = (all, name) => (Object.hasOwn(Object(all), name) ? all[name] : undefined)
