const crypto = require('crypto');
const path = require('path');
const express = require('express');
const eventBus = require('./eventBus');
const { statements } = require('./db');

const app = express();

const config = {
  eventName: process.env.EVENT_NAME || 'Sample Event',
  eventFee: Number(process.env.EVENT_FEE || 30000),
  bankName: process.env.BANK_NAME || 'Your Bank',
  bankAccountNumber: process.env.BANK_ACCOUNT_NUMBER || '000-0000-0000-00',
  bankAccountHolder: process.env.BANK_ACCOUNT_HOLDER || 'Event Organizer',
  port: Number(process.env.PORT || 3000),
};

app.use(express.json());
app.use(express.urlencoded({ extended: true }));
app.use('/public', express.static(path.join(__dirname, '..', 'public')));

function nowIso() {
  return new Date().toISOString();
}

function normalizeText(value) {
  return String(value || '').trim();
}

function toPositiveInt(value) {
  const num = Number(value);
  if (!Number.isFinite(num) || num <= 0) {
    return null;
  }
  return Math.floor(num);
}

function logEvent(eventType, payload) {
  statements.insertEventLog.run({
    eventType,
    payload: JSON.stringify(payload),
    createdAt: nowIso(),
  });
}

eventBus.on('survey.submitted', async (payload) => {
  statements.insertSubmission.run({
    id: payload.id,
    eventName: payload.eventName,
    participantName: payload.participantName,
    email: payload.email,
    phone: payload.phone,
    depositorName: payload.depositorName,
    expectedAmount: payload.expectedAmount,
    status: payload.status,
    bankTransactionId: null,
    createdAt: payload.createdAt,
    updatedAt: payload.updatedAt,
  });

  logEvent('survey.submitted', {
    submissionId: payload.id,
    participantName: payload.participantName,
    depositorName: payload.depositorName,
    expectedAmount: payload.expectedAmount,
  });
});

eventBus.on('bank.transaction.received', async (payload) => {
  try {
    statements.insertBankTransaction.run({
      id: payload.id,
      bankTransactionKey: payload.bankTransactionKey,
      accountNumberMasked: payload.accountNumberMasked,
      depositorName: payload.depositorName,
      amount: payload.amount,
      transferredAt: payload.transferredAt,
      rawPayload: JSON.stringify(payload.rawPayload),
      createdAt: payload.createdAt,
    });
  } catch (error) {
    if (error.code === 'SQLITE_CONSTRAINT_UNIQUE') {
      payload.isDuplicate = true;
      logEvent('bank.transaction.duplicate', {
        bankTransactionKey: payload.bankTransactionKey,
      });
      return;
    }

    throw error;
  }

  logEvent('bank.transaction.received', {
    bankTransactionKey: payload.bankTransactionKey,
    depositorName: payload.depositorName,
    amount: payload.amount,
  });

  const candidate = statements.findPendingSubmissionByNameAndAmount.get({
    depositorName: payload.depositorName,
    amount: payload.amount,
  });

  if (!candidate) {
    payload.matchedSubmissionId = null;
    logEvent('registration.match.missed', {
      bankTransactionKey: payload.bankTransactionKey,
      depositorName: payload.depositorName,
      amount: payload.amount,
    });
    return;
  }

  statements.markSubmissionCompleted.run({
    submissionId: candidate.id,
    bankTransactionId: payload.id,
    updatedAt: nowIso(),
  });

  payload.matchedSubmissionId = candidate.id;

  logEvent('registration.completed', {
    submissionId: candidate.id,
    bankTransactionKey: payload.bankTransactionKey,
    depositorName: payload.depositorName,
    amount: payload.amount,
  });
});

