<script>
  import words from './words.json'
  import { loadLog } from './log.js'

  const entries = loadLog()
  const gradeOf = Object.fromEntries(words.map((w) => [w.word, w.grade]))

  let from = $state('')
  let to = $state('')

  const ymd = (d) =>
    `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
  const fmt = (t) => new Date(t).toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' })

  function preset(days) {
    const start = new Date()
    start.setDate(start.getDate() - days)
    from = days === null ? '' : ymd(start)
    to = ''
  }

  const inRange = $derived.by(() => {
    const lo = from ? new Date(`${from}T00:00:00`).getTime() : -Infinity
    const hi = to ? new Date(`${to}T23:59:59.999`).getTime() : Infinity
    return entries.filter((e) => e.t >= lo && e.t <= hi)
  })

  const rows = $derived.by(() => {
    const byWord = new Map()
    for (const e of inRange) {
      const r = byWord.get(e.word) ?? { word: e.word, wrong: 0, right: 0, last: 0, guesses: new Map() }
      if (e.kind === 'wrong') {
        r.wrong++
        r.last = Math.max(r.last, e.t)
        r.guesses.set(e.guess, (r.guesses.get(e.guess) ?? 0) + 1)
      } else {
        r.right++
      }
      byWord.set(e.word, r)
    }
    return [...byWord.values()].filter((r) => r.wrong > 0).sort((a, b) => b.wrong - a.wrong || b.last - a.last)
  })

  const totalWrong = $derived(rows.reduce((n, r) => n + r.wrong, 0))
  const totalRight = $derived(inRange.filter((e) => e.kind === 'right').length)
</script>

<section class="report">
  <div class="top">
    <h1>Missed words</h1>
    <a class="back" href="#/">&larr; Back to quiz</a>
  </div>

  <div class="filters">
    <label>From <input type="date" bind:value={from} /></label>
    <label>To <input type="date" bind:value={to} /></label>
    <button onclick={() => preset(0)}>Today</button>
    <button onclick={() => preset(7)}>Last 7 days</button>
    <button onclick={() => preset(30)}>Last 30 days</button>
    <button onclick={() => preset(null)}>All time</button>
  </div>

  {#if entries.length === 0}
    <p class="muted">No history yet. Every spelling attempt is recorded here, even after you reset the quiz.</p>
  {:else}
    <p class="summary">
      <strong>{totalWrong}</strong> wrong {totalWrong === 1 ? 'guess' : 'guesses'} on
      <strong>{rows.length}</strong> {rows.length === 1 ? 'word' : 'words'}, and
      <strong>{totalRight}</strong> correct {totalRight === 1 ? 'answer' : 'answers'} in this range.
    </p>

    {#if rows.length}
      <table>
        <thead>
          <tr><th>Word</th><th>Grade</th><th>Wrong</th><th>Correct</th><th>Last missed</th><th>What was typed</th></tr>
        </thead>
        <tbody>
          {#each rows as r}
            <tr>
              <td class="word">{r.word}</td>
              <td>{gradeOf[r.word] === 'U' ? 'Unstudied' : gradeOf[r.word]}</td>
              <td class="bad">{r.wrong}</td>
              <td>{r.right}</td>
              <td>{fmt(r.last)}</td>
              <td class="typed">
                {#each [...r.guesses] as [g, n]}
                  <span class="chip">{g}{#if n > 1} &times;{n}{/if}</span>
                {/each}
              </td>
            </tr>
          {/each}
        </tbody>
      </table>
    {:else}
      <p class="muted">No missed words in this date range.</p>
    {/if}
  {/if}
</section>

<style>
  .report {
    max-width: 960px;
    width: 100%;
    margin: 0 auto;
  }
  .top {
    display: flex;
    justify-content: space-between;
    align-items: baseline;
  }
  h1 {
    margin: 0 0 1rem;
    font-size: 2rem;
  }
  .back {
    color: #f5c542;
    text-decoration: none;
  }
  .filters {
    display: flex;
    flex-wrap: wrap;
    gap: 0.7rem;
    align-items: center;
    margin-bottom: 1rem;
  }
  label {
    color: #8a8fa8;
  }
  input[type='date'] {
    font: inherit;
    background: #1a1d2e;
    color: #fff;
    border: 1px solid #3a3f55;
    border-radius: 8px;
    padding: 0.3rem 0.5rem;
    margin-left: 0.3rem;
  }
  button {
    font: inherit;
    cursor: pointer;
    border: 1px solid #3a3f55;
    background: #1d2033;
    color: #cfd3e8;
    border-radius: 999px;
    padding: 0.35rem 1rem;
  }
  .muted {
    color: #8a8fa8;
  }
  .summary {
    margin: 0.5rem 0 1rem;
  }
  table {
    width: 100%;
    border-collapse: collapse;
  }
  th,
  td {
    text-align: left;
    padding: 0.6rem 0.8rem;
    border-bottom: 1px solid #25283a;
    vertical-align: top;
  }
  th {
    color: #8a8fa8;
    font-weight: 500;
    font-size: 0.85rem;
  }
  .word {
    font-weight: 600;
    font-size: 1.1rem;
  }
  .bad {
    color: #ff8a8a;
    font-weight: 700;
  }
  .chip {
    display: inline-block;
    margin: 0 0.4rem 0.3rem 0;
    padding: 0.1rem 0.6rem;
    border-radius: 999px;
    background: #2a2030;
    color: #ffb4b4;
    font-family: ui-monospace, monospace;
  }
</style>
