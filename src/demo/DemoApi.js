import storage from "../utils/storage";
import { demoReadings, demoTagStatus } from "./DemoReadings";
import { DEMO_SENSORS, demoDisplaySettings, demoProfiles } from "./DemoSensors";

export const DEMO_USER = { email: "demo@example.com", accessToken: "local-demo" };
const DAY = 86400;
const HEX_BYTES = Array.from({ length: 256 }, (_, value) => value.toString(16).padStart(2, "0").toUpperCase());
const BUSINESS_STARTER = {
    subscriptionName: "Business Starter",
    maxClaims: 50,
    maxShares: 80,
    maxSharesPerSensor: 10,
    maxHistoryDays: 1096,
    maxResolutionMinutes: 1,
    emailAlertAllowed: true,
    pushAlertAllowed: true,
    offlineAlertAllowed: true,
    delayedAlertAllowed: true,
    pdfExportAllowed: true,
    isActive: true,
    endTime: 0,
};
const STATE_KEY = "api-state-v1";
const STATE_VERSION = 7;
const success = (data = {}) => ({ result: "success", data });
const failure = (code = "ER_FORBIDDEN") => ({ result: "error", code });

function makeSensor(sensor, name, profile, air = false) {
    const preset = demoProfiles.get(profile);
    return {
        sensor, name, profile, air,
        owner: DEMO_USER.email,
        canShare: true,
        sharedTo: [],
        public: false,
        offsetTemperature: 0,
        offsetHumidity: 0,
        offsetPressure: 0,
        settings: { description: preset.description, ...demoDisplaySettings(preset) },
        alerts: [{ sensor, type: "temperature", enabled: true, min: preset.range[0], max: preset.range[1], description: "Temperature range", delay: 0 }],
    };
}

function dashboardOrder(sensor) {
    return demoProfiles.get(sensor.profile).dashboardOrder ?? 0;
}

function savedList(value) {
    try {
        const list = JSON.parse(value || "[]");
        return Array.isArray(list) ? list : [];
    } catch {
        return [];
    }
}

function addClaimToDashboardOrder(state, id) {
    const savedOrder = savedList(state.settings.SENSOR_ORDER);
    if (!savedOrder.length) return;
    const ranks = new Map(state.sensors.map(sensor => [sensor.sensor, dashboardOrder(sensor)]));
    const order = savedOrder.filter(sensor => ranks.has(sensor));
    // Keep a trailing RuuviTag or Ruuvi Air card in place, including in a custom layout.
    let insertAt = order.length;
    while (insertAt > 0 && ranks.get(order[insertAt - 1]) > 0) insertAt--;
    order.splice(insertAt, 0, id);
    state.settings.SENSOR_ORDER = JSON.stringify(order);
    storage.setItem("settings", JSON.stringify(state.settings));
}

function migrateDemoFieldsAndOrder(state) {
    const removedFields = new Set(["LUMINOSITY_LX", "SOUNDINSTANT_DBA", "SOUNDAVG_DBA", "SOUNDPEAK_DBA"]);
    const oldDescriptions = {
        10: "Workday CO2 buildup, window ventilation and desk lighting.",
        18: "Dust, VOC and noise bursts during projects, followed by air clearing.",
        21: "Indoor air quality, climate, light and sound throughout the day.",
    };
    for (const sensor of state.sensors) {
        const fields = savedList(sensor.settings.displayOrder);
        const kept = fields.filter(field => !removedFields.has(field));
        const preset = demoProfiles.get(sensor.profile);
        if (kept.length !== fields.length) {
            sensor.settings.displayOrder = JSON.stringify(kept.length ? kept : preset.fields);
        }
        if (sensor.settings.description && sensor.settings.description === oldDescriptions[sensor.profile]) {
            sensor.settings.description = preset.description;
        }
        sensor.alerts = sensor.alerts.filter(alert => alert.type !== "luminosity" && alert.type !== "sound");
    }

    const savedOrder = savedList(state.settings.SENSOR_ORDER);
    if (savedOrder.length) {
        const positions = new Map(savedOrder.map((id, index) => [id, index]));
        const ordered = [...state.sensors].sort((a, b) => dashboardOrder(a) - dashboardOrder(b)
            || (positions.get(a.sensor) ?? savedOrder.length) - (positions.get(b.sensor) ?? savedOrder.length));
        state.settings.SENSOR_ORDER = JSON.stringify(ordered.map(sensor => sensor.sensor));
    }
}

