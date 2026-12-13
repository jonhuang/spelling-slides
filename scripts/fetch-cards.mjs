import { writeFile, mkdir } from 'node:fs/promises'

const WORDS = {
  5: ['Halloween', 'compromise', 'Japanese', 'bifocals', 'chisel', 'geologist', 'organism', 'atmosphere', 'truant', 'helium', 'chimpanzees', 'annoyance', 'concentrate', 'territory', 'albino', 'monorail', 'indigo', 'alphabetical', 'Oregon', 'prejudice', 'calico', 'cartridge', 'tortillas', 'fertilizer', 'synthetic'],
  6: ['sorceress', 'salamanders', 'singularity', 'convertible', 'battalion', 'initiation', 'perimeter', 'materialize', 'meticulous', 'hypothermia', 'megahertz', 'arthritis', 'insurrection', 'pentathlete', 'fascism', 'predecessor', 'reservoir', 'conscious', 'carrion', 'piteously', 'elliptical'],
}

// Extra spellings to search for when the spelled word is a plural or has a variant.
const ALT = {
  chimpanzees: ['chimpanzee'],
  salamanders: ['salamander'],
  bifocals: ['bifocal'],
  tortillas: ['tortilla'],
  materialize: ['materialise', 'materialized', 'materializes'],
  fertilizer: ['fertiliser'],
  calico: ['calicos'],
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
const esc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')

async function scry(q, unique = 'cards') {
  const url = `https://api.scryfall.com/cards/search?q=${encodeURIComponent(q)}&unique=${unique}&order=edhrec`
  let res
  for (let attempt = 0; attempt < 6; attempt++) {
    await sleep(1000 * (attempt + 1))
    res = await fetch(url, { headers: { 'User-Agent': 'SpellingSlides/1.0', Accept: 'application/json' } })
    if (res.status !== 429) break
  }
  if (res.status === 404) return []
  if (!res.ok) throw new Error(`${res.status} for ${q}`)
  return (await res.json()).data
}

function faces(card) {
  return card.card_faces ?? [card]
}

function imageOf(card) {
  const f = card.image_uris ? card : card.card_faces?.find((x) => x.image_uris)
  return f?.image_uris?.normal ?? null
}

function wordRegex(forms) {
  return new RegExp(`\\b(${forms.map(esc).join('|')})(s|es)?\\b`, 'i')
}

function extract(card, field, re) {
  for (const f of faces(card)) {
    const t = f[field]
    if (t && re.test(t)) return t
  }
  return null
}

async function findCards(word, max = 3) {
  const forms = [word, ...(ALT[word.toLowerCase()] ?? [])]
  const re = wordRegex(forms)
  const alt = forms.map(esc).join('|')
  const base = 'game:paper -is:funny -border:silver -st:memorabilia -st:token -t:token -t:card -is:oversized -layout:token -layout:double_faced_token -layout:emblem -layout:art_series -layout:planar -layout:scheme -layout:vanguard'
  const picks = []
  const seen = new Set()
  const add = (card, where, text) => {
    const key = card.name.split(' // ')[0]
    if (picks.length >= max || seen.has(key)) return
    seen.add(key)
    picks.push({ match: where, text, card: { name: card.name, set: card.set_name, image: imageOf(card), layout: card.layout, setType: card.set_type } })
  }

  // Prefer the word in the name, then rules text, then flavor text.
  const byName = (await scry(`${base} name:/\\b(${alt})(s|es)?\\b/`)).filter((c) => imageOf(c) && re.test(c.name))
  byName.sort((a, b) => a.name.length - b.name.length)
  for (const c of byName) add(c, 'name', c.name)

  if (picks.length < max) {
    const byText = (await scry(`${base} o:/\\b(${alt})(s|es)?\\b/`)).filter((c) => imageOf(c) && extract(c, 'oracle_text', re))
    for (const c of byText) add(c, 'text', extract(c, 'oracle_text', re))
  }

  if (picks.length < max) {
    const byFlavor = (await scry(`${base} ft:/\\b(${alt})(s|es)?\\b/`, 'prints')).filter((c) => imageOf(c) && extract(c, 'flavor_text', re))
    for (const c of byFlavor) add(c, 'flavor', extract(c, 'flavor_text', re))
  }

  return picks
}

const out = []
for (const [grade, words] of Object.entries(WORDS)) {
  for (const word of words) {
    const forms = [word, ...(ALT[word.toLowerCase()] ?? [])]
    const cards = await findCards(word)
    console.log(`${word.padEnd(14)} ${cards.map((c) => `${c.match}:${c.card.name}`).join(' | ') || '-- none'}`)
    out.push({ word, grade: Number(grade), forms, cards })
  }
}

await mkdir(new URL('../src/lib/', import.meta.url), { recursive: true })
await writeFile(new URL('../src/lib/words.json', import.meta.url), JSON.stringify(out, null, 2))
console.log(`\nWrote ${out.length} words, ${out.filter((w) => w.cards.length).length} with cards`)
