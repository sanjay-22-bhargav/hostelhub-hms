const SPREADSHEET_ID = '1Zr7bvOzzU8kjjrF_a8-GXfRuLcZbjL39aJIBBYiB2Wg';
const CACHE_KEY = 'HMS_DASHBOARD_V10';
const SETUP_CACHE_KEY = 'HMS_SETUP_V10';
const SCHEMA_VERSION_KEY = 'HMS_SCHEMA_VERSION';
const SCHEMA_VERSION = 'V10';
const SESSION_PREFIX = 'HMS_SESSION_';
const SESSION_SECONDS = 21600;
const LOGIN_ATTEMPT_PREFIX = 'HMS_LOGIN_FAIL_';
const LOGIN_MAX_ATTEMPTS = 5;
const LOGIN_LOCK_SECONDS = 900;
const DASHBOARD_CACHE_SECONDS = 600;
const DASHBOARD_ACTIVITY_LIMIT = 120;
const DASHBOARD_REQUEST_LIMIT = 80;
const MAX_RECEIPT_BYTES = 20 * 1024;
const ROOT_FOLDER_NAME = 'HMS Portal Files';
const RECEIPT_FOLDER_NAME = 'Purchase Bills';
const REPORT_FOLDER_NAME = 'Reports';
const HMS_TIME_ZONE = 'Asia/Kolkata';
let HMS_DB_INSTANCE = null;
let HMS_ROWS_MEMO = {};

const ROLE_LABELS = {
  OWNER: 'Owner',
  STOCK_MANAGER: 'Stock Manager',
  STOCK_PURCHASER: 'Stock Purchaser'
};

const ROLE_PERMISSIONS = {
  OWNER: ['overview', 'inventory', 'usage', 'reports', 'users'],
  STOCK_MANAGER: ['overview', 'inventory', 'purchase', 'issue', 'approvals'],
  STOCK_PURCHASER: ['overview', 'inventory', 'purchase']
};

const DEFAULT_USERS = [
  ['USR-001', 'Hostel Owner', 'OWNER', '1111'],
  ['USR-002', 'Stock Manager', 'STOCK_MANAGER', '2222'],
  ['USR-003', 'Stock Purchaser', 'STOCK_PURCHASER', '3333']
];

function doGet() {
  try {
    return HtmlService.createHtmlOutputFromFile('Index')
      .setTitle('HMS Inventory Portal')
      .addMetaTag('viewport', 'width=device-width, initial-scale=1.0')
      .setXFrameOptionsMode(HtmlService.XFrameOptionsMode.ALLOWALL);
  } catch (error) {
    return HtmlService.createHtmlOutput(
      '<h2 style="font-family:Arial;color:#b91c1c;padding:24px">Portal error: ' +
      escapeHtml_(error.message) + '</h2>'
    );
  }
}

function testHMS() {
  setupHMS();
  const html = doGet();
  if (!html || typeof html.getContent !== 'function') {
    throw new Error('Index.html could not be opened. Confirm the file is named exactly Index.');
  }
  Logger.log('HMS is ready. HTML size: ' + html.getContent().length + ' characters.');
}

function include(filename) {
  return HtmlService.createHtmlOutputFromFile(filename).getContent();
}

function onOpen() {
  SpreadsheetApp.getUi()
    .createMenu('HMS Portal')
    .addItem('Setup / update database', 'setupHMS')
    .addItem('Restore default role PINs', 'restoreDefaultRolePins')
    .addItem('Repair purchase totals', 'repairPurchaseTotals')
    .addToUi();
}

function apiCall(action, payload) {
  payload = payload || {};
  try {
    setupHMS_();
    let result;
    const normalizedAction = String(action || '').toUpperCase();

    switch (normalizedAction) {
      case 'GET_LOGIN_ROLES':
        result = getLoginRoles_();
        break;
      case 'VERIFY_PIN':
        result = verifyUserPin_(payload);
        break;
      case 'LOGOUT':
        result = logout_(payload);
        break;
      case 'GET_INITIAL_DATA':
        result = getDashboardState_(payload);
        break;
      case 'ADD_USER':
        result = addUser_(payload);
        break;
      case 'UPDATE_USER_PIN':
        result = updateUserPin_(payload);
        break;
      case 'ADD_NEW_ITEM':
        result = createInventoryItem_(payload);
        break;
      case 'PURCHASE_CART':
        result = checkoutPurchaseCart_(payload);
        break;
      case 'ISSUE_CART':
        result = checkoutIssueCart_(payload);
        break;
      case 'SAVE_CART_DRAFT':
        result = saveCartDraft_(payload);
        break;
      case 'APPROVE_PURCHASE_REQUEST':
        result = reviewPurchaseRequest_(payload, true);
        break;
      case 'REJECT_PURCHASE_REQUEST':
        result = reviewPurchaseRequest_(payload, false);
        break;
      case 'GENERATE_PDF_REPORT':
        result = generatePdfReport_(payload);
        break;
      case 'GET_PURCHASE_BILL':
        result = getPurchaseBill_(payload);
        break;
      case 'REPAIR_COSTS':
        result = repairPurchaseTotals_(payload);
        break;
      default:
        throw new Error('Unknown API action: ' + action);
    }

    if (
      normalizedAction === 'VERIFY_PIN' &&
      payload.returnDashboard &&
      result.authenticated
    ) {
      result.dashboard = getDashboardState_({
        authToken: result.token,
        forceFresh: false
      });
    } else if (payload.returnDashboard && shouldReturnDashboard_(normalizedAction)) {
      result.dashboard = getDashboardState_({
        authToken: payload.authToken,
        forceFresh: false
      });
    }

    return { success: true, data: result, error: null };
  } catch (error) {
    console.error(error && error.stack ? error.stack : error);
    return { success: false, data: null, error: error.message || String(error) };
  }
}

function shouldReturnDashboard_(action) {
  return [
    'ADD_USER',
    'ADD_NEW_ITEM',
    'PURCHASE_CART',
    'ISSUE_CART',
    'APPROVE_PURCHASE_REQUEST',
    'REJECT_PURCHASE_REQUEST',
    'REPAIR_COSTS'
  ].indexOf(action) !== -1;
}

function getDb_() {
  if (HMS_DB_INSTANCE) return HMS_DB_INSTANCE;
  const active = SpreadsheetApp.getActiveSpreadsheet();
  HMS_DB_INSTANCE = active && active.getId() === SPREADSHEET_ID
    ? active
    : SpreadsheetApp.openById(SPREADSHEET_ID);
  return HMS_DB_INSTANCE;
}

function setupHMS() {
  PropertiesService.getScriptProperties().deleteProperty(SCHEMA_VERSION_KEY);
  CacheService.getScriptCache().remove(SETUP_CACHE_KEY);
  setupHMS_();
  showSpreadsheetToast_('HMS database is ready.', 'HMS Portal', 5);
}

function initDatabase() {
  setupHMS();
}

