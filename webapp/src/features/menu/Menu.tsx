import './Menu.css'
import { useSelector } from 'react-redux'
import { selectSelectedRsu } from '../../generalSlices/rsuSlice'
import { selectConfigList } from '../../generalSlices/configSlice'
import { selectVisibleFleetPanel } from './menuSlice'
import { RSU_STATUS_COMPACT_WIDTH, RSU_STATUS_PANEL_ID } from '../../pages/map-layout'
import DisplayCounts from './DisplayCounts'
import DisplayRsuErrors from './DisplayRsuErrors'
import ConfigureRSU from './ConfigureRSU'
import { useTheme } from '@mui/material'
import { MapPanelTransition } from './MapPanelTransition'
import { selectIsOperatorOrAbove } from '../../generalSlices/userSlice'

const Menu = () => {
  const theme = useTheme()
  const tablePanelSx = {
    display: 'flex',
    flexDirection: 'column',
    overflow: 'hidden',
    scrollbarColor: `${theme.palette.text.primary} ${theme.palette.background.paper}`,
  } as const

  const selectedRsu = useSelector(selectSelectedRsu)
  const selectedRsuList = useSelector(selectConfigList)
  const fleetPanel = useSelector(selectVisibleFleetPanel)
  const countsOpen = fleetPanel === 'messageCounts'
  const statusOpen = fleetPanel === 'rsuStatus'
  const configurationOpen = Boolean(selectedRsu || selectedRsuList?.length)
  const isOperatorOrAbove = useSelector(selectIsOperatorOrAbove)

  return (
    <div>
      <MapPanelTransition
        open={countsOpen}
        sx={{
          ...tablePanelSx,
          backgroundColor: theme.palette.custom.mapLegendBackground,
          width: 400,
          maxWidth: 'calc(100% - 50px)',
        }}
      >
        <DisplayCounts />
      </MapPanelTransition>
      <MapPanelTransition
        open={statusOpen}
        id={RSU_STATUS_PANEL_ID}
        sx={{
          ...tablePanelSx,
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
      </MapPanelTransition>
      {isOperatorOrAbove && (
        <MapPanelTransition
          open={configurationOpen}
          sx={{ backgroundColor: theme.palette.custom.mapLegendBackground, width: 400 }}
        >
          <ConfigureRSU exiting={!configurationOpen} />
        </MapPanelTransition>
      )}
    </div>
  )
}

export default Menu
