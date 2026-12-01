# Attendance display diagnostics

Compare the next Pika hours warning with the state the paired Bara Display saw at the same time. Send a UTC timestamp, a fixed reason, and elapsed time to each app’s existing Vercel logs under `[attendance-diagnostics]`. Pika sends the last failure on a successful hours retry in the same tab. Bara reports when an open QR first appears and when a wait of at least three seconds resolves. The display authenticates with its existing pairing, and the diagnostic log omits the credential, room identifier, and attendance data.

Verify a disconnected display that reconnects to an open room, a healthy open transition, rejection of unauthenticated reports, and a Pika warning that survives a tab reload and reaches the log on a successful retry. Compare the event timestamps and failure classes. An overlap can suggest a common interruption, and each app’s transport remains independently observable.

## Investigating a report

Filter both Vercel projects’ runtime logs for `[attendance-diagnostics]`. Compare the client’s `observedAt` (Unix milliseconds) on Pika with Bara’s recovery interval from `observedAt - durationMs` to `observedAt`. For an ordinary `display_open`, compare the client time with Bara’s authoritative session-open time. The server timestamps (`recoveredAt` on Pika, `receivedAt` on Bara) help spot large differences between client clocks and receipt times. An `online` browser can still have an unreachable host or an interrupted live connection.

Pika keeps one diagnostic per tab for up to 30 minutes and sends it on the next successful hours read. Bara reports after the live room data arrives and limits each report type to one per 30 seconds per mounted display. Reports are best effort. A display that never loads the page or never reconnects cannot send a recovery diagnostic. Vercel log retention follows each project’s hosting plan.
