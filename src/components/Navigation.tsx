import {
  Activity,
  ClipboardList,
  HeartHandshake,
  LayoutDashboard,
  MapPinned,
  PhoneCall,
  Settings,
  Shield,
  UsersRound,
  UserRound,
  type LucideIcon,
} from "lucide-react";
import type { Screen } from "../types";
import type { Language, TranslationKey } from "../services/language";
import { translate } from "../services/language";

const navigation: { label: Screen; icon: LucideIcon }[] = [
  { label: "Overview", icon: LayoutDashboard },
  { label: "Nearby Services", icon: MapPinned },
  { label: "Trusted contacts", icon: UsersRound },
  { label: "Alert history", icon: ClipboardList },
  { label: "Bystander Mode", icon: HeartHandshake },
  { label: "Emergency actions", icon: PhoneCall },
  { label: "Profile", icon: UserRound },
  { label: "Settings", icon: Settings },
];

type NavigationProps = {
  active: Screen;
  onNavigate: (screen: Screen) => void;
  profileName?: string;
  language: Language;
};

const navigationKeys: Record<Screen, TranslationKey> = {
  Overview: "nav.overview",
  "Nearby Services": "nav.nearby",
  "Trusted contacts": "nav.contacts",
  "Alert history": "nav.history",
  "Bystander Mode": "nav.bystander",
  "Emergency actions": "nav.actions",
  Profile: "nav.profile",
  Settings: "nav.settings",
};

function Brand() {
  return (
    <div className="brand-lockup">
      <span className="brand-mark"><Shield size={20} strokeWidth={2.2} /></span>
      <span className="brand-copy"><strong>Emergency SOS</strong><small>PERSONAL SAFETY</small></span>
    </div>
  );
}

export function Sidebar({ active, onNavigate, profileName = "", language }: NavigationProps) {
  const initials = profileName.trim().split(/\s+/).slice(0, 2).map((part) => part[0]).join("").toUpperCase();
  return (
    <aside className="sidebar">
      <Brand />
      <div className="sidebar-label">{translate(language, "workspace")}</div>
      <nav aria-label="Main navigation" className="sidebar-nav">
        {navigation.map(({ label, icon: Icon }) => (
          <button
            aria-label={label === "Bystander Mode" ? "Help someone" : label === "Nearby Services" ? "Nearby services" : label}
            aria-current={active === label ? "page" : undefined}
            className={`nav-item ${active === label ? "is-active" : ""}`}
            key={label}
            onClick={() => onNavigate(label)}
            type="button"
          >
            <Icon aria-hidden="true" size={18} strokeWidth={1.8} />
            <span>{translate(language, navigationKeys[label])}</span>
            {label === "Overview" && <span className="nav-live-dot" />}
          </button>
        ))}
      </nav>
      <div className="sidebar-bottom">
        <div className="sidebar-help-icon"><Activity size={18} /></div>
        <div><strong>Here for you</strong><span>Safety starts with a plan.</span></div>
      </div>
      <button aria-label="Open profile" className="sidebar-user" onClick={() => onNavigate("Profile")} type="button">
        <div className="avatar avatar--sidebar">{initials || <UserRound size={15} />}</div>
        <div className="sidebar-user-copy"><strong>{profileName || "Your profile"}</strong><span>Session only</span></div>
      </button>
    </aside>
  );
}

export function MobileNavigation({ active, onNavigate, language }: NavigationProps) {
  const mobileItems = navigation.filter(({ label }) => label !== "Settings");

  return (
    <nav aria-label="Mobile navigation" className="mobile-nav">
      {mobileItems.map(({ label, icon: Icon }) => (
        <button
          aria-current={active === label ? "page" : undefined}
          aria-label={translate(language, navigationKeys[label])}
          className={`mobile-nav-item ${active === label ? "is-active" : ""}`}
          key={label}
          onClick={() => onNavigate(label)}
          type="button"
        >
          <Icon aria-hidden="true" size={19} strokeWidth={1.8} />
          <span>{translate(language, navigationKeys[label])}</span>
        </button>
      ))}
      <button
        aria-current={active === "Settings" ? "page" : undefined}
        className={`mobile-nav-item ${active === "Settings" ? "is-active" : ""}`}
        onClick={() => onNavigate("Settings")}
        type="button"
      >
        <Settings aria-hidden="true" size={19} strokeWidth={1.8} />
        <span>{translate(language, "nav.settings")}</span>
      </button>
    </nav>
  );
}
