export function DashboardSkeleton() {
  return (
    <main
      className="loading-screen"
      aria-busy="true"
      aria-label="Loading BU Blood Bank dashboard"
      role="status"
    >
      <div className="loading-screen__brand skeleton" />
      <div className="loading-screen__hero skeleton" />
      <div className="loading-screen__content">
        <div className="skeleton loading-screen__card" />
        <div className="skeleton loading-screen__card" />
        <div className="skeleton loading-screen__card" />
      </div>
    </main>
  );
}
