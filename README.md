# Event Registration + Transfer Verification (Survey + SQLite)

이 프로젝트는 아래 흐름을 최소 기능으로 구현합니다. (for 준섭)

1. 응답자가 설문을 제출한다.
2. 설문 제출 이벤트(`survey.submitted`)가 발생한다.
3. 이벤트 핸들러가 SQLite DB에 참가 신청을 저장한다.
4. 은행/PG 웹훅으로 입금 트랜잭션이 들어온다.
5. 입금 이벤트(`bank.transaction.received`)가 발생하고 DB에 트랜잭션을 저장한다.
6. 입금자명 + 금액 기준으로 자동 매칭되면 신청 상태가 `COMPLETED`로 바뀐다.

## Stack

- Node.js 20+
- Express
- SQLite (`better-sqlite3`)

## Quick Start

```bash
npm install
npm start
```

서버 기본 주소: `http://localhost:3000`

설문 링크: `http://localhost:3000/survey`

## Environment Variables (optional)

```bash
PORT=3000
EVENT_NAME="2026 Spring Meetup"
EVENT_FEE=30000
BANK_NAME="신한은행"
BANK_ACCOUNT_NUMBER="110-123-456789"
BANK_ACCOUNT_HOLDER="홍길동"
DB_PATH="./data/event-registration.db"
```

## API

### 1) 설문 제출

`POST /api/surveys`

```json
{
  "participantName": "김참가",
  "email": "user@example.com",
  "phone": "010-1234-5678",
  "depositorName": "김참가",
  "expectedAmount": 30000
}
```

응답 예시:

```json
{
  "submissionId": "uuid",
  "status": "PENDING_TRANSFER",
  "message": "Survey saved. Registration will be completed after transfer check.",
  "transferGuide": {
    "bankName": "신한은행",
    "bankAccountNumber": "110-123-456789",
    "bankAccountHolder": "홍길동",
    "amount": 30000
  }
}
```

### 2) 입금 웹훅 수신

`POST /api/bank/webhook`

```json
{
  "transactionId": "BANK_TX_20260302_0001",
  "depositorName": "김참가",
  "amount": 30000,
  "accountNumberMasked": "110-****-6789",
  "transferredAt": "2026-03-02T08:30:00+09:00"
}
```

응답 예시:

```json
{
  "ok": true,
  "duplicate": false,
  "matchedSubmissionId": "uuid",
  "registrationCompleted": true
}
```

### 3) 데이터 조회

- 신청 목록: `GET /api/submissions`
- 이벤트 로그: `GET /api/events`
- 헬스체크: `GET /health`

## 테스트 예시

1) 설문 제출

```bash
curl -X POST http://localhost:3000/api/surveys \
  -H 'content-type: application/json' \
  -d '{
    "participantName":"김참가",
    "depositorName":"김참가",
    "expectedAmount":30000
  }'
```

2) 입금 웹훅

```bash
curl -X POST http://localhost:3000/api/bank/webhook \
  -H 'content-type: application/json' \
  -d '{
    "transactionId":"BANK_TX_20260302_0001",
    "depositorName":"김참가",
    "amount":30000
  }'
```

3) 신청 상태 확인

```bash
curl http://localhost:3000/api/submissions
```

## 운영 시 주의

- 현재 자동 매칭 기준은 `입금자명 + 금액`입니다. 동명이인/동일금액 오탐 가능성이 있습니다.
- 실제 운영에서는 가상계좌(주문별 계좌) 또는 고유 입금코드(메모) 기반 매칭을 권장합니다.
- 웹훅 보안(서명 검증, IP 허용 목록, 재전송 idempotency) 추가가 필요합니다.
