import { useState, type FormEvent } from "react";
import { Check, Heart, Pencil, Plus, ShieldCheck, Trash2, UsersRound } from "lucide-react";
import { Avatar } from "../components/Avatar";
import { Modal } from "../components/Modal";
import { PublicSmsContacts } from "../components/PublicSmsContacts";
import { createId } from "../services/alerts";
import { normalizeIndianPhone, validateContactName } from "../services/contacts";
import type { Contact } from "../types";

type ContactsProps = {
  contacts: Contact[];
  onContactsChange: (contacts: Contact[]) => void;
};

export function Contacts({ contacts, onContactsChange }: ContactsProps) {
  const [editorOpen, setEditorOpen] = useState(false);
  const [editing, setEditing] = useState<Contact | null>(null);
  const [pendingDelete, setPendingDelete] = useState<Contact | null>(null);
  const [formError, setFormError] = useState<string | null>(null);

  function openEditor(contact: Contact | null = null) {
    setEditing(contact);
    setFormError(null);
    setEditorOpen(true);
  }

  function saveContact(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const formData = new FormData(event.currentTarget);
    const name = String(formData.get("name")).trim();
    const phoneInput = String(formData.get("phone"));
    const relationship = String(formData.get("relationship")).trim() || "Trusted contact";
    const nameError = validateContactName(name);
    const normalizedPhone = normalizeIndianPhone(phoneInput);

    if (nameError) {
      setFormError(nameError);
      return;
    }
    if (!normalizedPhone) {
      setFormError("Enter a valid Indian mobile number: 10 digits starting with 6–9, optionally with +91.");
      return;
    }
    if (contacts.some((contact) => contact.id !== editing?.id && normalizeIndianPhone(contact.phone) === normalizedPhone)) {
      setFormError("That phone number is already saved to another contact.");
      return;
    }

    const nextContact: Contact = {
      id: editing?.id ?? createId("contact"),
      name,
      relationship,
      phone: normalizedPhone,
      isEmergencyContact: formData.get("isEmergencyContact") === "on",
      selectedForAlerts: editing?.selectedForAlerts ?? false,
      isSample: false,
    };
    onContactsChange(editing
      ? contacts.map((contact) => contact.id === editing.id ? nextContact : contact)
      : [...contacts, nextContact]);
    setEditorOpen(false);
  }

  function toggleAlertSelection(contactId: string, selectedForAlerts: boolean) {
    onContactsChange(contacts.map((contact) => contact.id === contactId ? { ...contact, selectedForAlerts } : contact));
  }

  return (
    <div className="screen-stack">
      <header className="page-heading">
        <div><div className="eyebrow">YOUR SUPPORT SYSTEM <span className="eyebrow-divider">/</span> LOCAL CONTACTS + SERVER-VERIFIED SMS</div><h1>Trusted contacts</h1><p>Manage your private on-device circle. These entries do not authorize SMS delivery.</p></div>
        <button className="primary-button" onClick={() => openEditor()} type="button"><Plus size={17} /> Add contact</button>
      </header>

      <section className="surface-card contacts-page-card">
        <div className="section-title-row contacts-section-head">
          <div><span className="card-overline">YOUR CIRCLE</span><h2>{contacts.length} trusted {contacts.length === 1 ? "person" : "people"}</h2></div>
          <span className="demo-tag">{contacts.some((contact) => contact.isSample) ? "FICTIONAL STARTER SAMPLES" : "LOCAL CONTACTS"}</span>
        </div>
        {contacts.length === 0 ? (
          <div className="empty-state">
            <div className="empty-state-icon"><UsersRound size={24} /></div>
            <h3>Your circle starts here</h3>
            <p>Add someone you trust. Contacts are stored only in this browser on this device.</p>
            <button className="primary-button" onClick={() => openEditor()} type="button"><Plus size={17} /> Add your first contact</button>
          </div>
        ) : (
          <div className="contact-list">
            {contacts.map((contact) => (
              <article className={`contact-row ${contact.selectedForAlerts ? "contact-row--selected" : ""}`} key={contact.id}>
                <Avatar name={contact.name} />
                <div className="contact-row-main">
                  <strong>{contact.name}</strong>
                  <span>{contact.relationship}</span>
                  <span className="contact-row-phone">{contact.phone}</span>
                </div>
                <div className="contact-row-tags">
                  {contact.isSample && <span className="contact-sample-badge">Sample</span>}
                  {contact.isEmergencyContact && <span className="contact-row-tag"><Heart size={12} /> Emergency contact</span>}
                </div>
                <label className="contact-selection">
                  <input
                    aria-label={`Select ${contact.name} for future emergency alerts`}
                    checked={contact.selectedForAlerts}
                    onChange={(event) => toggleAlertSelection(contact.id, event.target.checked)}
                    type="checkbox"
                  />
                  <span><Check size={12} /> {contact.selectedForAlerts ? "Selected" : "Select for alerts"}</span>
                </label>
                <div className="contact-row-actions">
                  <button aria-label={`Edit ${contact.name}`} className="icon-button" onClick={() => openEditor(contact)} type="button"><Pencil size={16} /></button>
                  <button aria-label={`Delete ${contact.name}`} className="icon-button icon-button--danger" onClick={() => setPendingDelete(contact)} type="button"><Trash2 size={16} /></button>
                </div>
              </article>
            ))}
          </div>
        )}
        <div className="demo-note"><span className="demo-note-star">✳</span> These contacts and selections remain on this device and are never used as SMS recipients.</div>
      </section>

      <PublicSmsContacts />

      <section className="contact-tip">
        <div className="contact-tip-icon"><ShieldCheck size={17} /></div>
        <div><strong>Choose your circle with care</strong><span>Local contacts and server-stored SMS contacts are separate lists. Sender attestation does not verify each recipient’s permission.</span></div>
      </section>

      {editorOpen && (
        <Modal onClose={() => setEditorOpen(false)} title={editing ? "Edit contact" : "Add a trusted contact"} eyebrow="YOUR CIRCLE">
          <form className="contact-form" noValidate onSubmit={saveContact}>
            <label>Full name<input autoFocus defaultValue={editing?.name ?? ""} maxLength={80} name="name" placeholder="e.g. Sam Taylor" required /></label>
            <label>Relationship<input defaultValue={editing?.relationship ?? ""} maxLength={60} name="relationship" placeholder="e.g. Friend, sibling" /></label>
            <label>Indian mobile number<input defaultValue={editing?.phone ?? ""} name="phone" placeholder="+91 98765 43210" required type="tel" /></label>
            <label className="emergency-contact-checkbox"><input defaultChecked={editing?.isEmergencyContact ?? false} name="isEmergencyContact" type="checkbox" /><span><Heart size={15} /> Mark as an emergency contact</span></label>
            {formError && <p className="contact-form-error" role="alert">{formError}</p>}
            <p className="form-hint">Use a 10-digit Indian mobile number starting with 6–9, optionally with +91. Details remain in this browser only.</p>
            <div className="modal-actions"><button className="secondary-button" onClick={() => setEditorOpen(false)} type="button">Cancel</button><button className="primary-button" type="submit">{editing ? "Save changes" : "Add contact"}</button></div>
          </form>
        </Modal>
      )}

      {pendingDelete && (
        <Modal onClose={() => setPendingDelete(null)} title="Remove this contact?" eyebrow="CONFIRM ACTION">
          <p className="modal-body-copy">Remove {pendingDelete.name} and their future alert-recipient selection? Existing SOS records and alert history will remain unchanged.</p>
          <div className="modal-actions"><button className="secondary-button" onClick={() => setPendingDelete(null)} type="button">Keep contact</button><button className="danger-button" onClick={() => { onContactsChange(contacts.filter((contact) => contact.id !== pendingDelete.id)); setPendingDelete(null); }} type="button">Remove contact</button></div>
        </Modal>
      )}
    </div>
  );
}
