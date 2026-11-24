/**
 * BEbetter — Google Sheets Mirror + Google Drive Photo Bridge (Google Apps Script)
 *
 * Как обновить без смены URL вебхука:
 * 1. Откройте вашу Google Таблицу → Расширения → Apps Script.
 * 2. Замените код в Code.gs на этот файл и сохраните (Ctrl+S).
 * 3. Нажмите «Развернуть» → «Управление развертываниями» → значок карандаша (Редактировать)
 *    → Версия: «Новая версия» → «Развернуть».
 *    (URL вебхука останется прежним, менять .env.local и секреты Cloudflare не нужно!)
 * 4. При первом запросе разрешите доступ к Google Drive (DriveApp) и Google Sheets.
 */

const VALID_TABLES = [
  'goals',
  'tasks',
  'daily_log',
  'inbox',
  'time_logs',
  'workouts',
  'polar_health',
  'gear',
  'trips',
  'trip_expenses',
  'finances',
  'tea',
  'recipes',
  'notes',
  'collections',
  'business_units',
  'experiments',
  'leads',
];

/**
 * ЗАПУСТИТЕ ЭТУ ФУНКЦИЮ ОДИН РАЗ В РЕДАКТОРЕ APPS SCRIPT (кнопка ▶ Run / Spustit),
 * чтобы выдать скрипту права на Google Drive (https://www.googleapis.com/auth/drive).
 */
function authorizeDriveAccess() {
  const tmp = DriveApp.createFile('bebetter-auth-check.txt', 'ok');
  tmp.setTrashed(true);
  Logger.log('Drive WRITE authorized OK!');
}

function jsonResponse(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(
    ContentService.MimeType.JSON
  );
}

/**
 * GET:
 * - ?action=pull                          → выгружает все 13 листов в JSON для /api/sync/pull
 * - ?action=list_drive_photos&folder_id=… → возвращает список фото из папки Google Drive
 */
function doGet(e) {
  try {
    const params = (e && e.parameter) || {};
    const action = params.action || 'pull';

    if (action === 'list_drive_photos') {
      return handleListDrivePhotos(params.folder_id);
    }

    if (action === 'pull') {
      return handlePullAllTables();
    }

    return jsonResponse({ ok: false, error: 'Unknown GET action: ' + action });
  } catch (err) {
    return jsonResponse({ ok: false, error: String(err) });
  }
}

/**
 * POST:
 * - { action: 'upsert', table, id, data }            → обновляет/добавляет строку в Google Таблицу
 * - { action: 'delete', table, id }                  → удаляет строку из Google Таблицы
 * - { action: 'upload_drive_photo', folder_id, ... } → сохраняет оригинал фото в Google Drive
 */
function doPost(e) {
  try {
    const raw = e && e.postData && e.postData.contents ? e.postData.contents : '{}';
    const body = JSON.parse(raw);
    const action = body.action || '';

    if (action === 'upload_drive_photo') {
      return handleUploadDrivePhoto(body);
    }

    if (action === 'delete_drive_photo') {
      return handleDeleteDrivePhoto(body);
    }

    if (action === 'rename_drive_folder') {
      return handleRenameDriveFolder(body);
    }

    if (action === 'ensure_trip_folder') {
      return handleEnsureTripFolder(body);
    }

    if (action === 'upsert') {
      return handleUpsertRow(body.table, body.id, body.data || {});
    }

    if (action === 'delete') {
      return handleDeleteRow(body.table, body.id);
    }

    return jsonResponse({ ok: false, error: 'Unknown POST action: ' + action });
  } catch (err) {
    return jsonResponse({ ok: false, error: String(err) });
  }
}

// ============================================================
// 1. Google Drive Photo Upload & Listing (Original Quality)
// ============================================================

function getOrCreateNestedFolder(rootFolder, pathSegments) {
  let current = rootFolder;
  for (let i = 0; i < pathSegments.length; i++) {
    const seg = String(pathSegments[i] || '').trim();
    if (!seg) continue;
    let found = null;
    const iter = current.getFoldersByName(seg);
    while (iter.hasNext()) {
      const candidate = iter.next();
      if (!candidate.isTrashed()) {
        found = candidate;
        break;
      }
    }
    current = found || current.createFolder(seg);
  }
  return current;
}

