import type { Locale } from "@/types/app";

export type NotificationItem = {
  id: string;
  title: string;
  title_bn: string | null;
  message: string;
  message_bn: string | null;
  notification_type: string;
  is_read: boolean;
  read_at: string | null;
  related_record_id: string | null;
  related_entity_type: string | null;
  related_entity_id: string | null;
  created_at: string;
  metadata: Record<string, unknown> | null;
};

export function notificationText(
  notification: NotificationItem,
  locale: Locale,
) {
  if (locale === "bn") {
    return {
      title: notification.title_bn ?? notification.title,
      message: notification.message_bn ?? notification.message,
    };
  }
  return { title: notification.title, message: notification.message };
}

export function notificationHref(notification: NotificationItem) {
  const entityId = notification.related_entity_id ?? notification.related_record_id;
  if (
    notification.title === "New membership application"
    || notification.title === "New donation awaiting verification"
    || notification.title === "New blood request awaiting review"
  ) {
    return "/admin";
  }
  if (notification.title === "Request assigned to you") {
    return "/moderation/requests";
  }
  if (
    notification.related_entity_type === "membership"
    && typeof notification.metadata === "object"
    && notification.metadata !== null
    && !Array.isArray(notification.metadata)
  ) {
    const membershipStatus = notification.metadata.status;
    if (membershipStatus === "approved") return "/dashboard";
    if (membershipStatus === "pending") return "/auth/pending";
    if (membershipStatus === "rejected" || membershipStatus === "suspended") {
      return `/auth/membership-status?status=${membershipStatus}`;
    }
  }

  switch (notification.related_entity_type) {
    case "blood_request":
      return entityId ? `/blood-requests/${encodeURIComponent(entityId)}` : "/blood-requests";
    case "donation":
      return "/account";
    case "membership":
      return "/auth/membership-status";
    case "moderator_assignment":
      return entityId
        ? `/blood-requests/${encodeURIComponent(entityId)}`
        : "/moderation/requests";
    case "community_post":
      return "/#community";
    case "campaign":
      return "/#events";
    default:
      return "/notifications";
  }
}
