import { ChangeEvent, FormEvent, useRef, useState } from 'react'
import {
  Alert,
  Box,
  Button,
  Dialog,
  DialogActions,
  DialogContent,
  DialogContentText,
  DialogTitle,
  FormControl,
  FormHelperText,
  InputLabel,
  MenuItem,
  Select,
  Stack,
  Typography,
} from '@mui/material'
import toast from 'react-hot-toast'
import { ObuFirmwareFileNameCheck, ObuFirmwareManufacturerOption } from '../../models/ObuFirmware'
import { SideBarHeader } from '../../styles/components/SideBarHeader'
import {
  useCompleteObuFirmwareUploadMutation,
  useCreateObuFirmwareUploadUrlMutation,
  useGetObuFirmwareUploadOptionsQuery,
  useLazyCheckObuFirmwareFileNameQuery,
} from '../api/obuFirmwareApiSlice'
import { getErrorMessage } from '../adminFirmwareTab/firmwareUpload'
import FirmwareFilePicker from '../adminFirmwareTab/FirmwareFilePicker'
import FirmwareUploadProgress from '../adminFirmwareTab/FirmwareUploadProgress'
import { runSignedUpload, UploadStage } from '../adminFirmwareTab/signedUpload'

export const OBU_FIRMWARE_CONFLICT_MESSAGE =
  'A file with this name is already in storage. Delete it from the OBU firmware list, then upload it again.'

const ERROR_ALERT_SX = { color: 'error.light', borderColor: 'error.light', '& .MuiAlert-icon': { color: 'error.light' } }

// A network failure, timeout, or server error may succeed when retried; a 4xx
// response describes a problem with the upload that a retry would not fix. A proxy's
// HTML error page arrives as PARSING_ERROR with the HTTP status in originalStatus.
export const isTransientError = (error: unknown) => {
  if (typeof error !== 'object' || error === null || !('status' in error)) return false
  const { status, originalStatus } = error as { status: unknown; originalStatus?: unknown }
  const httpStatus = status === 'PARSING_ERROR' ? originalStatus : status
  return status === 'FETCH_ERROR' || status === 'TIMEOUT_ERROR' || (typeof httpStatus === 'number' && httpStatus >= 500)
}

type NameCheck =
  | { state: 'none' }
  | { state: 'checking' }
  | { state: 'accepted'; details: ObuFirmwareFileNameCheck }
  | { state: 'rejected'; message: string }

// The upload options pattern gives quick feedback; the API decides whether a name is accepted
export const localNameError = (manufacturer: ObuFirmwareManufacturerOption, fileName: string) => {
  if (fileName.length > manufacturer.max_file_name_length) {
    return `File names can be at most ${manufacturer.max_file_name_length} characters.`
  }
  let pattern: RegExp
  try {
    pattern = new RegExp(manufacturer.file_name_pattern)
  } catch {
    return null
  }
  return pattern.test(fileName)
    ? null
    : `${fileName} does not follow the ${manufacturer.name} OBU firmware naming convention. Upload the file with its original name from the manufacturer, for example ${manufacturer.example_file_name}.`
}

const describeFileSystem = (details: ObuFirmwareFileNameCheck) =>
  details.writable_system_partition ? 'Read-write' : 'Read-only'

const FileNameDetails = ({ details }: { details: ObuFirmwareFileNameCheck }) => (
  <Box
    component="dl"
    aria-label="Firmware details"
    sx={{ display: 'grid', gridTemplateColumns: 'max-content 1fr', columnGap: 2, rowGap: 0.5, m: 0 }}
  >
    {/* The API accepts only OBU firmware here, so the device type is not shown */}
    {[
      ['Variant', details.variant],
      ['Release', details.release_version],
      ['File system', describeFileSystem(details)],
      ['Secure boot', details.secure_boot ? 'Yes' : 'No'],
    ].map(([label, value]) => (
      <Box key={label} sx={{ display: 'contents' }}>
        <Typography component="dt" color="text.secondary">
          {label}
        </Typography>
        <Typography component="dd" sx={{ m: 0, overflowWrap: 'anywhere' }}>
          {value}
        </Typography>
      </Box>
    ))}
  </Box>
)

const submitLabel = (isWorking: boolean, retrying: boolean) => {
  if (isWorking) return retrying ? 'Verifying...' : 'Uploading...'
  return retrying ? 'Retry Verification' : 'Add Firmware'
}

type ConfirmCloseDialogProps = {
  open: boolean
  onKeepOpen: () => void
  onCloseForm: () => void
}

