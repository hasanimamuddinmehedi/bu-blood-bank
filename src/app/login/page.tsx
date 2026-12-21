import { Suspense } from "react";
import { AuthForm } from "@/components/auth/auth-form";

async function LoginPageContent({
  searchParams,
}: {
  searchParams: Promise<{ next?: string }>;
}) {
  const { next } = await searchParams;
  return <AuthForm mode="login" nextPath={next ?? "/dashboard"} />;
}

export default function LoginPage({
  searchParams,
}: {
  searchParams: Promise<{ next?: string }>;
}) {
  return (
    <Suspense fallback={<main className="auth-page" aria-busy="true" />}>
      <LoginPageContent searchParams={searchParams} />
    </Suspense>
  );
}
