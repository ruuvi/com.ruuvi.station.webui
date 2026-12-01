import { afterEach, expect, it } from "vitest";
import Store from "../Store";
import { clampHistoryRange, historyStartTime } from "./historyRange";

afterEach(() => localStorage.clear());

it("includes intervening leap days in annual demo presets and clamps February 29 to February 28", () => {
    const path = window.location.pathname;
    window.history.replaceState(null, "", "/demo");
    try {
        const threeYears = 3 * 365 * 24;
        const december = Date.UTC(2026, 11, 1, 10, 15);
        expect(historyStartTime(threeYears, december)).toBe(Date.UTC(2023, 11, 1, 10, 15));
        expect(historyStartTime(threeYears, Date.UTC(2027, 5, 1))).toBe(Date.UTC(2024, 5, 1));
        expect(historyStartTime(365 * 24, Date.UTC(2024, 1, 29))).toBe(Date.UTC(2023, 1, 28));
        expect(historyStartTime(24, december)).toBe(december - 86400000);
    } finally {
        window.history.replaceState(null, "", path);
    }
});

it.each([[28, 30], [84, 90], [168, 180], [336, 365], [672, 730], [1008, 1095]])(
    "restores the %i-day legacy preset as %i days before enforcing the owner's limit",
    (previousDays, days) => {
        localStorage.setItem("graph_from", String(previousDays * 24));
        expect(Store.getGraphFrom()).toBe(days * 24);
        expect(clampHistoryRange(previousDays * 24, 1096 * 24)).toBe(days * 24);
        if (days > 90) expect(clampHistoryRange(Store.getGraphFrom(), 90 * 24)).toBe(90 * 24);
    }
);
