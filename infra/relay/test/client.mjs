// Клиент для test/run.sh. Идёт к ретранслятору по IP с SNI = RELAY_DOMAIN, чтобы не
// зависеть от DNS. Сертификат выпущен внутренним CA Caddy, поэтому проверка отключена.
// Аргумент — JSON-массив запросов:
//   { path, key?, hostHeader? }        — обычный HTTPS-запрос → { status, headers, body }
//   { raw, tls?, servername?, alpn?, pad?, end? } — сырые байты по TCP/TLS → { firstLine }
//     pad — длина строки из «a», которой заменяется {PAD} в raw (большие заголовки);
//     end: false — не закрывать запись (оборванное тело: соединение рвётся через 300 мс)

import { request } from 'node:https';
import { connect as tcpConnect } from 'node:net';
import { connect as tlsConnect } from 'node:tls';

const host = process.env.RELAY_IP;
const domain = process.env.RELAY_DOMAIN;
const specs = JSON.parse(process.argv[2] ?? '[]');

function send({ path, key, hostHeader = domain }) {
  return new Promise((resolve) => {
    const headers = { host: hostHeader };
    if (key) headers['x-relay-key'] = key;
    const req = request(
      {
        host,
        port: 443,
        path,
        servername: domain,
        headers,
        rejectUnauthorized: false,
        timeout: 20_000,
      },
      (res) => {
        let body = '';
        res.setEncoding('utf8');
        res.on('data', (chunk) => {
          body += chunk;
        });
        res.on('end', () => resolve({ status: res.statusCode, headers: res.headers, body }));
      },
    );
    req.on('timeout', () => req.destroy(new Error('timeout')));
    req.on('error', (error) => resolve({ status: 0, error: error.message }));
    req.end();
  });
}

function sendRaw({ raw, tls = true, servername = domain, alpn, pad = 0, end = true }) {
  return new Promise((resolve) => {
    let data = '';
    const socket = tls
      ? tlsConnect({ host, port: 443, servername, ALPNProtocols: alpn, rejectUnauthorized: false })
      : tcpConnect({ host, port: 443 });
    // Только печатаемый ASCII: ответ HTTP/2 бинарный и ломает вывод в терминал.
    const done = () =>
      resolve({
        firstLine: (data.split('\r\n')[0] ?? '').replace(/[^\x20-\x7e]/g, '.').slice(0, 100),
      });
    socket.setTimeout(5_000, () => socket.destroy());
    socket.on(tls ? 'secureConnect' : 'connect', () => {
      socket.write(raw.replace('{PAD}', 'a'.repeat(pad)));
      if (end) socket.end();
      else setTimeout(() => socket.destroy(), 300);
    });
    socket.setEncoding('latin1');
    socket.on('data', (chunk) => {
      data += chunk;
    });
    socket.on('error', (error) => {
      data ||= `error: ${error.code ?? error.message}`;
    });
    socket.on('close', done);
  });
}

const results = [];
for (const spec of specs) results.push(await ('raw' in spec ? sendRaw(spec) : send(spec)));
process.stdout.write(JSON.stringify(results));
