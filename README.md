# HostelHub HMS

HostelHub HMS is a role-based hostel inventory and operations portal built with Google Apps Script, Google Sheets, HTML, CSS, and JavaScript. It provides a lightweight web interface for tracking hostel stock, purchases, consumption, vendor balances, requisitions, reports, and audit activity.

The application stores operational data in Google Sheets and exposes the interface through an Apps Script web app. No separate server, database, or frontend framework is required.

## Key Features

### Inventory management
- Maintain inventory items with category, unit, and minimum stock threshold.
- Calculate the available quantity from purchases and consumption records.
- Identify low-stock and out-of-stock items on the dashboard.
- Search and filter the inventory view.

### Purchases and vendors
- Record purchases through a cart-based workflow.
- Track supplier, bill reference, payment status, and uploaded bill receipts.
- View vendor balances and payment history.
- Support purchase requests that require approval from a Stock Manager.
- Store bill receipts in Google Drive.

### Consumption and leftovers
- Log meal or operational consumption against inventory items.
- Record member counts, purpose, notes, and batch information.
- Track leftovers separately for reporting.
- Automatically reduce available inventory from consumption entries.

### Requisitions
- Submit stock requisitions with item, required quantity, and notes.
- Review and update requisition status in the portal.
- Keep an in-portal approval and operations workflow.

### Reports and exports
- Filter purchases, vendor payments, consumption, and leftovers by date range.
- View expenditure and category summaries.
- Export report data as CSV.
- Generate PDF reports and store them in Google Drive.

### Security and administration
- Role-based PIN login with temporary lockout after repeated failed attempts.
- Owner, Stock Manager, and Stock Purchaser permissions.
- Session tokens cached for a limited duration.
- Audit trail for authentication and important operations.
- Add users and update user PINs from the Owner interface.

## Roles and Permissions

| Role | Overview | Inventory | Purchases | Usage | Approvals | Reports | User Management | Audit |
|---|---|---|---|---|---|---|---|---|
| Owner | Yes | Yes | No direct purchase view | Yes | No | Yes | Yes | Yes |
| Stock Manager | Yes | Yes | Yes | Yes | Yes | No | No | No |
| Stock Purchaser | Yes | Yes | Yes | No | No | No | No | No |

The actual permission groups are defined in `ROLE_PERMISSIONS` in `code.gs`. Navigation and actions are also protected on the backend.

## Technology Stack

- **Frontend:** HTML5, CSS3, and vanilla JavaScript
- **Backend:** Google Apps Script
- **Database:** Google Sheets
- **File storage:** Google Drive
- **Reporting:** CSV export and Google Apps Script PDF generation
- **Hosting:** Apps Script web app

## Repository Structure

| File | Purpose |
|---|---|
| `code.gs` | Apps Script backend, authentication, database setup, API routing, reports, audit logs, and data operations |
| `Index.html` | Main HTML layout and Apps Script template entry point |
| `JavaScript.html` | Portal state, navigation, API calls, form handling, dashboards, reports, and exports |
| `Style.html` | Responsive UI styles and theme definitions |
| `README.md` | Project documentation |

## Google Sheets Schema

The setup function creates or updates the following sheets:

| Sheet | Purpose |
|---|---|
| `Users` | Role, PIN, active status, and user metadata |
| `Inventory` | Inventory item definitions and minimum thresholds |
| `Purchases` | Purchase transactions, receipts, payment status, and approval metadata |
| `Consumption` | Daily usage and leftovers-related consumption records |
| `CartDrafts` | Saved purchase and issue cart drafts |
| `PurchaseRequests` | Purchases awaiting review and approval |
| `Students` | Student records used by the hostel system |
| `Requisitions` | Requested stock, quantities, and status |
| `MealPlan` | Planned breakfast, lunch, and dinner values |
| `AuditLogs` | Timestamped user and system activity |

The setup process freezes the header row, applies formatting, seeds default inventory items and users where necessary, and updates the schema version.

## Prerequisites

- A Google account
- Access to Google Sheets and Google Apps Script
- Permission to create a Google Drive folder and files
- A modern browser

## Deployment

### 1. Create the database spreadsheet

Create a new Google Spreadsheet and copy its spreadsheet ID from the URL:

```text
https://docs.google.com/spreadsheets/d/SPREADSHEET_ID/edit
```

### 2. Configure the Apps Script project

1. Open the spreadsheet.
2. Select **Extensions > Apps Script**.
3. Replace the contents of `Code.gs` with `code.gs` from this repository.
4. Set `SPREADSHEET_ID` in `code.gs` to the ID of the spreadsheet.
5. Add an HTML file named `Index` and paste in `Index.html`.
6. Add an HTML file named `JavaScript` and paste in `JavaScript.html`.
7. Add an HTML file named `Style` and paste in `Style.html`.

Make sure the Apps Script filenames match the names used by `HtmlService.createHtmlOutputFromFile()` and `include()`:

