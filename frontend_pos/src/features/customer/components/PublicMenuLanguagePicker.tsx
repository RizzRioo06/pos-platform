import { useState } from "react";
import { isPublicMenuLanguage, type PublicMenuLanguage } from "../publicMenu";

const STORAGE_KEY = "pos-platform.public-menu-language";

export function usePublicMenuLanguage() {
  const [language, setLanguage] = useState<PublicMenuLanguage>(() => {
    try {
      const stored = window.localStorage.getItem(STORAGE_KEY);
      return isPublicMenuLanguage(stored) ? stored : "en";
    } catch {
      return "en";
    }
  });

  const changeLanguage = (value: PublicMenuLanguage) => {
    setLanguage(value);
    try {
      window.localStorage.setItem(STORAGE_KEY, value);
    } catch {
      // Visitors can still switch the language on the current page.
    }
  };

  return { language, changeLanguage };
}

export function PublicMenuLanguagePicker({
  language,
  onChange,
}: {
  language: PublicMenuLanguage;
  onChange: (value: PublicMenuLanguage) => void;
}) {
  return (
    <label className="home-menu-language">
      Menu language
      <select
        value={language}
        onChange={({ target }) => {
          if (isPublicMenuLanguage(target.value)) onChange(target.value);
        }}
      >
        <option value="en" lang="en">
          English
        </option>
        <option value="my" lang="my">
          မြန်မာ
        </option>
        <option value="th" lang="th">
          ไทย
        </option>
      </select>
    </label>
  );
}
