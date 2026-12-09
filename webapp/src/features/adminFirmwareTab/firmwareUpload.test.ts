import { afterEach, beforeEach, vi } from 'vitest'
import { Blob as NodeBlob } from 'node:buffer'
import { FirmwareUploadUrl } from '../../models/Firmware'
import {
  calculateFileChecksum,
  formatFileSize,
  getErrorMessage,
  getObjectStorageUploadError,
  uploadFileToSignedUrl,
} from './firmwareUpload'

class FakeXMLHttpRequest {
  static instances: FakeXMLHttpRequest[] = []

  method = ''
  url = ''
  status = 0
  body: Document | XMLHttpRequestBodyInit | null = null
  headers = new Map<string, string>()
  upload = {
    onprogress: null as ((event: ProgressEvent) => void) | null,
  }
  onerror: (() => void) | null = null
  onabort: (() => void) | null = null
  onload: (() => void) | null = null

  constructor() {
    FakeXMLHttpRequest.instances.push(this)
  }

  open(method: string, url: string) {
    this.method = method
    this.url = url
  }

  setRequestHeader(name: string, value: string) {
    this.headers.set(name, value)
  }

  send(body: Document | XMLHttpRequestBodyInit | null) {
    this.body = body
  }
}

const uploadInstructions: FirmwareUploadUrl = {
  upload_id: 'c8ddabda-d98c-4b2d-b719-c79f180f5801',
  upload_url: 'https://storage.googleapis.com/signed',
  method: 'PUT',
  object_name: 'Commsignia/ITS-RS4-M/y20.97.0/y20.97.0.tar.sig',
  expires_at: '2026-09-03T23:00:00Z',
  required_headers: {
    'Content-Type': 'application/octet-stream',
    'x-goog-hash': 'crc32c=4waSgw==',
    'x-goog-if-generation-match': '0',
  },
}

describe('calculateFileChecksum', () => {
  // jsdom's Blob lacks arrayBuffer; Node's implementation supplies the browser API.
  beforeEach(() => vi.stubGlobal('Blob', NodeBlob))
  afterEach(() => vi.unstubAllGlobals())

  it('calculates the canonical base64 CRC32C checksum', async () => {
    const file = new Blob(['123456789'])

    await expect(calculateFileChecksum(file, 'CRC32C')).resolves.toBe('4waSgw==')
  })

  it('calculates the CRC32C checksum for an empty file', async () => {
    const file = new Blob([])

    await expect(calculateFileChecksum(file, 'CRC32C')).resolves.toBe('AAAAAA==')
  })

  it('reports a file read failure', async () => {
    const file = new Blob(['firmware'])
    vi.spyOn(file, 'slice').mockReturnValue({
      arrayBuffer: vi.fn().mockRejectedValue(new Error('Read failed')),
    } as unknown as Blob)
    await expect(calculateFileChecksum(file, 'CRC32C')).rejects.toThrow('The firmware file could not be read.')
  })

  it('preserves the checksum across chunk boundaries', async () => {
    const file = new Blob([new Uint8Array(4 * 1024 * 1024 + 9)])
    const slice = vi.spyOn(file, 'slice')

    // Reference value from java.util.zip.CRC32C for this zero-filled payload.
    await expect(calculateFileChecksum(file, 'CRC32C')).resolves.toBe('cjjDGg==')
    expect(slice).toHaveBeenCalledTimes(2)
    expect(slice).toHaveBeenNthCalledWith(1, 0, 4 * 1024 * 1024)
    expect(slice).toHaveBeenNthCalledWith(2, 4 * 1024 * 1024, 8 * 1024 * 1024)
  })
})

describe('getObjectStorageUploadError', () => {
  it.each([409, 412])('describes an existing object for HTTP %s', (status) => {
    expect(getObjectStorageUploadError(status).message).toBe(
      'Firmware already exists for this manufacturer, model, and version. Change the version and try again.'
    )
  })

  it('retains the status for other object-storage failures', () => {
    expect(getObjectStorageUploadError(503).message).toBe('Object storage rejected the file upload (HTTP 503).')
  })

  it('describes an existing object with a workflow-specific message', () => {
    expect(getObjectStorageUploadError(412, 'An OBU firmware file with this name already exists.').message).toBe(
      'An OBU firmware file with this name already exists.'
    )
    expect(getObjectStorageUploadError(503, 'unused').message).toBe('Object storage rejected the file upload (HTTP 503).')
  })
})

