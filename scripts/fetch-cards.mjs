import { readFile, writeFile, mkdir } from 'node:fs/promises'

const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
const esc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
// Same, but for Scryfall's regex syntax, where a literal space must be written \s.
const escScry = (s) => esc(s).replace(/ /g, '\\s')

async function scry(q, unique = 'cards') {
  const url = `https://api.scryfall.com/cards/search?q=${encodeURIComponent(q)}&unique=${unique}&order=edhrec`
  let res
  for (let attempt = 0; attempt < 6; attempt++) {
    await sleep(1000 * (attempt + 1))
    res = await fetch(url, { headers: { 'User-Agent': 'SpellingSlides/1.0', Accept: 'application/json' } })
    if (res.status !== 429) break
  }
  if (res.status === 404 || res.status === 400) return []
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

async function findCards(forms, max = 3) {
  const re = wordRegex(forms)
  const alt = forms.map(escScry).join('|')
  const base = 'game:paper -is:funny -border:silver -st:memorabilia -st:funny -st:token -t:token -t:card -is:oversized -layout:token -layout:double_faced_token -layout:emblem -layout:art_series -layout:planar -layout:scheme -layout:vanguard'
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

const entries = JSON.parse(await readFile(new URL('./list.json', import.meta.url), 'utf8'))
const outPath = new URL('../src/lib/words.json', import.meta.url)
const existing = await readFile(outPath, 'utf8').then(JSON.parse, () => [])
const known = new Map(existing.map((w) => [w.word, w.cards ?? []]))

await mkdir(new URL('../src/lib/', import.meta.url), { recursive: true })
const out = []
for (const entry of entries) {
  let cards = known.get(entry.word)
  if (!cards?.length) {
    cards = await findCards(entry.forms)
    console.log(`${entry.word.padEnd(16)} ${cards.map((c) => `${c.match}:${c.card.name}`).join(' | ') || '-- none'}`)
  }
  out.push({ ...entry, cards })
  if (out.length % 10 === 0) await writeFile(outPath, JSON.stringify(out, null, 2))
}

await writeFile(outPath, JSON.stringify(out, null, 2))
console.log(`\nWrote ${out.length} words, ${out.filter((w) => w.cards.length).length} with cards`)