function setupHMS_() {
  const cache = CacheService.getScriptCache();
  if (cache.get(SETUP_CACHE_KEY) === 'READY') return;

  const properties = PropertiesService.getScriptProperties();
  if (properties.getProperty(SCHEMA_VERSION_KEY) === SCHEMA_VERSION) {
    cache.put(SETUP_CACHE_KEY, 'READY', SESSION_SECONDS);
    return;
  }

  const lock = LockService.getScriptLock();
  lock.waitLock(10000);
  try {
    if (cache.get(SETUP_CACHE_KEY) === 'READY') return;
    if (properties.getProperty(SCHEMA_VERSION_KEY) === SCHEMA_VERSION) {
      cache.put(SETUP_CACHE_KEY, 'READY', SESSION_SECONDS);
      return;
    }
    const ss = getDb_();
    if (ss.getSpreadsheetTimeZone() !== HMS_TIME_ZONE) ss.setSpreadsheetTimeZone(HMS_TIME_ZONE);
    migrateLegacyAudit_(ss);

    const tables = {
      Users: ['User ID', 'Name', 'Role', 'PIN Code', 'Active', 'Created At'],
      Inventory: [
        'Item ID', 'Item Name', 'Category', 'Unit', 'Min Threshold',
        'Created At', 'Created By', 'Created By Role'
      ],
      Purchases: [
        'Txn ID', 'Timestamp', 'Item ID', 'Item Name', 'Supplier Name',
        'Qty Added', 'Unit Cost', 'Total Amount', 'Bill Ref', 'Receipt URL',
        'Payment Status', 'Logged By', 'Batch ID', 'Entered By ID', 'Entered By Role',
        'Approved By', 'Approved At', 'Request ID'
      ],
      Consumption: [
        'Txn ID', 'Timestamp', 'Item ID', 'Item Name', 'Qty Used',
        'Purpose / Meal', 'Logged By', 'Batch ID', 'Entered By ID',
        'Entered By Role', 'Notes', 'Member Count'
      ],
      CartDrafts: [
        'User ID', 'Role', 'Purchase Cart JSON', 'Issue Cart JSON',
        'Purchase Form JSON', 'Issue Form JSON', 'Updated At'
      ],
      PurchaseRequests: [
        'Request ID', 'Submitted At', 'Items JSON', 'Supplier Name', 'Bill Ref',
        'Receipt URL', 'Total Amount', 'Requested By', 'Requested By ID',
        'Requested By Role', 'Status', 'Reviewed At', 'Reviewed By',
        'Reviewed By ID', 'Review Note'
      ],
      Students: ['Student ID', 'Full Name', 'Room No', 'Joining Date', 'Status'],
      Requisitions: [
        'Req ID', 'Timestamp', 'Item ID', 'Item Name', 'Required Qty',
        'Notes', 'Requested By', 'Status'
      ],
      MealPlan: ['Day', 'Breakfast', 'Lunch', 'Dinner'],
      AuditLogs: ['Timestamp', 'User ID', 'Name', 'Role', 'Action', 'Details']
    };

    Object.keys(tables).forEach(function(name) {
      ensureSheet_(ss, name, tables[name]);
    });

    seedDefaults_(ss);
    formatSheets_(ss);
    properties.setProperty(SCHEMA_VERSION_KEY, SCHEMA_VERSION);
    cache.put(SETUP_CACHE_KEY, 'READY', SESSION_SECONDS);
  } finally {
    lock.releaseLock();
  }
}

function ensureSheet_(ss, name, headers) {
  let sheet = ss.getSheetByName(name);
  if (!sheet) sheet = ss.insertSheet(name);
  if (sheet.getMaxColumns() < headers.length) {
    sheet.insertColumnsAfter(sheet.getMaxColumns(), headers.length - sheet.getMaxColumns());
  }
  sheet.getRange(1, 1, 1, headers.length).setValues([headers]);
  sheet.getRange(1, 1, 1, headers.length)
    .setFontWeight('bold')
    .setFontColor('#ffffff')
    .setBackground('#0f766e');
  sheet.setFrozenRows(1);
  return sheet;
}

function migrateLegacyAudit_(ss) {
  const sheet = ss.getSheetByName('AuditLogs');
  if (!sheet || sheet.getLastRow() < 1 || sheet.getLastColumn() < 3) return;
  const header = sheet.getRange(1, 1, 1, Math.min(4, sheet.getLastColumn())).getValues()[0];
  if (
    String(header[1] || '').trim().toLowerCase() === 'role' &&
    String(header[2] || '').trim().toLowerCase() === 'action'
  ) {
    sheet.insertColumnsAfter(1, 2);
  }
}

function seedDefaults_(ss) {
  const users = ss.getSheetByName('Users');
  upsertDefaultUsers_(users, false);

  const rows = users.getDataRange().getValues();
  for (let i = 1; i < rows.length; i++) {
    if (rows[i][0] && !ROLE_LABELS[cleanRole_(rows[i][2])]) {
      users.getRange(i + 1, 5).setValue(false);
      continue;
    }
    if (rows[i][0] && rows[i][4] === '') users.getRange(i + 1, 5).setValue(true);
    if (rows[i][0] && !rows[i][5]) users.getRange(i + 1, 6).setValue(new Date());
  }

  const inventory = ss.getSheetByName('Inventory');
  if (inventory.getLastRow() === 1) {
    inventory.getRange(2, 1, 5, 5).setValues([
      ['ITM-001', 'Rice', 'Grains', 'kg', 20],
      ['ITM-002', 'Toor Dal', 'Pulses', 'kg', 10],
      ['ITM-003', 'Cooking Oil', 'Essentials', 'litre', 5],
      ['ITM-004', 'Milk', 'Dairy', 'litre', 10],
      ['ITM-005', 'Onions', 'Vegetables', 'kg', 15]
    ]);
  }
}

function upsertDefaultUsers_(users, forceReset) {
  const now = new Date();
  const lastRow = users.getLastRow();
  const rows = lastRow > 1
    ? users.getRange(2, 1, lastRow - 1, 6).getValues()
    : [];
  const rowById = {};

  rows.forEach(function(row, index) {
    const id = String(row[0] || '').trim().toUpperCase();
    if (id) rowById[id] = index + 2;
  });

  DEFAULT_USERS.forEach(function(account) {
    const id = account[0];
    if (rowById[id] && !forceReset) return;
    const sheetRow = rowById[id] || users.getLastRow() + 1;
    const existingCreatedAt = sheetRow <= users.getLastRow()
      ? users.getRange(sheetRow, 6).getValue()
      : '';
    // Keep PIN column formatted as plain text so leading zeros are never stripped.
    users.getRange(sheetRow, 4).setNumberFormat('@');
    users.getRange(sheetRow, 1, 1, 6).setValues([[
      id,
      account[1],
      account[2],
      account[3],
      true,
      existingCreatedAt || now
    ]]);
    rowById[id] = sheetRow;
  });
}

function restoreDefaultRolePins() {
  setupHMS_();
  const users = getDb_().getSheetByName('Users');
  upsertDefaultUsers_(users, true);
  CacheService.getScriptCache().removeAll([
    SETUP_CACHE_KEY,
    CACHE_KEY + '_' + Utilities.formatDate(new Date(), getTimeZone_(), 'yyyyMMdd')
  ]);
  showSpreadsheetToast_(
    'Owner 1111, Stock Manager 2222, Stock Purchaser 3333 restored.',
    'HMS Portal',
    8
  );
}

function formatSheets_(ss) {
  const purchases = ss.getSheetByName('Purchases');
  const consumption = ss.getSheetByName('Consumption');
  const users = ss.getSheetByName('Users');
  const audits = ss.getSheetByName('AuditLogs');
  const purchaseRows = Math.max(0, purchases.getLastRow() - 1);
  const usageRows = Math.max(0, consumption.getLastRow() - 1);
  const userRows = Math.max(0, users.getLastRow() - 1);
  const auditRows = Math.max(0, audits.getLastRow() - 1);
  if (purchaseRows) {
    purchases.getRange(2, 2, purchaseRows, 1).setNumberFormat('dd-MMM-yyyy hh:mm:ss AM/PM');
    purchases.getRange(2, 6, purchaseRows, 1).setNumberFormat('0.00');
    purchases.getRange(2, 7, purchaseRows, 2).setNumberFormat('₹#,##0.00');
  }
  if (usageRows) {
    consumption.getRange(2, 2, usageRows, 1).setNumberFormat('dd-MMM-yyyy hh:mm:ss AM/PM');
  }
  if (userRows) {
    users.getRange(2, 4, userRows, 1).setNumberFormat('@');
    users.getRange(2, 6, userRows, 1).setNumberFormat('dd-MMM-yyyy hh:mm:ss AM/PM');
  }
  if (auditRows) audits.getRange(2, 1, auditRows, 1).setNumberFormat('dd-MMM-yyyy hh:mm:ss AM/PM');
}

function getLoginRoles_() {
  const rows = getRows_('Users');
  const found = {};
  rows.forEach(function(row) {
    const role = cleanRole_(row[2]);
    if (row[0] && isActive_(row[4]) && ROLE_LABELS[role]) found[role] = true;
  });
  return ['OWNER', 'STOCK_MANAGER', 'STOCK_PURCHASER'].filter(function(role) {
    return found[role];
  }).map(function(role) {
    return { value: role, label: ROLE_LABELS[role] };
  });
}

