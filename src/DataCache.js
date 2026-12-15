import localForage from "localforage";
import logger from "./utils/logger";
import { isStagingEnv } from "./utils/env";

// v3 stored an entire sensor's history as one value. Let it refill on demand
// instead of reading and rewriting every measurement during startup.
const DB_VERSION = 4;
let initPromise;
const writes = new Map();

function trackInitialization(promise) {
    initPromise = promise;
    promise.catch(error => {
        if (initPromise === promise) initPromise = null;
        logger.error("Could not initialize cache", error);
    });
    return promise;
}

// Staging data is cached under separate keys so it never mixes with
// production data for the same sensor (e.g. via /public-dev/ pages).
function getKey(sensor, mode) {
    return `${isStagingEnv() ? "staging_cache" : "cache"}_${sensor}_${mode}`;
}

// Snapshot the raw page before the caller decodes readings or adds pagination
// hints. Storing three arrays saves IndexedDB cloning thousands of objects.
function packPage({ measurements, ...meta }) {
    const timestamps = [];
    const rssis = [];
    const packets = [];
    for (const reading of measurements) {
        if (typeof reading.timestamp !== "number" || typeof reading.rssi !== "number" ||
            typeof reading.data !== "string" || Object.keys(reading).length !== 3) {
            // Preserve extra fields, missing values and other response shapes.
            return { meta, measurements: measurements.map(row => ({ ...row })) };
        }
        timestamps.push(reading.timestamp);
        rssis.push(reading.rssi);
        packets.push(reading.data);
    }
    return { meta, timestamps, rssis, packets };
}

function unpackPage(page) {
    if (!page?.meta) return null;
    const { meta, measurements, timestamps, rssis, packets } = page;
    if (Array.isArray(measurements)) return { ...meta, measurements };
    if (!Array.isArray(timestamps) || !Array.isArray(rssis) || !Array.isArray(packets) ||
        timestamps.length !== rssis.length || timestamps.length !== packets.length) return null;
    return {
        ...meta,
        measurements: timestamps.map((timestamp, i) => ({ timestamp, rssi: rssis[i], data: packets[i] })),
    };
}

// Only the sorted numeric end times share a record. Each page is an independent
// value so a lookup never has to deserialize unrelated measurements.
async function readIndex(key) {
    const index = await localForage.getItem(key);
    return Array.isArray(index) ? index : [];
}

// First index position with a timestamp greater than 'until'.
function upperBound(index, until) {
    let low = 0;
    let high = index.length;
    while (low < high) {
        const mid = Math.floor((low + high) / 2);
        if (index[mid] <= until) low = mid + 1;
        else high = mid;
    }
    return low;
}

// Serialize changes to one index, including removal on unclaim. Other sensors
// can save independently. Web Locks also coordinate tabs when available.
function updateIndex(key, update) {
    const ready = cache.init();
    const previous = writes.get(key);
    const write = Promise.all([ready, previous]).then(() => {
        if (navigator.locks) return navigator.locks.request(key, update);
        return update();
    }).catch(error => logger.error("Could not update cache", error)).finally(() => {
        if (writes.get(key) === write) writes.delete(key);
    });
    writes.set(key, write);
    return write;
}

async function lookup(sensor, mode, since, until) {
    try {
        const key = getKey(sensor, mode);
        await cache.init();
        const index = await readIndex(key);
        for (let i = upperBound(index, until) - 1; i >= 0 && index[i] > since; i--) {
            const end = index[i];
            const data = unpackPage(await localForage.getItem(`${key}:${end}`));
            if (data) return { until: end, data: { ...data, fromCache: true } };
        }
    } catch (error) {
        logger.error("Error getting cache data", error);
    }
    return null;
}

const cache = {
    // Reads and writes share this barrier, including when child effects run first.
    init: () => {
        if (!initPromise) {
            trackInitialization((async () => {
                const version = await localForage.getItem("cacheVersion");
                if (Number(version) === DB_VERSION) return;
                await localForage.clear();
                await localForage.setItem("cacheVersion", DB_VERSION);
            })());
        }
        return initPromise;
    },
    clear: () => trackInitialization(Promise.allSettled([initPromise, ...writes.values()])
        .then(async () => {
            await localForage.clear();
            await localForage.setItem("cacheVersion", DB_VERSION);
        })),
    removeData: async sensor => {
        await Promise.all(["sparse", "mixed", "dense"].map(mode => {
            const key = getKey(sensor, mode);
            return updateIndex(key, async () => {
                const index = await readIndex(key);
                await Promise.all(index.map(end => localForage.removeItem(`${key}:${end}`)));
                await localForage.removeItem(key);
            });
        }));
    },
    saveSegment: async (sensor, mode, until, data, minMeasurements = 100) => {
        if (!Number.isFinite(until) || data.measurements.length < minMeasurements) return;
        const key = getKey(sensor, mode);
        const page = packPage(data);
        await updateIndex(key, async () => {
            const index = await readIndex(key);
            const pos = upperBound(index, until);
            const pageKey = `${key}:${until}`;
            await localForage.setItem(pageKey, page);
            if (index[pos - 1] === until) return;
            index.splice(pos, 0, until);
            try {
                await localForage.setItem(key, index);
            } catch (error) {
                await localForage.removeItem(pageKey);
                throw error;
            }
        });
    },
    // Returns the newest cached segment whose 'until' falls inside
    // (since, until], or null. Safari's IndexedDB can hang, and a cache
    // read must never block the fetch that follows it.
    getClosestSegment: async (sensor, mode, since, until, timeoutMs = 3000) => {
        if (!Number.isFinite(until) || until <= since) return null;
        let timeoutId;
        try {
            return await Promise.race([
                lookup(sensor, mode, since, until),
                new Promise(resolve => { timeoutId = setTimeout(resolve, timeoutMs, null); }),
            ]);
        } finally {
            clearTimeout(timeoutId);
        }
    },
};

export default cache;
