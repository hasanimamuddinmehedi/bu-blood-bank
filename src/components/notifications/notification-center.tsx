"use client";

import Link from "next/link";
import {
  Bell,
  CheckCheck,
  ExternalLink,
  Settings2,
  Trash2,
} from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { openNotificationStream } from "@/lib/firebase/notification-stream";
import { getFirebaseAppCheckToken } from "@/lib/firebase/client";
import { useRouter } from "next/navigation";
import {
  listFirestoreNotificationsAction,
  markAllFirestoreNotificationsReadAction,
  updateFirestoreNotificationAction,
} from "@/app/actions/notification-actions";
import { notificationHref, notificationText, type NotificationItem } from "@/lib/notifications";
import type { Locale } from "@/types/app";

type Props = {
  initialNotifications: NotificationItem[];
  initialLocale: Locale;
  initialUnreadCount: number;
  compact?: boolean;
};

const copy = {
  en: {
    title: "Notifications",
    markAll: "Mark all as read",
    preferences: "Notification settings",
    empty: "You're all caught up.",
    loading: "Loading notifications…",
    error: "Notifications could not be refreshed. Try again.",
    read: "Mark as read",
    dismiss: "Dismiss notification",
    open: "Open notification",
    unread: "Unread",
    readState: "Read",
  },
  bn: {
    title: "বিজ্ঞপ্তি",
    markAll: "সব পড়া হয়েছে হিসেবে চিহ্নিত করুন",
    preferences: "বিজ্ঞপ্তি সেটিংস",
    empty: "আপনি সব বিজ্ঞপ্তি দেখে ফেলেছেন।",
    loading: "বিজ্ঞপ্তি লোড হচ্ছে…",
    error: "বিজ্ঞপ্তি আপডেট করা যায়নি। আবার চেষ্টা করুন।",
    read: "পড়া হয়েছে হিসেবে চিহ্নিত করুন",
    dismiss: "বিজ্ঞপ্তি সরান",
    open: "বিজ্ঞপ্তি খুলুন",
    unread: "অপঠিত",
    readState: "পঠিত",
  },
} satisfies Record<Locale, Record<string, string>>;

export function NotificationCenter({
  initialNotifications,
  initialLocale,
  initialUnreadCount,
  compact = false,
}: Props) {
  const router = useRouter();
  const [notifications, setNotifications] = useState(initialNotifications);
  const [unreadCount, setUnreadCount] = useState(initialUnreadCount);
  const [locale, setLocale] = useState(initialLocale);
  const [errorMessage, setErrorMessage] = useState("");
  const [busyId, setBusyId] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const labels = copy[locale];

  const reload = useCallback(async () => {
    try {
      const appCheckToken = await getFirebaseAppCheckToken();
      const result = await listFirestoreNotificationsAction(
        compact ? 8 : 50,
        appCheckToken ?? "",
      );
      setNotifications(result.notifications);
      setUnreadCount(result.unreadCount);
      setLocale(result.locale);
      setErrorMessage("");
    } catch {
      setErrorMessage(labels.error);
    }
  }, [compact, labels.error]);

  useEffect(() => {
    const initialRefresh = window.setTimeout(() => void reload(), 0);
    const closeStream = openNotificationStream(
      () => void reload(),
      () => setErrorMessage(labels.error),
    );
    return () => {
      window.clearTimeout(initialRefresh);
      closeStream();
    };
  }, [labels.error, reload]);

  async function updateNotification(
    notificationId: string,
    changes: { is_read?: boolean; is_dismissed?: boolean },
  ) {
    setBusyId(notificationId);
    setErrorMessage("");
    try {
      const appCheckToken = await getFirebaseAppCheckToken();
      await updateFirestoreNotificationAction(notificationId, {
        ...(changes.is_read === undefined ? {} : { isRead: changes.is_read }),
        ...(changes.is_dismissed === undefined ? {} : { isDismissed: changes.is_dismissed }),
      }, appCheckToken ?? "");
      await reload();
    } catch {
      setErrorMessage(labels.error);
    }
    setBusyId(null);
  }

  async function markAllRead() {
    setLoading(true);
    setErrorMessage("");
    try {
      const appCheckToken = await getFirebaseAppCheckToken();
      await markAllFirestoreNotificationsReadAction(appCheckToken ?? "");
      await reload();
    } catch {
      setErrorMessage(labels.error);
    }
    setLoading(false);
  }

  async function openNotification(notification: NotificationItem) {
    if (!notification.is_read) {
      try {
        const appCheckToken = await getFirebaseAppCheckToken();
        await updateFirestoreNotificationAction(
          notification.id,
          { isRead: true },
          appCheckToken ?? "",
        );
      } catch {
        setErrorMessage(labels.error);
        return;
      }
      await reload();
    }
    router.push(notificationHref(notification));
  }

  return (
    <section className={`notification-center${compact ? " notification-center--compact" : ""}`}>
      <header className="notification-center__header">
        <div>
          <p className="eyebrow">BU BLOOD BANK</p>
          <h2>{labels.title}{unreadCount ? ` · ${unreadCount}` : ""}</h2>
        </div>
        <div className="notification-center__actions">
          <Link className="button button--outline" href="/notifications/preferences">
            <Settings2 size={15} /> {labels.preferences}
          </Link>
          {unreadCount > 0 && (
            <button
              className="button button--outline"
              type="button"
              disabled={loading}
              onClick={markAllRead}
            >
              <CheckCheck size={15} /> {labels.markAll}
            </button>
          )}
        </div>
      </header>
      {errorMessage && <p className="account-feedback account-feedback--error" role="alert">{errorMessage}</p>}
      {!notifications.length ? (
        <div className="notification-center__empty">
          <Bell size={24} aria-hidden="true" />
          <p>{labels.empty}</p>
          {loading && <span>{labels.loading}</span>}
        </div>
      ) : (
        <div className="notification-center__list">
          {notifications.map((notification) => {
            const text = notificationText(notification, locale);
            return (
              <article
                className={`notification-card${notification.is_read ? " notification-card--read" : " notification-card--unread"}`}
                key={notification.id}
              >
                <span className="notification-card__icon" aria-hidden="true"><Bell size={17} /></span>
                <div className="notification-card__content">
                  <div className="notification-card__heading">
                    <h3>{text.title}</h3>
                    <span>{notification.is_read ? labels.readState : labels.unread}</span>
                  </div>
                  <p>{text.message}</p>
                  <time dateTime={notification.created_at}>
                    {new Intl.DateTimeFormat(locale === "bn" ? "bn-BD" : "en", {
                      dateStyle: "medium",
                      timeStyle: "short",
                    }).format(new Date(notification.created_at))}
                  </time>
                  <div className="notification-card__actions">
                    <Link
                      className="notification-card__link"
                      href={notificationHref(notification)}
                      aria-label={labels.open}
                      onClick={(event) => {
                        event.preventDefault();
                        void openNotification(notification);
                      }}
                    >
                      <ExternalLink size={14} /> {labels.open}
                    </Link>
                    {!notification.is_read && (
                      <button
                        className="notification-card__action"
                        type="button"
                        disabled={busyId === notification.id}
                        onClick={() => void updateNotification(notification.id, { is_read: true })}
                      >
                        <CheckCheck size={14} /> {labels.read}
                      </button>
                    )}
                    {!["membership", "system"].includes(notification.notification_type) && (
                      <button
                        className="notification-card__action"
                        type="button"
                        disabled={busyId === notification.id}
                        aria-label={labels.dismiss}
                        onClick={() => void updateNotification(notification.id, { is_dismissed: true })}
                      >
                        <Trash2 size={14} /> {labels.dismiss}
                      </button>
                    )}
                  </div>
                </div>
              </article>
            );
          })}
        </div>
      )}
    </section>
  );
}

