import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { vi } from 'vitest'
import AdminTable from './AdminTable'
import { replaceChaoticIds } from '../utils/test-utils'
import { ThemeProvider } from '@mui/material'
import { testTheme } from '../styles'
import { useState } from 'react'

it('should take a snapshot', () => {
  const { container } = render(
    <ThemeProvider theme={testTheme}>
      <AdminTable actions={[]} columns={[]} data={[]} title={''} />
    </ThemeProvider>
  )

  expect(replaceChaoticIds(container)).toMatchSnapshot()
})

it('shows an empty table as a single row rather than a page of blank rows', async () => {
  const handleQueryChange = vi.fn().mockResolvedValue({ data: [], page: 0, totalCount: 0 })

  render(
    <ThemeProvider theme={testTheme}>
      <AdminTable
        actions={[]}
        columns={[{ title: 'Name', field: 'name' }]}
        defaultPageSize={25}
        handleQueryChange={handleQueryChange}
        title=""
      />
    </ThemeProvider>
  )

  const message = await screen.findByText('No records to display')
  const emptyRow = message.closest('tr') as HTMLElement
  expect(emptyRow.style.height).not.toBe('')
  expect(parseFloat(emptyRow.style.height)).toBeLessThan(100)
})

it('debounces server-side search and submits only the final value', async () => {
  const handleQueryChange = vi.fn().mockResolvedValue({ data: [], page: 0, totalCount: 0 })

  render(
    <ThemeProvider theme={testTheme}>
      <AdminTable actions={[]} columns={[]} handleQueryChange={handleQueryChange} title="" />
    </ThemeProvider>
  )
  await waitFor(() => expect(handleQueryChange).toHaveBeenCalled())
  handleQueryChange.mockClear()

  fireEvent.change(screen.getByPlaceholderText('Search'), { target: { value: 'firm' } })
  fireEvent.change(screen.getByPlaceholderText('Search'), { target: { value: 'firmware' } })

  await waitFor(() => expect(handleQueryChange).toHaveBeenCalledTimes(1))
  expect(handleQueryChange).toHaveBeenCalledWith(expect.objectContaining({ page: 0, search: 'firmware' }))
})

it('preserves selected rows across server-side pages', async () => {
  const rows = [{ ip: 'rsu-1' }, { ip: 'rsu-2' }]
  const deleteSelected = vi.fn()
  const handleQueryChange = vi.fn(async (query) => ({
    data: [rows[query.page]],
    page: query.page,
    totalCount: rows.length,
  }))

  const SelectionTable = () => {
    const [selectedRows, setSelectedRows] = useState<any[]>([])
    return (
      <>
        <output data-testid="selected-rows">{selectedRows.map((row) => row.ip).join(',')}</output>
        <AdminTable
          actions={[
            {
              icon: () => null,
              iconProps: { itemType: 'contained', title: 'Delete Selected RSUs' },
              position: 'toolbarOnSelect',
              onClick: deleteSelected,
            },
          ]}
          columns={[{ title: 'IP Address', field: 'ip' }]}
          title=""
          handleQueryChange={handleQueryChange}
          defaultPageSize={1}
          pageSizeOptions={[1]}
          selectionKeyField="ip"
          selectedRows={selectedRows}
          onSelectionChange={setSelectedRows}
        />
      </>
    )
  }

  render(
    <ThemeProvider theme={testTheme}>
      <SelectionTable />
    </ThemeProvider>
  )

  const selectVisibleRow = (ip: string) => {
    const row = screen.getByText(ip, { selector: 'td' }).closest('tr')
    if (!row) {
      throw new Error(`Could not find table row for ${ip}`)
    }
    fireEvent.click(within(row).getByRole('checkbox'))
  }

  await screen.findByText('rsu-1')
  selectVisibleRow('rsu-1')
  await waitFor(() => expect(screen.getByTestId('selected-rows').textContent).toBe('rsu-1'))
  expect(screen.getByRole('heading', { name: '1 row(s) selected' })).toBeInTheDocument()
  expect(
    within(screen.getByRole('button', { name: 'Delete Selected RSUs' })).getByTestId('DeleteOutlineIcon')
  ).toBeInTheDocument()

  fireEvent.click(screen.getByRole('button', { name: 'Next Page' }))
  await screen.findByText('rsu-2')
  expect(screen.getByTestId('selected-rows')).toHaveTextContent('rsu-1')
  expect(screen.getByRole('heading', { name: '1 row(s) selected' })).toBeInTheDocument()
  expect(screen.getByRole('button', { name: 'Delete Selected RSUs' })).toBeEnabled()
  selectVisibleRow('rsu-2')
  await waitFor(() => expect(screen.getByTestId('selected-rows').textContent).toBe('rsu-1,rsu-2'))
  expect(screen.getByRole('heading', { name: '2 row(s) selected' })).toBeInTheDocument()
  fireEvent.click(screen.getByRole('button', { name: 'Delete Selected RSUs' }))
  expect(deleteSelected).toHaveBeenCalledWith(expect.anything(), rows.map((row) => expect.objectContaining(row)))

  fireEvent.click(screen.getByRole('button', { name: 'Previous Page' }))
  await screen.findByText('rsu-1')
  const row = screen.getByText('rsu-1').closest('tr')
  expect(row && within(row).getByRole('checkbox')).toBeChecked()

  selectVisibleRow('rsu-1')
  expect(screen.getByTestId('selected-rows')).toHaveTextContent(/^rsu-2$/)
  expect(screen.getByRole('heading', { name: '1 row(s) selected' })).toBeInTheDocument()
  fireEvent.click(screen.getByRole('button', { name: 'Next Page' }))
  const secondRow = (await screen.findByRole('cell', { name: 'rsu-2' })).closest('tr')!
  expect(within(secondRow).getByRole('checkbox')).toBeChecked()
  selectVisibleRow('rsu-2')
  expect(screen.queryByRole('heading', { name: /row\(s\) selected/ })).not.toBeInTheDocument()
  expect(screen.queryByRole('button', { name: 'Delete Selected RSUs' })).not.toBeInTheDocument()
})

it('reports the selected rows when no selection key is configured', () => {
  const onSelectionChange = vi.fn()
  render(
    <ThemeProvider theme={testTheme}>
      <AdminTable
        actions={[]}
        columns={[{ title: 'Name', field: 'name' }]}
        data={[{ id: 1, name: 'First' }]}
        onSelectionChange={onSelectionChange}
        title=""
      />
    </ThemeProvider>
  )

  const row = screen.getByText('First').closest('tr')!
  fireEvent.click(within(row).getByRole('checkbox'))
  expect(onSelectionChange).toHaveBeenLastCalledWith([expect.objectContaining({ id: 1, name: 'First' })])
  fireEvent.click(within(row).getByRole('checkbox'))
  expect(onSelectionChange).toHaveBeenLastCalledWith([])
})
