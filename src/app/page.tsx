import { Suspense } from "react";
import { connection } from "next/server";
import { getDashboardContent } from "@/lib/community/get-dashboard-content";
import { DashboardSkeleton } from "@/components/dashboard/dashboard-skeleton";
import { DashboardApp } from "@/components/dashboard/dashboard-app";

async function HomeContent() {
  await connection();
  const content = await getDashboardContent();
  return <DashboardApp content={content} />;
}

export default function HomePage() {
  return (
    <Suspense fallback={<DashboardSkeleton />}>
      <HomeContent />
    </Suspense>
  );
}
