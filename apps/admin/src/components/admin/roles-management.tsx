"use client";

import Link from "next/link";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { PermissionPicker, type Permission } from "@/components/admin/permission-picker";
import { DataTable, PageHeading } from "@/components/admin/ui";
import { deleteAuthData, getAuthData, patchAuthData, postAuthData, putAuthData } from "@/lib/auth-client";

type Role = {
  id: string; key: string; name: string; description: string | null; isSystem: boolean;
  permissions: { permissionId: string; permission: Permission }[];
  _count: { users: number };
};
const field = "mt-1 h-10 w-full rounded-lg border border-[#dfe4eb] bg-white px-3 text-sm text-[#344054]";
const button = "rounded-lg border border-[#dfe4eb] px-4 py-2 text-sm font-medium hover:bg-[#f5f7f8] disabled:opacity-50";
const primary = "rounded-lg bg-[#273c31] px-4 py-2 text-sm font-semibold text-white hover:bg-[#1c3025] disabled:opacity-50";
const errorMessage = (error: unknown) => error instanceof Error ? error.message : "The request could not be completed.";

function RoleEditor({ role, permissions, refreshError, onBack, onChanged, onDeleted, onCreateStaffRole }: {
  role: Role; permissions: Permission[]; refreshError: string; onBack: () => void; onChanged: () => void; onDeleted: () => void; onCreateStaffRole: () => void;
}) {
  const [name, setName] = useState(role.name);
  const [key, setKey] = useState(role.key);
  const [description, setDescription] = useState(role.description ?? "");
  const [selected, setSelected] = useState(role.permissions.map(({ permissionId }) => permissionId));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const inFlight = useRef(false);
  const reserved = role.isSystem || ["ADMIN", "CUSTOMER", "STAFF"].includes(role.key);
  const readOnlyPermissions = role.key === "STAFF" || (role.key === "CUSTOMER" && role.permissions.length === 0);
  const accessId = permissions.find((item) => item.key === "access.manage")?.id;
  const lockedIds = role.key === "CUSTOMER"
    ? permissions.filter((item) => !role.permissions.some(({ permissionId }) => permissionId === item.id)).map((item) => item.id)
    : role.key === "ADMIN" && accessId && selected.includes(accessId) ? [accessId] : [];

  async function perform(action: () => Promise<unknown>, success: string, deleted = false) {
    if (inFlight.current) return;
    inFlight.current = true; setBusy(true); setError(""); setNotice("");
    try {
      await action();
      if (deleted) onDeleted(); else { setNotice(success); onChanged(); }
    } catch (caught) { setError(errorMessage(caught)); }
    finally { inFlight.current = false; setBusy(false); }
  }

  function savePermissions(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const warning = accessId && selected.includes(accessId)
      ? " This role includes access management, which can grant administrator access."
      : "";
    if (!window.confirm(`Change permissions for this role? This affects all ${role._count.users} assigned accounts, including your own if applicable.${warning}`)) return;
    void perform(() => putAuthData(`/roles/${encodeURIComponent(role.id)}/permissions`, { permissionIds: selected }), "Permissions saved. Changes apply immediately.");
  }

  return <>
    <button type="button" className="mb-5 text-sm text-[#273c31] underline" disabled={busy} onClick={onBack}>Back to roles</button>
    <PageHeading eyebrow="Access" title={role.name} description={`${role.key} · ${role._count.users} assigned accounts`}>
      {!reserved && <button type="button" className={button} disabled={busy || role._count.users > 0} onClick={() => {
        if (window.confirm(`Delete the ${role.name} role? This cannot be undone.`)) void perform(() => deleteAuthData(`/roles/${encodeURIComponent(role.id)}`), "", true);
      }}>Delete role</button>}
    </PageHeading>
    {error && <p role="alert" className="mb-4 rounded-lg bg-rose-50 p-4 text-sm text-rose-700">{error}</p>}
    {refreshError && <p role="alert" className="mb-4 rounded-lg bg-rose-50 p-4 text-sm text-rose-700">Could not refresh roles: {refreshError} <button type="button" className="underline" onClick={onChanged}>Retry</button></p>}
    {notice && <p role="status" className="mb-4 rounded-lg bg-emerald-50 p-4 text-sm text-emerald-800">{notice}</p>}
    {!reserved && role._count.users > 0 && <p className="mb-4 text-sm text-[#667085]">Remove this role from all accounts before deleting it.</p>}
    <div className="grid gap-5 lg:grid-cols-2">
      <section className="rounded-2xl border border-[#e8ebf0] bg-white p-5"><h2 className="mb-4 text-lg font-semibold">Role details</h2>
        <form className="space-y-4" onSubmit={(event) => {
          event.preventDefault();
          const input = { name: name.trim(), description: description.trim() || null, ...(!reserved ? { key: key.trim() } : {}) };
          void perform(() => patchAuthData(`/roles/${encodeURIComponent(role.id)}`, input), "Role details saved.");
        }}>
          <label className="block text-xs font-medium">Role name<input required maxLength={120} value={name} onChange={(event) => setName(event.target.value)} className={field} /></label>
          <label className="block text-xs font-medium">Role key<input required minLength={2} maxLength={64} pattern="[A-Z][A-Z0-9_]*" disabled={reserved} value={key} onChange={(event) => setKey(event.target.value.toUpperCase())} className={field} /></label>
          {reserved && <p className="text-xs text-[#667085]">System role keys cannot be changed or deleted.</p>}
          <label className="block text-xs font-medium">Description<textarea maxLength={500} value={description} onChange={(event) => setDescription(event.target.value)} className="mt-1 min-h-24 w-full rounded-lg border border-[#dfe4eb] bg-white p-3 text-sm" /></label>
          <button type="submit" className={primary} disabled={busy}>Save details</button>
        </form>
      </section>
      <section className="rounded-2xl border border-[#e8ebf0] bg-white p-5"><h2 className="mb-4 text-lg font-semibold">Role permissions</h2>
        <p className="mb-4 text-sm text-[#667085]">Changes affect every assigned account on its next request. Assign roles in <Link className="text-[#273c31] underline" href="/users">User management</Link>.</p>
        {(role.key === "STAFF" || role.key === "CUSTOMER") && <div className="mb-4 rounded-lg border border-amber-200 bg-amber-50 p-4 text-sm text-[#694b12]">
          <p className="font-semibold">This sign-in role cannot grant admin permissions.</p>
          <p className="mt-1">{role.key === "CUSTOMER" ? "The CUSTOMER role applies to shoppers. Adding admin permissions would grant them to every customer; existing permissions can only be removed." : "The STAFF role only enables staff sign-in."} To give a team member access, create a separate staff role and assign it in User management.</p>
          <button type="button" className="mt-3 font-semibold underline" disabled={busy} onClick={onCreateStaffRole}>Create a staff role</button>
        </div>}
        {role.key === "ADMIN" && <p className="mb-4 text-sm text-[#667085]">Administrator must retain access management. Other changes affect all administrators.</p>}
        <form className="space-y-4" onSubmit={savePermissions}>
          <PermissionPicker permissions={permissions} selected={selected} onChange={setSelected} disabled={readOnlyPermissions || busy} lockedIds={lockedIds} />
          {!readOnlyPermissions && <button type="submit" className={primary} disabled={busy}>Save permissions</button>}
        </form>
      </section>
    </div>
  </>;
}

