# Training

A workout tracker for the gym that works offline. Log your sets, see your progress, get a suggested
weight for today and a draft of your next workout. Exercise names and the interface are available
in English, German and Russian.

## Privacy

There is no account and no server. Your workouts stay in your browser's storage on your device, and
the app sends them nowhere. That also means your device holds the only copy, so make a backup from
Settings now and then. A backup is one file you can keep in Files or iCloud Drive.

This repository contains only the app and a general exercise catalogue. It never contains anyone's
workouts or chat exports.

## Exercise pictures

The pictures of machines come from [Wikimedia Commons](https://commons.wikimedia.org) and keep their
own free licences (CC BY and CC BY-SA), not this repository's. They are resized for the app. Each
exercise page credits its author and links the licence and the original;
[src/lib/catalog/photos.ts](src/lib/catalog/photos.ts) lists them all.

## Food values

The protein values of the built-in foods come from Max Rubner-Institut (2025):
Bundeslebensmittelschlüssel (BLS), Version 4.0 — Deutsche Nährstoffdatenbank. Karlsruhe.
DOI: [10.25826/Data20251217-134202-0](https://doi.org/10.25826/Data20251217-134202-0), under
[CC BY 4.0](https://creativecommons.org/licenses/by/4.0/), not this repository's licence. The app
holds an excerpt: protein per 100 g for about 250 everyday foods, rounded to 0.1 g, with shortened and
translated names and its own portion estimates. [src/lib/catalog/foods.ts](src/lib/catalog/foods.ts)
lists each food's BLS code. The add sheet and Settings credit the source.

## Install on iPhone

1. Open the app's page in Safari.
2. Tap Share.
3. Tap Add to Home Screen.

After that it opens like a normal app and works without a connection.

## Import your history

Settings → Import history adds workouts from a JSON file, on your device; the format is in
[docs/import-format.md](docs/import-format.md). Nothing is uploaded.

## Run it locally

```bash
npm install
```

```bash
npm run dev
```

Other commands: `npm test`, `npm run check`, `npm run build`.

## License

Apache-2.0. The Nunito font is under the SIL Open Font License (public/fonts/OFL-Nunito.txt).
