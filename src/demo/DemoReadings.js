import { relativeHumidityAtTemperature } from "../utils/humidity";

const HOUR = 3600;
const DAY = 24 * HOUR;
const YEAR = 365.2425 * DAY;
const JUNE_SOLSTICE = Date.UTC(2024, 5, 21) / 1000;
// Helsinki's long-term monthly means in °C (City of Helsinki, Facts and Figures 2025).
const MONTHLY_TEMPERATURE = [-3, -4, 0, 5, 11, 15, 18, 17, 12, 7, 2, -1];
const clamp = (value, min, max) => Math.min(max, Math.max(min, value));

// Timestamp-based randomness keeps live readings, paginated history and exports
// consistent, regardless of which range is requested first.
function random(index, seed) {
    let value = Math.imul(index | 0, 374761393) ^ Math.imul(seed, 668265263);
    value = Math.imul(value ^ (value >>> 13), 1274126177);
    return ((value ^ (value >>> 16)) >>> 0) / 4294967296;
}

function drift(timestamp, interval, seed) {
    const position = timestamp / interval;
    const index = Math.floor(position);
    const fraction = position - index;
    const blend = fraction * fraction * (3 - 2 * fraction);
    return 2 * (random(index, seed) * (1 - blend) + random(index + 1, seed) * blend) - 1;
}

// A disturbance builds while active, then gradually clears (ventilation,
// cooking, people arriving, a fridge door opening). Include yesterday's tail
// so there is no artificial reset at midnight. Schedules use a fixed demo day.
function event(timestamp, hour, duration, rise, decay, seed, probability = 1, weekdaysOnly = false) {
    const day = Math.floor(timestamp / DAY);
    let total = 0;
    for (let date = day - 1; date <= day; date++) {
        // Unix day zero was Thursday. Check the day the event started so its tail can cross midnight.
        if (weekdaysOnly && (date + 3) % 7 >= 5) continue;
        if (random(date, seed) > probability) continue;
        const start = date * DAY + (hour + (random(date, seed + 1) - 0.5) * 0.9) * HOUR;
        const elapsed = (timestamp - start) / HOUR;
        if (elapsed < 0) continue;
        const length = duration * (0.75 + random(date, seed + 2) * 0.5);
        const strength = 0.8 + random(date, seed + 3) * 0.4;
        total += strength * (1 - Math.exp(-Math.min(elapsed, length) / rise))
            * Math.exp(-Math.max(0, elapsed - length) / decay);
    }
    return total;
}

function seasonalTemperature(timestamp) {
    // Interpolate between mid-month baselines across leap days and the year boundary.
    const date = new Date(timestamp * 1000);
    const year = date.getUTCFullYear();
    const month = date.getUTCMonth() - (date.getUTCDate() < 15 ? 1 : 0);
    const from = Date.UTC(year, month, 15) / 1000;
    const to = Date.UTC(year, month + 1, 15) / 1000;
    const currentMean = MONTHLY_TEMPERATURE[(month + 12) % 12];
    const nextMean = MONTHLY_TEMPERATURE[(month + 1) % 12];
    return currentMean + (nextMean - currentMean) * (timestamp - from) / (to - from);
}

function daylight(timestamp, hour) {
    const season = Math.cos(2 * Math.PI * (timestamp - JUNE_SOLSTICE) / YEAR);
    const daylightHours = 12.3 + 6.4 * season;
    const hoursFromNoon = hour - 12;
    if (Math.abs(hoursFromNoon) >= daylightHours / 2) return 0;
    return (0.63 + 0.37 * season) * Math.cos(Math.PI * hoursFromNoon / daylightHours);
}

function coolingCycle(timestamp, minutes, seed) {
    const cycle = timestamp / (minutes * 60) + 0.3 * drift(timestamp, 2 * HOUR, seed);
    const phase = cycle - Math.floor(cycle);
    return phase < 0.68 ? phase / 0.68
        : (Math.exp(-4 * (phase - 0.68) / 0.32) - Math.exp(-4)) / (1 - Math.exp(-4));
}