```text
Code.gs
Index.html
JavaScript.html
Style.html
```

### 3. Initialize the database

Return to the spreadsheet and refresh the page. Open **HMS Portal > Setup / update database** to create the sheets and seed default data.

You can also run `testHMS` from the Apps Script editor to verify that the setup and HTML entry point load successfully.

### 4. Deploy the web app

1. In the Apps Script editor, select **Deploy > New deployment**.
2. Select **Web app**.
3. Set **Execute as** to your account.
4. Set **Who has access** according to the audience that should use the portal.
5. Deploy and open the generated web app URL.

After deployment, use the new deployment URL when sharing the application. Updating code requires creating a new deployment or updating the active deployment version.

## Initial Accounts

The setup process creates these default role accounts when their records do not already exist:

| Role | Default PIN |
|---|---|
| Owner | `1111` |
| Stock Manager | `2222` |
| Stock Purchaser | `3333` |

Change the default PINs immediately before real use. PINs can be updated through the Owner interface or restored through **HMS Portal > Restore default role PINs**.

> **Important:** A PIN-only login is intended for a small, controlled environment. For a public or production deployment, replace this authentication mechanism with OAuth or another properly authenticated identity system.

## Using the Portal

1. Open the deployed web app.
2. Select a role and enter its PIN.
3. Use the left navigation to open permitted modules.
4. Add inventory items before creating purchases or issue records.
5. Record purchases, usage, vendor payments, requisitions, and reports according to the current role.
6. Use the Owner or Stock Manager controls for administrative approval and user operations.

## Data and File Behavior

- The `Asia/Kolkata` timezone is configured by the setup process.
- Sessions expire after six hours of inactivity or cache refresh, as configured by `SESSION_SECONDS`.
- Failed PIN attempts are limited; a role is temporarily locked after five failed attempts.
- Dashboard data is cached briefly to reduce repeated spreadsheet reads.
- Purchase receipts are stored under `HMS Portal Files/Purchase Bills` in Google Drive.
- Generated PDF reports are stored under `HMS Portal Files/Reports`.
- Audit events are written to the `AuditLogs` sheet.

## Maintenance Menu

In the spreadsheet, the **HMS Portal** menu provides:

- **Setup / update database** - create or migrate sheets and schema.
- **Restore default role PINs** - reset all default role accounts to the seeded PIN values.
- **Repair purchase totals** - recalculate purchase totals and repair cost fields where supported.

## Configuration

Important values are declared near the top of `code.gs`:

| Setting | Purpose |
|---|---|
| `SPREADSHEET_ID` | Spreadsheet containing all operational data |
| `SCHEMA_VERSION` | Controls database setup and migration checks |
| `SESSION_SECONDS` | Session lifetime |
| `LOGIN_MAX_ATTEMPTS` | PIN attempts allowed before lockout |
| `LOGIN_LOCK_SECONDS` | PIN lockout duration |
| `HMS_TIME_ZONE` | Spreadsheet and report timezone |
| `MAX_RECEIPT_BYTES` | Maximum compressed bill receipt size |
| `ROOT_FOLDER_NAME` | Root folder for portal documents |

## Security Considerations

Before production use:

- Replace the spreadsheet and receipt IDs or use a dedicated database account.
- Change all default PINs.
- Restrict Apps Script web app access to intended users.
- Do not share the spreadsheet with users who should only use the portal.
- Restrict the spreadsheet and Google Drive folders appropriately.
- Review and limit Apps Script deployment and Drive permissions.
- Back up the spreadsheet and generated report folder regularly.

## Troubleshooting

### The page shows a portal error
- Confirm that HTML files are named exactly `Index`, `JavaScript`, and `Style`.
- Verify that `Index.html` includes `<?!= include('Style'); ?>` and `<?!= include('JavaScript'); ?>` where required by the template.
- Run `testHMS` from the Apps Script editor.

### Spreadsheet setup does not run
- Open **HMS Portal > Setup / update database** manually.
- Confirm that `SPREADSHEET_ID` points to the intended spreadsheet.
- Run `setupHMS` once from the Apps Script editor and review execution logs.

### Login is locked
- Wait for the configured lockout period or reset PINs through the spreadsheet menu.
- Review failed login audit entries before resetting access.

### PDF or receipt creation fails
- Confirm the Apps Script account can create folders and files in Google Drive.
- Confirm that the web app deployer and file-owner permissions are configured correctly.
- Verify that uploaded receipts meet the supported image format and size limits.

## License

No license is currently specified. All rights are retained by the repository owner unless a license is added to the project.

## Contributing

Contributions are welcome. Before submitting changes:

1. Create a separate branch.
2. Test spreadsheet setup and migration against a non-production copy.
3. Verify role permissions for every changed action.
4. Test the web app on desktop and mobile widths.
5. Document configuration or schema changes in this README.
