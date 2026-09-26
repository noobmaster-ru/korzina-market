import { once } from 'node:events';
import { createServer } from 'node:net';

/** Порт на 127.0.0.1, на котором никто не слушает: «БД недоступна» без внешней сети. */
export async function closedPort(): Promise<number> {
  const server = createServer().listen(0, '127.0.0.1');
  await once(server, 'listening');
  const { port } = server.address() as { port: number };
  server.close();
  await once(server, 'close');
  return port;
}
