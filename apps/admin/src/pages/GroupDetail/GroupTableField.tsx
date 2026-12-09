import { Table, type TableTdProps } from '@mantine/core'

export function GroupTableField({ label, children, ...props }: TableTdProps & { label: string }) {
  return (
    <Table.Td role="cell" className="manage-group-field" {...props}>
      <span className="manage-group-cell-label" aria-hidden="true">{label}</span>
      <div>{children}</div>
    </Table.Td>
  )
}
