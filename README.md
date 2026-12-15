# ForgeHub

A **serverless** browser-game platform with **on-chain access & payments**, running on
**Arc Testnet**. Players connect a wallet, pay a one-time **1 USDC** membership fee to
unlock the platform, and individual games can charge their own in-game fees (e.g. **0.1 USDC**
for an upgrade). No backend, no database, no private keys — just static HTML + a single
smart contract.

> Built on Arc Testnet. USDC is a trademark of Circle. Testnet only — no real funds.

## Brand & legal notes
- Product name is **ForgeHub** — an independent brand, not an "Arc …" product.
- Phrasing used: **"built on Arc Testnet"**. No Arc logo is used anywhere.
- USDC trademark attribution is present in the footer of every page.
- Testnet only: all USDC is testnet USDC from `https://faucet.circle.com` (select Arc Testnet).

## How it works
```
Player → register() [1 USDC] → isMember = true
Game   → pay(gameId, itemId, amount) [e.g. 0.1 USDC] → paid[player][gameId][itemId] = true
Game UI → reads hasPaid(player, gameId, itemId) to unlock content
```
The contract **never decides game logic**. Each game defines its own items, prices, and what
a payment unlocks. A tower-defense game can charge for towers; a score game can charge nothing;
a fishing game can charge for a better rod — all against the same contract.

## Architecture
| Piece | Where | Notes |
|---|---|---|
| `contracts/ForgeArcade.sol` | on-chain (Arc Testnet) | single flat file, Remix-deployable, no dependencies |
| `forge.js` | frontend (CDN ethers v6) | wallet connect + approve-then-pay (receipt awaited) |
| `index.html` | static hub | connect, register, game catalog |
| `games/*.html` | static | each game includes `../forge.js` and calls `ForgeHub.pay(...)` |
| `games.json` | static catalog | (optional; the hub currently lists games inline) |

Security properties of the contract:
- **Checks-Effects-Interactions**: membership/paid flags are written *before* the USDC transfer.
- **Non-reentrant** guard on top of CEI.
- **User-consented payments**: every amount is shown in the wallet before signing — the
  contract cannot move funds the player did not explicitly approve.
- **No withdraw / rescue**: the contract forwards all USDC straight to `treasury` and holds
  nothing, so there is nothing to drain.

## Deploy (browser-only — no npm, no terminal, no private-key files)
### 1. Smart contract (Remix)
1. Open https://remix.ethereum.org
2. Create `ForgeArcade.sol` and paste the contents of `contracts/ForgeArcade.sol`.
3. Solidity compiler: `0.8.28`, optimizer **OFF**.
4. Deploy (Injected Provider - MetaMask) with constructor args:
   - `usdcTokenAddress` = `0x3600000000000000000000000000000000000000` (USDC ERC-20 interface)
   - `treasuryAddress` = your Arc Testnet wallet (where fees go)
5. Copy the deployed contract address.

### 2. Frontend
1. In `forge.js`, set `CONTRACT_ADDRESS` to the address from step 1.
2. Deploy the folder to **Vercel** as a static site (drag-and-drop, no build command).
3. Open the site, connect MetaMask (Arc Testnet, chainId `5042002`), get testnet USDC from
   the Circle faucet, register, and play.

## Adding a new game
1. Create `games/your-game.html` that includes `<script src="../forge.js"></script>`.
2. Call `ForgeHub.txFlow({ gameId: "your-game", itemId: "item-id", amountUSDC: "0.1", label: "..." })` for paid unlocks (it handles wallet, membership, approval and receipts), and
   `ForgeHub.hasPaid(addr, "your-game", "item-id")` to check unlock state.
3. Add the game to the `GAMES` array in `games.html`, add its items to `PRICES` in `forge.js`, and run `ForgeHub.syncAllPrices()` from the owner wallet so the on-chain price table matches.
No contract changes needed — the contract is game-agnostic by design.

## Arc Testnet reference
| | |
|---|---|
| Chain ID | `5042002` (`0x4CEF52`) |
| RPC | `https://rpc.testnet.arc.io` |
| Explorer | `https://explorer.testnet.arc.io` |
| USDC (ERC-20, 6 decimals) | `0x3600000000000000000000000000000000000000` |
| Faucet | https://faucet.circle.com |

On Arc the native gas token is USDC (18 decimals in the native view, 6 in the ERC-20 view). Playforge shows and charges
everything through the 6-decimal ERC-20 view only; the 18-decimal figure is used just when adding the network to a wallet.

## Notes
- Scores, XP and achievements are cached in the player's browser (`localStorage`). Only membership and in-game
  payments are on-chain, so the leaderboard shows this device's runs, not a global ranking.
- Items bought once (`repeatable: false`) cannot be bought again. Consumables such as Star Catcher boosts need
  `repeatable: true` set by the owner via `setPrice`.
- Membership fee is changeable by the owner via `setMembershipFee` (the platform may reprice).
- A credit system (buy 100 credits for 10 USDC) was intentionally left out of the MVP to keep
  it serverless and simple; it can be added later as an on-chain `credits` mapping if desired.
