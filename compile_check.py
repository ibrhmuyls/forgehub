import solcx, json
from solcx import install_solc, set_solc_version, compile_standard

VER = "0.8.28"
install_solc(VER)
set_solc_version(VER)

SRC = open(r"C:\Users\90530\forgehub\contracts\ForgeArcade.sol", encoding="utf-8").read()

inp = {
    "language": "Solidity",
    "sources": {"ForgeArcade.sol": {"content": SRC}},
    "settings": {
        "optimizer": {"enabled": False},
        "evmVersion": "shanghai",
        "outputSelection": {"*": {"*": ["abi", "evm.bytecode.object"]}},
    },
}

out = compile_standard(inp, solc_version=VER, allow_paths=r"C:\Users\90530\forgehub")
contracts = out["contracts"]["ForgeArcade.sol"]
cdata = contracts["ForgeArcade"]
abi = cdata["abi"]
bytecode = cdata["evm"]["bytecode"]["object"]

print("COMPILE OK")
print("BYTECODE_LEN", len(bytecode))
print("NUM_ABI_ITEMS", len(abi))

names = {item["name"] for item in abi if item.get("type") == "function"}
need = {"register", "pay", "hasPaid", "setPrice", "proposeTreasury", "executeTreasury",
        "setMembershipFee", "transferOwnership", "acceptOwnership", "pause", "unpause"}
print("MISSING_FUNCS", (need - names) if (need - names) else "none")

banned = ["tx.origin", "block.number", "delegatecall", "selfdestruct", ".transfer(", ".send("]
print("BANNED_CONSTRUCTS", [b for b in banned if b in SRC] or "none")

with open(r"C:\Users\90530\forgehub\artifacts.json", "w") as f:
    json.dump({"abi": abi, "bin": bytecode}, f)
print("ARTIFACTS_SAVED")
