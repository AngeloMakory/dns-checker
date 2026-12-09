import { useState } from 'react'
import { copyText } from '../export'
import type { LookupResult, Row } from '../types'

interface Props {
  rows: Row[]
  filter: string
  whois: boolean // was WHOIS requested for this run?
}

type SortKey = 'domain' | 'registrar'

const sortValue = (row: Row, key: SortKey) => (key === 'domain' ? row.domain : row.state === 'done' ? row.result.registrar : '')

const haystack = (row: Row) =>
  row.state === 'done'
    ? [
        row.domain,
        row.result.registrar,
        row.result.abuse_email,
        ...row.result.ns,
        ...row.result.domain_status,
        ...row.result.hosts.flatMap((h) => [h.ip, ...h.ptr]),
      ]
        .join(' ')
        .toLowerCase()
    : row.domain.toLowerCase()

// Status dot: what happened to this row
function dot(row: Row): { cls: string; label: string } {
  switch (row.state) {
    case 'error':
      return { cls: 'bad', label: 'Lookup failed' }
    case 'working':
      return { cls: 'busy', label: 'Looking up' }
    case 'pending':
    case 'stopped':
      return { cls: '', label: 'Not looked up yet' }
    case 'done':
      return row.result.status === 'OK' ? { cls: 'ok', label: 'Resolves' } : { cls: 'warn', label: 'No A record' }
  }
}

// EPP status colouring: holds and deletion states matter most when triaging abuse
function eppClass(status: string): string {
  const k = status.toLowerCase().replace(/[\s_-]/g, '')
  if (k === 'ok' || k === 'active') return 'ok'
  if (/hold|pendingdelete|redemption|inactive/.test(k)) return 'bad'
  return ''
}

export function ResultsTable({ rows, filter, whois }: Props) {
  const [sortKey, setSortKey] = useState<SortKey | null>(null)
  const [sortDir, setSortDir] = useState<1 | -1>(1)
  const [copiedKey, setCopiedKey] = useState('')

  // domain, hosting, name servers (+ registrar, abuse contact, domain status)
  const columns = whois ? 6 : 3

  function sortBy(key: SortKey) {
    if (sortKey === key) {
      setSortDir(sortDir === 1 ? -1 : 1)
    } else {
      setSortKey(key)
      setSortDir(1)
    }
  }
  const ariaSort = (key: SortKey) => (sortKey !== key ? 'none' : sortDir === 1 ? 'ascending' : 'descending')

  async function copy(key: string, text: string) {
    await copyText(text)
    setCopiedKey(key)
    setTimeout(() => setCopiedKey((current) => (current === key ? '' : current)), 1500)
  }

  const q = filter.trim().toLowerCase()
  const visible = q ? rows.filter((r) => haystack(r).includes(q)) : [...rows]
  if (sortKey) {
    const key = sortKey
    visible.sort((a, b) => sortValue(a, key).localeCompare(sortValue(b, key)) * sortDir)
  }

  return (
    <div className="table-wrap">
      <table className="results">
        <thead>
          <tr>
            <th scope="col" aria-sort={ariaSort('domain')}>
              <button className="th-btn" onClick={() => sortBy('domain')}>
                Domain
              </button>
            </th>
            <th scope="col">Hosting (IP and reverse DNS)</th>
            <th scope="col">Name servers</th>
            {whois && (
              <>
                <th scope="col" aria-sort={ariaSort('registrar')}>
                  <button className="th-btn" onClick={() => sortBy('registrar')}>
                    Registrar
                  </button>
                </th>
                <th scope="col">Abuse contact</th>
                <th scope="col">Domain status</th>
              </>
            )}
          </tr>
        </thead>
        <tbody>
          {visible.map((row) => {
            const d = dot(row)
            return (
              <tr key={row.domain}>
                <th scope="row" className="c-domain">
                  <span className={`dot ${d.cls}`} aria-hidden="true" />
                  <span className="sr">{d.label}: </span>
                  {row.domain}
                </th>

                {row.state === 'error' ? (
                  <td colSpan={columns - 1} className="c-fail">
                    {row.error}
                  </td>
                ) : row.state !== 'done' ? (
                  <td colSpan={columns - 1} className="muted">
                    {row.state === 'working' ? 'Looking up…' : row.state === 'stopped' ? 'Not run' : 'Queued'}
                  </td>
                ) : (
                  <ResultCells result={row.result} whois={whois} copiedKey={copiedKey} onCopy={copy} />
                )}
              </tr>
            )
          })}

          {visible.length === 0 && (
            <tr>
              <td colSpan={columns} className="muted empty-row">
                No rows match “{filter}”.
              </td>
            </tr>
          )}
        </tbody>
      </table>
    </div>
  )
}

interface CellProps {
  result: LookupResult
  whois: boolean
  copiedKey: string
  onCopy: (key: string, text: string) => void
}

function ResultCells({ result: r, whois, copiedKey, onCopy }: CellProps) {
  const copyKey = `${r.domain}:abuse`
  return (
    <>
      <td>
        {r.hosts.length === 0 && <div className="muted">No A record</div>}
        {r.hosts.map((h) => (
          <div key={h.ip} className="host">
            <span className="mono">{h.ip}</span>
            {h.ptr.length ? (
              <span className="mono ptr">{h.ptr.join(', ')}</span>
            ) : (
              <span className="ptr muted">no reverse DNS</span>
            )}
          </div>
        ))}
      </td>

      <td>
        {r.ns.length === 0 && <div className="muted">None returned</div>}
        {r.ns.map((n) => (
          <div key={n} className="mono">
            {n}
          </div>
        ))}
      </td>

      {whois && (
        <>
          <td>{r.registrar ? <span>{r.registrar}</span> : <span className="muted">n/a</span>}</td>

          <td>
            {r.abuse_email ? (
              <>
                <div className="mono">
                  {r.abuse_email}
                  <button className="link" onClick={() => onCopy(copyKey, r.abuse_email)}>
                    {copiedKey === copyKey ? 'Copied' : 'Copy'}
                  </button>
                </div>
                {r.abuse_phone && <div className="mono muted small">{r.abuse_phone}</div>}
              </>
            ) : (
              <span className="muted">n/a</span>
            )}
          </td>

          <td>
            {r.domain_status.length ? (
              <div className="chips">
                {r.domain_status.map((s) => (
                  <span key={s} className={`chip ${eppClass(s)}`}>
                    {s}
                  </span>
                ))}
              </div>
            ) : (
              <span className="muted">n/a</span>
            )}
            {r.whois_note && <div className="muted small note">{r.whois_note}</div>}
          </td>
        </>
      )}
    </>
  )
}
