import { WORDS } from '../things/kinds.ts'

const list = (text: string) => text.split(/\s+/).filter(Boolean)

/** The first part of an id of Home Assistant, that says what it is. */
const DOMAINS = new Set(list(`alarm_control_panel automation binary_sensor button calendar camera climate cover device_tracker event fan humidifier image input_boolean input_number
  input_select lawn_mower light lock media_player number person remote scene script select sensor siren sun switch todo update vacuum valve water_heater weather zone`))
export const domainOf = (text: string) => {
  const [, domain] = text.match(/^([a-z_]+)\.[a-z0-9_]+$/) ?? []
  return domain && DOMAINS.has(domain) ? domain : null
}

/** Words that say how something is, and never who or where. */
const STATE_WORDS = new Set([...Object.values(WORDS).flat() as string[], ...list(`on off yes no true false open closed opening closing locked unlocked home not_home away unknown unavailable none
  active inactive enabled disabled online offline connected disconnected running stopped paused idle standby playing complete completed finished done todo doing planned scheduled started
  pending waiting queued ready failed failure error success successful neutral skipped ok warning critical draft merged approved rejected cancelled canceled confirmed tentative blocked review backlog new
  low medium normal high urgent empty full charging discharging wet dry clear detected motion day night
  in_progress in_review to_do snack breakfast lunch dinner morning afternoon evening monday tuesday wednesday thursday friday saturday sunday`)])
/** Fields that hold one of a few words of the app. Not `state`: in Home Assistant that can also be the name of a network or place. */
const SORTS = /(^|_|[a-z])(status|type|kind|category|level|priority|mode|slot|role|condition|class|visibility|trend|severity|object|product|method)$/i
/** What stands here is from a person, also when it is a word like "Lunch". */
const NAMES = /(name|title|summary|text|description|label|message|content|subject|note|notes|comment)$/i
const UNITS = /(^|_|[a-z])units?(_of_measurement)?$/i
const isCode = (text: string) => text.length <= 30 && /^([a-z]+([_-][a-z]+)*|[A-Z]{2,}(_[A-Z]+)*)$/.test(text)

/** Whether a text is one of a few that the app knows, so that it may be remembered as it is. `parent` is the field around it. */
export const isWord = (field: string, text: string, parent = '') => !NAMES.test(field) && (
  STATE_WORDS.has(text.toLowerCase().replaceAll(/[ -]/g, '_')) || (SORTS.test(field) && isCode(text)) || ((UNITS.test(field) || UNITS.test(parent)) && text.length <= 12 && !/\s/.test(text)))

export const isIdField = (field: string) => /(^|_)(id|uid|uuid|key|hash|token|slug)$|(Id|Uid|Key|Hash|ID)$/.test(field)
export const isMomentField = (field: string) => /(^|_)(at|date|time|datetime|start|end|until|since|dt|due|sunrise|sunset|timestamp)$|(At|Date|Time|Since|Until)$/.test(field)

