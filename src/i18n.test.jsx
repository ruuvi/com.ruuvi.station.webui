import { act } from "react";
import { createRoot } from "react-dom/client";
import { expect, it, vi } from "vitest";
import i18n, { useTranslation, withTranslation } from "./i18n";

it("updates both hooks and wrapped components on language changes and keeps t stable between changes", async () => {
    vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
    const container = document.createElement("div");
    const root = createRoot(container);
    const originalLanguage = i18n.language;
    let translate;
    function Label() {
        const { t } = useTranslation();
        translate = t;
        return <span>{t("login")}</span>;
    }
    const Wrapped = withTranslation(({ t, i18n, prefix }) => (
        <div>{prefix}{i18n.language} {t("login")} <Label /></div>
    ));

    try {
        await i18n.changeLanguage("en");
        act(() => root.render(<Wrapped prefix="-" />));
        const english = translate;
        expect(container.textContent).toBe(`-en ${i18n.t("login")} ${i18n.t("login")}`);
        act(() => root.render(<Wrapped prefix="+" />));
        expect(translate).toBe(english);

        await act(async () => { await i18n.changeLanguage("fi"); });
        expect(translate).not.toBe(english);
        expect(container.textContent).toBe(`+fi ${i18n.t("login")} ${i18n.t("login")}`);
        expect(english("login")).toBe(i18n.t("login", { lng: "en" }));
    } finally {
        act(() => root.unmount());
        await i18n.changeLanguage(originalLanguage);
        vi.unstubAllGlobals();
    }
});
