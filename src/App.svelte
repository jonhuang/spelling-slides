<script>
  import words from './lib/words.json'
  import Report from './lib/Report.svelte'
  import { addLog } from './lib/log.js'

  const STORAGE_KEY = 'spelling-slides-done'
  const MISSED_KEY = 'spelling-slides-missed'
  const GRADES_KEY = 'spelling-slides-grades'
  const ALL_GRADES = [5, 6, 7, 8, 'U']
  const ordinal = { 5: '5th', 6: '6th', 7: '7th', 8: '8th', U: 'Unstudied' }
  const gradeLabel = (g) => (g === 'U' ? 'Unstudied' : `Grade ${g}`)

  // Lowercase letters and digits only, so accents, spaces and hyphens never count against a speller.
  const normalize = (s) =>
    s
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .toLowerCase()
      .replace(/[^a-z0-9]/g, '')
  const labels = { name: 'In the card name', text: 'In the rules text', flavor: 'In the flavor text' }

  const loadSet = (key) => {
    try {
      return new Set(JSON.parse(localStorage.getItem(key) ?? '[]'))
    } catch {
      return new Set()
    }
  }

  const loadGrades = () => {
    try {
      const g = JSON.parse(localStorage.getItem(GRADES_KEY) ?? 'null')
      const valid = Array.isArray(g) ? ALL_GRADES.filter((x) => g.includes(x)) : []
      return valid.length ? valid : [5, 6]
    } catch {
      return [5, 6]
    }
  }

  let done = $state(loadSet(STORAGE_KEY))
  // Words missed on the first pass; they get a retry round before the finish screen.
  let missed = $state(loadSet(MISSED_KEY))
  let grades = $state(loadGrades())
  let current = $state(null)
  let choice = $state(null)
  let phase = $state('quiz') // 'quiz' | 'revealed' | 'complete'
  let guess = $state('')
  let misses = $state(0)
  let tries = $state([])
  let message = $state('')
  let shake = $state(false)
  let audioBlocked = $state(false)
  let inputEl = $state()
  let view = $state(location.hash === '#/report' ? 'report' : 'quiz')

  const active = $derived(words.filter((w) => grades.includes(w.grade)))
  const total = $derived(active.length)
  const remaining = $derived(active.filter((w) => !done.has(w.word)))
  const doneCount = $derived(total - remaining.length)
  const retryList = $derived(active.filter((w) => missed.has(w.word)))
  const retrying = $derived(remaining.length === 0 && retryList.length > 0)
  const pct = $derived(Math.round((doneCount / total) * 100))
  const groups = $derived(grades.map((g) => active.filter((w) => w.grade === g)))
  const gradeCounts = Object.fromEntries(ALL_GRADES.map((g) => [g, words.filter((w) => w.grade === g).length]))

  const esc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')

  function segments(text, forms) {
    const re = new RegExp(`(?<![\\p{L}\\p{N}])(${forms.map(esc).join('|')})(?:s|es)?(?![\\p{L}\\p{N}])`, 'giu')
    const out = []
    let last = 0
    for (const m of text.matchAll(re)) {
      if (m.index > last) out.push({ t: text.slice(last, m.index), hit: false })
      out.push({ t: m[0], hit: true })
      last = m.index + m[0].length
    }
    if (last < text.length) out.push({ t: text.slice(last), hit: false })
    return out
  }

  let audio
  function speak(word) {
    audio?.pause()
    const base = `${import.meta.env.BASE_URL}audio/${normalize(word)}`
    const attempt = (exts) => {
      if (!exts.length) {
        if ('speechSynthesis' in window) speechSynthesis.speak(new SpeechSynthesisUtterance(word))
        return
      }
      const a = new Audio(`${base}.${exts[0]}`)
      audio = a
      a.addEventListener('error', () => attempt(exts.slice(1)), { once: true })
      a.play().then(
        () => (audioBlocked = false),
        (err) => {
          if (err.name === 'NotAllowedError') audioBlocked = true
        },
      )
    }
    attempt(['mp3', 'm4a'])
  }

  // Aligns a guess against the answer; letters not in the longest common subsequence are mistakes.
  function diffGuess(guess, target) {
    const a = normalize(guess)
    const b = normalize(target)
    const dp = Array.from({ length: a.length + 1 }, () => Array(b.length + 1).fill(0))
    for (let i = 1; i <= a.length; i++)
      for (let j = 1; j <= b.length; j++)
        dp[i][j] = a[i - 1] === b[j - 1] ? dp[i - 1][j - 1] + 1 : Math.max(dp[i - 1][j], dp[i][j - 1])
    const ops = []
    let i = a.length
    let j = b.length
    while (i > 0 || j > 0) {
      if (i > 0 && j > 0 && a[i - 1] === b[j - 1]) {
        ops.push({ c: a[i - 1], kind: 'ok' })
        i--
        j--
      } else if (j > 0 && (i === 0 || dp[i][j - 1] >= dp[i - 1][j])) {
        ops.push({ c: '_', kind: 'missing' })
        j--
      } else {
        ops.push({ c: a[i - 1], kind: 'extra' })
        i--
      }
    }
    return ops.reverse()
  }

  function bestDiff(guess, variants) {
    const score = (ops) => ops.filter((o) => o.kind !== 'ok').length
    return variants.map((v) => diffGuess(guess, v)).sort((x, y) => score(x) - score(y))[0]
  }

  // While typing, align the guess to the best-fitting prefix of the answer so
  // letters aren't matched against the end of the word that hasn't been typed yet.
  function liveDiff(guess, variants) {
    const score = (ops) => ops.filter((o) => o.kind !== 'ok').length
    let best = null
    for (const v of variants) {
      const t = normalize(v)
      for (let k = 0; k <= t.length; k++) {
        const ops = diffGuess(guess, t.slice(0, k))
        if (!best || score(ops) < score(best)) best = ops
      }
    }
    return best
  }

  // Bonus rare/mythic cards are only in the pool after a clean spell.
  function pickCard(w, clean) {
    const pool = clean ? w.cards : w.cards.filter((c) => !c.bonus)
    return pool[Math.floor(Math.random() * pool.length)]
  }

  function startWord(w) {
    current = w
    choice = pickCard(w, false)
    phase = 'quiz'
    guess = ''
    misses = 0
    tries = []
    message = ''
    speak(w.word)
  }

  function next() {
    const source = remaining.length ? remaining : retryList
    if (source.length === 0) {
      phase = 'complete'
      current = null
      return
    }
    const pool = source.length > 1 ? source.filter((w) => w !== current) : source
    startWord(pool[Math.floor(Math.random() * pool.length)])
  }

  function review(w) {
    current = w
    choice = pickCard(w, !missed.has(w.word))
    phase = 'revealed'
  }

  function check(e) {
    e.preventDefault()
    const typed = guess.trim()
    if (!typed) return
    const word = current.word
    if (current.accept.some((v) => normalize(v) === normalize(typed))) {
      choice = pickCard(current, misses === 0 && (!missed.has(word) || done.has(word)))
      if (!done.has(word)) {
        done = new Set([...done, word])
        localStorage.setItem(STORAGE_KEY, JSON.stringify([...done]))
      } else if (misses === 0 && missed.has(word)) {
        missed = new Set([...missed].filter((m) => m !== word))
        localStorage.setItem(MISSED_KEY, JSON.stringify([...missed]))
      }
      addLog({ word, kind: 'right', misses })
      const caps = /^[A-Z]/.test(word) && typed[0] !== typed[0].toUpperCase()
      message = caps ? 'Right! Remember the capital letter.' : ''
      phase = 'revealed'
    } else {
      addLog({ word, kind: 'wrong', guess: typed })
      if (!missed.has(word)) {
        missed = new Set([...missed, word])
        localStorage.setItem(MISSED_KEY, JSON.stringify([...missed]))
      }
      misses++
      tries.push(bestDiff(typed, current.accept))
      guess = ''
      shake = true
      setTimeout(() => (shake = false), 400)
      message = 'Not quite. Look at the red letters, then type it again.'
      speak(word)
    }
  }

  function toggleGrade(g) {
    if (grades.includes(g)) {
      if (grades.length === 1) return
      grades = grades.filter((x) => x !== g)
    } else {
      grades = ALL_GRADES.filter((x) => x === g || grades.includes(x))
    }
    localStorage.setItem(GRADES_KEY, JSON.stringify(grades))
    if (!current || !grades.includes(current.grade) || phase === 'complete') next()
  }

  function reset() {
    if (!confirm('Start over and clear all progress?')) return
    done = new Set()
    localStorage.removeItem(STORAGE_KEY)
    missed = new Set()
    localStorage.removeItem(MISSED_KEY)
    next()
  }

  $effect(() => {
    inputEl?.focus()
  })

  function onclick(e) {
    if (view !== 'quiz' || !e.target.closest?.('button')) return
    setTimeout(() => {
      if (inputEl) inputEl.focus()
      else document.activeElement?.blur()
    }, 0)
  }

  function onkey(e) {
    if (e.repeat || view !== 'quiz') return
    if (phase === 'revealed' && (e.key === 'Enter' || e.key === 'ArrowRight' || e.key === ' ')) {
      e.preventDefault()
      next()
    }
  }

  const hint = $derived(current && misses >= 2 ? current.word : '')

  // Live marking of the typed letters; letters not typed yet aren't shown as missing.
  const live = $derived.by(() => {
    if (!current || misses < 1) return []
    const ops = liveDiff(guess, current.accept)
    while (ops.length && ops.at(-1).kind === 'missing') ops.pop()
    return ops
  })

  const nextLabel = $derived(
    phase === 'revealed'
      ? remaining.length === 0 && retryList.length === 0
        ? 'Finish'
        : 'Next word'
      : 'Skip for now',
  )

  next()
