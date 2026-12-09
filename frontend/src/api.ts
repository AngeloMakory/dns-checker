import type { LookupOptions, LookupResult, ParseResult } from './types'

async function post<T>(path: string, body: unknown): Promise<T> {
  let res: Response
  try {
    res = await fetch(path, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    })
  } catch {
    throw new Error("Can't reach the API. In development, start the backend with: uv run uvicorn main:app --port 8000")
  }

  if (!res.ok) {
    let detail = res.statusText || `HTTP ${res.status}`
    try {
      const j: { detail?: unknown } = await res.json()
      if (typeof j.detail === 'string') {
        detail = j.detail
      } else if (Array.isArray(j.detail)) {
        detail = j.detail.map((d: { msg?: unknown }) => String(d.msg).replace(/^Value error, /, '')).join('; ')
      }
    } catch {
      // body was not JSON: keep the status text
    }
    throw new Error(detail)
  }
  return (await res.json()) as T
}

/** Clean pasted text into unique domains. */
export const parse = (text: string) => post<ParseResult>('/api/parse', { text })

/** Look up one domain. */
export const lookup = (domain: string, opts: LookupOptions) => post<LookupResult>('/api/lookup', { domain, ...opts })
