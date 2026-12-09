import { ChangeEvent } from 'react'
import { Button, Stack, Typography } from '@mui/material'
import { Upload } from '../../icons/upload'
import { formatFileSize } from './firmwareUpload'

type FirmwareFilePickerProps = {
  file: File | null
  accept?: string
  disabled: boolean
  onChange: (event: ChangeEvent<HTMLInputElement>) => void
}

// Chooses a firmware file and shows the chosen file's name and size
const FirmwareFilePicker = ({ file, accept, disabled, onChange }: FirmwareFilePickerProps) => (
  <Stack direction={{ xs: 'column', sm: 'row' }} spacing={2} alignItems={{ sm: 'center' }}>
    <Button
      component="label"
      variant="outlined"
      color="info"
      startIcon={<Upload />}
      sx={{ flexShrink: 0, whiteSpace: 'nowrap' }}
      disabled={disabled}
    >
      <span>Choose File</span>
      <input hidden type="file" accept={accept} disabled={disabled} onChange={onChange} />
    </Button>
    {file ? (
      <Stack direction="row" spacing={0.5} sx={{ minWidth: 0, flex: 1 }}>
        <Typography noWrap title={file.name} sx={{ minWidth: 0 }}>
          {file.name}
        </Typography>
        <Typography sx={{ flexShrink: 0, whiteSpace: 'nowrap' }}>({formatFileSize(file.size)})</Typography>
      </Stack>
    ) : (
      <Typography color="text.secondary">No file selected</Typography>
    )}
  </Stack>
)

export default FirmwareFilePicker
