import { useSelector } from 'react-redux'
import { Alert } from '@mui/material'
import { selectAuthLoginData, selectOrganizationName } from '../../generalSlices/userSlice'
import {
  canViewOrganizationCredentials,
  CredentialTables,
} from '../adminOrganizationTabCredential/AdminOrganizationTabCredential'

import '../adminRsuTab/Admin.css'

/**
 * Admin tab for the SSH and SNMP credentials of the organization selected in the header, the same
 * scope as the RSUs tab. The Organizations tab shows the same tables for the organization being viewed.
 */
const AdminCredentialTab = () => {
  const authLoginData = useSelector(selectAuthLoginData)
  const organization = useSelector(selectOrganizationName) ?? ''

  return (
    <div className="scroll-div-tab">
      {canViewOrganizationCredentials(authLoginData, organization) ? (
        <CredentialTables selectedOrg={organization} />
      ) : (
        <Alert severity="info" sx={{ margin: '16px' }}>
          Only administrators of {organization || 'the selected organization'} can manage its RSU credentials.
        </Alert>
      )}
    </div>
  )
}

export default AdminCredentialTab
