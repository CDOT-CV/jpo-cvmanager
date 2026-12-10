import ExpandMoreIcon from '@mui/icons-material/ExpandMore'
import { Box, Button, Typography, useTheme } from '@mui/material'
import Accordion from '@mui/material/Accordion'
import AccordionDetails from '@mui/material/AccordionDetails'
import AccordionSummary from '@mui/material/AccordionSummary'
import { useEffect, useMemo, useState } from 'react'
import { confirmAlert } from 'react-confirm-alert'
import { useSelector } from 'react-redux'
import { Options } from '../../components/AdminDeletionOptions'
import AdminTable from '../../components/AdminTable'
import { selectLoadingGlobal } from '../../generalSlices/userSlice'

import { Action, Column } from '@material-table/core'
import AddCircleOutline from '@mui/icons-material/AddCircleOutline'
import DeleteOutline from '@mui/icons-material/DeleteOutline'
import toast from 'react-hot-toast'
import { Multiselect } from 'react-widgets/cjs'
import { AdminRsu } from '../../models/Rsu'
import '../adminRsuTab/Admin.css'
import {
  useGetAllRsusNotInOrganizationQuery,
  useLazyGetRsuOrganizationsQuery,
  usePatchOrganizationMutation,
} from '../api/organizationApiSlice'
import { useGetAllRsusQuery, useLazyGetAllRsusQuery } from '../api/rsuApiSlice'
import '../css/multiselect.css'

interface AdminOrganizationTabRsuProps {
  selectedOrgId: number
  selectedOrgName: string
}

// Lists which RSUs an org-wide option change will and will not touch, shown under the confirmation message
export const OrgRsuChangeDetails = ({
  ownedRsus,
  nonOwnedRsus,
}: {
  ownedRsus: AdminRsu[]
  nonOwnedRsus: AdminRsu[]
}) => (
  <Box sx={{ mt: 2, maxHeight: 240, overflowY: 'auto', textAlign: 'left' }}>
    {ownedRsus.length > 0 && (
      <Box data-testid="org-rsu-change-updated">
        <Typography variant="subtitle2">Will be updated ({ownedRsus.length})</Typography>
        <Box component="ul" sx={{ mt: 0.5, mb: 1, pl: 3 }}>
          {ownedRsus.map((rsu) => (
            <li key={rsu.ip}>{rsu.ip}</li>
          ))}
        </Box>
      </Box>
    )}
    {nonOwnedRsus.length > 0 && (
      <Box data-testid="org-rsu-change-skipped">
        <Typography variant="subtitle2">
          Owned by other organizations, will not change ({nonOwnedRsus.length})
        </Typography>
        <Box component="ul" sx={{ mt: 0.5, mb: 1, pl: 3 }}>
          {nonOwnedRsus.map((rsu) => (
            <li key={rsu.ip}>
              {rsu.ip} ({rsu.owner_organization})
            </li>
          ))}
        </Box>
      </Box>
    )}
  </Box>
)

