import {
  Activity,
  ClipboardList,
  LayoutDashboard,
  PhoneCall,
  Settings,
  Shield,
  UsersRound,
  type LucideIcon,
} from "lucide-react";
import type { Screen } from "../types";

const navigation: { label: Screen; icon: LucideIcon }[] = [
  { label: "Overview", icon: LayoutDashboard },
  { label: "Trusted contacts", icon: UsersRound },
  { label: "Alert history", icon: ClipboardList },
  { label: "Emergency actions", icon: PhoneCall },
  { label: "Settings", icon: Settings },
];

type NavigationProps = {
  active: Screen;
  onNavigate: (screen: Screen) => void;
};

function Brand() {
  return (
    <div className="brand-lockup">
      <span className="brand-mark"><Shield size={20} strokeWidth={2.2} /></span>
      <span className="brand-copy"><strong>Emergency SOS</strong><small>PERSONAL SAFETY</small></span>
    </div>
  );
}

export function Sidebar({ active, onNavigate }: NavigationProps) {
  return (
    <aside className="sidebar">
      <Brand />
      <div className="sidebar-label">WORKSPACE</div>
      <nav aria-label="Main navigation" className="sidebar-nav">
        {navigation.map(({ label, icon: Icon }) => (
          <button
            aria-label={label}
            aria-current={active === label ? "page" : undefined}
            className={`nav-item ${active === label ? "is-active" : ""}`}
            key={label}
            onClick={() => onNavigate(label)}
            type="button"
          >
            <Icon aria-hidden="true" size={18} strokeWidth={1.8} />
            <span>{label}</span>
            {label === "Overview" && <span className="nav-live-dot" />}
          </button>
        ))}
      </nav>
      <div className="sidebar-bottom">
        <div className="sidebar-help-icon"><Activity size={18} /></div>
        <div><strong>Here for you</strong><span>Safety starts with a plan.</span></div>
      </div>
      <div className="sidebar-user">
        <div className="avatar avatar--sidebar">AS</div>
        <div className="sidebar-user-copy"><strong>Asha Sharma</strong><span>Demo profile</span></div>
        <span className="demo-dot" title="Demo data" />
      </div>
    </aside>
  );
}

export function MobileNavigation({ active, onNavigate }: NavigationProps) {
  const mobileItems = navigation.filter(({ label }) => label !== "Settings");

  return (
    <nav aria-label="Mobile navigation" className="mobile-nav">
      {mobileItems.map(({ label, icon: Icon }) => (
        <button
          aria-current={active === label ? "page" : undefined}
          className={`mobile-nav-item ${active === label ? "is-active" : ""}`}
          key={label}
          onClick={() => onNavigate(label)}
          type="button"
        >
          <Icon aria-hidden="true" size={19} strokeWidth={1.8} />
          <span>{label === "Trusted contacts" ? "Contacts" : label === "Emergency actions" ? "Actions" : label === "Alert history" ? "History" : label}</span>
        </button>
      ))}
      <button
        aria-current={active === "Settings" ? "page" : undefined}
        className={`mobile-nav-item ${active === "Settings" ? "is-active" : ""}`}
        onClick={() => onNavigate("Settings")}
        type="button"
      >
        <Settings aria-hidden="true" size={19} strokeWidth={1.8} />
        <span>Settings</span>
      </button>
    </nav>
  );
}
