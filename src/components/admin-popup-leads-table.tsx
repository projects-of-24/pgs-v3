export type PopupLeadRow = { id: string; name: string; email: string; phone: string | null } & Record<string, unknown>;

const shown = (value: unknown) => (Array.isArray(value) ? value.join(", ") : String(value ?? "")) || "Nothing selected";

/** Leads of one website popup: the contact details, then that popup's own answers. */
export function AdminPopupLeadsTable({ rows, answers, empty }: {
  rows: PopupLeadRow[];
  /** Column of the table → its heading. */
  answers: Record<string, string>;
  empty: string;
}) {
  if (!rows.length) return <p className="ops-empty">{empty}</p>;

  return (
    <div className="ops-table-wrap">
      <table>
        <thead>
          <tr>
            <th>Name</th><th>Email</th><th>Phone</th>
            {Object.entries(answers).map(([column, heading]) => <th key={column}>{heading}</th>)}
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => (
            <tr key={row.id}>
              <td><strong>{row.name}</strong></td>
              <td>{row.email}</td>
              <td style={{ whiteSpace: "nowrap" }}>{row.phone || "Not given"}</td>
              {Object.keys(answers).map((column) => <td key={column}>{shown(row[column])}</td>)}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
