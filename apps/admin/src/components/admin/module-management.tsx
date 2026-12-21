import { PageHeading } from "@/components/admin/ui";
import { moduleDefinitions, type AdminModuleKey } from "@/lib/admin-data";

export function ModuleManagement({ moduleKey }: { moduleKey: AdminModuleKey }) {
  const definition = moduleDefinitions[moduleKey];
  return (
    <section className="mt-6">
      <PageHeading
        eyebrow="Store workspace"
        title={definition.label}
        description={definition.description}
      />
      <p className="rounded-xl border border-[#e8ebf0] bg-white p-5 text-sm text-[#667085]">
        This management feature is not available yet.
      </p>
    </section>
  );
}
