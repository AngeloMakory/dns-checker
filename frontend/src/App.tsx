import { useRef, useState, type ChangeEvent, type SyntheticEvent } from 'react'
import * as api from './api'
import { ResultsTable } from './components/ResultsTable'
import { copyText, download, toCsv, toTextTable } from './export'
import { useLookupRun } from './useLookupRun'

const errorMessage = (e: unknown) => (e instanceof Error ? e.message : String(e))

export default function App() {
  const [input, setInput] = useState('')
  const [server, setServer] = useState('')
  const [whois, setWhois] = useState(true)
  const [skipped, setSkipped] = useState<string[]>([])
  const [error, setError] = useState('')
  const [filter, setFilter] = useState('')
  const [copied, setCopied] = useState(false)
  const fileInput = useRef<HTMLInputElement>(null)
  const { rows, running, runWhois, start, stop, reset } = useLookupRun()

  // ---- input ----------------------------------------------------------------
  async function loadFile(event: ChangeEvent<HTMLInputElement>) {
    const target = event.currentTarget
    const file = target.files?.[0]
    if (!file) return
    const text = await file.text()
    setInput((prev) => prev + (prev && !prev.endsWith('\n') ? '\n' : '') + text)
    target.value = '' // allow loading the same file again
  }

  function clearAll() {
    setInput('')
    setSkipped([])
    setError('')
    setFilter('')
    reset()
  }

  // ---- running a lookup -----------------------------------------------------
  async function run(event: SyntheticEvent) {
    event.preventDefault()
    setError('')
    setSkipped([])

    const dnsServer = server.trim()
    if (dnsServer && !/^[0-9a-f:.]+$/i.test(dnsServer)) {
      setError('DNS server must be an IP address, for example 8.8.8.8.')
      return
    }

    let parsed
    try {
      parsed = await api.parse(input)
    } catch (e) {
      setError(errorMessage(e))
      return
    }
    setSkipped(parsed.skipped)
    if (parsed.domains.length === 0) {
      reset()
      setError('No valid domains found. Enter one domain, URL or email address per line.')
      return
    }

    setFilter('')
    await start(parsed.domains, { server: dnsServer || null, whois })
  }

  // ---- summary and export ---------------------------------------------------
  let resolved = 0
  let noA = 0
  let failed = 0
  for (const r of rows) {
    if (r.state === 'done') {
      if (r.result.status === 'OK') resolved++
      else noA++
    } else if (r.state === 'error') {
      failed++
    }
  }
  const finished = resolved + noA + failed
  const percent = rows.length ? Math.round((finished / rows.length) * 100) : 0
  const canExport = finished > 0

  async function copyTable() {
    await copyText(toTextTable(rows, runWhois))
    setCopied(true)
    setTimeout(() => setCopied(false), 1500)
  }

  return (
    <div className="app">
      <aside className="rail">
        <header className="brand">
          <h1>DNS &amp; WHOIS lookup</h1>
          <p>A, PTR and NS records, plus registrar, abuse contact and domain status.</p>
        </header>

        <form className="form" onSubmit={run}>
          <label htmlFor="entries">Domains, URLs or email addresses</label>
          <textarea
            id="entries"
            value={input}
            onChange={(e) => setInput(e.target.value)}
            rows={11}
            spellCheck={false}
            disabled={running}
            placeholder={'example.com\nalice@example.org\nexample[.]co[.]ke'}
          />

          <div className="row">
            <button type="button" className="btn" disabled={running} onClick={() => fileInput.current?.click()}>
              Load file
            </button>
            <button
              type="button"
              className="btn quiet"
              disabled={running || (!input && rows.length === 0)}
              onClick={clearAll}
            >
              Clear
            </button>
            <input
              ref={fileInput}
              type="file"
              hidden
              accept=".txt,.csv,.list,text/plain"
              aria-label="Load a list from a file"
              onChange={loadFile}
            />
          </div>

          {skipped.length > 0 && (
            <p className="skipped">
              Skipped {skipped.length} that {skipped.length === 1 ? 'is' : 'are'} not a domain:{' '}
              <span className="mono">
                {skipped.slice(0, 5).join(', ')}
                {skipped.length > 5 && ` and ${skipped.length - 5} more`}
              </span>
            </p>
          )}

          <label htmlFor="server">
            DNS server <span className="hint">(leave empty for the system default)</span>
          </label>
          <input
            id="server"
            value={server}
            onChange={(e) => setServer(e.target.value)}
            disabled={running}
            placeholder="8.8.8.8"
            autoComplete="off"
            spellCheck={false}
          />

          <label className="check">
            <input type="checkbox" checked={whois} onChange={(e) => setWhois(e.target.checked)} disabled={running} />
            <span>Look up registrar and abuse contact (RDAP)</span>
          </label>

          <div className="row">
            <button type="submit" className="btn primary" disabled={running || !input.trim()}>
              {running ? 'Running…' : 'Run lookup'}
            </button>
            {running && (
              <button type="button" className="btn" onClick={stop}>
                Stop
              </button>
            )}
          </div>

          {error && (
            <p className="error" role="alert">
              {error}
            </p>
          )}
        </form>
      </aside>

      <main className="main">
        {rows.length === 0 ? (
          <section className="empty">
            <h2>Paste a list to begin</h2>
            <p>
              One entry per line. Defanged forms such as <code>example[.]co[.]ke</code> or{' '}
              <code>hxxps://example[.]com/login</code> are cleaned up automatically, email addresses and URLs are
              reduced to their domain, and duplicates are removed.
            </p>
            <p>
              Each result lists the A records with their reverse DNS names, so you can see which server is behind a
              domain, followed by its name servers and, with RDAP on, the registrar, abuse contact and domain status.
            </p>
          </section>
        ) : (
          <>
            <div className="toolbar">
              <p className="summary" aria-live="polite">
                <strong>
                  {finished} of {rows.length}
                </strong>{' '}
                looked up: {resolved} resolve, {noA} without an A record
                {failed > 0 && `, ${failed} failed`}.
              </p>
              <div className="actions">
                <label className="sr" htmlFor="filter">
                  Filter results
                </label>
                <input
                  id="filter"
                  className="filter"
                  type="search"
                  placeholder="Filter results"
                  value={filter}
                  onChange={(e) => setFilter(e.target.value)}
                />
                <button className="btn" disabled={!canExport} onClick={copyTable}>
                  {copied ? 'Copied' : 'Copy table'}
                </button>
                <button
                  className="btn"
                  disabled={!canExport}
                  onClick={() => download('dns_results.csv', toCsv(rows, runWhois), 'text/csv;charset=utf-8')}
                >
                  Download CSV
                </button>
                <button
                  className="btn"
                  disabled={!canExport}
                  onClick={() => download('dns_results.txt', toTextTable(rows, runWhois), 'text/plain;charset=utf-8')}
                >
                  Download text
                </button>
              </div>
            </div>

            {running && (
              <div className="bar" role="progressbar" aria-valuenow={percent} aria-valuemin={0} aria-valuemax={100}>
                <span style={{ width: `${percent}%` }} />
              </div>
            )}

            <ResultsTable rows={rows} filter={filter} whois={runWhois} />
          </>
        )}
      </main>
    </div>
  )
}
