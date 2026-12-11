import { useState } from 'react'
import { Form } from 'react-bootstrap'
import { useForm } from 'react-hook-form'
import { useDispatch } from 'react-redux'
import toast from 'react-hot-toast'

import '../adminRsuTab/Admin.css'

import Dialog from '@mui/material/Dialog'
import { Button, DialogActions, DialogContent, FormControl, TextField } from '@mui/material'
import { useLocation, useNavigate } from 'react-router-dom'
import '../../styles/fonts/museo-slab.css'
import { SideBarHeader } from '../../styles/components/SideBarHeader'
import {
  ORGANIZATION_API_ORG_LIST_ID,
  ORGANIZATION_API_ORG_TAG,
  organizationApiSlice,
  useCreateOrganizationMutation,
} from '../api/organizationApiSlice'
import keycloak from '../../keycloak-config'
import { keycloakLogin } from '../../generalSlices/userSlice'
import { AppDispatch } from '../../store'

export type AdminAddOrgForm = {
  name: string
  email: string
}

const AdminAddOrganization = () => {
  const [open, setOpen] = useState(true)
  const [isRefreshingSession, setIsRefreshingSession] = useState(false)
  const location = useLocation()
  const navigate = useNavigate()
  const previousSelectedOrgId = (location.state as { selectedOrgId?: number } | null)?.selectedOrgId
  const dispatch = useDispatch<AppDispatch>()
  const [createOrganization, { isLoading: isCreating }] = useCreateOrganizationMutation()
  const isPending = isCreating || isRefreshingSession
  const {
    register,
    handleSubmit,
    reset,
    formState: { errors },
  } = useForm<AdminAddOrgForm>({ mode: 'onChange' })

  const handleClose = (selectedOrgId = previousSelectedOrgId) => {
    setOpen(false)
    if (selectedOrgId === undefined) {
      navigate('/dashboard/admin/organizations')
    } else {
      navigate('/dashboard/admin/organizations', { state: { selectedOrgId } })
    }
  }

  const onSubmit = async (data: AdminAddOrgForm) => {
    try {
      const createdOrgId = await createOrganization(data).unwrap()
      toast.success('Organization Creation is successful.')
      setIsRefreshingSession(true)
      let sessionRefreshed = false
      try {
        await keycloak.updateToken(-1)
        if (!keycloak.token) {
          throw new Error('Keycloak did not provide a refreshed access token')
        }
        await dispatch(keycloakLogin(keycloak.token)).unwrap()
        // invalidate tags [{ type: ORGANIZATION_API_ORG_TAG, id: ORGANIZATION_API_ORG_LIST_ID }]
        // Invalidate the organization list cache
        dispatch(
          organizationApiSlice.util.invalidateTags([
            { type: ORGANIZATION_API_ORG_TAG, id: ORGANIZATION_API_ORG_LIST_ID },
          ])
        )
        sessionRefreshed = true
      } catch (error) {
        console.error('Organization was created, but the Keycloak session refresh failed:', error)
        toast.error('Organization created, but your session could not be refreshed. Please sign out and sign in again.')
      } finally {
        setIsRefreshingSession(false)
      }
      reset()
      handleClose(sessionRefreshed ? createdOrgId : undefined)
    } catch (error) {
      const message =
        error && typeof error === 'object' && 'data' in error && error.data && typeof error.data === 'object'
          ? ((error.data as { detail?: string; message?: string }).detail ??
            (error.data as { message?: string }).message)
          : undefined
      toast.error(
        'Failed to add organization due to error: ' +
          (message || (error instanceof Error ? error.message : 'Unknown error'))
      )
    }
  }

  return (
    <Dialog open={open}>
      <DialogContent sx={{ width: '600px', padding: '5px 10px' }}>
        <SideBarHeader
          onClick={() => handleClose()}
          closeButtonLabel="Close Add Organization"
          closeDisabled={isPending}
          title="Add Organization"
        />
        <Form
          id="add-organization-form"
          onSubmit={handleSubmit(onSubmit)}
          style={{ fontFamily: '"museo-slab", Arial, Helvetica, sans-serif' }}
        >
          <Form.Group controlId="name">
            <FormControl fullWidth margin="normal">
              <TextField
                label="Organization Name"
                placeholder="Enter Organization Name"
                color="info"
                variant="outlined"
                required
                {...register('name', {
                  required: 'Please enter the organization name',
                  pattern: {
                    value: /^(?=.*[A-Za-z0-9])[A-Za-z0-9 ]+$/,
                    message:
                      'Name must contain at least one letter or number and may contain only letters, numbers, and spaces',
                  },
                })}
                slotProps={{
                  inputLabel: {
                    shrink: true,
                  },
                }}
              />
              {errors.name && (
                <p className="errorMsg" role="alert">
                  {errors.name.message}
                </p>
              )}
            </FormControl>
            <FormControl fullWidth margin="normal">
              <TextField
                label="Organization Email"
                placeholder="Enter Organization Email"
                color="info"
                variant="outlined"
                required
                {...register('email', {
                  required: 'Please enter the organization email',
                  pattern: {
                    value: /^[^\s@]+@[^\s@]+\.[^\s@]+$/,
                    message: 'Please enter a valid organization email',
                  },
                })}
                type="email"
                slotProps={{
                  inputLabel: {
                    shrink: true,
                  },
                }}
              />
              {errors.email && (
                <p className="errorMsg" role="alert">
                  {errors.email.message}
                </p>
              )}
            </FormControl>
          </Form.Group>
        </Form>
      </DialogContent>
      <DialogActions sx={{ padding: '20px' }}>
        <Button
          onClick={() => handleClose()}
          disabled={isPending}
          variant="outlined"
          color="info"
          style={{ position: 'absolute', bottom: 10, left: 10 }}
          className="museo-slab capital-case"
        >
          Cancel
        </Button>
        <Button
          form="add-organization-form"
          type="submit"
          disabled={isPending}
          variant="contained"
          style={{ position: 'absolute', bottom: 10, right: 10 }}
          className="museo-slab capital-case"
        >
          {isRefreshingSession ? 'Refreshing session...' : isCreating ? 'Adding...' : 'Add Organization'}
        </Button>
      </DialogActions>
    </Dialog>
  )
}

export default AdminAddOrganization
