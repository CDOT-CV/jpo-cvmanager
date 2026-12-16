import { fetchBaseQuery } from '@reduxjs/toolkit/query'
import { RSU_HEALTH_REFRESH } from '../rsu-health/refresh-policy'

export const createHealthBaseQuery = (
  options: Parameters<typeof fetchBaseQuery>[0]
): ReturnType<typeof fetchBaseQuery> => {
  const baseQuery = fetchBaseQuery(options)

  return async (args, api, extraOptions) => {
    const controller = new AbortController()
    const abort = () => controller.abort()
    if (api.signal.aborted) abort()
    api.signal.addEventListener('abort', abort, { once: true })

    // The built-in fetchBaseQuery timeout ends before it reads the response body.
    let timedOut = false
    const timer = setTimeout(() => {
      timedOut = true
      abort()
    }, RSU_HEALTH_REFRESH.requestTimeout)

    try {
      const result = await baseQuery(args, { ...api, signal: controller.signal }, extraOptions)
      if (timedOut) {
        return { error: { status: 'TIMEOUT_ERROR', error: 'RSU health request timed out' }, meta: result.meta }
      }
      return result
    } finally {
      clearTimeout(timer)
      api.signal.removeEventListener('abort', abort)
    }
  }
}
