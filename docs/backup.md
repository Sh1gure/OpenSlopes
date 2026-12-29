# Import, backup and recovery

For a move to a new phone, start with a **Protected backup**. Use **Private backup & account** if you also want selected days and places to sync between devices. The two options work independently. Neither transfers your identity or sharing permissions.

## Make a portable backup

1. Finish and save any active recording. A paused or unsaved day stays in the recorder's local recovery journal.
2. Open **Settings → Protected backup**, or open a day and choose **Day options → Back up this day**. Leave password protection on. Enter and repeat a passphrase of at least ten characters. Use a unique passphrase and keep it separately. The app cannot recover it.
3. Save the `.private.json` file. For a large collection the app creates numbered parts with the same passphrase. Save each part into the same folder and check the file before advancing. **Save again** repeats the current part if the device picker was cancelled. Keep going through **Final file**. Do not mix parts from different exports.
4. Before deleting an old installation, import the file or all parts into the new one. Check your day count, a favorite, notes and a route. Reopen the app to verify that the data persisted.

A single-day file includes that day's times, sport, notes, labels, adjustments and recorded GPS points. **A reversible drive trim keeps the original points in your backup.** GPX and KMZ exports omit the trimmed tail. A full backup also contains your own map library, personal plans, favorites, units, sport, season start, pass values and selected display and recording preferences. Downloaded packs, received copies, contacts, trip membership, health readings, private keys, live locations, access tokens and grants stay out. There is no separate passcode on the local logbook.

**Export backup** produces readable JSON. **Export server copy** does too. Protect these files as you would your exact GPS history. For protected files the [archive implementation](../web/app/encrypted.js) uses Web Crypto, a fresh salt and IV, PBKDF2-HMAC-SHA-256 and AES-256-GCM. This requires a compatible secure browser context or a phone app. The passphrase check validates a file when you open it. Files may also be copied or lost outside the app.

## Import recordings

Open the import button or **Settings → Import recordings**. Choose the files, type the passphrase if requested and review the result. See the [Czech preview at Klínovec](screens/klinovec/klinovec-cs-import.png) for an example with simulated tracks. The app reads files locally. If automatic backup of new days or summary sharing is already on, imported days are subject to those choices after saving.

| File | What to expect |
| --- | --- |
| Timed GPX | One recording per file. Track points require coordinates and time. A track's name, description and recognized activity type can supply starting values. Track segments and long time gaps remain separate. Use a timed GPX export from a watch or another app. |
| Ski Tracks `.skiz` | A ZIP with `Nodes.csv` and optional `Track.xml`. Reads Unix time, coordinates and available heights and speeds. The preview recognizes supported equipment, name, description and offset fields. |
| Slopes `.slopes` | One ZIP recording with `GPS.csv` or `RawGPS.csv` and optional `Metadata.xml`. Reads known title, note, equipment and UTC offset fields. A run or lift tag is applied when it overlaps more than 55% of the recalculated section. |
| OpenSlopes JSON | An ordinary or protected backup. Previously saved days remain unchanged. You can merge your own routes, places and plans and restore supported preferences independently. Existing map and trip IDs are retained. |
| GPX without times, KML or GeoJSON | Use **Map library → Import files** for geographic features. A map route does not create a recorded ski day. |
| KMZ | Export a recorded day for a globe viewer. The KML path uses a separate line per uninterrupted section. A section missing elevation follows the ground. |

Each review page shows up to 16 records. Expand **Review details** to adjust title, date, equipment, resort or notes, or skip a row. If a location lacks metadata, the app tries local map matching. Search `Klinovec` and select **Klínovec** to apply that resort. Check dates near midnight, the first point and any terrain-derived elevations. Press **Add to logbook** to commit. Days, GPS tracks and selected collections are written in one database transaction. Display preferences are applied after that commit.

