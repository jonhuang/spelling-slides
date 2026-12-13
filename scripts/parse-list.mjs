// Parses ../../list.txt into scripts/list.json: one entry per word with grade, accepted
// spellings, part of speech, definition and a blanked example sentence.
import { readFile, writeFile } from 'node:fs/promises'

const GRADES = { Fifth: 5, Sixth: 6, Seventh: 7, Eighth: 8 }
const POS = /^(geographical entry|plural noun|proper noun|noun phrase|noun or adjective|noun or verb|adjective or adverb|verb phrase|noun|verb|adjective|adverb|interjection|preposition|conjunction|pronoun|abbreviation|combining form)$/

const raw = (await readFile(new URL('../../list.txt', import.meta.url), 'utf8')).replace(/\r/g, '')
const rawLines = raw.split('\n').map((l) => l.replace(/[^\x09\x20-\x7E‘-”À-ɏ]/g, '').replace(/\s+$/, ''))

// Grade of each line, from the nearest preceding "Nth Grade" header.
let grade = 0
const gradeAt = rawLines.map((l) => {
  const m = l.trim().match(/^(Fifth|Sixth|Seventh|Eighth) Grade$/)
  if (m) grade = GRADES[m[1]]
  if (/additional \(unstudied\) words/.test(l)) grade = 'U'
  return grade
})

const starts = []
rawLines.forEach((l, i) => {
  if (/^\d{3}\./.test(l)) starts.push(i)
})

const esc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
const norm = (l) => l.replace(/\s+/g, ' ').trim()
const noise = (l) => !l || /^page \d+$/i.test(l) || /^(Fifth|Sixth|Seventh|Eighth) Grade$/.test(l) || /Classroom Competition List$/.test(l)
const firstCell = (l) => l.trim().split(/ {2,}/)[0].trim()

const splitSentences = (t) =>
  t.split(/(?<![A-Z]\.)(?<!\b(?:Mrs|Mr|Ms|Dr)\.)(?<=[.!?”"])\s+(?=[A-Z“"])/)

function singular(w) {
  if (/ies$/.test(w)) return w.slice(0, -3) + 'y'
  if (/(s|x|ch|sh)es$/.test(w)) return w.slice(0, -2)
  if (/s$/.test(w)) return w.slice(0, -1)
  return w
}

function blankRegex(variants) {
  const stems = new Set()
  for (const w of variants.map((s) => s.toLowerCase())) {
    stems.add(w)
    if (w.endsWith('e')) stems.add(w.slice(0, -1))
    if (w.endsWith('y')) stems.add(w.slice(0, -1))
  }
  const alt = [...stems].sort((a, b) => b.length - a.length).map(esc).join('|')
  return new RegExp(`(?<![\\p{L}\\p{N}])(?:${alt})(?:ies|ied|ing|ed|es|s|d|e|y)?(?![\\p{L}\\p{N}])`, 'giu')
}

const out = []
for (let k = 0; k < starts.length; k++) {
  const i = starts[k]
  const end = k + 1 < starts.length ? starts[k + 1] : rawLines.length
  const n = Number(rawLines[i].slice(0, 3))
  const lines = rawLines.slice(i, end)
  const first = lines[0].replace(/^\d{3}\.\s*/, '')

  // Skip the instruction paragraphs read to the speller; what follows is the word line.
  lines[0] = first
  let p = 0
  let multi = false
  for (;;) {
    const l = lines[p] ?? ''
    if (/^Say to the speller/.test(l)) {
      while (!/part of speech and definition\.$|Your word is/.test(lines[p])) p++
      p++
    } else if (/^The following word has more than one/.test(l)) {
      while (!/^correct\. The speller only needs/.test(lines[p])) p++
      p++
      multi = true
    } else if (/^The speller should not be disqualified/.test(l)) {
      while (!/correct order\.$/.test(lines[p])) p++
      p++
    } else break
  }
  let word
  let accept
  let bodyStart = p
  if (multi) {
    word = lines[p].trim().replace(/ or$/, '')
    const alt = firstCell(lines.slice(p + 1).find((l) => l.trim()))
    accept = [word, alt]
    bodyStart = p + 1
  } else {
    word = firstCell(lines[p])
  }
  accept ??= [word]

  const body = lines.slice(bodyStart + 1).map(norm).filter((l) => !noise(l))
  const posIdx = body.findIndex((l) => POS.test(l))
  if (posIdx < 0) {
    console.warn(`!! no POS for ${n} ${word}`)
    continue
  }

  // Drop bracketed notes (may span lines).
  const kept = []
  let inBracket = false
  for (const l of body.slice(posIdx + 1)) {
    if (l.startsWith('[')) inBracket = true
    if (!inBracket) kept.push(l)
    if (inBracket && l.includes(']')) inBracket = false
  }

  const pos = body[posIdx] === 'geographical entry' ? 'proper noun' : body[posIdx]
  const forms = [...accept]
  if (pos === 'plural noun') forms.push(...accept.map(singular))
  const uniqueForms = [...new Set(forms)]

  const sentences = splitSentences(kept.join(' ').trim())
  const re = blankRegex(uniqueForms)
  let sIdx = sentences.findIndex((s) => new RegExp(re.source, 'iu').test(s))
  if (sIdx < 0 && sentences.length > 1) sIdx = 1 // example sentence doesn't use the word
  // The definition never contains the word; the example always does.
  const definition = (sIdx > 0 ? sentences.slice(0, sIdx) : sentences.slice(0, 1)).join(' ')
  const exampleFull = sIdx >= 0 ? sentences.slice(sIdx).join(' ') : ''

  out.push({
    n,
    word,
    grade: gradeAt[i],
    accept,
    forms: uniqueForms,
    pos,
    definition,
    example: exampleFull.replace(re, '_____'),
    exampleFull,
  })
}

await writeFile(new URL('./list.json', import.meta.url), JSON.stringify(out, null, 2))
const byGrade = {}
for (const w of out) byGrade[w.grade] = (byGrade[w.grade] ?? 0) + 1
console.log(`Parsed ${out.length} words`, byGrade)
