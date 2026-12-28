import { useCallback, useMemo, useState } from 'react'
import { confirmAlert } from 'react-confirm-alert'
import { Options } from '../../components/AdminDeletionOptions'
import AdminTable, { AdminTableAction, rowAction } from '../../components/AdminTable'
import { selectIsSuperUser, selectOrganizationId, selectToken } from '../../generalSlices/userSlice'
import AdminAddRsu from '../adminAddRsu/AdminAddRsu'
import AdminEditRsu, { AdminEditRsuFormType } from '../adminEditRsu/AdminEditRsu'
import RsuStatusDialog from './RsuStatusDialog'

import { Action } from '@material-table/core'
import DeleteOutline from '@mui/icons-material/DeleteOutline'
import ModeEditOutline from '@mui/icons-material/ModeEditOutline'
import InfoOutlinedIcon from '@mui/icons-material/InfoOutlined'
import { Box, Chip, Tooltip, Typography, useTheme } from '@mui/material'
import toast from 'react-hot-toast'
import { useSelector } from 'react-redux'
import { Route, Routes, useNavigate } from 'react-router-dom'
import { applyFlagsToList } from '../../feature-flags'
import { useServerPagedAdminTable } from '../../hooks/useServerPagedAdminTable'
import { NotFound } from '../../pages/404'
import {
  useDeleteMultipleRsusMutation,
  useDeleteRsuMutation,
  useGetAllRsusQuery,
  useLazyGetAllRsusQuery,
} from '../api/rsuApiSlice'
import './Admin.css'

