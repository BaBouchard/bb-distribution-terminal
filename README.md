# BB Distribution Terminal

Windows operations desk for a distribution business: capital sources, working deals, orders with live tracking, and inventory.

## Download

Use the [download wizard](https://babouchard.github.io/bb-distribution-terminal/) or grab the latest `.exe` from [Releases](https://github.com/BaBouchard/bb-distribution-terminal/releases/latest).

**Recommended:** `BB-Distribution-Terminal-Setup-*.exe`

1. Run the installer.
2. Click Next, accept the license, and choose a folder.
3. Launch **BB Distribution Terminal** from the desktop shortcut.

A portable `.exe` is also published if you do not want to install.

Windows may show SmartScreen on unsigned builds. Choose **More info**, then **Run anyway**.

## What it tracks

| Page | Purpose |
| --- | --- |
| Dashboard | Available capital, working capital, open orders, inventory, live shipment map |
| Inventory | SKUs, on-hand qty, cost, price, low-stock, sales, adjustments |
| Orders | Full order records, tracking numbers, confirmation pages, auto status (processing / shipped / delivered / cancelled) |
| Capital | Cash, gift cards, lines of credit, and other sources you add, edit, or delete |
| Deals | Park money from a chosen source in a live deal, then close it with the actual return |
| Settings | Company name, currency, local database path |

Data lives in a SQLite file on the PC. Nothing is sent to a cloud.

## Develop in the browser (instant reload)

Run the local web mirror — same UI and API as the desktop app, with hot reload:

```bash
npm install
npm run dev:web
```

Open [http://localhost:5173](http://localhost:5173). The API runs on port `3847` and uses a separate dev database at `.data/web-dev/` so your installed app data stays untouched.

When you are happy with a batch of changes, bump the version and push a tag to publish a new Windows build:

```bash
git tag v1.2.0
git push origin v1.2.0
```

## Develop in Electron

```bash
npm run dev
```

Build the Windows installer (run on Windows, or use GitHub Actions):

```bash
npm run build:win
```

Publishing a version:

```bash
git tag v1.0.0
git push origin v1.0.0
```

That tag runs `.github/workflows/release.yml`, builds the NSIS wizard + portable exe, and attaches them to the GitHub release.
