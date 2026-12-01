import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { existsSync, readFileSync } from "node:fs";
import NetworkApi from "../NetworkApi";
import PublicSensorApi from "../PublicSensorApi";
import cache from "../DataCache";
import parse from "../decoder/parser";
import decoder from "../decoder/decode";
import Store from "../Store";
import storage from "../utils/storage";
import { readSettings } from "../units/settings";
import { appPath, isDemoRoute, isPublicRoute, publicPathPrefix } from "../utils/env";
import { getSensorMainFields } from "../utils/sensorHelper";
import { nextHistoryPage } from "../utils/historyPagination";
import { historyStartTime } from "../utils/historyRange";
import { ORDERED_VISIBILITY_CODES, visibilityFromCloudToWeb } from "../utils/cloudTranslator";
import { DEMO_SENSORS } from "./DemoSensors";

const NOW = 1791115200;
const DAY = 86400;
const SENSOR = "D0:DE:00:00:00:01";
let originalStorage;

beforeEach(() => {
    window.history.replaceState(null, "", "/demo");
    localStorage.clear();
    sessionStorage.clear();
    localStorage.setItem("user", JSON.stringify({ email: "real@example.com", accessToken: "real-token" }));
    localStorage.setItem("staging_user", "real-staging-token");
    localStorage.setItem("settings", JSON.stringify({ UNIT_TEMPERATURE: "F" }));
    localStorage.setItem("sensors", "real-sensor-cache");
    localStorage.setItem("env", "staging");
    originalStorage = { ...localStorage };
    vi.spyOn(Date, "now").mockReturnValue(NOW * 1000);
    vi.stubGlobal("fetch", vi.fn(() => { throw new Error("Demo attempted network access"); }));
});

afterEach(() => {
    expect(fetch).not.toHaveBeenCalled();
    expect({ ...localStorage }).toEqual(originalStorage);
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
    localStorage.clear();
    sessionStorage.clear();
    window.history.replaceState(null, "", "/");
});

