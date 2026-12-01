export const mapPanelTableFrameSx = { border: 1, borderColor: 'divider', borderRadius: 1 }

export const mapPanelTableSx = {
  tableLayout: 'fixed',
  '& .MuiTableCell-root': { px: 0.75, py: 1, overflowWrap: 'anywhere' },
  '& .MuiTableCell-head': { bgcolor: 'custom.tableHeaderBackground', textTransform: 'uppercase' },
} as const

export const mapPanelTableSortSx = {
  '& .MuiTableSortLabel-root': { position: 'relative', textAlign: 'center', textTransform: 'inherit' },
  '& .MuiTableSortLabel-icon': { position: 'absolute', left: '100%', fontSize: 14, m: 0 },
} as const