function verifyUserPin_(payload) {
  const role = cleanRole_(payload.role);
  const pin = String(payload.pin || '').trim();
  if (!/^\d{4}$/.test(pin)) throw new Error('Enter a valid 4-digit PIN.');

  const cache = CacheService.getScriptCache();
  const attemptKey = LOGIN_ATTEMPT_PREFIX + (role || 'UNKNOWN');
  const failedAttempts = Number(cache.get(attemptKey) || 0);
  if (failedAttempts >= LOGIN_MAX_ATTEMPTS) {
    throw new Error('Too many failed PIN attempts for this role. Please wait 15 minutes and try again.');
  }

  const rows = getRows_('Users');
  for (let i = 0; i < rows.length; i++) {
    const row = rows[i];
    if (
      String(row[0] || '').trim() &&
      cleanRole_(row[2]) === role &&
      String(row[3] || '').trim() === pin &&
      isActive_(row[4])
    ) {
      cache.remove(attemptKey);
      const session = {
        userId: String(row[0]),
        name: String(row[1] || ROLE_LABELS[role]),
        role: role,
        permissions: ROLE_PERMISSIONS[role] || ['overview'],
        createdAt: new Date().toISOString()
      };
      const token = Utilities.getUuid().replace(/-/g, '');
      cache.put(SESSION_PREFIX + token, JSON.stringify(session), SESSION_SECONDS);
      logAudit_(session, 'LOGIN', 'Authenticated successfully');
      return {
        authenticated: true,
        token: token,
        user: session,
        today: dateInfo_()
      };
    }
  }

  const nextAttempts = failedAttempts + 1;
  cache.put(attemptKey, String(nextAttempts), LOGIN_LOCK_SECONDS);
  logAudit_({ userId: '', name: 'Unknown', role: role || 'UNKNOWN' }, 'FAILED_LOGIN', 'Invalid login attempt (' + nextAttempts + '/' + LOGIN_MAX_ATTEMPTS + ')');
  const remaining = LOGIN_MAX_ATTEMPTS - nextAttempts;
  return {
    authenticated: false,
    message: remaining > 0
      ? 'Invalid role or PIN. ' + remaining + ' attempt(s) left before temporary lock.'
      : 'Too many failed attempts. Please wait 15 minutes before trying again.'
  };
}

function logout_(payload) {
  if (payload.authToken) CacheService.getScriptCache().remove(SESSION_PREFIX + payload.authToken);
  return { loggedOut: true };
}

function authorize_(payload, allowedRoles) {
  const token = String(payload.authToken || '').trim();
  if (!token) throw new Error('Your session has expired. Please sign in again.');
  const cache = CacheService.getScriptCache();
  const raw = cache.get(SESSION_PREFIX + token);
  if (!raw) throw new Error('Your session has expired. Please sign in again.');
  const session = JSON.parse(raw);
  if (allowedRoles && allowedRoles.indexOf(session.role) === -1) {
    throw new Error('You do not have permission for this action.');
  }
  cache.put(SESSION_PREFIX + token, raw, SESSION_SECONDS);
  return session;
}

function getDashboardState_(payload) {
  const actor = authorize_(payload);
  const forceFresh = Boolean(payload.forceFresh);
  const cache = CacheService.getScriptCache();
  const dayKey = Utilities.formatDate(new Date(), getTimeZone_(), 'yyyyMMdd');
  const roleCacheKey = CACHE_KEY + '_' + dayKey;

  let state = null;
  if (!forceFresh) {
    const raw = cache.get(roleCacheKey);
    if (raw) state = JSON.parse(raw);
  }
  if (!state) {
    state = buildDashboardState_();
    putCacheSafe_(cache, roleCacheKey, state, DASHBOARD_CACHE_SECONDS);
  }

  state.drafts = getCartDraft_(actor);
  state.purchaseRequests = getPurchaseRequestsForActor_(actor);
  state.pendingApprovalCount = state.purchaseRequests.filter(function(request) {
    return request.status === 'PENDING';
  }).length;

  if (actor.role === 'STOCK_PURCHASER') {
    state.purchases = [];
    state.usage = [];
    state.users = [];
  } else if (actor.role === 'STOCK_MANAGER') {
    state.purchases = [];
    state.users = [];
    state.usage = state.usage.slice(0, 80);
  }

  state.session = {
    userId: actor.userId,
    name: actor.name,
    role: actor.role,
    roleLabel: ROLE_LABELS[actor.role] || actor.role,
    permissions: ROLE_PERMISSIONS[actor.role] || ['overview']
  };
  state.today = dateInfo_();
  return state;
}

function buildDashboardState_() {
  const inventoryRows = getRows_('Inventory');
  const purchaseRows = getRows_('Purchases');
  const usageRows = getRows_('Consumption');
  const userRows = getRows_('Users');
  const inventoryMap = {};

  inventoryRows.forEach(function(row) {
    const id = String(row[0] || '').trim();
    if (!id) return;
    inventoryMap[id] = {
      id: id,
      name: String(row[1] || ''),
      category: String(row[2] || 'Other'),
      unit: String(row[3] || 'unit'),
      min: round2_(num_(row[4])),
      totalIn: 0,
      totalOut: 0,
      totalSpend: 0
    };
  });

  const purchases = [];
  const usage = [];
  const categorySpend = {};
  const roleSpend = {};
  const dailySpend = {};
  const dailyUsage = {};
  const monthKey = Utilities.formatDate(new Date(), getTimeZone_(), 'yyyyMM');
  let monthlyExpenditure = 0;
  let allTimeExpenditure = 0;
  let purchasedQty = 0;
  let usedQty = 0;

  purchaseRows.forEach(function(row) {
    const purchase = purchaseFromRow_(row);
    if (!purchase.txnId) return;
    purchases.push(purchase);
    if (inventoryMap[purchase.itemId]) {
      inventoryMap[purchase.itemId].totalIn += purchase.qty;
      inventoryMap[purchase.itemId].totalSpend += purchase.totalAmount;
    }
    purchasedQty += purchase.qty;
    allTimeExpenditure += purchase.totalAmount;

    const purchaseDate = asDate_(row[1]);
    if (purchaseDate) {
      const thisMonth = Utilities.formatDate(purchaseDate, getTimeZone_(), 'yyyyMM');
      if (thisMonth === monthKey) {
        monthlyExpenditure += purchase.totalAmount;
        const category = inventoryMap[purchase.itemId] ? inventoryMap[purchase.itemId].category : 'Other';
        categorySpend[category] = (categorySpend[category] || 0) + purchase.totalAmount;
        const role = purchase.enteredByRole || 'UNKNOWN';
        roleSpend[role] = (roleSpend[role] || 0) + purchase.totalAmount;
      }
      const day = Utilities.formatDate(purchaseDate, getTimeZone_(), 'yyyy-MM-dd');
      dailySpend[day] = (dailySpend[day] || 0) + purchase.totalAmount;
    }
  });

  usageRows.forEach(function(row) {
    const used = usageFromRow_(row);
    if (!used.txnId) return;
    usage.push(used);
    if (inventoryMap[used.itemId]) inventoryMap[used.itemId].totalOut += used.qty;
    usedQty += used.qty;
    const usageDate = asDate_(row[1]);
    if (usageDate) {
      const day = Utilities.formatDate(usageDate, getTimeZone_(), 'yyyy-MM-dd');
      dailyUsage[day] = (dailyUsage[day] || 0) + used.qty;
    }
  });

  const inventory = Object.keys(inventoryMap).map(function(id) {
    const item = inventoryMap[id];
    item.totalIn = round2_(item.totalIn);
    item.totalOut = round2_(item.totalOut);
    item.totalSpend = round2_(item.totalSpend);
    item.currentBalance = round2_(item.totalIn - item.totalOut);
    item.isLowStock = item.currentBalance <= item.min;
    item.isOutOfStock = item.currentBalance <= 0;
    return item;
  }).sort(function(a, b) { return a.name.localeCompare(b.name); });

  purchases.sort(function(a, b) { return b.timestampMs - a.timestampMs; });
  usage.sort(function(a, b) { return b.timestampMs - a.timestampMs; });

  const activeUsers = userRows.filter(function(row) { return row[0] && isActive_(row[4]); });
  const users = activeUsers.map(function(row) {
    const role = cleanRole_(row[2]);
    return {
      id: String(row[0]),
      name: String(row[1] || ''),
      role: role,
      roleLabel: ROLE_LABELS[role] || role,
      active: true,
      createdAt: formatDateTime_(row[5])
    };
  });

  return {
    inventory: inventory,
    purchases: purchases.slice(0, DASHBOARD_ACTIVITY_LIMIT),
    usage: usage.slice(0, DASHBOARD_ACTIVITY_LIMIT),
    users: users,
    analytics: {
      categorySpend: mapToSeries_(categorySpend),
      roleSpend: mapToSeries_(roleSpend),
      dailySpend: lastDaysSeries_(dailySpend, 7),
      dailyUsage: lastDaysSeries_(dailyUsage, 7),
      stockByCategory: stockCategorySeries_(inventory)
    },
    kpis: {
      totalItems: inventory.length,
      lowStockCount: inventory.filter(function(item) { return item.isLowStock; }).length,
      outOfStockCount: inventory.filter(function(item) { return item.isOutOfStock; }).length,
      monthlyExpenditure: round2_(monthlyExpenditure),
      allTimeExpenditure: round2_(allTimeExpenditure),
      purchasedQty: round2_(purchasedQty),
      usedQty: round2_(usedQty),
      activeUsers: activeUsers.length
    }
  };
}

