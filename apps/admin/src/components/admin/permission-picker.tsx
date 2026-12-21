"use client";

export type Permission = { id: string; key: string; description: string | null };

export function PermissionPicker({ permissions, selected, onChange, disabled = false, lockedIds = [] }: {
  permissions: Permission[];
  selected: string[];
  onChange: (ids: string[]) => void;
  disabled?: boolean;
  lockedIds?: string[];
}) {
  return <fieldset disabled={disabled}>
    <legend className="mb-2 text-sm font-semibold">Permissions</legend>
    {permissions.length === 0 ? <p className="text-sm text-[#667085]">No permissions are available.</p> :
      <div className="grid max-h-96 gap-3 overflow-y-auto rounded-lg border p-3 sm:grid-cols-2">
        {permissions.map((permission) => <label key={permission.id} className="flex items-start gap-2 text-sm">
          <input type="checkbox" className="mt-1" checked={selected.includes(permission.id)} disabled={lockedIds.includes(permission.id)}
            onChange={(event) => onChange(event.target.checked ? [...selected, permission.id] : selected.filter((id) => id !== permission.id))} />
          <span><strong>{permission.key}</strong>{permission.description && <span className="block text-xs text-[#667085]">{permission.description}</span>}</span>
        </label>)}
      </div>}
  </fieldset>;
}
