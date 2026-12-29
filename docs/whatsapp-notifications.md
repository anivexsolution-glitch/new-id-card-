# Parent WhatsApp Notifications (Meta WhatsApp Cloud API)

School admins control parent WhatsApp alerts from **Student Attendance → Settings**. The master switch defaults to **OFF**. Modes:

1. `present_only` — Present message only (Present or Late)
2. `absent_only` — Absent message only
3. `both` — Present/Late and Absent

Attendance marking stays instant. The browser calls the Netlify function after the Firestore attendance write succeeds. Duplicate scans do not send a second WhatsApp message for the same student, date, and notification type.

## Publish Firestore rules

This release updates `firestore.rules`. **Publish the updated rules in Firebase Console** (or deploy them to the named database in `firebase.json`) before turning the feature on. Without the rules update, schools cannot save WhatsApp settings or write delivery logs, and Super Admin cannot read the platform log.

## Netlify environment variables

Set these on the Netlify site (never in client code):

| Variable | Required | Purpose |
| --- | --- | --- |
| `WHATSAPP_TOKEN` | Yes, to send | Meta permanent or temporary access token |
| `WHATSAPP_PHONE_NUMBER_ID` | Yes, to send | Meta WhatsApp phone number ID |
| `WHATSAPP_TEMPLATE_PRESENT` | No | Present/Late template name. Default `attendance_present` |
| `WHATSAPP_TEMPLATE_ABSENT` | No | Absent template name. Default `attendance_absent` |
| `WHATSAPP_TEMPLATE_LANG` | No | Template language. Default `en` |
| `WHATSAPP_API_VERSION` | No | Graph API version. Default `v21.0` |
| `FIREBASE_API_KEY` | No | Optional override for Firebase ID token lookup |

If `WHATSAPP_TOKEN` or `WHATSAPP_PHONE_NUMBER_ID` is missing, the function returns `{ ok: false, status: "not_configured" }` and attendance marking continues.

## Meta templates

Approved attendance templates should accept five body parameters, in order:

1. Student name
2. Class
3. Status (`Present`, `Late`, or `Absent`)
4. Date/time
5. School name or sender label

Use **Send Test Message** with Meta's free test number. The test action sends the `hello_world` template.

## Super Admin dashboard

`/platform-admin` includes a WhatsApp Notifications section with platform totals, per-school ON/OFF and mode, and a filterable student message log.
