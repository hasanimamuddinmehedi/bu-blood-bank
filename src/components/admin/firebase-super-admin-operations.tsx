import { Activity, Bell, Clock3, Mail, ShieldAlert } from "lucide-react";
import { getMyFirebaseSuperAdminOperationalMetrics } from "@/services/firestore/admin-dashboard.service";

export async function FirebaseSuperAdminOperations() {
  const metrics = await getMyFirebaseSuperAdminOperationalMetrics();
  const cards = [
    { label: "Notifications generated · 30 days", value: metrics.notifications_generated, icon: Bell },
    { label: "Unread notifications", value: metrics.unread_notifications, icon: Bell },
    { label: "Email delivered · 30 days", value: metrics.email_sent, icon: Mail },
    { label: "Email delivery failures · 30 days", value: metrics.email_failed, icon: ShieldAlert },
    { label: "Email retries pending", value: metrics.email_pending, icon: Clock3 },
    { label: "Expired requests · 30 days", value: metrics.expired_requests, icon: Clock3 },
    { label: "Active requests", value: metrics.active_requests, icon: Activity },
    { label: "Requests awaiting review", value: metrics.requests_awaiting_moderation, icon: ShieldAlert },
  ];

  return (
    <section className="account-panel super-admin-operations">
      <div className="super-admin-operations__heading">
        <div><p className="eyebrow">PLATFORM OWNER</p><h2>Operational overview</h2></div>
        <span>Last 30 days</span>
      </div>
      <div className="super-admin-operations__grid">
        {cards.map(({ label, value, icon: Icon }) => (
          <article className="super-admin-operations__metric" key={label}>
            <Icon size={17} aria-hidden="true" />
            <strong>{value.toLocaleString()}</strong>
            <span>{label}</span>
          </article>
        ))}
      </div>
      <div className="super-admin-operations__activity">
        <h3>Recent administrative actions</h3>
        {metrics.recent_actions.length ? (
          <ul>
            {metrics.recent_actions.map((item, index) => (
              <li key={`${item.created_at}-${item.action}-${index}`}>
                <span><strong>{item.action.replaceAll("_", " ")}</strong> · {item.entity_type}</span>
                <time dateTime={item.created_at}>{new Date(item.created_at).toLocaleString()}</time>
              </li>
            ))}
          </ul>
        ) : <p className="account-note">No administrative activity in this period.</p>}
      </div>
      <div className="super-admin-operations__activity">
        <h3>Recent notification activity</h3>
        {metrics.recent_notification_activity.length ? (
          <ul>
            {metrics.recent_notification_activity.map((item, index) => (
              <li key={`${item.created_at}-${item.notification_type}-${index}`}>
                <span><strong>{item.title}</strong> · {item.notification_type}</span>
                <time dateTime={item.created_at}>{new Date(item.created_at).toLocaleString()}</time>
              </li>
            ))}
          </ul>
        ) : <p className="account-note">No notifications were generated in this period.</p>}
      </div>
    </section>
  );
}