// Tags stay mounted between handling events. Battery replacements and mounting positions
// have a different phase for each profile and can be evaluated at any point in its history.
export function demoTagStatus(profile, timestamp, temperature) {
    const days = timestamp / DAY;
    const batteryLife = 1460 + (profile % 6) * 53;
    const age = ((days + 113 * profile) % batteryLife) / batteryLife;
    const battery = 3060 - 120 * age - 210 * age ** 6 + 2 * Math.min(0, temperature - 18)
        + 2 * drift(timestamp, 3 * HOUR, 400 + profile);

    const handlingPeriod = days / (15 + profile % 9);
    const period = Math.floor(handlingPeriod);
    const handledAt = period + 0.18 + 0.64 * random(period, 410 + profile);
    const lastMove = handlingPeriod >= handledAt ? period : period - 1;
    const accelerationX = Math.round(40 * (random(lastMove, 420 + profile) - 0.5) + 2 * drift(timestamp, 300, 430 + profile));
    const accelerationY = Math.round(40 * (random(lastMove, 440 + profile) - 0.5) + 2 * drift(timestamp, 300, 450 + profile));
    const accelerationZ = Math.round(Math.sqrt(1000 ** 2 - accelerationX ** 2 - accelerationY ** 2)
        + 2 * drift(timestamp, 300, 460 + profile));
    return { battery: Math.round(battery), movementCounter: lastMove % 255, accelerationX, accelerationY, accelerationZ };
}