export function RolesManagement() {
  const [roles, setRoles] = useState<Role[] | null>(null);
  const [permissions, setPermissions] = useState<Permission[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);
  const [name, setName] = useState("");
  const [key, setKey] = useState("");
  const [selected, setSelected] = useState<string[]>([]);
  const [search, setSearch] = useState("");
  const [reload, setReload] = useState(0);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState(false);
  const inFlight = useRef(false);

  useEffect(() => {
    let active = true;
    Promise.all([getAuthData<Role[]>("/roles"), getAuthData<Permission[]>("/permissions")])
      .then(([nextRoles, nextPermissions]) => { if (active) { setRoles(nextRoles); setPermissions(nextPermissions); setError(""); } })
      .catch((caught: unknown) => { if (active) setError(errorMessage(caught)); });
    return () => { active = false; };
  }, [reload]);

  async function create(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (inFlight.current) return;
    if (permissions.some((permission) => permission.key === "access.manage" && selected.includes(permission.id)) &&
      !window.confirm("Access management allows staff to grant administrator access. Create this role?")) return;
    inFlight.current = true; setBusy(true); setError(""); setNotice("");
    try {
      await postAuthData("/staff/roles", { key: key.trim(), name: name.trim(), permissionIds: selected });
      setCreating(false); setKey(""); setName(""); setSelected([]); setNotice("Role created. Assign it in User management.");
      setReload((value) => value + 1);
    } catch (caught) { setError(errorMessage(caught)); }
    finally { inFlight.current = false; setBusy(false); }
  }

  const activeRole = roles?.find((role) => role.id === selectedId);
  if (activeRole) return <RoleEditor key={activeRole.id} role={activeRole} permissions={permissions} refreshError={error}
    onBack={() => setSelectedId(null)} onChanged={() => setReload((value) => value + 1)}
    onDeleted={() => { setSelectedId(null); setNotice("Role deleted."); setReload((value) => value + 1); }}
    onCreateStaffRole={() => { setSelectedId(null); setCreating(true); setError(""); setNotice(""); }} />;
  const filtered = roles?.filter((role) => `${role.name} ${role.key} ${role.description ?? ""}`.toLowerCase().includes(search.trim().toLowerCase()));
  return <>
    <PageHeading eyebrow="Access" title="Roles & permissions" description="Create roles and control what assigned staff can access.">
      {roles && <button type="button" className={creating ? button : primary} disabled={busy} onClick={() => { setCreating(!creating); setError(""); }}>{creating ? "Cancel" : "Create role"}</button>}
    </PageHeading>
    {error && <p role="alert" className="mb-4 rounded-lg bg-rose-50 p-4 text-sm text-rose-700">{error} {!creating && <button type="button" className="underline" onClick={() => { setError(""); setReload((value) => value + 1); }}>Retry</button>}</p>}
    {notice && <p role="status" className="mb-4 rounded-lg bg-emerald-50 p-4 text-sm text-emerald-800">{notice}</p>}
    {creating && <form onSubmit={create} className="mb-5 space-y-4 rounded-2xl border border-[#e8ebf0] bg-white p-5">
      <h2 className="text-lg font-semibold">Create a role</h2>
      <p className="text-sm text-[#667085]">Choose only the permissions needed. Staff can be assigned this role in User management.</p>
      <div className="grid gap-4 sm:grid-cols-2">
        <label className="text-xs font-medium">Role name<input required maxLength={120} value={name} onChange={(event) => setName(event.target.value)} className={field} /></label>
        <label className="text-xs font-medium">Role key (uppercase letters, numbers and underscores)<input required minLength={2} maxLength={64} pattern="[A-Z][A-Z0-9_]*" value={key} onChange={(event) => setKey(event.target.value.toUpperCase())} className={field} /></label>
      </div>
      <PermissionPicker permissions={permissions} selected={selected} onChange={setSelected} disabled={busy} />
      <button className={primary} disabled={busy}>{busy ? "Creating..." : "Create role"}</button>
    </form>}
    <section className="overflow-hidden rounded-2xl border border-[#e8ebf0] bg-white">
      <div className="p-5"><label className="block max-w-md text-xs font-medium">Search roles<input value={search} maxLength={120} onChange={(event) => setSearch(event.target.value)} className={field} /></label></div>
      {!roles && !error ? <p role="status" className="p-5">Loading roles...</p> : filtered && filtered.length === 0 ? <p className="p-5 text-sm text-[#667085]">No roles found.</p> : filtered && <DataTable>
        <thead><tr className="border-y text-xs text-[#778296]"><th className="p-4">Role</th><th>Type</th><th>Permissions</th><th>Assigned accounts</th><th><span className="sr-only">Actions</span></th></tr></thead>
        <tbody>{filtered.map((role) => <tr key={role.id} className="border-b border-[#edf0f4]">
          <td className="p-4"><strong>{role.name}</strong><span className="block text-xs text-[#667085]">{role.key}</span></td>
          <td>{role.isSystem || ["ADMIN", "CUSTOMER", "STAFF"].includes(role.key) ? "System" : "Custom"}</td>
          <td>{role.permissions.length}</td><td>{role._count.users}</td>
          <td className="p-4"><button type="button" className="text-[#273c31] underline" onClick={() => { setCreating(false); setSelectedId(role.id); }}>Manage<span className="sr-only"> {role.name}</span></button></td>
        </tr>)}</tbody>
      </DataTable>}
    </section>
  </>;
}
