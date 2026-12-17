import { createApi, fetchBaseQuery } from '@reduxjs/toolkit/query/react'
import EnvironmentVars from '../../EnvironmentVars'
import { RootState } from '../../store'
import { selectToken } from '../../generalSlices/userSlice'

type ContactSupportRequest = {
  emailContents: SupportRequestEmailContents
  accessToken?: string
  recaptchaToken?: string
}

export const emailApiSlice = createApi({
  reducerPath: 'emailApi',
  baseQuery: fetchBaseQuery({
    baseUrl: `${EnvironmentVars.CVIZ_API_SERVER_URL}/emails`,
    prepareHeaders: (headers, { getState }) => {
      const currentState = getState() as RootState
      const token = selectToken(currentState)

      headers.set('Accept', 'application/json')

      if (token && !headers.has('Authorization')) {
        headers.set('Authorization', `Bearer ${token}`)
      }

      return headers
    },
  }),
  endpoints: (builder) => ({
    sendContactSupportEmail: builder.mutation<EmailApiResponse, ContactSupportRequest>({
      query: ({ emailContents, accessToken, recaptchaToken }) => {
        const headers = new Headers()
        if (accessToken) headers.set('Authorization', `Bearer ${accessToken}`)
        if (recaptchaToken) headers.set('Recaptcha-Token', recaptchaToken)

        return {
          url: '/support-requests',
          headers,
          method: 'POST',
          body: emailContents,
        }
      },
    }),
    sendRsuErrorSummaryEmail: builder.mutation<EmailApiResponse, RsuErrorSummaryEmailContents>({
      query: (emailContents) => {
        return {
          url: '/rsu-errors',
          method: 'POST',
          body: emailContents,
        }
      },
    }),
  }),
})

export const { useSendContactSupportEmailMutation, useSendRsuErrorSummaryEmailMutation } = emailApiSlice
