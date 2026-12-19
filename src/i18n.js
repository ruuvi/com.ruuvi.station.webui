import { createElement, useMemo, useSyncExternalStore } from "react";
import i18n from "i18next";
import storage from "./utils/storage";
import resources from "./localization_i18n.json";

i18n.init({
    resources,
    lng: storage.getItem("selected_language") || "en",
    fallbackLng: "en",
    interpolation: { escapeValue: false },
});

function subscribe(onChange) {
    i18n.on("languageChanged", onChange);
    return () => i18n.off("languageChanged", onChange);
}

const getLanguage = () => i18n.language;

// Translations are bundled in a single namespace. Keep t stable between
// language changes so a render doesn't invalidate memoized graph options.
export function useTranslation() {
    const language = useSyncExternalStore(subscribe, getLanguage);
    const t = useMemo(() => i18n.getFixedT(language, "translation"), [language]);
    return { t, i18n };
}

export function withTranslation(Component) {
    return function Translated(props) {
        const { t, i18n } = useTranslation();
        return createElement(Component, { ...props, t, i18n });
    };
}

export default i18n;
