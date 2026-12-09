# Интеграции через Adapter: платежи и Telegram

Оба адаптера реализуют паттерн «Адаптер» и принцип открытости/закрытости:
домен зависит только от портов, новый провайдер добавляется новым адаптером
без изменения домена.

## 1. Платёжный шлюз (DEMO / LIVE)

Порт: `PaymentGateway` (`payments/domain/payment-gateway.port.ts`) —
`createPayment`, `verifyPayment`, `refundPayment`.

**DEMO (по умолчанию)**: `DemoPaymentGatewayAdapter`
(`integrations/demo-payments/demo-payment-gateway.adapter.ts`) поверх
несовместимого провайдера `DemoPaymentProvider`:

- запросы: копейки → строка major units (`199050 → "1990.50"`),
  `paymentId → clientRef`;
- ответы: `invoiceReference → transactionRef`, `txn_… → operationId`;
- статусы: `ISSUED/CAPTURED/DECLINED/VOID/PARTIALLY_REVERSED/REVERSED →
  PENDING/SUCCEEDED/FAILED/CANCELLED`;
- ошибки: коды провайдера → доменные (`INSUFFICIENT_FUNDS`, `CARD_DECLINED`,
  `FRAUD_SUSPECTED`, `PROVIDER_UNAVAILABLE`) с русскими сообщениями;
- возвраты: `reverseInvoice → refundPayment`, `rvsl_… → refundRef`.

**Важно**: DemoPay хранит состояние счетов **в памяти процесса** — после
перезапуска API транзакционные ссылки демо-провайдера теряются (записи
платежей в БД сохраняются). См. known-limitations.

**LIVE**: подключается новым адаптером к тому же порту + конфигурация через
переменные окружения; в текущей сборке не реализован и не проверялся.

Тесты: `demo-payment-gateway.adapter.test.ts` (маппинг статусов/ошибок,
возвраты, идемпотентность), `payment-creator.test.ts`.

## 2. Telegram-уведомления (DEMO / LIVE)

Порт: `NotificationProvider`
(`notifications/domain/notification-provider.port.ts`).

`TelegramNotificationAdapter`
(`integrations/telegram/telegram-notification.adapter.ts`) поверх
независимого `TelegramModule`:

- получатель: `metadata.telegramChatId` → резолвер `userId → chat_id`;
  не привязан → `CHAT_NOT_LINKED` без обращения к API;
- тело: `<b>title</b>\n body` с HTML-экранированием
  (`escapeTelegramHtml`), `parse_mode=HTML`;
- результат: `ok/message_id → SENT + providerMessageId`; ошибки → доменные
  коды (`CHAT_NOT_FOUND`, `BOT_BLOCKED`, `RATE_LIMITED`, …) с русскими
  сообщениями.

**DEMO** — режим по умолчанию (сообщения не уходят в реальный Telegram без
токена бота). **LIVE** — требует токена бота и привязки chat_id;
**в текущем проекте не проверялся** (см. known-limitations).

Альтернативный провайдер того же порта: `InAppNotificationProvider`
(уведомления в БД + SSE).

Тесты: `telegram-notification.adapter.test.ts`, `telegram.module.test.ts`,
контрактный `notification-provider.contract.test.ts` (одинаковый контракт
для всех провайдеров).

## 3. Open/Closed в действии

| Расширение | Что нужно | Что НЕ трогаем |
|---|---|---|
| Новый платёжный провайдер | Новый класс-адаптер к `PaymentGateway` + регистрация | Домен платежей, checkout, заказы |
| Новый канал уведомлений | Новый адаптер к `NotificationProvider` | Observer-наблюдатели, шаблоны уведомлений |
| Новый способ оплаты | Подкласс `PaymentCreator` + `PaymentHandler` | Сценарий инициализации платежа |
