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
  dachshund: ['Loyal Warhound', 'Hound of the Farbogs', 'Ferocious Pup'],
  wallowing: ['Quicksand', 'Mud Slick', 'Mire Boa'],
  panoramic: ['Panoptic Mirror', 'Horizon Canopy', 'Scrying Sheets'],
  lemmings: ['Pack Rat', 'Relentless Rats', 'Rat Colony'],
  appetizing: ['Savor', 'Feed the Pack', 'Peach Garden Oath'],
  blithely: ['Joyous Respite', 'Merry Bards', 'Lighthearted Unicorn'],
  saxophone: ['Musician', 'Songcrafter Mage', 'Clam Session'],
  hemisphere: ['Crystal Ball', 'Sphere of Resistance', 'Orb of Dreams'],
  canter: ['Brightfield Mustang', 'Pegasus Stampede', 'War Horse'],
  reluctance: ['Reluctant Dounguard', 'Unwilling Recruit', 'Reluctant Role Model'],
  influenza: ['Virulent Plague', 'Pestilence', 'Plague Rats'],
  settee: ['Throne of Geth', 'Throne of Bone', 'Comforting Counsel'],
  odorant: ['Stinkweed Imp', 'Stench of Evil', 'Fetid Heath'],
  crocheted: ['Weaver of Currents', 'Needle Specter', 'Tapestry Warden'],
  curriculum: ['Professor of Symbology', 'Introduction to Annihilation', 'Pop Quiz'],
  apologetic: ['Repentant Blacksmith', 'Penance', 'Remorseful Cleric'],
  Delaware: ['Declaration in Stone', 'First Response', 'Unified Front'],
  comprehensible: ['Insight', 'Telling Time', 'Clear the Mind'],
  brazier: ['Torch Fiend', 'Ember Hauler'],
  trenchant: ['Keen-Eyed Archers', 'Sharpened Pitchfork', 'Whetstone'],
  despondent: ['Misery Charm', 'Sorrow\'s Path', 'Wail of the Nim'],
  thermotaxis: ['Heat Ray', 'Thermo-Alchemist', 'Ember Swallower'],
  porpoises: ['Great Whale', 'Fathom Seer', 'Merfolk Looter'],
  inaugurate: ['Opening Ceremony', 'Rite of Passage', 'Anointed Procession'],
  chickadee: ['Thieving Magpie', 'Glen Elendra Pridemage', 'Mockingbird'],
  leprosy: ['Pestilent Spirit', 'Festering Wound', 'Putrefy'],
  asymmetric: ['Crooked Scales', 'Mirror Mockery', 'Warped Physique'],
  'shar-pei': ['Loyal Warhound', 'Ferocious Pup'],
  endothermy: ['Warmth', 'Heat Shimmer', 'Searing Spear'],
  kerosene: ['Burning Oil', 'Fireblast', 'Wildfire'],
  'éclair': ['Candy Trail', 'Treats to Share', 'Gingerbread Brute'],
  Pennsylvania: ['Keystone Crusader', 'Coal Stoker', "Steelshaper's Gift"],
  irascibility: ['Fit of Rage', 'Ill-Tempered Cyclops', 'Rage Weaver'],
  ampulla: ['Vial of Poison', 'Elixir of Immortality', 'Bottled Cloud'],
  'a cappella': ['Siren Song Lyre', 'Chorus of the Conclave', 'Choir of Azor'],
  sensilla: ['Sensory Deprivation', 'Keen Sense', "Mind's Eye"],
  Amharic: ['Tome Scour', 'Ancient Tomb', 'Sage of Hours'],
  Gloucester: ['Cathedral of War', 'Knight of the White Orchid', 'Castle'],
  Presbyterian: ["Faith's Fetters", 'Pious Evangel', 'Sanctum Spirit'],
  prosciutto: ['Feed the Pack', 'Boartusk Liege', 'Rabid Boar'],
  'Sierra Leone': ['Diamond Mare', 'Diamond Faerie', 'Diamond Kaleidoscope'],
  vibrissae: ['Whiskervale Forerunner', 'Whiskerwill', 'Savannah Lions'],
  trichobothria: ['Giant Spider', 'Spidersilk Net', 'Web'],
  Bildungsroman: ['Tolarian Academy', 'Apprentice Wizard', 'Student of Elements'],
  Cappadocia: ['Cavern of Souls', 'Cave of Temptation', 'Hidden Cataract'],
  tally: ['Counterbalance', 'Tablet of the Guilds', 'Ledger Shredder'],
  pint: ['Tavern Swindler', 'Tavern Scoundrel', 'Fabled Passage'],
  yikes: ['Frightful Delusion', 'Panic', 'Startle'],
  bedding: ['Sleep', "Sleeper's Robe", 'Dream Fracture'],
  outspoken: ['Brash Taunter', 'Taunting Elf', 'Public Speaker'],
  smooch: ['Kiss of the Amesha', 'Lovestruck Beast', 'Embrace the Unknown'],
  Tuesday: ['Day of Judgment', "Day's Undoing", 'Daybreak Ranger'],
  geezer: ['Old Man of the Sea', 'Wizened Cenn', 'Elder Land Wurm'],
  turnip: ['Eastfarthing Farmer', 'Farmer Cotton', 'Harvest Hand'],
  custard: ['Gingerbread Brute', 'Sweet Oblivion', 'Sugar Coat'],
  cartoonish: ['Goblin Tinkerer', 'Mischievous Quanar', 'Whimsy'],
  vamoose: ['Run Away Together', 'Escape Velocity', 'Fleeting Flight'],
  quibble: ['Parley', 'Truce', 'Provoke'],
  italics: ['Inkwell Leviathan', 'Ink-Eyes, Servant of Oni', 'Scribe of the Mindful'],
  bambino: ['Dragon Whelp', 'Fledgling Griffin', 'Young Wolf'],
  perfunctory: ['Idle Thoughts', 'Careless Celebrant', 'Lazotep Behemoth'],
  impressionable: ['Persuasion', 'Control Magic', 'Mind Bend'],
  uncouth: ['Rowdy Crew', 'Rubblebelt Maaka', 'Goblin Rabblemaster'],
  scaffolding: ['Tower of Calamities', "Builder's Bane"],
  radium: ['Radstorm', 'Rad Rat', 'Glowing One'],
  vinyl: ['Rhythm of the Wild', 'Song of Freyalise', 'Chorus of Might'],
  gelato: ['Icy Blast', 'Chill', 'Candy Trail'],
  mariachi: ['Songcrafter Mage', 'Musician', 'Chorus of the Conclave'],
  bishopric: ['Archpriest of Iroas', 'Cathedral of War', 'High Priest of Penance'],
  chimichurri: ['Peppersmoke', 'Wild Growth', 'Savor'],
}

