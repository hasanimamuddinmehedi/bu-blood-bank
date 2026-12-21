"use client";

import type { LucideIcon } from "lucide-react";
import type { Section } from "@/types/app";

type MobileNavigationProps = {
  items: { key: Section; label: string; icon: LucideIcon }[];
  activeSection: Section;
  label: string;
  onNavigate: (section: Section) => void;
};

export function MobileNavigation({
  items,
  activeSection,
  label,
  onNavigate,
}: MobileNavigationProps) {
  return (
    <nav className="mobile-nav" aria-label={label}>
      {items.map(({ key, label: itemLabel, icon: Icon }) => (
        <button
          className={
            activeSection === key
              ? "mobile-nav__item mobile-nav__item--active"
              : "mobile-nav__item"
          }
          key={key}
          onClick={() => onNavigate(key)}
          type="button"
        >
          <Icon size={19} />
          <span>{itemLabel}</span>
        </button>
      ))}
    </nav>
  );
}
