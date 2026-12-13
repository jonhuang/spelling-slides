import { readFile, writeFile } from 'node:fs/promises'

// Words with no literal card: first candidate that resolves wins, with a note on the theme.
const THEMED = {
  Japanese: ['Isamaru, Hound of Konda', 'Eiganjo, Seat of the Empire', 'Konda, Lord of Eiganjo'],
  bifocals: ['Glasses of Urza', 'Lens of Clarity', 'Farsight Mask'],
  geologist: ['Geological Appraiser', 'Tectonic Edge', 'Geode Rager'],
  chimpanzees: ['Simian Spirit Guide', 'Gorilla Chieftain', 'Gorilla Shaman'],
  monorail: ['Renegade Freighter', "Cultivator's Caravan", 'Skysovereign, Consul Flagship'],
  alphabetical: ['Index', 'Scroll Rack', 'Elvish Archivist'],
  Oregon: ['Sylvan Ranger', 'Elvish Pioneer', 'Treetop Village'],
  calico: ["Ajani's Pridemate", 'Savannah Lions', 'Pouncing Cheetah'],
  cartridge: ['Powder Keg', 'Goblin Cannon', 'Shrapnel Blast'],
  tortillas: ['Bake into a Pie', 'Gingerbread Cabin', 'Feasting Troll King'],
  convertible: ["Smuggler's Copter", 'Brightfield Glider', 'Aethersphere Harvester'],
  hypothermia: ['Frost Bite', 'Deep Freeze', 'Frozen Solid'],
  megahertz: ['Static Orb', 'Galvanic Blast', 'Electrostatic Field'],
  arthritis: ['Crippling Fatigue', 'Crippling Chill', 'Weakness'],
  pentathlete: ['Arena Athlete', 'Hero of Iroas', 'Goblin Gladiator'],
  fascism: ['Propaganda', 'Authority of the Consuls', 'Oppressive Rays'],
  piteously: ['Mournful Zombie', 'Weeping Angel', 'Wail of the Nim'],
  elliptical: ['Orbital Plunge', 'Comet Storm', 'Celestial Colonnade'],
}

const BAD_LAYOUT = ['token', 'double_faced_token', 'emblem', 'art_series', 'planar', 'scheme', 'vanguard']
const playable = (c) =>
  !BAD_LAYOUT.includes(c.layout) && !['memorabilia', 'token'].includes(c.set_type) && !/\b(Token|Card)\b/.test(c.type_line ?? '') && !c.oversized

const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

async function named(name) {
  for (let attempt = 1; attempt <= 6; attempt++) {
    await sleep(900 * attempt)
    const res = await fetch(`https://api.scryfall.com/cards/named?fuzzy=${encodeURIComponent(name)}`, {
      headers: { 'User-Agent': 'SpellingSlides/1.0', Accept: 'application/json' },
    })
    if (res.status === 429) continue
    if (!res.ok) return null
    return res.json()
  }
  return null
}

const path = new URL('../src/lib/words.json', import.meta.url)
const words = JSON.parse(await readFile(path, 'utf8'))

for (const w of words) {
  if (w.cards?.length && !w.cards.every((c) => c.match === 'theme')) continue
  const candidates = THEMED[w.word]
  if (!candidates) throw new Error(`no candidates for ${w.word}`)
  w.cards = []
  for (const name of candidates) {
    const c = await named(name)
    const f = c?.image_uris ? c : c?.card_faces?.find((x) => x.image_uris)
    if (f?.image_uris && playable(c)) {
      w.cards.push({ match: 'theme', card: { name: c.name, set: c.set_name, image: f.image_uris.normal, layout: c.layout, setType: c.set_type } })
    }
  }
  console.log(w.word.padEnd(14), w.cards.map((x) => x.card.name).join(' | ') || '-- NOT FOUND')
}

await writeFile(path, JSON.stringify(words, null, 2))
