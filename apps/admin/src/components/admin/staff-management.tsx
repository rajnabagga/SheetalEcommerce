"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";
import { DataTable, PageHeading, Pagination, StatusPill } from "@/components/admin/ui";
import { PermissionPicker, type Permission } from "@/components/admin/permission-picker";
import { ApiRequestError, getAuthData, getAuthPage, patchAuthData, postAuthData, putAuthData } from "@/lib/auth-client";

type Role = { id: string; key: string; name: string; description: string | null; permissions: { permission: { key: string } }[] };
type Staff = {
  id: string; firstName: string | null; lastName: string | null; email: string | null;
  phone: string | null; status: "ACTIVE" | "SUSPENDED"; emailVerifiedAt: string | null;
  roles: { role: Pick<Role, "id" | "key" | "name"> }[];
};
const field = "mt-1 h-10 w-full rounded-lg border border-[#dfe4eb] bg-white px-3 text-sm text-[#344054]";
const button = "rounded-lg border border-[#dfe4eb] px-4 py-2 text-sm font-medium hover:bg-[#f5f7f8] disabled:opacity-50";
const primary = "rounded-lg bg-[#273c31] px-4 py-2 text-sm font-semibold text-white hover:bg-[#1c3025] disabled:opacity-50";
const message = (error: unknown) => error instanceof Error ? error.message : "The request could not be completed.";

function RolePicker({ roles, selected, onChange }: { roles: Role[]; selected: string[]; onChange: (ids: string[]) => void }) {
  const assignable = roles.filter((role) => role.key !== "CUSTOMER" && role.key !== "STAFF");
  return <fieldset className="space-y-3"><legend className="text-sm font-semibold">Roles</legend>
    <p className="text-xs text-[#667085]">Staff sign-in alone grants no permissions. Assign existing roles to grant access. Administrator includes access management.</p>
    {assignable.length === 0 && <p className="text-sm text-[#667085]">No assignable roles are available.</p>}
    {assignable.map((role) => <label key={role.id} className="flex items-start gap-2 text-sm">
      <input type="checkbox" className="mt-1" checked={selected.includes(role.id)} onChange={(event) => onChange(event.target.checked ? [...selected, role.id] : selected.filter((id) => id !== role.id))} />
      <span><strong>{role.name}</strong> ({role.key})<span className="block text-xs text-[#667085]">{role.permissions.map(({ permission }) => permission.key).join(", ") || "No permissions"}</span></span>
    </label>)}
  </fieldset>;
}

