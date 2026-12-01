# Reads every transfer of the HOLLOW token to the burn addresses on Robinhood Chain (4663) from the public RPC.
import json, sys, urllib.request
R = "https://rpc.mainnet.chain.robinhood.com"
A = "0x09a8af3c00dc4fe4f944611daa5fc45c7e5e5f67"
T = "0xddf252ad1be2c89b69c2b068fc378daa952ba7f163c4a11628f55a4df523b3ef"
BURN = {"dead": "0x" + "0" * 60 + "dead", "zero": "0x" + "0" * 64}

def rpc(method, params):
    req = urllib.request.Request(R, json.dumps({"jsonrpc": "2.0", "id": 1, "method": method, "params": params}).encode(), {"content-type": "application/json", "user-agent": "hollow-burn-check"})
    j = json.load(urllib.request.urlopen(req, timeout=60))
    if "error" in j: raise RuntimeError(j["error"])
    return j["result"]

head = int(rpc("eth_blockNumber", []), 16)
created = 0
rows = []
step = 9_000_000
for name, topic in BURN.items():
    for start in range(created, head + 1, step):
        logs = rpc("eth_getLogs", [{"address": A, "fromBlock": hex(start), "toBlock": hex(min(head, start + step - 1)), "topics": [T, None, topic]}])
        for l in logs:
            rows.append({"to": name, "block": int(l["blockNumber"], 16), "tx": l["transactionHash"], "from": "0x" + l["topics"][1][-40:], "amount": int(l["data"], 16) / 1e18})
for r in rows:
    b = rpc("eth_getBlockByNumber", [hex(r["block"]), False]); r["time"] = int(b["timestamp"], 16)
# the deployer: sender of the creation transaction is not in logs, so take the first mint's receiver
mint = []
for start in range(0, head + 1, step):
    mint += rpc("eth_getLogs", [{"address": A, "fromBlock": hex(start), "toBlock": hex(min(head, start + step - 1)), "topics": [T, BURN["zero"]]}])
    if mint: break
out = {"chain_id": 4663, "token": A, "created_block": int(mint[0]["blockNumber"], 16) if mint else None, "head": head, "burns": rows,
       "first_mint_to": ["0x" + l["topics"][2][-40:] for l in mint][:3], "first_mint_amount": [int(l["data"], 16) / 1e18 for l in mint][:3]}
json.dump(out, open(sys.argv[1], "w"), indent=1)
print(json.dumps(out, indent=1))
