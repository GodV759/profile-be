import { createServer, type IncomingMessage } from 'node:http';
import type { AddressInfo } from 'node:net';

export interface FakeNext {
  /** URL của /api/revalidate giả. */
  url: string;
  received: { secret?: string; body: unknown }[];
  close(): void;
}

/** Route /api/revalidate giả của Next: trả lần lượt các mã trong `statuses` (hết thì 200). */
export async function fakeNext(statuses: number[] = []): Promise<FakeNext> {
  const received: FakeNext['received'] = [];
  const server = createServer(async (req: IncomingMessage, res) => {
    let raw = '';
    for await (const chunk of req) raw += chunk;
    received.push({ secret: req.headers['x-revalidate-secret'] as string, body: JSON.parse(raw) });
    res.statusCode = statuses.shift() ?? 200;
    res.end();
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address() as AddressInfo;
  return { url: `http://127.0.0.1:${port}/api/revalidate`, received, close: () => server.close() };
}