export function NotificationBell({
  userId = null,
  locale = "en",
}: {
  userId?: string | null;
  locale?: Locale;
} = {}) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [notifications, setNotifications] = useState<NotificationItem[]>([]);
  const [unreadCount, setUnreadCount] = useState(0);
  const [errorMessage, setErrorMessage] = useState("");
  const [loading, setLoading] = useState(false);
  const [currentLocale, setCurrentLocale] = useState(locale);

  const refresh = useCallback(async () => {
    if (!userId) return;
    setLoading(true);
    try {
      const appCheckToken = await getFirebaseAppCheckToken();
      const result = await listFirestoreNotificationsAction(5, appCheckToken ?? "");
      setNotifications(result.notifications);
      setUnreadCount(result.unreadCount);
      setCurrentLocale(result.locale);
      setErrorMessage("");
    } catch {
      setErrorMessage("Notifications could not be loaded.");
    } finally {
      setLoading(false);
    }
  }, [userId]);

  useEffect(() => {
    if (!userId) return;
    const initialRefresh = window.setTimeout(() => void refresh(), 0);
    const closeStream = openNotificationStream(
      () => void refresh(),
      () => setErrorMessage("Notifications could not be refreshed."),
    );
    return () => {
      window.clearTimeout(initialRefresh);
      closeStream();
    };
  }, [refresh, userId]);

  if (!userId) return null;

  return (
    <div className="notification-wrap" aria-busy={loading}>
      <button
        className="icon-button notification-button"
        onClick={() => setOpen((value) => !value)}
        aria-label={currentLocale === "bn" ? `বিজ্ঞপ্তি${unreadCount ? `, ${unreadCount}টি অপঠিত` : ""}` : `Notifications${unreadCount ? `, ${unreadCount} unread` : ""}`}
        aria-expanded={open}
        type="button"
      >
        <Bell size={19} />
        {unreadCount > 0 && <span className="notification-count">{unreadCount > 99 ? "99+" : unreadCount}</span>}
      </button>
      {open && (
        <div className="notification-popover">
          <div className="notification-popover__head">
            <strong>{currentLocale === "bn" ? "বিজ্ঞপ্তি" : "Notifications"}</strong>
            <Link href="/notifications">{currentLocale === "bn" ? "সব দেখুন" : "View all"}</Link>
          </div>
          {errorMessage && <p className="notification-empty" role="alert">{errorMessage}</p>}
          {notifications.length ? notifications.map((notification) => {
            const text = notificationText(notification, currentLocale);
            return (
              <Link
                className={`notification-item${notification.is_read ? "" : " notification-item--unread"}`}
                href={notificationHref(notification)}
                key={notification.id}
                onClick={(event) => {
                  event.preventDefault();
                  void (async () => {
                    if (!notification.is_read && userId) {
                      try {
                        const appCheckToken = await getFirebaseAppCheckToken();
                        await updateFirestoreNotificationAction(
                          notification.id,
                          { isRead: true },
                          appCheckToken ?? "",
                        );
                        await refresh();
                      } catch {
                        setErrorMessage("Notification could not be marked as read.");
                        return;
                      }
                    }
                    setOpen(false);
                    router.push(notificationHref(notification));
                  })();
                }}
              >
                <span className="notification-item__icon"><Bell size={16} /></span>
                <span><strong>{text.title}</strong><small>{text.message}</small></span>
              </Link>
            );
          }) : !errorMessage && <p className="notification-empty">{currentLocale === "bn" ? "কোনো নতুন বিজ্ঞপ্তি নেই।" : "No new notifications."}</p>}
        </div>
      )}
    </div>
  );
}