function readState() {
    const saved = storage.getItem(STATE_KEY);
    if (saved) {
        const state = JSON.parse(saved);
        const version = state.version || 1;
        if (version < STATE_VERSION) {
            // Profile 4 was the retired Sauna sample. Locally claimed sensors use profile 0.
            if (version < 7) state.sensors = state.sensors.filter(sensor => sensor.profile !== 4);
            const firstNewProfile = { 1: 4, 2: 5, 3: 20, 4: 22, 5: 22, 6: 22 }[version];
            for (const { profile } of DEMO_SENSORS.filter(preset => preset.profile >= firstNewProfile)) {
                let suffix = profile + 1;
                while (state.sensors.some(sensor => sensor.sensor === sampleId(suffix))) suffix++;
                state.sensors.push(makeSample(profile, sampleId(suffix)));
            }
            if (version < 3) {
                for (const sensor of state.sensors) {
                    if (sensor.settings.defaultDisplayOrder === undefined && sensor.settings.displayOrder === undefined) {
                        Object.assign(sensor.settings, demoDisplaySettings(demoProfiles.get(sensor.profile)));
                    }
                }
            }
            if (version === 4) {
                for (const sensor of state.sensors) {
                    if (sensor.profile === 20 && sensor.name === "RuuviTag (all fields)") sensor.name = "RuuviTag";
                    if (sensor.profile === 21 && sensor.name === "Ruuvi Air (all fields)") sensor.name = "Ruuvi Air";
                }
            }
            if (version < 6) {
                for (const sensor of state.sensors) {
                    // Profile 0 is shared by the living room Air sample and locally claimed tags.
                    if (sensor.picture === undefined && (sensor.profile !== 0 || sensor.air)) {
                        sensor.picture = demoProfiles.get(sensor.profile).picture;
                    }
                }
            }
            if (version < 7) {
                migrateDemoFieldsAndOrder(state);
                // Let the normal settings fetch publish the migrated order to the dashboard.
                storage.removeItem("settings");
                storage.removeItem("sensors");
            }
            state.version = STATE_VERSION;
            storage.setItem(STATE_KEY, JSON.stringify(state));
        }
        return state;
    }
    const sensors = DEMO_SENSORS.map(({ profile }) => makeSample(profile));
    sensors[0].sharedTo = ["household@example.com"];
    sensors[2].owner = "neighbor@example.com";
    sensors[2].canShare = false;
    sensors[3].alerts[0] = { ...sensors[3].alerts[0], min: 0, max: 5, description: "Keep food cool" };
    return { version: STATE_VERSION, sensors, settings: {}, consent: false };
}

function sampleId(suffix) {
    return `D0:DE:00:00:${(suffix >> 8).toString(16).padStart(2, "0")}:${(suffix & 255).toString(16).padStart(2, "0")}`.toUpperCase();
}

function makeSample(profile, id = sampleId(profile + 1)) {
    const { name, air, picture } = demoProfiles.get(profile);
    return { ...makeSensor(id, name, profile, air), picture };
}

// Header and MAC are constant for a whole page. Only the encoded string
// escapes, so each reading can reuse the same packet buffer.
function makePacket(sensor) {
    const bytes = new Uint8Array(sensor.air ? 44 : 28);
    bytes.set([bytes.length - 1, 0xff, 0x99, 0x04, sensor.air ? 0xe1 : 0x05]);
    bytes.set(sensor.sensor.split(":").map(byte => parseInt(byte, 16)), sensor.air ? 38 : 22);
    const view = new DataView(bytes.buffer);
    const u16 = (offset, value) => view.setUint16(offset, Math.round(value));
    return { bytes, view, u16, hex: new Array(bytes.length) };
}

