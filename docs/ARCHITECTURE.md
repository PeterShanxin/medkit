# Architecture

## Boundaries

`src/domain` owns validated records and pure transitions. `src/application` owns transactions, queries, summaries, and deterministic checks. UI, provider, and MCP adapters use these services. Integration code does not create a parallel medication model.

Medicine identity is separate from physical batches. Plans contain instructions; doses contain actual outcomes. Historical plans and doses preserve the medicine identity and formulation at recording time. Archive and correction operations retain history. Creating a plan never records consumption.

Quantities use the medicine's explicit stock unit and at most three decimal places. There is no implicit unit conversion. A confirmed deduction and its dose event commit in one transaction. A stable operation UUID prevents duplicate mutations. Manual adjustments record their reason and before/after quantities. A voided dose stays visible, and returning stock requires explicit confirmation.

Symptoms are observations, not diagnoses. Consultation records distinguish user-reported from clinician-confirmed diagnoses; these labels remain user-maintained. Recovery does not automatically stop a medication plan. A recurrence starts a new episode.

## Changing a plan

A change never edits what already applied. `regimen.change` adds a new version of the plan from its start date, and the earlier version ends the day before. The earlier version keeps its amount, times, instructions and medicine snapshot, and each dose keeps the version that it was recorded for. A version that was replaced on its first day, or before it started, is marked discontinued.

Two audit entries of one operation link the versions: `regimen.replace` or `regimen.withdraw` for the earlier one, with its former end date as the reason, and `regimen.change` for the new one. `src/domain/plan-links.ts` reads the links, and `src/application/plans.ts` joins the versions into the plan that a person sees. The record schema has no new field, so schema version 1, older backups, an earlier release, and a rollback keep working. An earlier release shows each version as a plan of its own.

A change starts today or later. The device decides which date is today; the domain refuses only a date that has ended everywhere on Earth. Until a change starts, `regimen.keep` cancels it and the plan gets its own end date back. Pausing or resuming covers the planned change, and finishing a plan cancels it.

A command names in `seen` when any version of the plan was last updated. A form that is out of date is refused, so two tabs cannot overwrite each other. A change is one command in one transaction, so an interrupted save leaves either the old plan or the complete new one.

Assistants cannot write plans. When a plan has a change that starts later, `limitations` in the MCP answers names its date, amount and times, because the end date of the version of today would read as the end of the plan.

## Medication card

`src/application/medication-card.ts` selects what the clinic card shows. Only a dose recorded as taken and not corrected appears under Taken; stock appears only under At home; plans appear only under Current plan, with the date that it applies to. A paused plan, a plan that has not started, and a planned change are labeled. If a planned change uses a different medicine name or generic name, the change shows the new label. Archived medicines and empty stock are left out. The card names a missing strength, because a pharmacist needs it. A missing expiry date or quantity stays empty, and the app shows which labels were not checked against the package. The top of the card says that the person entered the records, and a plan names its source only when that is a clinician. Allergies, episodes, and notes are not included.

On the Web, the card is drawn on a canvas and each page is stored as an image in the PDF. Device fonts supply Chinese characters, so no large font is bundled and the preview is the exported page. Text in the PDF cannot be selected. Drawing and saving happen on the device and work offline. Native builds have no canvas and share the same content as text.

## Languages

`src/i18n` holds every text that people read. English is the source catalog; its keys and placeholders are types, so a missing translation or a wrong placeholder does not compile. `tests/i18n.test.ts` also rejects unused messages and text written directly in a component. Application functions receive a `Localizer`. State keeps message keys instead of finished text, so visible notices follow a language change.

The language is a device setting, not a record. It stays out of the record schema, exports, and connected accounts, so older clients and servers can still read the same records. The Web app keeps the choice in localStorage and copies it to a cookie for the pages that the server renders. Without a choice, the app follows the device and the server follows `Accept-Language`. The medication card and the summary share a second setting, because both go to the same reader.

Text that a person typed is never translated. Each language has its own sample database, because sample records are written in one language.

