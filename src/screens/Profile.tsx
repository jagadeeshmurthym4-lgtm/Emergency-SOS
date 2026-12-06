import { useState, type FormEvent } from "react";
import { Plus, Trash2, UserRound } from "lucide-react";
import type { MedicalId } from "../services/localData";
import { normalizeIndianPhone } from "../services/contacts";

export type UserProfile = {
  name: string;
  phoneNumbers: string[];
};

type ProfileProps = {
  profile: UserProfile;
  medicalId: MedicalId;
  optedIn: boolean;
  onSave: (profile: UserProfile, medicalId: MedicalId, optedIn: boolean) => string | null;
};

export function Profile({ profile, medicalId: savedMedicalId, optedIn: savedOptIn, onSave }: ProfileProps) {
  const [name, setName] = useState(profile.name);
  const [phoneNumbers, setPhoneNumbers] = useState(profile.phoneNumbers.length ? profile.phoneNumbers : [""]);
  const [medicalId, setMedicalId] = useState(savedMedicalId);
  const [optedIn, setOptedIn] = useState(savedOptIn);
  const [error, setError] = useState<string | null>(null);
  const [phoneErrors, setPhoneErrors] = useState<Record<number, string>>({});
  const [saved, setSaved] = useState(false);

  function updatePhone(index: number, value: string) {
    setPhoneNumbers((current) => current.map((phone, phoneIndex) => phoneIndex === index ? value : phone));
    setPhoneErrors((current) => {
      const next = { ...current };
      delete next[index];
      return next;
    });
    setSaved(false);
  }

  function saveProfile(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const normalizedNumbers = phoneNumbers.map((phone) => phone.trim() ? normalizeIndianPhone(phone) : "");
    const invalidPhones = Object.fromEntries(normalizedNumbers
      .map((phone, index) => [index, phone === null ? "Enter a valid 10-digit Indian mobile number (+91)." : null])
      .filter((entry): entry is [number, string] => entry[1] !== null));
    if (Object.keys(invalidPhones).length > 0) {
      setPhoneErrors(invalidPhones);
      setError(null);
      return;
    }
    setPhoneErrors({});

    const numbers = normalizedNumbers.filter((phone): phone is string => Boolean(phone));
    const saveError = onSave({ name: name.trim(), phoneNumbers: numbers }, medicalId, optedIn);
    if (saveError) {
      setError(saveError);
      setSaved(false);
      return;
    }
    setError(null);
    setSaved(true);
  }

  return (
    <div className="screen-stack">
      <header className="page-heading">
        <div><div className="eyebrow">YOUR DETAILS <span className="eyebrow-divider">/</span> LOCAL WITH OPT-IN</div><h1>Profile</h1><p>Add your name and phone numbers for this browser session, or opt in to keep them on this device.</p></div>
      </header>

      <section className="surface-card profile-card">
        <div className="section-title-row"><div><span className="card-overline">PERSONAL PROFILE</span><h2>Your information</h2></div><UserRound className="profile-section-icon" size={22} /></div>
        <form className="profile-form" noValidate onSubmit={saveProfile}>
          <label>Your name<input autoComplete="name" maxLength={80} onChange={(event) => { setName(event.target.value); setSaved(false); }} placeholder="Enter your name" value={name} /></label>
          <fieldset className="profile-phone-fields">
            <legend>Phone numbers</legend>
            {phoneNumbers.map((phone, index) => (
              <div className="profile-phone-input" key={index}>
                <input
                  aria-label={`Phone number ${index + 1}`}
                  aria-describedby={phoneErrors[index] ? `profile-phone-error-${index}` : undefined}
                  aria-invalid={Boolean(phoneErrors[index])}
                  autoComplete="tel"
                  onChange={(event) => updatePhone(index, event.target.value)}
                  placeholder="+91 98765 43210"
                  type="tel"
                  value={phone}
                />
                {phoneNumbers.length > 1 && <button aria-label={`Remove phone number ${index + 1}`} className="icon-button icon-button--danger" onClick={() => { setPhoneNumbers((current) => current.filter((_value, phoneIndex) => phoneIndex !== index)); setPhoneErrors({}); }} type="button"><Trash2 size={16} /></button>}
                {phoneErrors[index] && <span className="contact-form-error" id={`profile-phone-error-${index}`} role="alert">{phoneErrors[index]}</span>}
              </div>
            ))}
            <button className="subtle-link profile-add-phone" onClick={() => setPhoneNumbers((current) => [...current, ""])} type="button"><Plus size={15} /> Add another number</button>
          </fieldset>
          <fieldset className="medical-id-fields">
            <legend>Medical ID · optional</legend>
            <label className="medical-id-opt-in">
              <input checked={optedIn} onChange={(event) => setOptedIn(event.target.checked)} type="checkbox" />
              <span>Opt in to save my profile and Medical ID on this device</span>
            </label>
            <p className="form-hint">Only saved after you opt in and choose Save profile. These details stay in this browser and are not sent to emergency services.</p>
            {optedIn && (
              <div className="medical-id-inputs">
                <label>Blood group
                  <select onChange={(event) => setMedicalId((current) => ({ ...current, bloodGroup: event.target.value }))} value={medicalId.bloodGroup}>
                    <option value="">Not provided</option>
                    {["A+", "A−", "B+", "B−", "AB+", "AB−", "O+", "O−", "Unknown"].map((group) => <option key={group} value={group}>{group}</option>)}
                  </select>
                </label>
                <label>Allergies<textarea maxLength={1000} onChange={(event) => setMedicalId((current) => ({ ...current, allergies: event.target.value }))} value={medicalId.allergies} /></label>
                <label>Medications<textarea maxLength={1000} onChange={(event) => setMedicalId((current) => ({ ...current, medications: event.target.value }))} value={medicalId.medications} /></label>
                <label>ICE notes<textarea maxLength={1000} onChange={(event) => setMedicalId((current) => ({ ...current, iceNotes: event.target.value }))} value={medicalId.iceNotes} /></label>
              </div>
            )}
          </fieldset>
          {error && <p className="contact-form-error" role="alert">{error}</p>}
          {saved && <p className="profile-save-status" role="status">Profile saved for this session.</p>}
          {!optedIn && <p className="form-hint">Without opt-in, profile details stay in memory while this page is open and are cleared when you close or reload it.</p>}
          <div className="modal-actions"><button className="primary-button" type="submit">Save profile</button></div>
        </form>
      </section>
    </div>
  );
}
