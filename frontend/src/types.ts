// Shapes returned by the FastAPI backend (see backend/main.py: LookupOut, ParseOut).

export interface Host {
  ip: string
  ptr: string[] // reverse DNS names for the IP
}

export interface LookupResult {
  domain: string
  status: 'OK' | 'NO_A' // OK = has an A record
  hosts: Host[]
  ns: string[]
  registrar: string
  abuse_email: string
  abuse_phone: string
  domain_status: string[] // ICANN/EPP status codes
  whois_note: string // why registrar/abuse data is missing, if it is
}

export interface ParseResult {
  domains: string[]
  skipped: string[]
}

export interface LookupOptions {
  server: string | null // custom DNS resolver IP; null = system default
  whois: boolean
}

/** One table row: a domain and where its lookup stands. */
export type Row =
  | { domain: string; state: 'pending' | 'working' | 'stopped' }
  | { domain: string; state: 'error'; error: string }
  | { domain: string; state: 'done'; result: LookupResult }