function StaffEditor({ staff, roles, me, onBack, onChanged }: { staff: Staff; roles: Role[]; me: string; onBack: () => void; onChanged: () => void }) {
  const [user, setUser] = useState(staff);
  const [firstName, setFirstName] = useState(staff.firstName ?? "");
  const [lastName, setLastName] = useState(staff.lastName ?? "");
  const [phone, setPhone] = useState(staff.phone ?? "");
  const [roleIds, setRoleIds] = useState(staff.roles.filter(({ role }) => !["STAFF", "CUSTOMER"].includes(role.key)).map(({ role }) => role.id));
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");
  const inFlight = useRef(false);
  const self = staff.id === me;
  const mixed = user.roles.some(({ role }) => role.key === "CUSTOMER");

  async function perform(action: () => Promise<Staff | void>, success: string) {
    if (inFlight.current) return;
    inFlight.current = true; setBusy(true); setError(""); setNotice("");
    try { const updated = await action(); if (updated) setUser(updated); setNotice(success); onChanged(); }
    catch (caught) { setError(message(caught)); onChanged(); }
    finally { inFlight.current = false; setBusy(false); }
  }

  return <>
    <button type="button" className="mb-5 text-sm text-[#273c31] underline" disabled={busy} onClick={onBack}>Back to users</button>
    <PageHeading eyebrow="Access" title={[user.firstName, user.lastName].filter(Boolean).join(" ") || user.email || "Staff account"} description={user.email ?? "No email address"}><StatusPill status={user.status} /></PageHeading>
    {error && <p role="alert" className="mb-4 rounded-lg bg-rose-50 p-4 text-sm text-rose-700">{error}</p>}
    {notice && <p role="status" className="mb-4 rounded-lg bg-emerald-50 p-4 text-sm text-emerald-800">{notice}</p>}
    <div className="grid gap-5 lg:grid-cols-2">
      <section className="rounded-2xl border border-[#e8ebf0] bg-white p-5"><h2 className="mb-4 text-lg font-semibold">Profile</h2>
        <form className="space-y-4" onSubmit={(event) => { event.preventDefault(); void perform(() => patchAuthData<Staff>(`/staff/${user.id}`, { firstName: firstName.trim() || null, lastName: lastName.trim() || null, phone: phone.trim() || null }), "Profile saved."); }}>
          <label className="block text-xs font-medium">First name<input value={firstName} maxLength={100} onChange={(event) => setFirstName(event.target.value)} className={field} /></label>
          <label className="block text-xs font-medium">Last name<input value={lastName} maxLength={100} onChange={(event) => setLastName(event.target.value)} className={field} /></label>
          <label className="block text-xs font-medium">Phone<input type="tel" value={phone} maxLength={32} onChange={(event) => setPhone(event.target.value)} className={field} /></label>
          <button className={primary} disabled={busy}>Save profile</button>
        </form>
        <div className="mt-6 border-t pt-4 text-sm"><p>Email: {user.email ?? "Not provided"}</p><p className="mt-2">Invitation: {user.emailVerifiedAt ? "Accepted" : "Not accepted"}</p>
          {!user.emailVerifiedAt && user.status === "ACTIVE" && user.roles.some(({ role }) => role.key === "STAFF") && <button type="button" disabled={busy} className={`mt-3 ${button}`} onClick={() => { if (window.confirm("Send a new invitation? Previous links will stop working.")) void perform(() => postAuthData<void>(`/staff/${user.id}/invitation`), "Invitation sent."); }}>Resend invitation</button>}
        </div>
        {!self && <div className="mt-5 border-t pt-4"><button type="button" disabled={busy} className={button} onClick={() => {
          const next = user.status === "ACTIVE" ? "SUSPENDED" : "ACTIVE";
          if (window.confirm(next === "SUSPENDED" ? "Suspend this account and revoke its sessions?" : "Reactivate this account?")) void perform(() => patchAuthData<Staff>(`/staff/${user.id}`, { status: next }), next === "ACTIVE" ? "Account reactivated." : "Account suspended.");
        }}>{user.status === "ACTIVE" ? "Suspend account" : "Reactivate account"}</button></div>}
      </section>
      <section className="rounded-2xl border border-[#e8ebf0] bg-white p-5"><h2 className="mb-4 text-lg font-semibold">Access</h2>
        {self ? <p className="text-sm text-[#667085]">You cannot change your own roles or status.</p> : mixed ? <p className="text-sm text-[#667085]">This account also has a customer role; review it in Roles &amp; permissions.</p> :
          <form className="space-y-5" onSubmit={(event) => { event.preventDefault(); const grantsAdmin = roles.some((role) => role.key === "ADMIN" && roleIds.includes(role.id)) && !user.roles.some(({ role }) => role.key === "ADMIN"); if (window.confirm(grantsAdmin ? "Grant the administrator role, including access management? Existing sessions will be revoked." : "Replace this user's roles? Their active sessions will be revoked.")) void perform(() => putAuthData<Staff>(`/staff/${user.id}/roles`, { roleIds }), "Roles saved. Existing sessions were revoked."); }}>
            <RolePicker roles={roles} selected={roleIds} onChange={setRoleIds} />
            <button type="submit" className={primary} disabled={busy}>Save roles</button>
          </form>}
      </section>
    </div>
  </>;
}