// Encode real Ruuvi packets so graphs, offsets, unit conversions, statistics,
// and exports use the same decoder and rendering pipeline as live readings.
function measurement(sensor, timestamp, packet = makePacket(sensor)) {
    const readings = demoReadings(sensor.profile, timestamp);
    const { temperature, humidity, pressure } = readings;
    const { bytes, view, u16, hex } = packet;
    view.setInt16(5, Math.round(temperature * 200));
    u16(7, humidity * 400);
    u16(9, pressure - 50000);
    if (sensor.air) {
        [readings.pm1, readings.pm25, readings.pm4, readings.pm10]
            .forEach((value, index) => u16(11 + index * 2, value * 10));
        u16(19, readings.co2);
        const voc = Math.round(readings.voc);
        const nox = Math.round(readings.nox);
        bytes[21] = voc >> 1;
        bytes[22] = nox >> 1;
        // E1 uses all-one values for unavailable light and sound channels.
        // The three sound readings each have their low bit in byte 32.
        bytes.fill(0xff, 23, 29);
        bytes[32] = ((voc & 1) << 6) | ((nox & 1) << 7) | 0x38;
        const sequence = Math.floor(timestamp / 60) % 0xffffff;
        bytes[29] = sequence >> 16;
        bytes[30] = sequence >> 8;
        bytes[31] = sequence;
    } else {
        const status = demoTagStatus(sensor.profile, timestamp, temperature);
        view.setInt16(11, status.accelerationX);
        view.setInt16(13, status.accelerationY);
        view.setInt16(15, status.accelerationZ);
        u16(17, ((status.battery - 1600) << 5) | 22);
        bytes[19] = status.movementCounter;
        u16(20, Math.floor(timestamp / 60) % 65535);
    }
    for (let i = 0; i < bytes.length; i++) hex[i] = HEX_BYTES[bytes[i]];
    return {
        timestamp,
        rssi: readings.rssi,
        data: hex.join(""),
    };
}

function metadata(sensor) {
    const { profile: _profile, air: _air, ...data } = sensor;
    // Older sessions stored a copy of the subscription alongside each sensor.
    return { ...data, demoDashboardOrder: dashboardOrder(sensor), subscription: { ...BUSINESS_STARTER } };
}

export function demoHistory(id, since, until, { mode = "mixed", limit = 100000, sort = "desc" } = {}) {
    const sensor = readState().sensors.find(item => item.sensor === id);
    if (!sensor) return failure("ER_SENSOR_NOT_FOUND");
    const now = Math.floor(Date.now() / 1000);
    const start = Math.max(Number(since) || 0, now - BUSINESS_STARTER.maxHistoryDays * DAY);
    const end = Math.min(until == null ? now + 1 : Number(until), now + 1);
    const count = Math.min(Math.max(Math.floor(Number(limit)) || 1, 1), 100000);
    const denseStart = now - DAY;
    const ranges = [];
    if (mode !== "dense") {
        ranges.push([start, mode === "sparse" ? end : Math.min(end, denseStart), 15 * 60]);
    }
    if (mode !== "sparse") {
        ranges.push([Math.max(start, denseStart), end, BUSINESS_STARTER.maxResolutionMinutes * 60]);
    }
    if (sort !== "asc") ranges.reverse();

    const measurements = [];
    const packet = makePacket(sensor);
    // `until` is exclusive: callers paginate using the oldest returned timestamp.
    for (const [from, to, step] of ranges) {
        if (sort === "asc") {
            for (let ts = Math.ceil(from / step) * step; ts < to && measurements.length < count; ts += step) {
                measurements.push(measurement(sensor, ts, packet));
            }
        } else {
            for (let ts = Math.ceil(to / step) * step - step; ts >= from && measurements.length < count; ts -= step) {
                measurements.push(measurement(sensor, ts, packet));
            }
        }
    }
    return success({ ...metadata(sensor), measurements });
}