describe("demo API integration", () => {
    it("shows use-case-specific fields that exist in each decoded sensor packet", async () => {
        const sensors = (await new NetworkApi().getAllSensorsAsync()).data.sensors;
        expect(sensors).toHaveLength(22);
        expect(sensors.slice(-2).map(sensor => sensor.name)).toEqual(["RuuviTag", "Ruuvi Air"]);
        expect(sensors.map(sensor => sensor.name)).not.toContain("Sauna");
        expect(new Set(sensors.map(sensor => sensor.sensor)).size).toBe(sensors.length);
        for (const preset of DEMO_SENSORS) {
            const sensor = sensors.find(item => item.name === preset.name);
            for (const type of ["illuminance", "soundLevelInstant", "soundLevelAvg", "soundLevelPeak"]) {
                expect(sensor.measurements[0].parsed).not.toHaveProperty(type);
            }
            expect(sensor.settings.defaultDisplayOrder).toBe("false");
            expect(getSensorMainFields(sensor)).toEqual(preset.fields.map(visibilityFromCloudToWeb));
        }
        const firstField = name => getSensorMainFields(sensors.find(sensor => sensor.name === name))[0][0];
        expect(firstField("Freezer")).toBe("temperature");
        expect(firstField("Bathroom")).toBe("humidity");
        expect(firstField("Home office")).toBe("co2");
        expect(firstField("Kitchen")).toBe("pm25");
        expect(firstField("Warehouse storage")).toBe("temperature");
        expect(new Set(sensors.map(sensor => sensor.settings.displayOrder)).size).toBeGreaterThan(10);
    });

    it.each([
        ["RuuviTag", 5],
        ["Ruuvi Air", "e1"],
    ])("shows every selectable field decoded for %s", async (name, format) => {
        const sensors = (await new NetworkApi().getAllSensorsAsync()).data.sensors;
        const sensor = sensors.find(item => item.name === name);
        const reading = sensor.measurements[0].parsed;
        expect(reading.dataFormat).toBe(format);
        const available = ORDERED_VISIBILITY_CODES.map(visibilityFromCloudToWeb)
            .filter(([type]) => Number.isFinite(reading[type]));
        expect(getSensorMainFields(sensor)).toEqual(available);
    });

    it("loads decoded sample sensors without signing in or touching cloud caches", async () => {
        const lookup = vi.spyOn(cache, "getClosestSegment");
        const api = new NetworkApi();
        expect(api.getUser().email).toBe("demo@example.com");
        expect(api.isStaging()).toBe(false);
        expect(Store.getDashboardCardType()).toBe("image_graph_view");
        const [plan] = (await api.getSubscription()).data.subscriptions;
        expect(plan).toMatchObject({
            subscriptionName: "Business Starter",
            maxHistoryDays: 1096,
            maxResolutionMinutes: 1,
            maxClaims: 50,
            maxShares: 80,
            maxSharesPerSensor: 10,
            emailAlertAllowed: true,
            pushAlertAllowed: true,
            offlineAlertAllowed: true,
            delayedAlertAllowed: true,
            pdfExportAllowed: true,
        });
        const { data } = await api.getAllSensorsAsync();
        expect(data.sensors).toHaveLength(DEMO_SENSORS.length);
        expect(new Set(data.sensors.map(sensor => sensor.picture)).size).toBe(data.sensors.length);
        for (const sensor of data.sensors) {
            expect(sensor.picture).toMatch(/^\/demo\/backgrounds\/[\w-]+\.webp$/);
            expect(existsSync(`public${sensor.picture}`)).toBe(true);
            expect(sensor.measurements).toHaveLength(1);
            expect(sensor.measurements[0].parsed.temperature).toBeTypeOf("number");
            expect(sensor.measurements[0].parsed.mac).toBe(sensor.sensor);
            expect(sensor.measurements[0].parsed.humidity).toBeGreaterThan(0);
            expect(sensor.subscription).toEqual(plan);
        }
        const livingRoom = data.sensors.find(sensor => sensor.sensor === SENSOR);
        expect(livingRoom.measurements[0].parsed.co2).toBeGreaterThan(400);
        expect(livingRoom.measurements[0].parsed.aqi).toBeTypeOf("number");
        expect(await api.getBanners()).toEqual([]);
        expect((await api.getAsync(SENSOR, NOW - DAY, NOW)).data.subscription).toEqual(plan);
        expect(lookup).not.toHaveBeenCalled();
    });

    it("returns repeatable, varying history for custom ranges and paginates without duplicates", async () => {
        const api = new NetworkApi();
        const from = NOW - DAY * 7;
        const first = await api.getAsync(SENSOR, from, NOW, { limit: 1500 });
        const second = await api.getAsync(SENSOR, from, first.data.measurements.at(-1).timestamp, { limit: 1500 });
        const all = [...first.data.measurements, ...second.data.measurements];
        expect(first.data.measurements).toHaveLength(1500);
        expect(second.data.measurements.length).toBeLessThan(1500);
        expect(all).toHaveLength(24 * 60 + 6 * 24 * 4);
        expect(new Set(all.map(item => item.timestamp)).size).toBe(all.length);
        expect(all.every(item => item.timestamp >= from && item.timestamp < NOW)).toBe(true);
        expect(all.at(-1).timestamp).toBe(from);
        expect(first).toEqual(await api.getAsync(SENSOR, from, NOW, { limit: 1500 }));
        expect(new Set(all.map(item => decoder(item.data).temperature)).size).toBeGreaterThan(20);
        expect(parse(first.data).measurements.every(item => Number.isFinite(item.parsed.temperature))).toBe(true);
    });

    it("uses one-minute readings for the last day and 15-minute readings back to the start of the sample", async () => {
        const api = new NetworkApi();
        const sparse = await api.getAsync(SENSOR, NOW - DAY, NOW, { mode: "sparse" });
        expect(sparse.data.measurements).toHaveLength(96);
        const cutoff = NOW - DAY;
        const ascending = await api.getAsync(SENSOR, cutoff - 900, cutoff + 121, { sort: "asc" });
        expect(ascending.data.measurements.map(item => item.timestamp)).toEqual([cutoff - 900, cutoff, cutoff + 60, cutoff + 120]);
        const olderDense = await api.getAsync(SENSOR, cutoff - 900, cutoff, { mode: "dense" });
        expect(olderDense.data.measurements).toEqual([]);
        const oldest = await api.getAsync(SENSOR, 0, NOW, { sort: "asc", limit: 1 });
        const retentionStart = NOW - 1096 * DAY;
        expect(oldest.data.measurements[0].timestamp).toBe(retentionStart);
        const old = await api.getAsync(SENSOR, retentionStart - DAY, retentionStart);
        expect(old.data.measurements).toEqual([]);
        const future = await api.getAsync(SENSOR, NOW + DAY, NOW + DAY * 2);
        expect(future.data.measurements).toEqual([]);
    });

    it("pages through every reading in the three-year selector, including leap day", async () => {
        const api = new NetworkApi();
        const since = historyStartTime(3 * 365 * 24, NOW * 1000) / 1000;
        const leapDay = Date.UTC(2024, 1, 29, 12) / 1000;
        const pageSize = 1500;
        let until = NOW;
        let expected = NOW - 60;
        let leapReading;
        let total = 0;
        do {
            const { data } = await api.getAsync(SENSOR, since, until, { limit: pageSize });
            expect(data.measurements.every(item => {
                if (item.timestamp !== expected) return false;
                expected -= item.timestamp > NOW - DAY ? 60 : 900;
                return true;
            })).toBe(true);
            leapReading ??= data.measurements.find(item => item.timestamp === leapDay);
            total += data.measurements.length;
            until = nextHistoryPage(data, since, until, pageSize);
        } while (until !== null);
        expect(total).toBe(1440 + 1095 * 96);
        expect(expected).toBe(since - 900);
        const overlap = await api.getAsync(SENSOR, leapDay, leapDay + 900, { mode: "sparse", sort: "asc" });
        expect(overlap.data.measurements).toEqual([leapReading]);

        for (const sensor of (await api.getAllSensorsAsync()).data.sensors) {
            const oldest = await api.getAsync(sensor.sensor, since, since + 900);
            expect(oldest.data.measurements[0].timestamp).toBe(since);
            expect(decoder(oldest.data.measurements[0].data).temperature).toBeTypeOf("number");
        }
    });

    it("uses identical packets for live readings and overlapping history at different resolutions", async () => {
        const api = new NetworkApi();
        const live = await api.request("/sensors-dense");
        for (const sensor of live.data.sensors) {
            const dense = await api.getAsync(sensor.sensor, NOW - DAY, NOW + 1);
            const sparse = await api.getAsync(sensor.sensor, NOW - DAY, NOW + 1, { mode: "sparse", sort: "asc" });
            const byTime = new Map(dense.data.measurements.map(item => [item.timestamp, item]));
            expect(byTime.get(NOW)).toEqual(sensor.measurements[0]);
            for (const item of sparse.data.measurements) expect(item).toEqual(byTime.get(item.timestamp));
        }
    });

    it("adds warehouse storage to existing sessions without losing claims or restoring it after removal", async () => {
        const api = new NetworkApi();
        await api.updateSensorSetting(SENSOR, "description", "Keep my notes");
        const legacy = JSON.parse(storage.getItem("api-state-v1"));
        delete legacy.version;
        legacy.sensors = legacy.sensors.filter(sensor => sensor.profile < 4);
        // A previously claimed sensor may already use the new sample's address.
        const claimedId = "D0:DE:00:00:00:17";
        legacy.sensors.push({ ...legacy.sensors[1], profile: 0, sensor: claimedId, name: "My sensor" });
        storage.setItem("api-state-v1", JSON.stringify(legacy));
        const sensors = (await api.getAllSensorsAsync()).data.sensors;
        const warehouse = sensors.find(sensor => sensor.name === "Warehouse storage");
        expect(warehouse.picture).toBe("/demo/backgrounds/warehouse-storage.webp");
        expect(new Set(sensors.map(sensor => sensor.sensor)).size).toBe(sensors.length);
        expect(sensors.find(sensor => sensor.sensor === SENSOR).settings.description).toBe("Keep my notes");
        expect(sensors.find(sensor => sensor.sensor === claimedId).name).toBe("My sensor");
        await new Promise(resolve => api.unclaim(warehouse.sensor, true, resolve));
        expect((await api.getAllSensorsAsync()).data.sensors.some(sensor => sensor.name === "Warehouse storage")).toBe(false);
    });

    it("upgrades a five-sensor session once while preserving custom visibility and removed sensors", async () => {
        const api = new NetworkApi();
        await api.updateSensorSetting(SENSOR, ["defaultDisplayOrder", "displayOrder"], ["false", '["TEMPERATURE_F"]']);
        const legacy = JSON.parse(storage.getItem("api-state-v1"));
        legacy.version = 2;
        legacy.sensors = legacy.sensors.filter(sensor => sensor.profile < 3); // Refrigerator and Sauna were removed.
        delete legacy.sensors[1].settings.defaultDisplayOrder;
        delete legacy.sensors[1].settings.displayOrder;
        legacy.sensors[2].settings.defaultDisplayOrder = "true";
        storage.setItem("api-state-v1", JSON.stringify(legacy));
        const sensors = (await api.getAllSensorsAsync()).data.sensors;
        expect(sensors).toHaveLength(DEMO_SENSORS.length - 1);
        expect(sensors.some(sensor => sensor.name === "Sauna")).toBe(false);
        expect(sensors.some(sensor => sensor.name === "Refrigerator")).toBe(false);
        expect(sensors.find(sensor => sensor.sensor === SENSOR).settings.displayOrder).toBe('["TEMPERATURE_F"]');
        expect(sensors.find(sensor => sensor.name === "Bedroom").settings.displayOrder).toBe('["TEMPERATURE_C","HUMIDITY_0"]');
        expect(sensors.find(sensor => sensor.name === "Garden").settings.defaultDisplayOrder).toBe("true");
        const freezer = sensors.find(sensor => sensor.name === "Freezer");
        await new Promise(resolve => api.unclaim(freezer.sensor, true, resolve));
        expect((await api.getAllSensorsAsync()).data.sensors).toHaveLength(DEMO_SENSORS.length - 2);
        expect((await api.getAllSensorsAsync()).data.sensors.some(sensor => sensor.name === "Freezer")).toBe(false);
    });

    it("adds the two full-field samples and warehouse to a version 3 session", async () => {
        const api = new NetworkApi();
        await api.updateSensorSetting(SENSOR, "description", "Keep my notes");
        const legacy = JSON.parse(storage.getItem("api-state-v1"));
        legacy.version = 3;
        legacy.sensors = legacy.sensors.filter(sensor => sensor.profile < 19); // Meeting room was removed.
        storage.setItem("api-state-v1", JSON.stringify(legacy));
        const sensors = (await api.getAllSensorsAsync()).data.sensors;
        expect(sensors.map(sensor => sensor.name).sort()).toEqual([
            ...legacy.sensors.map(sensor => sensor.name), "RuuviTag", "Ruuvi Air", "Warehouse storage",
        ].sort());
        expect(sensors.find(sensor => sensor.sensor === SENSOR).settings.description).toBe("Keep my notes");
        expect((await api.getAllSensorsAsync()).data.sensors).toEqual(sensors);
    });

    it.each([
        ["RuuviTag (all fields)", "RuuviTag"],
        ["Porch", "Porch"],
    ])("migrates version 4 demo names when the tag is named %s", async (oldName, expectedName) => {
        const api = new NetworkApi();
        await api.updateSensorSetting(SENSOR, "description", "Keep my notes");
        const legacy = JSON.parse(storage.getItem("api-state-v1"));
        legacy.version = 4;
        legacy.sensors = legacy.sensors.filter(sensor => sensor.profile < 22);
        const tag = legacy.sensors.find(sensor => sensor.profile === 20);
        const air = legacy.sensors.find(sensor => sensor.profile === 21);
        tag.name = oldName;
        air.name = "Ruuvi Air (all fields)";
        storage.setItem("api-state-v1", JSON.stringify(legacy));

        const sensors = (await api.getAllSensorsAsync()).data.sensors;
        expect(sensors).toHaveLength(legacy.sensors.length + 1);
        expect(sensors.find(sensor => sensor.sensor === tag.sensor).name).toBe(expectedName);
        expect(sensors.find(sensor => sensor.sensor === air.sensor).name).toBe("Ruuvi Air");
    });

    it("adds photos to samples in an existing session while preserving uploads, renames and claims", async () => {
        const api = new NetworkApi();
        const claimedId = "D0:DE:00:00:00:AA";
        await api.claim(claimedId, "My tag");
        const legacy = JSON.parse(storage.getItem("api-state-v1"));
        legacy.version = 5;
        legacy.sensors = legacy.sensors.filter(sensor => sensor.profile < 22 && sensor.name !== "Garden");
        for (const sensor of legacy.sensors) delete sensor.picture;
        const livingRoom = legacy.sensors.find(sensor => sensor.sensor === SENSOR);
        livingRoom.name = "Lounge";
        const bedroom = legacy.sensors.find(sensor => sensor.name === "Bedroom");
        bedroom.picture = "data:image/jpeg;base64,ZGVtbw==";
        storage.setItem("api-state-v1", JSON.stringify(legacy));

        const { data } = await api.getAllSensorsAsync();
        expect(data.sensors.map(sensor => sensor.name)).not.toContain("Garden");
        expect(data.sensors.find(sensor => sensor.name === "Lounge").picture).toBe("/demo/backgrounds/living-room.webp");
        expect(data.sensors.find(sensor => sensor.sensor === bedroom.sensor).picture).toBe(bedroom.picture);
        expect(data.sensors.find(sensor => sensor.sensor === claimedId).picture).toBeUndefined();
        expect((await api.getAllSensorsAsync()).data.sensors).toEqual(data.sensors);
    });

    it("retires Sauna and unsupported channels while preserving edits and relative dashboard order", async () => {
        const api = new NetworkApi();
        await api.updateSensorSetting(SENSOR, "description", "Keep my notes");
        const saved = JSON.parse(storage.getItem("api-state-v1"));
        saved.version = 6;
        saved.sensors = saved.sensors.filter(sensor => sensor.profile !== 22);
        const saunaId = "D0:DE:00:00:00:05";
        saved.sensors.push({ ...saved.sensors[0], profile: 4, name: "Renamed sauna", sensor: saunaId });
        const tag = saved.sensors.find(sensor => sensor.profile === 20);
        const air = saved.sensors.find(sensor => sensor.profile === 21);
        const office = saved.sensors.find(sensor => sensor.profile === 10);
        air.name = "Air monitor";
        air.settings.displayOrder = '["SOUNDPEAK_DBA","TEMPERATURE_F","LUMINOSITY_LX","CO2_PPM"]';
        air.alerts.push({ type: "sound", enabled: true }, { type: "luminosity", enabled: true });
        office.settings.displayOrder = '["LUMINOSITY_LX"]';
        saved.settings.SENSOR_ORDER = JSON.stringify([air.sensor, office.sensor, tag.sensor, saunaId, SENSOR]);
        storage.setItem("api-state-v1", JSON.stringify(saved));
        storage.setItem("settings", JSON.stringify(saved.settings));
        storage.setItem("sensors", JSON.stringify(saved.sensors));

        const sensors = (await api.getAllSensorsAsync()).data.sensors;
        const byId = new Map(sensors.map(sensor => [sensor.sensor, sensor]));
        expect(byId.has(saunaId)).toBe(false);
        expect(sensors.filter(sensor => sensor.name === "Warehouse storage")).toHaveLength(1);
        const settings = (await api.request("/settings")).data.settings;
        const order = JSON.parse(settings.SENSOR_ORDER);
        expect(order).toHaveLength(sensors.length);
        expect(order.slice(0, 2)).toEqual([office.sensor, SENSOR]);
        expect(order.slice(-2)).toEqual([tag.sensor, air.sensor]);
        expect(storage.getItem("settings")).toBeNull();
        expect(storage.getItem("sensors")).toBeNull();
        expect(byId.get(air.sensor).name).toBe("Air monitor");
        expect(byId.get(air.sensor).settings.displayOrder).toBe('["TEMPERATURE_F","CO2_PPM"]');
        expect(byId.get(air.sensor).alerts.map(alert => alert.type)).toEqual(["temperature"]);
        expect(byId.get(office.sensor).settings.displayOrder).toBe('["CO2_PPM","TEMPERATURE_C","HUMIDITY_0"]');
        expect(byId.get(SENSOR).settings.description).toBe("Keep my notes");
        expect((await api.getAllSensorsAsync()).data.sensors).toEqual(sensors);

        const claimedId = "A0:00:00:00:00:01";
        await api.claim(claimedId, "New tag");
        const updatedOrder = JSON.parse((await api.request("/settings")).data.settings.SENSOR_ORDER);
        expect(updatedOrder).toEqual([...order.slice(0, -2), claimedId, tag.sensor, air.sensor]);
    });

    it("persists sensor edits, alerts, notes, uploads, and simulated shares across API instances", async () => {
        const api = new NetworkApi();
        await new Promise(resolve => api.updateSensorData(SENSOR, { name: "My demo room", offsetTemperature: 2 }, resolve));
        await api.updateSensorSetting(SENSOR, ["description", "defaultDisplayOrder", "displayOrder"], ["Demo notes", "false", '["temperature"]']);
        await new Promise(resolve => api.setAlert({ sensor: SENSOR, type: "temperature", enabled: true, min: 18, max: 25 }, resolve));
        await api.shareAsync(SENSOR, "friend@example.com");
        const upload = await new Promise(resolve => api.prepareUpload(SENSOR, "image/jpeg", resolve));
        await new Promise((resolve, reject) => api.uploadImage(upload.data.uploadURL, "image/jpeg", "data:image/jpeg;base64,ZGVtbw==", resolve, reject));
        // Earlier sessions saved the old plan with the edited sensor.
        const saved = JSON.parse(storage.getItem("api-state-v1"));
        saved.sensors.find(item => item.sensor === SENSOR).subscription = { subscriptionName: "Demo", maxHistoryDays: 90 };
        storage.setItem("api-state-v1", JSON.stringify(saved));
        const sensors = (await new NetworkApi().getAllSensorsAsync()).data.sensors;
        const sensor = sensors.find(item => item.sensor === SENSOR);
        expect(sensor.subscription).toEqual((await api.getSubscription()).data.subscriptions[0]);
        expect(sensor.name).toBe("My demo room");
        expect(sensor.settings.description).toBe("Demo notes");
        expect(sensor.settings.defaultDisplayOrder).toBe("false");
        expect(sensor.settings.displayOrder).toBe('["temperature"]');
        expect(sensor.alerts[0].max).toBe(25);
        expect(sensor.sharedTo).toContain("friend@example.com");
        expect(sensor.picture).toBe("data:image/jpeg;base64,ZGVtbw==");
        const rawTemperature = decoder(sensor.measurements[0].data).temperature;
        expect(sensor.measurements[0].parsed.temperature).toBeCloseTo(rawTemperature + 2, 1);
        // Reading/decoding a response must not mutate the next API result.
        expect((await api.getAllSensorsAsync()).data.sensors).toEqual(sensors);
    });

    it("isolates unit preferences and resets only demo data", async () => {
        const api = new NetworkApi();
        expect(readSettings()).toEqual({});
        await new Promise(resolve => api.setSetting("UNIT_TEMPERATURE", "K", resolve));
        const result = await new Promise(resolve => api.getSettings(resolve));
        storage.setItem("settings", JSON.stringify(result.data.settings));
        Store.setDashboardCardType("graph_view");
        expect(readSettings().UNIT_TEMPERATURE).toBe("K");
        expect(Store.getDashboardCardType()).toBe("graph_view");
        sessionStorage.setItem("unrelated", "keep");
        storage.clear();
        expect(sessionStorage.getItem("unrelated")).toBe("keep");
        expect(Store.getDashboardCardType()).toBe("image_graph_view");
        expect(readSettings()).toEqual({});
    });

    it("adds and removes local sensors, leaving indexed data alone", async () => {
        const remove = vi.spyOn(cache, "removeData");
        const api = new NetworkApi();
        const id = "D0:DE:00:00:00:AA";
        expect((await api.claim(id, "New demo sensor")).result).toBe("success");
        expect((await api.getAllSensorsAsync()).data.sensors).toHaveLength(DEMO_SENSORS.length + 1);
        expect((await api.getAsync(id, NOW - DAY, NOW)).data.measurements.length).toBeGreaterThan(1);
        await new Promise(resolve => api.unclaim(id, true, resolve));
        expect((await api.getAllSensorsAsync()).data.sensors).toHaveLength(DEMO_SENSORS.length);
        expect((await api.getAsync(id, NOW - DAY, NOW)).code).toBe("ER_SENSOR_NOT_FOUND");
        expect(remove).not.toHaveBeenCalled();
    });

    it("allows 50 owned sensors in addition to sensors shared with the demo account", async () => {
        const api = new NetworkApi();
        const sensors = (await api.getAllSensorsAsync()).data.sensors;
        const owned = sensors.filter(sensor => sensor.owner === api.getUser().email);
        for (let i = owned.length; i < 50; i++) {
            const id = `A0:00:00:00:00:${i.toString(16).padStart(2, "0").toUpperCase()}`;
            expect((await api.claim(id, "Extra sensor")).result).toBe("success");
        }
        const nextId = "A0:00:00:00:01:00";
        expect((await api.claim(nextId, "Next sensor")).code).toBe("ER_CLAIM_COUNT_REACHED");
        await new Promise(resolve => api.unclaim(SENSOR, true, resolve));
        expect((await api.claim(nextId, "Next sensor")).result).toBe("success");
        expect((await api.getAsync(nextId, NOW - DAY, NOW, { limit: 1 })).data.subscription.subscriptionName).toBe("Business Starter");
    });

    it("enforces both sharing limits and releases capacity when a share is removed", async () => {
        const api = new NetworkApi();
        await new Promise(resolve => api.unshare(SENSOR, "household@example.com", resolve));
        const sensors = (await api.getAllSensorsAsync()).data.sensors;
        const owned = sensors.filter(sensor => sensor.owner === api.getUser().email);
        for (const { sensor } of owned.slice(0, 8)) {
            for (let i = 0; i < 10; i++) {
                expect((await api.shareAsync(sensor, `user${i}@example.com`)).result).toBe("success");
            }
        }
        expect((await api.shareAsync(owned[0].sensor, "user0@example.com")).result).toBe("success");
        expect((await api.shareAsync(owned[0].sensor, "extra@example.com")).code).toBe("ER_SENSOR_SHARE_COUNT_REACHED");
        expect((await api.shareAsync(owned[8].sensor, "extra@example.com")).code).toBe("ER_SHARE_COUNT_REACHED");
        await new Promise(resolve => api.unshare(owned[0].sensor, "user0@example.com", resolve));
        expect((await api.shareAsync(owned[8].sensor, "extra@example.com")).result).toBe("success");
    });

    it("rejects cancellation and unsupported account actions without falling through to fetch", async () => {
        const api = new NetworkApi();
        const controller = new AbortController();
        controller.abort();
        await expect(api.getAsync(SENSOR, NOW - DAY, NOW, {}, controller.signal)).rejects.toMatchObject({ name: "AbortError" });
        await expect(api.request("/user", { signal: controller.signal })).rejects.toMatchObject({ name: "AbortError" });
        expect((await api.requestDelete("real@example.com")).result).toBe("error");
        expect((await api.claimSubscription("REAL-CODE")).result).toBe("error");
        expect((await api.request("/future-endpoint")).result).toBe("error");
        api.setUser({ email: "replacement@example.com" });
        api.removeToken();
        api.setEnv("production");
        expect(api.getUser().email).toBe("demo@example.com");
    });

    it("keeps deep links and public sensor URLs in the demo", async () => {
        expect(isDemoRoute("/demo")).toBe(true);
        expect(isDemoRoute("/demo/compare")).toBe(true);
        expect(isDemoRoute("/demonstration")).toBe(false);
        expect(isDemoRoute("/public/demo")).toBe(false);
        expect(appPath("/compare")).toBe("/demo/compare");
        expect(publicPathPrefix(false)).toBe("/demo/public");
        window.history.replaceState(null, "", `/demo/public/${SENSOR}`);
        expect(isPublicRoute()).toBe(true);
        const publicApi = new PublicSensorApi();
        const result = await publicApi.getLatest(SENSOR);
        expect(result.data.measurements).toHaveLength(1);
        expect(result.data.picture).toBe("/demo/backgrounds/living-room.webp");
        const history = await publicApi.getHistory(SENSOR, NOW - DAY, NOW);
        expect(history.data.measurements).toHaveLength(24 * 60);
        window.history.replaceState(null, "", "/");
        expect(appPath("/compare")).toBe("/compare");
        expect(new NetworkApi().getUserKey()).toBe("staging_user");
    });

    it("bypasses the HTML sign-in redirect and cookie import on demo deep links", () => {
        window.history.replaceState(null, "", "/demo/compare");
        document.head.innerHTML = '<meta name="theme-color" content="#000000">';
        document.cookie = 'station_user={"email":"cookie@example.com","accessToken":"cookie-token"}';
        const beforeCookie = document.cookie;
        const html = readFileSync("index.html", "utf8");
        const inlineScript = html.match(/<script>([\s\S]*?)<\/script>/)[1];
        new Function(inlineScript)();
        expect(document.cookie).toBe(beforeCookie);
        expect(window.location.pathname).toBe("/demo/compare");
        document.cookie = "station_user=; Max-Age=0";
    });
});
