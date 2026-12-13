import { readFile, writeFile } from 'node:fs/promises'

const listPath = new URL('../../list.txt', import.meta.url)
const wordsPath = new URL('../src/lib/words.json', import.meta.url)

const raw = (await readFile(listPath, 'utf8')).replace(/\r/g, '').replace(/�/g, '')
const words = JSON.parse(await readFile(wordsPath, 'utf8'))

const lines = raw.split('\n').map((l) => l.replace(/\s+/g, ' ').trim())
const starts = []
lines.forEach((l, i) => {
  const m = l.match(/^(\d{3})\./)
  if (m) starts.push({ n: Number(m[1]), i })
})

const POS = /^(plural noun|noun|verb|adjective|adverb|adjective or adverb|noun or adjective|noun or verb)$/
const esc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')

function blankRegex(word, alts = []) {
  const stems = new Set()
  for (const w of [word, ...alts].map((s) => s.toLowerCase())) {
    stems.add(w)
    if (w.endsWith('e')) stems.add(w.slice(0, -1))
    if (w.endsWith('y')) stems.add(w.slice(0, -1))
  }
  const alt = [...stems].sort((a, b) => b.length - a.length).map(esc).join('|')
  return new RegExp(`\\b(?:${alt})(?:ies|ied|ing|ed|es|s|d|e|y)?(?=\\W|$)`, 'gi')
}

const splitSentences = (t) =>
  t.split(/(?<![A-Z]\.)(?<!\b(?:Mrs|Mr|Ms|Dr)\.)(?<=[.!?”"])\s+(?=[A-Z“"])/)

const results = {}
starts.forEach(({ n, i }, k) => {
  const end = k + 1 < starts.length ? starts[k + 1].i : lines.length
  const body = lines.slice(i, end).filter((l) => l && !/^page \d+$/i.test(l) && !/^(Fifth|Sixth) Grade$/.test(l))
  const w = words[n - 101]
  if (!w) return

  const posIdx = body.findIndex((l) => POS.test(l))
  if (posIdx < 0) {
    console.warn('no POS for', n, w.word)
    return
  }
  let rest = body.slice(posIdx + 1)
  // drop bracketed notes (may span lines)
  const kept = []
  let inBracket = false
  for (const l of rest) {
    if (l.startsWith('[')) inBracket = true
    if (!inBracket) kept.push(l)
    if (inBracket && l.includes(']')) inBracket = false
  }
  const text = kept.join(' ').replace(/\s*\d{4} Classroom Competition List\s*/g, ' ').trim()
  const sentences = splitSentences(text)
  const re = blankRegex(w.word, w.forms.slice(1).concat(w.word === 'materialize' ? ['materialise'] : []))
  const sIdx = sentences.findIndex((s) => new RegExp(re.source, 'i').test(s))
  // The definition never contains the word; the example always does.
  const def = (sIdx > 0 ? sentences.slice(0, sIdx) : sentences.slice(0, 1)).join(' ')
  const ex = sIdx >= 0 ? sentences.slice(sIdx).join(' ') : ''
  results[w.word] = {
    pos: body[posIdx],
    definition: def,
    example: ex.replace(re, '_____'),
    exampleFull: ex,
  }
})

for (const w of words) {
  Object.assign(w, results[w.word] ?? {})
  const r = results[w.word]
  console.log(`${w.word} (${r?.pos})\n  DEF: ${r?.definition}\n  EX:  ${r?.example}`)
}
await writeFile(wordsPath, JSON.stringify(words, null, 2))