function checkoutPurchaseCart_(payload) {
  const actor = authorize_(payload, ['STOCK_MANAGER', 'STOCK_PURCHASER']);
  const items = Array.isArray(payload.items) ? payload.items : [];
  if (!items.length) throw new Error('Add at least one item to the purchase cart.');
  if (items.length > 100) throw new Error('A purchase cart can contain at most 100 lines.');

  const supplier = String(payload.supplierName || '').trim() || 'General Market';
  const billRef = String(payload.billRef || '').trim();
  const inventoryIndex = getInventoryIndex_();
  const normalizedItems = items.map(function(line, index) {
    const itemId = String(line.itemId || '').trim();
    const item = inventoryIndex[itemId];
    if (!item) throw new Error('Purchase line ' + (index + 1) + ' has an invalid item.');
    const qty = positiveNumber_(line.qty, 'Quantity for ' + item.name);
    const totalCost = positiveNumber_(line.totalCost, 'Total cost for ' + item.name);
    return {
      item: item,
      qty: qty,
      totalCost: totalCost,
      unitCost: totalCost / qty
    };
  });
  const receiptUrl = payload.receipt && payload.receipt.dataUrl
    ? saveReceipt_(payload.receipt, billRef, actor)
    : '';

  if (actor.role === 'STOCK_PURCHASER') {
    const request = createPurchaseRequest_(
      actor,
      normalizedItems,
      supplier,
      billRef,
      receiptUrl
    );
    clearDraftSection_(actor.userId, 'purchase');
    logAudit_(actor, 'SUBMIT_PURCHASE_REQUEST', request.requestId + ' | ₹' + request.total);
    return request;
  }

  const now = new Date();
  const batchId = 'PUR-' + Utilities.formatDate(now, getTimeZone_(), 'yyyyMMdd-HHmmss') + '-' + randomCode_(3);
  const rows = [];
  let batchTotal = 0;

  normalizedItems.forEach(function(line, index) {
    const item = line.item;
    const qty = line.qty;
    const unitCost = line.unitCost;
    const total = line.totalCost;
    batchTotal += total;
    rows.push([
      batchId + '-' + String(index + 1).padStart(2, '0'),
      now,
      item.id,
      item.name,
      supplier,
      qty,
      unitCost,
      total,
      billRef,
      receiptUrl,
      'UNPAID',
      actor.name,
      batchId,
      actor.userId,
      actor.role
    ]);
  });

  withLock_(function() {
    const sheet = getDb_().getSheetByName('Purchases');
    sheet.getRange(sheet.getLastRow() + 1, 1, rows.length, rows[0].length).setValues(rows);
  });

  logAudit_(actor, 'PURCHASE_CART_CHECKOUT', batchId + ' | ' + rows.length + ' items | ₹' + round2_(batchTotal));
  clearDraftSection_(actor.userId, 'purchase');
  invalidateCache_();
  return {
    message: rows.length + ' purchase item(s) added to inventory.',
    batchId: batchId,
    timestamp: formatDateTime_(now),
    total: round2_(batchTotal),
    receiptUrl: receiptUrl
  };
}

function checkoutIssueCart_(payload) {
  const actor = authorize_(payload, ['STOCK_MANAGER']);
  const items = Array.isArray(payload.items) ? payload.items : [];
  if (!items.length) throw new Error('Add at least one item to the use-stock cart.');
  if (items.length > 100) throw new Error('A use-stock cart can contain at most 100 lines.');

  const allowedPurposes = ['BREAKFAST', 'LUNCH', 'DINNER', 'OTHER'];
  const purposeCode = String(payload.purpose || '').trim().toUpperCase();
  if (allowedPurposes.indexOf(purposeCode) === -1) {
    throw new Error('Select Breakfast, Lunch, Dinner, or Other.');
  }
  const purpose = purposeCode.charAt(0) + purposeCode.slice(1).toLowerCase();
  const memberCount = Math.round(positiveNumber_(payload.memberCount, 'Member count'));
  const notes = '';
  const inventoryIndex = getInventoryIndex_();
  const requested = {};

  items.forEach(function(line, index) {
    const itemId = String(line.itemId || '').trim();
    const item = inventoryIndex[itemId];
    if (!item) throw new Error('Use-stock line ' + (index + 1) + ' has an invalid item.');
    const qty = positiveNumber_(line.qty, 'Quantity for ' + item.name);
    requested[itemId] = round2_((requested[itemId] || 0) + qty);
  });

  const now = new Date();
  const batchId = 'USE-' + Utilities.formatDate(now, getTimeZone_(), 'yyyyMMdd-HHmmss') + '-' + randomCode_(3);
  const rows = items.map(function(line, index) {
    const item = inventoryIndex[String(line.itemId)];
    return [
      batchId + '-' + String(index + 1).padStart(2, '0'),
      now,
      item.id,
      item.name,
      round2_(num_(line.qty)),
      purpose,
      actor.name,
      batchId,
      actor.userId,
      actor.role,
      notes,
      memberCount
    ];
  });

  // Check balances and append inside the same lock to prevent concurrent over-issue.
  withLock_(function() {
    HMS_ROWS_MEMO = {};
    const balances = getCurrentBalances_();
    Object.keys(requested).forEach(function(itemId) {
      if (requested[itemId] > (balances[itemId] || 0)) {
        throw new Error(
          inventoryIndex[itemId].name + ': only ' + round2_(balances[itemId] || 0) +
          ' ' + inventoryIndex[itemId].unit + ' is available.'
        );
      }
    });
    const sheet = getDb_().getSheetByName('Consumption');
    sheet.getRange(sheet.getLastRow() + 1, 1, rows.length, rows[0].length).setValues(rows);
  });

  logAudit_(actor, 'ISSUE_CART_CHECKOUT', batchId + ' | ' + rows.length + ' items | ' + purpose);
  clearDraftSection_(actor.userId, 'issue');
  invalidateCache_();
  return {
    message: rows.length + ' used-stock item(s) recorded.',
    batchId: batchId,
    timestamp: formatDateTime_(now)
  };
}

function saveCartDraft_(payload) {
  const actor = authorize_(payload, ['STOCK_MANAGER', 'STOCK_PURCHASER']);
  const purchaseCart = sanitizeDraftCart_(payload.purchaseCart, 'purchase');
  const issueCart = actor.role === 'STOCK_MANAGER'
    ? sanitizeDraftCart_(payload.issueCart, 'issue')
    : [];
  const purchaseForm = sanitizePurchaseForm_(payload.purchaseForm);
  const issueForm = actor.role === 'STOCK_MANAGER'
    ? sanitizeIssueForm_(payload.issueForm)
    : { purpose: '', memberCount: '' };
  const values = [[
    actor.userId,
    actor.role,
    JSON.stringify(purchaseCart),
    JSON.stringify(issueCart),
    JSON.stringify(purchaseForm),
    JSON.stringify(issueForm),
    new Date()
  ]];

  withLock_(function() {
    const sheet = getDb_().getSheetByName('CartDrafts');
    const rowNumber = findDraftRow_(sheet, actor.userId);
    if (rowNumber) sheet.getRange(rowNumber, 1, 1, values[0].length).setValues(values);
    else sheet.getRange(sheet.getLastRow() + 1, 1, 1, values[0].length).setValues(values);
  });
  return { saved: true };
}

function getCartDraft_(actor) {
  const empty = {
    purchaseCart: [],
    issueCart: [],
    purchaseForm: { supplierName: '', billRef: '', receipt: null, receiptMeta: '' },
    issueForm: { purpose: '', memberCount: '' }
  };
  const sheet = getDb_().getSheetByName('CartDrafts');
  const rowNumber = findDraftRow_(sheet, actor.userId);
  if (!rowNumber) return empty;
  const row = sheet.getRange(rowNumber, 1, 1, 7).getValues()[0];
  return {
    purchaseCart: parseJson_(row[2], []),
    issueCart: actor.role === 'STOCK_MANAGER' ? parseJson_(row[3], []) : [],
    purchaseForm: parseJson_(row[4], empty.purchaseForm),
    issueForm: actor.role === 'STOCK_MANAGER'
      ? parseJson_(row[5], empty.issueForm)
      : empty.issueForm
  };
}

