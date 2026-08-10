// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

/// @notice A single, dependency-free, Remix-deployable contract. It does NOT decide game
///         logic. It records two facts on-chain:
///           1. membership  — a player paid the one-time registration fee
///           2. payments     — a player paid for (gameId, itemId) at the ON-CHAIN price
///
///         Each game defines its own items and what those payments unlock. The contract
///         enforces the PRICE: `pay(gameId,itemId)` charges exactly `priceOf(gameId,itemId)`
///         — the caller cannot specify or underpay the amount. This removes the
///         frontend-price-manipulation risk (a player cannot pay 1 wei for a 100 USDC item).
///
///         Prices are admin-managed and updatable at any time (setPrice), so the platform
///         can add new games, add new items, or reprice existing ones without redeploying.
///
///         The contract never holds funds: every USDC transfer forwards straight to `treasury`.
/// @dev Security model:
///      - Checks-Effects-Interactions: membership/paid flags are written BEFORE the external
///        token transfer, so state can never end up "granted but unpaid".
///      - Non-reentrant guard on top of CEI (defensive; USDC has no transfer hooks).
///      - SafeERC20-style transferFrom: works with standard USDC (returns bool) AND with
///        non-standard tokens (USDT-like, no return value / revert-on-failure).
///      - No withdraw / rescue function: the contract holds no value, so there is nothing to drain.
///      - Ownership transfer is 2-step (transferOwnership proposes, acceptOwnership confirms)
///        can move to a Multi-Sig (Gnosis Safe) without losing control.
///      Brand note: this product is named "ForgeHub", not an "Arc ..." product. It is
///      "built on Arc Testnet"; USDC is a trademark of Circle.

// ---------------------------------------------------------------------------
// Errors (global scope so both the library and the contract can reference them)
// ---------------------------------------------------------------------------
error PaymentFailed();

// ---------------------------------------------------------------------------
// Minimal safe ERC-20 interaction (no external dependency).
// Works whether the token returns bool or reverts/returns nothing.
// ---------------------------------------------------------------------------
interface IERC20 {
    function transferFrom(address from, address to, uint256 amount) external returns (bool);
    function balanceOf(address account) external view returns (uint256);
    function allowance(address owner, address spender) external view returns (uint256);
}

library SafeERC20 {
    function safeTransferFrom(
        IERC20 token,
        address from,
        address to,
        uint256 amount
    ) internal {
        (bool success, bytes memory ret) = address(token).call(
            abi.encodeWithSelector(IERC20.transferFrom.selector, from, to, amount)
        );
        if (!success) revert PaymentFailed();
        // If the token returned data, it must be a true boolean (standard ERC-20).
        // If it returned nothing (non-standard), we accept it as success.
        if (ret.length > 0 && !(ret.length == 32 && abi.decode(ret, (bool)))) {
            revert PaymentFailed();
        }
    }
}