describe('getErrorMessage', () => {
  it('reads errors, API problem details, and plain response bodies', () => {
    expect(getErrorMessage(new Error('read failed'))).toBe('read failed')
    expect(getErrorMessage({ data: { detail: 'already exists' } })).toBe('already exists')
    expect(getErrorMessage({ data: { message: 'bad request' } })).toBe('bad request')
    expect(getErrorMessage({ data: {} })).toBe('The firmware API rejected the request.')
    expect(getErrorMessage({ data: 'Bad gateway' })).toBe('Bad gateway')
    expect(getErrorMessage({ status: 'PARSING_ERROR', originalStatus: 504, data: '<html>Gateway Timeout</html>' })).toBe(
      'The firmware API returned an unexpected response (HTTP 504).'
    )
    expect(getErrorMessage({ status: 'PARSING_ERROR', data: '' })).toBe('The firmware API returned an unexpected response.')
    expect(getErrorMessage(undefined)).toBe('An unexpected error occurred while uploading the firmware.')
  })
})

describe('formatFileSize', () => {
  it.each([
    [0, '0 bytes'],
    [1, '1 byte'],
    [1024, '1 KB'],
    [1536, '1.5 KB'],
    [1024 ** 2, '1 MB'],
    [1024 ** 3, '1 GB'],
  ])('formats %s bytes as %s', (bytes, expected) => {
    expect(formatFileSize(bytes)).toBe(expected)
  })
})

describe('uploadFileToSignedUrl', () => {
  beforeEach(() => {
    FakeXMLHttpRequest.instances = []
    vi.stubGlobal('XMLHttpRequest', FakeXMLHttpRequest)
  })

  afterEach(() => vi.unstubAllGlobals())

  it('sends the file using every signed upload instruction and reports progress', async () => {
    const file = new File(['firmware'], 'firmware.tar.sig', { type: 'application/octet-stream' })
    const onProgress = vi.fn()

    const upload = uploadFileToSignedUrl(file, uploadInstructions, onProgress)
    const request = FakeXMLHttpRequest.instances[0]

    expect(request.method).toBe('PUT')
    expect(request.url).toBe(uploadInstructions.upload_url)
    expect(request.headers).toEqual(new Map(Object.entries(uploadInstructions.required_headers)))
    expect(request.body).toBe(file)

    request.upload.onprogress?.({ lengthComputable: true, loaded: 4, total: 9 } as ProgressEvent)
    expect(onProgress).toHaveBeenCalledWith(44)

    request.status = 204
    request.onload?.()

    await expect(upload).resolves.toBeUndefined()
    expect(onProgress).toHaveBeenLastCalledWith(100)
  })

  it('maps a GCS precondition failure to the existing-file error', async () => {
    const upload = uploadFileToSignedUrl(
      new File(['firmware'], 'firmware.tar.sig'),
      uploadInstructions,
      vi.fn()
    )
    const request = FakeXMLHttpRequest.instances[0]

    request.status = 412
    request.onload?.()

    await expect(upload).rejects.toThrow('Firmware already exists for this manufacturer, model, and version')
  })

  it('uses the given conflict message for an existing object', async () => {
    const upload = uploadFileToSignedUrl(
      new File(['firmware'], 'firmware.tar.sig'),
      uploadInstructions,
      vi.fn(),
      'An OBU firmware file with this name already exists.'
    )
    const request = FakeXMLHttpRequest.instances[0]

    request.status = 409
    request.onload?.()

    await expect(upload).rejects.toThrow('An OBU firmware file with this name already exists.')
  })

  it('reports network errors and upload cancellation distinctly', async () => {
    const networkUpload = uploadFileToSignedUrl(
      new File(['firmware'], 'firmware.tar.sig'),
      uploadInstructions,
      vi.fn()
    )
    FakeXMLHttpRequest.instances[0].onerror?.()
    await expect(networkUpload).rejects.toThrow('could not reach object storage')

    const cancelledUpload = uploadFileToSignedUrl(
      new File(['firmware'], 'firmware.tar.sig'),
      uploadInstructions,
      vi.fn()
    )
    FakeXMLHttpRequest.instances[1].onabort?.()
    await expect(cancelledUpload).rejects.toThrow('was cancelled')
  })
})
