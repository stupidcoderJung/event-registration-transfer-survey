const fs = require('fs');
const path = require('path');
const Database = require('better-sqlite3');

const dataDir = path.join(__dirname, '..', 'data');
if (!fs.existsSync(dataDir)) {
  fs.mkdirSync(dataDir, { recursive: true });
}

const dbPath = process.env.DB_PATH || path.join(dataDir, 'event-registration.db');
const db = new Database(dbPath);

db.pragma('journal_mode = WAL');
db.pragma('foreign_keys = ON');

db.exec(`
  CREATE TABLE IF NOT EXISTS survey_submissions (
    id TEXT PRIMARY KEY,
    event_name TEXT NOT NULL,
    participant_name TEXT NOT NULL,
    email TEXT,
    phone TEXT,
    depositor_name TEXT NOT NULL,
    expected_amount INTEGER NOT NULL,
    status TEXT NOT NULL,
    bank_transaction_id TEXT,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS bank_transactions (
    id TEXT PRIMARY KEY,
    bank_transaction_key TEXT NOT NULL UNIQUE,
    account_number_masked TEXT,
    depositor_name TEXT NOT NULL,
    amount INTEGER NOT NULL,
    transferred_at TEXT NOT NULL,
    raw_payload TEXT NOT NULL,
    created_at TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS event_logs (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    event_type TEXT NOT NULL,
    payload TEXT NOT NULL,
    created_at TEXT NOT NULL
  );

  CREATE INDEX IF NOT EXISTS idx_submissions_status ON survey_submissions(status);
  CREATE INDEX IF NOT EXISTS idx_submissions_depositor_amount ON survey_submissions(depositor_name, expected_amount);
  CREATE INDEX IF NOT EXISTS idx_bank_transactions_depositor_amount ON bank_transactions(depositor_name, amount);
`);

const statements = {
  insertSubmission: db.prepare(`
    INSERT INTO survey_submissions (
      id,
      event_name,
      participant_name,
      email,
      phone,
      depositor_name,
      expected_amount,
      status,
      bank_transaction_id,
      created_at,
      updated_at
    ) VALUES (
      @id,
      @eventName,
      @participantName,
      @email,
      @phone,
      @depositorName,
      @expectedAmount,
      @status,
      @bankTransactionId,
      @createdAt,
      @updatedAt
    )
  `),

  insertBankTransaction: db.prepare(`
    INSERT INTO bank_transactions (
      id,
      bank_transaction_key,
      account_number_masked,
      depositor_name,
      amount,
      transferred_at,
      raw_payload,
      created_at
    ) VALUES (
      @id,
      @bankTransactionKey,
      @accountNumberMasked,
      @depositorName,
      @amount,
      @transferredAt,
      @rawPayload,
      @createdAt
    )
  `),

  insertEventLog: db.prepare(`
    INSERT INTO event_logs (event_type, payload, created_at)
    VALUES (@eventType, @payload, @createdAt)
  `),

  findPendingSubmissionByNameAndAmount: db.prepare(`
    SELECT *
    FROM survey_submissions
    WHERE status = 'PENDING_TRANSFER'
      AND depositor_name = @depositorName
      AND expected_amount = @amount
    ORDER BY created_at ASC
    LIMIT 1
  `),

  markSubmissionCompleted: db.prepare(`
    UPDATE survey_submissions
    SET status = 'COMPLETED',
        bank_transaction_id = @bankTransactionId,
        updated_at = @updatedAt
    WHERE id = @submissionId
  `),

  listSubmissions: db.prepare(`
    SELECT *
    FROM survey_submissions
    ORDER BY created_at DESC
    LIMIT @limit
  `),

  listEventLogs: db.prepare(`
    SELECT *
    FROM event_logs
    ORDER BY id DESC
    LIMIT @limit
  `),
};

module.exports = {
  db,
  statements,
};