function resolveScopePathSegments(body) {
  const scope = String(body.scope || '').trim().toLowerCase();
  const explicitPath = String(body.subfolder_path || '').trim();
  const tripTitle = String(body.trip_title || '').trim();
  const tripId = String(body.trip_id || '').trim();

  if (explicitPath) {
    return explicitPath
      .split('/')
      .map(function (s) {
        return s.trim();
      })
      .filter(Boolean);
  }
  if (scope === 'knowledge') return ['Knowledge_Media'];
  if (scope === 'lifestyle') return ['Lifestyle_Media'];
  if (scope === 'trip') return ['Trips', tripTitle || tripId || 'Trip'];
  if (tripTitle) return [tripTitle];
  return [];
}

function handleEnsureTripFolder(body) {
  const rootId = String(body.parent_folder_id || body.root_folder_id || '').trim();
  const tripTitle = String(body.trip_title || body.trip_id || 'Trip').trim();
  const migrateFromRoot = Boolean(body.migrate_from_root);
  const excludeIds = Array.isArray(body.exclude_file_ids) ? body.exclude_file_ids : [];
  const knownTripIds = Array.isArray(body.known_trip_photo_ids) ? body.known_trip_photo_ids : [];

  if (!rootId) {
    return jsonResponse({ ok: false, error: 'Missing parent_folder_id' });
  }

  const lock = LockService.getScriptLock();
  const hasLock = lock.tryLock(10000);
  let targetFolder = null;
  let movedCount = 0;

  try {
    const rootFolder = DriveApp.getFolderById(rootId);
    targetFolder = getOrCreateNestedFolder(rootFolder, ['Trips', tripTitle]);

    if (migrateFromRoot) {
      const files = rootFolder.getFiles();
      while (files.hasNext()) {
        const file = files.next();
        const fid = file.getId();
        if (excludeIds.indexOf(fid) !== -1) continue;
        const name = file.getName() || '';
        const mime = file.getMimeType() || '';
        const isKnownTrip = knownTripIds.indexOf(fid) !== -1;
        const looksLikeCameraPhoto =
          mime.indexOf('image/') === 0 && /^(IMG_|PXL_|DSC_|DCIM|photo-)/i.test(name);
        if (isKnownTrip || looksLikeCameraPhoto) {
          try {
            file.moveTo(targetFolder);
            movedCount += 1;
          } catch (moveErr) {
            // Skip if permission error
          }
        }
      }
    }
  } finally {
    if (hasLock) lock.releaseLock();
  }

  return jsonResponse({
    ok: true,
    tripFolderId: targetFolder.getId(),
    tripFolderName: targetFolder.getName(),
    movedCount: movedCount,
  });
}

function handleUploadDrivePhoto(body) {
  const parentFolderId = String(body.parent_folder_id || '').trim();
  const explicitFolderId = String(body.folder_id || '').trim();
  const base64 = String(body.base64 || '');
  const fileName = String(body.file_name || 'photo-' + Date.now() + '.jpg');
  const mimeType = String(body.mime_type || 'image/jpeg');
  const uploadedBy = String(body.uploaded_by || 'Friend');

  if (!parentFolderId && !explicitFolderId) {
    return jsonResponse({ ok: false, error: 'Missing folder_id' });
  }
  if (!base64) {
    return jsonResponse({ ok: false, error: 'Missing base64 image data' });
  }

  let targetFolder = null;

  // Если уже передана конкретная подпапка (не корень BEbetter_Storage) — загружаем в неё
  if (explicitFolderId && explicitFolderId !== parentFolderId) {
    try {
      targetFolder = DriveApp.getFolderById(explicitFolderId);
      if (targetFolder.isTrashed()) {
        targetFolder = null;
      }
    } catch (e) {
      targetFolder = null;
    }
  }

  // Иначе ищем или создаём профильную подпапку (Knowledge_Media / Lifestyle_Media / Trips/{trip})
  if (!targetFolder) {
    const lock = LockService.getScriptLock();
    const hasLock = lock.tryLock(10000);
    try {
      const rootId = parentFolderId || explicitFolderId;
      const rootFolder = DriveApp.getFolderById(rootId);
      const segments = resolveScopePathSegments(body);
      targetFolder = segments.length > 0 ? getOrCreateNestedFolder(rootFolder, segments) : rootFolder;
    } finally {
      if (hasLock) lock.releaseLock();
    }
  }

  const bytes = Utilities.base64Decode(base64);
  const blob = Utilities.newBlob(bytes, mimeType, fileName);

  const file = targetFolder.createFile(blob);
  file.setDescription('Uploaded by ' + uploadedBy + ' via BEbetter');

  // Публичный просмотр по ссылке, чтобы друзья видели фото без логина в Google
  try {
    file.setSharing(DriveApp.Access.ANYONE_WITH_LINK, DriveApp.Permission.VIEW);
  } catch (shareErr) {
    // В некоторых корпоративных аккаунтах Workspace публичный доступ ограничен — игнорируем
  }

  const fileId = file.getId();
  return jsonResponse({
    ok: true,
    fileId: fileId,
    tripFolderId: targetFolder.getId(),
    tripFolderName: targetFolder.getName(),
    name: file.getName(),
    url: 'https://drive.google.com/file/d/' + fileId + '/view',
    thumbnailUrl: 'https://drive.google.com/thumbnail?id=' + fileId + '&sz=w1600',
  });
}

