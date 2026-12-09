// CSV / aligned-text exports. Column names and value formats match the PowerShell script.
import type { Row } from './types'

const COLUMNS = [
  'domain',
  'status',
  'a_records',
  'ptr_records',
  'ns_records',
  'registrar',
  'abuse_email',
  'abuse_phone',
  'domain_status',
  'whois_note',
] as const

type Flat = Record<(typeof COLUMNS)[number], string>

/** One row -> flat strings, or null while the row has no result yet. */
function flatten(row: Row, whois: boolean): Flat | null {
  const na = whois ? 'n/a' : ''

  if (row.state === 'error') {
    return {
      domain: row.domain,
      status: 'ERROR',
      a_records: '',
      ptr_records: '',
      ns_records: '',
      registrar: '',
      abuse_email: '',
      abuse_phone: '',
      domain_status: '',
      whois_note: row.error,
    }
  }
  if (row.state !== 'done') return null

  const r = row.result
  return {
    domain: r.domain,
    status: r.status,
    a_records: r.hosts.map((h) => h.ip).join(';'),
    ptr_records: r.hosts.map((h) => `${h.ip}=${h.ptr.length ? h.ptr.join('|') : 'no-ptr'}`).join(';'),
    ns_records: r.ns.join(';'),
    registrar: r.registrar || na,
    abuse_email: r.abuse_email || na,
    abuse_phone: r.abuse_phone || na,
    domain_status: r.domain_status.length ? r.domain_status.join(';') : na,
    whois_note: r.whois_note,
  }
}

function flatRows(rows: Row[], whois: boolean): Flat[] {
  return rows.map((r) => flatten(r, whois)).filter((f): f is Flat => f !== null)
}

const csvCell = (v: string) => (/[",\r\n]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v)

export function toCsv(rows: Row[], whois: boolean): string {
  const lines = [COLUMNS.join(',')]
  for (const f of flatRows(rows, whois)) lines.push(COLUMNS.map((c) => csvCell(f[c])).join(','))
  return '\ufeff' + lines.join('\r\n') + '\r\n' // BOM so Excel reads it as UTF-8
}

/** Column-aligned plain text, for Notepad, tickets and emails. */
export function toTextTable(rows: Row[], whois: boolean): string {
  const flat = flatRows(rows, whois)
  const widths = COLUMNS.map((c) => Math.max(c.length, ...flat.map((f) => f[c].length)))
  const line = (cells: string[]) =>
    cells
      .map((v, i) => v.padEnd(widths[i] ?? 0))
      .join('  ')
      .trimEnd()
  return (
    [
      line([...COLUMNS]),
      line(widths.map((w) => '-'.repeat(w))),
      ...flat.map((f) => line(COLUMNS.map((c) => f[c]))),
    ].join('\n') + '\n'
  )
}

export function download(filename: string, text: string, mime: string): void {
  const url = URL.createObjectURL(new Blob([text], { type: mime }))
  const a = document.createElement('a')
  a.href = url
  a.download = filename
  document.body.appendChild(a)
  a.click()
  a.remove()
  URL.revokeObjectURL(url)
}

export async function copyText(text: string): Promise<void> {
  try {
    await navigator.clipboard.writeText(text)
  } catch {
    // the clipboard API needs https or localhost; fall back for plain-http intranet use
    const ta = document.createElement('textarea')
    ta.value = text
    ta.style.position = 'fixed'
    ta.style.opacity = '0'
    document.body.appendChild(ta)
    ta.select()
    document.execCommand('copy')
    ta.remove()
  }
}
