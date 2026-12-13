// Generates one cached clip per word into public/audio/.
//   node scripts/make-audio.mjs                       macOS voice (VOICE env, default Samantha)
//   OPENAI_API_KEY=... node scripts/make-audio.mjs    OpenAI TTS (natural)
//   ELEVENLABS_API_KEY=... node scripts/make-audio.mjs  ElevenLabs (natural)
// Add --force to regenerate clips that already exist.
import { readFile, writeFile, mkdir, access, rm } from 'node:fs/promises'
import { execFileSync } from 'node:child_process'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const force = process.argv.includes('--force')
const words = JSON.parse(await readFile(new URL('../src/lib/words.json', import.meta.url), 'utf8'))
const outDir = new URL('../public/audio/', import.meta.url).pathname
await mkdir(outDir, { recursive: true })

const slug = (w) => w.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]/g, '')
const exists = (p) => access(p).then(() => true, () => false)

async function viaOpenAI(word) {
  const res = await fetch('https://api.openai.com/v1/audio/speech', {
    method: 'POST',
    headers: { Authorization: `Bearer ${process.env.OPENAI_API_KEY}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      model: 'gpt-4o-mini-tts',
      voice: process.env.VOICE ?? 'coral',
      input: word,
      instructions: 'You are a spelling bee pronouncer. Say the single word clearly and naturally at a calm pace.',
      response_format: 'mp3',
    }),
  })
  if (!res.ok) throw new Error(`OpenAI ${res.status}: ${await res.text()}`)
  return Buffer.from(await res.arrayBuffer())
}

async function viaElevenLabs(word) {
  const voice = process.env.VOICE ?? '21m00Tcm4TlvDq8ikWAM'
  const res = await fetch(`https://api.elevenlabs.io/v1/text-to-speech/${voice}?output_format=mp3_44100_128`, {
    method: 'POST',
    headers: { 'xi-api-key': process.env.ELEVENLABS_API_KEY, 'Content-Type': 'application/json' },
    body: JSON.stringify({ text: word, model_id: 'eleven_multilingual_v2' }),
  })
  if (!res.ok) throw new Error(`ElevenLabs ${res.status}: ${await res.text()}`)
  return Buffer.from(await res.arrayBuffer())
}

function viaSay(word, file) {
  const tmp = join(tmpdir(), `${slug(word)}.aiff`)
  execFileSync('say', ['-v', process.env.VOICE ?? 'Samantha', '-r', '130', '-o', tmp, word])
  execFileSync('afconvert', ['-f', 'm4af', '-d', 'aac', tmp, file])
  return rm(tmp)
}

const provider = process.env.OPENAI_API_KEY ? 'openai' : process.env.ELEVENLABS_API_KEY ? 'elevenlabs' : 'say'
console.log('provider:', provider)

let made = 0
for (const { word } of words) {
  const base = join(outDir, slug(word))
  if (!force && ((await exists(`${base}.mp3`)) || (await exists(`${base}.m4a`)))) continue
  // A new clip replaces any older one so the player never picks a stale file.
  await Promise.all([rm(`${base}.mp3`, { force: true }), rm(`${base}.m4a`, { force: true })])
  if (provider === 'openai') await writeFile(`${base}.mp3`, await viaOpenAI(word))
  else if (provider === 'elevenlabs') await writeFile(`${base}.mp3`, await viaElevenLabs(word))
  else await viaSay(word, `${base}.m4a`)
  made++
  console.log('made', word)
}
console.log(`${made} new, ${words.length - made} cached`)
