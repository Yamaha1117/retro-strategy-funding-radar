# Retro Strategy Funding Radar

Dashboard-сайт по live funding rates DEX.

## Запуск

```bash
npm start
```

После запуска открой `http://localhost:4173`.

Frontend получает данные из `/api/funding`, backend обновляет кеш примерно каждые 30 секунд.

## Где менять бренд

- `assets/retro-strategy-logo.jpeg` - твой логотип, сейчас подключен в шапке сайта.
- `assets/retro-strategy-banner.jpeg` - твой баннер, сейчас подключен в hero-блоке.
- Цвета и общий стиль находятся в `styles.css` в блоке `:root`.

## Где менять реферальные ссылки

Открой `app.js` и замени URL в объекте `REFERRALS`.

```js
const REFERRALS = {
  Hyperliquid: "https://your-ref-link",
  Lighter: "https://your-ref-link",
};
```

## Live data

Backend содержит адаптеры для `01.xyz`, `Variational`, `Ethereal`, `Extended`, `Hyperliquid`, `Lighter`, `Nado`, `Pacifica`, `GRVT`.
Если источник временно не отвечает, он помечается в `/api/funding.sources`, а сайт продолжает показывать данные от остальных источников.

## Railway deploy

- Build command: оставить пустым
- Start command: `npm start`
- Environment: Node.js