- A matching day ID or the same starting instant for two GPS recordings counts as a duplicate. Manual days use their ID. Decide which version to keep before importing files from multiple trackers.
- The preview reports failed files and invalid rows. The app recalculates statistics. Photos, health streams, proprietary segments and unsupported metadata are omitted. For older databases or unrecognized export variants, use timed GPX. The ZIP readers use documented examples from the community [SKIZ reader](https://gist.github.com/laramiel/c48d05463ff02bdb77b1e0da2c51568c) and [GPX and Slopes converter](https://github.com/alexbelgium/gpx_to_skiz). No export from a personal account was used to test these layouts.
- Select up to 250 files, 125 MiB total, 100 MiB per file, 20,000 days and 1,200,000 fixes per batch. A recorded day can hold up to 180,000 fixes. Select separately protected libraries one at a time. When importing parts separately the app shows a partial-set message for each selection. Any order works. Keep all files until the restored item counts match.
- A recurring **Incorrect password** or integrity warning can also indicate a changed or truncated file. Keep the original and try another copy. Never paste an account recovery code into a file passphrase field.

## Optional account and device sync

Use an operator you trust. The [self-hosted service](../relay/README.md) can run separately from the group relay. It has no automatic account linking to an OS1 ID.

1. Choose **Settings → Private backup & account** and supply the invitation for a server with backup enabled. Confirm the hostname. Register an email and a unique password of at least 15 characters. An address is a sign-in name unless the host has email confirmation configured.
2. Save the **account recovery code**. It lets you reset the password. Using it replaces it. With an enabled mail service, an email code is another recovery option. A reset ends old sessions.
3. Select **Set up backup**. Save the **backup restore key** separately and confirm that you have it. This key is generated on your device. The host cannot recover it. A new password or recovery code cannot unlock an existing backup.
4. **Select days & places** offers independent choices for automatic sync, future additions, restoring items from other devices and removing the online copy after a local deletion. Choose the existing days or map items you want. New selections and automatic sync are off by default. With manual sync, choose **Sync now** to send your selection and check for changes.
5. On another device, sign in to the same server and choose **Unlock backup**. Enter the restore key. Use **Restore or remove** for individual items, or select automatic restore for new online items. A restored item joins the sync selection. Changes resume when the app is open and connected.

A temporary sign-in lasts up to 12 hours and does not persist through a reload. **Stay signed in** stores the session and non-exportable Web Crypto keys locally for up to 30 days. Only use it on a private device. Signing out clears that device's unlocked backup key, session and selection. Local days and places remain.

### Conflicts, removal and privacy

**Selected** counts the items enabled on this device. **Online** counts all items seen in the account at the last exchange, including ones from other devices. A recent exchange can be just a check for existing items. The app flags selected local items with no online copy. Before removing a local day, open **Restore or remove** and verify that the specific copy you need is present.

In the Klínovec transfer test, a disposable Android installation contained an unselected manual day and one six-run recording. Compare the [manual selection](screens/klinovec/klinovec-android-backup-before.png) with the [online copy after sync](screens/klinovec/klinovec-android-backup-after.png). The iPhone showed [one available day](screens/klinovec/klinovec-iphone-restore.png). After restoring and restarting, it could still open the [Klínovec track](screens/klinovec/klinovec-iphone-restored.png) and the [six descents](screens/klinovec/klinovec-iphone-restored-runs.png). The manual day stayed on Android.

Open **Review changes** when both copies changed, or when another device removed a previously synced item. Export both copies before choosing if you may want both. You can replace one copy, stop syncing that item or delete its online copy. The client checks revisions and local content before applying the decision. There is no remote version history to undo a replacement. Clearing a selection pauses sync and leaves the existing backup in place. A remote deletion requires review before it affects a different local copy.

**Account settings** includes changing the email or password, signing out other devices, replacing the recovery code and deleting the account. Account deletion removes online records on that server. It leaves local days, shared messages and any independent server backups alone. To end sharing, also remove the grant or contact in **Friends**.

The server receives the email and password over HTTPS. It stores a salted password verifier, recovery and session digests, encrypted records, opaque identifiers, sizes and revision counters. The [backup client](../web/app/locker.js) derives distinct keys for addresses and authenticated encryption from the restore key. Each selected day can include exact positions, time, notes and edits. The host can observe request timing and size. Host and device security still matter. No independent audit has been performed. See the [retention table](../relay/README.md) for quotas and the [verification record](verification.md) for the test scope.
