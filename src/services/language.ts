export type Language = "en" | "hi" | "kn";

export const SUPPORTED_LANGUAGES: { value: Language; label: string }[] = [
  { value: "en", label: "EN" },
  { value: "hi", label: "हिंदी" },
  { value: "kn", label: "ಕನ್ನಡ" },
];

export const LANGUAGE_STORAGE_KEY = "emergency-sos.language.v1";

const translations = {
  en: {
    workspace: "WORKSPACE",
    "nav.overview": "Overview",
    "nav.nearby": "Nearby services",
    "nav.contacts": "Trusted contacts",
    "nav.history": "Alert history",
    "nav.bystander": "Help someone",
    "nav.actions": "Emergency actions",
    "nav.profile": "Profile",
    "nav.settings": "Settings",
    "dashboard.subtitle": "Manage your safety plan and location when you request it.",
    "dashboard.hero_title": "Help is close at hand.",
    "dashboard.hero_subtitle": "Hold the SOS button for {seconds} seconds to create a local record. No emergency services are contacted.",
    "sos.hold": "HOLD {seconds} SEC",
    "sos.active": "ACTIVE",
    "sos.cooldown": "{seconds} SEC",
    "sos.holding": "KEEP HOLDING",
    "quick.title": "QUICK ACTIONS",
    "quick.subtitle": "Plan ahead, feel prepared.",
    "helpline.national": "112 · National Emergency",
    "helpline.women": "181 · Women Helpline",
    "helpline.child": "1098 · Childline",
    "quick.contacts": "Update your circle",
    "quick.nearby": "Nearby services",
    "quick.bystander": "Help someone",
    "language.label": "Language",
  },
  hi: {
    workspace: "कार्यस्थल",
    "nav.overview": "अवलोकन",
    "nav.nearby": "आस-पास की सेवाएँ",
    "nav.contacts": "विश्वसनीय संपर्क",
    "nav.history": "अलर्ट इतिहास",
    "nav.bystander": "किसी की मदद करें",
    "nav.actions": "आपातकालीन सेवाएँ",
    "nav.profile": "प्रोफ़ाइल",
    "nav.settings": "सेटिंग्स",
    "dashboard.subtitle": "अपनी सुरक्षा योजना और अनुरोध पर स्थान प्रबंधित करें।",
    "dashboard.hero_title": "मदद पास ही है।",
    "dashboard.hero_subtitle": "स्थानीय रिकॉर्ड बनाने के लिए SOS बटन {seconds} सेकंड तक दबाए रखें। किसी आपातकालीन सेवा से संपर्क नहीं होगा।",
    "sos.hold": "{seconds} सेकंड दबाए रखें",
    "sos.active": "सक्रिय",
    "sos.cooldown": "{seconds} सेकंड",
    "sos.holding": "दबाए रखें",
    "quick.title": "त्वरित कार्रवाइयाँ",
    "quick.subtitle": "पहले से तैयार रहें।",
    "helpline.national": "112 · राष्ट्रीय आपातकाल",
    "helpline.women": "181 · महिला हेल्पलाइन",
    "helpline.child": "1098 · चाइल्डलाइन",
    "quick.contacts": "अपने संपर्क अपडेट करें",
    "quick.nearby": "आस-पास की सेवाएँ",
    "quick.bystander": "किसी की मदद करें",
    "language.label": "भाषा",
  },
  kn: {
    workspace: "ಕಾರ್ಯಸ್ಥಳ",
    "nav.overview": "ಅವಲೋಕನ",
    "nav.nearby": "ಹತ್ತಿರದ ಸೇವೆಗಳು",
    "nav.contacts": "ನಂಬಿಕಸ್ಥ ಸಂಪರ್ಕಗಳು",
    "nav.history": "ಎಚ್ಚರಿಕೆ ಇತಿಹಾಸ",
    "nav.bystander": "ಯಾರಿಗಾದರೂ ಸಹಾಯ ಮಾಡಿ",
    "nav.actions": "ತುರ್ತು ಕ್ರಮಗಳು",
    "nav.profile": "ಪ್ರೊಫೈಲ್",
    "nav.settings": "ಸೆಟ್ಟಿಂಗ್‌ಗಳು",
    "dashboard.subtitle": "ನಿಮ್ಮ ಸುರಕ್ಷತಾ ಯೋಜನೆ ಮತ್ತು ನೀವು ಕೇಳಿದಾಗ ಸ್ಥಳವನ್ನು ನಿರ್ವಹಿಸಿ.",
    "dashboard.hero_title": "ಸಹಾಯ ಹತ್ತಿರದಲ್ಲಿದೆ.",
    "dashboard.hero_subtitle": "ಸ್ಥಳೀಯ ದಾಖಲೆಯನ್ನು ರಚಿಸಲು SOS ಬಟನ್ ಅನ್ನು {seconds} ಸೆಕೆಂಡುಗಳ ಕಾಲ ಒತ್ತಿಹಿಡಿಯಿರಿ. ತುರ್ತು ಸೇವೆಗಳಿಗೆ ಸಂಪರ್ಕಿಸುವುದಿಲ್ಲ.",
    "sos.hold": "{seconds} ಸೆಕೆಂಡು ಒತ್ತಿಹಿಡಿಯಿರಿ",
    "sos.active": "ಸಕ್ರಿಯ",
    "sos.cooldown": "{seconds} ಸೆಕೆಂಡು",
    "sos.holding": "ಒತ್ತಿಹಿಡಿಯಿರಿ",
    "quick.title": "ತ್ವರಿತ ಕ್ರಮಗಳು",
    "quick.subtitle": "ಮುಂಚಿತವಾಗಿ ಸಿದ್ಧರಾಗಿ.",
    "helpline.national": "112 · ರಾಷ್ಟ್ರೀಯ ತುರ್ತುಸೇವೆ",
    "helpline.women": "181 · ಮಹಿಳಾ ಸಹಾಯವಾಣಿ",
    "helpline.child": "1098 · ಮಕ್ಕಳ ಸಹಾಯವಾಣಿ",
    "quick.contacts": "ನಿಮ್ಮ ಸಂಪರ್ಕಗಳನ್ನು ನವೀಕರಿಸಿ",
    "quick.nearby": "ಹತ್ತಿರದ ಸೇವೆಗಳು",
    "quick.bystander": "ಯಾರಿಗಾದರೂ ಸಹಾಯ ಮಾಡಿ",
    "language.label": "ಭಾಷೆ",
  },
} as const;

export type TranslationKey = keyof typeof translations.en;

export function translate(language: Language, key: TranslationKey, values: Record<string, string | number> = {}): string {
  let value: string = translations[language][key];
  for (const [name, replacement] of Object.entries(values)) {
    value = value.replaceAll(`{${name}}`, String(replacement));
  }
  return value;
}

export function isLanguage(value: unknown): value is Language {
  return value === "en" || value === "hi" || value === "kn";
}

export function loadLanguage(storage?: Pick<Storage, "getItem">): Language {
  try {
    const stored = (storage ?? window.localStorage).getItem(LANGUAGE_STORAGE_KEY);
    return isLanguage(stored) ? stored : "en";
  } catch {
    return "en";
  }
}

export function saveLanguage(language: Language, storage?: Pick<Storage, "setItem">): string | null {
  try {
    (storage ?? window.localStorage).setItem(LANGUAGE_STORAGE_KEY, language);
    return null;
  } catch {
    return "Language preference could not be saved on this device.";
  }
}
