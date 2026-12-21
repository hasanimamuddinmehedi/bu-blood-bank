import { logoutAction } from "@/app/actions/auth-actions";
import { FirebaseAppCheckTokenField } from "@/components/firebase-app-check-token-field";

export function AdminSignOut() {
  return (
    <form action={logoutAction}>
      <FirebaseAppCheckTokenField />
      <button className="account-signout" type="submit">Sign out</button>
    </form>
  );
}