function renderSurveyPage() {
  return `<!doctype html>
<html lang="ko">
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1" />
    <title>${config.eventName} Registration</title>
    <style>
      :root {
        color-scheme: light;
        --bg: #f2f7ff;
        --card: #ffffff;
        --line: #d8e2f0;
        --text: #142033;
        --accent: #1367d6;
      }
      * { box-sizing: border-box; }
      body {
        margin: 0;
        background: radial-gradient(circle at 0% 0%, #deecff 0%, var(--bg) 35%, #f7fbff 100%);
        font-family: 'Noto Sans KR', system-ui, -apple-system, sans-serif;
        color: var(--text);
      }
      .wrap {
        max-width: 720px;
        margin: 48px auto;
        padding: 0 20px;
      }
      .card {
        background: var(--card);
        border: 1px solid var(--line);
        border-radius: 18px;
        padding: 28px;
        box-shadow: 0 10px 30px rgba(33, 67, 104, 0.08);
      }
      h1 {
        margin: 0 0 14px;
        font-size: 28px;
      }
      p {
        line-height: 1.5;
      }
      .bank {
        background: #eef5ff;
        border: 1px solid #c8dbfa;
        border-radius: 12px;
        padding: 14px;
        margin-bottom: 18px;
      }
      form {
        display: grid;
        gap: 12px;
      }
      label {
        display: grid;
        gap: 4px;
        font-size: 14px;
      }
      input {
        border: 1px solid #bfcde0;
        border-radius: 10px;
        padding: 12px;
        font-size: 15px;
      }
      button {
        margin-top: 8px;
        border: 0;
        border-radius: 10px;
        background: var(--accent);
        color: white;
        font-size: 15px;
        font-weight: 700;
        padding: 12px;
        cursor: pointer;
      }
      #result {
        margin-top: 16px;
        padding: 12px;
        border-radius: 10px;
        background: #eaf4ff;
        border: 1px solid #c4dafb;
        display: none;
      }
      #error {
        margin-top: 16px;
        padding: 12px;
        border-radius: 10px;
        background: #fff1f1;
        border: 1px solid #ffc9c9;
        display: none;
      }
    </style>
  </head>
  <body>
    <main class="wrap">
      <section class="card">
        <h1>${config.eventName} 참가 신청</h1>
        <p>설문 제출 후 아래 계좌로 참가비를 이체하면, 입금 내역이 확인되는 즉시 신청 상태가 완료(COMPLETED)로 전환됩니다.</p>

        <div class="bank">
          <strong>입금 계좌</strong><br />
          은행: ${config.bankName}<br />
          계좌: ${config.bankAccountNumber}<br />
          예금주: ${config.bankAccountHolder}<br />
          참가비: ${config.eventFee.toLocaleString()}원
        </div>

        <form id="survey-form">
          <label>
            참가자 이름
            <input name="participantName" required maxlength="80" />
          </label>
          <label>
            이메일
            <input name="email" type="email" maxlength="200" />
          </label>
          <label>
            연락처
            <input name="phone" maxlength="40" />
          </label>
          <label>
            입금자명 (이체 시 동일하게 입력)
            <input name="depositorName" required maxlength="80" />
          </label>
          <label>
            입금 예정 금액 (원)
            <input name="expectedAmount" type="number" min="1" value="${config.eventFee}" required />
          </label>

          <button type="submit">참가 신청 제출</button>
        </form>

        <div id="result"></div>
        <div id="error"></div>
      </section>
    </main>

    <script>
      const form = document.getElementById('survey-form');
      const result = document.getElementById('result');
      const error = document.getElementById('error');

      form.addEventListener('submit', async (ev) => {
        ev.preventDefault();
        result.style.display = 'none';
        error.style.display = 'none';

        const body = Object.fromEntries(new FormData(form).entries());

        try {
          const response = await fetch('/api/surveys', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(body),
          });
          const data = await response.json();

          if (!response.ok) {
            throw new Error(data.error || '신청 처리 중 오류가 발생했습니다.');
          }

          result.textContent = '신청이 접수되었습니다. 신청 ID: ' + data.submissionId + '. 입금 확인 후 자동으로 완료 처리됩니다.';
          result.style.display = 'block';
          form.reset();
        } catch (e) {
          error.textContent = e.message;
          error.style.display = 'block';
        }
      });
    </script>
  </body>
</html>`;
}

