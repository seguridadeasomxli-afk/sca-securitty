import { PageHeader } from "@/components/app/page-header";
import { UserForm } from "@/components/app/user-form";
import { Card } from "@/components/ui/card";
import { requirePagePermission } from "@/lib/auth/session";
import { loadUserFormData } from "@/lib/users/form-data";
import { saveUserAction } from "../actions";

export const metadata = { title: "Nuevo usuario" };

export default async function NewUserPage() {
  const actor = await requirePagePermission("users.manage");
  const data = await loadUserFormData(actor);
  return (
    <>
      <PageHeader title="Nuevo usuario" />
      <Card className="max-w-5xl p-6">
        <UserForm
          action={saveUserAction.bind(null, null)}
          {...data}
          initial={{ active: true, siteIds: [], checkpointIds: [] }}
          isNew
        />
      </Card>
    </>
  );
}
