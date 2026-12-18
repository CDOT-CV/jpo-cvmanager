import { createApi, fetchBaseQuery } from '@reduxjs/toolkit/query/react'
import EnvironmentVars from '../../EnvironmentVars'
import { selectToken } from '../../generalSlices/userSlice'
import { AdminRsu, AdminRsuAllowedSelections, AdminRsuPatch } from '../../models/Rsu'
import { PaginatedQueryParams, PaginatedResponse } from '../../models/pagination'
import { RootState } from '../../store'
import { AdminRsuCreationBody } from '../adminAddRsu/AdminAddRsu'
import { getQueryString } from './intersectionConfigSlice'

export interface GetAllRsusParams extends PaginatedQueryParams {
  organization: number
}

type OptionStatus = 'Enabled' | 'Disabled' | 'Mixed'
type RsuOptionSummary = { tim_deposit: OptionStatus; snmp_monitoring: OptionStatus }

// Tag type constants
export const RSU_API_RSU_TAG = 'Rsu' as const
export const RSU_API_RSU_ALLOWED_SELECTIONS_TAG = 'AllowedSelections' as const
export const RSU_API_RSU_LIST_ID = 'LIST' as const

export const rsuApiSlice = createApi({
  reducerPath: 'rsuApi',
  baseQuery: fetchBaseQuery({
    baseUrl: `${EnvironmentVars.CVIZ_API_SERVER_URL}/devices/rsus`,
    prepareHeaders: (headers, { getState, endpoint }) => {
      const currentState = getState() as RootState
      const token = selectToken(currentState)

      headers.set('Accept', 'application/json')

      if (token) {
        headers.set('Authorization', `Bearer ${token}`)
      }

      return headers
    },
  }),
  tagTypes: [RSU_API_RSU_TAG, RSU_API_RSU_ALLOWED_SELECTIONS_TAG],
  endpoints: (builder) => ({
    getRsuFirmwareOptions: builder.query<{ firmware_id: number; version: string; legacy: boolean }[], string>({
      query: (model) => ({ url: 'firmware-options', params: { model } }),
    }),
    getRsuOptionSummary: builder.query<RsuOptionSummary, number>({
      query: (organization) => ({
        url: 'option-summary',
        headers: { Organization: organization.toString() },
      }),
      providesTags: [{ type: RSU_API_RSU_TAG, id: RSU_API_RSU_LIST_ID }],
    }),
    getAllRsus: builder.query<PaginatedResponse<AdminRsu>, GetAllRsusParams>({
      query: ({ organization, page = 0, size = 100, sort = 'ip,asc', search = '' }) => {
        return {
          url: `${getQueryString({
            page: page.toString(),
            size: size.toString(),
            sort: sort,
            search: search,
          })}`,
          headers: {
            Organization: organization.toString(),
          },
        }
      },
      providesTags: (result) =>
        result
          ? [
              ...result.content.map(({ ip }) => ({ type: RSU_API_RSU_TAG, id: ip })),
              { type: RSU_API_RSU_TAG, id: RSU_API_RSU_LIST_ID },
            ]
          : [{ type: RSU_API_RSU_TAG, id: RSU_API_RSU_LIST_ID }],
    }),
    // Every RSU visible to an organization, fetched page by page at the server's default page size so none are missed
    getAllOrgRsus: builder.query<AdminRsu[], number>({
      async queryFn(organization, _api, _extraOptions, fetchWithBQ) {
        const rsus: AdminRsu[] = []
        let totalPages = 1
        for (let page = 0; page < totalPages; page++) {
          const result = await fetchWithBQ({
            url: getQueryString({ page: page.toString(), sort: 'ip,asc' }),
            headers: { Organization: organization.toString() },
          })
          if (result.error) return { error: result.error }
          const pageData = result.data as PaginatedResponse<AdminRsu> | null
          if (!Array.isArray(pageData?.content)) {
            const problem = pageData == null ? 'had an empty body' : 'did not contain a "content" array of RSUs'
            return {
              error: {
                status: 'CUSTOM_ERROR',
                error: `RSU list page ${page + 1} of ${totalPages} for organization ${organization} ${problem}`,
                data: result.data,
              },
            }
          }
          rsus.push(...pageData.content)
          totalPages = pageData.totalPages
        }
        return { data: rsus }
      },
      providesTags: (result) =>
        result
          ? [
              ...result.map(({ ip }) => ({ type: RSU_API_RSU_TAG, id: ip })),
              { type: RSU_API_RSU_TAG, id: RSU_API_RSU_LIST_ID },
            ]
          : [{ type: RSU_API_RSU_TAG, id: RSU_API_RSU_LIST_ID }],
    }),
    getRsu: builder.query<AdminRsu, string>({
      query: (rsuIp) => {
        return {
          url: `${getQueryString({
            rsu_ip: rsuIp,
          })}`,
        }
      },
      providesTags: (result, error, rsuIp) => [{ type: RSU_API_RSU_TAG, id: rsuIp }],
    }),
    getRsuAllowedSelections: builder.query<AdminRsuAllowedSelections, void>({
      query: () => {
        return {
          url: 'allowed-selections',
        }
      },
      providesTags: (result, error) => [RSU_API_RSU_ALLOWED_SELECTIONS_TAG],
    }),
    createRsu: builder.mutation<void, AdminRsuCreationBody>({
      query: (rsu) => ({
        url: '',
        method: 'POST',
        body: rsu,
      }),
      invalidatesTags: (result, error, vars) => [{ type: RSU_API_RSU_TAG, id: RSU_API_RSU_LIST_ID }],
    }),
    patchRsu: builder.mutation<void, { rsuIp: string; patch: AdminRsuPatch }>({
      query: ({ rsuIp, patch }) => ({
        url: `${getQueryString({
          rsu_ip: rsuIp,
        })}`,
        method: 'PATCH',
        body: { ip: rsuIp, ...patch },
      }),
      invalidatesTags: (result, error, { rsuIp }) => [
        { type: RSU_API_RSU_TAG, id: rsuIp },
        { type: RSU_API_RSU_TAG, id: RSU_API_RSU_LIST_ID },
      ],
    }),
    deleteRsu: builder.mutation<void, string>({
      query: (rsuIp) => ({
        url: `${getQueryString({
          rsu_ip: rsuIp,
        })}`,
        method: 'DELETE',
      }),
      invalidatesTags: (result, error, rsuIp) => [
        { type: RSU_API_RSU_TAG, id: rsuIp },
        { type: RSU_API_RSU_TAG, id: RSU_API_RSU_LIST_ID },
      ],
    }),
    deleteMultipleRsus: builder.mutation<void, string[]>({
      query: (rsuIps) => ({
        url: '/batch',
        method: 'DELETE',
        body: rsuIps,
      }),
      invalidatesTags: (result, error, rsuIps) => [
        ...rsuIps.map((rsuIp) => ({ type: RSU_API_RSU_TAG, id: rsuIp })),
        { type: RSU_API_RSU_TAG, id: RSU_API_RSU_LIST_ID },
      ],
    }),
  }),
})

export const {
  useGetRsuOptionSummaryQuery,
  useGetAllRsusQuery,
  useLazyGetAllRsusQuery,
  useGetAllOrgRsusQuery,
  useLazyGetAllOrgRsusQuery,
  useGetRsuQuery,
  useLazyGetRsuQuery,
  useGetRsuAllowedSelectionsQuery,
  useLazyGetRsuAllowedSelectionsQuery,
  useCreateRsuMutation,
  useGetRsuFirmwareOptionsQuery,
  usePatchRsuMutation,
  useDeleteRsuMutation,
  useDeleteMultipleRsusMutation,
} = rsuApiSlice
