import { describe, expect, it } from 'vitest'
import { toCsv, toTextTable } from './export'
import type { LookupResult, Row } from './types'

const result = (over: Partial<LookupResult>): LookupResult => ({
  domain: 'example.com',
  status: 'OK',
  hosts: [],
  ns: [],
  registrar: '',
  abuse_email: '',
  abuse_phone: '',
  domain_status: [],
  whois_note: '',
  ...over,
})

const resolved: Row = {
  domain: 'example.com',
  state: 'done',
  result: result({
    hosts: [
      { ip: '192.0.2.1', ptr: ['web1.example.net'] },
      { ip: '192.0.2.2', ptr: [] },
    ],
    ns: ['ns1.example.net', 'ns2.example.net'],
    registrar: 'Example Registrar, Inc.',
    abuse_email: 'abuse@registrar.test',
    abuse_phone: '+1.5550100',
    domain_status: ['client transfer prohibited', 'server hold'],
  }),
}
const unregistered: Row = {
  domain: 'gone.example',
  state: 'done',
  result: result({ domain: 'gone.example', status: 'NO_A', whois_note: 'not found in the registry' }),
}
const failed: Row = { domain: 'bad.example', state: 'error', error: 'HTTP 500' }
const queued: Row = { domain: 'later.example', state: 'pending' }

describe('toCsv', () => {
  const csv = toCsv([resolved, unregistered, failed, queued], true)
  const lines = csv.slice(1).split('\r\n')

  it('starts with a BOM and the same header as the PowerShell script', () => {
    expect(csv.startsWith('\ufeff')).toBe(true)
    expect(lines[0]).toBe(
      'domain,status,a_records,ptr_records,ns_records,registrar,abuse_email,abuse_phone,domain_status,whois_note',
    )
  })

  it('joins multi-value fields with ; and pairs each IP with its PTR', () => {
    expect(lines[1]).toContain('192.0.2.1;192.0.2.2')
    expect(lines[1]).toContain('192.0.2.1=web1.example.net;192.0.2.2=no-ptr')
    expect(lines[1]).toContain('ns1.example.net;ns2.example.net')
    expect(lines[1]).toContain('client transfer prohibited;server hold')
  })

  it('quotes cells that contain commas', () => {
    expect(lines[1]).toContain('"Example Registrar, Inc."')
  })

  it('writes n/a for missing WHOIS data, and ERROR rows keep their message', () => {
    expect(lines[2]).toBe('gone.example,NO_A,,,,n/a,n/a,n/a,n/a,not found in the registry')
    expect(lines[3]).toBe('bad.example,ERROR,,,,,,,,HTTP 500')
  })

  it('leaves rows that have not run out of the file', () => {
    expect(csv).not.toContain('later.example')
  })

  it('leaves WHOIS columns blank instead of n/a when WHOIS was off', () => {
    const noWhois = toCsv([unregistered], false).slice(1).split('\r\n')
    expect(noWhois[1]).toBe('gone.example,NO_A,,,,,,,,not found in the registry')
  })
})

describe('toTextTable', () => {
  it('aligns every column under its header', () => {
    const lines = toTextTable([resolved, unregistered], true).trimEnd().split('\n')
    const statusColumn = (lines[0] ?? '').indexOf('status')
    expect(lines[1]).toMatch(/^-+ {2}-+/) // underline row
    expect((lines[2] ?? '').indexOf('OK')).toBe(statusColumn)
    expect((lines[3] ?? '').indexOf('NO_A')).toBe(statusColumn)
  })

  it('has no trailing spaces', () => {
    for (const l of toTextTable([resolved], true).split('\n')) expect(l).toBe(l.trimEnd())
  })
})
