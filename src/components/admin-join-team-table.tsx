export type JoinTeamLeadRow = {
  id: string;
  name: string;
  email: string;
  phone: string;
  referral_interest: string;
};

/** Join the Team leads — owner wants only name, email, phone and referral type (2026-12-02). */
export function AdminJoinTeamTable({ rows }: { rows: JoinTeamLeadRow[] }) {
  if (!rows.length) return <p className="ops-empty">No Join the Team leads yet. They appear here when someone submits the footer popup.</p>;

  return (
    <div className="ops-table-wrap">
      <table>
        <thead>
          <tr><th>Name</th><th>Email</th><th>Phone</th><th>Referral type</th></tr>
        </thead>
        <tbody>
          {rows.map((row) => (
            <tr key={row.id}>
              <td><strong>{row.name}</strong></td>
              <td>{row.email}</td>
              <td style={{ whiteSpace: "nowrap" }}>{row.phone}</td>
              <td>{row.referral_interest}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
