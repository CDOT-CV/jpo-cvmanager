import { fireEvent, render, screen } from '@testing-library/react'
import { Provider } from 'react-redux'
import SnmpwalkItem, { SnmpwalkItemProps } from './SnmpwalkItem'
import { setupStore } from '../store'
import { replaceChaoticIds } from '../utils/test-utils'

const emptyContent = { 'Message Type': '', IP: '', Port: 0, 'Start DateTime': '', 'End DateTime': '', 'Config Active': '' }

const itemElement = (props: Partial<SnmpwalkItemProps> = {}, superUser = false) => (
  <Provider store={setupStore({ user: { value: { authLoginData: { data: { super_user: superUser } } } } })}>
    <SnmpwalkItem content={emptyContent} index={''} handleDelete={() => ({})} {...props} />
  </Provider>
)

it('should take a snapshot', () => {
  const { container } = render(itemElement())

  expect(replaceChaoticIds(container)).toMatchSnapshot()
})

it.each([true, false])('marks invalid rows and allows deletion only with readable guards (%s)', (deletable) => {
  const remove = jest.fn()
  render(
    itemElement({
      index: '1',
      handleDelete: remove,
      content: {
        'Message Type': 'MAP', IP: '198.51.100.3', Port: 80,
        'Start DateTime': 'Unknown', 'End DateTime': 'Unknown', 'Config Active': 'Unknown',
        validationError: 'Incomplete forwarding row', deletable,
      },
    })
  )
  expect(screen.getByRole('alert')).toHaveTextContent('Invalid configuration: Incomplete forwarding row')
  const button = screen.getByRole('button', { name: 'Delete' })
  fireEvent.click(button)
  if (deletable) {
    expect(button).not.toBeDisabled()
    expect(remove).toHaveBeenCalledTimes(1)
  } else {
    expect(button).toBeDisabled()
    expect(remove).not.toHaveBeenCalled()
    expect(screen.getByRole('alert')).toHaveTextContent('manual repair is required')
  }
})

it('shows the Delete button to the owner organization only', () => {
  const { rerender } = render(itemElement())
  expect(screen.getByRole('button', { name: 'Delete' })).toBeInTheDocument()

  rerender(itemElement({ isOwnerOrg: false }))
  expect(screen.queryByRole('button', { name: 'Delete' })).not.toBeInTheDocument()
})

it('shows the Delete button to a super user even when another organization owns the RSU', () => {
  render(itemElement({ isOwnerOrg: false }, true))
  expect(screen.getByRole('button', { name: 'Delete' })).toBeInTheDocument()
})
