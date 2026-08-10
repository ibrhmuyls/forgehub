# ForgeArcade Contract — Deploy & Setup Guide (Remix, step by step)

Contract: `contracts/ForgeArcade.sol` (Solidity 0.8.28, no external imports).
It is a payment ledger only: `register()` (1 USDC membership) and
`pay(gameId,itemId)` (contract charges its OWN on-chain price — caller cannot underpay).
The platform never holds funds; every USDC transfer forwards to `treasury`.

Brand note: product is "ForgeHub", built on Arc Testnet. USDC is a trademark of Circle.

---

## ⚠️ BEFORE YOU DEPLOY — verify the USDC address (CRITICAL)
`usdc` is `immutable`. If you deploy with the wrong USDC address, the contract is
unusable and CANNOT be fixed — you must redeploy.

**OFFICIAL Arc Testnet USDC ERC-20 address (from https://docs.arc.io/arc/references/contract-addresses#usdc):**
```
0x3600000000000000000000000000000000000000
```
This is the "optional ERC-20 interface" for the native USDC balance, **6 decimals**.
The contract and all `forge.js` math use 6 decimals (`parseUnits(n, 6)`), which matches.
Do NOT use the native gas-token representation (that uses 18 decimals — mixing them
breaks balance math). The ERC-20 interface at `0x3600...0000` is correct.

---

## Step 1 — Open Remix
1. Go to https://remix.ethereum.org
2. On the left **File Explorer** (first icon), create a new file:
   - Right-click `contracts/` → `New File` → name it `ForgeArcade.sol`
   - Paste the ENTIRE contents of `contracts/ForgeArcade.sol` from this repo into it
   - (Or drag-drop the file; Remix supports it)
3. Make sure the Solidity icon (compiler) tab is present on the left sidebar.

## Step 2 — Compile
1. Click the **Solidity compiler** icon (second icon, looks like a "S").
2. Set:
   - **Compiler version**: `0.8.28` (use the dropdown; pick exactly 0.8.28)
   - **Optimization**: click the "Advanced Configurations" / settings gear and set
     **Enable Optimization = true**, **Runs = 200**
   - Language: Solidity, EVM Version: default (cancun/shanghai — either is fine)
3. Click **Compile ForgeArcade.sol**.
4. ✅ You should see a green checkmark "Compilation successful".
   - If you get an error, copy it back to me — but the contract is self-contained
     (no imports), so it should compile cleanly.

## Step 3 — Connect to Arc Testnet
1. Click the **Deploy & Run Transactions** icon (third icon, "▶").
2. At the top, **Environment** dropdown:
   - If using MetaMask/Rabby browser wallet → choose **"Injected Provider - MetaMask"**
     (or the wallet you use). Remix will ask to connect; approve.
   - Make sure the wallet is on **Arc Testnet** (network must match the chain where
     you verified the USDC address).
3. Under **Account**, confirm it shows YOUR wallet (this becomes the initial `owner`).

## Step 4 — Deploy (constructor args)
1. In the "Deploy" panel, **Contract** dropdown → select `ForgeArcade - ForgeArcade.sol`.
2. Below it, you'll see the constructor input:
   ```
   usdcTokenAddress (address)  ____________
   treasuryAddress (address)   ____________
   ```
   Fill them IN ORDER:
   - `usdcTokenAddress` = `0x3600000000000000000000000000000000000000`
     (OFFICIAL Arc Testnet USDC ERC-20, 6 decimals — verified at docs.arc.io)
   - `treasuryAddress` = the wallet that should receive all USDC
     (use your treasury; can be changed later via `setTreasury`)
3. Click **Deploy**.
4. Your wallet pops up → confirm the transaction. Wait for it to mine.
5. ✅ After mining, the deployed contract appears in the **Deployed Contracts** section
   at the bottom of the left panel (under "ForgeArcade at 0x...").

## Step 5 — Copy the contract address
1. In **Deployed Contracts**, copy the address shown next to "ForgeArcade at 0x...".
   (Click the copy icon.)
2. Send that address to me so I can update `forge.js`:
   ```js
   const CONTRACT_ADDRESS = "0xPASTE_NEW_ADDRESS";
   ```
   Then I'll push to `main` (Vercel auto-deploys).

## Step 6 — Set prices (REQUIRED — contract rejects pay() until prices exist)
Do this from the browser console on the live site (after Step 5 + my push), OR via Remix:
- **Browser (easiest):** connect the OWNER wallet, open devtools console, run:
  ```js
  await ForgeHub.syncAllPrices();
  ```
  This pushes every price from the `PRICES` table in `forge.js` to the contract.
- **Remix alternative:** in Deployed Contracts, expand `setPrice`, and call it per item:
  `setPrice("deep-waters","golden-lure",100000,false)` etc. (amount in 6-decimal base
  units; `true` = repeatable). Repeat for every entry in the price table.

## Step 7 — Verify on ArcScan (recommended)
1. Go to ArcScan, find your contract address.
2. "Verify & Publish" → source is self-contained (no imports) so no flattening needed.
3. Compiler 0.8.28, optimization ON, runs 200, no constructor args beyond the two addresses.

## Step 8 — Move ownership to Multi-Sig (2-step, REQUIRED for production)
Ownership is now 2-step (typo-safe):
1. From the CURRENT owner wallet (Remix or console):
   ```js
   const c = new ethers.Contract(CONTRACT_ADDRESS, ForgeHub.FORGE_ABI, signer);
   await (await c.transferOwnership("0xYOUR_MULTISIG_ADDRESS")).wait();
   ```
2. From the MULTI-SIG wallet (or its first signer):
   ```js
   await (await c.acceptOwnership()).wait();
   ```
Until `acceptOwnership()` is called, the old owner stays in control — safe.
> `renounceOwnership()` is intentionally removed: it could permanently lock admin
> functions with no recovery. Ownership is always transferable, never destroyable.

---

## Security checklist
- [ ] USDC address verified from OFFICIAL Arc source (not memory/guess)
- [ ] Deployed on Arc Testnet (correct network in wallet)
- [ ] `treasuryAddress` is correct (all USDC goes here)
- [ ] `syncAllPrices()` called (all game prices on-chain)
- [ ] Ownership transferred to Multi-Sig via 2-step handover
- [ ] Contract verified on ArcScan

## Price reference (auto-synced by syncAllPrices)
| gameId | itemId | USDC | repeatable |
|--------|--------|------|-----------|
| (membership) | — | 1.0 | no |
| deep-waters | golden-lure | 0.1 | no |
| deep-waters | mystery-crate | 0.2 | no |
| deep-waters | gear-rod | 0.1 | no |
| deep-waters | gear-reel | 0.1 | no |
| deep-waters | gear-boat | 0.1 | no |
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

## Notes on contract design
- **No game names in the contract.** `gameId`/`itemId` are plain strings, hashed to
  `bytes32` keys via `keccak256(abi.encode(gameId, itemId))` (length-prefixed, collision-proof).
  Renaming a game = change the frontend `PRICES` + the game's `txFlow` call; the contract
  is generic and needs NO redeploy.
- **pay() is underpayment-proof:** the caller cannot specify the amount; the contract
  reads `priceOf(gameId,itemId)` on-chain.
- **repeatable toggle is state-safe:** changing an item's `repeatable` flag via `setPrice`
  never resets a player's existing `paid`/`paidCount`. A one-time unlock stays unlocked;
  a repeatable item keeps its count. `pay()` rejects re-buy / re-grant across a toggle.
- **SafeERC20:** works with standard USDC (returns bool) and non-standard tokens.
- **Contract holds no funds** → no withdraw/rescue function exists → nothing to drain.
- **Pause:** owner can `pause()`/`unpause()` in emergencies.
- **Repricing:** owner-only `setPrice`/`removePrice`; players cannot alter prices.
- **Unused errors removed:** `NotOwner`, `ItemNotFound`, `AlreadyConfigured` were dead
  code (flagged by review) and deleted. Only the 9 errors actually used remain.
