import { useRef, useState } from 'react'
import { lookup } from './api'
import type { LookupOptions, Row } from './types'

const CONCURRENCY = 4 // domains looked up in parallel

/** Runs lookups through a small worker pool and keeps one Row per domain up to date. */
export function useLookupRun() {
  const [rows, setRows] = useState<Row[]>([])
  const [running, setRunning] = useState(false)
  const [runWhois, setRunWhois] = useState(true) // did this run ask for WHOIS data?
  const stopRequested = useRef(false)

  async function start(domains: string[], opts: LookupOptions) {
    stopRequested.current = false
    setRunWhois(opts.whois)
    setRows(domains.map((domain): Row => ({ domain, state: 'pending' })))
    setRunning(true)

    const update = (index: number, row: Row) =>
      setRows((prev) => {
        const next = prev.slice()
        next[index] = row
        return next
      })

    let next = 0
    const worker = async () => {
      while (!stopRequested.current && next < domains.length) {
        const index = next++
        const domain = domains[index]
        if (domain === undefined) break
        update(index, { domain, state: 'working' })
        try {
          update(index, { domain, state: 'done', result: await lookup(domain, opts) })
        } catch (e) {
          update(index, { domain, state: 'error', error: e instanceof Error ? e.message : String(e) })
        }
      }
    }
    await Promise.all(Array.from({ length: CONCURRENCY }, worker))

    // anything still queued after Stop was never looked up
    setRows((prev) => prev.map((r): Row => (r.state === 'pending' ? { domain: r.domain, state: 'stopped' } : r)))
    setRunning(false)
  }

  return {
    rows,
    running,
    runWhois,
    start,
    stop: () => {
      stopRequested.current = true
    },
    reset: () => setRows([]),
  }
}
