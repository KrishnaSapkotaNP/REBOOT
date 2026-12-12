# REBOOT relief intake and coordination

## Prepare Supabase

Run `database/schema.sql` in the project SQL Editor. Create sign-in users in Supabase Auth and use their UUIDs to grant staff access. A coordinator can read the intake queue and assign a request. A volunteer can see assigned requests and reports they submitted.

```sql
insert into public.relief_staff (user_id, role, display_name)
values ('COORDINATOR_AUTH_USER_UUID', 'coordinator', 'Duty coordinator'),
       ('VOLUNTEER_AUTH_USER_UUID', 'volunteer', 'Field volunteer');
```

Copy `backend/.env.example` to `backend/.env` and configure the Supabase URL, publishable key and server-only service role key. Copy `dashboard/.env.example` to `dashboard/.env` and set its URL and publishable key. The backend uses the signed-in account and staff table to authorize access. Keep the service role key and voice credentials on the backend.

Run `npm ci` and `npm start` in `backend`. In `dashboard`, run `npm ci` and `npm run dev` for local development. The dashboard proxies its API to backend port 3001. For deployment, run `npm run build` in `dashboard` and deploy its `dist` beside the backend so both are available at the same HTTPS origin.

## Connect the Exotel-managed VoiceBot

The managed VoiceBot handles the conversation. REBOOT receives the confirmed structured request over HTTPS and saves it in the existing `relief_requests` table. This integration uses Exotel credentials and a REBOOT tool secret. The managed routes can run without `OPENAI_API_KEY`.

1. Deploy the backend to a public HTTPS origin and set `EXOTEL_MANAGED_TOOL_SECRET` in its environment. Use a separate random secret of at least 32 characters. For a new deployment you can generate one with `node -e "console.log(require('node:crypto').randomBytes(32).toString('hex'))"`. Copy it directly into your environment and the Exotel configuration.
2. In the managed agent, open **Configure → Webhooks** and add a **Session Start** webhook for `https://YOUR_HOST/api/voice/exotel/session-start`. Use Bearer authentication with the same secret. The webhook provides the Exotel call ID and optional caller number as session constants. It uses the VoiceBot session ID if the call ID is unavailable.
3. In **Integrations → Tools**, create a POST tool called `record_reboot_relief`, with base domain `https://YOUR_HOST` and path `/api/voice/exotel/relief`. Add headers `Content-Type: application/json` and `Authorization: Bearer YOUR_TOOL_SECRET`. Define the JSON body parameters below, test the integration, activate it, and add it to the managed agent workflow.
4. Add the instructions below to the agent and save and roll out. Test it in the Exotel console using fictional details first. Assign the managed agent to your inbound number through the calling flow available in your Exotel account. Then place an inbound test call and check the coordinator queue. A tool test with a valid body writes a report, so use your demo environment for tests.

| Body parameter | Type | Agent value |
|---|---|---|
| `call_id` | String, required | Dynamic variable `reboot_call_id` from Session Start |
| `caller_phone` | String, optional | Dynamic variable `reboot_caller_phone` from Session Start |
| `category` | String, required | Extract one of `medical`, `fire`, `flood`, `trapped`, `shelter`, `food`, `other` |
| `location_text` | String, required | Caller-confirmed location or landmark, up to 300 characters |
| `details` | String, required | Factual summary of the needed help, up to 600 characters |
| `confirmed` | Boolean, required | Set to true only after the caller confirms the read-back |

Agent instructions:

> Introduce yourself as REBOOT's automated relief intake assistant. Ask what help is needed and where. Use the caller's language when possible and ask one short question at a time. Read back the location and the help requested. After the caller confirms, call record_reboot_relief. Use the current call ID from the session variable. Summarize only the facts. If the tool returns recorded: true, tell the caller the report is recorded for a coordinator. If it fails, say that it could not be saved and offer the configured human handoff. Never say a volunteer has been assigned or help is on its way based on intake alone.

