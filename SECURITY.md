# Безопасность Dota 2 Draft Oracle

## Что уже исправлено в интерфейсе

- Весь код и стили вынесены из HTML: строгая Content Security Policy разрешает только локальные скрипты и стили.
- Данные OpenDota, Eel и поля ввода не попадают в DOM через `innerHTML`. Карточки строятся через DOM API, текст — через `textContent`.
- Идентификатор игрока ограничен Dota ID / SteamID64 или точной HTTPS-ссылкой на `steamcommunity.com`. Он не используется для создания произвольных сетевых запросов в браузере.
- Внешние запросы имеют фиксированный HTTPS-адрес, `credentials: 'omit'`, `referrerPolicy: 'no-referrer'`, тайм-аут 8 секунд и проверку ответа как JSON.
- Пути к картинкам героев и аватарам проходят allowlist: неожиданные URL не загружаются.
- Результаты экранного сканера и профиля повторно валидируются перед отображением или изменением драфта.
- Убраны inline-обработчики и `onerror` из разметки — это исключает обход CSP через атрибуты событий.

## Обязательные меры для Python/Eel

Фронтенд не способен защитить небезопасный backend. В `main.py` нужно соблюсти следующие границы:

1. Открывайте Eel только на `127.0.0.1`; не публикуйте его наружу и отключайте debug-режим в релизе.
2. Экспортируйте только требуемые функции: `scan_dota_screen` и `get_player_stats`. Не передавайте из UI имена функций, пути файлов, команды shell или URL.
3. В `scan_dota_screen` не вызывайте shell-команды с пользовательскими аргументами. Возвращайте только список целых ID героев из заранее известного диапазона.
4. В `get_player_stats` повторно проверяйте Dota ID / Steam URL по allowlist. Не скачивайте URL, пришедшие от пользователя: это предотвращает SSRF.
5. Steam/OpenDota API-ключи храните только в переменных окружения или защищённом хранилище. Никогда не помещайте их в HTML, JavaScript, логи или исключения, отправляемые клиенту.
6. Добавьте к внешним запросам backend тайм-аут, ограничение размера ответа, rate limit и allowlist доменов. Возвращайте в UI только нужные поля.
7. Логируйте ошибки без ID сессий, токенов и API-ключей.

## Заголовки для релизного web-сервера

Meta CSP в `index.html` защищает страницу как дополнительный слой. В production те же правила должны приходить HTTP-заголовком — только так надёжно работают `frame-ancestors` и защита до парсинга страницы.

```http
Content-Security-Policy: default-src 'self'; base-uri 'self'; object-src 'none'; frame-ancestors 'none'; form-action 'self'; script-src 'self'; style-src 'self'; img-src 'self' data: https://cdn.cloudflare.steamstatic.com https://avatars.steamstatic.com https://community.akamai.steamstatic.com https://steamcdn-a.akamaihd.net; connect-src https://api.opendota.com; font-src 'self'; media-src 'none'; worker-src 'none'
X-Content-Type-Options: nosniff
Referrer-Policy: no-referrer
Permissions-Policy: camera=(), microphone=(), geolocation=(), payment=(), usb=()
```

Если приложение всегда работает только в Eel, проверьте, как его встроенный сервер добавляет заголовки. При невозможности добавить их встроенному серверу запускайте страницу через локальный reverse proxy, который их устанавливает.
