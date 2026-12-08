import { useCallback, useRef, useState } from 'react'
import toast from 'react-hot-toast'
import { buildAdminTableQueryParams } from '../components/AdminTable'
import { useAdminTableQuerySync } from './useAdminTableQuerySync'

type UseServerPagedAdminTableArgs = {
  organization: number | undefined
  columns: any[]
  defaultSortField: string
  entityName: string
  useQuery: (params: any, options: { skip: boolean }) => { data?: any }
  useLazyQuery: () => readonly [(params: any) => { unwrap: () => Promise<any> }, ...any[]]
  mapRows?: (rows: any[]) => any[]
}

type TableQueryResult = {
  data: any[]
  page: number
  totalCount: number
}

/**
 * Shared server-side paging wiring for AdminTable: query params, lazy fetching,
 * and keeping the table in sync with the RTK Query cache.
 */
export const useServerPagedAdminTable = ({
  organization,
  columns,
  defaultSortField,
  entityName,
  useQuery,
  useLazyQuery,
  mapRows,
}: UseServerPagedAdminTableArgs) => {
  const tableRef = useRef<any>(null)
  const requestIdRef = useRef(0)
  const latestRequestRef = useRef<Promise<TableQueryResult | null> | null>(null)
  const [isRefreshing, setIsRefreshing] = useState(false)
  const [currentParams, setCurrentParams] = useState({
    page: 0,
    size: 20,
    sort: `${defaultSortField},asc`,
    search: '',
    organization: organization || -1,
  })

  const [trigger] = useLazyQuery()
  const { data: subscribedData } = useQuery(
    { ...currentParams, organization: organization || -1 },
    { skip: !organization }
  )
  const { currentQueryRef, markTableRenderedData, handleRefresh } = useAdminTableQuerySync({
    organization,
    tableRef,
    isRefreshing,
    currentPage: currentParams.page,
    subscribedData,
  })

  const handleQueryChange = useCallback(
    async (query) => {
      const requestId = ++requestIdRef.current
      setIsRefreshing(true)

      const request = (async (): Promise<TableQueryResult | null> => {
        let params
        try {
          params = buildAdminTableQueryParams(query, columns, organization, defaultSortField, 'asc')

          // Reset to the first page when the organization changes
          if (currentQueryRef.current && currentQueryRef.current.organization !== params.organization) {
            params.page = 0
            query.page = 0
          }

          currentQueryRef.current = params
          setCurrentParams(params)

          const result = await trigger(params).unwrap()
          if (requestId !== requestIdRef.current) return null

          markTableRenderedData(params, result)

          const content = result.content || []
          return {
            data: mapRows ? mapRows(content) : content,
            page: params.page,
            totalCount: result.totalElements || 0,
          }
        } catch (error) {
          if (requestId !== requestIdRef.current) return null

          console.error(`Failed to fetch ${entityName}:`, error)
          toast.error(`Failed to fetch ${entityName}`)
          return {
            data: [],
            page: params?.page ?? query.page,
            totalCount: 0,
          }
        } finally {
          if (requestId === requestIdRef.current) {
            setIsRefreshing(false)
          }
        }
      })()
      latestRequestRef.current = request

      let result = await request
      while (!result) {
        const latestRequest = latestRequestRef.current
        if (!latestRequest) {
          return { data: [], page: query.page, totalCount: 0 }
        }
        result = await latestRequest
      }
      return result
    },
    [columns, trigger, organization, currentQueryRef, markTableRenderedData, defaultSortField, entityName, mapRows]
  )

  return { tableRef, isRefreshing, handleQueryChange, handleRefresh }
}
