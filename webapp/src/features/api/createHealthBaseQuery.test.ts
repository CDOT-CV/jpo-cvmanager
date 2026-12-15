import type { BaseQueryApi } from '@reduxjs/toolkit/query'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { RSU_HEALTH_REFRESH } from '../rsu-health/refresh-policy'
import { createHealthBaseQuery } from './createHealthBaseQuery'

const makeApi = (controller = new AbortController()): BaseQueryApi => ({
  signal: controller.signal,
  abort: () => controller.abort(),
  dispatch: vi.fn(),
  getState: vi.fn(),
  extra: undefined,
  endpoint: 'health',
  type: 'query',
})

describe('createHealthBaseQuery', () => {
  afterEach(() => vi.useRealTimers())

  it('times out a stalled body within the original request deadline', async () => {
    vi.useFakeTimers()
    const headersDelay = 10_000
    let requestSignal: AbortSignal | undefined
    const fetchFn = vi.fn(async (request: Request) => {
      requestSignal = request.signal
      await new Promise<void>((resolve) => setTimeout(resolve, headersDelay))
      const response = new Response(null, { status: 200 })
      const text = () => new Promise<string>((_resolve, reject) => {
        request.signal.addEventListener('abort', () => reject(request.signal.reason), { once: true })
      })
      vi.spyOn(response, 'clone').mockReturnValue(response)
      vi.spyOn(response, 'text').mockImplementation(text)
      return response
    })
    const baseQuery = createHealthBaseQuery({ baseUrl: 'https://example.com', fetchFn })
    const api = makeApi()

    const result = baseQuery('/health', api, {})
    await vi.advanceTimersByTimeAsync(RSU_HEALTH_REFRESH.requestTimeout - 1)
    expect(requestSignal?.aborted).toBe(false)

    await vi.advanceTimersByTimeAsync(1)
    await expect(result).resolves.toMatchObject({ error: { status: 'TIMEOUT_ERROR' } })
    expect(requestSignal?.aborted).toBe(true)
    expect(api.signal.aborted).toBe(false)
    expect(vi.getTimerCount()).toBe(0)
  })

  it('clears the deadline after a successful response', async () => {
    vi.useFakeTimers()
    const fetchFn = vi.fn(async () => new Response(JSON.stringify({ healthy: true })))
    const baseQuery = createHealthBaseQuery({ baseUrl: 'https://example.com', fetchFn })

    await expect(baseQuery('/health', makeApi(), {})).resolves.toMatchObject({ data: { healthy: true } })
    expect(vi.getTimerCount()).toBe(0)
  })
})
