import { render } from '@testing-library/react'
import { vi } from 'vitest'
import { useLatestQuery } from './useLatestQuery'

// This version of Testing Library has no renderHook, so a component exposes the hook
const renderHook = <T,>(useHook: () => T) => {
  const result = { current: undefined as unknown as T }
  const Harness = () => {
    result.current = useHook()
    return null
  }
  render(<Harness />)
  return { result }
}

// A load whose result the test settles explicitly
const deferred = <T,>() => {
  let resolve: (value: T) => void = () => undefined
  let reject: (error: unknown) => void = () => undefined
  const promise = new Promise<T>((res, rej) => {
    resolve = res
    reject = rej
  })
  return { promise, resolve, reject }
}

describe('useLatestQuery', () => {
  it('settles every load with the newest query and its result', async () => {
    const older = deferred<string>()
    const newer = deferred<string>()
    const load = vi.fn().mockReturnValueOnce(older.promise).mockReturnValueOnce(newer.promise)
    const { result } = renderHook(() => useLatestQuery(load))

    const olderQuery = { page: 0, search: 'older' }
    const newerQuery = { page: 1, search: 'newer' }
    const olderLoad = result.current.loadLatest(olderQuery)
    const newerLoad = result.current.loadLatest(newerQuery)
    newer.resolve('newer rows')
    older.resolve('older rows')

    await expect(olderLoad).resolves.toBe('newer rows')
    await expect(newerLoad).resolves.toBe('newer rows')
    expect(result.current.isLatest(newerQuery)).toBe(true)
    expect(result.current.isLatest(olderQuery)).toBe(false)
  })

  it('copies the newest query onto the query of a load it replaced, which the table keeps', async () => {
    const older = deferred<string>()
    const load = vi.fn().mockReturnValueOnce(older.promise).mockResolvedValueOnce('newer rows')
    const { result } = renderHook(() => useLatestQuery(load))

    const olderQuery = { page: 0, search: 'older', orderBy: 'obu_sn' }
    const newerQuery = { page: 0, search: 'newer', orderBy: 'request_datetime' }
    const olderLoad = result.current.loadLatest(olderQuery)
    await expect(result.current.loadLatest(newerQuery)).resolves.toBe('newer rows')
    older.resolve('older rows')

    await expect(olderLoad).resolves.toBe('newer rows')
    expect(olderQuery).toEqual({ page: 0, search: 'newer', orderBy: 'request_datetime' })
    expect(newerQuery).toEqual({ page: 0, search: 'newer', orderBy: 'request_datetime' })
  })

  it('ignores a failed older load and reports a failed newest load to every caller', async () => {
    const older = deferred<string>()
    const newer = deferred<string>()
    const load = vi.fn().mockReturnValueOnce(older.promise).mockReturnValueOnce(newer.promise)
    const { result } = renderHook(() => useLatestQuery(load))

    const olderLoad = result.current.loadLatest({ search: 'older' })
    const newerLoad = result.current.loadLatest({ search: 'newer' })
    older.reject(new Error('older failed'))
    newer.reject(new Error('newer failed'))

    await expect(olderLoad).rejects.toThrow('newer failed')
    await expect(newerLoad).rejects.toThrow('newer failed')
  })

  it('returns the result of a load that is still the newest', async () => {
    const load = vi.fn().mockResolvedValue('rows')
    const { result } = renderHook(() => useLatestQuery(load))

    const query = { search: 'only' }
    await expect(result.current.loadLatest(query)).resolves.toBe('rows')
    expect(query).toEqual({ search: 'only' })
  })
})
