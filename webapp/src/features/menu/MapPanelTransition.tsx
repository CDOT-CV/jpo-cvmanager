import type { ReactNode } from 'react'
import { Box, Fade, useMediaQuery } from '@mui/material'
import { keyframes } from '@mui/system'
import type { SxProps, Theme } from '@mui/material/styles'
import { RSU_STATUS_COMPACT_WIDTH } from '../../pages/map-layout'
import { headerTabHeight } from '../../styles'

const panelTop = headerTabHeight + 91
const panelRight = 25
const duration = 150

const slideIn = keyframes`
  from { transform: translateY(-6px); }
  to { transform: translateY(0); }
`

const slideOut = keyframes`
  from { transform: translateY(0); }
  to { transform: translateY(-6px); }
`

type MapPanelTransitionProps = {
  open: boolean
  id?: string
  sx?: SxProps<Theme>
  children: ReactNode
}

export const MapPanelTransition = ({ open, id, sx, children }: MapPanelTransitionProps) => {
  const reducedMotion = useMediaQuery('(prefers-reduced-motion: reduce)')
  // React 17 needs the spread and empty string for inert. Use inert={!open} when upgrading to React 19.
  const panel = (
    <Box
      id={open ? id : undefined}
      aria-hidden={!open || undefined}
      {...{ inert: open ? undefined : '' }}
      className="visibleProp map-control-container"
      sx={[{
        textAlign: 'left',
        position: 'absolute',
        zIndex: 90,
        top: `${panelTop}px`,
        right: `${panelRight}px`,
        maxHeight: `calc(100dvh - ${panelTop + panelRight}px)`,
        overflowY: 'auto',
        borderRadius: '4px',
        pointerEvents: open ? undefined : 'none',
        [`@media (min-width: ${RSU_STATUS_COMPACT_WIDTH + 1}px) and (prefers-reduced-motion: no-preference)`]: {
          animation: `${open ? slideIn : slideOut} ${duration}ms ease-out both`,
        },
      }, ...(Array.isArray(sx) ? sx : [sx ?? {}])]}
    >
      {children}
    </Box>
  )

  if (reducedMotion) return open ? panel : null

  return (
    <Fade in={open} timeout={duration} mountOnEnter unmountOnExit>
      {panel}
    </Fade>
  )
}
