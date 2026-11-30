import React from 'react'
import './Menu.css'
import { useSelector } from 'react-redux'
import { selectSelectedRsu } from '../../generalSlices/rsuSlice'
import { selectConfigList } from '../../generalSlices/configSlice'
import { selectFleetPanel } from './menuSlice'
import { RSU_STATUS_COMPACT_WIDTH, RSU_STATUS_PANEL_ID } from '../../pages/map-layout'
import DisplayCounts from './DisplayCounts'
import DisplayRsuErrors from './DisplayRsuErrors'
import ConfigureRSU from './ConfigureRSU'
import { headerTabHeight } from '../../styles/index'
import { Box, useTheme } from '@mui/material'
import { selectIsOperatorOrAbove } from '../../generalSlices/userSlice'

const menuTopOffset = headerTabHeight + 91
const menuRightOffset = 25

const menuStyle: React.CSSProperties = {
  textAlign: 'left',
  position: 'absolute',
  zIndex: 90,
  height: 'auto',
  top: `${menuTopOffset}px`,
  right: `${menuRightOffset}px`,
  maxHeight: `calc(100dvh - ${menuTopOffset + menuRightOffset}px)`,
  overflowY: 'auto',
  borderRadius: '4px',
}

const Menu = () => {
  const theme = useTheme()
  const selectedRsu = useSelector(selectSelectedRsu)
  const selectedRsuList = useSelector(selectConfigList)
  const fleetPanel = useSelector(selectFleetPanel)
  const hasDeviceSelection = Boolean(selectedRsu || selectedRsuList?.length)
  const isOperatorOrAbove = useSelector(selectIsOperatorOrAbove)

  return (
    <div>
      {fleetPanel === 'messageCounts' && !hasDeviceSelection && (
        <div
          style={{
            ...menuStyle,
            backgroundColor: theme.palette.custom.mapLegendBackground,
            width: '400px',
            scrollbarColor: `${theme.palette.text.primary} ${theme.palette.background.paper}`,
          }}
          className="visibleProp map-control-container"
        >
          <DisplayCounts />
        </div>
      )}
      {fleetPanel === 'rsuStatus' && !hasDeviceSelection && (
        <Box
          id={RSU_STATUS_PANEL_ID}
          className="visibleProp map-control-container"
          sx={{
            ...menuStyle,
            width: 570,
            maxWidth: 'calc(100% - 50px)',
            [`@media (max-width: ${RSU_STATUS_COMPACT_WIDTH}px)`]: {
              top: 'auto',
              bottom: 16,
              maxHeight: '45dvh',
            },
          }}
        >
          <DisplayRsuErrors />
        </Box>
      )}
      {isOperatorOrAbove && hasDeviceSelection && (
        <div
          style={{ ...menuStyle, backgroundColor: theme.palette.custom.mapLegendBackground, width: '400px' }}
          className="visibleProp map-control-container"
        >
          <ConfigureRSU />
        </div>
      )}
    </div>
  )
}

export default Menu
