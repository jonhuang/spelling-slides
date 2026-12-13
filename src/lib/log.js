// Permanent attempt history. Kept under its own key so "Reset" never touches it.
const LOG_KEY = 'spelling-slides-log'

export function loadLog() {
  try {
    return JSON.parse(localStorage.getItem(LOG_KEY) ?? '[]')
  } catch {
    return []
  }
}

export function addLog(entry) {
  const log = loadLog()
  log.push({ t: Date.now(), ...entry })
  localStorage.setItem(LOG_KEY, JSON.stringify(log))
}