// Shared weather and local activity drive each sample's synthetic readings.
export function demoReadings(profile, timestamp) {
    const hour = (timestamp % DAY) / HOUR;
    const weather = drift(timestamp, 3 * DAY, 11);
    const front = drift(timestamp, 14 * HOUR, 12);
    const wetFront = drift(timestamp, 20 * HOUR, 18);
    const clearSky = clamp(0.66 + 0.28 * drift(timestamp, 3 * HOUR, 13) - 0.25 * wetFront, 0.12, 1);
    const sun = daylight(timestamp, hour) * clearSky;
    const rain = clamp(2 * (wetFront - 0.15), 0, 1) * clamp(0.65 + drift(timestamp, 3 * HOUR, 19), 0, 1);
    const climate = seasonalTemperature(timestamp) + 3.2 * drift(timestamp, 19 * DAY, 14) + 1.5 * drift(timestamp, 95 * DAY, 15);
    const outdoorMean = climate + (5.4 - 0.1 * (climate - 6.5)) * weather + 1.6 * front;
    const swing = 1.7 + 1.35 * clearSky + 0.07 * (climate - 6.5);
    const outdoors = outdoorMean + swing * Math.cos(2 * Math.PI * (hour - 15) / 24) + 1.4 * sun - 1.6 * rain;
    const outdoorHumidity = clamp(83 - 0.42 * (climate - 6.5) - 23 * sun - 3 * front + 11 * rain, 35, 98);
    // Heating buffers winter cold while summer warmth and humid air reach indoor spaces.
    const anomaly = climate - 6.5 + 0.8 * weather;
    const indoorWarming = 0.055 * anomaly + 0.075 * Math.max(0, anomaly);
    const indoorMoisture = 0.75 * anomaly;
    const morning = event(timestamp, 7, 1.2, 0.3, 0.7, 30);
    const evening = event(timestamp, 17.5, 5, 0.8, 1.3, 40);
    const occupancy = morning + evening;
    const cooking = event(timestamp, 18.3, 0.4, 0.08, 0.65, 50, 0.85);
    const airing = event(timestamp, 8.5, 0.25, 0.06, 0.45, 60, 0.8);
    const noise = drift(timestamp, 300, 100 + profile);
    const roomDrift = drift(timestamp, 2 * HOUR, 110 + profile);
    let temperature;
    let humidity;
    let particles = 2.5 + 1.1 * drift(timestamp, 2 * HOUR, 120) + 22 * cooking - airing;
    let co2 = 440 + 590 * occupancy + 100 * cooking - 170 * airing + 12 * roomDrift + 3 * noise;
    let voc = 65 + 60 * occupancy + 145 * cooking - 25 * airing + 5 * roomDrift;
    let nox = 1 + 12 * cooking;

    switch (profile) {
        case 1: { // Bedroom: gradual overnight warming, morning ventilation.
            const sleeping = event(timestamp, 22.5, 8, 1.5, 1.3, 70);
            temperature = 18.3 + indoorWarming + 0.55 * sleeping + 0.35 * sun + 0.2 * weather
                + 0.18 * roomDrift - 1.4 * airing + 0.035 * noise;
            humidity = 46 + indoorMoisture + 4 * sleeping - 4 * airing - 0.8 * (temperature - 18.3) + 0.5 * roomDrift;
            break;
        }
        case 2: // Garden: irregular weather fronts, sunshine and rain showers.
            temperature = outdoors + 0.3 * roomDrift + 0.07 * noise;
            humidity = outdoorHumidity + 1.2 * roomDrift;
            break;
        case 3: { // Slow warming, faster compressor cooling; variable cycle timing.
            const cooling = coolingCycle(timestamp, 47, 80);
            const door = event(timestamp, 7.5, 0.06, 0.02, 0.18, 81)
                + event(timestamp, 12.5, 0.08, 0.02, 0.22, 85, 0.65)
                + event(timestamp, 18, 0.1, 0.03, 0.3, 90);
            temperature = 2.6 + 0.08 * indoorWarming + 1.7 * cooling + 1.8 * door + 0.07 * roomDrift + 0.025 * noise;
            humidity = 57 + 5 * cooling + 10 * door + roomDrift;
            break;
        }
        case 5: { // Freezer: colder cycling, with occasional automatic defrost.
            const defrost = event(timestamp, 3, 0.2, 0.08, 0.5, 180, 0.45);
            temperature = -20.5 + 0.08 * indoorWarming + 2.2 * coolingCycle(timestamp, 63, 181) + 4 * defrost + 0.06 * noise;
            humidity = 38 + roomDrift + 6 * defrost;
            break;
        }
        case 6: { // Greenhouse: stronger sun gain, watering, vents opening at midday.
            const watering = event(timestamp, 7.3, 0.2, 0.05, 1.3, 190);
            const vent = event(timestamp, 12.5, 2.5, 0.4, 0.6, 191);
            temperature = Math.max(7, outdoorMean + 2) + 16 * sun - 3 * vent * sun + 0.2 * roomDrift;
            humidity = 79 - 22 * sun + 13 * watering - 8 * vent * sun + roomDrift;
            break;
        }
        case 7: // Wine cellar: thermal mass filters out most of the day's changes.
            temperature = 12.5 + 0.07 * anomaly + 0.45 * drift(timestamp, 4 * DAY, 200) + 0.08 * roomDrift;
            humidity = 66 + 0.2 * anomaly + 3 * drift(timestamp, 2 * DAY, 201) + 0.3 * roomDrift;
            break;
        case 8: { // Bathroom: sharp shower moisture peaks, then extractor recovery.
            const shower = event(timestamp, 7.2, 0.2, 0.04, 0.35, 210)
                + event(timestamp, 21, 0.15, 0.04, 0.4, 211, 0.65);
            temperature = 22 + indoorWarming + 1.6 * shower + 0.2 * roomDrift;
            humidity = 45 + indoorMoisture + 37 * shower + roomDrift;
            break;
        }
        case 9: { // Laundry: longer moisture buildup while clothes dry.
            const drying = event(timestamp, 10, 3, 0.5, 1.8, 220, 0.65);
            temperature = 20.5 + indoorWarming + 1.2 * drying + 0.2 * roomDrift;
            humidity = 45 + indoorMoisture + 24 * drying + roomDrift;
            break;
        }
        case 10: { // Office: two work blocks with a lunch-time ventilation break.
            const work = event(timestamp, 9, 3, 0.7, 0.4, 230, 1, true)
                + event(timestamp, 13.3, 3.5, 0.8, 0.6, 231, 1, true);
            temperature = 20.3 + indoorWarming + 0.9 * work + 0.4 * sun + 0.12 * roomDrift;
            humidity = 43 + indoorMoisture + 2 * work + 0.5 * roomDrift;
            co2 = 435 + 610 * work + 8 * noise;
            particles = 2 + 0.5 * roomDrift;
            voc = 55 + 45 * work + 3 * roomDrift;
            nox = 1;
            break;
        }
        case 11: { // Nursery: steady heating, overnight occupancy and daytime naps.
            const sleep = event(timestamp, 20, 10, 1.5, 0.8, 240)
                + event(timestamp, 13, 1.5, 0.6, 0.6, 241);
            temperature = 20.7 + 0.5 * indoorWarming + 0.2 * sleep + 0.12 * roomDrift;
            humidity = 47 + indoorMoisture + 2.5 * sleep + 0.4 * roomDrift;
            co2 = 445 + 380 * sleep + 5 * noise;
            particles = 1.5 + 0.4 * roomDrift;
            voc = 50 + 25 * sleep;
            nox = 1;
            break;
        }
        case 12: { // Kitchen: concentrated cooking emissions.
            const meal = cooking + event(timestamp, 7.5, 0.2, 0.05, 0.35, 250);
            temperature = 21 + indoorWarming + 1.7 * meal + 0.25 * roomDrift;
            humidity = 44 + indoorMoisture + 9 * meal + roomDrift;
            particles = 3 + 60 * meal + roomDrift;
            co2 = 450 + 260 * occupancy + 220 * meal;
            voc = 65 + 220 * meal + 5 * roomDrift;
            nox = 1 + 25 * meal;
            break;
        }
        case 13: { // Garage: weather exposure amplified briefly by opening the door.
            const door = event(timestamp, 8, 0.1, 0.03, 0.4, 260)
                + event(timestamp, 17.5, 0.1, 0.03, 0.4, 261);
            const sheltered = 11 + 0.55 * (outdoorMean - 6.5) + 2 * sun;
            temperature = sheltered + 0.2 * door * (outdoors - sheltered) + 0.2 * roomDrift;
            humidity = 62 + 0.4 * anomaly - 6 * sun + 5 * door + roomDrift;
            break;
        }
        case 14: // Attic: roof heating and night-time cooling.
            temperature = 9 + 0.76 * (outdoorMean - 6.5) + 23 * sun + 0.3 * roomDrift;
            humidity = 71 - 35 * sun + 4 * rain + 0.2 * anomaly + roomDrift;
            break;
        case 15: { // Basement: damp baseline with scheduled dehumidification.
            const drying = event(timestamp, 2, 3, 0.8, 2, 280)
                + event(timestamp, 14, 3, 0.8, 2, 281);
            temperature = 15 + 0.15 * anomaly + 0.6 * weather + 0.5 * drying + 0.1 * roomDrift;
            humidity = 70 + 0.45 * anomaly + 3 * weather - 12 * drying + 0.5 * roomDrift;
            break;
        }
        case 16: { // Server cabinet: workloads followed by controlled fan cooling.
            const load = event(timestamp, 2, 1.2, 0.15, 0.4, 290)
                + event(timestamp, 10, 2, 0.3, 0.5, 291);
            temperature = 27 + 0.35 * indoorWarming + 4 * load + 0.7 * coolingCycle(timestamp, 32, 292) + 0.1 * noise;
            humidity = 34 + 0.4 * indoorMoisture - 2 * load + 0.4 * roomDrift;
            break;
        }
        case 17: { // Music room: gentle humidity control for instrument storage.
            const humidifier = event(timestamp, 6, 2.5, 0.8, 2, 300)
                + event(timestamp, 18, 2.5, 0.8, 2, 301);
            temperature = 20.5 + 0.6 * indoorWarming + 0.15 * roomDrift + 0.1 * weather;
            humidity = 44 + 0.2 * indoorMoisture + 4 * humidifier + 0.4 * roomDrift;
            break;
        }
        case 18: { // Workshop: short dusty projects and slower VOC clearance.
            const project = event(timestamp, 14, 1.3, 0.1, 0.3, 310, 0.7);
            const finish = event(timestamp, 15.3, 0.3, 0.08, 1.2, 311, 0.5);
            temperature = 18 + 0.2 * anomaly + 1.5 * project + 0.7 * weather + 0.2 * roomDrift;
            humidity = 48 + indoorMoisture - 2 * project + roomDrift;
            particles = 3 + 75 * project + roomDrift;
            co2 = 435 + 260 * project;
            voc = 60 + 90 * project + 180 * finish;
            nox = 1;
            break;
        }
        case 19: { // Meeting room: repeated occupancy peaks with ventilation between.
            const meeting = event(timestamp, 9.5, 1, 0.35, 0.35, 320, 1, true)
                + event(timestamp, 13, 0.8, 0.3, 0.4, 321, 1, true)
                + event(timestamp, 15, 1.3, 0.4, 0.4, 322, 0.75, true);
            temperature = 20.5 + indoorWarming + 1.1 * meeting + 0.12 * roomDrift;
            humidity = 43 + indoorMoisture + 4 * meeting + 0.5 * roomDrift;
            co2 = 440 + 1050 * meeting + 6 * noise;
            particles = 2 + meeting + 0.3 * roomDrift;
            voc = 55 + 70 * meeting;
            nox = 1;
            break;
        }
        case 22: { // Loading doors briefly mix outside air into the heated warehouse.
            const delivery = event(timestamp, 8.5, 0.5, 0.12, 0.8, 330, 1, true)
                + event(timestamp, 14.5, 0.4, 0.12, 0.8, 335, 0.8, true);
            const exchange = 0.16 * delivery;
            const storedTemp = 18.5 + 0.13 * anomaly + 0.35 * sun + 0.14 * roomDrift;
            const storedHumidity = 48 + 0.55 * anomaly + 0.6 * roomDrift;
            temperature = storedTemp + exchange * (outdoors - storedTemp);
            // Compare moisture at the storage temperature. Heating cold outdoor air dries it.
            const incomingHumidity = relativeHumidityAtTemperature(outdoorHumidity, outdoors, storedTemp);
            humidity = storedHumidity + exchange * (incomingHumidity - storedHumidity);
            break;
        }
        default: // Living room: stable heating, people, cooking and open windows.
            temperature = 20.8 + indoorWarming + 0.5 * occupancy + 0.5 * sun + 0.35 * cooking
                - 0.9 * airing + 0.2 * weather + 0.16 * roomDrift + 0.035 * noise;
            humidity = 43 + indoorMoisture + 2 * occupancy + 4 * cooking - 3 * airing
                - 0.8 * (temperature - 20.8) + 0.6 * roomDrift;
    }

    // Ventilation dilutes indoor emissions more in warm weather.
    const accumulation = 1 - 0.013 * anomaly;
    particles = Math.max(0.5, particles * accumulation + 0.7 * drift(timestamp, 4 * DAY, 21));
    return {
        temperature,
        humidity: clamp(humidity, 20, 98),
        pressure: 101300 + 1250 * drift(timestamp, 3 * DAY, 17) - 650 * wetFront + 280 * front + 8 * drift(timestamp, 1800, 122),
        pm1: particles * 0.7,
        pm25: particles,
        pm4: particles * 1.12,
        pm10: particles * 1.3,
        co2: Math.max(420, 430 + (co2 - 430) * accumulation),
        voc: clamp(60 + (voc - 60) * accumulation, 1, 500),
        nox: clamp(nox, 1, 500),
        rssi: -50 - (profile % 5) * 7 + Math.round(2 * roomDrift + 2 * noise),
    };
}
