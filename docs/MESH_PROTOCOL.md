# REBOOT mesh prototype

## Account and location

Copy `mobile/.env.example` to `mobile/.env` and set the Supabase project URL and publishable key. Enable email and password sign-in in the Supabase project. Registration and the first sign-in require internet access. Sign-in is optional. On first launch, select **Do later** to open every service currently in the app. The device remembers that choice. Use **Sign in or create an account** from the main screen whenever you want an account. The app stores sessions in SecureStore and restores them on later launches. Guest SOS entries are stored on the device and remain visible after signing in. Account SOS entries stay separate, and signing out returns to the guest view.

**Use my location** requests foreground location and asks the phone's reverse geocoder for the country, state, and district. The hazard card covers India. The history lookup is bundled in the APK, while the device geocoder may need internet access. Raw coordinates from this check stay in app memory unless the user chooses to share a location.

History comes from [GDIS v1.00, Rosvold and Buhaug, 2021](https://doi.org/10.7927/zz3b-8y61), downloaded from the [authors' replication archive](https://www.prio.org/publications/12638). The app data filters the archive CSV to `iso3 = IND`, groups it by `adm1` or `adm1` and `adm2`, then by `disastertype`, and counts distinct `disasterno` values. It covers 34 historical state or territory entries and 479 historical district entries from 1960 through 2018. The UI shows a category when at least two events of that type were recorded. It checks the named district when the geocoder and dataset match, then falls back to the state if a district match is unavailable. Historical place names and boundaries affect coverage. These counts describe historical events assigned to the selected district or state. They do not indicate a current alert or classify the user's property or district.

## Send and receive emergency messages

The sender selects **Send message**, chooses an emergency, enters up to 300 Unicode characters, and selects **Send over offline mesh**. The message is saved to the phone's outbox before transmission starts. The sender can include coordinates, horizontal accuracy, and the fix time. If no fix is available, the text can still be queued without coordinates.

Other REBOOT phones can carry the message as they encounter each other. They run nearby relay in the app, hold the message in SQLite, and forward it on peer connection. The relay retries while connected. Android Google Nearby Connections in cluster mode can use Bluetooth and Wi-Fi without internet. Every phone on a route needs the updated app for version 2 messages.

A volunteer selects **Open volunteer inbox** and sees incoming messages. **Acknowledge receipt** creates a separate relay packet. The sender's outbox shows **Volunteer acknowledgment received** after that packet returns through the mesh. The acknowledgment records a volunteer inbox action. The prototype uses a self-selected volunteer role and unauthenticated packets. It has no emergency-dispatch integration.

## Wire format

- Version 1 SOS packets use the same UUID, millisecond timestamp, message, hop count, and optional position as older releases. The app accepts the old 120 UTF-16 code-unit limit.
- Version 2 SOS packets add a required emergency category and accept at most 300 Unicode code points. The categories are `medical`, `fire`, `flood`, `trapped`, and `other`. See the [SOS schema](../shared/sos-packet.schema.json).
- A volunteer acknowledgment contains `type: reboot-receipt`, `version: 2`, `sosId`, `createdAt`, and `hops`. Phones deduplicate acknowledgments by SOS ID and keep the shortest seen route.
- SOS and acknowledgment packets each expire for forwarding one hour after creation and can travel up to five hops. Sender and receiver use separate hop counters for the two directions. An acknowledgment may return over a different path.
- `reboot-position` messages share a one-time position with directly connected peers. These reports stay in memory and disappear from the device list after 90 seconds or disconnection. Distance is estimated from the reported coordinates when both fixes are recent.

## Three-phone offline test

Build the Android APK with `npx eas-cli build --platform android --profile preview` from `mobile` after installing dependencies. This APK includes the JavaScript bundle and can launch without Metro.

1. Install the updated APK on sender A, relay B, and volunteer C. Turn off mobile data and disconnect from internet-providing Wi-Fi. Keep Bluetooth, the Wi-Fi radio, and location services enabled.
2. Open REBOOT without signing in. Keep C out of range. On A, queue an emergency message and optionally include GPS. Start nearby relay on B and let it connect to A.
3. Move B away from A, then bring it into range of C. On C, select **Open volunteer inbox**. Verify the category, message, and any coordinates. Select **Acknowledge receipt**.
4. Bring B back into range of A and check A's sent-message status. Restart B between contacts to confirm its queue persists. Start nearby relay again after restarting B.

**Simulate two-hop relay** checks the same forwarding and acknowledgment logic in memory on one phone.