function handleListDrivePhotos(folderId) {
  if (!folderId) {
    return jsonResponse({ ok: true, photos: [] });
  }

  const folder = DriveApp.getFolderById(folderId);
  const files = folder.getFiles();
  const photos = [];

  while (files.hasNext()) {
    const file = files.next();
    const mime = file.getMimeType() || '';
    if (!mime.startsWith('image/')) continue;

    const fileId = file.getId();
    const desc = file.getDescription() || '';
    const match = desc.match(/^Uploaded by (.+?) via BEbetter$/);

    photos.push({
      id: fileId,
      name: file.getName(),
      url: 'https://drive.google.com/file/d/' + fileId + '/view',
      thumbUrl: 'https://drive.google.com/thumbnail?id=' + fileId + '&sz=w1600',
      uploadedBy: match ? match[1] : undefined,
      uploadedAt: file.getDateCreated().toISOString(),
    });
  }

  photos.sort(function (a, b) {
    return String(b.uploadedAt).localeCompare(String(a.uploadedAt));
  });

  return jsonResponse({ ok: true, photos: photos });
}

function handleDeleteDrivePhoto(body) {
  const fileId = String(body.file_id || '').trim();
  if (!fileId) {
    return jsonResponse({ ok: false, error: 'Missing file_id' });
  }
  const file = DriveApp.getFileById(fileId);
  file.setTrashed(true);
  return jsonResponse({ ok: true, trashed: fileId });
}

function handleRenameDriveFolder(body) {
  const folderId = String(body.folder_id || '').trim();
  const newName = String(body.new_name || '').trim();
  if (!folderId || !newName) {
    return jsonResponse({ ok: false, error: 'Missing folder_id or new_name' });
  }
  const folder = DriveApp.getFolderById(folderId);
  folder.setName(newName);
  return jsonResponse({ ok: true, folderId: folder.getId(), name: folder.getName() });
}

// ============================================================
// 2. Google Sheets Mirror (Upsert / Delete / Pull)
// ============================================================

function getPrimaryKeyColumn(table) {
  return table === 'polar_health' ? 'date' : 'id';
}

function getOrCreateSheet(ss, table, initialKeys) {
  let sheet = ss.getSheetByName(table);
  if (!sheet) {
    sheet = ss.insertSheet(table);
    if (initialKeys && initialKeys.length > 0) {
      sheet.getRange(1, 1, 1, initialKeys.length).setValues([initialKeys]);
    }
  }
  return sheet;
}

