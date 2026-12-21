"use client";

import {
  CircleHelp,
  Droplet,
  HeartPulse,
  Info,
  X,
  type LucideIcon,
} from "lucide-react";
import type { Section } from "@/types/app";

export type SidebarItem = {
  key: Section;
  label: string;
  icon: LucideIcon;
};

type AppSidebarProps = {
  items: SidebarItem[];
  activeSection: Section;
  isOpen: boolean;
  requestCount: number;
  labels: {
    closeMenu: string;
    home: string;
    donateBlood: string;
    saveLives: string;
    together: string;
    university: string;
    about: string;
    contact: string;
    mainNavigation: string;
    club: string;
    community: string;
  };
  onClose: () => void;
  onNavigate: (section: Section) => void;
};

export function AppSidebar({
  items,
  activeSection,
  isOpen,
  requestCount,
  labels,
  onClose,
  onNavigate,
}: AppSidebarProps) {
  return (
    <aside className={`sidebar ${isOpen ? "sidebar--open" : ""}`}>
      <button
        className="sidebar__close"
        onClick={onClose}
        aria-label={labels.closeMenu}
        type="button"
      >
        <X size={20} />
      </button>
      <button
        className="brand"
        onClick={() => onNavigate("home")}
        type="button"
        aria-label={labels.home}
      >
        <span className="brand__mark">
          <Droplet size={31} fill="currentColor" strokeWidth={1.5} />
        </span>
        <strong>BU Blood Bank</strong>
        <span className="brand__tag">
          <b>{labels.donateBlood}</b> · {labels.saveLives}
        </span>
      </button>
      <nav className="side-nav" aria-label={labels.mainNavigation}>
        {items.map(({ key, label, icon: Icon }) => (
          <button
            className={`side-nav__item ${activeSection === key ? "side-nav__item--active" : ""}`}
            key={key}
            onClick={() => onNavigate(key)}
            type="button"
          >
            <Icon size={17} />
            <span>{label}</span>
            {key === "requests" && requestCount > 0 && (
              <span className="nav-count">{requestCount}</span>
            )}
          </button>
        ))}
        <div className="side-nav__divider" />
        <button
          className="side-nav__item"
          onClick={() => onNavigate("profile")}
          type="button"
        >
          <Info size={17} />
          <span>{labels.about}</span>
        </button>
        <button
          className="side-nav__item"
          onClick={() => onNavigate("profile")}
          type="button"
        >
          <CircleHelp size={17} />
          <span>{labels.contact}</span>
        </button>
      </nav>
      <div
        className="sidebar-community"
        role="img"
        aria-label={labels.university}
      >
        <span className="sidebar-community__heart">
          <HeartPulse size={29} />
        </span>
        <strong>{labels.together}</strong>
        <span>{labels.university}</span>
      </div>
      <div className="sidebar__foot">
        {labels.club} <span>·</span> {labels.community}
      </div>
    </aside>
  );
}
