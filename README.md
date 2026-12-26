# HostelHub HMS

A role-based hostel operations portal for managing inventory, purchases, consumption, requisitions, vendors, reports, and audit trails.

[**Open the live app**](https://script.google.com/macros/s/AKfycbxM1J0EDN_363XVxKH0xJdOs5WOUqKFh5DisJ4b6ECv2zqqyoeNGXzoc68Z0CWsGA/exec)

![Illustrative HostelHub dashboard with inventory cards and stock charts](assets/hostelhub-dashboard.svg)

> **Visual preview:** This dashboard illustration is for presentation only; it does not show live application data.

## What it helps you manage

- **Inventory:** monitor stock and spot low-stock items.
- **Purchasing:** track vendors, purchases, and payments.
- **Daily operations:** record consumption and manage requisitions.
- **Accountability:** use role-based access and audit logs.
- **Reporting:** export reports as CSV or PDF.

## Operations at a glance

```mermaid
flowchart LR
    V[ Vendors ] --> P[ Purchases ] --> I[ Inventory ]
    I --> C[ Consumption ] --> R[ Reports ]
    I --> Q[ Requisitions ] --> P
    A[ Role-based access & audit trail ] -. tracks .-> P
    A -. tracks .-> I
    A -. tracks .-> C
```

## Built with

Google Apps Script, Google Sheets, HTML, CSS, and JavaScript.

## Why HostelHub stands out

- **One connected workflow** — from vendor purchase to inventory movement and consumption.
- **Smarter stock decisions** — quickly identify low-stock items and take action.
- **Clear accountability** — role-based access and audit trails keep every operation traceable.
