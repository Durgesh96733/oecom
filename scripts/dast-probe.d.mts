export interface ProbeResult {
  name: string;
  ok: boolean;
  detail: string;
}
export function probe(base: string): Promise<ProbeResult[]>;
