import { MutableRefObject, useRef, useState } from 'react'
import { Action } from '@material-table/core'
import { FormControl, InputLabel, MenuItem, Select } from '@mui/material'

type ToolbarFilterProps<Value extends string> = {
  // Prefix of the label's element ID, unique on the page
  id: string
  label: string
  tooltip: string
  // The option with an empty value, which is chosen at first, stands for no filter
  options: { value: Value | ''; label: string }[]
  minWidth: number
  disabled?: boolean
}

/**
 * A dropdown filter for an AdminTable toolbar. Choosing an option reloads the table
 * from its first page. The table's data loader reads the chosen value from `valueRef`,
 * which is up to date before that reload starts, and `action` goes in the table's actions.
 */
export const useToolbarFilter = <Value extends string>(
  tableRef: MutableRefObject<any>,
  { id, label, tooltip, options, minWidth, disabled }: ToolbarFilterProps<Value>
) => {
  const valueRef = useRef<Value | ''>('')
  const [value, setValue] = useState<Value | ''>('')

  const action: Action<any> = {
    position: 'toolbar',
    icon: () => null,
    tooltip,
    iconProps: {
      itemType: 'custom',
      render: () => (
        <FormControl size="small" sx={{ minWidth, mx: 0.5 }} disabled={disabled}>
          <InputLabel id={`${id}-label`}>{label}</InputLabel>
          <Select
            labelId={`${id}-label`}
            label={label}
            value={value}
            onChange={(event) => {
              const chosen = event.target.value as Value | ''
              valueRef.current = chosen
              setValue(chosen)
              tableRef.current?.onQueryChange({ page: 0 })
            }}
          >
            {options.map((option) => (
              <MenuItem key={option.value} value={option.value}>
                {option.label}
              </MenuItem>
            ))}
          </Select>
        </FormControl>
      ),
    } as any,
    onClick: () => undefined,
  }

  return { valueRef, action }
}

type ManufacturerFilterProps = {
  id: string
  manufacturers: { name: string }[] | undefined
  disabled?: boolean
}

// A toolbar filter by manufacturer name
export const useManufacturerFilter = (
  tableRef: MutableRefObject<any>,
  { id, manufacturers = [], disabled }: ManufacturerFilterProps
) =>
  useToolbarFilter<string>(tableRef, {
    id,
    label: 'Manufacturer',
    tooltip: 'Filter by manufacturer',
    options: [
      { value: '', label: 'All manufacturers' },
      ...manufacturers.map(({ name }) => ({ value: name, label: name })),
    ],
    minWidth: 210,
    disabled,
  })
