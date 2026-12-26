# HostelHub HMS

HostelHub HMS is a Google Apps Script web application for managing hostel inventory and daily stock operations. It provides role-based dashboards for owners, stock managers, and stock purchasers, with inventory tracking, purchase approvals, consumption records, reports, and audit history.

## Open the application

[Launch the HostelHub HMS web app](https://script.google.com/macros/s/AKfycbxM1J0EDN_363XVxKH0xJdOs5WOUqKFh5DisJ4b6ECv2zqqyoeNGXzoc68Z0CWsGA/exec)

Google account access may be required, depending on the deployment's access settings.

## Start or redeploy

This project runs on Google Apps Script; it is not a standalone local web server. To deploy the source:

1. Open the Apps Script project associated with the deployment, or create a new Apps Script project.
2. Add the files from this repository using the same names: `code.gs`, `Index.html`, `JavaScript.html`, and `Style.html`.
3. In `code.gs`, confirm `SPREADSHEET_ID` points to the Google Sheet that should store the application data.
4. In the Apps Script editor, select and run `setupHMS` once and grant the requested permissions. This creates/updates the required data tabs and default role accounts. Google Drive access is used when uploading receipts or generating reports.
5. Choose **Deploy → New deployment → Web app**. Set **Execute as** to the account that owns the spreadsheet and choose who can access the app according to your organization's policy. Deploy and open the resulting web-app URL.

To publish a code update to an existing deployment, use **Deploy → Manage deployments**, edit the web app deployment, select a new version, and deploy. The web-app URL normally remains unchanged.

The initial role accounts and PINs are defined in `code.gs`. Change the PINs before sharing the deployment. Use the owner account's user management controls to change role PINs; the spreadsheet menu also has a **Restore default role PINs** action, which resets them.

## Repository files

| File | Purpose |
| --- | --- |
| [`code.gs`](code.gs) | Apps Script server: serves the web app, validates user sessions and roles, manages spreadsheet data, and handles inventory, purchases, consumption, reports, and audit records. |
| [`Index.html`](Index.html) | Active web-app page. Contains the page markup, styles, and client-side JavaScript used by the deployed app. |
| [`JavaScript.html`](JavaScript.html) | Separate client-side script from an earlier/alternate UI. It is not currently included by `code.gs` or `Index.html`; changes here will not affect the deployed app unless it is explicitly wired in. |
| [`Style.html`](Style.html) | Separate style fragment from an earlier/alternate UI. It is not currently included by `code.gs` or `Index.html`; the active page's styles are in `Index.html`. |

## Data and permissions

The app stores its data in the spreadsheet configured by `SPREADSHEET_ID` and creates tabs for users, inventory, purchases, consumption, purchase requests, requisitions, and audit logs. It also uses Google Drive to store uploaded purchase receipts and generated reports. The account running the Apps Script setup and deployment needs access to the spreadsheet and Drive.

Use an access setting appropriate for your organization. Change the initial PINs before using real data, and do not share default PINs publicly.
