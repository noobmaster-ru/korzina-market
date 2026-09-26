// Заглушка api.telegram.org для test/run.sh: возвращает в ответе то, что до неё дошло.
import { createServer } from 'node:http';

createServer((req, res) => {
  const body = JSON.stringify({
    ok: true,
    result: { method: req.method, url: req.url, headers: req.headers },
  });
  res.writeHead(200, { 'content-type': 'application/json' });
  res.end(body);
}).listen(8081, '0.0.0.0');
