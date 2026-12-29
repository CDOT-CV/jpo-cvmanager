import { useTheme, Stack, IconButton, Typography } from '@mui/material'
import type { ReactNode } from 'react'
import { mapOverlayHeadingSx } from '../map-overlay-heading'
import CloseIcon from '@mui/icons-material/Close'

type SideBarHeaderProps = {
  onClick: () => void
  title: string
  children?: ReactNode
  mapHeading?: boolean
  closeButtonLabel?: string
  closeDisabled?: boolean
}

export const SideBarHeader = (props: SideBarHeaderProps) => {
  const theme = useTheme()
  const closeButton = (
    <IconButton
      onClick={props.onClick}
      aria-label={props.closeButtonLabel}
      disabled={props.closeDisabled}
      sx={{ color: theme.palette.text.primary }}
    >
      <CloseIcon />
    </IconButton>
  )
  return (
    <Stack direction="row" alignItems="center" justifyContent="space-between" sx={{ mb: 2 }}>
      <Typography variant={props.mapHeading ? 'subtitle2' : 'body1'} sx={{
        color: theme.palette.text.primary,
        ...(props.mapHeading && { ...mapOverlayHeadingSx, pl: 1 }),
      }}>
        {props.title}
      </Typography>
      {props.children ? (
        <Stack direction="row" alignItems="center" spacing={1} sx={{ minWidth: 0 }}>
          {props.children}
          {closeButton}
        </Stack>
      ) : (
        closeButton
      )}
    </Stack>
  )
}
