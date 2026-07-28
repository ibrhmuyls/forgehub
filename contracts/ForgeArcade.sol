// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

/// @title ForgeHub — serverless on-chain payment ledger for a browser-game platform.
/// @notice A single, flat, dependency-free contract (Remix-deployable). It does NOT decide
///         game logic. It only records two facts on-chain:
///           1. membership  — a player paid the one-time registration fee
///           2. payments     — a player paid for (gameId, itemId)
///         Each game is free to define its own items, prices, and what those payments unlock.
///         The contract never holds funds: every USDC transfer forwards straight to `treasury`.
/// @dev Security model:
///      - Checks-Effects-Interactions: ownership/paid flags are written BEFORE the external
///        token transfer, so state can never end up "granted but unpaid".
///      - Non-reentrant guard on top of CEI (defensive; USDC has no transfer hooks).
///      - Payments are always user-consented: the caller's wallet shows the exact USDC amount
///        before signing. The contract cannot move funds the player did not explicitly approve.
///      - No withdraw / rescue function: the contract holds no value, so there is nothing to drain.
///      Brand note: this product is named "ForgeHub", not an "Arc ..." product. It is
///      "built on Arc Testnet"; USDC is a trademark of Circle.

interface IERC20 {
    function transferFrom(address from, address to, uint256 amount) external returns (bool);
    function balanceOf(address account) external view returns (uint256);
    function allowance(address owner, address spender) external view returns (uint256);
}

contract ForgeArcade {
    // ---------------------------------------------------------------------
    // Errors (descriptive, no string requires)
    // ---------------------------------------------------------------------
    error ZeroAddress();
    error Unauthorized();
    error NotMember();
    error AlreadyMember();
    error PaymentFailed();
    error ContractPaused();
    error InvalidAmount();

    // ---------------------------------------------------------------------
    // Events
    // ---------------------------------------------------------------------
    event Registered(address indexed player);
    event Payment(
        address indexed player,
        string gameId,
        string itemId,
        uint256 amount,
        uint256 time
    );
    event TreasuryUpdated(address previous, address next);
    event MembershipFeeUpdated(uint256 previous, uint256 next);
    event Paused(address by);
    event Unpaused(address by);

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
    /// @notice paid[player][gameId][itemId] = true once the player has paid for that item.
    mapping(address => mapping(string => mapping(string => bool))) public paid;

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
    constructor(address usdcTokenAddress, address treasuryAddress) {
        if (usdcTokenAddress == address(0)) revert ZeroAddress();
        if (treasuryAddress == address(0)) revert ZeroAddress();
        usdc = usdcTokenAddress;
        treasury = treasuryAddress;
        owner = msg.sender;
        membershipFee = 1_000_000; // 1 USDC (6 decimals)
    }

    // ---------------------------------------------------------------------
    // Player actions
    // ---------------------------------------------------------------------

    /// @notice Pay the one-time membership fee (default 1 USDC) to access the platform.
    /// @dev CEI: membership flag set before the USDC transfer.
    function register() external whenNotPaused nonReentrant {
        if (isMember[msg.sender]) revert AlreadyMember();

        uint256 fee = membershipFee;
        if (
            IERC20(usdc).balanceOf(msg.sender) < fee ||
            IERC20(usdc).allowance(msg.sender, address(this)) < fee
        ) revert PaymentFailed();

        // Effects
        isMember[msg.sender] = true;

        // Interactions
        if (!IERC20(usdc).transferFrom(msg.sender, treasury, fee)) revert PaymentFailed();

        emit Registered(msg.sender);
    }

    /// @notice Pay for a specific in-game item. The game decides itemId, meaning, and price;
    ///         the player consents to `amount` in their wallet before signing.
    /// @param gameId  Free-form game identifier (e.g. "tower-defense").
    /// @param itemId  Free-form item identifier within the game (e.g. "cannon-v2").
    /// @param amount  USDC base units (6 decimals) the player authorizes.
    function pay(string calldata gameId, string calldata itemId, uint256 amount)
        external
        whenNotPaused
        nonReentrant
    {
        if (!isMember[msg.sender]) revert NotMember();
        if (amount == 0) revert InvalidAmount();

        if (
            IERC20(usdc).balanceOf(msg.sender) < amount ||
            IERC20(usdc).allowance(msg.sender, address(this)) < amount
        ) revert PaymentFailed();

        // Effects
        paid[msg.sender][gameId][itemId] = true;

        // Interactions
        if (!IERC20(usdc).transferFrom(msg.sender, treasury, amount)) revert PaymentFailed();

        emit Payment(msg.sender, gameId, itemId, amount, block.timestamp);
    }

    // ---------------------------------------------------------------------
    // Views
    // ---------------------------------------------------------------------

    /// @notice Whether `player` has paid for (gameId, itemId). Games call this to unlock content.
    function hasPaid(address player, string calldata gameId, string calldata itemId)
        external
        view
        returns (bool)
    {
        return paid[player][gameId][itemId];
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
}
