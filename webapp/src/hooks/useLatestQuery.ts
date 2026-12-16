import { useCallback, useRef } from 'react'

type Load<Query, Result> = { query: Query; request: Promise<Result> }

/**
 * Material Table applies each data load's result when it settles, so a slow load
 * for an earlier query can replace the rows of a newer one, such as after a filter
 * changes. The returned function starts a load and settles with the result of the
 * newest load started by then, waiting for newer loads that start meanwhile, so
 * every load shows the latest query's rows.
 *
 * Material Table also keeps the query object it passed to a load as its state once
 * the load settles, and reuses it for the next page, refresh, or filter. When a
 * newer load replaced this one, that load's query fields (sort, search, page size,
 * and page) are copied onto the given query, so the newest sort and search stay in
 * effect. `isLatest` tells whether a query is still the newest, so only its handler
 * reports a failure.
 */
export const useLatestQuery = <Query extends object, Result>(load: (query: Query) => Promise<Result>) => {
  const latest = useRef<Load<Query, Result> | null>(null)

  const loadLatest = useCallback(
    async (query: Query): Promise<Result> => {
      let current: Load<Query, Result> = { query, request: load(query) }
      latest.current = current
      for (;;) {
        try {
          const result = await current.request
          if (latest.current === current) {
            if (current.query !== query) Object.assign(query, current.query)
            return result
          }
        } catch (error) {
          if (latest.current === current) throw error
        }
        // A newer load started while this one was pending; settle with that one
        current = latest.current!
      }
    },
    [load]
  )

  const isLatest = useCallback((query: Query) => latest.current?.query === query, [])

  return { loadLatest, isLatest }
}
