import { AccountPageTitle } from "@/components/storefront/account-page-title";
import { EditProfileForm } from "@/components/storefront/edit-profile-form";

export default function EditProfilePage() {
  return (
    <div className="space-y-8">
      <AccountPageTitle>Edit Profile</AccountPageTitle>
      <EditProfileForm />
    </div>
  );
}