contract ForgeArcade {
    // ---------------------------------------------------------------------
    // Errors (descriptive, no string requires)
    // ---------------------------------------------------------------------
    error ZeroAddress();
    error Unauthorized();
    error NotMember();
    error AlreadyMember();
    error AlreadyPaid();      // one-time item already purchased
    error ContractPaused();
    error InvalidAmount();
    error ItemNotPriced();       // priceOf == 0 for a registered item (misconfig)

    // ---------------------------------------------------------------------
    // Events
    // ---------------------------------------------------------------------
    event Registered(address indexed player);
    event Payment(
        address indexed player,
        string gameId,
        string itemId,
        uint256 amount,
        uint256 count,     // how many times this player has now paid for this item
        uint256 time
    );
    event TreasuryUpdated(address previous, address next);
    event MembershipFeeUpdated(uint256 previous, uint256 next);
    event PriceSet(string gameId, string itemId, uint256 priceUsdc, bool repeatable);
    event Paused(address by);
    event Unpaused(address by);
    event OwnershipTransferred(address previous, address next);
  event OwnershipTransferStarted(address previous, address pending);

    // ---------------------------------------------------------------------
    // Immutable config
    // ---------------------------------------------------------------------
    /// @notice USDC's ERC-20 interface on Arc Testnet (6 decimals). The platform accepts
    ///         payment through this standard interface, not the native/gas representation.
    address public immutable usdc;

    // ---------------------------------------------------------------------
    // Mutable admin state
    // ---------------------------------------------------------------------
    address public treasury;
    address public owner;
    bool public paused;

    /// @notice One-time registration fee, in USDC base units (6 decimals). 1 USDC by default.
    ///         Admin can change it later — the platform owner may reprice membership.
    uint256 public membershipFee;

    // ---------------------------------------------------------------------
    // Game state
    // ---------------------------------------------------------------------
    mapping(address => bool) public isMember;

    // On-chain price table: bytes32(gameId,itemId) => price in USDC base units (6 decimals).
    // 0 means "not configured". Admin sets prices via setPrice().
    mapping(bytes32 => uint256) private _price;
    // Whether an item may be purchased more than once.
    mapping(bytes32 => bool) private _repeatable;
    // Whether an item exists in the price table at all (set when price > 0 is configured).
    mapping(bytes32 => bool) private _exists;

    /// @notice paid[player][gameId][itemId] = true once the player has paid for that item
    ///         (for one-time / non-repeatable items).
    mapping(address => mapping(string => mapping(string => bool))) public paid;
    /// @notice paidCount[player][gameId][itemId] = how many times the player paid
    ///         (for repeatable items like consumables / subscriptions).
    mapping(address => mapping(string => mapping(string => uint256))) public paidCount;

    // Reentrancy guard
    bool private _entered;

    // ---------------------------------------------------------------------
    // Modifiers
    // ---------------------------------------------------------------------
    modifier onlyOwner() {
        if (msg.sender != owner) revert Unauthorized();
        _;
    }
    modifier whenNotPaused() {
        if (paused) revert ContractPaused();
        _;
    }
    modifier nonReentrant() {
        if (_entered) revert Unauthorized();
        _entered = true;
        _;
        _entered = false;
    }

    // ---------------------------------------------------------------------
    // Constructor
    // ---------------------------------------------------------------------
    /// @param usdcTokenAddress  USDC contract on Arc Testnet (6 decimals)
    /// @param treasuryAddress   where all USDC payments are forwarded (NO funds stay here)
    constructor(address usdcTokenAddress, address treasuryAddress) {
        if (usdcTokenAddress == address(0)) revert ZeroAddress();
        if (treasuryAddress == address(0)) revert ZeroAddress();
        usdc = usdcTokenAddress;
        treasury = treasuryAddress;
        owner = msg.sender;
        membershipFee = 1_000_000; // 1 USDC (6 decimals)
    }

    // ---------------------------------------------------------------------
    // Key helper (bytes32 to avoid string storage cost)
    // ---------------------------------------------------------------------
    function _key(string calldata gameId, string calldata itemId) private pure returns (bytes32) {
        // abi.encode is length-prefixed and collision-proof for dynamic types
        // (unlike encodePacked of two strings). Hash space changes vs old builds,
        // but this is pre-deploy so it is safe to switch.
        return keccak256(abi.encode(gameId, itemId));
    }

    // ---------------------------------------------------------------------
    // Price administration (owner only)
    // ---------------------------------------------------------------------
    /// @notice Configure (or update) the price of an in-game item.
    /// @param priceUsdc  Price in USDC base units (6 decimals). MUST be > 0.
    /// @param isRepeatable If true, the item can be purchased multiple times (paidCount++).
    ///                     If false, it is a one-time unlock (paid = true).
    /// @dev Toggling `repeatable` does NOT reset existing player state: a player who
    ///      already unlocked an item keeps it, and a repeatable item keeps its count.
    ///      See `pay()` for the collision-safe guard that prevents re-grant/re-buy after a toggle.
    function setPrice(
        string calldata gameId,
        string calldata itemId,
        uint256 priceUsdc,
        bool isRepeatable
    ) external onlyOwner {
        if (priceUsdc == 0) revert InvalidAmount();
        bytes32 k = _key(gameId, itemId);
        _price[k] = priceUsdc;
        _repeatable[k] = isRepeatable;
        _exists[k] = true;
        emit PriceSet(gameId, itemId, priceUsdc, isRepeatable);
    }

    /// @notice Remove an item from the price table (price becomes 0 → pay() will reject).
    function removePrice(string calldata gameId, string calldata itemId) external onlyOwner {
        bytes32 k = _key(gameId, itemId);
        _price[k] = 0;
        _exists[k] = false;
        // _repeatable left as-is; irrelevant once price is 0.
    }

    /// @notice On-chain price of an item in USDC base units (6 decimals). 0 = not configured.
    function priceOf(string calldata gameId, string calldata itemId) external view returns (uint256) {
        return _price[_key(gameId, itemId)];
    }

    /// @notice Whether an item is configured in the price table.
    function exists(string calldata gameId, string calldata itemId) external view returns (bool) {
        return _exists[_key(gameId, itemId)];
    }

    /// @notice Whether an item can be purchased more than once.
    function repeatable(string calldata gameId, string calldata itemId) external view returns (bool) {
        return _repeatable[_key(gameId, itemId)];
    }

    // ---------------------------------------------------------------------
    // Player actions
    // ---------------------------------------------------------------------

    /// @notice Pay the one-time membership fee (default 1 USDC) to access the platform.
    /// @dev CEI: membership flag set before the USDC transfer.
    function register() external whenNotPaused nonReentrant {
        if (isMember[msg.sender]) revert AlreadyMember();

        uint256 fee = membershipFee;

        // Effects
        isMember[msg.sender] = true;

        // Interactions — contract pulls exactly `fee`, forwards to treasury.
        SafeERC20.safeTransferFrom(IERC20(usdc), msg.sender, treasury, fee);

        emit Registered(msg.sender);
    }

    /// @notice Pay for a specific in-game item at its ON-CHAIN price.
    /// @dev The caller CANNOT choose the amount — the contract reads priceOf(gameId,itemId).
    ///      This prevents underpayment / frontend-price manipulation.
    /// @param gameId  Free-form game identifier (e.g. "tower-archer").
    /// @param itemId  Free-form item identifier within the game (e.g. "boss-rush").
    function pay(string calldata gameId, string calldata itemId)
        external
        whenNotPaused
        nonReentrant
    {
        if (!isMember[msg.sender]) revert NotMember();

        bytes32 k = _key(gameId, itemId);
        uint256 amount = _price[k];
        if (amount == 0) revert ItemNotPriced();   // not configured → reject

        // Effects
        uint256 newCount;
        if (_repeatable[k]) {
            // Repeatable: count every purchase. Once a one-time unlock already
            // happened (paid=true OR paidCount>0), it must NOT be silently reset.
            uint256 prev = paid[msg.sender][gameId][itemId] ? 1 : paidCount[msg.sender][gameId][itemId];
            newCount = prev + 1;
            paidCount[msg.sender][gameId][itemId] = newCount;
            paid[msg.sender][gameId][itemId] = prev >= 1; // keep one-time flag if it was set
        } else {
            // One-time: reject if already unlocked by EITHER path (paid OR paidCount>0).
            // This prevents toggling repeatable→one-time from re-granting a fresh unlock,
            // and toggling one-time→repeatable from letting a one-time item be re-bought.
            if (paid[msg.sender][gameId][itemId] || paidCount[msg.sender][gameId][itemId] > 0)
                revert AlreadyPaid();
            paid[msg.sender][gameId][itemId] = true;
            newCount = 1;
        }

        // Interactions — contract pulls exactly the configured price.
        SafeERC20.safeTransferFrom(IERC20(usdc), msg.sender, treasury, amount);

        emit Payment(msg.sender, gameId, itemId, amount, newCount, block.timestamp);
    }

    // ---------------------------------------------------------------------
    // Views
    // ---------------------------------------------------------------------

    /// @notice Whether `player` has paid for (gameId, itemId) as a one-time unlock.
    function hasPaid(address player, string calldata gameId, string calldata itemId)
        external
        view
        returns (bool)
    {
        return paid[player][gameId][itemId];
    }

    /// @notice How many times `player` has paid for (gameId, itemId) (repeatable items).
    function paidTimes(address player, string calldata gameId, string calldata itemId)
        external
        view
        returns (uint256)
    {
        return paidCount[player][gameId][itemId];
    }

    // ---------------------------------------------------------------------
    // Admin actions
    // ---------------------------------------------------------------------
    function setTreasury(address newTreasury) external onlyOwner {
        if (newTreasury == address(0)) revert ZeroAddress();
        address previous = treasury;
        treasury = newTreasury;
        emit TreasuryUpdated(previous, newTreasury);
    }

    function setMembershipFee(uint256 newFee) external onlyOwner {
        if (newFee == 0) revert InvalidAmount();
        uint256 previous = membershipFee;
        membershipFee = newFee;
        emit MembershipFeeUpdated(previous, newFee);
    }

    function pause() external onlyOwner {
        paused = true;
        emit Paused(msg.sender);
    }

    function unpause() external onlyOwner {
        paused = false;
        emit Unpaused(msg.sender);
    }

    // 2-step ownership handover: current owner proposes, new owner accepts.
    // Prevents accidental loss of admin control from a typo'd address.
    address private _pendingOwner;

    /// @notice Propose a new owner (e.g. a Multi-Sig / Gnosis Safe). The new owner
    ///         must call acceptOwnership() to complete. Pending proposal is overwritten
    ///         on a new call (no lock-in).
    function transferOwnership(address newOwner) external onlyOwner {
        if (newOwner == address(0)) revert ZeroAddress();
        _pendingOwner = newOwner;
        emit OwnershipTransferStarted(owner, newOwner);
    }

    /// @notice Accept a pending ownership transfer. Callable only by the proposed owner.
    function acceptOwnership() external {
        if (msg.sender != _pendingOwner) revert Unauthorized();
        address previous = owner;
        owner = _pendingOwner;
        _pendingOwner = address(0);
        emit OwnershipTransferred(previous, owner);
    }

    /// @notice Current proposed owner, or address(0) if none pending.
    function pendingOwner() external view returns (address) {
        return _pendingOwner;
    }
}
