import { useState } from "react";
import { Flame, HeartPulse, Phone, Shield, ShieldAlert, Siren, UsersRound } from "lucide-react";
import { Modal } from "../components/Modal";

const services = [
  { id: "police", number: "112", service: "Police", detail: "National emergency response", icon: Siren, accent: "red" },
  { id: "ambulance", number: "112", service: "Ambulance", detail: "Medical emergency response", icon: HeartPulse, accent: "green" },
  { id: "fire", number: "112", service: "Fire", detail: "Fire and rescue response", icon: Flame, accent: "orange" },
  { id: "women", number: "181", service: "Women Helpline", detail: "Women in distress support", icon: Shield, accent: "blue" },
  { id: "child", number: "1098", service: "Child Helpline", detail: "Child protection support", icon: UsersRound, accent: "green" },
  { id: "cyber", number: "1930", service: "Cyber Crime Helpline", detail: "Report cyber financial fraud", icon: ShieldAlert, accent: "blue" },
];

export function Actions({ countryRegion }: { countryRegion: "India" | "Other region" }) {
  const [selected, setSelected] = useState<(typeof services)[number] | null>(null);

  return (
    <div className="screen-stack">
      <header className="page-heading">
        <div><div className="eyebrow">KEEP CLOSE AT HAND <span className="eyebrow-divider">/</span> {countryRegion.toUpperCase()}</div><h1>Emergency actions</h1><p>Important numbers and a simple plan for getting help.</p></div>
      </header>

      {countryRegion === "India" ? <section className="actions-banner">
        <div className="actions-banner-icon"><Phone size={20} /></div>
        <div><span className="card-overline">INDIA EMERGENCY NUMBER</span><h2>One number. Any emergency.</h2><p>112 is India's national emergency response number.</p></div>
        <div className="actions-banner-number">112</div>
      </section> : <section className="actions-banner">
        <div className="actions-banner-icon"><Phone size={20} /></div>
        <div><span className="card-overline">YOUR REGION</span><h2>Use your local emergency number</h2><p>The India-specific directory is hidden. Select India in Settings to view Indian helplines.</p></div>
      </section>}

      {countryRegion === "India" ? <section className="number-section">
        <div className="section-title-row"><div><span className="card-overline">QUICK REFERENCE</span><h2>Emergency numbers</h2></div><span className="demo-tag">CALL REQUIRES CONFIRMATION</span></div>
        <div className="number-grid">
          {services.map(({ id, number, service, detail, icon: Icon, accent }) => (
            <article className="surface-card number-card" key={id}>
              <div className={`number-icon number-icon--${accent}`}><Icon size={20} /></div>
              <div className="number-card-copy"><span>{service}</span><strong>{number}</strong><small>{detail}</small></div>
              <button aria-label={`Call ${service} ${number}`} className="number-action" onClick={() => setSelected(services.find((item) => item.id === id) ?? null)} type="button"><Phone size={15} /></button>
            </article>
          ))}
        </div>
      </section> : <section className="surface-card action-plan-card"><p className="regional-number-note">For emergencies, contact the local emergency service for your location. This app does not dispatch responders.</p></section>}

      <section className="surface-card action-plan-card">
        <div className="section-title-row"><div><span className="card-overline">A SIMPLE PLAN</span><h2>When you need support</h2></div><span className="action-plan-icon"><Shield size={18} /></span></div>
        <div className="plan-steps">
          <div className="plan-step"><span>01</span><div><strong>Find a safe place</strong><p>Move toward a well-lit, public area if you can.</p></div></div>
          <div className="plan-step"><span>02</span><div><strong>Reach someone you trust</strong><p>Contact a trusted person when it feels safe to do so.</p></div></div>
          <div className="plan-step"><span>03</span><div><strong>Contact local emergency services</strong><p>Use the appropriate local number if you need urgent help.</p></div></div>
        </div>
        <div className="demo-note"><span className="demo-note-star">✳</span> Numbers shown are for India; use the local number for your region.</div>
      </section>

      {selected && (
        <Modal onClose={() => setSelected(null)} title={`Call ${selected.service}?`} eyebrow="CONFIRM EMERGENCY CALL">
          <div className="call-preview-icon"><Phone size={22} /></div>
          <p className="modal-body-copy">Your device will open its calling interface for {selected.service} at {selected.number}. Confirm the call there.</p>
          <div className="modal-actions">
            <button className="secondary-button" onClick={() => setSelected(null)} type="button">Not now</button>
            <a className="primary-button" href={`tel:${selected.number}`} onClick={() => setSelected(null)}>Open calling interface</a>
          </div>
        </Modal>
      )}
    </div>
  );
}