function clearDraftSection_(userId, section) {
  withLock_(function() {
    const sheet = getDb_().getSheetByName('CartDrafts');
    const rowNumber = findDraftRow_(sheet, userId);
    if (!rowNumber) return;
    const row = sheet.getRange(rowNumber, 1, 1, 7).getValues()[0];
    if (section === 'purchase') {
      row[2] = '[]';
      row[4] = JSON.stringify({
        supplierName: '', billRef: '', receipt: null, receiptMeta: ''
      });
    } else if (section === 'issue') {
      row[3] = '[]';
      row[5] = JSON.stringify({ purpose: '', memberCount: '' });
    }
    row[6] = new Date();
    sheet.getRange(rowNumber, 1, 1, 7).setValues([row]);
  });
}

function findDraftRow_(sheet, userId) {
  if (!sheet || sheet.getLastRow() < 2) return 0;
  const ids = sheet.getRange(2, 1, sheet.getLastRow() - 1, 1).getValues();
  for (let i = 0; i < ids.length; i++) {
    if (String(ids[i][0] || '').trim() === String(userId || '').trim()) return i + 2;
  }
  return 0;
}

function sanitizeDraftCart_(cart, type) {
  if (!Array.isArray(cart)) return [];
  return cart.slice(0, 100).map(function(line) {
    const clean = {
      itemId: String(line.itemId || ''),
      name: String(line.name || ''),
      unit: String(line.unit || ''),
      qty: round2_(Math.max(0, num_(line.qty)))
    };
    if (type === 'purchase') {
      clean.totalCost = round2_(Math.max(
        0,
        num_(line.totalCost) || (num_(line.qty) * num_(line.unitCost))
      ));
    }
    else clean.available = round2_(Math.max(0, num_(line.available)));
    return clean;
  }).filter(function(line) { return line.itemId; });
}

function sanitizePurchaseForm_(form) {
  form = form || {};
  const receipt = form.receipt && String(form.receipt.dataUrl || '').length < 40000
    ? form.receipt
    : null;
  return {
    supplierName: String(form.supplierName || '').slice(0, 150),
    billRef: String(form.billRef || '').slice(0, 100),
    receipt: receipt,
    receiptMeta: receipt ? String(form.receiptMeta || '').slice(0, 200) : ''
  };
}

function sanitizeIssueForm_(form) {
  form = form || {};
  return {
    purpose: String(form.purpose || '').slice(0, 30),
    memberCount: String(form.memberCount || '').slice(0, 10)
  };
}

function createPurchaseRequest_(actor, normalizedItems, supplier, billRef, receiptUrl) {
  const now = new Date();
  const requestId = 'REQ-' + Utilities.formatDate(now, getTimeZone_(), 'yyyyMMdd-HHmmss') + '-' + randomCode_(3);
  const items = normalizedItems.map(function(line) {
    return {
      itemId: line.item.id,
      name: line.item.name,
      unit: line.item.unit,
      qty: line.qty,
      unitCost: line.unitCost,
      total: line.totalCost
    };
  });
  const total = round2_(items.reduce(function(sum, item) { return sum + item.total; }, 0));
  const row = [
    requestId, now, JSON.stringify(items), supplier, billRef, receiptUrl, total,
    actor.name, actor.userId, actor.role, 'PENDING', '', '', '', ''
  ];
  withLock_(function() {
    const sheet = getDb_().getSheetByName('PurchaseRequests');
    sheet.getRange(sheet.getLastRow() + 1, 1, 1, row.length).setValues([row]);
  });
  return {
    message: 'Purchase request sent to the Stock Manager for approval.',
    requestId: requestId,
    batchId: requestId,
    timestamp: formatDateTime_(now),
    total: total,
    pendingApproval: true
  };
}

function getPurchaseRequestsForActor_(actor) {
  if (['OWNER', 'STOCK_MANAGER', 'STOCK_PURCHASER'].indexOf(actor.role) === -1) return [];
  const rows = getRows_('PurchaseRequests').map(purchaseRequestFromRow_).filter(function(row) {
    if (!row.requestId) return false;
    return actor.role === 'OWNER' || actor.role === 'STOCK_MANAGER' || row.requestedById === actor.userId;
  });
  rows.sort(function(a, b) { return b.submittedAtMs - a.submittedAtMs; });
  return rows.slice(0, DASHBOARD_REQUEST_LIMIT);
}

function purchaseRequestFromRow_(row) {
  const submitted = asDate_(row[1]);
  const reviewed = asDate_(row[11]);
  return {
    requestId: String(row[0] || ''),
    submittedAt: formatDateTime_(submitted),
    submittedAtMs: submitted ? submitted.getTime() : 0,
    items: parseJson_(row[2], []),
    supplier: String(row[3] || ''),
    billRef: String(row[4] || ''),
    receiptUrl: String(row[5] || ''),
    total: round2_(num_(row[6])),
    requestedBy: String(row[7] || ''),
    requestedById: String(row[8] || ''),
    requestedByRole: cleanRole_(row[9]),
    status: String(row[10] || 'PENDING').toUpperCase(),
    reviewedAt: formatDateTime_(reviewed),
    reviewedBy: String(row[12] || ''),
    reviewNote: String(row[14] || '')
  };
}

function reviewPurchaseRequest_(payload, approve) {
  const actor = authorize_(payload, ['STOCK_MANAGER']);
  const requestId = String(payload.requestId || '').trim();
  if (!requestId) throw new Error('Select a purchase request.');
  const sheet = getDb_().getSheetByName('PurchaseRequests');
  const rows = getRows_('PurchaseRequests');
  const index = rows.findIndex(function(row) { return String(row[0] || '') === requestId; });
  if (index === -1) throw new Error('The purchase request was not found.');
  const request = purchaseRequestFromRow_(rows[index]);
  if (request.status !== 'PENDING') throw new Error('This request has already been reviewed.');
  const now = new Date();
  const note = String(payload.note || '').trim().slice(0, 250);

  if (!approve) {
    withLock_(function() {
      const liveStatus = String(sheet.getRange(index + 2, 11).getValue() || '').toUpperCase();
      if (liveStatus !== 'PENDING') throw new Error('This request has already been reviewed.');
      sheet.getRange(index + 2, 11, 1, 5).setValues([[
        'REJECTED', now, actor.name, actor.userId, note
      ]]);
    });
    logAudit_(actor, 'REJECT_PURCHASE_REQUEST', requestId);
    invalidateCache_();
    return { message: requestId + ' rejected.', requestId: requestId };
  }

  const inventoryIndex = getInventoryIndex_();
  const items = request.items.map(function(line, itemIndex) {
    const item = inventoryIndex[String(line.itemId || '')];
    if (!item) throw new Error('Request item ' + (itemIndex + 1) + ' no longer exists.');
    const qty = positiveNumber_(line.qty, 'Quantity for ' + item.name);
    const totalCost = positiveNumber_(line.total, 'Total cost for ' + item.name);
    return {
      item: item,
      qty: qty,
      totalCost: totalCost,
      unitCost: totalCost / qty
    };
  });
  const batchId = 'PUR-' + Utilities.formatDate(now, getTimeZone_(), 'yyyyMMdd-HHmmss') + '-' + randomCode_(3);
  const purchaseRows = items.map(function(line, itemIndex) {
    return [
      batchId + '-' + String(itemIndex + 1).padStart(2, '0'),
      now,
      line.item.id,
      line.item.name,
      request.supplier,
      line.qty,
      line.unitCost,
      line.totalCost,
      request.billRef,
      request.receiptUrl,
      'UNPAID',
      request.requestedBy,
      batchId,
      request.requestedById,
      request.requestedByRole,
      actor.name,
      now,
      requestId
    ];
  });

  withLock_(function() {
    const liveStatus = String(sheet.getRange(index + 2, 11).getValue() || '').toUpperCase();
    if (liveStatus !== 'PENDING') throw new Error('This request has already been reviewed.');
    const purchases = getDb_().getSheetByName('Purchases');
    purchases.getRange(purchases.getLastRow() + 1, 1, purchaseRows.length, purchaseRows[0].length).setValues(purchaseRows);
    sheet.getRange(index + 2, 11, 1, 5).setValues([[
      'APPROVED', now, actor.name, actor.userId, note
    ]]);
  });
  logAudit_(actor, 'APPROVE_PURCHASE_REQUEST', requestId + ' | ' + batchId);
  invalidateCache_();
  return {
    message: requestId + ' approved and added to inventory.',
    requestId: requestId,
    batchId: batchId,
    timestamp: formatDateTime_(now)
  };
}

