"use client";
// Imperative wallet transactions: switch to the right chain, send, wait for the receipt. Each step reports
// its stage so the screen can say exactly what the wallet is waiting for.
import { useState } from "react";
import { erc20Abi, type Abi, type Hex } from "viem";
import { getConnection, getChainId, readContract, sendTransaction, switchChain, waitForTransactionReceipt, writeContract } from "wagmi/actions";
import { wagmiConfig } from "./wagmi";

export type Stage = "idle" | "switching" | "approving" | "confirm" | "pending" | "done" | "error";
export const STAGE_TEXT: Record<Stage, string> = {
  idle: "", switching: "Switch network in your wallet…", approving: "Approve the token in your wallet…",
  confirm: "Confirm in your wallet…", pending: "Waiting for the block…", done: "Confirmed.", error: "",
};

export class NoWalletError extends Error {
  constructor() { super("Connect a wallet first: use Connect wallet at the top of the page."); this.name = "NoWalletError"; }
}

async function onChain(chainId: number) {
  if (!getConnection(wagmiConfig).isConnected) throw new NoWalletError();
  if (getChainId(wagmiConfig) !== chainId) await switchChain(wagmiConfig, { chainId: chainId as never });
}

export function useTx() {
  const [stage, setStage] = useState<Stage>("idle");
  const [hash, setHash] = useState<Hex | null>(null);

  async function wait(h: Hex, chainId: number) {
    setHash(h); setStage("pending");
    const r = await waitForTransactionReceipt(wagmiConfig, { hash: h, chainId: chainId as never });
    if (r.status !== "success") throw new Error("The transaction reverted.");
    setStage("done");
    return h;
  }

  async function run<T>(f: () => Promise<T>): Promise<T> {
    try { return await f(); } catch (e) { setStage("error"); throw e; }
  }

  return {
    stage, hash, reset: () => { setStage("idle"); setHash(null); },
    /** Approve `spender` for `amount` if the allowance is short. */
    ensureAllowance: (chainId: number, token: Hex, owner: Hex, spender: Hex, amount: bigint) => run(async () => {
      setStage("switching"); await onChain(chainId);
      const have = await readContract(wagmiConfig, { chainId: chainId as never, address: token, abi: erc20Abi, functionName: "allowance", args: [owner, spender] });
      if (have >= amount) return;
      setStage("approving");
      const h = await writeContract(wagmiConfig, { chainId: chainId as never, address: token, abi: erc20Abi, functionName: "approve", args: [spender, amount] });
      await wait(h, chainId);
    }),
    write: (chainId: number, address: Hex, abi: Abi, functionName: string, args: readonly unknown[]) => run(async () => {
      setStage("switching"); await onChain(chainId);
      setStage("confirm");
      const h = await writeContract(wagmiConfig, { chainId: chainId as never, address, abi, functionName, args } as never);
      return wait(h, chainId);
    }),
    /** Send calldata the API prepared (withdrawal voucher, reward claim). */
    send: (chainId: number, to: Hex, data: Hex) => run(async () => {
      setStage("switching"); await onChain(chainId);
      setStage("confirm");
      const h = await sendTransaction(wagmiConfig, { chainId: chainId as never, to, data });
      return wait(h, chainId);
    }),
  };
}
