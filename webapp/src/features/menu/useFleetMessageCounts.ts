import { useSelector } from 'react-redux'
import EnvironmentVars from '../../EnvironmentVars'
import { selectOrganizationName } from '../../generalSlices/userSlice'
import { useGetRsuCountsQuery } from '../api/rsuCountsApiSlice'
import { selectCountsEndDate, selectCountsMsgType, selectCountsStartDate } from './menuSlice'

export const useFleetMessageCounts = (enabled = true) => {
  const organization = useSelector(selectOrganizationName)
  const message = useSelector(selectCountsMsgType)
  const startDate = useSelector(selectCountsStartDate)
  const endDate = useSelector(selectCountsEndDate)
  const duration = endDate.getTime() - startDate.getTime()
  const durationDays = duration / 86_400_000
  const invalidRange = !Number.isFinite(duration) || duration < 0
  const rangeTooLong = durationDays > EnvironmentVars.MAX_QUERY_DURATION_DAYS
  const skip = !enabled || !organization || invalidRange || rangeTooLong

  const { currentData, isFetching, isError, error } = useGetRsuCountsQuery(
    { organization, startDate, endDate, message },
    { skip }
  )

  // currentData belongs to this message type and time range, even while cached data from other queries exists.
  return {
    message,
    startDate,
    endDate,
    invalidRange,
    rangeTooLong,
    hasOrganization: Boolean(organization),
    longRange: !rangeTooLong && durationDays > 7,
    loading: !skip && !isError && (isFetching || currentData === undefined),
    failed: !skip && isError,
    error,
    counts: skip || isError || isFetching ? undefined : currentData,
  }
}