function createInventoryItem_(payload) {
  const actor = authorize_(payload, ['STOCK_MANAGER', 'STOCK_PURCHASER']);
  const name = String(payload.name || '').trim();
  const category = String(payload.category || '').trim();
  const unit = String(payload.unit || '').trim();
  const min = nonNegativeNumber_(payload.min, 'Minimum stock level');
  if (!name || !category || !unit) throw new Error('Item name, category, and unit are required.');

  let id = '';
  const now = new Date();
  withLock_(function() {
    const sheet = getDb_().getSheetByName('Inventory');
    const lastRow = sheet.getLastRow();
    const rows = lastRow > 1
      ? sheet.getRange(2, 1, lastRow - 1, Math.max(8, sheet.getLastColumn())).getValues()
      : [];
    if (rows.some(function(row) { return String(row[1]).trim().toLowerCase() === name.toLowerCase(); })) {
      throw new Error(name + ' already exists in inventory.');
    }
    const maxNumber = rows.reduce(function(max, row) {
      const match = String(row[0] || '').match(/(\d+)$/);
      return match ? Math.max(max, Number(match[1])) : max;
    }, 0);
    id = 'ITM-' + String(maxNumber + 1).padStart(3, '0');
    sheet.getRange(lastRow + 1, 1, 1, 8)
      .setValues([[id, name, category, unit, min, now, actor.name, actor.role]]);
  });
  logAudit_(actor, 'ADD_INVENTORY_ITEM', id + ' | ' + name);
  invalidateCache_();
  return { message: name + ' added to All Inventory Items.', itemId: id };
}

function addUser_(payload) {
  const actor = authorize_(payload, ['OWNER']);
  const name = String(payload.name || '').trim();
  const role = cleanRole_(payload.role);
  const pin = String(payload.pin || '').trim();
  const allowed = ['OWNER', 'STOCK_MANAGER', 'STOCK_PURCHASER'];
  if (!name) throw new Error('Enter the user name.');
  if (allowed.indexOf(role) === -1) throw new Error('Select a valid worker role.');
  if (!/^\d{4}$/.test(pin)) throw new Error('The PIN must contain exactly 4 digits.');

  let id = '';
  withLock_(function() {
    const sheet = getDb_().getSheetByName('Users');
    const lastRow = sheet.getLastRow();
    const rows = lastRow > 1
      ? sheet.getRange(2, 1, lastRow - 1, Math.max(6, sheet.getLastColumn())).getValues()
      : [];
    if (rows.some(function(row) {
      return cleanRole_(row[2]) === role && String(row[3] || '').trim() === pin && isActive_(row[4]);
    })) {
      throw new Error('This PIN is already used by another active ' + (ROLE_LABELS[role] || role) + '.');
    }
    const maxNumber = rows.reduce(function(max, row) {
      const match = String(row[0] || '').match(/(\d+)$/);
      return match ? Math.max(max, Number(match[1])) : max;
    }, 0);
    id = 'USR-' + String(maxNumber + 1).padStart(3, '0');
    const targetRow = lastRow + 1;
    sheet.getRange(targetRow, 4).setNumberFormat('@');
    sheet.getRange(targetRow, 1, 1, 6)
      .setValues([[id, name, role, pin, true, new Date()]]);
  });
  logAudit_(actor, 'ADD_USER', id + ' | ' + name + ' | ' + role);
  invalidateCache_();
  return {
    message: name + ' created with a ' + ROLE_LABELS[role] + ' dashboard.',
    userId: id
  };
}

function updateUserPin_(payload) {
  const actor = authorize_(payload, ['OWNER']);
  const userId = String(payload.userId || '').trim().toUpperCase();
  const pin = String(payload.pin || '').trim();
  if (!userId) throw new Error('Select a user to update.');
  if (!/^\d{4}$/.test(pin)) throw new Error('The PIN must contain exactly 4 digits.');

  let role = '';
  let displayName = userId;
  withLock_(function() {
    const sheet = getDb_().getSheetByName('Users');
    const lastRow = sheet.getLastRow();
    const rows = lastRow > 1
      ? sheet.getRange(2, 1, lastRow - 1, Math.max(6, sheet.getLastColumn())).getValues()
      : [];
    const rowIndex = rows.findIndex(function(row) {
      return String(row[0] || '').trim().toUpperCase() === userId;
    });
    if (rowIndex === -1) throw new Error('The selected user was not found.');

    role = cleanRole_(rows[rowIndex][2]);
    displayName = String(rows[rowIndex][1] || userId);
    if (!ROLE_LABELS[role] || !isActive_(rows[rowIndex][4])) {
      throw new Error('Only active supported users can have their PIN changed.');
    }
    const duplicate = rows.some(function(row, index) {
      return index !== rowIndex && cleanRole_(row[2]) === role &&
        String(row[3] || '').trim() === pin && isActive_(row[4]);
    });
    if (duplicate) throw new Error('This PIN is already used by another active ' + ROLE_LABELS[role] + '.');

    const pinCell = sheet.getRange(rowIndex + 2, 4);
    pinCell.setNumberFormat('@');
    pinCell.setValue(pin);
  });
  logAudit_(actor, 'UPDATE_USER_PIN', userId + ' | ' + ROLE_LABELS[role]);
  invalidateCache_();
  return { message: 'PIN updated for ' + displayName + '.' };
}

function generatePdfReport_(payload) {
  const actor = authorize_(payload, ['OWNER']);
  const state = buildDashboardState_();
  const allPurchases = getRows_('Purchases').map(purchaseFromRow_).filter(function(item) {
    return item.txnId;
  }).sort(function(a, b) { return b.timestampMs - a.timestampMs; });
  const allUsage = getRows_('Consumption').map(usageFromRow_).filter(function(item) {
    return item.txnId;
  }).sort(function(a, b) { return b.timestampMs - a.timestampMs; });
  const now = new Date();
  const stamp = Utilities.formatDate(now, getTimeZone_(), 'yyyyMMdd-HHmmss');
  const displayStamp = formatDateTime_(now);
  const title = 'HMS Complete Stock Report - ' + stamp;
  const doc = DocumentApp.create(title);
  const body = doc.getBody();

  body.setMarginTop(16).setMarginBottom(16).setMarginLeft(18).setMarginRight(18);
  body.appendParagraph('HOSTEL INVENTORY MANAGEMENT SYSTEM')
    .setHeading(DocumentApp.ParagraphHeading.TITLE)
    .setForegroundColor('#0f766e');
  body.appendParagraph('Complete Stock, Purchase and Usage Report')
    .setHeading(DocumentApp.ParagraphHeading.HEADING1);
  body.appendParagraph('Generated: ' + displayStamp + '   |   Generated by: ' + actor.name);
  body.appendHorizontalRule();

  body.appendParagraph('1. Purchased Stock').setHeading(DocumentApp.ParagraphHeading.HEADING2);
  const purchaseTable = [['Timestamp', 'Batch', 'Item', 'Qty', 'Total Cost', 'Supplier', 'Bill', 'Entered By', 'Role']];
  allPurchases.forEach(function(item) {
    purchaseTable.push([
      item.timestamp, item.batchId, item.itemName, String(item.qty), moneyText_(item.totalAmount),
      item.supplier, item.billRef || '-', item.enteredBy,
      ROLE_LABELS[item.enteredByRole] || item.enteredByRole || '-'
    ]);
  });
  styleDocTable_(body.appendTable(purchaseTable), true);
  body.appendParagraph(
    'Purchased quantity sum: ' + allPurchases.reduce(function(sum, item) { return round2_(sum + item.qty); }, 0) +
    '   |   Purchase cost sum: ' + moneyText_(allPurchases.reduce(function(sum, item) { return round2_(sum + item.totalAmount); }, 0))
  );

  body.appendParagraph('2. Used Stock').setHeading(DocumentApp.ParagraphHeading.HEADING2);
  const usageTable = [['Timestamp', 'Batch', 'Item', 'Qty', 'Purpose', 'Members', 'Entered By', 'Role']];
  allUsage.forEach(function(item) {
    usageTable.push([
      item.timestamp, item.batchId, item.itemName, String(item.qty), item.purpose,
      String(item.memberCount || 0), item.enteredBy,
      ROLE_LABELS[item.enteredByRole] || item.enteredByRole || '-'
    ]);
  });
  styleDocTable_(body.appendTable(usageTable), true);
  body.appendParagraph('Used-stock sum: ' + allUsage.reduce(function(sum, item) {
    return round2_(sum + item.qty);
  }, 0));

  body.appendParagraph('3. Available Stock').setHeading(DocumentApp.ParagraphHeading.HEADING2);
  const stockTable = [['Item ID', 'Item', 'Category', 'Unit', 'Purchased', 'Used', 'Balance', 'Minimum', 'Status']];
  state.inventory.forEach(function(item) {
    stockTable.push([
      item.id, item.name, item.category, item.unit,
      String(item.totalIn), String(item.totalOut), String(item.currentBalance),
      String(item.min), item.isOutOfStock ? 'OUT OF STOCK' : (item.isLowStock ? 'LOW' : 'OK')
    ]);
  });
  styleDocTable_(body.appendTable(stockTable), true);
  body.appendParagraph('Available-stock sum: ' + state.inventory.reduce(function(sum, item) {
    return round2_(sum + Math.max(0, item.currentBalance));
  }, 0));

  body.appendParagraph('\nVerification & Signatures').setHeading(DocumentApp.ParagraphHeading.HEADING2);
  body.appendParagraph('\n________________________     ________________________     ________________________');
  body.appendParagraph('Owner Signature                    Stock Manager Signature          Stock Purchaser Signature');
  body.appendParagraph('Date: ____________                 Date: ____________                 Date: ____________');
  body.appendParagraph('\nSystem-generated report. Quantities and costs are calculated from the Google Sheets transaction records.');
  doc.saveAndClose();

  const pdfBlob = DriveApp.getFileById(doc.getId()).getAs(MimeType.PDF).setName(title + '.pdf');
  const reportFile = getChildFolder_(REPORT_FOLDER_NAME).createFile(pdfBlob);
  DriveApp.getFileById(doc.getId()).setTrashed(true);
  logAudit_(actor, 'GENERATE_PDF_REPORT', reportFile.getName());

  return {
    message: 'Complete PDF report generated successfully.',
    name: reportFile.getName(),
    url: reportFile.getUrl(),
    timestamp: displayStamp
  };
}

