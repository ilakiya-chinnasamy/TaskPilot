import type { PaginatedResponse } from '../types/api'

export const API_BASE_URL = (
  import.meta.env.VITE_API_URL ||
  import.meta.env.VITE_API_BASE_URL ||
  'http://127.0.0.1:8000/api'
).replace(/\/$/, '')

const ACCESS_TOKEN_KEY = 'access_token'
const REFRESH_TOKEN_KEY = 'refresh_token'

export class ApiError extends Error {
  status: number
  code?: string
  errors?: Record<string, unknown>

  constructor(
    message: string,
    status: number,
    code?: string,
    errors?: Record<string, unknown>,
  ) {
    super(message)
    this.name = 'ApiError'
    this.status = status
    this.code = code
    this.errors = errors
  }
}

type UnauthorizedListener = () => void
const unauthorizedListeners = new Set<UnauthorizedListener>()

export function onUnauthorized(listener: UnauthorizedListener): () => void {
  unauthorizedListeners.add(listener)
  return () => unauthorizedListeners.delete(listener)
}

function notifyUnauthorized() {
  unauthorizedListeners.forEach((cb) => cb())
}

export function getAccessToken(): string | null {
  return localStorage.getItem(ACCESS_TOKEN_KEY)
}

export function getRefreshToken(): string | null {
  return localStorage.getItem(REFRESH_TOKEN_KEY)
}

export function setTokens(access: string, refresh?: string) {
  localStorage.setItem(ACCESS_TOKEN_KEY, access)
  if (refresh) {
    localStorage.setItem(REFRESH_TOKEN_KEY, refresh)
  }
}

export function clearTokens() {
  localStorage.removeItem(ACCESS_TOKEN_KEY)
  localStorage.removeItem(REFRESH_TOKEN_KEY)
}

let refreshPromise: Promise<string | null> | null = null

async function refreshAccessToken(): Promise<string | null> {
  if (refreshPromise) {
    return refreshPromise
  }

  const refresh = getRefreshToken()
  if (!refresh) {
    return null
  }

  refreshPromise = (async () => {
    try {
      const response = await fetch(`${API_BASE_URL}/auth/refresh/`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ refresh }),
      })
      if (!response.ok) {
        clearTokens()
        notifyUnauthorized()
        return null
      }
      const data = (await response.json()) as { access?: string; refresh?: string }
      if (!data.access) {
        clearTokens()
        notifyUnauthorized()
        return null
      }
      setTokens(data.access, data.refresh)
      return data.access
    } catch {
      return null
    } finally {
      refreshPromise = null
    }
  })()

  return refreshPromise
}

export interface RequestOptions extends Omit<RequestInit, 'body'> {
  body?: unknown
  skipAuth?: boolean
}

export async function apiRequest<T>(
  path: string,
  options: RequestOptions = {},
): Promise<T> {
  const { body, skipAuth = false, headers, ...rest } = options
  const url = path.startsWith('http') ? path : `${API_BASE_URL}${path}`

  const buildHeaders = (token: string | null): HeadersInit => ({
    'Content-Type': 'application/json',
    ...(token && !skipAuth ? { Authorization: `Bearer ${token}` } : {}),
    ...(headers || {}),
  })

  const serializedBody =
    body === undefined
      ? undefined
      : typeof body === 'string'
        ? body
        : JSON.stringify(body)

  let token = skipAuth ? null : getAccessToken()
  let response = await fetch(url, {
    ...rest,
    headers: buildHeaders(token),
    body: serializedBody,
  })

  if (response.status === 401 && !skipAuth) {
    const newAccess = await refreshAccessToken()
    if (newAccess) {
      response = await fetch(url, {
        ...rest,
        headers: buildHeaders(newAccess),
        body: serializedBody,
      })
    } else {
      clearTokens()
      notifyUnauthorized()
    }
  }

  if (response.status === 204 || response.status === 205) {
    return undefined as T
  }

  const data = await response.json().catch(() => null)
  if (!response.ok) {
    const detail =
      data?.detail ||
      data?.error ||
      (data && typeof data === 'object' ? Object.values(data).flat()[0] : null) ||
      `Request failed (${response.status})`
    throw new ApiError(String(detail), response.status, data?.code, data?.errors)
  }

  return data as T
}

export const api = {
  get: <T>(path: string, options?: RequestOptions) =>
    apiRequest<T>(path, { ...options, method: 'GET' }),
  post: <T>(path: string, body?: unknown, options?: RequestOptions) =>
    apiRequest<T>(path, { ...options, method: 'POST', body }),
  patch: <T>(path: string, body?: unknown, options?: RequestOptions) =>
    apiRequest<T>(path, { ...options, method: 'PATCH', body }),
  put: <T>(path: string, body?: unknown, options?: RequestOptions) =>
    apiRequest<T>(path, { ...options, method: 'PUT', body }),
  delete: <T = void>(path: string, options?: RequestOptions) =>
    apiRequest<T>(path, { ...options, method: 'DELETE' }),
}

export async function fetchAllPages<T>(path: string): Promise<T[]> {
  const separator = path.includes('?') ? '&' : '?'
  const firstUrl = path.includes('page_size=')
    ? path
    : `${path}${separator}page_size=100`
  const first = await api.get<PaginatedResponse<T> | T[]>(firstUrl)
  if (Array.isArray(first)) {
    return first
  }
  const items = [...first.results]
  let nextUrl = first.next
  while (nextUrl) {
    const page = await api.get<PaginatedResponse<T>>(nextUrl)
    items.push(...page.results)
    nextUrl = page.next
  }
  return items
}
