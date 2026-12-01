import { demoContacts } from "../data/demoData";
import type { Contact } from "../types";

export const CONTACT_STORAGE_KEY = "emergency-sos.contacts.v1";

type StorageLike = Pick<Storage, "getItem" | "setItem">;

export type ContactLoadResult = {
  contacts: Contact[];
  warning: string | null;
};

export function validateContactName(name: string): string | null {
  const trimmed = name.trim();
  if (!trimmed) return "Enter a contact name.";
  if (trimmed.length > 80) return "Names must be 80 characters or fewer.";
  if (!/^[\p{L}][\p{L}\p{M} .'-]*$/u.test(trimmed)) {
    return "Use letters, spaces, apostrophes, hyphens, or periods only.";
  }
  return null;
}

export function normalizeIndianPhone(phone: string): string | null {
  const trimmed = phone.trim();
  if (!trimmed || !/^\+?[\d\s().-]+$/.test(trimmed)) return null;

  const digits = trimmed.replace(/\D/g, "");
  const nationalNumber = digits.startsWith("0091") && digits.length === 14
    ? digits.slice(4)
    : digits.startsWith("91") && digits.length === 12
      ? digits.slice(2)
      : digits.length === 10
        ? digits
        : "";

  if (!/^[6-9]\d{9}$/.test(nationalNumber)) return null;
  return `+91 ${nationalNumber.slice(0, 5)} ${nationalNumber.slice(5)}`;
}

export function loadContacts(storage?: StorageLike): ContactLoadResult {
  try {
    const target = storage ?? window.localStorage;
    const raw = target.getItem(CONTACT_STORAGE_KEY);
    if (raw === null) return { contacts: demoContacts.map((contact) => ({ ...contact })), warning: null };

    const parsed: unknown = JSON.parse(raw);
    if (!isObject(parsed) || parsed.version !== 1 || !Array.isArray(parsed.contacts)) {
      return invalidContacts();
    }

    const contacts = parsed.contacts.map(parseContact);
    if (contacts.some((contact) => contact === null)) return invalidContacts();

    const validContacts = contacts.filter((contact): contact is Contact => contact !== null);
    const ids = validContacts.map((contact) => contact.id);
    if (new Set(ids).size !== ids.length) return invalidContacts();
    const normalizedPhones = validContacts.map((contact) => normalizeIndianPhone(contact.phone));
    if (new Set(normalizedPhones).size !== normalizedPhones.length) return invalidContacts();

    return { contacts: validContacts, warning: null };
  } catch {
    return { contacts: demoContacts.map((contact) => ({ ...contact })), warning: "Saved contacts could not be read. Starter samples are shown instead." };
  }
}

export function saveContacts(contacts: Contact[], storage?: StorageLike): string | null {
  const parsedContacts = contacts.map(parseContact);
  if (parsedContacts.some((contact) => contact === null)) {
    return "Contact changes were not saved because some contact data is invalid.";
  }
  const validContacts = parsedContacts.filter((contact): contact is Contact => contact !== null);
  const ids = validContacts.map((contact) => contact.id);
  if (new Set(ids).size !== ids.length) {
    return "Contact changes were not saved because contact identifiers must be unique.";
  }
  const normalizedPhones = validContacts.map((contact) => normalizeIndianPhone(contact.phone));
  if (new Set(normalizedPhones).size !== normalizedPhones.length) {
    return "Contact changes were not saved because phone numbers must be unique.";
  }

  try {
    const target = storage ?? window.localStorage;
    target.setItem(CONTACT_STORAGE_KEY, JSON.stringify({ version: 1, contacts }));
    return null;
  } catch {
    return "Contacts could not be saved on this device.";
  }
}

function invalidContacts(): ContactLoadResult {
  return {
    contacts: demoContacts.map((contact) => ({ ...contact })),
    warning: "Saved contacts were invalid and have been ignored. Starter samples are shown instead.",
  };
}

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function parseContact(value: unknown): Contact | null {
  if (
    !isObject(value) ||
    typeof value.id !== "string" ||
    !value.id ||
    typeof value.name !== "string" ||
    validateContactName(value.name) !== null ||
    typeof value.relationship !== "string" ||
    value.relationship.length > 60 ||
    typeof value.phone !== "string" ||
    normalizeIndianPhone(value.phone) !== value.phone ||
    typeof value.isEmergencyContact !== "boolean" ||
    typeof value.selectedForAlerts !== "boolean" ||
    typeof value.isSample !== "boolean"
  ) {
    return null;
  }

  return {
    id: value.id,
    name: value.name,
    relationship: value.relationship,
    phone: value.phone,
    isEmergencyContact: value.isEmergencyContact,
    selectedForAlerts: value.selectedForAlerts,
    isSample: value.isSample,
  };
}