// A MUI dialog rather than confirmAlert, whose overlay would open behind the upload form's dialog
const ConfirmCloseDialog = ({ open, onKeepOpen, onCloseForm }: ConfirmCloseDialogProps) => (
  <Dialog
    open={open}
    onClose={onKeepOpen}
    maxWidth="xs"
    aria-labelledby="obu-firmware-confirm-close-title"
    aria-describedby="obu-firmware-confirm-close-message"
  >
    <DialogTitle id="obu-firmware-confirm-close-title">Close Without Verifying?</DialogTitle>
    <DialogContent>
      <DialogContentText id="obu-firmware-confirm-close-message">
        The file was uploaded but not verified. If you close this form, you can delete the file from the OBU firmware
        list once its upload link expires, then upload it again.
      </DialogContentText>
    </DialogContent>
    <DialogActions sx={{ padding: '20px' }}>
      <Button variant="outlined" color="info" className="museo-slab capital-case" onClick={onCloseForm}>
        Close Form
      </Button>
      <Button variant="contained" className="museo-slab capital-case" onClick={onKeepOpen}>
        Keep Open
      </Button>
    </DialogActions>
  </Dialog>
)

type ObuFirmwareUploadFormProps = {
  open: boolean
  onClose: () => void
  onSuccess: () => void
}

