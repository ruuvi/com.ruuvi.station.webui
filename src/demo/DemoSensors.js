import { ORDERED_VISIBILITY_CODES, visibilityFromCloudToWeb } from "../utils/cloudTranslator";

const temperature = "TEMPERATURE_C";
const humidity = "HUMIDITY_0";
const dewPoint = "HUMIDITY_2";
const co2 = "CO2_PPM";

const sharedReadings = ["temperature", "humidity", "pressure", "rssi", "measurementSequenceNumber"];
function allFields(modelReadings) {
    const supported = new Set([...sharedReadings, ...modelReadings]);
    return ORDERED_VISIBILITY_CODES.filter(code => supported.has(visibilityFromCloudToWeb(code)[0]));
}

// The first field becomes the card's main reading and default graph.
// Only select fields supported by that sensor's packet format.
// Profile numbers identify saved sensors and their generated history.
export const DEMO_SENSORS = [
    { profile: 0, name: "Living room", air: true, fields: ["AQI_INDEX", co2, temperature, humidity], range: [16, 28],
        picture: "/demo/backgrounds/living-room.webp",
        description: "Everyday comfort and air quality, with evening occupancy and cooking nearby." },
    { profile: 1, name: "Bedroom", fields: [temperature, humidity], range: [15, 25],
        picture: "/demo/backgrounds/bedroom.webp",
        description: "Overnight comfort and the effect of opening the window in the morning." },
    { profile: 2, name: "Garden", fields: [temperature, humidity, "PRESSURE_1"], range: [-5, 30],
        picture: "/demo/backgrounds/garden.webp",
        description: "Outdoor weather, passing rain showers and changing air pressure." },
    { profile: 3, name: "Refrigerator", fields: [temperature], range: [0, 5],
        picture: "/demo/backgrounds/refrigerator.webp",
        description: "Compressor cycles and short warm-ups when the door opens." },
    { profile: 5, name: "Freezer", fields: [temperature], range: [-25, -15],
        picture: "/demo/backgrounds/freezer.webp",
        description: "Frozen storage with compressor cycling and occasional defrost periods." },
    { profile: 6, name: "Greenhouse", fields: [temperature, humidity, dewPoint], range: [5, 35],
        picture: "/demo/backgrounds/greenhouse.webp",
        description: "Solar warming, watering and ventilation around growing plants." },
    { profile: 7, name: "Wine cellar", fields: [temperature, humidity], range: [10, 16],
        picture: "/demo/backgrounds/wine-cellar.webp",
        description: "Slow temperature drift and humidity in a sheltered storage space." },
    { profile: 8, name: "Bathroom", fields: [humidity, temperature, dewPoint], range: [16, 30],
        picture: "/demo/backgrounds/bathroom.webp",
        description: "Shower humidity spikes followed by extractor-fan drying." },
    { profile: 9, name: "Laundry room", fields: [humidity, "HUMIDITY_1", temperature], range: [15, 30],
        picture: "/demo/backgrounds/laundry-room.webp",
        description: "Moisture from drying laundry and its gradual removal by ventilation." },
    { profile: 10, name: "Home office", air: true, fields: [co2, temperature, humidity], range: [16, 28],
        picture: "/demo/backgrounds/home-office.webp",
        description: "Workday CO2 buildup and ventilation from opening the window." },
    { profile: 11, name: "Nursery", air: true, fields: [temperature, humidity, co2], range: [16, 27],
        picture: "/demo/backgrounds/nursery.webp",
        description: "Room comfort, overnight occupancy and short periods of activity." },
    { profile: 12, name: "Kitchen", air: true, fields: ["PM25_MGM3", "VOC_INDEX", co2, temperature], range: [16, 30],
        picture: "/demo/backgrounds/kitchen.webp",
        description: "Cooking particles and VOC peaks that clear after the extractor runs." },
    { profile: 13, name: "Garage", fields: [temperature, humidity], range: [-5, 30],
        picture: "/demo/backgrounds/garage.webp",
        description: "An unheated space that responds to outdoor weather and door openings." },
    { profile: 14, name: "Attic", fields: [temperature, dewPoint, humidity], range: [-5, 40],
        picture: "/demo/backgrounds/attic.webp",
        description: "Roof-space heating in sunlight and humidity changes as it cools." },
    { profile: 15, name: "Basement", fields: [humidity, dewPoint, temperature], range: [5, 25],
        picture: "/demo/backgrounds/basement.webp",
        description: "Slow moisture changes and intermittent dehumidifier operation." },
    { profile: 16, name: "Server cabinet", fields: [temperature], range: [15, 35],
        picture: "/demo/backgrounds/server-cabinet.webp",
        description: "Equipment heat under changing workloads and cooling-fan response." },
    { profile: 17, name: "Music room", fields: [humidity, temperature], range: [16, 27],
        picture: "/demo/backgrounds/music-room.webp",
        description: "A stable storage environment with small humidifier cycles." },
    { profile: 18, name: "Workshop", air: true, fields: ["PM25_MGM3", "VOC_INDEX", temperature], range: [10, 30],
        picture: "/demo/backgrounds/workshop.webp",
        description: "Dust and VOC peaks during projects, followed by air clearing." },
    { profile: 19, name: "Meeting room", air: true, fields: [co2, temperature, humidity], range: [16, 28],
        picture: "/demo/backgrounds/meeting-room.webp",
        description: "CO2 buildup during meetings and recovery between bookings." },
    { profile: 22, name: "Warehouse storage", fields: [temperature, humidity], range: [14, 24],
        picture: "/demo/backgrounds/warehouse-storage.webp",
        description: "Temperature and humidity in dry storage as loading doors open for deliveries." },
    { profile: 20, name: "RuuviTag", dashboardOrder: 1, range: [16, 28],
        picture: "/demo/backgrounds/ruuvitag.webp",
        fields: allFields(["movementCounter", "battery", "accelerationX", "accelerationY", "accelerationZ"]),
        description: "Indoor conditions, movement, battery voltage and signal strength." },
    { profile: 21, name: "Ruuvi Air", dashboardOrder: 2, air: true, range: [16, 28],
        picture: "/demo/backgrounds/ruuvi-air.webp",
        fields: allFields(["aqi", "co2", "pm10", "pm25", "pm40", "pm100", "voc", "nox"]),
        description: "Indoor air quality, temperature, humidity and pressure throughout the day." },
];

export const demoProfiles = new Map(DEMO_SENSORS.map(preset => [preset.profile, preset]));

export function demoDisplaySettings(preset) {
    return {
        defaultDisplayOrder: "false",
        displayOrder: JSON.stringify(preset.fields),
    };
}