Assistants and stored records use English. A change proposal also stores its description in the other languages for the owner's screen; assistants do not receive those. MedKit's own sentences in a record stay English and are translated when shown. API errors contain the English text and a message key, which the app translates.

## Storage and offline behavior

Both stores implement `RecordStore`. IndexedDB serializes read/write transactions on Web. Native SQLite uses an exclusive transaction and a single validated JSON aggregate. This keeps related changes atomic and allows the same application service on both platforms. The aggregate is intended for personal records, not a large clinical dataset.

Personal and demo data use separate database names. Each write reads the current state inside its transaction. Local forms for safety context, medicine details and batch details refuse to replace changes saved since the form opened. The form stays open so the person can copy their edits. A change to stock alone does not block a batch detail edit. BroadcastChannel refreshes other tabs; native foregrounding refreshes the store. Storage failures do not report success or replace unreadable records.

Schema version 1 is the only supported data format. Unknown versions and invalid references fail closed. A future migration must transform a copy, validate it, and commit atomically with rollback tests. Local stores do not synchronize with each other. The optional connected Web mode uses the server as the authority, as described below. Before adding automatic synchronization between local stores, define identities, deletion propagation, idempotency, per-user access rules, and conflict handling for both stock and historical corrections. Do not merge dose arrays or stock counters independently.

The production service worker caches only application assets. Health records stay in the database. A first successful online load is required. The preview server supplies restrictive headers; another host must supply equivalent headers, HTTPS, and SPA fallback routing. The Cloudflare template is configured for local development; no public environment is provisioned. The optional server supplies the Web shell and equivalent headers.

## Advisor boundary

The local advisor reads structured records, checks for missing context and explicit urgency, and reports supported deterministic findings. It checks expired or unknown-expiry inventory, unconfirmed labels, shared recorded ingredient names, formulation changes, and recent recorded overlap. A 24-hour overlap window is a record review aid, not a medically validated dosing interval.

The advisor never clears a medicine as safe, selects treatment, calculates dosing limits, or infers interactions. A label check means the user checked the package, not that a clinician or reference database verified it. No licensed pharmaceutical knowledge base has been integrated. Source links and verification dates are in [research](RESEARCH.md).

The provider interface accepts checked facts and permits only their ordering. It cannot introduce treatment text, omit findings, or write records. Missing consent, invalid output, timeout, and unavailability return the local explanation. The current UI uses local checks only.

## Dependencies

Expo SDK 58, React Native 0.88, React 19.3, and Expo Router provide the shared app. Zod validates boundaries; SQLite and IndexedDB provide native and Web persistence. The MCP SDK and Express are isolated from client bundles. The local server uses Node’s built-in SQLite module. Wrangler bundles the Worker, and Miniflare runs the compiled adapter and real local D1 for integration tests. Font files ship with the application. Vitest, fake-indexeddb, and Playwright cover domain, storage, and browser behavior.

Scoped npm overrides pin Expo's build-tool dependencies to `glob` 14.0.2 and `minimatch` 11.0.1 to address GHSA-3g3m-2fjr-6pw4 and GHSA-g3hv-75wg-m249. These are deliberate major-version overrides, verified with the project checks and bundle exports. Remove them when upstream dependency ranges include patched versions. Re-run build and compatibility checks when changing them.

## Connected record authority

`integrations/server` provides shared asynchronous identity, OAuth, and record services. `integrations/cloudflare` hosts them on Workers with D1. A single-process Node/SQLite adapter remains available for local development. `src/application/connected` owns validated change contracts, review descriptions, and mapping into existing domain commands. Both local services and server transactions call `applyRecordMutation`; MCP never duplicates inventory or dose logic.

Node schema version 3 and D1 migrations share the entry schema. `0001_entries.sql` defines records and transaction guards; `0002_github_login.sql` adds an expiry index for temporary login attempts. Node incrementally migrates older supported versions without replacing records. The domain record format remains version 1. Each account has an independent validated aggregate and a monotonically increasing server version, including after deletion. Owner writes carry the expected version. Conflicts return HTTP 409 without merging or silently retrying a changed intention. Request IDs bind to command payloads. A lost response can be retried with the same request ID.

