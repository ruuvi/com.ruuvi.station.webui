# Ruuvi Station Web UI

Source code for [station.ruuvi.com](https://station.ruuvi.com), the web application for managing [Ruuvi sensors](https://ruuvi.com) in Ruuvi Cloud.

Built with [React](https://react.dev) and [Vite](https://vite.dev). Translations come from the [station.localization](https://github.com/ruuvi/station.localization) submodule.

## Development

Requires [Node.js](https://nodejs.org) and [pnpm](https://pnpm.io).

```bash
pnpm install
pnpm start
```

The development server runs at http://localhost:5173. Sign in with your Ruuvi Cloud account.

Visit `/demo` to explore Ruuvi Cloud Business Starter without an account or Ruuvi Cloud connection. The dashboard opens with Image + history cards for 22 sample sensors. Warehouse storage tracks temperature and humidity during deliveries. The last two cards, RuuviTag and Ruuvi Air, show all of their available measurements.

Each sample has three years of locally generated history, with one-minute readings for the latest 24 hours and 15-minute readings for earlier days. Outdoor temperatures follow the seasons, with distinct weather from year to year. Heated rooms and cold storage respond more gradually, and office occupancy and warehouse deliveries follow a working week. The outdoor baseline uses [Helsinki's long-term monthly temperatures](https://www.hel.fi/static/kanslia/Kaupunkitieto/25_06_13_Helsinki_facts_and_figures_2025.pdf#page=6).

Graphs, comparisons, exports, units, alerts, sensor edits, and simulated sharing use the normal application screens. No demo changes or emails are sent to Ruuvi Cloud.

Demo changes are stored separately in the current tab's session storage and survive reloads. **Reset demo** restores the samples. **Shop** opens [ruuvi.com](https://ruuvi.com) in a new tab. Account deletion and plan activation are unavailable in the demo.

The build includes `build/demo/index.html` for static hosting at `/demo/`. As with the rest of the app, configure your static host to serve `index.html` for client-side deep links such as `/demo/compare` or `/demo/D0:DE:00:00:00:01`.

## License

Licensed under the [BSD 3-Clause License](LICENSE). Copyright © Ruuvi Innovations Ltd.
