"use client";

import Link from "next/link";
import {
  ChevronDown,
  Menu,
  Moon,
  Search,
  Sun,
  X,
} from "lucide-react";
import { NotificationBell } from "@/components/notifications/notification-center";
import type { Locale } from "@/types/app";

type AppTopbarProps = {
  query: string;
  theme: "light" | "dark";
  currentUserId?: string | null;
  locale?: Locale;
  notificationsOpen: boolean;
  notificationItems: string[];
  labels: {
    menu: string;
    search: string;
    clearSearch: string;
    notifications: string;
    noNotifications: string;
    darkMode: string;
    language: string;
    guest: string;
    accountPlaceholder: string;
  };
  onQueryChange: (value: string) => void;
  onOpenMenu: () => void;
  onToggleNotifications: () => void;
  onToggleTheme: () => void;
  onToggleLanguage: () => void;
};

export function AppTopbar({
  query,
  theme,
  currentUserId,
  locale,
  labels,
  onQueryChange,
  onOpenMenu,
  onToggleTheme,
  onToggleLanguage,
}: AppTopbarProps) {
  return (
    <header className="topbar">
      <button
        className="mobile-menu icon-button"
        onClick={onOpenMenu}
        aria-label={labels.menu}
        type="button"
      >
        <Menu size={21} />
      </button>
      <label className="search-box">
        <Search size={17} />
        <input
          aria-label={labels.search}
          onChange={(event) => onQueryChange(event.target.value)}
          placeholder={labels.search}
          value={query}
        />
        {query && (
          <button
            aria-label={labels.clearSearch}
            onClick={() => onQueryChange("")}
            type="button"
          >
            <X size={15} />
          </button>
        )}
      </label>
      <div className="topbar__actions">
        <NotificationBell
          userId={currentUserId}
          locale={locale}
        />
        <button
          className="icon-button theme-toggle"
          onClick={onToggleTheme}
          aria-label={labels.darkMode}
          type="button"
        >
          {theme === "dark" ? <Sun size={18} /> : <Moon size={18} />}
        </button>
        <button
          className="language-button"
          onClick={onToggleLanguage}
          aria-label={labels.language}
          type="button"
        >
          {labels.language}
        </button>
        <Link
          className="account-button"
          href="/login"
          aria-label={labels.accountPlaceholder}
        >
          <span className="avatar avatar--account">BU</span>
          <span className="account-button__info">
            <strong>{labels.guest}</strong>
            <small>{labels.accountPlaceholder}</small>
          </span>
          <ChevronDown size={16} />
        </Link>
      </div>
    </header>
  );
}
