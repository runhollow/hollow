// What the indexer needs from a chain. ViemReader talks JSON-RPC; FakeChain is an in-memory chain for tests
// that can mine blocks with real ABI-encoded logs and reorganize them.
import { encodeAbiParameters, encodeEventTopics, keccak256, toHex, type AbiEvent, type Hex, type PublicClient } from "viem";

export type RawLog = { address: Hex; topics: Hex[]; data: Hex; blockNumber: bigint; blockHash: Hex; txHash: Hex; logIndex: number };
export type LogFilter = { address: Hex[]; topics?: (Hex | Hex[] | null)[]; fromBlock: bigint; toBlock: bigint };

export interface ChainReader {
  readonly chainId: number;
  head(): Promise<bigint>;
  blockHash(n: bigint): Promise<Hex | null>;
  blockTime(n: bigint): Promise<bigint>;
  logs(f: LogFilter): Promise<RawLog[]>;
}

export class ViemReader implements ChainReader {
  constructor(readonly chainId: number, private client: PublicClient) {}
  head() { return this.client.getBlockNumber({ cacheTime: 0 }); }
  async blockHash(n: bigint) { return (await this.client.getBlock({ blockNumber: n }).catch(() => null))?.hash ?? null; }
  async blockTime(n: bigint) { return (await this.client.getBlock({ blockNumber: n })).timestamp; }
  async logs(f: LogFilter): Promise<RawLog[]> {
    if (!f.address.length) return [];
    const raw = (await this.client.request({
      method: "eth_getLogs",
      params: [{ address: f.address, topics: f.topics as never, fromBlock: toHex(f.fromBlock), toBlock: toHex(f.toBlock) }],
    })) as { address: Hex; topics: Hex[]; data: Hex; blockNumber: Hex; blockHash: Hex; transactionHash: Hex; logIndex: Hex; removed?: boolean }[];
    return raw.filter((l) => !l.removed).map((l) => ({
      address: l.address, topics: l.topics, data: l.data, blockNumber: BigInt(l.blockNumber), blockHash: l.blockHash, txHash: l.transactionHash, logIndex: Number(l.logIndex),
    }));
  }
}

type FakeBlock = { number: bigint; hash: Hex; time: bigint; logs: RawLog[] };
type PendingLog = { address: Hex; event: AbiEvent; args: Record<string, unknown>; txHash?: Hex };

/** In-memory chain. `emit` queues logs; `mine` seals them into a new block; `reorg(depth)` replaces the last blocks. */
export class FakeChain implements ChainReader {
  blocks: FakeBlock[] = [{ number: 0n, hash: keccak256(toHex("genesis")), time: 1_700_000_000n, logs: [] }];
  private pending: PendingLog[] = [];
  private salt = 0;
  constructor(readonly chainId = 31337) {}

  emit(address: Hex, event: AbiEvent, args: Record<string, unknown>, txHash?: Hex) {
    this.pending.push({ address, event, args, txHash });
    return this;
  }
  mine(n = 1, seconds = 12) {
    for (let i = 0; i < n; i++) {
      const prev = this.blocks.at(-1)!;
      const number = prev.number + 1n;
      const hash = keccak256(toHex(`${prev.hash}:${number}:${this.salt}`));
      const logs = (i === 0 ? this.pending : []).map((p, idx) => encodeLog(p, number, hash, idx));
      this.blocks.push({ number, hash, time: prev.time + BigInt(seconds), logs });
    }
    this.pending = [];
    return this.blocks.at(-1)!.number;
  }
  /** Drop the last `depth` blocks and mine `depth` new, empty ones (different hashes). */
  reorg(depth: number) {
    this.blocks.splice(this.blocks.length - depth, depth);
    this.salt++;
    return this.mine(depth);
  }
  async head() { return this.blocks.at(-1)!.number; }
  async blockHash(n: bigint) { return this.blocks.find((b) => b.number === n)?.hash ?? null; }
  async blockTime(n: bigint) { return this.blocks.find((b) => b.number === n)!.time; }
  async logs(f: LogFilter) {
    const addrs = new Set(f.address.map((a) => a.toLowerCase()));
    return this.blocks
      .filter((b) => b.number >= f.fromBlock && b.number <= f.toBlock)
      .flatMap((b) => b.logs)
      .filter((l) => addrs.has(l.address.toLowerCase()))
      .filter((l) => (f.topics ?? []).every((t, i) => t == null || (Array.isArray(t) ? t.map((x) => x.toLowerCase()).includes(l.topics[i]?.toLowerCase()) : t.toLowerCase() === l.topics[i]?.toLowerCase())));
  }
}

function encodeLog(p: PendingLog, blockNumber: bigint, blockHash: Hex, logIndex: number): RawLog {
  const topics = encodeEventTopics({ abi: [p.event], eventName: p.event.name, args: p.args as never }) as Hex[];
  const nonIndexed = p.event.inputs.filter((i) => !i.indexed);
  const data = nonIndexed.length ? encodeAbiParameters(nonIndexed, nonIndexed.map((i) => p.args[i.name!]) as never) : "0x";
  const txHash = p.txHash ?? keccak256(toHex(`${blockHash}:${logIndex}`));
  return { address: p.address, topics, data, blockNumber, blockHash, txHash, logIndex };
}
