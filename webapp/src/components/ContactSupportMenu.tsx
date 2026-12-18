import { useState } from 'react'
import { Form } from 'react-bootstrap'
import { useForm } from 'react-hook-form'

import 'react-widgets/styles.css'

import './css/ContactSupportMenu.css'
import toast from 'react-hot-toast'
import { Alert, Button, Dialog, DialogActions, DialogContent, DialogTitle, Typography } from '@mui/material'
import { AdminButton } from '../styles/components/AdminButton'
import '../styles/fonts/museo-slab.css'
import EnvironmentVars from '../EnvironmentVars'
import { useSendContactSupportEmailMutation } from '../features/api/emailApiSlice'
import { getSupportRecaptchaToken } from '../utils/recaptcha'

type Props = {
  getAccessToken?: () => Promise<string | undefined>
}

const ContactSupportMenu = ({ getAccessToken }: Props) => {
  const [open, setOpen] = useState(false)
  const verificationRequired = Boolean(getAccessToken) && EnvironmentVars.ENABLE_SUPPORT_REQUEST_RECAPTCHA
  const siteKey = EnvironmentVars.RECAPTCHA_SITE_KEY?.trim()
  const verificationUnavailable = verificationRequired && !siteKey

  const {
    register,
    handleSubmit,
    reset,
    formState: { errors, isSubmitting },
  } = useForm<SupportRequestEmailContents>()

  const [submitSupportRequest] = useSendContactSupportEmailMutation()

  const onSubmit = async (data: SupportRequestEmailContents) => {
    if (verificationUnavailable) return

    try {
      const accessToken = await getAccessToken?.()
      if (getAccessToken && !accessToken) {
        toast.error('Your sign-in session has expired. Sign in again to contact support.')
        return
      }

      const recaptchaToken = verificationRequired ? await getSupportRecaptchaToken(siteKey) : undefined
      const response = await submitSupportRequest({
        emailContents: data,
        accessToken,
        recaptchaToken,
      }).unwrap()

      // Nothing sent and nothing failed means no one received the request.
      if (!(response.failureCount === 0 && response.successCount > 0)) {
        toast.error('Failed to send support request')
        return
      }

      toast.success('Successfully sent support request')
      reset()
      setOpen(false)
    } catch (error) {
      const status = typeof error === 'object' && error !== null && 'status' in error ? error.status : undefined
      if (status === 403 && verificationRequired) {
        toast.error('Complete the human verification again and retry.')
      } else if (status === 429) {
        toast.error('Too many support requests. Please try again later.')
      } else {
        toast.error('Failed to send support request. Please try again later.')
      }
    }
  }

  if (!open) {
    return (
      <div className="contactWrapper">
        <Button variant="contained" onClick={() => setOpen(true)}>
          Contact Support
        </Button>
      </div>
    )
  }

  return (
    <Dialog open>
      <DialogTitle>Contact Support</DialogTitle>
      <DialogContent>
        <Form
          id="contact-support-form"
          onSubmit={handleSubmit(onSubmit)}
          style={{ fontFamily: '"museo-slab", Arial, Helvetica, sans-serif' }}
        >
          <Form.Group className="mb-3" controlId="email">
            <Form.Label className="label">Your Email</Form.Label>
            <Form.Control
              type="email"
              placeholder="Enter your email (Required)"
              {...register('email', {
                required: 'Email is required',
              })}
            />
            {errors.email && <Form.Text className="text-danger">{errors.email.message}</Form.Text>}
          </Form.Group>
          <Form.Group className="mb-3" controlId="subject">
            <Form.Label className="label">Subject</Form.Label>
            <Form.Control
              type="text"
              placeholder="Enter your subject (Required)"
              {...register('subject', {
                required: 'Subject is required',
              })}
            />
            {errors.subject && <Form.Text className="text-danger">{errors.subject.message}</Form.Text>}
          </Form.Group>
          <Form.Group className="mb-3" controlId="message">
            <Form.Label className="label">Message</Form.Label>
            <Form.Control
              as="textarea"
              rows={5}
              placeholder="Enter your message (Required)"
              {...register('message', {
                required: 'Message is required',
              })}
            />
            {errors.message && <Form.Text className="text-danger">{errors.message.message}</Form.Text>}
          </Form.Group>
          {verificationRequired && siteKey && (
            <Typography component="p" variant="caption" color="text.secondary">
              This site is protected by reCAPTCHA
            </Typography>
          )}
          {verificationUnavailable && (
            <Alert severity="error">Human verification is currently unavailable.</Alert>
          )}
        </Form>
      </DialogContent>
      <DialogActions>
        <AdminButton disabled={isSubmitting} onClick={() => setOpen(false)}>
          Close
        </AdminButton>
        <AdminButton
          disabled={verificationUnavailable}
          loading={isSubmitting}
          loadingPosition="start"
          form="contact-support-form"
          type="submit"
        >
          {isSubmitting ? 'Sending...' : 'Send Email'}
        </AdminButton>
      </DialogActions>
    </Dialog>
  )
}

export default ContactSupportMenu