function repairPurchaseTotals() {
  setupHMS_();
  const result = repairPurchaseTotalsInternal_();
  showSpreadsheetToast_(result.message, 'HMS Portal', 6);
}

function repairPurchaseTotals_(payload) {
  const actor = authorize_(payload, ['OWNER']);
  const result = repairPurchaseTotalsInternal_();
  logAudit_(actor, 'REPAIR_PURCHASE_TOTALS', result.message);
  return result;
}

function repairPurchaseTotalsInternal_() {
  const sheet = getDb_().getSheetByName('Purchases');
  const lastRow = sheet.getLastRow();
  if (lastRow < 2) return { message: 'No purchase rows needed repair.', updatedRows: 0 };
  const range = sheet.getRange(2, 6, lastRow - 1, 4);
  const values = range.getValues();
  let updated = 0;

  values.forEach(function(row) {
    const qty = num_(row[0]);
    const unitCost = num_(row[1]);
    const oldTotal = num_(row[2]);
    if (qty > 0 && row[1] !== '' && row[1] !== null && unitCost >= 0) {
      const correct = round2_(qty * unitCost);
      row[0] = round2_(qty);
      row[1] = unitCost;
      row[2] = oldTotal > 0 ? round2_(oldTotal) : correct;
      if (oldTotal <= 0 && Math.abs(oldTotal - correct) > 0.009) updated++;
    }
  });
  range.setValues(values);
  invalidateCache_();
  return { message: updated + ' missing purchase total(s) corrected.', updatedRows: updated };
}

function purchaseFromRow_(row) {
  const qty = round2_(num_(row[5]));
  const unitCost = num_(row[6]);
  const storedTotal = round2_(num_(row[7]));
  const hasUnitCost = row[6] !== '' && row[6] !== null && typeof row[6] !== 'undefined';
  const total = storedTotal > 0
    ? storedTotal
    : (qty > 0 && hasUnitCost && unitCost >= 0 ? round2_(qty * unitCost) : 0);
  const enteredBy = String(row[11] || 'Legacy Entry');
  const inferredRole = cleanRole_(row[14] || inferRole_(enteredBy));
  const date = asDate_(row[1]);
  return {
    txnId: String(row[0] || ''),
    timestamp: formatDateTime_(date),
    timestampMs: date ? date.getTime() : 0,
    itemId: String(row[2] || ''),
    itemName: String(row[3] || ''),
    supplier: String(row[4] || 'General Market'),
    qty: qty,
    unitCost: unitCost,
    totalAmount: total,
    billRef: String(row[8] || ''),
    receiptUrl: String(row[9] || ''),
    paymentStatus: String(row[10] || 'UNPAID'),
    enteredBy: enteredBy,
    batchId: String(row[12] || row[0] || ''),
    enteredById: String(row[13] || ''),
    enteredByRole: inferredRole,
    approvedBy: String(row[15] || ''),
    approvedAt: formatDateTime_(row[16]),
    requestId: String(row[17] || '')
  };
}

function usageFromRow_(row) {
  const date = asDate_(row[1]);
  const enteredBy = String(row[6] || 'Legacy Entry');
  return {
    txnId: String(row[0] || ''),
    timestamp: formatDateTime_(date),
    timestampMs: date ? date.getTime() : 0,
    itemId: String(row[2] || ''),
    itemName: String(row[3] || ''),
    qty: round2_(num_(row[4])),
    purpose: String(row[5] || 'General hostel use'),
    enteredBy: enteredBy,
    batchId: String(row[7] || row[0] || ''),
    enteredById: String(row[8] || ''),
    enteredByRole: cleanRole_(row[9] || inferRole_(enteredBy)),
    notes: String(row[10] || ''),
    memberCount: Math.max(0, Math.round(num_(row[11])))
  };
}

function getInventoryIndex_() {
  const index = {};
  getRows_('Inventory').forEach(function(row) {
    const id = String(row[0] || '').trim();
    if (!id) return;
    index[id] = {
      id: id,
      name: String(row[1] || ''),
      category: String(row[2] || ''),
      unit: String(row[3] || 'unit'),
      min: num_(row[4])
    };
  });
  return index;
}

function getCurrentBalances_() {
  const balances = {};
  Object.keys(getInventoryIndex_()).forEach(function(id) { balances[id] = 0; });
  getRows_('Purchases').forEach(function(row) {
    const id = String(row[2] || '');
    if (Object.prototype.hasOwnProperty.call(balances, id)) balances[id] += num_(row[5]);
  });
  getRows_('Consumption').forEach(function(row) {
    const id = String(row[2] || '');
    if (Object.prototype.hasOwnProperty.call(balances, id)) balances[id] -= num_(row[4]);
  });
  Object.keys(balances).forEach(function(id) { balances[id] = round2_(balances[id]); });
  return balances;
}

function saveReceipt_(receipt, billRef, actor) {
  const dataUrl = String(receipt.dataUrl || '');
  const match = dataUrl.match(/^data:(image\/[a-zA-Z0-9.+-]+);base64,(.+)$/);
  if (!match) throw new Error('The bill photo format is invalid.');
  const bytes = Utilities.base64Decode(match[2]);
  if (bytes.length > MAX_RECEIPT_BYTES) {
    throw new Error('The compressed bill photo is larger than 20 KB. Please choose a clearer or smaller photo.');
  }
  const ext = match[1].indexOf('png') !== -1 ? '.png' : '.jpg';
  const safeBill = safeFilePart_(billRef || 'NO-BILL');
  const name = Utilities.formatDate(new Date(), getTimeZone_(), 'yyyyMMdd-HHmmss') + '-' + safeBill + '-' + safeFilePart_(actor.name) + ext;
  const blob = Utilities.newBlob(bytes, match[1], name);
  return getChildFolder_(RECEIPT_FOLDER_NAME).createFile(blob).getUrl();
}

function getPurchaseBill_(payload) {
  authorize_(payload, ['OWNER']);
  const txnId = String(payload.txnId || '').trim();
  const requestId = String(payload.requestId || '').trim();
  if (!txnId && !requestId) throw new Error('The purchase bill reference is missing.');

  let receiptUrl = '';
  let billRef = '';
  if (txnId) {
    const row = getRows_('Purchases').find(function(value) {
      return String(value[0] || '').trim() === txnId;
    });
    if (!row) throw new Error('The purchase transaction could not be found.');
    receiptUrl = String(row[9] || '').trim();
    billRef = String(row[8] || '');
  } else {
    const row = getRows_('PurchaseRequests').find(function(value) {
      return String(value[0] || '').trim() === requestId;
    });
    if (!row) throw new Error('The purchase request could not be found.');
    receiptUrl = String(row[5] || '').trim();
    billRef = String(row[4] || '');
  }
  if (!receiptUrl) throw new Error('No bill photo was uploaded for this purchase.');

  const fileIdMatch = receiptUrl.match(/[-\w]{25,}/);
  if (!fileIdMatch) throw new Error('The stored bill file reference is invalid.');

  const file = DriveApp.getFileById(fileIdMatch[0]);
  const blob = file.getBlob();
  const mimeType = blob.getContentType() || 'image/jpeg';
  if (mimeType.indexOf('image/') !== 0) {
    throw new Error('The stored bill is not an image file.');
  }

  return {
    name: file.getName(),
    billRef: billRef,
    dataUrl: 'data:' + mimeType + ';base64,' + Utilities.base64Encode(blob.getBytes())
  };
}

