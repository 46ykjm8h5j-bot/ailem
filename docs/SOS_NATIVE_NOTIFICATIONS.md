# Family SOS notification design

Task 004 · Design only · No native registration, delivery, background execution or silent-mode override has been verified.

## What the web client can say

- A successful trigger response means the authenticated transaction committed. It records the event, rate limit, alert, recipient rows and audit together. The recipient count measures eligible members, not devices reached. If zero, show a clear warning and keep the emergency call option accessible.
- The in-app banner requires an active app, network and authorized listener. Opening an alert or marking an inbox item read is not acknowledgment.
- An acknowledgment is the recipient's deliberate action, recorded once for that active event. Ignore pending local writes. Acknowledgment does not prove anyone has arrived or called emergency services.
- The sender can cancel a false alarm or resolve as safe. A listed owner or eligible assigned guardian can resolve within the current policy. Terminal events must stop new alerts. Never represent the family service as emergency dispatch.
- Practice stays in local component state. No alert, notification, emergency call, rate-limit use or receipt. Discreet sending omits the note and uses a small confirmation on the sender's device. The activation hold may vibrate if supported. Discreet mode must not suppress an authorized recipient's alert.

## Proposed transport and trust boundary

1. Add authenticated registration of installations under the signed-in user, outside family-readable collections. Store revocable installation ID, platform, push token, authorization capabilities and refresh time. Never put tokens or alert contents in analytics or logs. Revoke on logout, removal or token invalidation.
2. A trusted Firebase backend observes committed active events and creates one idempotent outbox job per event, revision and installation. Clients may not enqueue jobs. Re-read membership, sender role, current assignment, recipient list, recipient row and event status before dispatch and retries. Ignore practice and reject nonrecipients even if a client supplies a forged list. Use a short expiry, for example 60 seconds, bounded retries and a terminal-state check. Never resend a stale emergency as new.
3. Send an opaque reference and generic localized copy through FCM and APNs. Exclude names, note, health information and coordinates on the lock screen. Resolve details only after authenticated access checks. Treat an adult location attached to an SOS as a point-in-time disclosure. Do not embed youth coordinates or bypass live consent.
4. Record server acceptance, queued, push-provider acceptance, optional authenticated device receipt, and deliberate human acknowledgment as different events. A provider ID alone does not demonstrate delivery. Device receipt does not prove a sound played. Unknown stays unknown. See [FCM message lifetime and acceptance](https://firebase.google.com/docs/cloud-messaging/customize-messages/setting-message-lifespan).
5. Cancel or resolve with a higher event revision. Invalidate queued jobs, propagate cancellation, remove notifications by event identifier when the OS permits, and discard late active messages. Offline devices may still show an outdated notification. Recheck state before accepting an acknowledgment or displaying details.

## Sound and permission plan

Use an original short three-pulse rising alert with a distinct haptic pattern and a visible high-contrast family SOS label. Provide a clearly labeled local sound test, volume guidance and an accessible visual alternative. Avoid siren imitation or repeated alarms after resolution. Do not alter system volume.

- **iOS.** Request the [Apple Critical Alerts entitlement](https://developer.apple.com/documentation/usernotifications/unauthorizationoptions/criticalalert) with a documented safety use case. Only a signed entitled build with user authorization may request a critical sound. Register a bundled sound and use an appropriate APNs alert payload. Fall back to ordinary authorized notifications if approval or permission is absent. Do not promise an override.
- **Android.** Create a stable, dedicated high-importance family SOS channel with a bundled sound, vibration and a route to channel settings. Keep it separate from chat and check-ins. Request [notification permission](https://developer.android.com/develop/ui/views/notifications/notification-permission) when applicable. Respect user choices, Do Not Disturb and OEM restrictions. [Channel settings](https://developer.android.com/develop/ui/views/notifications/channels) stay under user control. Do not assume high priority implies audio or bypass.

## Release gate

Use synthetic accounts on physical iPhones and multiple Android vendors. Test foreground, background, terminated app, force-stop, locked screen, focus modes, silent switch, Bluetooth, battery saver, network loss, delayed push, permission denial, token rotation, duplicate messages, simultaneous cancellation, multiple devices and revoked membership. Measure provider acceptance, observed display, audible result and acknowledgment separately. Require verified signing, entitlements, permission UX and physical evidence before making any delivery or silent-mode claims. No production configuration is part of this task.