const BAD_LAYOUT = ['token', 'double_faced_token', 'emblem', 'art_series', 'planar', 'scheme', 'vanguard']
const playable = (c) =>
  !BAD_LAYOUT.includes(c.layout) && !['memorabilia', 'token', 'funny'].includes(c.set_type) && !/\b(Token|Card)\b/.test(c.type_line ?? '') && !c.oversized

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

async function search(q) {
  for (let attempt = 1; attempt <= 6; attempt++) {
    await sleep(900 * attempt)
    const res = await fetch(
      `https://api.scryfall.com/cards/search?q=${encodeURIComponent(`${q} game:paper -is:funny -border:silver`)}&unique=cards&order=edhrec`,
      { headers: { 'User-Agent': 'SpellingSlides/1.0', Accept: 'application/json' } },
    )
    if (res.status === 429) continue
    return res.ok ? (await res.json()).data.slice(0, 12) : []
  }
  return []
}

const path = new URL('../src/lib/words.json', import.meta.url)
const words = JSON.parse(await readFile(path, 'utf8'))

for (const w of words) {
  if (w.cards?.length) continue
  const candidates = THEMED[w.word]
  if (!candidates) {
    console.warn(`!! no candidates for ${w.word}`)
    continue
  }
  w.cards = []
  for (const name of candidates) {
    if (w.cards.length >= 3) break
    if (name.startsWith('art:')) {
      for (const c of await search(name)) {
        const f = c.image_uris ? c : c.card_faces?.find((x) => x.image_uris)
        if (w.cards.length < 3 && f?.image_uris && playable(c) && !w.cards.some((x) => x.card.name === c.name))
          w.cards.push({ match: 'theme', card: { name: c.name, set: c.set_name, image: f.image_uris.normal, layout: c.layout, setType: c.set_type } })
      }
      continue
    }
    const c = await named(name)
    const f = c?.image_uris ? c : c?.card_faces?.find((x) => x.image_uris)
    if (f?.image_uris && playable(c)) {
      w.cards.push({ match: 'theme', card: { name: c.name, set: c.set_name, image: f.image_uris.normal, layout: c.layout, setType: c.set_type } })
    }
  }
  console.log(w.word.padEnd(14), w.cards.map((x) => x.card.name).join(' | ') || '-- NOT FOUND')
}

await writeFile(path, JSON.stringify(words, null, 2))
