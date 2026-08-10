# ForgeArcade Contract — Deploy & Setup Guide

## What changed vs the old contract
The new `ForgeArcade.sol` fixes every issue Gemini (and our own review) flagged:

| Issue | Old | New |
|-------|-----|-----|
| Frontend price manipulation | `pay(gameId,itemId,amount)` — caller sets amount | `pay(gameId,itemId)` — contract charges `priceOf()` on-chain; caller cannot underpay |
| Non-standard ERC-20 (USDT-like) | `if(!transferFrom(...))` — can break | `SafeERC20.safeTransferFrom` (works with bool / void / revert styles) |
| String key gas | `mapping(string=>...)` | `bytes32` key via `keccak256(abi.encodePacked(...))` |
| Ownership lock | `owner` fixed in constructor | `transferOwnership()` + `renounceOwnership()` → move to Multi-Sig |
| Redundant checks | manual `balanceOf`/`allowance` | removed; `safeTransferFrom` reverts on insufficient funds |
| Repeatable items | `bool paid` only | `paid` (one-time) + `paidCount` (repeatable/consumables) |

Brand note: contract/product is "ForgeHub", built on Arc Testnet. USDC is a trademark of Circle.

## Step 1 — Compile
Use Remix (https://remix.ethereum.org) or `solc 0.8.28`:
- Open `ForgeArcade.sol`
- Compiler: 0.8.28, optimization ON (200 runs)
- No external imports (SafeERC20 is in-file) → compiles standalone

## Step 2 — Deploy
Constructor args (ORDER MATTERS):
```
constructor(address usdcTokenAddress, address treasuryAddress)
```
- `usdcTokenAddress` = Arc Testnet USDC address (6 decimals)
- `treasuryAddress` = the wallet that receives all USDC (use your treasury / Multi-Sig)

Deploy to **Arc Testnet**. Copy the deployed contract address.

## Step 3 — Point the platform at the new contract
In `forge.js`:
```js
const CONTRACT_ADDRESS = "0xYOUR_NEW_DEPLOYED_ADDRESS";
```
Then push to `main` (Vercel auto-deploys).

## Step 4 — Set prices (REQUIRED — contract rejects pay() until prices exist)
After deploy, connect the OWNER wallet in the browser console and run:
```js
await ForgeHub.syncAllPrices();
```
This pushes every price from the `PRICES` table in `forge.js` to the contract via `setPrice`.
If you add a new game/item later, just add it to `PRICES` in `forge.js` and call `syncAllPrices()` again
(or `setPrice(gameId,itemId,priceUsdc,repeatable)` directly from owner wallet / Remix).

### Current price table (auto-synced)
| gameId | itemId | USDC | repeatable |
|--------|--------|------|-----------|
| (membership) | — | 1.0 | no |
| derin-sular | golden-lure | 0.1 | no |
| derin-sular | mystery-crate | 0.2 | no |
| derin-sular | gear-rod | 0.1 | no |
| derin-sular | gear-reel | 0.1 | no |
| derin-sular | gear-boat | 0.1 | no |
| forge-clicker | hammer-v2 | 0.1 | no |
| forge-clicker | power-gem | 0.1 | no |
| forge-clicker | crit-forge | 0.2 | no |
| forge-clicker | auto-forge | 0.5 | no |
| star-catcher | supernova | 2.0 | no |
| star-catcher | shield-boost | 0.1 | no |
| tower-archer | upgrade-power | 0.1 | no |
| tower-archer | upgrade-rate | 0.1 | no |
| tower-archer | upgrade-pierce | 0.1 | no |
| tower-archer | boss-rush | 0.1 | no |
| tower-archer | rain-of-arrows | 0.2 | no |

## Step 5 — Move ownership to Multi-Sig (required for production)
2-step handover (typo-safe):
1. From the CURRENT owner wallet:
```js
const c = new ethers.Contract(CONTRACT_ADDRESS, ForgeHub.FORGE_ABI, signer);
await (await c.transferOwnership("0xYOUR_MULTISIG_ADDRESS")).wait();
```
2. From the MULTI-SIG wallet (or its first signer):
```js
await (await c.acceptOwnership()).wait();
```
Until `acceptOwnership()` is called, the old owner stays in control (safe).
(Or use Remix with the ABI + deployed address: `transferOwnership` then `acceptOwnership`.)

> Note: `renounceOwnership()` was intentionally removed — it could permanently lock admin
> functions with no recovery. Ownership is now always transferable, never destroyable.

## Step 6 — Verify on explorer
Verify the contract on ArcScan with the same Solidity 0.8.28, optimization ON, no constructor
args beyond the two addresses. The source is self-contained (no imports) so flattening is unnecessary.

## Security notes
- Contract holds NO funds: every USDC transfer forwards to `treasury` immediately.
- No withdraw/rescue function exists → nothing to drain.
- `pay` cannot be underpaid: price is enforced on-chain.
- Pausable by owner in case of emergency.
- Repricing is owner-only; players cannot alter prices.
