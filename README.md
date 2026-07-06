# MTG Cube Planner

A local web app for building, organizing, and playtesting a Magic: The Gathering cube.

## Requirements

- Node.js >= 20

## Development

npm install
npm run dev        # server on :3000, client on :5173 (open this)

## Production

npm run build
npm start          # everything on http://localhost:3000

## Tests

npm test

Cube data is stored in `server/data/cube.db` (SQLite). Card data and images
come from [Scryfall](https://scryfall.com/docs/api).

See `docs/superpowers/specs/` for design documents and `docs/superpowers/plans/`
for implementation plans.
