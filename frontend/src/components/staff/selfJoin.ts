// Step 19 S1/B1/B2 (13 Dec 2026): approving a self-asked joiner (the person asked from the sign-in page). The server sends,
// with each waiting request, the departments that take new joiners and the roles each may ask for; the approver picks
// from that list only (the server refuses anything else), and a doctor also needs the medical licence number.

/** One department a self-asked joiner may be posted to, with the roles it takes (server: joining_row self_roles). */
export interface SelfRoleChoice { department: string; departmentName: string; roles: { role: string; label: string }[] }
/** What the approver chose. */
export interface SelfJoinPick { departmentCode: string; role: string; licenseNumber: string }

export const EMPTY_SELF_PICK: SelfJoinPick = { departmentCode: '', role: '', licenseNumber: '' };

/** The server's choices (snake_case) in the screens' shape; anything malformed is left out. */
export const selfRolesFromServer = (raw: unknown): SelfRoleChoice[] =>
  (Array.isArray(raw) ? raw : []).flatMap((d) => {
    const x = d as { department?: unknown; department_name?: unknown; roles?: unknown };
    if (typeof x.department !== 'string') return [];
    const roles = (Array.isArray(x.roles) ? x.roles : []).flatMap((r) => {
      const y = r as { role?: unknown; label?: unknown };
      return typeof y.role === 'string' ? [{ role: y.role, label: typeof y.label === 'string' ? y.label : y.role }] : [];
    });
    return [{ department: x.department, departmentName: typeof x.department_name === 'string' ? x.department_name : x.department, roles }];
  });

/** The roles offered for the chosen department (none until a department is chosen). */
export const rolesFor = (choices: SelfRoleChoice[], departmentCode: string) =>
  choices.find((d) => d.department === departmentCode)?.roles ?? [];

/** Ready to approve: department and role chosen, and a licence number for a doctor. */
export const selfPickReady = (p: SelfJoinPick) =>
  !!p.departmentCode && !!p.role && (p.role !== 'DOCTOR' || !!p.licenseNumber.trim());