export function StaffManagement() {
  const [items, setItems] = useState<Staff[] | null>(null);
  const [roles, setRoles] = useState<Role[] | null>(null);
  const [permissions, setPermissions] = useState<Permission[]>([]);
  const [me, setMe] = useState("");
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [page, setPage] = useState(1);
  const [total, setTotal] = useState(0);
  const [search, setSearch] = useState("");
  const [query, setQuery] = useState("");
  const [reload, setReload] = useState(0);
  const [selected, setSelected] = useState<Staff | null>(null);
  const [creating, setCreating] = useState(false);
  const [creatingRole, setCreatingRole] = useState(false);
  const [roleKey, setRoleKey] = useState("");
  const [roleName, setRoleName] = useState("");
  const [permissionIds, setPermissionIds] = useState<string[]>([]);
  const [firstName, setFirstName] = useState("");
  const [lastName, setLastName] = useState("");
  const [email, setEmail] = useState("");
  const [roleIds, setRoleIds] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const inFlight = useRef(false);

  useEffect(() => {
    let active = true;
    const params = new URLSearchParams({ page: String(page), limit: "20" });
    if (query) params.set("q", query);
    Promise.all([getAuthPage<Staff>(`/staff?${params}`), getAuthData<Role[]>("/roles"), getAuthData<{ userId: string }>("/staff/me"), getAuthData<Permission[]>("/permissions")])
      .then(([result, availableRoles, current, availablePermissions]) => { if (active) { setItems(result.data); setTotal(result.meta.total); setRoles(availableRoles); setMe(current.userId); setPermissions(availablePermissions); } })
      .catch((caught: unknown) => { if (active) { setItems(null); setError(message(caught)); } });
    return () => { active = false; };
  }, [page, query, reload]);

  async function create(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (inFlight.current) return;
    if (roleIds.some((id) => roles?.some((role) => role.id === id && role.key === "ADMIN")) && !window.confirm("This grants the administrator role, including access management. Continue?")) return;
    inFlight.current = true; setBusy(true); setError(""); setNotice("");
    try {
      await postAuthData<Staff>("/staff", { email: email.trim(), firstName: firstName.trim(), lastName: lastName.trim(), roleIds });
      setCreating(false); setFirstName(""); setLastName(""); setEmail(""); setRoleIds([]); setNotice("Staff account created and invitation sent."); setPage(1); setReload((value) => value + 1);
    } catch (caught) {
      setError(message(caught));
      if (caught instanceof ApiRequestError && caught.code === "INVITATION_DELIVERY_UNKNOWN") { setCreating(false); setSearch(""); setQuery(""); setPage(1); setReload((value) => value + 1); }
    } finally { inFlight.current = false; setBusy(false); }
  }

  async function createRole(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (inFlight.current) return;
    if (permissionIds.some((id) => permissions.some((permission) => permission.id === id && permission.key === "access.manage")) &&
      !window.confirm("Access management allows staff to grant administrator access. Continue?")) return;
    inFlight.current = true; setBusy(true); setError(""); setNotice("");
    try {
      await postAuthData("/staff/roles", { key: roleKey.trim(), name: roleName.trim(), permissionIds });
      setCreatingRole(false); setRoleKey(""); setRoleName(""); setPermissionIds([]);
      setNotice("Role created. You can now assign it to staff."); setReload((value) => value + 1);
    } catch (caught) { setError(message(caught)); }
    finally { inFlight.current = false; setBusy(false); }
  }

  if (selected && roles) return <StaffEditor key={selected.id} staff={selected} roles={roles} me={me} onBack={() => setSelected(null)} onChanged={() => setReload((value) => value + 1)} />;

  return <>
    <PageHeading eyebrow="Access" title="User management" description="Invite staff and manage their profiles, access and account status. Customer accounts are managed separately.">
      {roles && <><button type="button" className={button} disabled={busy} onClick={() => { setCreatingRole(!creatingRole); setCreating(false); setError(""); }}>{creatingRole ? "Cancel" : "Create role"}</button><button type="button" className={creating ? button : primary} disabled={busy} onClick={() => { setCreating(!creating); setCreatingRole(false); setError(""); }}>{creating ? "Cancel" : "Invite staff"}</button></>}
    </PageHeading>
    {error && <p role="alert" className="mb-4 rounded-lg bg-rose-50 p-4 text-sm text-rose-700">{error} {!creating && <button type="button" className="underline" onClick={() => { setError(""); setReload((value) => value + 1); }}>Retry</button>}</p>}
    {notice && <p role="status" className="mb-4 rounded-lg bg-emerald-50 p-4 text-sm text-emerald-800">{notice}</p>}
    {creatingRole && <form onSubmit={createRole} className="mb-5 space-y-4 rounded-2xl border border-[#e8ebf0] bg-white p-5">
      <h2 className="text-lg font-semibold">Create a staff role</h2><p className="text-sm text-[#667085]">Choose only the permissions this role needs. Access management can grant administrator access.</p>
      <div className="grid gap-4 sm:grid-cols-2"><label className="text-xs font-medium">Role name<input required maxLength={120} value={roleName} onChange={(event) => setRoleName(event.target.value)} className={field} /></label><label className="text-xs font-medium">Role key (uppercase letters, numbers and underscores)<input required minLength={2} maxLength={64} pattern="[A-Z][A-Z0-9_]*" value={roleKey} onChange={(event) => setRoleKey(event.target.value.toUpperCase())} className={field} /></label></div>
      <PermissionPicker permissions={permissions} selected={permissionIds} onChange={setPermissionIds} />
      <button className={primary} disabled={busy}>{busy ? "Creating..." : "Create role"}</button>
    </form>}
    {creating && roles && <form onSubmit={create} className="mb-5 space-y-4 rounded-2xl border border-[#e8ebf0] bg-white p-5">
      <h2 className="text-lg font-semibold">Invite staff</h2><p className="text-sm text-[#667085]">A single-use invitation will be emailed. Existing customer accounts cannot be converted here.</p>
      <div className="grid gap-4 sm:grid-cols-2"><label className="text-xs font-medium">First name<input required maxLength={100} value={firstName} onChange={(event) => setFirstName(event.target.value)} className={field} /></label><label className="text-xs font-medium">Last name<input required maxLength={100} value={lastName} onChange={(event) => setLastName(event.target.value)} className={field} /></label><label className="text-xs font-medium sm:col-span-2">Email<input required type="email" maxLength={320} value={email} onChange={(event) => setEmail(event.target.value)} className={field} /></label></div>
      <RolePicker roles={roles} selected={roleIds} onChange={setRoleIds} /><button className={primary} disabled={busy}>{busy ? "Sending..." : "Create and send invitation"}</button>
    </form>}
    <section className="overflow-hidden rounded-2xl border border-[#e8ebf0] bg-white">
      <form className="flex flex-wrap items-end gap-3 p-5" onSubmit={(event) => { event.preventDefault(); setItems(null); setPage(1); setQuery(search.trim()); setReload((value) => value + 1); }}><label className="min-w-52 flex-1 text-xs font-medium">Search name or email<input maxLength={120} value={search} onChange={(event) => setSearch(event.target.value)} className={field} /></label><button className={button}>Search</button></form>
      {!items && !error ? <p role="status" className="p-5">Loading staff...</p> : items && items.length === 0 ? <p className="p-5 text-sm text-[#667085]">No staff accounts found.</p> : items && <DataTable><thead><tr className="border-y text-xs text-[#778296]"><th className="p-4">Name</th><th>Email</th><th>Roles</th><th>Status</th><th><span className="sr-only">Actions</span></th></tr></thead><tbody>{items.map((user) => <tr key={user.id} className="border-b border-[#edf0f4]"><td className="p-4 font-medium">{[user.firstName, user.lastName].filter(Boolean).join(" ") || "Unnamed"}</td><td>{user.email ?? "—"}</td><td>{user.roles.filter(({ role }) => role.key !== "STAFF").map(({ role }) => role.name).join(", ") || "Staff sign-in only"}</td><td><StatusPill status={user.status === "SUSPENDED" ? "Suspended" : user.emailVerifiedAt ? "Active" : "Invited"} /></td><td className="p-4"><button type="button" className="text-[#273c31] underline" onClick={() => setSelected(user)}>Manage<span className="sr-only"> {user.email}</span></button></td></tr>)}</tbody></DataTable>}
      {items && <Pagination page={page} pageSize={20} totalItems={total} onPageChange={(value) => { setItems(null); setPage(value); }} />}
    </section>
  </>;
}