function handleUpsertRow(table, pkValue, data) {
  if (VALID_TABLES.indexOf(table) === -1) {
    return jsonResponse({ ok: false, error: 'Invalid table: ' + table });
  }

  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const pkCol = getPrimaryKeyColumn(table);
  const record = Object.assign({}, data);
  if (pkValue) record[pkCol] = String(pkValue);

  const keys = Object.keys(record);
  const sheet = getOrCreateSheet(ss, table, keys);

  let lastCol = sheet.getLastColumn();
  let headers =
    lastCol > 0
      ? sheet
          .getRange(1, 1, 1, lastCol)
          .getValues()[0]
          .map(function (h) {
            return String(h).trim();
          })
      : [];

  if (headers.length === 0 || (headers.length === 1 && headers[0] === '')) {
    headers = keys;
    sheet.getRange(1, 1, 1, headers.length).setValues([headers]);
  } else {
    // Добавляем новые колонки, если их ещё нет в шапке
    const missing = keys.filter(function (k) {
      return headers.indexOf(k) === -1;
    });
    if (missing.length > 0) {
      headers = headers.concat(missing);
      sheet.getRange(1, 1, 1, headers.length).setValues([headers]);
    }
  }

  const pkIndex = headers.indexOf(pkCol);
  const rowValues = headers.map(function (h) {
    const val = record[h];
    return val === undefined || val === null ? '' : val;
  });

  const lastRow = sheet.getLastRow();
  let targetRow = -1;

  if (lastRow > 1 && pkIndex >= 0 && record[pkCol]) {
    const pkCells = sheet.getRange(2, pkIndex + 1, lastRow - 1, 1).getValues();
    const needle = String(record[pkCol]);
    for (let i = 0; i < pkCells.length; i++) {
      if (String(pkCells[i][0]) === needle) {
        targetRow = i + 2;
        break;
      }
    }
  }

  if (targetRow > 0) {
    sheet.getRange(targetRow, 1, 1, headers.length).setValues([rowValues]);
  } else {
    sheet.appendRow(rowValues);
  }

  return jsonResponse({ ok: true, table: table, id: record[pkCol] });
}

function handleDeleteRow(table, pkValue) {
  if (VALID_TABLES.indexOf(table) === -1 || !pkValue) {
    return jsonResponse({ ok: false, error: 'Invalid table or id' });
  }

  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const sheet = ss.getSheetByName(table);
  if (!sheet) return jsonResponse({ ok: true, deleted: false });

  const pkCol = getPrimaryKeyColumn(table);
  const lastCol = sheet.getLastColumn();
  const lastRow = sheet.getLastRow();
  if (lastCol === 0 || lastRow <= 1) return jsonResponse({ ok: true, deleted: false });

  const headers = sheet
    .getRange(1, 1, 1, lastCol)
    .getValues()[0]
    .map(function (h) {
      return String(h).trim();
    });
  const pkIndex = headers.indexOf(pkCol);
  if (pkIndex < 0) return jsonResponse({ ok: true, deleted: false });

  const pkCells = sheet.getRange(2, pkIndex + 1, lastRow - 1, 1).getValues();
  const needle = String(pkValue);

  for (let i = pkCells.length - 1; i >= 0; i--) {
    if (String(pkCells[i][0]) === needle) {
      sheet.deleteRow(i + 2);
      return jsonResponse({ ok: true, deleted: true, id: needle });
    }
  }

  return jsonResponse({ ok: true, deleted: false });
}

function handlePullAllTables() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const tz = ss.getSpreadsheetTimeZone() || 'Europe/Prague';
  const tables = {};

  for (let t = 0; t < VALID_TABLES.length; t++) {
    const name = VALID_TABLES[t];
    const sheet = ss.getSheetByName(name);
    if (!sheet) continue;

    const values = sheet.getDataRange().getValues();
    if (values.length <= 1) {
      tables[name] = [];
      continue;
    }

    const headers = values[0].map(function (h) {
      return String(h).trim();
    });
    const rows = [];

    for (let r = 1; r < values.length; r++) {
      const rowArr = values[r];
      const hasAny = rowArr.some(function (cell) {
        return cell !== '' && cell !== null && cell !== undefined;
      });
      if (!hasAny) continue;

      const obj = {};
      for (let c = 0; c < headers.length; c++) {
        const key = headers[c];
        if (!key) continue;
        let val = rowArr[c];
        if (val instanceof Date) {
          if (
            key === 'start_iso' ||
            key === 'end_iso' ||
            key === 'created_at' ||
            key === 'updated_at' ||
            key === 'last_sent_at' ||
            key === 'reply_received_at'
          ) {
            val = val.toISOString();
          } else {
            // Use spreadsheet local timezone so midnight CET/CEST dates never shift -1 day in UTC
            val = Utilities.formatDate(val, tz, 'yyyy-MM-dd');
          }
        }
        obj[key] = val === '' ? null : val;
      }
      rows.push(obj);
    }

    tables[name] = rows;
  }

  return jsonResponse({ ok: true, tables: tables, timestamp: new Date().toISOString() });
}