A successful response includes `recorded: true`, `request_id`, and `status`. Retrying with the same call ID returns the existing report. The coordinator still chooses a volunteer.

Set `EXPO_PUBLIC_HELPLINE_NUMBER` in `mobile/.env` to the assigned Exotel number and `EXPO_PUBLIC_RELIEF_API_URL` to the dashboard's HTTPS origin. Restart Metro to load new environment values. The development APK can receive the JS update.

[Exotel managed tools](https://docs.exotel.com/intelligent-voice-agents/connect-your-agent-to-your-systems-with-tools) · [Session Start and call variables](https://docs.exotel.com/intelligent-voice-agents/send-call-events-to-your-systems)

## Alternative external voice agent

For an Exotel AgentStream flow that uses an external OpenAI Realtime agent, set `EXOTEL_VOICE_USER`, `EXOTEL_VOICE_PASSWORD`, `EXOTEL_ACCOUNT_SID`, and `OPENAI_API_KEY` on the backend. Point the Voicebot Applet to `wss://VOICE_USER:VOICE_PASSWORD@YOUR_HOST/voice/exotel` at 8 kHz. This WebSocket path is independent of managed VoiceBot's HTTP tools.

## Dispatch and recovery

A volunteer explicitly shares their position from the staff dashboard. A coordinator can add confirmed coordinates to a phone or proxy report and open **Find nearby volunteers**. Distances are straight-line estimates based on volunteer fixes submitted within the last 15 minutes. Requests with only a landmark and volunteers without a recent fix stay assignable, with distance shown as unavailable.

**Send assignment** adds the request to the selected volunteer's dashboard. The open dashboard polls every 10 seconds. The volunteer can mark **Start helping** and then **Mark resolved**. This prototype does not send a text or background push notification.

In REBOOT mobile, **Local volunteer proxy** queues a short report for someone else through the offline SOS mesh. Enter the person's location as a landmark. A signed-in staff volunteer who receives it can choose **Forward proxy report to relief desk** once online. Multiple retries of the same packet do not create multiple requests. The offline acknowledgment still works when the desk is unavailable.

## HTTP API

All routes below use `/api/relief` and require a Supabase bearer access token belonging to a registered staff account.

| Method and route | Behavior |
|---|---|
| `GET /me` | Staff identity and role |
| `GET /requests` | Intake queue for coordinators, assigned and self-reported items for volunteers |
| `POST /requests` | File a proxy request using client UUID `id`, `category`, `location_text`, and `details` |
| `PUT /location` | Volunteer shares `latitude`, `longitude`, and `accuracy` |
| `PATCH /requests/:id/location` | Coordinator sets a confirmed pin on an unassigned report |
| `GET /requests/:id/volunteers` | Coordinator sees candidates sorted by estimated distance |
| `PATCH /requests/:id/assign` | Coordinator assigns an unassigned request using `volunteer_id` |
| `PATCH /requests/:id/status` | Assigned volunteer advances to `in_progress` or `resolved` |

Exotel and Realtime integration references are available in the [Exotel Voicebot applet guide](https://support.exotel.com/support/solutions/articles/3000108630-working-with-the-stream-and-voicebot-applet) and [OpenAI Realtime conversation guide](https://developers.openai.com/api/docs/guides/realtime-conversations).

## Livelihood recovery

Run `database/livelihood.sql` after the base schema. Signed-in app users open **Relief & recovery → Get back to work** to request a tool or supplies and track their own requests. In the web desk, coordinators open **Livelihood requests**, verify the request, and mark it dispatched when the supplies are sent.

The app uses `GET` and `POST /api/relief/livelihood/requests`. A submission contains a client UUID `id`, `occupation`, `item`, `location_text`, and `details`. Retrying the same submission returns the original request. The coordinator uses `GET /api/relief/livelihood/queue` and `PATCH /api/relief/livelihood/queue/:owner/:id/status`. The server enforces `submitted → verified → dispatched`. Both clients need an internet connection to sync these requests.
