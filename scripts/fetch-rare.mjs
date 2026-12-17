import { readFile, writeFile } from 'node:fs/promises'

// Two bonus rare/mythic cards per 5th, 6th and 8th grade word, shown only after a first-try spelling.
const GRADES = [5, 6, 8]
const NEED = 2
const RARE = '(r:rare or r:mythic)'

// Fallbacks for words with too few literal rare/mythic matches (Scryfall card names).
const THEMED = JSON.parse(await readFile(new URL('./rare-themed.json', import.meta.url), 'utf8').catch(() => '{}'))

const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
const esc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
const escScry = (s) => esc(s).replace(/ /g, '\\s')
const base = 'game:paper -is:funny -border:silver -st:memorabilia -st:funny -st:token -t:token -t:card -is:oversized -layout:token -layout:double_faced_token -layout:emblem -layout:art_series -layout:planar -layout:scheme -layout:vanguard'

async function scry(q) {
  const url = `https://api.scryfall.com/cards/search?q=${encodeURIComponent(q)}&unique=prints&order=edhrec`
  for (let attempt = 0; attempt < 6; attempt++) {
    await sleep(1000 * (attempt + 1))
    const res = await fetch(url, { headers: { 'User-Agent': 'SpellingSlides/1.0', Accept: 'application/json' } })
    if (res.status === 429) continue
    if (res.status === 404 || res.status === 400) return []
    if (!res.ok) throw new Error(`${res.status} for ${q}`)
    return (await res.json()).data
  }
  return []
}

const faces = (c) => c.card_faces ?? [c]
const imageOf = (c) => (c.image_uris ? c : c.card_faces?.find((x) => x.image_uris))?.image_uris?.normal ?? null
const extract = (c, field, re) => faces(c).map((f) => f[field]).find((t) => t && re.test(t)) ?? null
const isRare = (c) => c.rarity === 'rare' || c.rarity === 'mythic'

const entry = (c, match, text) => ({
  match,
  bonus: true,
  rarity: c.rarity,
  text,
  card: { name: c.name, set: c.set_name, image: imageOf(c), layout: c.layout, setType: c.set_type },
})

async function findRare(forms, taken) {
  const re = new RegExp(`\\b(${forms.map(esc).join('|')})(s|es)?\\b`, 'i')
  const alt = forms.map(escScry).join('|')
  const picks = []
  const seen = new Set(taken)
  const add = (c, match, text) => {
    const key = c.name.split(' // ')[0]
    if (picks.length >= NEED || seen.has(key) || !isRare(c) || !imageOf(c)) return
    seen.add(key)
    picks.push(entry(c, match, text))
  }
  for (const c of await scry(`${base} ${RARE} name:/\\b(${alt})(s|es)?\\b/`)) if (re.test(c.name)) add(c, 'name', c.name)
  if (picks.length < NEED)
    for (const c of await scry(`${base} ${RARE} o:/\\b(${alt})(s|es)?\\b/`)) {
      const t = extract(c, 'oracle_text', re)
      if (t) add(c, 'text', t)
    }
  if (picks.length < NEED)
    for (const c of await scry(`${base} ${RARE} ft:/\\b(${alt})(s|es)?\\b/`)) {
      const t = extract(c, 'flavor_text', re)
      if (t) add(c, 'flavor', t)
    }
  return picks
}

async function findThemed(names, taken, picks) {
  const seen = new Set([...taken, ...picks.map((p) => p.card.name)])
  for (const name of names) {
    if (picks.length >= NEED) break
    if (seen.has(name)) continue
    const c = (await scry(`!"${name}" ${RARE} ${base}`))[0]
    if (c && isRare(c) && imageOf(c)) {
      seen.add(name)
      picks.push(entry(c, 'theme', null))
    }
  }
  return picks
}

const path = new URL('../src/lib/words.json', import.meta.url)
const words = JSON.parse(await readFile(path, 'utf8'))

for (const w of words) {
  if (!GRADES.includes(w.grade)) continue
  const regular = w.cards.filter((c) => !c.bonus)
  if (w.cards.filter((c) => c.bonus).length >= NEED) continue
  const taken = regular.map((c) => c.card.name.split(' // ')[0])
  let picks = await findRare(w.forms, taken)
  if (picks.length < NEED && THEMED[w.word]) picks = await findThemed(THEMED[w.word], taken, picks)
  w.cards = [...regular, ...picks]
  console.log(`${w.word.padEnd(16)} ${picks.length}/${NEED} ${picks.map((p) => `${p.match}:${p.card.name} (${p.rarity})`).join(' | ')}`)
  await writeFile(path, JSON.stringify(words, null, 2))
}
