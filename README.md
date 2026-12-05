# Signal Run

A network-routing puzzle built for the ms.computer Website Competition. Rotate relays to connect the source to the receiver, collect every cache, and finish each circuit before the move budget runs out.

**Play:** https://signal-run-z1024.ms.computer

## Features

- Six campaign circuits and a new seeded daily challenge each UTC day
- Hints, reset, sound toggle, and keyboard controls
- Progress and best scores saved in the browser
- Responsive layout for desktop and mobile

## Run locally

The game is a static site with no build dependencies. Serve this directory with any static HTTP server, such as:

```sh
python -m http.server 4173
```

Then open `http://localhost:4173`.

## Deploy to ms.computer

Install the ms.computer CLI, then run:

```sh
mscomputer plan --write --json
mscomputer build
mscomputer deploy --name signal-run
```

The `.mscomputer/` directory contains generated local build state and is excluded from this repository.
