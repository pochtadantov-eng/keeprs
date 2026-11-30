# Кошелёк

Визуальный крипто-кошелёк в стиле Telegram Wallet. Приложение собирается
двумя способами:

- **PWA** — тот же HTML, устанавливается на iPhone из Safari (на экран „Домой")
- **Native .ipa** — настоящая iOS-сборка через Capacitor + GitHub Actions

## Структура

```
.
├── www/                  # web-приложение (iOS WebView грузит отсюда)
│   ├── index.html
│   ├── manifest.webmanifest
│   ├── sw.js
│   └── icon-*.png
├── assets/               # исходники для генерации иконок
│   ├── icon.png          # 1024×1024
│   ├── icon-foreground.png
│   ├── splash.png        # 2732×2732
│   └── splash-dark.png
├── capacitor.config.json # обёртка Capacitor
├── package.json          # Capacitor зависимости
└── .github/workflows/
    └── ios.yml           # сборка .ipa на macOS runner
```

## Сборка `.ipa` через GitHub Actions

Пуш в `main` или ручной запуск → macOS runner соберёт неподписанный
`Koshelek-unsigned.ipa`.

**Запустить вручную**:
Actions → *Build iOS .ipa* → **Run workflow** → ветка `main` → Run.

**Скачать результат**:
по завершении — в самом низу страницы run-а, в разделе *Artifacts*:
- `Koshelek-unsigned-ipa` — готовый `.ipa` для сайдлоада
- `Koshelek-app-bundle` — распакованный `.app` (нужен некоторым
  сайдлоадерам)

## Поставить на iPhone (сайдлоад, без Apple Developer аккаунта)

Понадобится компьютер (Mac или PC) и Apple ID.

### Вариант A — AltStore (Mac или PC)

1. Поставь [AltServer](https://altstore.io) на компьютер и приложение
   AltStore на iPhone.
2. Подключи iPhone по кабелю.
3. В AltStore на iPhone открой вкладку *My Apps* → `+` → выбери
   скачанный `Koshelek-unsigned.ipa` → введи Apple ID.
4. AltStore подпишет приложение твоим Apple ID и поставит на iPhone.

**Срок жизни:** 7 дней. Пока AltServer запущен и iPhone в одной Wi-Fi
сети с компьютером — переподписывается автоматически.

### Вариант B — Sideloadly (Mac или PC)

1. Поставь [Sideloadly](https://sideloadly.io).
2. Открой `.ipa` → выбери iPhone → введи Apple ID → Start.
3. На iPhone: Настройки → Основные → VPN и управление устройством →
   доверять профилю.

### Вариант C — Xcode (только Mac)

Если есть Mac, проще собрать локально:

```bash
npm install
npx cap add ios
npx capacitor-assets generate --ios
npx cap sync ios
npx cap open ios
```

В Xcode: подключи iPhone, выбери его как target, нажми Run. Приложение
встанет и будет работать 7 дней (бесплатный Apple ID).

## Доступ пользователей (ключи / ID / список / блок)

Каждая установка получает свой **ID**. При открытии приложение
отправляет heartbeat — устройство появляется в **списке пользователей**.

### Ключи доступа (рекомендуемый способ)

Админка: https://keeprs-access.apps.grok.bot — вход через passkey
(только вы). Приложение людей ходит в API с ключом доступа.

1. В админке включите режим **«Только разрешённые»**.
2. В блоке **«Ключи доступа»** нажмите **«Сгенерировать ключ»**
   (одноразовый или с лимитом / без лимита).
3. Отдайте человеку файл приложения (`.ipa` / PWA) и этот ключ
   (`XXXX-XXXX`).
4. Он открывает приложение → на экране ожидания вводит ключ →
   **«Войти по ключу»**.

Ключ можно отозвать в админке. После отзыва новые входы по нему
не сработают; уже разрешённые устройства остаются, пока их не
заблокировать отдельно.

### ID вручную / блок

**Где смотреть список**
- Админка API (после публикации `access-api`) — живой список с
  последней активностью и генерацией ключей
- `www/admin.html` — список устройств (подхватывает API из
  [`access/config.json`](access/config.json))
- В приложении: Отладка → «Доступ и пользователи»

**Выдача / блок**
1. В списке нажать «Разрешить» / «Блок»
2. Или Actions → **Access control**
3. Секреты Cursor: `ADMIN_PIN` (ваш пароль админки) и `DEVICE_SECRET`
   (тот же, что `deviceSecret` в `access/config.json`)

URL API прописывается в `access/config.json` → `apiBase` (приложение
читает его с GitHub, без пересборки `.ipa`).

## Локально запустить web-часть

```bash
cd www && python3 -m http.server 8000
```

Открыть `http://localhost:8000`. Админка: `http://localhost:8000/admin.html`.

## PWA через GitHub Pages

Settings → Pages → Source: *Deploy from branch* → `main` / `/www` → Save.
Сайт появится на `https://pochtadantov-eng.github.io/keeprs/`.
Открыть в Safari на iPhone → Поделиться → «На экран „Домой"».
