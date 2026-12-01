import { describe, expect, it } from "vitest";
import { demoReadings, demoTagStatus } from "./DemoReadings";
import { DEMO_SENSORS } from "./DemoSensors";

const DAY = 86400;
const START = 1791072000;
const range = values => Math.max(...values) - Math.min(...values);
const mean = values => values.reduce((sum, value) => sum + value, 0) / values.length;
const week = profile => Array.from({ length: 7 * 288 }, (_, index) => demoReadings(profile, START + index * 300));

describe("synthetic demo readings", () => {
    it("keeps readings plausible across the full retention window", () => {
        const temperatures = [
            [18, 25], [15, 23], [-22, 34], [2, 8], null,
            [-22, -13], [5, 43], [10, 15], [20, 28], [18, 26],
            [18, 25], [19, 24], [19, 27], [-7, 26], [-13, 49],
            [11, 20], [26, 36], [19, 23], [13, 25], [18, 25],
            [18, 25], [18, 25], [10, 24],
        ];
        for (const { profile } of DEMO_SENSORS) {
            const samples = Array.from({ length: 1096 * 8 }, (_, index) => demoReadings(profile, START - index * 10800));
            const [min, max] = temperatures[profile];
            expect(samples.every(row => Object.values(row).every(Number.isFinite)
                && row.temperature >= min && row.temperature <= max
                && row.humidity >= 20 && row.humidity <= 98
                && row.pressure > 98000 && row.pressure < 104000
                && row.co2 >= 420 && row.co2 < 1800
                && row.pm1 <= row.pm25 && row.pm25 <= row.pm4 && row.pm4 <= row.pm10)).toBe(true);
        }
    });

    it("has steadier indoor temperatures, changing weather and shared air pressure", () => {
        const living = week(0);
        const bedroom = week(1);
        const garden = week(2);
        expect(range(garden.map(row => row.temperature))).toBeGreaterThan(3 * range(living.map(row => row.temperature)));
        expect(mean(bedroom.map(row => row.temperature))).toBeLessThan(mean(living.map(row => row.temperature)));
        expect(garden.map(row => row.pressure)).toEqual(living.map(row => row.pressure));
        expect(range(garden.map(row => row.pressure))).toBeGreaterThan(500);
        // Consecutive days must not be copies of the same daily waveform.
        const differences = garden.slice(288).map((row, index) => row.temperature - garden[index].temperature);
        expect(range(differences)).toBeGreaterThan(2);
    });

    it("links cooking to particles and VOC, and occupied evenings to CO2", () => {
        const samples = week(0);
        const cooking = samples.filter(row => row.pm25 > 15);
        const clear = samples.filter(row => row.pm25 < 4);
        expect(cooking.length).toBeGreaterThan(10);
        expect(mean(cooking.map(row => row.voc))).toBeGreaterThan(mean(clear.map(row => row.voc)) + 80);
        const atHour = hour => Array.from({ length: 7 }, (_, day) => demoReadings(0, START + day * DAY + hour * 3600).co2);
        expect(mean(atHour(21))).toBeGreaterThan(mean(atHour(14)) + 300);
    });

    it("shows asymmetric refrigerator cycles with occasional door-opening excursions", () => {
        const samples = week(3).map(row => row.temperature);
        const changes = samples.slice(1).map((value, index) => value - samples[index]);
        expect(changes.filter(value => value > 0).length).toBeGreaterThan(changes.filter(value => value < 0).length);
        expect(Math.min(...changes)).toBeLessThan(-0.6);
        const warm = samples.filter(value => value > 5);
        expect(warm.length).toBeGreaterThan(0);
        expect(warm.length / samples.length).toBeLessThan(0.1);
    });

    it("stays continuous at midnight, leap day and the new year", () => {
        const midnights = Array.from({ length: 7 }, (_, day) => START + day * DAY);
        midnights.push(Date.UTC(2024, 1, 29) / 1000, Date.UTC(2024, 2, 1) / 1000, Date.UTC(2025, 0, 1) / 1000);
        for (const timestamp of midnights) {
            for (const { profile } of DEMO_SENSORS) {
                const before = demoReadings(profile, timestamp - 1);
                const after = demoReadings(profile, timestamp);
                expect(Math.abs(after.temperature - before.temperature)).toBeLessThan(0.02);
                expect(Math.abs(after.co2 - before.co2)).toBeLessThan(1);
            }
        }
    });

    it("has distinct winters and summers outdoors while heating and refrigeration buffer the seasons", () => {
        const januaryMeans = [];
        for (const year of [2024, 2025, 2026]) {
            const average = (profile, month, field) => mean(Array.from({ length: 31 * 8 }, (_, i) =>
                demoReadings(profile, Date.UTC(year, month, 1) / 1000 + i * 10800)[field]));
            const winter = average(2, 0, "temperature");
            const summer = average(2, 6, "temperature");
            januaryMeans.push(winter);
            expect(winter).toBeLessThan(2);
            expect(summer).toBeGreaterThan(15);
            expect(summer - winter).toBeGreaterThan(15);
            expect(average(0, 6, "temperature") - average(0, 0, "temperature")).toBeLessThan(4);
            expect(average(0, 6, "humidity") - average(0, 0, "humidity")).toBeGreaterThan(10);
            for (const profile of [3, 5]) {
                expect(Math.abs(average(profile, 6, "temperature") - average(profile, 0, "temperature"))).toBeLessThan(0.5);
            }
        }
        expect(range(januaryMeans)).toBeGreaterThan(2);
    });

    it("shows cold, dry air entering the warehouse during winter weekday deliveries", () => {
        const work = [], weekend = [];
        for (let day = 1; day <= 28; day++) {
            const date = new Date(Date.UTC(2025, 0, day));
            const start = date.getTime() / 1000;
            const before = demoReadings(22, start + 7 * 3600);
            const delivery = demoReadings(22, start + 9.25 * 3600);
            const weekday = date.getUTCDay();
            const samples = weekday === 0 || weekday === 6 ? weekend : work;
            samples.push({
                temperature: delivery.temperature - before.temperature,
                humidity: delivery.humidity - before.humidity,
                officeCO2: demoReadings(10, start + 11 * 3600).co2,
            });
        }
        expect(mean(work.map(row => row.temperature))).toBeLessThan(-1);
        expect(mean(work.map(row => row.humidity))).toBeLessThan(-1);
        expect(Math.abs(mean(weekend.map(row => row.temperature)))).toBeLessThan(0.5);
        expect(mean(work.map(row => row.officeCO2)) - mean(weekend.map(row => row.officeCO2))).toBeGreaterThan(400);
    });

    it("ages tag batteries and keeps mounted accelerometers near one g between occasional movements", () => {
        const statuses = Array.from({ length: 1096 }, (_, day) => demoTagStatus(20, START + day * DAY, 20));
        const voltages = statuses.map(s => s.battery);
        expect(Math.min(...voltages)).toBeGreaterThan(2600);
        expect(Math.max(...voltages)).toBeLessThan(3100);
        expect(range(voltages)).toBeGreaterThan(60);
        const changes = statuses.slice(1).map((s, i) => s.battery - voltages[i]);
        expect(changes.filter(delta => delta > 100).length).toBeLessThanOrEqual(1);
        expect(mean(changes.filter(delta => delta < 100))).toBeLessThan(0);
        expect(new Set(statuses.map(s => s.movementCounter)).size).toBeGreaterThan(30);
        expect(statuses.every(s => Math.abs(Math.hypot(s.accelerationX, s.accelerationY, s.accelerationZ) - 1000) < 3)).toBe(true);
    });

    it("gives cold storage, wet rooms, equipment and occupied spaces distinct behavior", () => {
        const freezer = week(5);
        const cellar = week(7);
        const bathroom = week(8);
        const office = week(10);
        const server = week(16);
        const workshop = week(18);
        const meeting = week(19);
        expect(Math.max(...freezer.map(row => row.temperature))).toBeLessThan(-13);
        expect(range(cellar.map(row => row.temperature))).toBeLessThan(1.2);
        expect(range(bathroom.map(row => row.humidity))).toBeGreaterThan(30);
        expect(Math.min(...server.map(row => row.temperature))).toBeGreaterThan(26);
        expect(Math.max(...workshop.map(row => row.pm25))).toBeGreaterThan(50);
        expect(range(meeting.map(row => row.co2))).toBeGreaterThan(800);
        const workHours = office.filter((_, index) => index % 288 >= 120 && index % 288 < 144);
        const overnight = office.filter((_, index) => index % 288 < 72);
        expect(mean(workHours.map(row => row.co2))).toBeGreaterThan(mean(overnight.map(row => row.co2)) + 300);
        const temperatureSignatures = DEMO_SENSORS.map(({ profile }) =>
            JSON.stringify(week(profile).filter((_, index) => index % 12 === 0).map(row => row.temperature.toFixed(2))));
        expect(new Set(temperatureSignatures).size).toBe(DEMO_SENSORS.length);
    });
});