function getChildFolder_(childName) {
  const properties = PropertiesService.getScriptProperties();
  const childKey = 'HMS_FOLDER_' + safeFilePart_(childName).toUpperCase();
  const cachedChild = getFolderByStoredId_(properties.getProperty(childKey));
  if (cachedChild) return cachedChild;

  const rootKey = 'HMS_FOLDER_ROOT';
  let root = getFolderByStoredId_(properties.getProperty(rootKey));
  if (!root) {
    const rootMatches = DriveApp.getFoldersByName(ROOT_FOLDER_NAME);
    root = rootMatches.hasNext() ? rootMatches.next() : DriveApp.createFolder(ROOT_FOLDER_NAME);
    properties.setProperty(rootKey, root.getId());
  }

  const children = root.getFoldersByName(childName);
  const child = children.hasNext() ? children.next() : root.createFolder(childName);
  properties.setProperty(childKey, child.getId());
  return child;
}

function getFolderByStoredId_(folderId) {
  if (!folderId) return null;
  try {
    const folder = DriveApp.getFolderById(folderId);
    return folder.isTrashed() ? null : folder;
  } catch (error) {
    return null;
  }
}

function getRows_(sheetName) {
  if (Object.prototype.hasOwnProperty.call(HMS_ROWS_MEMO, sheetName)) {
    return HMS_ROWS_MEMO[sheetName];
  }
  const sheet = getDb_().getSheetByName(sheetName);
  if (!sheet || sheet.getLastRow() < 2) {
    HMS_ROWS_MEMO[sheetName] = [];
    return HMS_ROWS_MEMO[sheetName];
  }
  HMS_ROWS_MEMO[sheetName] = sheet
    .getRange(2, 1, sheet.getLastRow() - 1, sheet.getLastColumn())
    .getValues();
  return HMS_ROWS_MEMO[sheetName];
}

function showSpreadsheetToast_(message, title, seconds) {
  try {
    const spreadsheet = SpreadsheetApp.getActiveSpreadsheet() || getDb_();
    if (spreadsheet && typeof spreadsheet.toast === 'function') {
      spreadsheet.toast(message, title || 'HMS Portal', seconds || 5);
    }
  } catch (error) {
    console.log('Toast skipped: ' + error.message);
  }
}

function logAudit_(actor, action, details) {
  try {
    const sheet = getDb_().getSheetByName('AuditLogs');
    sheet.getRange(sheet.getLastRow() + 1, 1, 1, 6).setValues([[
      new Date(), actor.userId || '', actor.name || '', actor.role || '', action, details || ''
    ]]);
  } catch (error) {
    console.error('Audit log failed: ' + error.message);
  }
}

function invalidateCache_() {
  HMS_ROWS_MEMO = {};
  CacheService.getScriptCache().removeAll([
    CACHE_KEY + '_' + Utilities.formatDate(new Date(), getTimeZone_(), 'yyyyMMdd'),
    CACHE_KEY + '_' + Utilities.formatDate(new Date(Date.now() - 86400000), getTimeZone_(), 'yyyyMMdd')
  ]);
}

function putCacheSafe_(cache, key, value, seconds) {
  try {
    const json = JSON.stringify(value);
    if (Utilities.newBlob(json).getBytes().length <= 95 * 1024) {
      cache.put(key, json, seconds);
    }
  } catch (error) {
    console.log('Dashboard cache skipped: ' + error.message);
  }
}

function withLock_(callback) {
  const lock = LockService.getScriptLock();
  lock.waitLock(15000);
  try {
    return callback();
  } finally {
    lock.releaseLock();
  }
}

function dateInfo_() {
  const now = new Date();
  const tz = getTimeZone_();
  return {
    iso: now.toISOString(),
    dateLabel: Utilities.formatDate(now, tz, 'EEEE, dd MMMM yyyy'),
    timeLabel: Utilities.formatDate(now, tz, 'hh:mm:ss a'),
    timeZone: tz,
    dayKey: Utilities.formatDate(now, tz, 'yyyy-MM-dd')
  };
}

function getTimeZone_() {
  return HMS_TIME_ZONE;
}

function lastDaysSeries_(dailyMap, count) {
  const result = [];
  const tz = getTimeZone_();
  for (let offset = count - 1; offset >= 0; offset--) {
    const date = new Date(Date.now() - offset * 86400000);
    const key = Utilities.formatDate(date, tz, 'yyyy-MM-dd');
    result.push({
      label: Utilities.formatDate(date, tz, 'dd MMM'),
      value: round2_(dailyMap[key] || 0)
    });
  }
  return result;
}

function stockCategorySeries_(inventory) {
  const map = {};
  inventory.forEach(function(item) {
    map[item.category] = (map[item.category] || 0) + Math.max(0, item.currentBalance);
  });
  return mapToSeries_(map);
}

function mapToSeries_(map) {
  return Object.keys(map).map(function(key) {
    return { label: key, value: round2_(map[key]) };
  }).sort(function(a, b) { return b.value - a.value; });
}

function styleDocTable_(table, header) {
  table.setBorderColor('#cbd5e1');
  if (table.getNumRows() > 0) {
    // Apply base font size once to avoid slow per-cell styling loops.
    table.editAsText().setFontSize(6);
  }
  if (header && table.getNumRows() > 0) {
    const row = table.getRow(0);
    for (let i = 0; i < row.getNumCells(); i++) {
      const cell = row.getCell(i);
      cell.setBackgroundColor('#0f766e');
      cell.editAsText().setForegroundColor('#ffffff').setBold(true);
    }
  }
}

function inferRole_(name) {
  const value = String(name || '').toLowerCase();
  if (value.indexOf('owner') !== -1) return 'OWNER';
  if (value.indexOf('purchas') !== -1) return 'STOCK_PURCHASER';
  if (value.indexOf('cook') !== -1 || value.indexOf('chef') !== -1) return 'LEGACY_USER';
  return 'STOCK_MANAGER';
}

function cleanRole_(role) {
  return String(role || '').trim().toUpperCase().replace(/[ -]+/g, '_');
}

function isActive_(value) {
  if (value === '' || value === null || typeof value === 'undefined') return true;
  if (value === true || value === 1) return true;
  const text = String(value).trim().toLowerCase();
  return text === 'true' || text === 'active' || text === 'yes' || text === '1';
}

function num_(value) {
  if (typeof value === 'number') return isFinite(value) ? value : 0;
  const cleaned = String(value === null || typeof value === 'undefined' ? '' : value)
    .replace(/,/g, '')
    .replace(/[^0-9.-]/g, '');
  const number = Number(cleaned);
  return isFinite(number) ? number : 0;
}

function parseJson_(value, fallback) {
  try {
    if (value === '' || value === null || typeof value === 'undefined') return fallback;
    return JSON.parse(String(value));
  } catch (error) {
    return fallback;
  }
}

function positiveNumber_(value, label) {
  const number = num_(value);
  if (!(number > 0)) throw new Error(label + ' must be greater than zero.');
  return round2_(number);
}

function nonNegativeNumber_(value, label) {
  const number = num_(value);
  if (number < 0 || !isFinite(number)) throw new Error(label + ' cannot be negative.');
  return round2_(number);
}

function round2_(value) {
  return Math.round((num_(value) + Number.EPSILON) * 100) / 100;
}

function asDate_(value) {
  if (!value) return null;
  const date = value instanceof Date ? value : new Date(value);
  return isNaN(date.getTime()) ? null : date;
}

function formatDateTime_(value) {
  const date = asDate_(value);
  if (!date) return '';
  return Utilities.formatDate(date, getTimeZone_(), 'dd-MMM-yyyy hh:mm:ss a');
}

function moneyText_(value) {
  return '₹' + round2_(value).toFixed(2);
}

function randomCode_(length) {
  return Utilities.getUuid().replace(/-/g, '').slice(0, length).toUpperCase();
}

function safeFilePart_(value) {
  return String(value || 'file').replace(/[^a-zA-Z0-9_-]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40) || 'file';
}

function escapeHtml_(value) {
  return String(value || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#039;');
}
