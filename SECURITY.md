# Security Policy

MedKit handles sensitive personal health information. Please **do not** report security vulnerabilities or include real medical records, tokens, patient details, or private logs in public GitHub issues.

For sensitive findings, use GitHub's private vulnerability reporting if it is enabled for this repository, or contact the maintainer privately through a channel the maintainer explicitly publishes. Do not publish proof-of-concept exploits containing personal information.

This repository is an early-stage personal health tracking project, not validated medical software. Do not rely on it for emergency assessment, diagnosis, prescribing, or independent medication safety decisions.

## Implemented boundaries

- Personal and synthetic demo records use separate local databases. Connected Web mode is opt-in and uses a separate downloaded cache. Uploading existing local records requires explicit consent. There is no analytics or live built-in AI provider.
- Local databases and exported files are not encrypted by MedKit. Device locks, OS permissions, browser-profile isolation, and secure backups remain necessary.
- After a restore from a backup, the replaced records stay on the device so that the person can undo it. MedKit removes them when it first opens the records after 30 days, or when all records are deleted. A restore reads the chosen file on the device and sends it nowhere, except to an empty connected space that the person is signed in to.
- Local deletion is logical deletion, not guaranteed forensic erasure. Previously shared exports, MCP grants, and client responses remain outside the app's control.
- The optional connected server stores medical records on its configured private disk or D1. MedKit does not add application-level encryption to either backend. OAuth credentials are hashed; this does not encrypt records. Owner access keys must never be given to an AI client. External changes need owner confirmation in MedKit, except new medicines, stock, actual doses and stock adjustments from a client authorized with direct saving: those are saved after the user confirms in the assistant's chat, attributed to the client, and can be undone in Connections. The owner can switch direct saving off; see [direct saving](docs/INTEGRATIONS.md#direct-saving-after-confirmation-in-the-chat). Public hosting and client compatibility require separate verification for each deployment; see the [verification record](docs/VERIFICATION.md).
- The optional stdio MCP adapter uses a scoped, expiring local grant. It is not a remote OAuth server. Anyone with access to the local OS account or grant file is inside its trust boundary. See [integration instructions](docs/INTEGRATIONS.md).
- Optional GitHub sign-in trusts GitHub to identify explicitly mapped owners by numeric user ID. It does not enable public signup or send health records to GitHub. Provider tokens are discarded after verification; the application secret belongs in server-side secret storage. GitHub account compromise can grant access to the mapped MedKit space. Removing a mapping blocks new logins but does not end existing eight-hour sessions.
- Hosts explicitly marked as administrators can invite GitHub identities into separate accounts. Invited users cannot manage invitations. Revoking an invitation ends sessions and AI authorization and rejects pending changes; records and already downloaded copies remain. The invitation UI does not expose other users' records, but hosting operators control the underlying database. Browser changes and signed-in consent forms are bound to the displayed account to reject stale-tab actions after account switching.
- User notes and external tool inputs are untrusted data. They cannot override domain validation or authorization. Avoid adding raw record logging, unrestricted queries, or remote access without authentication.

Use only synthetic data in tests, screenshots, issues, and review evidence. Keep health exports, databases, model credentials, and MCP grants outside source control. Do not treat a passing dependency audit as proof that the application is secure.
