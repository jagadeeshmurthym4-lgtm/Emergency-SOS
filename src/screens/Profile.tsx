import { useState, type FormEvent } from "react";
import { Plus, Trash2, UserRound } from "lucide-react";

export type UserProfile = {
  name: string;
  phoneNumbers: string[];
};

type ProfileProps = {
  profile: UserProfile;
  onSave: (profile: UserProfile) => void;
};

export function Profile({ profile, onSave }: ProfileProps) {
  const [name, setName] = useState(profile.name);
  const [phoneNumbers, setPhoneNumbers] = useState(profile.phoneNumbers.length ? profile.phoneNumbers : [""]);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);

  function updatePhone(index: number, value: string) {
    setPhoneNumbers((current) => current.map((phone, phoneIndex) => phoneIndex === index ? value : phone));
    setSaved(false);
  }

  function saveProfile(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const numbers = phoneNumbers.map((phone) => phone.trim()).filter(Boolean);
    if (numbers.some((phone) => {
      const digits = phone.replace(/\D/g, "");
      return !/^\+?[\d\s().-]+$/.test(phone) || digits.length < 7 || digits.length > 15;
    })) {
      setError("Enter phone numbers with 7–15 digits, including an optional country code.");
      return;
    }

    onSave({ name: name.trim(), phoneNumbers: numbers });
    setError(null);
    setSaved(true);
  }

  return (
    <div className="screen-stack">
      <header className="page-heading">
        <div><div className="eyebrow">YOUR DETAILS <span className="eyebrow-divider">/</span> PRIVATE TO THIS SESSION</div><h1>Profile</h1><p>Add your name and phone numbers for this browser session.</p></div>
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
                  autoComplete="tel"
                  onChange={(event) => updatePhone(index, event.target.value)}
                  placeholder="+91 98765 43210"
                  type="tel"
                  value={phone}
                />
                {phoneNumbers.length > 1 && <button aria-label={`Remove phone number ${index + 1}`} className="icon-button icon-button--danger" onClick={() => setPhoneNumbers((current) => current.filter((_value, phoneIndex) => phoneIndex !== index))} type="button"><Trash2 size={16} /></button>}
              </div>
            ))}
            <button className="subtle-link profile-add-phone" onClick={() => setPhoneNumbers((current) => [...current, ""])} type="button"><Plus size={15} /> Add another number</button>
          </fieldset>
          {error && <p className="contact-form-error" role="alert">{error}</p>}
          {saved && <p className="profile-save-status" role="status">Saved for this browser session only. Your profile is not stored in browser storage or a database.</p>}
          <p className="form-hint">Profile details stay in memory while this page is open and are cleared when you close or reload it.</p>
          <div className="modal-actions"><button className="primary-button" type="submit">Save profile</button></div>
        </form>
      </section>
    </div>
  );
}