Optional GitHub authentication maps verified numeric provider IDs to configured existing subjects or host-created invitations. It never matches usernames/emails during login. Login state and PKCE are bound to a short-lived HttpOnly browser cookie. A transaction consumes each intent before provider network calls; external side effects are not inside retryable transactions. Provider tokens are not persisted. Successful sign-in issues the same MedKit session as the owner-key flow. Only the connection page adopts that session into its separate connected cache. Local records are not uploaded; MCP consent and owner confirmation remain independent.

Host roles are explicit `admin` flags on configured owner mappings. Invitation records live in the existing entry store under `github-members`, keyed by numeric provider ID. First sign-in initializes a new subject, records and session atomically; retries and concurrent first logins cannot create a second space. Revocation updates membership and invalidates sessions, OAuth authorization and pending reviews in the same transaction. Health records remain under their original subject. The member-management API exposes identities/status only. Browser record and review requests carry the displayed account in `X-MedKit-Account`; the server rejects mismatched cookies before acting, preventing an old tab from writing into a newly selected account.

Connected Web mode keeps the selected account ID in localStorage, the downloaded records and their server version together in IndexedDB, and an HttpOnly server session cookie. Tabs compare versions inside the download transaction. A lower version needs a fresh read to confirm a possible server restore. Network failure permits reading the last downloaded records and clearly labels them. It does not queue offline writes. The next successful refresh restores current records. Sign-out removes the downloaded copy and keeps personal local records by default. If the person chooses deletion in Connections, MedKit erases the personal database after sign-out succeeds and tells other tabs to refresh. The sample database stays unchanged. Native builds continue using local stores.

A one-time upload can initialize an empty connected account. It validates the snapshot and assigns the server account identity. It never overwrites populated records. This is an explicit transfer, not bidirectional synchronization. Deletion clears server records, pending proposals, and account audit/history, increments the server version, and revokes external grants. Other offline/downloaded/exported copies cannot be recalled.

OAuth access is separate from owner browser sessions. Pre-registered public clients use PKCE, an exact resource audience, scoped expiring tokens, rotating refresh tokens, and per-call revocation checks. The SDK owns protocol routing and PKCE validation. MedKit owns consent, opaque token storage, scope checks, and account isolation. Credentials are hashed at rest; medical records are not encrypted by the application.

External writes create a ten-minute proposal bound to account, grant, payload, server version, and generated operation ID. A prepared proposal has no effect on records. The owner confirmation API accepts only an owner session from the same origin. It rechecks grant validity, expiry, version, and domain constraints, then commits the change, proposal outcome, and audit metadata in one SQLite transaction. Retrying an approved proposal cannot deduct stock again. A direct save (`save_record_change`) applies the same validated commands in one transaction only when the change kind has a defined undo, the grant was consented with direct saving and the owner's per-account setting allows it; otherwise it falls back to a proposal. It stores the applied entry with its client, request hash and compensating commands. Owner undo applies those commands as a new mutation, so history is corrected rather than rewritten; an absolute stock restore is refused once the record version has moved on.

The trust boundary includes the server operator, OS account, database backups, owner access key, and the authorized AI provider. See [integration setup and limits](INTEGRATIONS.md#connected-web-and-http-mcp). No remote provider is called directly by the app.

Transactions track row revisions and namespace revisions to detect updates and range phantoms. A single D1 batch checks those revisions and commits staged writes. A failed guard rolls back the entire batch; bounded retries re-read authorization and preserve the caller's expected record version. The Node adapter uses the same transaction implementation. AsyncLocalStorage separates concurrent requests. Statements that revoke, reject or remove many rows run inside the same batch, after the guard and before the row writes. They apply to the rows that exist at commit time. Retryable callbacks must have no external side effects. The deployment guide owns quotas, storage limits, and recovery instructions.