const AdminRsuTab = () => {
  const navigate = useNavigate()
  const theme = useTheme()

  const token = useSelector(selectToken)
  const organizationId = useSelector(selectOrganizationId)
  const isSuperUser = useSelector(selectIsSuperUser)

  const [deleteRsuApi] = useDeleteRsuMutation()
  const [deleteMultipleRsusApi] = useDeleteMultipleRsusMutation()

  const [statusDialogOpen, setStatusDialogOpen] = useState(false)
  const [selectedRsuIp, setSelectedRsuIp] = useState<string | null>(null)
  const [rsuSelection, setRsuSelection] = useState<{
    organizationId: number | undefined
    rows: AdminEditRsuFormType[]
  }>({ organizationId, rows: [] })
  const selectedRsus = rsuSelection.organizationId === organizationId ? rsuSelection.rows : []

  const isViewerRsu = useCallback(
    (row: AdminEditRsuFormType) => !isSuperUser && row.owner_organization_id !== organizationId,
    [isSuperUser, organizationId]
  )

  const columns = useMemo(
    () => [
      { title: 'Milepost', field: 'milepost', id: 0 },
      { title: 'IP Address', field: 'ip', id: 1 },
      { title: 'Primary Route', field: 'primary_route', id: 2 },
      { title: 'RSU Model', field: 'model', id: 3 },
      { title: 'Serial Number', field: 'serial_number', id: 4 },
      {
        title: 'TIM Deposit',
        field: 'tim_deposit',
        id: 5,
        render: (rowData: any) => (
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
        id: 6,
        render: (rowData: any) => (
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
      {
        title: 'Owner Organization',
        field: 'owner_organization',
        id: 7,
        sorting: false,
        render: (rowData: AdminEditRsuFormType) => (
          <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, flexWrap: 'wrap' }}>
            <Typography variant="body2">{rowData.owner_organization}</Typography>
            {!isSuperUser &&
              (isViewerRsu(rowData) ? (
                <Tooltip
                  title={`Owned by ${rowData.owner_organization}. Only the owner organization can edit or delete this RSU.`}
                >
                  <Chip size="small" variant="outlined" label="Viewer" />
                </Tooltip>
              ) : (
                <Chip size="small" variant="outlined" color="success" label="Owned" />
              ))}
          </Box>
        ),
      },
    ],
    [theme, isSuperUser, isViewerRsu]
  )

  const { tableRef, isRefreshing, handleQueryChange, handleRefresh } = useServerPagedAdminTable({
    organization: organizationId,
    columns,
    defaultSortField: 'ip',
    entityName: 'RSUs',
    useQuery: useGetAllRsusQuery,
    useLazyQuery: useLazyGetAllRsusQuery,
  })

  const handleStatusClick = (rowData: AdminEditRsuFormType) => {
    setSelectedRsuIp(rowData.ip)
    setStatusDialogOpen(true)
  }

  const handleStatusDialogClose = () => {
    setStatusDialogOpen(false)
    setSelectedRsuIp(null)
  }

  const tableActions: AdminTableAction<AdminEditRsuFormType>[] = [
    ...applyFlagsToList<Action<AdminEditRsuFormType> & FlaggedElem>([
      {
        tag: 'rsuStatusMonitor',
        icon: () => <InfoOutlinedIcon sx={{ color: theme.palette.custom.rowActionIcon }} />,
        tooltip: 'RSU Status',
        position: 'row',
        iconProps: {
          itemType: 'rowAction',
        },
        onClick: (event, rowData: AdminEditRsuFormType) => {
          handleStatusClick(rowData)
        },
      },
    ]),
    rowAction((rowData: AdminEditRsuFormType) => ({
      icon: () => <ModeEditOutline sx={{ color: theme.palette.custom.rowActionIcon }} />,
      tooltip: 'Edit RSU',
      position: 'row',
      iconProps: {
        itemType: 'rowAction',
      },
      hidden: isViewerRsu(rowData),
      onClick: (_event: any, row: AdminEditRsuFormType) => {
        onEdit(row)
      },
    })),
    rowAction((rowData: AdminEditRsuFormType) => ({
      icon: () => <DeleteOutline sx={{ color: theme.palette.custom.rowActionIcon }} />,
      tooltip: 'Delete RSU',
      position: 'row',
      iconProps: {
        itemType: 'rowAction',
      },
      hidden: isViewerRsu(rowData),
      onClick: (_event: any, row: AdminEditRsuFormType) => {
        const buttons = [
          { label: 'Yes', onClick: () => onDelete(row) },
          { label: 'No', onClick: () => {} },
        ]
        const alertOptions = Options('Delete RSU', 'Are you sure you want to delete "' + row.ip + '"?', buttons)
        confirmAlert(alertOptions)
      },
    })),
    {
      tooltip: 'Remove All Selected From Organization',
      icon: () => <DeleteOutline sx={{ color: theme.palette.custom.rowActionIcon }} />,
      disabled: selectedRsus.length === 0,
      position: 'toolbarOnSelect',
      onClick: () => {
        const buttons = [
          { label: 'Yes', onClick: () => multiDelete(selectedRsus) },
          { label: 'No', onClick: () => {} },
        ]
        const alertOptions = Options(
          'Delete Selected RSUs',
          'Are you sure you want to delete ' + selectedRsus.length + ' RSUs?',
          buttons
        )
        confirmAlert(alertOptions)
      },
    },
    {
      icon: () => null,
      isFreeAction: true,
      iconProps: {
        title: 'Refresh',
        color: 'info',
        itemType: 'outlined',
      },
      position: 'toolbar',
      onClick: handleRefresh,
    },
    {
      icon: () => null,
      isFreeAction: true,
      position: 'toolbar',
      iconProps: {
        title: 'New',
        color: 'primary',
        itemType: 'contained',
      },
      onClick: () => {
        navigate('addRsu')
      },
    },
  ]

  const onEdit = (row: AdminEditRsuFormType) => {
    navigate('editRsu/' + row.ip)
  }

  const onDelete = async (row: AdminEditRsuFormType) => {
    const loadingToast = toast.loading(`Deleting RSU ${row.ip}...`)
    try {
      await deleteRsuApi(row.ip).unwrap()
      setRsuSelection((current) =>
        current.organizationId === organizationId
          ? { ...current, rows: current.rows.filter((rsu) => rsu.ip !== row.ip) }
          : current
      )
      toast.success('RSU Deleted Successfully', { id: loadingToast })
    } catch (error) {
      toast.error('Failed to delete RSU due to error: ' + error, { id: loadingToast })
    }
  }

  const multiDelete = async (rows: AdminEditRsuFormType[]) => {
    const loadingToast = toast.loading(`Deleting ${rows.length} RSUs...`)
    try {
      const ips = rows.map((row) => row.ip)
      await deleteMultipleRsusApi(ips).unwrap()
      setRsuSelection((current) =>
        current.organizationId === organizationId
          ? { ...current, rows: current.rows.filter((rsu) => !ips.includes(rsu.ip)) }
          : current
      )
      toast.success('RSUs Deleted Successfully', { id: loadingToast })
    } catch (error) {
      toast.error('Failed to delete RSUs due to error: ' + error, { id: loadingToast })
    }
  }

  return (
    <div>
      <Routes>
        <Route
          path="/"
          element={
            <div className="scroll-div-tab">
              <AdminTable
                title={''}
                columns={columns}
                actions={tableActions}
                selectionProps={(row: AdminEditRsuFormType) => ({ disabled: isViewerRsu(row) })}
                handleQueryChange={handleQueryChange}
                isLoading={isRefreshing}
                tableRef={tableRef}
                selectionKeyField="ip"
                selectedRows={selectedRsus}
                onSelectionChange={(rows) => setRsuSelection({ organizationId, rows })}
              />
              {statusDialogOpen && (
                <RsuStatusDialog
                  open={statusDialogOpen}
                  onClose={handleStatusDialogClose}
                  rsuIp={selectedRsuIp}
                  token={token}
                />
              )}
            </div>
          }
        />
        <Route path="addRsu" element={<AdminAddRsu />} />
        <Route path="editRsu/:rsuIp" element={<AdminEditRsu />} />
        <Route
          path="*"
          element={
            <NotFound
              redirectRoute="/dashboard/admin/rsus"
              redirectRouteName="Admin RSU Page"
              offsetHeight={319}
              description="This page does not exist. Please return to the admin RSU page."
            />
          }
        />
      </Routes>
    </div>
  )
}

export default AdminRsuTab
