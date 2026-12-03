# SmartNav phone app

The participant's app for SmartNav events. It downloads a course from a club's SmartNav server, records the GPS track while the phone is in a pocket, beeps at each control, and uploads the run for scoring. Participants always navigate with the paper map; the app shows no map on course.

Built with React Native and [Expo](https://expo.dev) (SDK 58), so one codebase serves Android and iPhone. Android comes first.

## What it does

- **Club servers.** Each club runs its own SmartNav server at its own address. Add a club by entering its address or scanning its QR code (on its results website), and the app tests the connection: the server answers, it is a SmartNav server, the address it gives phones for uploads is reachable from outside the club's network, the phone's clock is right, and how many events are open. Joining an event adds its club automatically.
- **Join an event** by scanning the QR code on the paper map, which opens a `smartnav://join?server=…&event=…` link, or by typing the club's server address and picking from its open events. The course is saved on the phone, so no signal is needed on course.
- **Your profile** (name, club, year of birth and permission to publish) is set up once on the phone and goes with every run. No event can be loaded until it is complete. If an event asks for any other details, they are asked for on the event's page.
- **Start** happens automatically on reaching the start circle, or with a big START button for tap starts and mass starts. If the GPS doesn't pick up the start, there is a "Start now by hand" fallback.
- **On course**: the phone beeps and vibrates at each control (MapRun-style punch radius, same for the whole course), shows the elapsed time and the time left on score courses, and sounds the time-limit alerts. Recording carries on with the screen off: on Android it runs as a foreground service with a "SmartNav is recording your run" notification.
- **Start anywhere** courses start on reaching any control. That control becomes the runner's start and finish, and the start site counts as that control.
- **Ordered courses** punch the next control, or the one after it if the GPS missed one, so the rest of the course still beeps.
- **Finish** happens automatically on reaching the finish once enough of the course is done, or with FINISH for tap finishes. "Finish by hand" and "Abandon" need a press-and-hold so they can't happen by accident in a pocket. After the finish there are 30 seconds to **resume** if the runner only passed close to the finish.
- **Upload** happens automatically. The run is saved on the phone first and kept until the server accepts it, with retries after 30 s, 2 min, 10 min and then hourly, and again whenever the app opens. The scored result is shown as soon as the server has it.
- **Results** for the event are listed in the app, with each runner's controls in the order visited. Missed controls are not shown. Tapping a name opens that run's track on the club's results website, and there is a button to compare tracks on the map.
- **Practice run**: plays a pretend run through the course at 20 times real speed, so people can hear the beeps and see how it works at home. Practice runs are not uploaded unless you choose to (for testing), because an uploaded practice run would count as the person's first run.

A run survives the app being closed or the phone killing it: the run state and track are saved after every GPS fix, and recording resumes when the app reopens.

## Installing the test version on an Android phone

The APK is built on GitHub whenever `app/` changes.

1. On GitHub, open the repository's **Actions** tab, then the latest **Android APK** run (or click **Run workflow** to start one). A build takes about 15 minutes.
2. At the bottom of the finished run, under **Artifacts**, download **SmartNav-android-apk**. This is a zip file; inside it is `SmartNav-<version>-build<n>.apk`.
3. Copy the APK to the phone (email it to yourself, or use Google Drive or a USB cable) and open it. Android will ask you to allow installing apps from that source; allow it for this install.
4. Open SmartNav and allow location access **While using the app**. The app does not need "Allow all the time".

Later builds install over the top of earlier ones and keep the phone's saved events and runs.

### Getting reliable recording

Some phones, Samsung in particular, stop background apps to save battery. Before a real run, set SmartNav's battery usage to **Unrestricted** in Settings → Apps → SmartNav → Battery. Keep the phone in a pocket rather than a bag for the best GPS.

## Testing

1. **Practice run.** On an event's page, tap **Practice run (pretend GPS)**. You should hear the rising start beep, a beep at each control, and the triple beep at the finish.
2. **Real run on a test event.** Make a short event on the server with three controls near home and a 15–20 m punch radius. Print the QR code, scan it, and walk the course with the phone in your pocket.
3. **Check the server.** The run appears in the event results with the controls the server confirmed from the track. Organiser review works the same as for any run.

Developer checks:

```
cd app
npm install
npm test             # unit tests for punching, timing, uploads and links
npm run typecheck
npx expo lint
SMARTNAV_TEST_SERVER=http://127.0.0.1:8000 npx vitest run --config scripts/e2e.config.mts
```

The last command runs a simulated run of every open event on a running server through the app's own code, uploads it, and checks it is scored. `smartnav demo` creates suitable events.

## Building it yourself

A development build lets you change the app and see it on a phone connected by USB. It needs Node.js 22 and Android Studio (for the Android SDK).

```
cd app
npm install
npx expo run:android
```

The `android/` folder is generated from `app.json` by `npx expo prebuild` and is not kept in git. Change settings in `app.json`, not in `android/`.

## iPhone

The same code builds for iPhone. Apple requires an Apple Developer account (about US$99 a year) before the app can be installed on iPhones, even for testing. Without a Mac, the iPhone build is made with Expo's cloud build service:

```
npx eas-cli@latest build --platform ios --profile preview
```

Apple's review will ask why the app uses location in the background. The answer: it records the participant's GPS track during a run while the phone is in their pocket, so it can beep at controls and send the result to the club.

## Publishing to the Play Store

A Google Play developer account costs US$25 once. Build an app bundle with `npx eas-cli@latest build --platform android --profile production`, or add a signing key to the GitHub workflow. The Play listing must explain the foreground location service; the app does not request background location.

## How the code is organised

| Path | Contents |
| --- | --- |
| `src/core/` | Plain TypeScript with no phone code, unit tested: contract types, link parsing, the run engine (start, punching, finish, alerts), submission building, the API client, the practice-run simulator |
| `src/services/` | Phone code: GPS recording task, beeps, saved data, uploads with retry |
| `src/app/` | Screens (Expo Router): home, profile, club servers, server test, scan, find event, join, event, run, result, results |
| `assets/sounds/` | Beeps, generated by `npm run sounds` |
| `scripts/` | Sound generator and the end-to-end test |

The app follows the [app–server contract](../docs/contract-v1.md). It ignores unknown fields, so the server can add fields without an app release.
