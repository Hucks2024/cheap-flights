# Cheap flights

A small web page that finds the cheapest weekend trips, including flying into one city, getting a bus or
hitchhiking to another, and flying home from there.

## Start it

1. Install [Node.js](https://nodejs.org) (version 20.3 or newer).
2. Download this repository (green **Code** button, then **Download ZIP**) and unzip it.
3. Double-click `start.bat` on Windows or `start.command` on a Mac. Or run `npm start` in the folder.
4. Open <http://localhost:3000>.

There is nothing else to install. It runs on your own computer, because a web page alone is not allowed to
read Ryanair's prices.

## Use it

- Choose where you fly from. Leave **Go to** empty to get suggestions, cheapest first.
- **Fly home to** can be a different airport from the one you left. Leave it empty to use the same ones.
- **Any weekend between** scans every weekend in a period. **My exact dates** checks one trip.
- The **range** slider sets how far apart the two cities can be, from 25 to 400 km. Moving it updates the results.
- Trips to countries you have not visited come first. Edit the list on the page; `data/visited.json` is the starting list.
- The two-city ideas further down are one-click searches.

## Where prices come from

| Source | Covers | Needs |
| --- | --- | --- |
| Ryanair fare finder | Ryanair, current prices | Nothing |
| Google Flights, through SerpApi | Most airlines, live, one trip at a time (two searches each) | Free key for 250 searches a month, under **Prices from other airlines** |
| Aviasales, through Travelpayouts | Many airlines, prices seen in the last few days; patchy, especially outside London | Free token, under **Prices from other airlines** |
| Google Flights and Skyscanner links | Everything else | A click, on each trip |

No free service covers every airline live, so check a trip with the Google Flights or Skyscanner link before
booking. Ryanair's fare finder is undocumented and could change or block automated use; keep this for personal use.

Prices are for one adult with a small under-seat bag. Only direct flights are used. Each Ryanair price is the
cheapest flight that day, so another time may cost more. Bus times are estimates. Fares are reused for 30
minutes; tick **Ignore saved prices** to refetch them.

**VPN:** the app uses your computer's connection, so switch your VPN on, tick **Ignore saved prices** and search
again to compare. Published tests found next to no difference on Ryanair.

## Phone page

`node scripts/build_phone.mjs 2027-02-01 2027-03-31` saves every fare for a period (about 1,300 price checks, 35
seconds) and writes `phone-page/`, a copy that works on any static web host without the server. Its prices are
as old as the last build.

## Host it

`render.yaml` sets the app up on [Render](https://render.com) as a free web service, so live searches work from a
phone. It asks you to choose a password. On the free plan the app sleeps when unused and takes about a minute to wake.
The app refuses to start on a public address without `APP_PASSWORD`.

## iPhone app

`ios/` is an iPhone app that carries the page inside it and contacts Ryanair directly, so searches are live with no
server. GitHub Actions builds it and runs a real search in the simulator. To send a build to TestFlight, add the
repository secrets `APPLE_TEAM_ID`, `ASC_KEY_ID`, `ASC_ISSUER_ID` and `ASC_KEY` (the text of the `.p8` file; the key
needs the Admin role), create an app in App Store Connect with bundle ID `com.hucks2024.cheapflights`, then change
the number in `ios/release.txt`.

## Development

`npm test` runs the tests against a fake fare server with invented prices. `scripts/build_airports.py` rebuilds
`data/airports.json`. Settings: `PORT`, `HOST`, `APP_PASSWORD`, `TRAVELPAYOUTS_TOKEN`.