app.get(['/', '/survey'], (req, res) => {
  res.type('html').send(renderSurveyPage());
});

app.post('/api/surveys', async (req, res) => {
  try {
    const participantName = normalizeText(req.body.participantName);
    const depositorName = normalizeText(req.body.depositorName);
    const email = normalizeText(req.body.email);
    const phone = normalizeText(req.body.phone);
    const expectedAmount = toPositiveInt(req.body.expectedAmount || config.eventFee);

    if (!participantName) {
      return res.status(400).json({ error: 'participantName is required' });
    }
    if (!depositorName) {
      return res.status(400).json({ error: 'depositorName is required' });
    }
    if (!expectedAmount) {
      return res.status(400).json({ error: 'expectedAmount must be positive' });
    }

    const now = nowIso();
    const payload = {
      id: crypto.randomUUID(),
      eventName: config.eventName,
      participantName,
      email: email || null,
      phone: phone || null,
      depositorName,
      expectedAmount,
      status: 'PENDING_TRANSFER',
      createdAt: now,
      updatedAt: now,
    };

    await eventBus.emitAsync('survey.submitted', payload);

    return res.status(201).json({
      submissionId: payload.id,
      status: payload.status,
      message: 'Survey saved. Registration will be completed after transfer check.',
      transferGuide: {
        bankName: config.bankName,
        bankAccountNumber: config.bankAccountNumber,
        bankAccountHolder: config.bankAccountHolder,
        amount: expectedAmount,
      },
    });
  } catch (error) {
    console.error(error);
    return res.status(500).json({ error: 'Internal server error' });
  }
});

app.post('/api/bank/webhook', async (req, res) => {
  try {
    const bankTransactionKey = normalizeText(req.body.transactionId || req.body.bankTransactionKey);
    const depositorName = normalizeText(req.body.depositorName);
    const accountNumberMasked = normalizeText(req.body.accountNumberMasked || req.body.accountNumber || '');
    const amount = toPositiveInt(req.body.amount);
    const transferredAt = normalizeText(req.body.transferredAt) || nowIso();

    if (!bankTransactionKey) {
      return res.status(400).json({ error: 'transactionId (or bankTransactionKey) is required' });
    }
    if (!depositorName) {
      return res.status(400).json({ error: 'depositorName is required' });
    }
    if (!amount) {
      return res.status(400).json({ error: 'amount must be positive' });
    }

    const payload = {
      id: crypto.randomUUID(),
      bankTransactionKey,
      accountNumberMasked: accountNumberMasked || null,
      depositorName,
      amount,
      transferredAt,
      rawPayload: req.body,
      createdAt: nowIso(),
      isDuplicate: false,
      matchedSubmissionId: null,
    };

    await eventBus.emitAsync('bank.transaction.received', payload);

    return res.json({
      ok: true,
      duplicate: payload.isDuplicate,
      matchedSubmissionId: payload.matchedSubmissionId,
      registrationCompleted: Boolean(payload.matchedSubmissionId),
    });
  } catch (error) {
    console.error(error);
    return res.status(500).json({ error: 'Internal server error' });
  }
});

app.get('/api/submissions', (req, res) => {
  const limit = Math.min(toPositiveInt(req.query.limit) || 100, 500);
  const rows = statements.listSubmissions.all({ limit });
  return res.json(rows);
});

app.get('/api/events', (req, res) => {
  const limit = Math.min(toPositiveInt(req.query.limit) || 100, 500);
  const rows = statements.listEventLogs.all({ limit });
  return res.json(rows);
});

app.get('/health', (req, res) => {
  res.json({ ok: true, now: nowIso() });
});

app.listen(config.port, () => {
  console.log(`Event registration server started at http://localhost:${config.port}`);
});
