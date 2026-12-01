/**
 * Mainnet-fork check: runs Hollow's contracts and the backend's signing code against REAL Base mainnet state
 * (the real USDC contract, its real EIP-712 domain and EIP-3009 implementation) inside an in-process fork.
 * No real funds and no real keys: the accounts are Hardhat's public test accounts, and USDC balances are
 * written into the fork's storage. Nothing is ever sent to Base.
 *
 *   npx hardhat run --network baseFork scripts/fork-check.ts
 */
import { network } from "hardhat";
import { encodeAbiParameters, keccak256, parseAbi, parseSignature, parseUnits, toHex, type Hex } from "viem";
import { eip3009Abi } from "../../packages/chain/src/abis.ts";
import { accountRef } from "../../packages/chain/src/accountRef.ts";
import { buildReceiptsTree, proofFromDump, type ReceiptFields } from "../../packages/chain/src/merkle.ts";
import { randomNonce, signWithdrawal } from "../../packages/chain/src/voucher.ts";
import { encodePayment, decodePayment, requirements, TRANSFER_WITH_AUTH_TYPES, verifyPayment } from "../../packages/chain/src/x402.ts";

const USDC: Hex = "0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913"; // Circle USDC on Base mainnet
const BALANCE_SLOT = 9n; // FiatToken v2.2: balanceAndBlacklistStates mapping
const usdc = (n: string) => parseUnits(n, 6);

const erc20 = parseAbi([
  "function name() view returns (string)",
  "function version() view returns (string)",
  "function decimals() view returns (uint8)",
  "function balanceOf(address) view returns (uint256)",
  "function nonces(address) view returns (uint256)",
  "function approve(address,uint256) returns (bool)",
  "function transfer(address,uint256) returns (bool)",
]);

const conn = await network.create();
const { viem, provider } = conn;
const pc = await viem.getPublicClient();
const [owner, user, payee] = await viem.getWalletClients();
const chainId = await pc.getChainId();

const results: { step: string; ok: boolean; detail: string }[] = [];
async function step(name: string, fn: () => Promise<string>) {
  try {
    results.push({ step: name, ok: true, detail: await fn() });
  } catch (e) {
    results.push({ step: name, ok: false, detail: (e as Error).message.split("\n")[0] });
  }
  const r = results.at(-1)!;
  console.log(`${r.ok ? "PASS" : "FAIL"}  ${r.step}  ${r.detail}`);
}
const wait = async (hash: Hex) => {
  const r = await pc.waitForTransactionReceipt({ hash });
  if (r.status !== "success") throw new Error(`tx reverted: ${hash}`);
  return r;
};
const read = <T>(functionName: string, args: unknown[] = []) =>
  pc.readContract({ address: USDC, abi: erc20, functionName: functionName as never, args: args as never }) as Promise<T>;
const mintOnFork = async (to: Hex, amount: bigint) => {
  const slot = keccak256(encodeAbiParameters([{ type: "address" }, { type: "uint256" }], [to, BALANCE_SLOT]));
  await provider.request({ method: "hardhat_setStorageAt", params: [USDC, slot, toHex(amount, { size: 32 })] });
};

console.log(`Fork of Base mainnet: chainId ${chainId}, block ${await pc.getBlockNumber()}`);

const name = await read<string>("name");
const version = await read<string>("version");
await step("real USDC matches the x402 defaults", async () => {
  const decimals = await read<number>("decimals");
  if (chainId !== 8453) throw new Error(`chainId ${chainId}, expected 8453`);
  if (name !== "USD Coin" || version !== "2" || decimals !== 6) throw new Error(`${name} v${version} ${decimals}dp`);
  return `${name} v${version}, ${decimals} decimals`;
});

await step("USDC balance seeded on the fork", async () => {
  await mintOnFork(user.account.address, usdc("1000"));
  await mintOnFork(owner.account.address, usdc("50000"));
  const b = await read<bigint>("balanceOf", [user.account.address]);
  if (b !== usdc("1000")) throw new Error(`balance ${b}`);
  return "user 1000 USDC, owner 50000 USDC";
});

const HOUR = 3600n;
const vault = await viem.deployContract("DepositVault", [owner.account.address, HOUR]);
const gateway = await viem.deployContract("WithdrawalGateway", [owner.account.address, owner.account.address]);
const anchor = await viem.deployContract("ReceiptAnchor", [owner.account.address, owner.account.address]);
await step("Hollow contracts deployed on the fork", async () => `vault ${vault.address}, gateway ${gateway.address}, anchor ${anchor.address}`);

await step("vault allow-lists real USDC", async () => {
  await wait(await vault.write.setTokenAllowed([USDC, true]));
  return "ok";
});

const ref = accountRef("6f1c2a3b-4d5e-4f60-8a7b-9c0d1e2f3a4b");
await step("approve + deposit 25 USDC", async () => {
  await wait(await user.writeContract({ address: USDC, abi: erc20, functionName: "approve", args: [vault.address, usdc("25")] }));
  const r = await wait(await vault.write.deposit([USDC, usdc("25"), ref], { account: user.account }));
  const ev = await vault.getEvents.Deposited({}, { blockHash: r.blockHash });
  const amount = ev[0]?.args.amount;
  if (amount !== usdc("25")) throw new Error(`Deposited amount ${amount}`);
  return "Deposited event amount 25000000";
});

