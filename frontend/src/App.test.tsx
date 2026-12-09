import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it, vi } from 'vitest'
import App from './App'
import type { LookupResult } from './types'

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } })

const RESULTS: Record<string, LookupResult> = {
  'example.com': {
    domain: 'example.com',
    status: 'OK',
    hosts: [{ ip: '192.0.2.1', ptr: ['web1.example.net'] }],
    ns: ['ns1.example.net'],
    registrar: 'Example Registrar',
    abuse_email: 'abuse@registrar.test',
    abuse_phone: '+1.5550100',
    domain_status: ['client transfer prohibited', 'server hold'],
    whois_note: '',
  },
  'example.net': {
    domain: 'example.net',
    status: 'NO_A',
    hosts: [],
    ns: [],
    registrar: '',
    abuse_email: '',
    abuse_phone: '',
    domain_status: [],
    whois_note: 'not found in the registry (domain may be unregistered)',
  },
}

/** Fake backend: /api/parse returns the given domains, /api/lookup answers from RESULTS. */
function mockApi(domains: string[], skipped: string[] = []) {
  const fetchMock = vi.fn(async (url: string, init?: RequestInit) => {
    const body = JSON.parse(String(init?.body ?? '{}'))
    if (url === '/api/parse') return json({ domains, skipped })
    if (url === '/api/lookup') {
      if (body.domain === 'bad.example') return json({ detail: 'boom' }, 500)
      return json(RESULTS[body.domain])
    }
    return json({ detail: 'not found' }, 404)
  })
  vi.stubGlobal('fetch', fetchMock)
  return fetchMock
}

const lookupBodies = (fetchMock: ReturnType<typeof mockApi>) =>
  fetchMock.mock.calls.filter(([url]) => url === '/api/lookup').map(([, init]) => JSON.parse(String(init?.body)))

const enterList = (text: string) =>
  fireEvent.change(screen.getByLabelText('Domains, URLs or email addresses'), { target: { value: text } })

/** The table row for a domain. (Matching row text would also hit other rows that mention it, e.g. in a PTR name.) */
const rowFor = (domain: string) => {
  const header = screen.getByRole('rowheader', { name: new RegExp(`${domain.replace(/\./g, '\\.')}$`) })
  const tr = header.closest('tr')
  if (!tr) throw new Error(`No row for ${domain}`)
  return tr
}

afterEach(() => vi.unstubAllGlobals())

describe('App', () => {
  it('runs a list and shows hosting, registrar, abuse contact and status', async () => {
    const fetchMock = mockApi(['example.com', 'example.net'], ['junk entry'])
    const user = userEvent.setup()
    render(<App />)

    enterList('example[.]com\nbob@example.net\njunk entry')
    await user.click(screen.getByRole('button', { name: 'Run lookup' }))

    await screen.findByText('web1.example.net')
    await screen.findByText(/2 of 2/)

    const row = rowFor('example.com')
    expect(within(row).getByText('192.0.2.1')).toBeInTheDocument()
    expect(within(row).getByText('ns1.example.net')).toBeInTheDocument()
    expect(within(row).getByText('Example Registrar')).toBeInTheDocument()
    expect(within(row).getByText('abuse@registrar.test')).toBeInTheDocument()
    expect(within(row).getByText('server hold')).toHaveClass('bad') // holds are highlighted

    const missing = rowFor('example.net')
    expect(within(missing).getByText('No A record')).toBeInTheDocument()
    expect(within(missing).getByText(/may be unregistered/)).toBeInTheDocument()

    expect(screen.getByText(/Skipped 1 that is not a domain/)).toBeInTheDocument()
    expect(screen.getByText(/1 resolve, 1 without an A record/)).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Download CSV' })).toBeEnabled()
    expect(lookupBodies(fetchMock)).toContainEqual({ domain: 'example.com', server: null, whois: true })
  })

  it('filters the results', async () => {
    mockApi(['example.com', 'example.net'])
    const user = userEvent.setup()
    render(<App />)

    enterList('example.com\nexample.net')
    await user.click(screen.getByRole('button', { name: 'Run lookup' }))
    await screen.findByText(/2 of 2/)

    await user.type(screen.getByRole('searchbox', { name: 'Filter results' }), 'web1')
    expect(rowFor('example.com')).toBeInTheDocument()
    expect(screen.queryByRole('rowheader', { name: /example\.net$/ })).not.toBeInTheDocument()
  })

  it('sends whois=false and drops the WHOIS columns when RDAP is unticked', async () => {
    const fetchMock = mockApi(['example.com'])
    const user = userEvent.setup()
    render(<App />)

    enterList('example.com')
    await user.type(screen.getByLabelText(/DNS server/), ' 8.8.8.8 ')
    await user.click(screen.getByLabelText(/Look up registrar and abuse contact/))
    await user.click(screen.getByRole('button', { name: 'Run lookup' }))
    await screen.findByText(/1 of 1/)

    expect(lookupBodies(fetchMock)).toEqual([{ domain: 'example.com', server: '8.8.8.8', whois: false }])
    expect(screen.queryByRole('columnheader', { name: 'Registrar' })).not.toBeInTheDocument()
    expect(screen.queryByRole('columnheader', { name: 'Abuse contact' })).not.toBeInTheDocument()
  })

  it('shows a failed lookup in its row and counts it', async () => {
    mockApi(['example.com', 'bad.example'])
    const user = userEvent.setup()
    render(<App />)

    enterList('example.com\nbad.example')
    await user.click(screen.getByRole('button', { name: 'Run lookup' }))

    await screen.findByText('boom')
    await screen.findByText(/2 of 2/)
    expect(screen.getByText(/1 failed/)).toBeInTheDocument()
  })

  it('explains when the API is unreachable', async () => {
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new TypeError('network down')))
    const user = userEvent.setup()
    render(<App />)

    enterList('example.com')
    await user.click(screen.getByRole('button', { name: 'Run lookup' }))
    expect(await screen.findByRole('alert')).toHaveTextContent("Can't reach the API")
  })

  it('rejects a DNS server that is not an IP address before calling the API', async () => {
    const fetchMock = mockApi(['example.com'])
    const user = userEvent.setup()
    render(<App />)

    enterList('example.com')
    await user.type(screen.getByLabelText(/DNS server/), 'dns.example.com')
    await user.click(screen.getByRole('button', { name: 'Run lookup' }))

    expect(await screen.findByRole('alert')).toHaveTextContent('must be an IP address')
    await waitFor(() => expect(fetchMock).not.toHaveBeenCalled())
  })

  it('says so when nothing in the list is a domain', async () => {
    mockApi([], ['nope'])
    const user = userEvent.setup()
    render(<App />)

    enterList('nope')
    await user.click(screen.getByRole('button', { name: 'Run lookup' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('No valid domains found')
  })
})