export function demoRequest(path, { method = "GET", body = {}, signal } = {}) {
    if (signal?.aborted) throw signal.reason || new DOMException("Aborted", "AbortError");
    const url = new URL(path, "https://demo.invalid");
    if (url.pathname === "/get") {
        const query = url.searchParams;
        return demoHistory(query.get("sensor"), query.get("since"), query.get("until"), {
            mode: query.get("mode") || "mixed",
            limit: query.get("limit") || 100000,
            sort: query.get("sort") || "desc",
        });
    }
    const state = readState();
    const sensor = state.sensors.find(item => item.sensor === body.sensor);
    const save = (data = {}) => {
        storage.setItem(STATE_KEY, JSON.stringify(state));
        return success(data);
    };
    switch (`${method} ${url.pathname}`) {
        case "GET /sensors-dense":
        case "GET /user":
            return success({ email: DEMO_USER.email, sensors: state.sensors.map(item => ({
                ...metadata(item), measurements: [measurement(item, Math.floor(Date.now() / 60000) * 60)],
            })) });
        case "GET /subscription":
            return success({ subscriptions: [{ ...BUSINESS_STARTER }] });
        case "GET /settings":
            return success({ settings: state.settings });
        case "POST /settings":
            state.settings[body.name] = body.value;
            return save({ settings: state.settings });
        case "GET /alerts":
            return success({ alerts: state.sensors.filter(item => !url.searchParams.has("sensor") || item.sensor === url.searchParams.get("sensor")).flatMap(item => item.alerts) });
        case "POST /alerts":
            if (!sensor) return failure("ER_SENSOR_NOT_FOUND");
            sensor.alerts = [...sensor.alerts.filter(alert => alert.type !== body.type), { ...body }];
            return save();
        case "POST /sensor-settings":
            if (!sensor) return failure("ER_SENSOR_NOT_FOUND");
            if (Array.isArray(body.type)) {
                body.type.forEach((type, index) => { sensor.settings[type] = body.value[index]; });
            } else {
                sensor.settings[body.type] = body.value;
            }
            return save();
        case "POST /update":
            if (!sensor) return failure("ER_SENSOR_NOT_FOUND");
            for (const key of ["name", "public", "picture", "offsetTemperature", "offsetHumidity", "offsetPressure"]) {
                if (key in body) sensor[key] = body[key];
            }
            return save();
        case "POST /share": {
            if (!sensor) return failure("ER_SENSOR_NOT_FOUND");
            if (!sensor.canShare) return failure();
            if (sensor.sharedTo.includes(body.user)) return success({ invited: false });
            if (sensor.sharedTo.length >= BUSINESS_STARTER.maxSharesPerSensor) return failure("ER_SENSOR_SHARE_COUNT_REACHED");
            const totalShares = state.sensors.filter(item => item.owner === DEMO_USER.email)
                .reduce((total, item) => total + item.sharedTo.length, 0);
            if (totalShares >= BUSINESS_STARTER.maxShares) return failure("ER_SHARE_COUNT_REACHED");
            sensor.sharedTo.push(body.user);
            return save({ invited: false });
        }
        case "POST /unshare":
            if (!sensor) return failure("ER_SENSOR_NOT_FOUND");
            sensor.sharedTo = sensor.sharedTo.filter(email => email !== body.user);
            return save();
        case "POST /unclaim":
            state.sensors = state.sensors.filter(item => item.sensor !== body.sensor);
            return save();
        case "POST /claim":
            if (sensor) return failure("ER_CONFLICT");
            if (!/^(?:[0-9A-F]{2}:){5}[0-9A-F]{2}$/.test(body.sensor)) return failure("ER_INVALID_MAC_ADDRESS");
            if (state.sensors.filter(item => item.owner === DEMO_USER.email).length >= BUSINESS_STARTER.maxClaims) {
                return failure("ER_CLAIM_COUNT_REACHED");
            }
            addClaimToDashboardOrder(state, body.sensor);
            state.sensors.push(makeSensor(body.sensor, body.name, 0));
            return save();
        case "POST /upload":
            return sensor ? success({ uploadURL: `demo:${sensor.sensor}` }) : failure("ER_SENSOR_NOT_FOUND");
        case "GET /marketing-consent":
            return success({ consent: state.consent, status: state.consent ? "subscribed" : "unsubscribed" });
        case "POST /marketing-consent":
            state.consent = body.consent;
            return save({ consent: state.consent, status: state.consent ? "subscribed" : "unsubscribed" });
        case "GET /sessions":
            return success({ sessions: [{ id: "demo", current: true, createdAt: Math.floor(Date.now() / 1000), lastAccessed: Math.floor(Date.now() / 1000) }] });
        case "DELETE /sessions":
            return success();
        default:
            // Unsupported account actions must never fall through to the live API.
            return failure();
    }
}

export function demoUpload(url, file) {
    const response = demoRequest("/update", { method: "POST", body: { sensor: url.replace(/^demo:/, ""), picture: file } });
    if (response.result !== "success") throw new Error("Demo sensor not found");
}
