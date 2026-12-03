import { confirmAlert } from 'react-confirm-alert'
import 'react-confirm-alert/src/react-confirm-alert.css'
import { useDispatch, useSelector } from 'react-redux'

import {
  selectFirmwareUpgradeAvailable,
  selectFirmwareUpgradeName,
  selectFirmwareUpgradeMsg,
  selectFirmwareUpgradeErr,

  // Actions
  checkFirmwareUpgrade,
  startFirmwareUpgrade,
} from '../generalSlices/configSlice'

import { selectIsSuperUser } from '../generalSlices/userSlice'
import './css/SnmpwalkMenu.css'
import { AnyAction, ThunkDispatch } from '@reduxjs/toolkit'
import { RootState } from '../store'
import { Alert, Button, Typography, useTheme } from '@mui/material'
import RefreshIcon from '@mui/icons-material/Refresh'
import { useState } from 'react'
import { RsuOperationOutcome } from '../models/RsuApi'
import RsuOperationResults from './RsuOperationResults'

interface RsuFirmwareMenuProps {
  type: string
  rsuIpList: string[]
  isOwnerOrg?: boolean
  ownerOrganization?: string
}

const RsuFirmwareMenu = (props: RsuFirmwareMenuProps) => {
  const dispatch: ThunkDispatch<RootState, void, AnyAction> = useDispatch()
  const theme = useTheme()
  const firmwareUpgradeAvailable = useSelector(selectFirmwareUpgradeAvailable)
  const firmwareUpgradeName = useSelector(selectFirmwareUpgradeName)
  const firmwareUpgradeMsg = useSelector(selectFirmwareUpgradeMsg)
  const firmwareUpgradeErr = useSelector(selectFirmwareUpgradeErr)
  const isSuperUser = useSelector(selectIsSuperUser)
  const [results, setResults] = useState<RsuOperationOutcome[] | null>(null)
  const [pending, setPending] = useState(false)

  const runUpgrade = async () => {
    setResults(null)
    setPending(true)
    try {
      const action = await dispatch(startFirmwareUpgrade(props.rsuIpList))
      if (props.type !== 'multi_rsu') return
      if (startFirmwareUpgrade.fulfilled.match(action)) {
        setResults(action.payload.results)
      } else {
        setResults(props.rsuIpList.map((ip) => ({
          ip, success: false,
          detail: typeof action.payload === 'string' ? action.payload
            : 'No response; check upgrade status before retrying',
        })))
      }
    } finally {
      setPending(false)
    }
  }

  const options = {
    title: 'RSU Firmware Upgrade',
    message:
      'Are you sure you would like to run a firmware upgrade? This can take up to an extended period of time to complete: 5 - 60 minutes. Once an upgrade has started, you may continue to use or close the CV Manager web application without interfering with the upgrade.',
    buttons: [
      {
        label: 'Yes',
        onClick: runUpgrade,
      },
      {
        label: 'No',
        onClick: () => {},
      },
    ],
    childrenElement: () => <div />,
    closeOnEscape: true,
    closeOnClickOutside: true,
    keyCodeForClose: [8, 32],
    willUnmount: () => {},
    afterClose: () => {},
    onClickOutside: () => {},
    onKeypressEscape: () => {},
  }

  if (props.isOwnerOrg === false && !isSuperUser) {
    return (
      <Alert severity="info">
        {props.ownerOrganization
          ? `This RSU is owned by "${props.ownerOrganization}". Only the owner organization can perform this action.`
          : 'Only the owner organization can perform this action.'}
      </Alert>
    )
  }

  return (
    <div>
      {props.type === 'single_rsu' && (
        <div>
          {firmwareUpgradeAvailable ? (
            <div>
              <div style={{ marginBottom: '15px' }}>
                <Typography color="primary">A firmware upgrade is available!</Typography>
                <Typography style={{ marginTop: '10px' }}>Version: {firmwareUpgradeName}</Typography>
              </div>

              <Button
                variant="contained"
                size="small"
                onClick={() => confirmAlert(options)}
                style={{
                  marginRight: '20px',
                }}
              >
                Run Firmware Upgrade
              </Button>
            </div>
          ) : (
            <div>
              <div id="firmwarediv" style={{ marginBottom: firmwareUpgradeMsg ? '15px' : 0 }}>
                {firmwareUpgradeMsg && (
                  <div
                    style={{
                      marginTop: '10px',
                      fontWeight: 500,
                    }}
                  >
                    {firmwareUpgradeErr ? (
                      <Typography color={theme.palette.error.light} role="alert" variant="subtitle1">
                        {firmwareUpgradeMsg}
                      </Typography>
                    ) : (
                      <Typography color={theme.palette.success.light} role="status">
                        {firmwareUpgradeMsg}
                      </Typography>
                    )}
                  </div>
                )}
              </div>
              <Button
                className="museo-slab capital-case"
                variant="outlined"
                startIcon={<RefreshIcon />}
                size="medium"
                color="info"
                onClick={() => dispatch(checkFirmwareUpgrade(props.rsuIpList))}
                style={{
                  marginRight: '20px',
                }}
              >
                Check For Upgrade Availability
              </Button>
            </div>
          )}
        </div>
      )}

      {props.type === 'multi_rsu' && (
        <div>
          <Button
            className="museo-slab capital-case"
            variant="outlined"
            startIcon={<RefreshIcon />}
            size="medium"
            id="refreshbtn"
            disabled={pending || props.rsuIpList.length === 0}
            color="info"
            onClick={() => confirmAlert(options)}
            style={{
              marginRight: '20px',
              marginTop: '10px',
            }}
          >
            Check For Upgrade Availability
          </Button>
          {pending && <Typography variant="caption" component="div" role="status" sx={{ mt: 1 }}>
            Requesting firmware upgrades...
          </Typography>}
          {results && <RsuOperationResults title="Firmware upgrade starts" label="Firmware upgrade results"
            results={results} onDismiss={() => setResults(null)} />}
        </div>
      )}
    </div>
  )
}

export default RsuFirmwareMenu