const isUuid = (text: string) => /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(text)
/** What sort of text it is. Never a part of the text itself, except single letters in a short code like S02E04. */
export const sortOfText = (field: string, text: string): string => {
  const domain = domainOf(text)
  if (domain) return `entity ${domain}`
  if (isUuid(text)) return 'uuid'
  if (/^data:image\//.test(text)) return 'picture'
  if (/^https?:\/\//.test(text)) return 'address'
  if (/^\/\S*$/.test(text)) return 'path'
  const [, ending] = text.match(/^[^\s@:]+\.([a-z][a-z0-9]{1,3})$/i) ?? []
  if (ending) return `file ${ending}`
  if (/^[^\s@]+@[^\s@]+\.\w+$/.test(text)) return 'mail'
  if (/^\d{1,2}:\d\d$/.test(text)) return 'time'
  if (/^#[0-9a-f]{3,8}$/i.test(text)) return 'colour'
  if (/^\+?[\d ()/-]{7,}$/.test(text)) return 'phone'
  if (/\s/.test(text)) return text.includes('\n') ? 'lines' : 'words'
  if (!/\d/.test(text) && !isIdField(field)) return 'words'
  return text.length <= 10 && /\d/.test(text) ? `code ${text.replace(/\d/g, '0').replace(/\p{L}{2,}/gu, (run) => 'a'.repeat(run.length)).replace(/[^\x21-\x7e]/g, 'a')}` : `id ${text.length}`
}

const lines = (text: string) => text.split('\n').map((one) => one.trim()).filter(Boolean)
const PEOPLE = lines('Mia\nJonas\nLena\nOskar\nFrieda\nTheo\nNora\nBen')
const SENTENCES = lines(`Bring a towel and something to drink.
  The second one is on the shelf behind the door.
  We looked at it together and it works well now.
  Please have a look before Thursday, then we can go on.
  A quiet story about two friends and a long journey home.
  Stir now and then until it is soft.
  It takes a little longer than last time.`)

/** The first that fits what is asked, what is around it and the name of the field. */
const TOPICS: readonly (readonly [RegExp, readonly string[]])[] = [
  [/(person|people|author|user|assignee|owner|organi[sz]er|attendee|creator|sender|member|contact|artist|actor|director|by)[\w ]*$/i, PEOPLE],
  [/recipe.*(step|instruction)s?$/i, lines(`Chop the onions and the garlic. Small pieces, 5 minutes.
    Heat the oil in a large pan and fry them until they are soft, about 10 minutes.
    Add the rest and stir. Low heat, 20 minutes.
    Season with salt, pepper and a little lemon.
    Let it rest with the lid on for 5 minutes.`)],
  [/(description|overview|body|message|content|comment|plot|note|notes|text|steps?|instructions?)$/i, SENTENCES],
  [/(status|state)$/i, ['New', 'Open', 'Done']],
  [/(city|place|location|address|street|station|stop|direction|destination|area|room|region|country)$/i, lines('Kitchen garden\nMarket Square\nOld Town\nRiver Street 12\nLibrary\nCentral Station\nMill Lane 4\nHarbour')],
  [/grocer|ingredient|shopping/i, lines('Oat milk\nBread\nTomatoes\nEggs\nOlive oil\nApples\nParmesan\nCoffee\nLemons\nWashing powder\nRice\nSpinach')],
  [/recipe|meal|dish|menu|food/i, lines('Mushroom risotto\nLentil soup\nPasta with lemon\nPotato pancakes\nTomato curry\nBaked fish with fennel\nPizza\nLeek quiche\nFried rice')],
  [/store|shop/i, lines('Market\nChemist\nBakery\nSupermarket\nGreengrocer')],
  [/calendar|event|appointment|meeting/i, lines('Dentist\nSwimming\nDinner with friends\nParents\' evening\nPiano\nTeam meeting\nBirthday\nCar service\nBook club\nTrain to the coast')],
  [/film|movie|episode|show|series|season|download|library|media|video/i, lines('The Long Winter\nHarbour Lights\nNorthbound\nA Small Orchestra\nThe Glass Garden\nSecond Summer\nNight Ferry\nPaper Boats')],
  [/song|track|album|music|playlist/i, lines('Blue Morning\nSlow Train\nPaper Moon\nAfter the Rain\nEverything Close\nNo Hurry')],
  [/task|todo|issue|ticket|pull|project|reminder/i, lines('Fix the search on small screens\nWrite the notes for Friday\nCall the plumber\nReview the new form\nOrder filters\nClean up old settings\nPlan the trip')],
  [/state|device|entity|friendly|light|sensor|home assistant|(^| )ha /i, lines('Hallway lamp\nWashing machine\nFront door\nLiving room\nGarden door\nDesk lamp\nHeating\nBathroom window')],
  [/news|article|feed|post/i, lines('New bridge opens in spring\nQuiet night after the storm\nTown plants a thousand trees\nTrains run every ten minutes from May')],
]
const OTHERS = lines('Blue folder\nSecond shelf\nGreen notebook\nSmall change\nLong weekend\nPaper lantern\nEarly start\nNew idea')

/** Believable words. `around` says where they stand, `letters` how long they mostly are. The same `turn` gives the same, the next one another. */
export const phrase = (around: string, letters: { least: number, most: number }, turn: number) => {
  const all = letters.least > 60 ? SENTENCES : TOPICS.find(([when]) => when.test(around))?.[1] ?? OTHERS
  const fitting = all.filter(({ length }) => length <= Math.max(letters.most * 1.3, 8))
  const from = fitting.length ? fitting : all.toSorted((a, b) => a.length - b.length).slice(0, 1)
  const more = Array.from({ length: Math.ceil(Math.min(letters.least, 600) / 45) }, (_, i) => from[(turn + i) % from.length])
  return more.length > 1 ? more.join(' ') : from[turn % from.length]
}
/** The same text, as someone writes it who does not think of the page. With a word that cannot be broken. */
export const lengthen = (text: string) => `${text} with everything that belongs to it, Donaudampfschifffahrtsgesellschaft and the other half of ${text}`