await step("depositWithPermit 10 USDC (real USDC EIP-2612 domain)", async () => {
  const deadline = BigInt(Math.floor(Date.now() / 1000) + 3600);
  const nonce = await read<bigint>("nonces", [user.account.address]);
  const sig = await user.signTypedData({
    domain: { name, version, chainId, verifyingContract: USDC },
    types: { Permit: [{ name: "owner", type: "address" }, { name: "spender", type: "address" }, { name: "value", type: "uint256" }, { name: "nonce", type: "uint256" }, { name: "deadline", type: "uint256" }] },
    primaryType: "Permit",
    message: { owner: user.account.address, spender: vault.address, value: usdc("10"), nonce, deadline },
  });
  const { v, r, s } = parseSignature(sig);
  await wait(await vault.write.depositWithPermit([USDC, usdc("10"), ref, deadline, Number(v), r, s], { account: user.account }));
  const after = await read<bigint>("nonces", [user.account.address]);
  if (after !== nonce + 1n) throw new Error("permit was not consumed by USDC (vault fell back to an allowance)");
  const held = await read<bigint>("balanceOf", [vault.address]);
  if (held !== usdc("35")) throw new Error(`vault holds ${held}`);
  return "permit accepted by USDC, vault holds 35 USDC";
});

await step("withdraw 7 USDC with a voucher from packages/chain signWithdrawal", async () => {
  await wait(await gateway.write.setLimits([USDC, usdc("100000"), usdc("10000")]));
  await wait(await owner.writeContract({ address: USDC, abi: erc20, functionName: "transfer", args: [gateway.address, usdc("1000")] }));
  const w = { account: user.account.address, token: USDC, amount: usdc("7"), nonce: randomNonce(), deadline: BigInt(Math.floor(Date.now() / 1000) + 600) };
  const sig = await signWithdrawal(owner as never, chainId, gateway.address, w);
  const before = await read<bigint>("balanceOf", [user.account.address]);
  await wait(await gateway.write.withdraw([w, sig], { account: payee.account })); // anyone may relay
  const got = (await read<bigint>("balanceOf", [user.account.address])) - before;
  if (got !== usdc("7")) throw new Error(`user received ${got}`);
  try {
    await gateway.write.withdraw([w, sig], { account: payee.account });
    throw new Error("replayed voucher was accepted");
  } catch (e) {
    if ((e as Error).message.includes("replayed")) throw e;
  }
  return "user received 7 USDC; replay rejected";
});

await step("anchor a receipt root and verify a leaf", async () => {
  const rows: ReceiptFields[] = [1, 2, 3].map((i) => ({
    callId: keccak256(toHex(`call-${i}`)), accountHash: keccak256(toHex(`acct-${i}`)), model: "claude-sonnet-5.5",
    priceVersion: 1, tokIn: String(100 * i), tokOut: String(50 * i), units: "0", costMicro: String(1234 * i), epoch: "1",
  }));
  const tree = buildReceiptsTree(rows);
  await wait(await anchor.write.anchor([1n, tree.root, BigInt(tree.count)]));
  const p = proofFromDump(tree.dump, (v) => v[0] === rows[1].callId)!;
  if (!(await anchor.read.verify([1n, p.leaf, p.proof]))) throw new Error("verify returned false");
  if (await anchor.read.verify([1n, keccak256(toHex("forged")), p.proof])) throw new Error("forged leaf verified");
  return `root ${tree.root.slice(0, 10)}…, leaf verified, forged leaf rejected`;
});

await step("x402 payment: sign, verify off-chain, settle with real USDC transferWithAuthorization", async () => {
  const req = requirements({ chainId, asset: USDC, payTo: payee.account.address, amount: usdc("0.05"), resource: "/v1/chat/completions", name, version });
  if (req.network !== "base") throw new Error(`network name ${req.network}`);
  const now = Math.floor(Date.now() / 1000);
  const auth = { from: user.account.address, to: payee.account.address, value: usdc("0.05"), validAfter: 0n, validBefore: BigInt(now + 120), nonce: keccak256(toHex(`x402-${now}`)) };
  const signature = await user.signTypedData({ domain: { name, version, chainId, verifyingContract: USDC }, types: TRANSFER_WITH_AUTH_TYPES, primaryType: "TransferWithAuthorization", message: auth });
  const header = encodePayment({ x402Version: 1, scheme: "exact", network: req.network, payload: { signature, authorization: { from: auth.from, to: auth.to, value: auth.value.toString(), validAfter: "0", validBefore: auth.validBefore.toString(), nonce: auth.nonce } } });
  const v = await verifyPayment(decodePayment(header), req, chainId, now);
  if (!v.ok) throw new Error(`off-chain verify: ${v.reason}`);
  const before = await read<bigint>("balanceOf", [payee.account.address]);
  await wait(await owner.writeContract({ address: USDC, abi: eip3009Abi, functionName: "transferWithAuthorization", args: [auth.from, auth.to, auth.value, auth.validAfter, auth.validBefore, auth.nonce, signature] }));
  const got = (await read<bigint>("balanceOf", [payee.account.address])) - before;
  if (got !== usdc("0.05")) throw new Error(`payee received ${got}`);
  const used = await pc.readContract({ address: USDC, abi: eip3009Abi, functionName: "authorizationState", args: [auth.from, auth.nonce] });
  if (!used) throw new Error("authorization not marked used");
  return "verified off-chain, settled on real USDC, nonce marked used";
});

const failed = results.filter((r) => !r.ok).length;
console.log(`\n${results.length - failed}/${results.length} passed`);
process.exitCode = failed ? 1 : 0;