const AdminOrganizationTabRsu = (props: AdminOrganizationTabRsuProps) => {
  const { selectedOrgId, selectedOrgName } = props
  const theme = useTheme()

  const { currentData: availableRsuList } = useGetAllRsusNotInOrganizationQuery(selectedOrgId)
  const { currentData: rsuTableData } = useGetAllRsusQuery({ organization: selectedOrgId })

  const [patchOrganization] = usePatchOrganizationMutation()
  const [getRsuOrganizations] = useLazyGetRsuOrganizationsQuery()
  const [fetchOrgRsus] = useLazyGetAllRsusQuery()
  const [selectedRsuList, setSelectedRsuList] = useState<AdminRsu[]>([])
  const loadingGlobal = useSelector(selectLoadingGlobal)
  const [rsuColumns] = useState<Column<any>[]>([
    { title: 'IP Address', field: 'ip', id: 0, width: '18%' },
    { title: 'Primary Route', field: 'primary_route', id: 1, width: '18%' },
    { title: 'Milepost', field: 'milepost', id: 2, width: '18%' },
    {
      title: 'TIM Deposit',
      field: 'tim_deposit',
      id: 3,
      width: '18%',
      render: (rowData) => (
        <Typography
          variant="body2"
          sx={{
            color: rowData.tim_deposit ? theme.palette.success.light : theme.palette.error.light,
            fontWeight: 'bold',
          }}
        >
          {rowData.tim_deposit ? 'Enabled' : 'Disabled'}
        </Typography>
      ),
    },
    {
      title: 'SNMP Monitoring',
      field: 'snmp_monitoring',
      id: 4,
      width: '18%',
      render: (rowData) => (
        <Typography
          variant="body2"
          sx={{
            color: rowData.snmp_monitoring ? theme.palette.success.light : theme.palette.error.light,
            fontWeight: 'bold',
          }}
        >
          {rowData.snmp_monitoring ? 'Enabled' : 'Disabled'}
        </Typography>
      ),
    },
  ])

  const timDepositStatus = useMemo(() => {
    const rsuList = rsuTableData?.content ?? []
    if (Array.isArray(rsuList) && rsuList.length > 0) {
      const allTimEnabled = rsuList.every((rsu) => rsu.tim_deposit === true)
      const allTimDisabled = rsuList.every((rsu) => rsu.tim_deposit === false)
      if (allTimEnabled) {
        return 'Enabled'
      } else if (allTimDisabled) {
        return 'Disabled'
      } else {
        return 'Mixed'
      }
    }
    return 'Disabled'
  }, [rsuTableData])
  const snmpMonitoringStatus = useMemo(() => {
    const rsuList = rsuTableData?.content ?? []
    if (Array.isArray(rsuList) && rsuList.length > 0) {
      const allSnmpEnabled = rsuList.every((rsu) => rsu.snmp_monitoring === true)
      const allSnmpDisabled = rsuList.every((rsu) => rsu.snmp_monitoring === false)
      if (allSnmpEnabled) {
        return 'Enabled'
      } else if (allSnmpDisabled) {
        return 'Disabled'
      } else {
        return 'Mixed'
      }
    }
    return 'Disabled'
  }, [rsuTableData])

  const rsuActions: Action<AdminRsu>[] = [
    {
      icon: () => <DeleteOutline sx={{ color: theme.palette.custom.rowActionIcon }} />,
      iconProps: {
        itemType: 'rowAction',
      },
      position: 'row',
      onClick: (event, rowData: AdminRsu | AdminRsu[]) => {
        const buttons = [
          {
            label: 'Yes',
            onClick: async () => {
              if (Array.isArray(rowData)) {
                await rsuMultiDelete(rowData)
              } else {
                await rsuOnDelete(rowData)
              }
            },
          },
          { label: 'No', onClick: () => {} },
        ]
        const alertOptions = Options(
          'Delete RSU',
          'Are you sure you want to delete "' +
            (Array.isArray(rowData) ? rowData.map((rsu) => rsu.ip).join(', ') : rowData.ip) +
            '" from ' +
            selectedOrgName +
            ' organization?',
          buttons
        )
        confirmAlert(alertOptions)
      },
    },
    {
      tooltip: 'Remove All Selected From Organization',
      icon: () => <DeleteOutline sx={{ color: theme.palette.custom.rowActionIcon }} />,
      iconProps: {
        itemType: 'rowAction',
      },
      position: 'toolbarOnSelect',
      onClick: (event, rowData: AdminRsu | AdminRsu[]) => {
        const buttons = [
          {
            label: 'Yes',
            onClick: async () => {
              if (Array.isArray(rowData)) {
                await rsuMultiDelete(rowData)
              } else {
                await rsuOnDelete(rowData)
              }
            },
          },
          { label: 'No', onClick: () => {} },
        ]
        const alertOptions = Options(
          'Delete Selected RSUs',
          'Are you sure you want to delete ' +
            (Array.isArray(rowData) ? rowData.length : 1) +
            ' RSU(s) from ' +
            selectedOrgName +
            ' organization?',
          buttons
        )
        confirmAlert(alertOptions)
      },
    },
    {
      position: 'toolbar',
      iconProps: {
        itemType: 'displayIcon',
      },
      icon: () => (
        <Multiselect
          dataKey="id"
          textField="ip"
          placeholder="Click to add RSUs"
          data={availableRsuList}
          value={selectedRsuList}
          onChange={(value) => {
            setSelectedRsuList(value as AdminRsu[])
          }}
          style={{
            fontSize: '1rem',
          }}
        />
      ),
      onClick: () => {},
    },
    {
      position: 'toolbar',
      iconProps: {
        title: 'Add RSU',
        color: 'primary',
        itemType: 'contained',
      },
      icon: () => <AddCircleOutline />,
      onClick: () => rsuMultiAdd(selectedRsuList),
    },
  ]

  useEffect(() => {
    setSelectedRsuList([])
  }, [selectedOrgId])

  const rsuOnDelete = async (rsu: AdminRsu) => {
    const loadingToast = toast.loading(`Deleting RSU ${rsu.ip}...`)
    try {
      const rsuData = await getRsuOrganizations(rsu.ip).unwrap()
      if (rsuData.length > 1) {
        await patchOrganization({
          id: selectedOrgId,
          rsus_to_remove: [rsu.ip],
        }).unwrap()
        toast.success('RSU deleted successfully', { id: loadingToast })
      } else {
        toast.dismiss(loadingToast)
        alert(
          'Cannot remove RSU ' +
            rsu.ip +
            ' from ' +
            selectedOrgName +
            ' because it must belong to at least one organization.'
        )
      }
    } catch (error) {
      toast.error('Failed to delete RSU due to error: ' + error, { id: loadingToast })
    }
  }

  const rsuMultiDelete = async (rows: AdminRsu[]) => {
    const loadingToast = toast.loading(`Deleting ${rows.length} RSU(s)...`)
    try {
      const orgCounts = await Promise.all(rows.map((row) => getRsuOrganizations(row.ip).unwrap()))
      const invalidRsus: string[] = []
      const validRsuIps: string[] = []
      rows.forEach((row, i) => {
        if (orgCounts[i].length > 1) {
          validRsuIps.push(row.ip)
        } else {
          invalidRsus.push(row.ip)
        }
      })
      if (invalidRsus.length > 0) {
        toast.dismiss(loadingToast)
        alert(
          'Cannot remove RSU(s) ' +
            invalidRsus.join(', ') +
            ' from ' +
            selectedOrgName +
            ' because they must belong to at least one organization.'
        )
        return
      }
      await patchOrganization({
        id: selectedOrgId,
        rsus_to_remove: validRsuIps,
      }).unwrap()
      toast.success('RSU(s) deleted successfully', { id: loadingToast })
    } catch (error) {
      toast.error('Failed to delete RSU(s) due to error: ' + error, { id: loadingToast })
    }
  }

  const rsuMultiAdd = async (rsuList: AdminRsu[]) => {
    if (rsuList.length === 0) {
      toast.error('Please select RSUs to add')
      return
    }
    const loadingToast = toast.loading(`Adding ${rsuList.length} RSU(s)...`)
    try {
      await patchOrganization({
        id: selectedOrgId,
        rsus_to_add: rsuList.map((r) => r.ip),
      }).unwrap()
      setSelectedRsuList([])
      toast.success('RSU(s) added successfully', { id: loadingToast })
    } catch (error) {
      toast.error('Failed to add RSU(s) due to error: ' + error, { id: loadingToast })
    }
  }

  // Re-fetches the organization's RSUs and confirms an org-wide option change, which only applies to owned RSUs
  const confirmOrgRsuOptionChange = async (
    title: string,
    patchBody: { tim_deposit?: boolean; snmp_monitoring?: boolean },
    loadingMessage: string,
    successMessage: string,
    errorPrefix: string
  ) => {
    let orgRsus: AdminRsu[]
    try {
      orgRsus = (await fetchOrgRsus({ organization: selectedOrgId }).unwrap()).content
    } catch {
      toast.error('Failed to verify RSU ownership; no RSUs were updated')
      return
    }

    const ownedRsus = orgRsus.filter((rsu) => rsu.owner_organization === selectedOrgName)
    const nonOwnedRsus = orgRsus.filter((rsu) => rsu.owner_organization !== selectedOrgName)
    const details = () => <OrgRsuChangeDetails ownedRsus={ownedRsus} nonOwnedRsus={nonOwnedRsus} />

    if (ownedRsus.length === 0) {
      confirmAlert(
        Options(
          title,
          nonOwnedRsus.length === 0
            ? 'This organization has no RSUs to update.'
            : `None of the RSUs in this organization are owned by ${selectedOrgName}, so no RSUs will be updated. Only the owner organization can change these settings.`,
          [{ label: 'OK', onClick: () => {} }],
          details
        )
      )
      return
    }

    const message =
      nonOwnedRsus.length === 0
        ? 'Are you sure? This will change the value on every RSU in this organization and overwrite any previous settings.'
        : `Only the RSUs owned by ${selectedOrgName} will be updated; RSUs owned by other organizations will not be changed. ` +
          'Are you sure you want to overwrite the previous settings on the owned RSUs?'

    confirmAlert(
      Options(
        title,
        message,
        [
          {
            label: 'Yes',
            onClick: async () => {
              const loadingToast = toast.loading(loadingMessage)
              try {
                await patchOrganization({ id: selectedOrgId, ...patchBody }).unwrap()
                toast.success(successMessage, { id: loadingToast })
              } catch (error) {
                toast.error(`${errorPrefix}: ${error}`, { id: loadingToast })
              }
            },
          },
          { label: 'No', onClick: () => {} },
        ],
        details
      )
    )
  }

  const handleOrgTimDepositChange = (newValue: boolean) => {
    const actionLabel = newValue ? 'Enable' : 'Disable'
    return confirmOrgRsuOptionChange(
      `${actionLabel} TIM Deposit`,
      { tim_deposit: newValue },
      `${newValue ? 'Enabling' : 'Disabling'} TIM Deposit...`,
      `Successfully ${actionLabel.toLowerCase()}d TIM Deposit for all RSUs owned by ${selectedOrgName}`,
      'Failed to update TIM Deposit'
    )
  }

  const handleOrgSnmpMonitoringChange = (newValue: boolean) => {
    const actionLabel = newValue ? 'Enable' : 'Disable'
    return confirmOrgRsuOptionChange(
      `${actionLabel} SNMP Monitoring`,
      { snmp_monitoring: newValue },
      `${newValue ? 'Enabling' : 'Disabling'} SNMP Monitoring...`,
      `Successfully ${actionLabel.toLowerCase()}d SNMP Monitoring for all RSUs owned by ${selectedOrgName}`,
      'Failed to update SNMP Monitoring'
    )
  }

  return (
    <div className="accordion">
      <Accordion className="accordion-content" elevation={0}>
        <AccordionSummary
          expandIcon={<ExpandMoreIcon />}
          aria-controls="panel1a-content"
          id="panel1a-header"
          sx={{ display: 'flex', alignItems: 'center' }}
        >
          <div style={{ display: 'flex', alignItems: 'center', flexGrow: 1, gap: '16px' }}>
            <Typography variant="h6">RSUs</Typography>
            <Typography
              variant="subtitle1"
              sx={{
                color:
                  timDepositStatus === 'Enabled'
                    ? theme.palette.success.main
                    : timDepositStatus === 'Disabled'
                      ? theme.palette.error.main
                      : theme.palette.warning.main,
                fontWeight: 'bold',
                bgcolor:
                  timDepositStatus === 'Enabled'
                    ? 'rgba(46, 125, 50, 0.1)'
                    : timDepositStatus === 'Disabled'
                      ? 'rgba(211, 47, 47, 0.1)'
                      : 'rgba(237, 108, 2, 0.1)',
                px: 1,
                borderRadius: 1,
              }}
            >
              TIM Deposit: {timDepositStatus}
            </Typography>
            <Typography
              variant="subtitle1"
              sx={{
                color:
                  snmpMonitoringStatus === 'Enabled'
                    ? theme.palette.success.main
                    : snmpMonitoringStatus === 'Disabled'
                      ? theme.palette.error.main
                      : snmpMonitoringStatus === 'Mixed'
                        ? theme.palette.warning.main
                        : theme.palette.text.secondary,
                fontWeight: 'bold',
                bgcolor:
                  snmpMonitoringStatus === 'Enabled'
                    ? 'rgba(46, 125, 50, 0.1)'
                    : snmpMonitoringStatus === 'Disabled'
                      ? 'rgba(211, 47, 47, 0.1)'
                      : snmpMonitoringStatus === 'Mixed'
                        ? 'rgba(237, 108, 2, 0.1)'
                        : 'transparent',
                px: 1,
                borderRadius: 1,
              }}
            >
              SNMP Monitoring: {snmpMonitoringStatus}
            </Typography>
          </div>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: '8px', justifyContent: 'flex-end', maxWidth: '50%' }}>
            <Button
              variant="contained"
              color="primary"
              size="small"
              onClick={(e) => {
                e.stopPropagation()
                handleOrgTimDepositChange(true).catch(() => toast.error('Failed to update RSUs'))
              }}
            >
              Enable TIM Deposit
            </Button>
            <Button
              variant="contained"
              color="error"
              size="small"
              onClick={(e) => {
                e.stopPropagation()
                handleOrgTimDepositChange(false).catch(() => toast.error('Failed to update RSUs'))
              }}
            >
              Disable TIM Deposit
            </Button>
            <Button
              variant="contained"
              color="primary"
              size="small"
              onClick={(e) => {
                e.stopPropagation()
                handleOrgSnmpMonitoringChange(true).catch(() => toast.error('Failed to update RSUs'))
              }}
            >
              Enable SNMP Monitoring
            </Button>
            <Button
              variant="contained"
              color="error"
              size="small"
              onClick={(e) => {
                e.stopPropagation()
                handleOrgSnmpMonitoringChange(false).catch(() => toast.error('Failed to update RSUs'))
              }}
            >
              Disable SNMP Monitoring
            </Button>
          </div>
        </AccordionSummary>
        <AccordionDetails sx={{ padding: '8px 0px' }}>
          {loadingGlobal === false && [
            <div key="adminTable">
              <AdminTable title={''} data={rsuTableData?.content} columns={rsuColumns} actions={rsuActions} />
            </div>,
          ]}
        </AccordionDetails>
      </Accordion>
    </div>
  )
}

export default AdminOrganizationTabRsu
