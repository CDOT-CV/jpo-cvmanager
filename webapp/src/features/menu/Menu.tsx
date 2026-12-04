import React from 'react'
import './Menu.css'
import { useSelector } from 'react-redux'
import { selectSelectedRsu } from '../../generalSlices/rsuSlice'
import { selectConfigList } from '../../generalSlices/configSlice'
import { selectDisplayCounts, selectDisplayRsuErrors } from './menuSlice'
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
  const displayCounts = useSelector(selectDisplayCounts)
  const displayRsuErrors = useSelector(selectDisplayRsuErrors)
  const isOperatorOrAbove = useSelector(selectIsOperatorOrAbove)

  return (
    <div>
      {displayCounts === true && !selectedRsu && selectedRsuList?.length === 0 && (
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
      {displayRsuErrors === true && !selectedRsu && selectedRsuList?.length === 0 && (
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
      {isOperatorOrAbove && (selectedRsu || selectedRsuList?.length > 0) && (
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