</script>

<svelte:window onkeydown={onkey} {onclick} onhashchange={() => (view = location.hash === '#/report' ? 'report' : 'quiz')} />

<main>
  <header>
    <div class="progress">
      <div class="grades" role="group" aria-label="Grades to practice">
        {#each ALL_GRADES as g}
          <button
            class="chip"
            class:on={grades.includes(g)}
            aria-pressed={grades.includes(g)}
            disabled={grades.length === 1 && grades.includes(g)}
            onclick={() => toggleGrade(g)}
          >
            {ordinal[g]} <span class="n">{gradeCounts[g]}</span>
          </button>
        {/each}
      </div>
      <div class="progress-top">
        {#if retrying}
          <strong>Retry round: {retryList.length} missed {retryList.length === 1 ? 'word' : 'words'} left</strong>
          <span class="muted">Spell each one correctly to finish</span>
        {:else}
        <strong>{doneCount} of {total} words revealed</strong>
        <span class="muted">
          {#if remaining.length === 0}All done!{:else if doneCount === 0}Spell a word to reveal your first card{:else if pct >= 50}{remaining.length} to go, keep it up!{:else}{remaining.length} to go{/if}
        </span>
        {/if}
      </div>
      <div class="bar"><div class="fill" style="width: {pct}%"></div></div>
      <div class="dots">
        {#each groups as group}
          <div class="group">
            {#each group as w}
              <button
                class="dot"
                class:on={done.has(w.word) && !missed.has(w.word)}
                class:retry={done.has(w.word) && missed.has(w.word)}
                class:cur={current?.word === w.word}
                disabled={!done.has(w.word)}
                title={done.has(w.word) ? (missed.has(w.word) ? `${w.word} (spell it right once more)` : w.word) : '?'}
                onclick={() => review(w)}
                aria-label={done.has(w.word) ? w.word : 'not yet revealed'}
              ></button>
            {/each}
          </div>
        {/each}
      </div>
    </div>
    <div class="header-actions">
      <a class="ghost-link" href="#/report">Report</a>
      <button class="ghost" onclick={reset}>Reset</button>
    </div>
  </header>

  {#if view === 'report'}
    <Report />
  {:else}

  {#if phase === 'complete'}
    <section class="finish">
      <h1>You spelled all {total} words!</h1>
      <p class="muted">Every card is revealed. Go back through them any time with the dots above{#if grades.length < ALL_GRADES.length}, or turn on another grade to keep going{/if}.</p>
      <button class="primary" onclick={reset}>Play again</button>
    </section>
  {:else if current}
    {#key current.word + phase}
      <section class="slide" class:revealed={phase === 'revealed'}>
        {#if phase === 'quiz'}
          <div class="quiz">
            <p class="grade">{gradeLabel(current.grade)}</p>
            {#if retrying}<p class="retry-tag">Retry: you missed this one the first time</p>{/if}
            <button class="speaker" class:pulse={audioBlocked} onclick={() => speak(current.word)}>
              <span class="icon">&#128266;</span>
              {audioBlocked ? 'Tap to hear the word' : 'Hear it again'}
            </button>

            <div class="clue">
              <p class="def"><em>{current.pos}</em> &ndash; {current.definition}</p>
              <p class="ex">{current.example}</p>
            </div>

            <form onsubmit={check}>
              <input
                bind:this={inputEl}
                bind:value={guess}
                class:shake
                autocomplete="off"
                autocapitalize="off"
                autocorrect="off"
                spellcheck="false"
                placeholder="Type the word"
                aria-label="Type the word you heard"
              />
              <button class="primary" type="submit">Check</button>
            </form>

            {#if hint}
              <p class="hint">The word is: <span>{hint}</span> Type it to continue.</p>
            {/if}
            {#if misses > 0}
              <p class="live" aria-live="polite">
                {#each live as o}<span class={o.kind}>{o.c}</span>{/each}&nbsp;
              </p>
            {/if}
            <p class="message">{message}</p>

            {#if tries.length}
              <ul class="tries" aria-label="Your previous tries">
                {#each tries.toReversed() as t, n}
                  <li class:latest={n === 0}>
                    {#each t as o}<span class={o.kind}>{o.c}</span>{/each}
                  </li>
                {/each}
              </ul>
            {/if}
          </div>
        {:else}
          <div class="card-col">
            <div class="card">
              <img src={choice.card.image} alt={choice.card.name} />
              {#if choice.match === 'name'}<span class="name-glow"></span>{/if}
            </div>
          </div>

          <div class="text-col">
            <p class="grade">{gradeLabel(current.grade)}</p>
            <h1><span class="check">&#10003;</span> {current.word}</h1>
            {#if message}<p class="message good">{message}</p>{/if}
            <div class="clue reveal-clue after">
              <p class="def"><em>{current.pos}</em> &ndash; {current.definition}</p>
              <p class="ex">
                {#each segments(current.exampleFull, current.forms) as s}
                  {#if s.hit}<mark>{s.t}</mark>{:else}{s.t}{/if}
                {/each}
              </p>
            </div>

            {#if choice.match === 'theme'}
              <p class="match after">No Magic card uses this word. Here's one with a similar feel:</p>
              <h2 class="after">{choice.card.name}</h2>
            {:else}
              <p class="match after">{labels[choice.match]}</p>
              <h2 class="after">
                {#each segments(choice.card.name, current.forms) as s}
                  {#if s.hit}<mark>{s.t}</mark>{:else}{s.t}{/if}
                {/each}
              </h2>
              {#if choice.match !== 'name'}
                <blockquote class="after" class:flavor={choice.match === 'flavor'}>
                  {#each segments(choice.text, current.forms) as s}
                    {#if s.hit}<mark>{s.t}</mark>{:else}{s.t}{/if}
                  {/each}
                </blockquote>
              {/if}
            {/if}
            <p class="set after">{choice.card.set}</p>
            {#if choice.bonus}<p class="bonus after" class:mythic={choice.rarity === 'mythic'}>&#9733; Bonus {choice.rarity === 'mythic' ? 'mythic rare' : 'rare'} for spelling it right the first time</p>{/if}
            <button class="primary big" onclick={next}>{nextLabel} &rarr;</button>
          </div>
        {/if}
      </section>
    {/key}

    {#if phase === 'quiz'}
      <footer>
        <button class="ghost" onclick={next}>{nextLabel} &rarr;</button>
      </footer>
    {/if}
  {/if}
  {/if}
</main>

<style>
  main {
    min-height: 100vh;
    min-height: 100dvh;
    display: flex;
    flex-direction: column;
    padding: 1.5rem 2rem;
    box-sizing: border-box;
    gap: 1rem;
  }
  header {
    display: flex;
    justify-content: space-between;
    align-items: flex-start;
    gap: 1.5rem;
  }
  .progress {
    flex: 1;
    max-width: 760px;
  }
  .grades {
    display: flex;
    gap: 0.5rem;
    margin-bottom: 0.8rem;
  }
  .chip {
    padding: 0.3rem 0.9rem;
  }
  .chip .n {
    color: #6b7090;
    font-size: 0.85em;
    margin-left: 0.2rem;
  }
  .chip.on {
    background: #f5c542;
    border-color: #f5c542;
    color: #1a1a1a;
    font-weight: 600;
  }
  .chip.on .n {
    color: #5a4a10;
  }
  .chip:disabled {
    cursor: default;
  }
  .retry-tag {
    margin: 0;
    color: #ffb36b;
    background: rgba(255, 179, 107, 0.12);
    border-radius: 999px;
    padding: 0.2rem 0.9rem;
    font-size: 0.9rem;
  }
  .progress-top {
    display: flex;
    justify-content: space-between;
    align-items: baseline;
    margin-bottom: 0.4rem;
  }
  .muted {
    color: #8a8fa8;
  }
  .bar {
    height: 12px;
    background: #25283a;
    border-radius: 999px;
    overflow: hidden;
  }
  .fill {
    height: 100%;
    background: linear-gradient(90deg, #f5c542, #ff9f43);
    transition: width 0.5s ease;
  }
  .dots {
    display: flex;
    gap: 14px;
    margin-top: 0.7rem;
    flex-wrap: wrap;
  }
  .group {
    display: flex;
    flex-wrap: wrap;
    gap: 5px;
  }
  .dot {
    width: 14px;
    height: 14px;
    padding: 0;
    border: none;
    border-radius: 50%;
    background: #2a2e44;
    cursor: default;
  }
  .dot.on {
    background: #f5c542;
    cursor: pointer;
  }
  .dot.retry {
    background: #a67cff;
    cursor: pointer;
  }
  .dot.cur {
    outline: 2px solid #fff;
    outline-offset: 2px;
  }
  button {
    font: inherit;
    cursor: pointer;
    border: 1px solid #3a3f55;
    background: #1d2033;
    color: #cfd3e8;
    border-radius: 999px;
    padding: 0.5rem 1.2rem;
  }
  .header-actions {
    display: flex;
    align-items: center;
    gap: 0.8rem;
  }
  .ghost-link {
    color: #8a8fa8;
    text-decoration: none;
  }
  .ghost-link:hover {
    color: #fff;
  }
  button.ghost {
    background: transparent;
    color: #8a8fa8;
  }
  button.ghost:hover {
    color: #fff;
  }
  button.primary {
    background: #f5c542;
    border-color: #f5c542;
    color: #1a1a1a;
    font-weight: 600;
  }
  button.big {
    font-size: 1.2rem;
    padding: 0.7rem 1.8rem;
    margin-top: 1.5rem;
  }
  .slide {
    flex: 1;
    display: grid;
    grid-template-columns: 1fr;
    align-items: center;
    justify-items: center;
    animation: fade 0.25s ease;
  }
  .slide.revealed {
    grid-template-columns: minmax(280px, 488px) 1fr;
    gap: 3rem;
    justify-content: center;
  }
  @keyframes fade {
    from {
      opacity: 0;
      transform: translateY(8px);
    }
  }
  .quiz {
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 1.5rem;
    text-align: center;
  }
  .speaker {
    font-size: 1.6rem;
    padding: 1.2rem 2.4rem;
    background: #1d2033;
  }
  .speaker .icon {
    margin-right: 0.5rem;
  }
  .speaker.pulse {
    animation: pulse 1s infinite;
    border-color: #f5c542;
  }
  @keyframes pulse {
    50% {
      box-shadow: 0 0 0 10px rgba(245, 197, 66, 0.2);
    }
  }
  form {
    display: flex;
    gap: 0.7rem;
  }
  input {
    font: inherit;
    font-size: 2rem;
    width: 14ch;
    padding: 0.5rem 1rem;
    border-radius: 12px;
    border: 2px solid #3a3f55;
    background: #1a1d2e;
    color: #fff;
    text-align: center;
  }
  input:focus {
    outline: none;
    border-color: #f5c542;
  }
  input.shake {
    animation: shake 0.4s;
    border-color: #ff6b6b;
  }
  @keyframes shake {
    25% {
      transform: translateX(-8px);
    }
    75% {
      transform: translateX(8px);
    }
  }
  .clue {
    max-width: 640px;
    text-align: left;
    background: #1a1d2e;
    border-left: 4px solid #f5c542;
    border-radius: 8px;
    padding: 0.8rem 1.2rem;
  }
  .clue p {
    margin: 0;
  }
  .clue .def {
    color: #cfd3e8;
  }
  .clue .def em {
    color: #f5c542;
  }
  .clue .ex {
    margin-top: 0.5rem;
    font-size: 1.15rem;
    line-height: 1.5;
  }
  .reveal-clue {
    margin-bottom: 1.5rem;
  }
  .tries {
    list-style: none;
    margin: 0;
    padding: 0;
    display: flex;
    flex-direction: column;
    gap: 0.4rem;
    font-family: ui-monospace, monospace;
    font-size: 1.6rem;
    letter-spacing: 0.08em;
  }
  .tries li {
    opacity: 0.55;
  }
  .tries li.latest {
    opacity: 1;
  }
  .live {
    margin: 0;
    font-family: ui-monospace, monospace;
    font-size: 2rem;
    letter-spacing: 0.08em;
  }
  .live .ok {
    color: #7bdc8e;
  }
  .tries .ok {
    color: #cfd3e8;
  }
  .live .extra,
  .live .missing,
  .tries .extra,
  .tries .missing {
    color: #ff6b6b;
    background: rgba(255, 107, 107, 0.18);
    border-radius: 4px;
    font-weight: 700;
  }
  .live .extra,
  .tries .extra {
    text-decoration: line-through;
  }
  .hint {
    margin: 0;
    color: #8a8fa8;
  }
  .hint span {
    color: #f5c542;
    font-size: 1.6rem;
    letter-spacing: 0.1em;
    font-family: ui-monospace, monospace;
  }
  .message {
    margin: 0;
    min-height: 1.5rem;
    color: #ff9f9f;
  }
  .message.good {
    color: #7bdc8e;
    min-height: 0;
    margin-bottom: 1rem;
  }
  .card {
    position: relative;
    display: block;
    border-radius: 4.5% / 3.2%;
    box-shadow: 0 12px 40px rgba(0, 0, 0, 0.6);
    line-height: 0;
    animation: flip 0.6s ease;
  }
  @keyframes flip {
    from {
      transform: rotateY(90deg) scale(0.9);
      opacity: 0;
    }
  }
  .card img {
    width: 100%;
    border-radius: inherit;
  }
  .name-glow {
    position: absolute;
    left: 4%;
    right: 4%;
    top: 4.2%;
    height: 6.2%;
    border-radius: 6px;
    background: rgba(245, 197, 66, 0.35);
    outline: 3px solid #f5c542;
    box-shadow: 0 0 18px #f5c542;
    pointer-events: none;
  }
  .card-col {
    width: 100%;
  }
  .text-col {
    max-width: 640px;
    display: flex;
    flex-direction: column;
    align-items: flex-start;
  }
  .text-col .big {
    order: 99;
  }
  .grade {
    margin: 0;
    color: #8a8fa8;
    text-transform: uppercase;
    letter-spacing: 0.15em;
    font-size: 0.8rem;
  }
  h1 {
    overflow-wrap: anywhere;
    font-size: clamp(2.2rem, 8vw, 6rem);
    margin: 0.2rem 0 1rem;
    line-height: 1;
  }
  .check {
    color: #7bdc8e;
    font-size: 0.6em;
  }
  h2 {
    font-size: 1.6rem;
    font-weight: 600;
    margin: 0.2rem 0 1rem;
  }
  .match {
    margin: 0;
    color: #f5c542;
    font-size: 0.9rem;
  }
  blockquote {
    margin: 0 0 1rem;
    padding: 0.5rem 1.2rem;
    border-left: 4px solid #3a3f55;
    font-size: 1.3rem;
    line-height: 1.5;
    white-space: pre-line;
  }
  blockquote.flavor {
    font-style: italic;
  }
  .set {
    color: #6b7090;
    margin: 0;
  }
  .bonus {
    margin: 0.4rem 0 0;
    color: #f5c542;
    font-size: 0.9rem;
  }
  .bonus.mythic {
    color: #ff9f43;
  }
  mark {
    background: #f5c542;
    color: #111;
    padding: 0 0.15em;
    border-radius: 4px;
  }
  footer {
    display: flex;
    justify-content: center;
  }
  .finish {
    flex: 1;
    display: grid;
    place-content: center;
    text-align: center;
    gap: 1rem;
  }
  @media (max-width: 800px) {
    main {
      padding: 0.8rem;
      gap: 0.8rem;
    }
    /* Action first, navigation (grades, progress, dots) below it. */
    header {
      order: 9;
      flex-wrap: wrap;
      border-top: 1px solid #25283a;
      padding-top: 0.8rem;
    }
    .progress {
      flex-basis: 100%;
    }
    .grades {
      flex-wrap: wrap;
    }
    .slide {
      grid-template-columns: minmax(0, 1fr);
      align-items: start;
      justify-items: stretch;
    }
    .slide.revealed {
      display: flex;
      flex-direction: column;
      gap: 0.6rem;
    }
    .quiz {
      width: 100%;
      gap: 0.7rem;
    }
    .quiz > * {
      order: 5;
    }
    .quiz > .grade,
    .quiz > .retry-tag {
      order: 0;
    }
    .quiz > .speaker {
      order: 1;
    }
    .quiz > form {
      order: 2;
    }
    .quiz > .live {
      order: 3;
    }
    .quiz > .message,
    .quiz > .hint {
      order: 4;
    }
    .quiz > .clue {
      order: 6;
    }
    .quiz > .tries {
      order: 7;
    }
    .speaker {
      font-size: 1.15rem;
      padding: 0.7rem 1.4rem;
    }
    form {
      width: 100%;
    }
    input {
      flex: 1 1 0;
      min-width: 0;
      width: 0;
      font-size: 1.6rem;
    }
    form .primary {
      min-width: 5.5rem;
      font-size: 1.1rem;
    }
    .live {
      font-size: 1.6rem;
    }
    .tries {
      font-size: 1.3rem;
    }
    .clue {
      max-width: none;
      width: 100%;
      box-sizing: border-box;
    }
    .text-col {
      display: contents;
    }
    .text-col .big {
      order: 1;
      margin: 0.4rem 0;
      width: 100%;
    }
    .card-col {
      order: 2;
      max-width: 320px;
      margin: 0.4rem auto;
    }
    .text-col > .after {
      order: 3;
    }
    .reveal-clue {
      margin-bottom: 0;
    }
  }
</style>