const ObuFirmwareUploadForm = ({ open, onClose, onSuccess }: ObuFirmwareUploadFormProps) => {
  const [selectedName, setSelectedName] = useState('')
  const [file, setFile] = useState<File | null>(null)
  const [nameCheck, setNameCheck] = useState<NameCheck>({ state: 'none' })
  const [stage, setStage] = useState<UploadStage>('idle')
  const [progress, setProgress] = useState(0)
  const [errorMessage, setErrorMessage] = useState('')
  // Only the latest file's check may update the form
  const latestCheck = useRef(0)
  // The upload whose file is in storage but whose verification failed, so it can
  // be verified again without uploading the file again
  const [unverifiedUploadId, setUnverifiedUploadId] = useState<string | null>(null)
  const [confirmingClose, setConfirmingClose] = useState(false)

  const [checkFileName] = useLazyCheckObuFirmwareFileNameQuery()
  const [createUploadUrl] = useCreateObuFirmwareUploadUrlMutation()
  const [completeUpload] = useCompleteObuFirmwareUploadMutation()
  const {
    data: uploadOptions,
    isLoading: isLoadingOptions,
    isError: isOptionsError,
  } = useGetObuFirmwareUploadOptionsQuery(undefined, { skip: !open })
  const manufacturers = uploadOptions?.manufacturers ?? []
  // With a single supported manufacturer there is nothing to choose
  const manufacturerName = selectedName || (manufacturers.length === 1 ? manufacturers[0].name : '')
  const manufacturer = manufacturers.find((option) => option.name === manufacturerName)

  const isWorking = !['idle', 'complete'].includes(stage)
  // The manufacturer and file stay as they are while an upload can still be verified,
  // since the upload's ID would be lost
  const isLocked = isWorking || unverifiedUploadId != null
  const closeDialog = () => {
    if (isWorking) return
    if (unverifiedUploadId) {
      setConfirmingClose(true)
    } else {
      onClose()
    }
  }

  const resetFile = () => {
    latestCheck.current += 1
    setFile(null)
    setNameCheck({ state: 'none' })
    setErrorMessage('')
    setProgress(0)
    setStage('idle')
    setUnverifiedUploadId(null)
  }

  const selectFile = async (event: ChangeEvent<HTMLInputElement>) => {
    const selectedFile = event.target.files?.[0] ?? null
    // Clear the input so choosing the same file again checks its name again
    event.target.value = ''
    resetFile()
    if (!selectedFile || !manufacturer) return
    setFile(selectedFile)

    const localError = localNameError(manufacturer, selectedFile.name)
    if (localError) {
      setNameCheck({ state: 'rejected', message: localError })
      return
    }

    const check = latestCheck.current
    setNameCheck({ state: 'checking' })
    try {
      const details = await checkFileName({
        manufacturer_name: manufacturer.name,
        file_name: selectedFile.name,
      }).unwrap()
      if (check === latestCheck.current) setNameCheck({ state: 'accepted', details })
    } catch (error) {
      if (check === latestCheck.current) setNameCheck({ state: 'rejected', message: getErrorMessage(error) })
    }
  }

  const finishUpload = () => {
    toast.success('OBU firmware uploaded and verified. Publish it to offer it to OBUs.')
    onSuccess()
  }

  // Keeps an upload that reached storage for another verification attempt when the
  // failure may be temporary, such as a timeout of the completion request
  const handleVerificationFailure = (uploadId: string, error: unknown) => {
    setStage('idle')
    if (isTransientError(error)) {
      setUnverifiedUploadId(uploadId)
      const message = getErrorMessage(error)
      const sentence = /[.!?]$/.test(message) ? message : `${message}.`
      setErrorMessage(`${sentence} The file was uploaded. Retry verification to add it.`)
    } else {
      setUnverifiedUploadId(null)
      setErrorMessage(getErrorMessage(error))
    }
  }

  const retryVerification = async () => {
    if (!unverifiedUploadId) return
    setErrorMessage('')
    setStage('verifying')
    try {
      const verification = await completeUpload(unverifiedUploadId).unwrap()
      if (verification.status !== 'VERIFIED') {
        throw new Error('The firmware API did not verify the uploaded file.')
      }
      setStage('complete')
      finishUpload()
    } catch (error) {
      handleVerificationFailure(unverifiedUploadId, error)
    }
  }

  const submitUpload = async (event: FormEvent) => {
    event.preventDefault()
    if (!file || !manufacturer || nameCheck.state !== 'accepted') return
    if (unverifiedUploadId) {
      await retryVerification()
      return
    }
    setErrorMessage('')
    setProgress(0)

    // Set once the file is in storage and its verification is requested
    const uploaded: { id: string | null } = { id: null }
    try {
      await runSignedUpload({
        file,
        requestUploadUrl: (upload) => createUploadUrl({ manufacturer_name: manufacturer.name, ...upload }).unwrap(),
        completeUpload: (uploadId) => {
          uploaded.id = uploadId
          return completeUpload(uploadId).unwrap()
        },
        onStage: setStage,
        onProgress: setProgress,
        conflictMessage: OBU_FIRMWARE_CONFLICT_MESSAGE,
      })
      finishUpload()
    } catch (error) {
      if (uploaded.id) {
        handleVerificationFailure(uploaded.id, error)
        return
      }
      setStage('idle')
      setErrorMessage(getErrorMessage(error))
    }
  }

  return (
    <Dialog open={open} onClose={closeDialog}>
      <DialogContent sx={{ width: '600px', padding: '5px 10px' }}>
        <SideBarHeader onClick={closeDialog} title="Add OBU Firmware" closeButtonLabel="Close" />
        <Box id="add-obu-firmware-form" component="form" onSubmit={submitUpload}>
          <Stack spacing={2.5}>
            <Typography color="text.secondary">
              Upload OBU firmware with its original file name from the manufacturer. OBUs choose firmware by the build
              and release in the name. Uploaded firmware is offered to OBUs only after it is published.
            </Typography>
            <FormControl required disabled={isLocked || isLoadingOptions || isOptionsError || !manufacturers.length}>
              <InputLabel id="obu-firmware-manufacturer-label">Manufacturer</InputLabel>
              <Select
                required
                labelId="obu-firmware-manufacturer-label"
                label="Manufacturer"
                value={manufacturerName}
                onChange={(event) => {
                  setSelectedName(event.target.value)
                  resetFile()
                }}
              >
                {manufacturers.map((option) => (
                  <MenuItem key={option.manufacturer_id} value={option.name}>
                    {option.name}
                  </MenuItem>
                ))}
              </Select>
              {isLoadingOptions && <FormHelperText>Loading manufacturers...</FormHelperText>}
              {!isLoadingOptions && !isOptionsError && !manufacturers.length && (
                <FormHelperText>No manufacturers accept OBU firmware uploads.</FormHelperText>
              )}
            </FormControl>
            {/* A new manufacturer gets a new picker, which clears the chosen file */}
            <FirmwareFilePicker
              key={manufacturerName}
              file={file}
              accept={manufacturer?.file_extension}
              disabled={isLocked || !manufacturer}
              onChange={(event) => void selectFile(event)}
            />
            {manufacturer && (
              <FormHelperText sx={{ overflowWrap: 'anywhere' }}>
                {`${manufacturer.file_extension} file, for example ${manufacturer.example_file_name}`}
              </FormHelperText>
            )}
            {nameCheck.state === 'checking' && <Typography color="text.secondary">Checking file name...</Typography>}
            {nameCheck.state === 'accepted' && <FileNameDetails details={nameCheck.details} />}
            {nameCheck.state === 'rejected' && (
              <Alert severity="error" variant="outlined" sx={ERROR_ALERT_SX}>
                {nameCheck.message}
              </Alert>
            )}
            {isOptionsError && (
              <Alert severity="error" variant="outlined" sx={ERROR_ALERT_SX}>
                Unable to load OBU firmware manufacturers. Close and reopen this form to try again.
              </Alert>
            )}

            <FirmwareUploadProgress stage={stage} progress={progress} />

            {errorMessage && (
              <Alert severity="error" variant="outlined" sx={ERROR_ALERT_SX}>
                {errorMessage}
              </Alert>
            )}
          </Stack>
        </Box>
      </DialogContent>
      <DialogActions sx={{ padding: '20px', mt: 1 }}>
        <Button
          variant="outlined"
          color="info"
          className="museo-slab capital-case"
          disabled={isWorking}
          onClick={closeDialog}
        >
          Cancel
        </Button>
        <Button
          form="add-obu-firmware-form"
          type="submit"
          variant="contained"
          className="museo-slab capital-case"
          disabled={isWorking || nameCheck.state !== 'accepted'}
        >
          {submitLabel(isWorking, unverifiedUploadId != null)}
        </Button>
      </DialogActions>
      <ConfirmCloseDialog
        open={confirmingClose}
        onKeepOpen={() => setConfirmingClose(false)}
        onCloseForm={onClose}
      />
    </Dialog>
  )
}

export default ObuFirmwareUploadForm
