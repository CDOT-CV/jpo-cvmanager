import { Box, Paper, Typography } from '@mui/material'
import { mapOverlayHeadingSx } from '../../styles/map-overlay-heading'
import type { useFleetMessageCounts } from './useFleetMessageCounts'

const dateTime = new Intl.DateTimeFormat(undefined, {
  month: 'short', day: 'numeric', year: 'numeric', hour: 'numeric', minute: '2-digit',
})

export const HeatmapCountsSummary = ({
  query, hasInput, inventoryLoading, inventoryFailed,
}: {
  query: ReturnType<typeof useFleetMessageCounts>
  hasInput: boolean
  inventoryLoading: boolean
  inventoryFailed: boolean
}) => {
  const { message, startDate, endDate, invalidRange, rangeTooLong, hasOrganization, loading, failed, counts } = query
  let status: string | undefined
  let warning = invalidRange || rangeTooLong

  if (invalidRange) status = 'Select a valid time range'
  else if (rangeTooLong) status = 'Time range exceeds the limit'
  else if (!hasOrganization) status = 'Select an organization to view counts'
  else if (loading) status = 'Loading message counts'
  else if (failed || counts === undefined) {
    status = 'Unable to load counts'
    warning = true
  }
  else if (!hasInput) {
    if (!counts.some(({ ode_input_count }) => (ode_input_count ?? 0) > 0)) status = 'No ingested messages in this range'
    else if (inventoryLoading) status = 'Loading RSU locations'
    else if (inventoryFailed) {
      status = 'Unable to load RSU locations'
      warning = true
    }
    else status = 'No RSU locations match the ingest counts'
  }

  return (
    <Paper
      component="section"
      aria-label="Heatmap Data"
      elevation={0}
      sx={{ px: 2, py: 1, borderRadius: 0, borderBottom: 1, borderColor: 'divider' }}
    >
      <Typography component="h3" className="museo-slab" variant="subtitle2" sx={{ ...mapOverlayHeadingSx, mb: 0.5 }}>
        Heatmap Data
      </Typography>
      <Typography variant="caption" display="block">{message.toUpperCase()} ingest counts</Typography>
      {!invalidRange && (
        <Box
          component="dl"
          sx={{ m: 0, display: 'grid', gridTemplateColumns: 'max-content 1fr', columnGap: 1 }}
        >
          <Typography component="dt" variant="caption" color="text.secondary">Start</Typography>
          <Typography component="dd" variant="caption" sx={{ m: 0 }}>
            <time dateTime={startDate.toISOString()}>{dateTime.format(startDate)}</time>
          </Typography>
          <Typography component="dt" variant="caption" color="text.secondary">End</Typography>
          <Typography component="dd" variant="caption" sx={{ m: 0 }}>
            <time dateTime={endDate.toISOString()}>{dateTime.format(endDate)}</time>
          </Typography>
        </Box>
      )}
      {status && (
        <Typography variant="caption" display="block" role="status" color={warning ? 'warning.main' : 'text.secondary'}>
          {status}
        </Typography>
      )}
    </Paper>
  )
}
